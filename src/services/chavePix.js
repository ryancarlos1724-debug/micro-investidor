import { supabase } from './supabase'
import { somenteDigitos, validarCnpj, validarCpf } from '../utils/formatos'

// Chave Pix da igreja, usada nas mensagens de aviso (SQL 018).

const FALTA_SQL = 'Para usar a chave Pix nas mensagens, rode o SQL 018 no Supabase.'

function traduzir(error) {
  return /config_pix|salvar_chave_pix/.test(error.message ?? '') ? FALTA_SQL : error.message
}

// Devolve { tipo, chave } no formato que o banco reconhece, ou null se não for uma chave válida
export function lerChavePix(texto) {
  const t = (texto ?? '').trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return { tipo: 'E-mail', chave: t.toLowerCase() }
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t)) return { tipo: 'Chave aleatória', chave: t.toLowerCase() }
  if (!/^[\d\s().+/-]+$/.test(t)) return null
  const d = somenteDigitos(t)
  if (t.startsWith('+')) return /^55\d{10,11}$/.test(d) ? { tipo: 'Telefone', chave: '+' + d } : null
  if (validarCnpj(d)) return { tipo: 'CNPJ', chave: d }
  if (validarCpf(d)) return { tipo: 'CPF', chave: d }
  // No Pix, a chave de telefone leva +55
  if (/^[1-9]{2}9\d{8}$/.test(d)) return { tipo: 'Telefone', chave: '+55' + d }
  return null
}

export async function buscarChavePix() {
  const { data, error } = await supabase.from('config_pix').select('chave, recebedor').maybeSingle()
  if (error) throw new Error(traduzir(error))
  return data
}

export async function salvarChavePix(chave, recebedor) {
  const { error } = await supabase.rpc('salvar_chave_pix', { p_chave: chave, p_recebedor: recebedor })
  if (error) throw new Error(traduzir(error))
}
