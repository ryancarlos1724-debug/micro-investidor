import { useState } from 'react'
import CampoSenha from '../components/CampoSenha'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../services/AuthContext'
import { lerMotivoSaida } from '../services/sessao'

export default function Login() {
  const { entrar } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState(lerMotivoSaida)
  const [enviando, setEnviando] = useState(false)

  async function aoEnviar(e) {
    e.preventDefault()
    setErro('')
    setEnviando(true)
    try {
      await entrar(email.trim(), senha)
      navigate('/', { replace: true })
    } catch (err) {
      setErro(err.message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="login-fundo">
      <form className="login-cartao" onSubmit={aoEnviar}>
        <img src="/logo.svg" alt="Micro Investidor" className="login-logo" />
        <h1>Investidores do Reino</h1>
        <p className="sub">Acesso administrativo</p>

        {erro && <div className="erro">{erro}</div>}

        <div className="campo">
          <label htmlFor="email">E-mail</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
        </div>
        <div className="campo">
          <label htmlFor="senha">Senha</label>
          <CampoSenha id="senha" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" />
        </div>

        <button className="btn-principal" disabled={enviando}>
          {enviando ? 'Entrando...' : 'Entrar'}
        </button>
        <p className="dica texto-centro">
          É Investidor? <Link to="/membro/entrar">Entre na Área do Investidor</Link>
        </p>
      </form>
    </div>
  )
}