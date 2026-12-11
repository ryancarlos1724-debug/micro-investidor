// Edge Function: avisos-whatsapp
// Envia pelo WhatsApp (API oficial da Meta) os avisos de vencimento:
//   antes  = 3 dias antes do vencimento
//   dia    = no dia do vencimento
//   depois = 3 dias depois, se ainda não pagou
//
// Quem pode chamar:
//   * o agendamento diário do banco (cabeçalho x-avisos-token)
//   * um administrador logado (tela "Avisos WhatsApp"), que pode:
//       { dia: 'AAAA-MM-DD' }  -> simular outro dia (para testar)
//       { so_listar: true }    -> só mostrar quem receberia, sem enviar
//
// Modos (definidos pelos secrets do Supabase):
//   * sem WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID -> "simulação": não envia nada, só registra
//   * com WHATSAPP_NUMERO_TESTE                      -> "teste": TODAS as mensagens vão para esse número
//   * só com token e número                          -> "real": cada membro recebe no próprio WhatsApp
//
// Os textos abaixo precisam ser IGUAIS aos modelos aprovados na Meta.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-avisos-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

const TOKEN = Deno.env.get('WHATSAPP_TOKEN') ?? ''
const PHONE_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? ''
const NUMERO_TESTE = (Deno.env.get('WHATSAPP_NUMERO_TESTE') ?? '').replace(/\D/g, '')
const SITE = (Deno.env.get('SITE_URL') ?? 'https://investidores-do-reino-gamma.vercel.app').replace(/\/$/, '')

const MODELOS: Record<string, { nome: string; texto: (p: string[]) => string }> = {
  antes: {
    nome: 'aviso_antes_vencimento',
    texto: ([nome, valor, venc, link]) =>
      `Olá, ${nome}! Passando para lembrar que sua contribuição de Investidor do Reino, no valor de ${valor}, vence em ${venc}. Você pode pagar com Pix pela Área do Investidor: ${link} Deus abençoe!`,
  },
  dia: {
    nome: 'aviso_dia_vencimento',
    texto: ([nome, valor, venc, link]) =>
      `Olá, ${nome}! Sua contribuição de Investidor do Reino, no valor de ${valor}, vence hoje, ${venc}. Pague com Pix pela Área do Investidor: ${link} Deus abençoe!`,
  },
  depois: {
    nome: 'aviso_apos_vencimento',
    texto: ([nome, valor, venc, link]) =>
      `Olá, ${nome}! Ainda não identificamos o pagamento da sua contribuição de Investidor do Reino, no valor de ${valor}, que venceu em ${venc}. Se você já pagou, por favor desconsidere. Para pagar com Pix, acesse a Área do Investidor: ${link} Qualquer dúvida, fale com a administração. Deus abençoe!`,
  },
}

function moeda(v: number) {
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
function dataBr(iso: string) {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}
function hojeBrasil() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}
// Telefone no formato internacional: 55 + DDD + número
function telefoneWhats(tel: string | null) {
  const d = (tel ?? '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) return '55' + d
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d
  return null
}

async function enviarWhats(para: string, modelo: string, parametros: string[]) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: para,
      type: 'template',
      template: {
        name: modelo,
        language: { code: 'pt_BR' },
        components: [{ type: 'body', parameters: parametros.map((text) => ({ type: 'text', text })) }],
      },
    }),
  })
  const dados = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(dados?.error?.error_data?.details || dados?.error?.message || `Erro ${r.status} no WhatsApp.`)
  return dados?.messages?.[0]?.id as string | undefined
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    // 1) Quem está chamando: o agendamento do banco ou um administrador
    let porAdmin = false
    const tokenAgendamento = req.headers.get('x-avisos-token')
    if (tokenAgendamento) {
      const { data: cfg } = await db.from('configuracao_interna').select('valor').eq('chave', 'avisos_token').maybeSingle()
      if (!cfg?.valor || cfg.valor !== tokenAgendamento) return resposta({ erro: 'Sem permissão.' }, 403)
    } else {
      const authHeader = req.headers.get('Authorization') ?? ''
      const comoUsuario = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      })
      const { data: u } = await comoUsuario.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''))
      if (!u?.user) return resposta({ erro: 'Faça login novamente.' }, 401)
      const { data: ehAdmin } = await comoUsuario.rpc('eh_admin')
      if (!ehAdmin) return resposta({ erro: 'Sem permissão.' }, 403)
      porAdmin = true
    }

    const corpo = await req.json().catch(() => ({}))
    const dia = porAdmin && /^\d{4}-\d{2}-\d{2}$/.test(corpo?.dia ?? '') ? corpo.dia : hojeBrasil()
    const soListar = porAdmin && corpo?.so_listar === true

    const modo = !TOKEN || !PHONE_ID ? 'simulacao' : NUMERO_TESTE ? 'teste' : 'real'

    // 2) Quem deve receber aviso nesse dia
    const { data: lista, error } = await db.rpc('avisos_do_dia', { p_dia: dia })
    if (error) throw error

    const link = `${SITE}/membro`
    const itens = (lista ?? []).map((a: Record<string, unknown>) => {
      const parametros = [
        String(a.nome).split(' ')[0],
        moeda(Number(a.valor)),
        dataBr(String(a.vencimento)),
        link,
      ]
      return { ...a, parametros, mensagem: MODELOS[a.tipo as string].texto(parametros) }
    })

    if (soListar) return resposta({ modo, dia, avisos: itens })

    // 3) Envia um por um e registra o resultado
    const resultados = []
    for (const a of itens) {
      const destino = modo === 'teste' ? NUMERO_TESTE : telefoneWhats(a.telefone as string)
      let status = modo === 'simulacao' ? 'simulado' : modo === 'teste' ? 'teste' : 'enviado'
      let erroEnvio: string | null = null
      let idMensagem: string | null = null

      if (!destino) {
        status = 'erro'
        erroEnvio = 'Telefone do membro ausente ou inválido.'
      } else if (modo !== 'simulacao') {
        try {
          idMensagem = (await enviarWhats(destino, MODELOS[a.tipo as string].nome, a.parametros)) ?? null
        } catch (e) {
          status = 'erro'
          erroEnvio = (e as Error).message
        }
      }

      const { error: erroRegistro } = await db.from('avisos_whatsapp').insert({
        contribuicao_id: a.contribuicao_id,
        membro_id: a.membro_id,
        tipo: a.tipo,
        dia_referencia: dia,
        telefone: destino,
        mensagem: a.mensagem,
        status,
        erro: erroEnvio,
        id_mensagem: idMensagem,
        disparado_por: porAdmin ? 'administrador' : 'agendamento',
      })
      // Se dois disparos rodarem juntos, o banco impede o registro duplicado
      if (erroRegistro && erroRegistro.code !== '23505') console.error(erroRegistro)

      resultados.push({ nome: a.nome, tipo: a.tipo, status, erro: erroEnvio })
    }

    return resposta({ modo, dia, enviados: resultados })
  } catch (e) {
    console.error(e)
    return resposta({ erro: (e as Error).message ?? 'Erro inesperado.' }, 500)
  }
})
