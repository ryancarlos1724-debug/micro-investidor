// Cartão de total que, ao ser clicado, mostra quem está naquele número
export default function CartaoResumo({ rotulo, valor, classe = '', aberto = false, acao = 'Ver quem são', onClick }) {
  return (
    <button type="button" className={`cartao-resumo cartao-clicavel ${aberto ? 'aberto' : ''}`} aria-pressed={aberto} onClick={onClick}>
      <span className="rotulo">{rotulo}</span>
      <strong className={classe}>{valor}</strong>
      <span className="ver-lista">{aberto ? 'Fechar lista' : acao}</span>
    </button>
  )
}
