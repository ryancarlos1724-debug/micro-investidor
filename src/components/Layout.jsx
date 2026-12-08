import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../services/AuthContext'

const itensMenu = [
  { para: '/', rotulo: 'Dashboard', fim: true },
  { para: '/membros', rotulo: 'Membros' },
  { para: '/contribuicoes', rotulo: 'Contribuições' },
]

export default function Layout() {
  const { admin, sair } = useAuth()
  const [menuAberto, setMenuAberto] = useState(false)

  return (
    <div className="painel">
      <aside className={`menu-lateral ${menuAberto ? 'aberto' : ''}`}>
        <div className="marca">
          <img src="/logo.png" alt="" className="marca-logo" />
          <span>Investidores do Reino</span>
        </div>

        <nav className="navegacao">
          {itensMenu.map((item) => (
            <NavLink
              key={item.para}
              to={item.para}
              end={item.fim}
              className={({ isActive }) => `nav-item ${isActive ? 'ativo' : ''}`}
              onClick={() => setMenuAberto(false)}
            >
              {item.rotulo}
            </NavLink>
          ))}
        </nav>
      </aside>

      {menuAberto && <div className="sombra-menu" onClick={() => setMenuAberto(false)} />}

      <div className="conteudo">
        <header className="cabecalho">
          <button
            className="btn-menu"
            onClick={() => setMenuAberto(!menuAberto)}
            aria-label="Abrir menu"
          >
            ☰
          </button>
          <span className="saudacao">Olá, {admin?.nome ?? 'Administrador'}</span>
          <button className="btn-sair" onClick={sair}>Sair</button>
        </header>

        <main className="pagina">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
