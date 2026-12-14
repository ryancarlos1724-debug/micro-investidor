import { useState } from 'react'
import CampoSenha from '../../components/CampoSenha'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../services/AuthContext'

// primeiroAcesso = senha provisória: o membro precisa criar a própria senha
export default function TrocarSenha({ primeiroAcesso = false, aoTerminar }) {
  const { sair } = useAuth()
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  async function aoEnviar(e) {
    e.preventDefault()
    if (senha.length < 8) return setErro('A senha precisa ter pelo menos 8 caracteres.')
    if (senha !== confirmacao) return setErro('As duas senhas não são iguais.')
    setErro('')
    setSalvando(true)
    const { error } = await supabase.auth.updateUser({ password: senha, data: { trocar_senha: false } })
    setSalvando(false)
    if (error) {
      return setErro(
        /different from the old/i.test(error.message)
          ? 'A nova senha precisa ser diferente da senha provisória.'
          : 'Não foi possível trocar a senha: ' + error.message,
      )
    }
    supabase.rpc('membro_registrar_acao', { p_acao: 'trocou_senha' })
    aoTerminar?.()
  }

  return (
    <div className="login-fundo">
      <form className="login-cartao" onSubmit={aoEnviar}>
        <img src="/logo.svg" alt="Micro Investidor" className="login-logo" />
        <h1>{primeiroAcesso ? 'Crie sua senha' : 'Trocar senha'}</h1>
        <p className="sub">
          {primeiroAcesso
            ? 'Bem-vindo! Para sua segurança, troque a senha provisória por uma senha só sua.'
            : 'Escolha uma senha nova.'}
        </p>

        {erro && <div className="erro">{erro}</div>}

        <div className="campo">
          <label htmlFor="nova">Nova senha (mínimo 8 caracteres)</label>
          <CampoSenha id="nova" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" />
        </div>
        <div className="campo">
          <label htmlFor="confirma">Repita a nova senha</label>
          <CampoSenha id="confirma" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} autoComplete="new-password" />
        </div>

        <button className="btn-principal" disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar senha'}
        </button>
        <button
          type="button"
          className="btn-secundario btn-largo"
          onClick={primeiroAcesso ? sair : aoTerminar}
          disabled={salvando}
        >
          {primeiroAcesso ? 'Sair' : 'Cancelar'}
        </button>
      </form>
    </div>
  )
}
