// Edge Function: asaas-criar-pix
// Gera (ou reaproveita) a cobrança Pix de uma contribuição no Asaas.
// A chave do Asaas fica SOMENTE aqui no servidor (secrets do Supabase).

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

const ASAAS_URL = (Deno.env.get('ASAAS_API_URL') ?? 'https://api-sandbox.asaas.com/v3').replace(/\/$/, '')
const ASAAS_KEY = Deno.env.get('ASAAS_API_KEY') ?? ''

async function asaas(caminho: string, opcoes: RequestInit = {}) {
  const r = await fetch(ASAAS_URL + caminho, {
    ...opcoes,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'investidores-do-reino',
      access_token: ASAAS_KEY,
    },
  })
  const dados = await r.json().catch(() => ({}))
  if (!r.ok) {
    const msg = dados?.errors?.map((e: { description: string }) => e.description).join(' ')
    throw new Error(msg || `Erro ${r.status} ao falar com o Asaas.`)
  }
  return dados
}

// Data de hoje no horário de Brasília, no formato AAAA-MM-DD
function hojeBrasil() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405)

  try {
    if (!ASAAS_KEY) return resposta({ erro: 'A chave do Asaas não foi configurada no servidor (ASAAS_API_KEY).' }, 500)

    // 1) Quem está pedindo precisa estar logado (administrador ou o próprio membro)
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
    if (!dadosUsuario?.user) return resposta({ erro: 'Faça login novamente.' }, 401)

    // Administrador pode gerar Pix de qualquer contribuição;
    // o membro (área do membro) só das PRÓPRIAS contribuições
    const { data: ehAdmin } = await comoUsuario.rpc('eh_admin')

    // 2) Qual contribuição
    const { contribuicao_id } = await req.json().catch(() => ({}))
    if (!/^[0-9a-f-]{36}$/i.test(contribuicao_id ?? '')) return resposta({ erro: 'Contribuição inválida.' }, 400)

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    const { data: c } = await db
      .from('contribuicoes')
      .select('id, valor, vencimento, status, competencia, membros ( id, nome, cpf, email, telefone, asaas_cliente_id, user_id )')
      .eq('id', contribuicao_id)
      .maybeSingle()

    // deno-lint-ignore no-explicit-any
    const ehDoMembro = Boolean(c) && (c!.membros as any)?.user_id === dadosUsuario.user.id
    if (!ehAdmin && !ehDoMembro) return resposta({ erro: 'Sem permissão.' }, 403)

    if (!c) return resposta({ erro: 'Contribuição não encontrada.' }, 404)

    // Registra para o ADM que o próprio membro abriu o Pix
    if (!ehAdmin) {
      // deno-lint-ignore no-explicit-any
      await db.from('atividades_membro').insert({
        membro_id: (c.membros as any).id,
        origem: 'membro',
        acao: 'abriu_pix',
        detalhes: { contribuicao_id: c.id, competencia: c.competencia, valor: c.valor },
        feito_por: dadosUsuario.user.id,
      })
    }
    if (c.status === 'pago') return resposta({ erro: 'Esta contribuição já está paga.' }, 400)
    if (c.status === 'cancelado') return resposta({ erro: 'Esta contribuição está cancelada.' }, 400)

    // 3) Se já existe um Pix pendente, devolve o mesmo (não cria cobrança duplicada)
    const { data: existente } = await db
      .from('pagamentos')
      .select('*')
      .eq('contribuicao_id', c.id)
      .eq('provedor', 'asaas')
      .eq('status', 'pendente')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (existente?.pix_copia_cola) return resposta({ pagamento: existente })

    // 4) Cliente no Asaas (exige CPF ou CNPJ)
    // deno-lint-ignore no-explicit-any
    const m = c.membros as any
    const cpf = (m?.cpf ?? '').replace(/\D/g, '')
    if (cpf.length !== 11 && cpf.length !== 14) {
      return resposta({
        erro: ehAdmin
          ? `Cadastre o CPF de ${m?.nome ?? 'membro'} para gerar Pix (o Asaas exige CPF ou CNPJ).`
          : 'Seu CPF não está no cadastro, e ele é obrigatório para o Pix. Fale com a administração da igreja.',
      }, 400)
    }

    let clienteId = m.asaas_cliente_id as string | null
    if (!clienteId) {
      // Antes de criar, procura se este membro já foi cadastrado no Asaas
      const busca = await asaas(`/customers?externalReference=${encodeURIComponent(m.id)}&limit=1`)
      clienteId = busca?.data?.[0]?.id ?? null
    }
    if (!clienteId) {
      const telefone = (m.telefone ?? '').replace(/\D/g, '')
      const cliente = await asaas('/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: m.nome,
          cpfCnpj: cpf,
          email: m.email || undefined,
          mobilePhone: telefone.length === 10 || telefone.length === 11 ? telefone : undefined,
          externalReference: m.id,
          notificationDisabled: true, // o Asaas não manda e-mail/SMS por conta própria
        }),
      })
      clienteId = cliente.id
    }
    if (clienteId !== m.asaas_cliente_id) {
      await db.from('membros').update({ asaas_cliente_id: clienteId }).eq('id', m.id)
    }

    // 5) Cobrança Pix (vencimento passado vira "hoje", pois o Asaas não aceita data no passado)
    const hoje = hojeBrasil()
    const vencimento = c.vencimento < hoje ? hoje : c.vencimento
    const mesRef = `${c.competencia.slice(5, 7)}/${c.competencia.slice(0, 4)}`

    // Reaproveita uma cobrança Pix pendente desta contribuição, se já existir no Asaas
    const jaExiste = await asaas(
      `/payments?externalReference=${encodeURIComponent(c.id)}&status=PENDING&billingType=PIX&limit=1`,
    )
    const cobranca = jaExiste?.data?.[0] ?? await asaas('/payments', {
      method: 'POST',
      body: JSON.stringify({
        customer: clienteId,
        billingType: 'PIX',
        value: Number(c.valor),
        dueDate: vencimento,
        description: `Contribuição Investidores do Reino - ${mesRef}`,
        externalReference: c.id,
      }),
    })

    const qr = await asaas(`/payments/${cobranca.id}/pixQrCode`)

    const { data: pagamento, error } = await db
      .from('pagamentos')
      .upsert({
        contribuicao_id: c.id,
        provedor: 'asaas',
        id_cobranca_externa: cobranca.id,
        valor: c.valor,
        status: 'pendente',
        pix_copia_cola: qr.payload,
        qr_code_url: `data:image/png;base64,${qr.encodedImage}`,
        link_pagamento: cobranca.invoiceUrl,
      }, { onConflict: 'provedor,id_cobranca_externa' })
      .select()
      .single()
    if (error) throw error

    return resposta({ pagamento })
  } catch (e) {
    console.error(e)
    return resposta({ erro: (e as Error).message ?? 'Erro inesperado.' }, 500)
  }
})
