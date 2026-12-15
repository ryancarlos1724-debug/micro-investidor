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
async function mensagemDeErro(error) {
  try {
    const corpo = await error.context.json()
    if (corpo?.erro) return corpo.erro
  } catch {
    // sem corpo legível
  }
  if (error?.message?.includes('Failed to send')) {
    return `Não foi possível falar com o servidor. Verifique se a função "${FUNCAO}" foi publicada no Supabase.`
  }
  return error?.message ?? 'Erro ao gerar o Pix.'
}

async function chamar(corpo) {
  const { data, error } = await supabase.functions.invoke(FUNCAO, { body: corpo })
  if (error) return { erro: await mensagemDeErro(error) }
  return data
}

// Evita pedir o mesmo Pix duas vezes ao mesmo tempo (ex.: duplo clique ou
// o React abrindo a janela duas vezes no modo de desenvolvimento)
const emAndamento = new Map()

// Devolve { pagamento }, { pago: true } ou { erro }
export function pedirPix(contribuicaoId) {
  if (!emAndamento.has(contribuicaoId)) {
    const pedido = chamar({ contribuicao_id: contribuicaoId }).finally(() => emAndamento.delete(contribuicaoId))
    emAndamento.set(contribuicaoId, pedido)
  }
  return emAndamento.get(contribuicaoId)
}

// Pergunta se o Pix já foi pago (só o Mercado Pago tem esta consulta)
export async function pixFoiPago(contribuicaoId) {
  if (PROVEDOR_PIX !== 'mercadopago') return false
  const r = await chamar({ contribuicao_id: contribuicaoId, conferir: true })
  return r?.pago === true
}
