import { supabase } from './supabase'

// Interruptor do Pix: false esconde os botões e tira o Pix das mensagens.
// Ligar (true) só quando o Pix de verdade estiver configurado.
export const PIX_ATIVO = false

// Quem gera os Pix novos: 'asaas' ou 'mercadopago'.
// Trocar para 'mercadopago' só depois de configurar as funções no Supabase.
export const PROVEDOR_PIX = import.meta.env.VITE_PROVEDOR_PIX ?? 'asaas'
export const NOME_PROVEDOR = PROVEDOR_PIX === 'mercadopago' ? 'Mercado Pago' : 'Asaas'
const FUNCAO = `${PROVEDOR_PIX}-criar-pix`

// Lê a mensagem de erro devolvida pela Edge Function
async function mensagemDeErro(error, funcao) {
  try {
    const corpo = await error.context.json()
    if (corpo?.erro) return corpo.erro
  } catch {
    // sem corpo legível
  }
  if (error?.message?.includes('Failed to send')) {
    return `Não foi possível falar com o servidor. Verifique se a função "${funcao}" foi publicada no Supabase.`
  }
  return error?.message ?? 'Erro ao gerar o Pix.'
}

async function chamar(funcao, corpo) {
  const { data, error } = await supabase.functions.invoke(funcao, { body: corpo })
  if (error) return { erro: await mensagemDeErro(error, funcao) }
  return data
}

// Evita pedir o mesmo Pix duas vezes ao mesmo tempo (ex.: duplo clique ou
// o React abrindo a janela duas vezes no modo de desenvolvimento)
const emAndamento = new Map()

// Devolve { pagamento }, { pago: true } ou { erro }
export function pedirPix(contribuicaoId) {
  if (!emAndamento.has(contribuicaoId)) {
    const pedido = chamar(FUNCAO, { contribuicao_id: contribuicaoId }).finally(() => emAndamento.delete(contribuicaoId))
    emAndamento.set(contribuicaoId, pedido)
  }
  return emAndamento.get(contribuicaoId)
}

// Antes de dar baixa manual ou cancelar: cancela o Pix do Mercado Pago que
// ainda estiver aberto, para ninguém pagar de novo.
// Devolve { livre: true }, { pago: true } (acabou de ser pago) ou { erro }
export async function encerrarPixAberto(contribuicaoId) {
  const { data, error } = await supabase
    .from('pagamentos')
    .select('id')
    .eq('contribuicao_id', contribuicaoId)
    .eq('provedor', 'mercadopago')
    .eq('status', 'pendente')
    .limit(1)
  if (error) return { erro: error.message }
  if (data.length === 0) return { livre: true }
  const r = await chamar('mercadopago-criar-pix', { contribuicao_id: contribuicaoId, encerrar: true })
  if (r?.pago) return { pago: true }
  if (r?.encerrado) return { livre: true }
  return { erro: r?.erro ?? 'Não foi possível cancelar o Pix.' }
}

// Pergunta se o Pix já foi pago (só o Mercado Pago tem esta consulta)
export async function pixFoiPago(contribuicaoId) {
  if (PROVEDOR_PIX !== 'mercadopago') return false
  const r = await chamar(FUNCAO, { contribuicao_id: contribuicaoId, conferir: true })
  return r?.pago === true
}
