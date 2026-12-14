import { useState } from 'react'
import CampoSenha from '../../components/CampoSenha'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../services/AuthContext'
import { lerMotivoSaida } from '../../services/sessao'

// Login do membro (e-mail e senha criados pela administração)
export default function MembroEntrar() {
  const { session, loading, loginFeito } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState(lerMotivoSaida)
  const [enviando, setEnviando] = useState(false)

  if (!loading && session) return <Navigate to="/membro" replace />

  async function aoEnviar(e) {
    e.preventDefault()
    setErro('')
    setEnviando(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
    setEnviando(false)
    if (error) return setErro('E-mail ou senha inválidos.')
    loginFeito()
    navigate('/membro', { replace: true })
  }

  return (
    <div className="login-fundo">
      <form className="login-cartao" onSubmit={aoEnviar}>
        <img src="/logo.svg" alt="Micro Investidor" className="login-logo" />
        <h1>Área do Investidor</h1>
        <p className="sub">Entre com o e-mail e a senha que você recebeu da igreja</p>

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
          Esqueceu a senha ou ainda não tem acesso? Fale com a administração da igreja para receber uma senha provisória.
        </p>
        <p className="dica texto-centro">
          <Link to="/login">Sou administrador</Link>
        </p>
      </form>
    </div>
  )
}
