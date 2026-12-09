// Edge Function: asaas-webhook
// Recebe os avisos do Asaas ("pagamento recebido", "estornado"...) e dá baixa
// automática. Só aceita avisos com o token secreto configurado no Asaas.

import { createClient } from 'jsr:@supabase/supabase-js@2'

// Compara textos sem vazar informação pelo tempo de resposta
function iguais(a: string, b: string) {
  if (a.length !== b.length) return false
  let diferenca = 0
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diferenca === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok', { status: 200 })

  const esperado = Deno.env.get('ASAAS_WEBHOOK_TOKEN') ?? ''
  const recebido = req.headers.get('asaas-access-token') ?? ''
  if (!esperado || !iguais(recebido, esperado)) {
    return new Response('não autorizado', { status: 401 })
  }

  const evento = await req.json().catch(() => null)
  if (!evento?.id || !evento?.event) {
    return new Response('evento inválido', { status: 400 })
  }

  const p = evento.payment ?? {}
  const pagoEm = p.clientPaymentDate || p.paymentDate || p.confirmedDate || null

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  const { data, error } = await db.rpc('processar_evento_asaas', {
    p_evento_id: String(evento.id),
    p_tipo: String(evento.event),
    p_cobranca_id: p.id ?? null,
    p_pago_em: pagoEm,
    p_valor: p.value ?? null,
  })

  if (error) {
    console.error(error)
    // Erro 500 faz o Asaas tentar de novo mais tarde
    return new Response('erro ao processar', { status: 500 })
  }

  return new Response(JSON.stringify({ resultado: data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
