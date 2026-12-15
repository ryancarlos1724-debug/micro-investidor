// Funções de apoio para formatar e validar dados

export function somenteDigitos(texto) {
  return (texto ?? '').replace(/\D/g, '')
}

// Para comparar nomes sem ligar para acento, maiúscula ou espaço a mais
export function normalizarNome(nome) {
  return (nome ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ')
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

export function validarCnpj(cnpj) {
  const d = somenteDigitos(cnpj)
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  const calcular = (tamanho) => {
    let soma = 0
    let peso = tamanho - 7
    for (let i = 0; i < tamanho; i++) {
      soma += Number(d[i]) * peso--
      if (peso < 2) peso = 9
    }
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }
  return calcular(12) === Number(d[12]) && calcular(13) === Number(d[13])
}

// Documento do membro: CPF (pessoa) ou CNPJ (igreja/empresa)
export function tipoDocumento(doc) {
  const n = somenteDigitos(doc).length
  return n === 11 ? 'CPF' : n === 14 ? 'CNPJ' : null
}

export function validarDocumento(doc) {
  const tipo = tipoDocumento(doc)
  if (tipo === 'CPF') return validarCpf(doc)
  if (tipo === 'CNPJ') return validarCnpj(doc)
  return false
}

export function formatarCpf(doc) {
  const d = somenteDigitos(doc)
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return doc ?? ''
}

// Na listagem mostramos só parte do CPF (LGPD). CNPJ não é dado pessoal: aparece inteiro.
export function mascararCpf(doc) {
  const d = somenteDigitos(doc)
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`
  if (d.length === 14) return formatarCpf(d)
  return '—'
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

// Endereço público do site, usado nos links das mensagens de WhatsApp.
// Se o ADM estiver usando o sistema no computador (localhost), o link
// "localhost" não abre no celular do membro, então usamos o site publicado.
const SITE_PUBLICADO = 'https://investidores-do-reino-gamma.vercel.app'
export function enderecoSite() {
  const configurado = import.meta.env.VITE_SITE_URL
  if (configurado) return configurado.replace(/\/$/, '')
  const origem = window.location.origin
  if (/localhost|127\.0\.0\.1|\[::1\]/.test(origem)) return SITE_PUBLICADO
  return origem
}
