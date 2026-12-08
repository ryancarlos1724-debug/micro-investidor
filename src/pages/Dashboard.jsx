export default function Dashboard() {
  return (
    <>
      <h1 className="titulo-pagina">Dashboard financeiro</h1>

      <div className="grade-cartoes">
        <div className="cartao-resumo">
          <span className="rotulo">Membros ativos</span>
          <strong>—</strong>
        </div>
        <div className="cartao-resumo">
          <span className="rotulo">Previsto no mês</span>
          <strong>—</strong>
        </div>
        <div className="cartao-resumo">
          <span className="rotulo">Recebido no mês</span>
          <strong>—</strong>
        </div>
        <div className="cartao-resumo">
          <span className="rotulo">Em atraso</span>
          <strong>—</strong>
        </div>
      </div>

      <p className="aviso">Os números aparecerão aqui quando as telas de membros e contribuições estiverem prontas.</p>
    </>
  )
}
