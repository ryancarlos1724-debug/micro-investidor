import { useEffect } from 'react'

// Animação logo depois do login:
// a seta do logo sobe do meio da tela até o lugar dela e o nome
// "Investidores do Reino" aparece ao lado. Depois a tela some sozinha.
// Usa o mesmo /logo.png cortado em duas partes (seta | nome).
const DURACAO_MS = 2600

export default function AnimacaoEntrada({ aoTerminar }) {
  useEffect(() => {
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const t = setTimeout(aoTerminar, reduzir ? 600 : DURACAO_MS)
    return () => clearTimeout(t)
  }, [aoTerminar])

  return (
    <div className="entrada-fundo" aria-hidden="true">
      <div className="entrada-logo">
        <img src="/logo.png" alt="" className="entrada-seta" />
        <img src="/logo.png" alt="" className="entrada-nome" />
      </div>
    </div>
  )
}
