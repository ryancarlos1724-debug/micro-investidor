// Edge Function: mercadopago-webhook
// Recebe os avisos do Mercado Pago e aprova o pagamento automaticamente.
// Segurança: confere a assinatura secreta E pergunta ao próprio Mercado Pago
// a situação real (nunca confia no conteúdo do aviso).
//
// Secrets: MERCADOPAGO_ACCESS_TOKEN e MERCADOPAGO_WEBHOOK_SECRET
// No painel do Supabase, esta função precisa ficar com "Verify JWT" DESLIGADO.

import { createClient } from 'jsr:@supabase/supabase-js@2'

// Compara textos sem vazar informação pelo tempo de resposta
function iguais(a: string, b: string) {
  if (a.length !== b.length) return false
  let diferenca = 0
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diferenca === 0
}

async function hmac(segredo: string, texto: string) {
  const bytes = new TextEncoder()
  const chave = await crypto.subtle.importKey('raw', bytes.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const h = await crypto.subtle.sign('HMAC', chave, bytes.encode(texto))
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function assinaturaValida(req: Request, id: string) {
  const segredo = Deno.env.get('MERCADOPAGO_WEBHOOK_SECRET') ?? ''
  const partes = Object.fromEntries(
    (req.headers.get('x-signature') ?? '').split(',').map((p) => p.split('=').map((t) => t.trim())),
  )
  if (!segredo || !partes.ts || !partes.v1) return false
  const requestId = req.headers.get('x-request-id')
  // O Mercado Pago pode assinar com o código em minúsculas
  for (const x of [id, id.toLowerCase()]) {
    const texto = `id:${x};${requestId ? `request-id:${requestId};` : ''}ts:${partes.ts};`
    if (iguais(await hmac(segredo, texto), partes.v1)) return true
  }
  return false
}

// Traduz a situação do Mercado Pago para a do sistema (igual no criar-pix)
function situacaoDaOrder(o: { status?: string; status_detail?: string }) {
  if (o.status === 'processed') return 'pago'
  if (o.status === 'refunded') return 'estornado'
  if (o.status === 'charged_back' && o.status_detail !== 'reimbursed') return 'estornado'
  if (['canceled', 'cancelled', 'expired', 'failed'].includes(o.status ?? '')) return 'cancelado'
  return 'pendente'
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok', { status: 200 })

  const id = new URL(req.url).searchParams.get('data.id') ?? ''
  if (!(await assinaturaValida(req, id))) return new Response('não autorizado', { status: 401 })

  const aviso = await req.json().catch(() => null)
  if (aviso?.type !== 'order') return new Response('ignorado', { status: 200 })

  // O código do corpo mantém as maiúsculas; tem que ser o mesmo que foi assinado
  const orderId = String(aviso?.data?.id ?? id)
  if (orderId.toLowerCase() !== id.toLowerCase()) return new Response('aviso inválido', { status: 400 })

  const r = await fetch(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Bearer ${Deno.env.get('MERCADOPAGO_ACCESS_TOKEN') ?? ''}` },
  })
  // 404: simulação do painel do Mercado Pago (código inventado). Responde ok.
  if (r.status === 404) return new Response('order não encontrada', { status: 200 })
  if (!r.ok) {
    console.error('Mercado Pago', r.status, await r.text())
    return new Response('erro ao consultar', { status: 500 }) // o Mercado Pago tenta de novo
  }
  const order = await r.json()

  const situacao = situacaoDaOrder(order)
  const referencia = String(order.external_reference ?? '')
  if (situacao === 'pendente' || !/^[0-9a-f-]{36}$/i.test(referencia)) {
    return new Response('ignorado', { status: 200 })
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data, error } = await db.rpc('aplicar_situacao_mercadopago', {
    p_cobranca_id: order.id,
    p_contribuicao_id: referencia,
    p_situacao: situacao,
    p_valor_pago: order.total_paid_amount ?? null,
    p_pago_em: order.last_updated_date ?? null,
    p_detalhe: `${order.status}/${order.status_detail}`,
  })
  if (error) {
    console.error(error)
    return new Response('erro ao processar', { status: 500 })
  }
  return new Response(JSON.stringify({ resultado: data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
