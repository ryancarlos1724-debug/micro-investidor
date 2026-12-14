import { supabase } from './supabase'
import { enderecoSite } from '../utils/formatos'

export const STATUS_PEDIDO = {
  pendente: 'Aguardando contato',
  contatado: 'Contatado',
  permaneceu: 'Permaneceu',
  desligado: 'Desligado',
}

// Quantos pedidos de saída ainda precisam de atenção
export async function contarPedidosAbertos() {
  const { count, error } = await supabase
    .from('solicitacoes_saida')
    .select('id', { count: 'exact', head: true })
    .in('status', ['pendente', 'contatado'])
  if (error) return 0
  return count ?? 0
}

// Avisa o menu lateral para atualizar o contador
export function avisarPedidosAtualizados() {
  window.dispatchEvent(new Event('pedidos-atualizados'))
}

export function linkSaida(token) {
  return `${enderecoSite()}/saida/${token}`
}

export function linkWhatsApp(telefone) {
  const d = (telefone ?? '').replace(/\D/g, '')
  if (d.length < 10) return null
  return `https://wa.me/55${d}`
}
