import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../services/AuthContext'
import { contarPedidosAbertos } from '../services/pedidos'
import { definirDiaTeste, useDiaTeste } from '../services/diaTeste'
import { formatarData } from '../utils/formatos'

const itensMenu = [
  { para: '/', rotulo: 'Dashboard', fim: true },
  { para: '/membros', rotulo: 'Membros' },
  { para: '/contribuicoes', rotulo: 'Contribuições' },
  { para: '/pedidos-saida', rotulo: 'Pedidos de saída', contador: true },
  { para: '/avisos', rotulo: 'Avisos WhatsApp' },
]

export default function Layout() {
  const { admin, sair } = useAuth()
  const [menuAberto, setMenuAberto] = useState(false)
  const [pedidosAbertos, setPedidosAbertos] = useState(0)
  const location = useLocation()
  const diaTeste = useDiaTeste()

  // Atualiza o contador ao trocar de página e quando um pedido é atendido
  useEffect(() => {
    let ativo = true
    const atualizar = () => contarPedidosAbertos().then((n) => ativo && setPedidosAbertos(n))
    atualizar()
    window.addEventListener('pedidos-atualizados', atualizar)
    return () => {
      ativo = false
      window.removeEventListener('pedidos-atualizados', atualizar)
    }
  }, [location.pathname])

  return (
    <div className="painel">
      <aside className={`menu-lateral ${menuAberto ? 'aberto' : ''}`}>
        <div className="marca">
          <img src="/logo.svg" alt="Micro Investidor" className="marca-logo" />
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
              {item.contador && pedidosAbertos > 0 && <span className="contador">{pedidosAbertos}</span>}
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
          {diaTeste && (
            <div className="aviso-modo modo-teste faixa-dia-teste">
              <span>
                <strong>Modo teste de datas:</strong> o sistema está calculando atrasos como se hoje fosse {formatarData(diaTeste)}.
              </span>
              <button className="btn-secundario btn-pequeno" onClick={() => definirDiaTeste(null)}>Voltar para hoje</button>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
