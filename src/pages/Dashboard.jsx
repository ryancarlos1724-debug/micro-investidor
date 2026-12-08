import { useAuth } from '../services/AuthContext'

export default function Dashboard() {
  const { admin, sair } = useAuth()

  return (
    <div className="painel">
      <aside className="menu-lateral">
        <h2>Investidores do Reino</h2>
        <p>Dashboard</p>
      </aside>
      <div className="conteudo">
        <header className="cabecalho">
          <span>Olá, {admin?.nome ?? 'Administrador'}</span>
          <button onClick={sair}>Sair</button>
        </header>
        <main className="pagina">
          <h1>Dashboard financeiro</h1>
          <p>Login funcionando. Próximo passo: membros e contribuições.</p>
        </main>
      </div>
    </div>
  )
}