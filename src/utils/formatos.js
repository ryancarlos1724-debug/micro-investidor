// Funções de apoio para formatar e validar dados

export function somenteDigitos(texto) {
  return (texto ?? '').replace(/\D/g, '')
}

export function formatarMoeda(valor) {
  if (valor === null || valor === undefined || valor === '') return '—'
  return Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

// Converte "1.234,56" ou "100" ou "100.5" em número. Retorna NaN se inválido.
export function converterValor(texto) {
  let t = (texto ?? '').toString().trim().replace(/[R$\s]/g, '')
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN
  return Number(t)
}

export function validarCpf(cpf) {
  const d = somenteDigitos(cpf)
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  for (let t = 9; t < 11; t++) {
    let soma = 0
    for (let i = 0; i < t; i++) soma += Number(d[i]) * (t + 1 - i)
    const digito = ((soma * 10) % 11) % 10
    if (digito !== Number(d[t])) return false
  }
  return true
}

export function formatarCpf(cpf) {
  const d = somenteDigitos(cpf)
  if (d.length !== 11) return cpf ?? ''
  return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
}

// Na listagem mostramos só parte do CPF (LGPD)
export function mascararCpf(cpf) {
  const d = somenteDigitos(cpf)
  if (d.length !== 11) return '—'
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`
}

export function formatarTelefone(tel) {
  const d = somenteDigitos(tel)
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3')
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3')
  return tel || '—'
}

export function formatarData(dataIso) {
  if (!dataIso) return '—'
  const [ano, mes, dia] = dataIso.slice(0, 10).split('-')
  return `${dia}/${mes}/${ano}`
}

export function hojeIso() {
  const d = new Date()
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mes}-${dia}`
}
