// Edge Function: mercadopago-criar-pix
// Gera (ou reaproveita) o Pix de uma contribuição no Mercado Pago (API Orders)
// e confere se ele já foi pago. O Access Token fica SOMENTE nos secrets.
//
// Secrets: MERCADOPAGO_ACCESS_TOKEN (obrigatório)
//          MERCADOPAGO_TESTE = sim  (só com credenciais de TESTE: o Pix é aprovado sozinho)
//          MERCADOPAGO_EMAIL_PADRAO (opcional: usado quando o membro não tem e-mail)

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

const MP_TOKEN = Deno.env.get('MERCADOPAGO_ACCESS_TOKEN') ?? ''
const TESTE = (Deno.env.get('MERCADOPAGO_TESTE') ?? '').toLowerCase() === 'sim'
const EMAIL_PADRAO = Deno.env.get('MERCADOPAGO_EMAIL_PADRAO') ?? ''

class ErroMp extends Error {
  codigo: number
  constructor(mensagem: string, codigo: number) {
    super(mensagem)
    this.codigo = codigo
  }
}

async function mercadoPago(caminho: string, opcoes: { method?: string; body?: string; chave?: string } = {}) {
  const r = await fetch('https://api.mercadopago.com' + caminho, {
    method: opcoes.method ?? 'GET',
    body: opcoes.body,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${MP_TOKEN}`,
      ...(opcoes.chave ? { 'X-Idempotency-Key': opcoes.chave } : {}),
    },
  })
  const dados = await r.json().catch(() => ({}))
  if (!r.ok) {
    console.error('Mercado Pago', r.status, JSON.stringify(dados))
    const msg = dados?.errors?.[0]?.message ?? dados?.message
    throw new ErroMp(`Mercado Pago: ${msg || `erro ${r.status}`}`, r.status)
  }
  return dados
}

// Traduz a situação do Mercado Pago para a do sistema (igual no webhook)
function situacaoDaOrder(o: { status?: string; status_detail?: string }) {
  if (o.status === 'processed') return 'pago'
  if (o.status === 'refunded') return 'estornado'
  if (o.status === 'charged_back' && o.status_detail !== 'reimbursed') return 'estornado'
  if (['canceled', 'cancelled', 'expired', 'failed'].includes(o.status ?? '')) return 'cancelado'
  return 'pendente'
}

// Mesmo pedido = mesma chave: clique duplo não cria duas cobranças
async function chaveUnica(texto: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405)

  try {
    if (!MP_TOKEN) {
      return resposta({ erro: 'O Mercado Pago não foi configurado no servidor (MERCADOPAGO_ACCESS_TOKEN).' }, 500)
    }

    // 1) Quem está pedindo precisa estar logado (administrador ou o próprio membro)
    const authHeader = req.headers.get('Authorization') ?? ''
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const comoUsuario = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    })
    const { data: u } = await comoUsuario.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''))
    if (!u?.user) return resposta({ erro: 'Faça login novamente.' }, 401)
    const { data: ehAdmin } = await comoUsuario.rpc('eh_admin')

    // 2) Qual contribuição. "conferir" = só pergunta se o Pix já foi pago
    // "encerrar" = cancela o Pix aberto (só administrador, antes da baixa manual)
    const { contribuicao_id, conferir, encerrar } = await req.json().catch(() => ({}))
    if (!/^[0-9a-f-]{36}$/i.test(contribuicao_id ?? '')) return resposta({ erro: 'Contribuição inválida.' }, 400)

    const db = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const { data: c, error: erroContrib } = await db
      .from('contribuicoes')
      .select('id, valor, status, competencia, membros ( id, nome, email, user_id )')
      .eq('id', contribuicao_id)
      .maybeSingle()
    if (erroContrib) throw erroContrib

    // deno-lint-ignore no-explicit-any
    const m = c?.membros as any
    if (!ehAdmin && m?.user_id !== u.user.id) return resposta({ erro: 'Sem permissão.' }, 403)
    if (!c) return resposta({ erro: 'Contribuição não encontrada.' }, 404)
    if (encerrar && !ehAdmin) return resposta({ erro: 'Sem permissão.' }, 403)
    if (c.status === 'pago') return resposta({ pago: true })
    if (c.status === 'cancelado') return resposta({ erro: 'Esta contribuição está cancelada.' }, 400)

    if (!ehAdmin && !conferir) {
      await db.from('atividades_membro').insert({
        membro_id: m.id,
        origem: 'membro',
        acao: 'abriu_pix',
        detalhes: { contribuicao_id: c.id, competencia: c.competencia, valor: c.valor },
        feito_por: u.user.id,
      })
    }

    // 3) Já existe um Pix em aberto? Confere no Mercado Pago como ele está
    const { data: anteriores, error: erroPag } = await db
      .from('pagamentos')
      .select('*')
      .eq('contribuicao_id', c.id)
      .eq('provedor', 'mercadopago')
      .order('created_at', { ascending: false })
    if (erroPag) throw erroPag

    const aberto = anteriores?.find((p) => p.status === 'pendente')
    if (aberto) {
      let situacao = 'pendente'
      const caminho = `/v1/orders/${encodeURIComponent(aberto.id_cobranca_externa)}`
      // deno-lint-ignore no-explicit-any
      let order: any = null
      try {
        order = await mercadoPago(caminho)
        situacao = situacaoDaOrder(order)
        if (encerrar && situacao === 'pendente') {
          order = await mercadoPago(`${caminho}/cancel`, { method: 'POST', chave: crypto.randomUUID() })
          situacao = 'cancelado'
        }
      } catch (e) {
        // Não existe nesta conta (ex.: Pix criado com credenciais de teste): gera outro
        if ((e as ErroMp).codigo === 404) situacao = 'cancelado'
        else throw e
      }
      if (situacao !== 'pendente') {
        const { data: resultado, error } = await db.rpc('aplicar_situacao_mercadopago', {
          p_cobranca_id: aberto.id_cobranca_externa,
          p_contribuicao_id: c.id,
          p_situacao: situacao,
          p_valor_pago: order?.total_paid_amount ?? null,
          p_pago_em: order?.last_updated_date ?? null,
          p_detalhe: order ? `${order.status}/${order.status_detail}` : 'nao_encontrado',
        })
        if (error) throw error
        if (situacao === 'pago') {
          if (resultado === 'valor_divergente') {
            return resposta({ erro: 'O Pix foi pago com valor diferente. A administração precisa conferir.' }, 409)
          }
          return resposta({ pago: true })
        }
      } else if (!conferir && aberto.pix_copia_cola) {
        return resposta({ pagamento: aberto })
      }
    }
    if (encerrar) return resposta({ encerrado: true })
    if (conferir) return resposta({ pago: false })

    // 4) Cria o Pix (vale por 7 dias)
    const email = TESTE ? 'test_payer@example.com' : (m?.email || EMAIL_PADRAO)
    if (!email) {
      return resposta({
        erro: ehAdmin
          ? `Cadastre o e-mail de ${m?.nome ?? 'membro'} para gerar o Pix (o Mercado Pago exige).`
          : 'Seu e-mail não está no cadastro, e ele é obrigatório para o Pix. Fale com a administração da igreja.',
      }, 400)
    }
    const valor = Number(c.valor).toFixed(2)
    const corpo = JSON.stringify({
      type: 'online',
      processing_mode: 'automatic',
      external_reference: c.id,
      total_amount: valor,
      payer: TESTE ? { email, first_name: 'APRO' } : { email },
      transactions: {
        payments: [{
          amount: valor,
          payment_method: { id: 'pix', type: 'bank_transfer' },
          expiration_time: 'P7D',
        }],
      },
    })
    const tentativa = anteriores?.length ?? 0 // muda só quando um Pix anterior foi encerrado
    const order = await mercadoPago('/v1/orders', {
      method: 'POST',
      body: corpo,
      chave: await chaveUnica(`${tentativa}|${corpo}`),
    })
    const pix = order?.transactions?.payments?.[0]?.payment_method
    if (!order?.id || !pix?.qr_code) throw new Error('O Mercado Pago não devolveu o código Pix. Tente novamente.')

    const { data: pagamento, error } = await db.rpc('salvar_pix_mercadopago', {
      p_contribuicao_id: c.id,
      p_cobranca_id: order.id,
      p_valor: c.valor,
      p_copia_cola: pix.qr_code,
      p_qr_code: pix.qr_code_base64 ? `data:image/png;base64,${pix.qr_code_base64}` : null,
      p_link: pix.ticket_url ?? null,
    }).single()
    if (error) throw error

    return resposta({ pagamento })
  } catch (e) {
    console.error(e)
    return resposta({ erro: (e as Error).message ?? 'Erro inesperado.' }, 500)
  }
})
