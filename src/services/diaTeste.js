import { useSyncExternalStore } from 'react'
import { hojeIso } from '../utils/formatos'

// "Dia de teste": quando o ADM escolhe outro dia na tela de Avisos,
// o sistema inteiro (Dashboard, Contribuições) passa a calcular
// "atrasado" como se hoje fosse aquele dia. Fica só nesta aba do navegador
// e some ao clicar em "Voltar para hoje" ou ao fechar a aba.
const CHAVE = 'dia-teste'
const EVENTO = 'dia-teste-mudou'

function lerDiaTeste() {
  const d = sessionStorage.getItem(CHAVE)
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d !== hojeIso() ? d : null
}

// Data usada como "hoje" nas contas de atraso
export function diaDeReferencia() {
  return lerDiaTeste() ?? hojeIso()
}

export function definirDiaTeste(dia) {
  if (!dia || dia === hojeIso()) sessionStorage.removeItem(CHAVE)
  else sessionStorage.setItem(CHAVE, dia)
  window.dispatchEvent(new Event(EVENTO))
}

function assinar(aoMudar) {
  window.addEventListener(EVENTO, aoMudar)
  return () => window.removeEventListener(EVENTO, aoMudar)
}

// Dia de teste ativo (ou null). Atualiza a tela quando muda.
export function useDiaTeste() {
  return useSyncExternalStore(assinar, lerDiaTeste)
}

// "Hoje" que as telas devem usar (dia de teste ou hoje de verdade)
export function useDiaReferencia() {
  return useDiaTeste() ?? hojeIso()
}
