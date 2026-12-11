// Edge Function: membro-acesso
// O administrador cria, renova ou remove o login (e-mail e senha) de um membro.
// A senha criada é PROVISÓRIA: no primeiro acesso o membro é obrigado a trocar.
// Só administradores ativos podem chamar.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

// Senha provisória fácil de ditar (sem 0/O, 1/l/I)
function senhaProvisoria() {
  const letras = 'abcdefghjkmnpqrstuvwxyz'
  const numeros = '23456789'
  const sorteio = new Uint32Array(8)
  crypto.getRandomValues(sorteio)
  let s = ''
  for (let i = 0; i < 4; i++) s += letras[sorteio[i] % letras.length]
  for (let i = 4; i < 8; i++) s += numeros[sorteio[i] % numeros.length]
  return s
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405)

  try {
    // 1) Quem está pedindo precisa ser administrador
    const authHeader = req.headers.get('Authorization') ?? ''
    const token = authHeader.replace(/^Bearer\s+/i, '')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const comoUsuario = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    })
    const { data: dadosUsuario } = await comoUsuario.auth.getUser(token)
    const adminId = dadosUsuario?.user?.id
    if (!adminId) return resposta({ erro: 'Faça login novamente.' }, 401)

    const { data: ehAdmin } = await comoUsuario.rpc('eh_admin')
    if (!ehAdmin) return resposta({ erro: 'Sem permissão.' }, 403)

    // 2) O que fazer e com qual membro
    const { membro_id, acao } = await req.json().catch(() => ({}))
    if (!/^[0-9a-f-]{36}$/i.test(membro_id ?? '')) return resposta({ erro: 'Membro inválido.' }, 400)
    if (!['criar', 'nova_senha', 'remover'].includes(acao)) return resposta({ erro: 'Ação inválida.' }, 400)

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    const { data: m } = await db
      .from('membros')
      .select('id, nome, email, status, user_id')
      .eq('id', membro_id)
      .maybeSingle()
    if (!m) return resposta({ erro: 'Membro não encontrado.' }, 404)

    async function registrar(acaoRegistro: string, detalhes: Record<string, unknown> = {}) {
      await db.from('atividades_membro').insert({
        membro_id: m!.id,
        origem: 'administrador',
        acao: acaoRegistro,
        detalhes,
        feito_por: adminId,
      })
    }

    // 3a) Remover o acesso: apaga o login (o cadastro e o histórico continuam)
    if (acao === 'remover') {
      if (!m.user_id) return resposta({ erro: 'Este membro não tem acesso ao app.' }, 400)
      const { error } = await db.auth.admin.deleteUser(m.user_id)
      if (error) throw error
      await db.from('membros').update({ user_id: null }).eq('id', m.id)
      await registrar('acesso_removido')
      return resposta({ ok: true })
    }

    if (m.status !== 'ativo') return resposta({ erro: 'Só membros ativos podem ter acesso ao app.' }, 400)

    const senha = senhaProvisoria()

    // 3b) Já tem login: só gera uma senha provisória nova
    if (m.user_id) {
      const { data: atual, error } = await db.auth.admin.updateUserById(m.user_id, {
        password: senha,
        user_metadata: { tipo: 'membro', trocar_senha: true },
      })
      if (error) throw error
      await registrar('nova_senha')
      return resposta({ email: atual.user?.email ?? m.email, senha })
    }

    // 3c) Criar o login com o e-mail do cadastro
    const email = (m.email ?? '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return resposta({ erro: 'Cadastre um e-mail válido para este membro antes de criar o acesso.' }, 400)
    }

    const { data: criado, error: erroCriar } = await db.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true, // não depende de e-mail de confirmação
      user_metadata: { tipo: 'membro', trocar_senha: true, nome: m.nome },
    })
    if (erroCriar) {
      const jaExiste = /already|registered|exists/i.test(erroCriar.message)
      return resposta({
        erro: jaExiste
          ? 'Este e-mail já tem um login no sistema (talvez de um administrador). Use outro e-mail no cadastro do membro.'
          : erroCriar.message,
      }, 400)
    }

    const { error: erroLigar } = await db.from('membros').update({ user_id: criado.user.id }).eq('id', m.id)
    if (erroLigar) {
      // Não deixa login solto sem membro
      await db.auth.admin.deleteUser(criado.user.id)
      throw erroLigar
    }
    await registrar('acesso_criado', { email })

    return resposta({ email, senha })
  } catch (e) {
    console.error(e)
    return resposta({ erro: (e as Error).message ?? 'Erro inesperado.' }, 500)
  }
})
