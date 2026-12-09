import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../services/supabase'

// Página pública (sem login): o membro abre pelo link pessoal
export default function SolicitarSaida() {
  const { token } = useParams()
  const [estado, setEstado] = useState('carregando') // carregando | invalido | ja_pedido | formulario | enviado
  const [nome, setNome] = useState('')
  const [quer, setQuer] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let ativo = true
    async function consultar() {
      const tokenValido = /^[0-9a-f-]{36}$/i.test(token ?? '')
      if (!tokenValido) return setEstado('invalido')
      const { data, error } = await supabase.rpc('consultar_link_saida', { p_token: token })
      if (!ativo) return
      if (error || !data || data.length === 0) return setEstado('invalido')
      setNome(data[0].primeiro_nome)
      setEstado(data[0].pedido_aberto ? 'ja_pedido' : 'formulario')
    }
    consultar()
    return () => {
      ativo = false
    }
  }, [token])

  async function aoEnviar(e) {
    e.preventDefault()
    if (!quer) return setErro('Marque a opção "Quero deixar de ser Investidor".')
    if (motivo.trim().length < 3) return setErro('Escreva o motivo, por favor.')
    setErro('')
    setEnviando(true)
    const { error } = await supabase.rpc('solicitar_saida', { p_token: token, p_motivo: motivo })
    setEnviando(false)
    if (error) return setErro(error.message)
    setEstado('enviado')
  }

  return (
    <div className="login-fundo">
      <div className="login-cartao cartao-publico">
        <img src="/logo.png" alt="Investidores do Reino" className="login-logo logo-publico" />

        {estado === 'carregando' && <p className="sub">Carregando...</p>}

        {estado === 'invalido' && (
          <>
            <h1>Link inválido</h1>
            <p className="sub">Este link não é válido ou expirou. Fale com a administração da igreja.</p>
          </>
        )}

        {estado === 'ja_pedido' && (
          <>
            <h1>Pedido já recebido</h1>
            <p className="sub">Olá, {nome}! Já recebemos seu pedido. Em breve um administrador entrará em contato com você.</p>
          </>
        )}

        {estado === 'enviado' && (
          <>
            <h1>Pedido enviado</h1>
            <p className="sub">
              Obrigado, {nome}. Recebemos sua solicitação e um administrador entrará em contato com você em breve.
            </p>
          </>
        )}

        {estado === 'formulario' && (
          <form onSubmit={aoEnviar}>
            <h1>Olá, {nome}!</h1>
            <p className="sub">Solicitações sobre sua participação como Investidor do Reino.</p>

            {erro && <div className="erro">{erro}</div>}

            <label className="opcao-saida">
              <input type="checkbox" checked={quer} onChange={(e) => setQuer(e.target.checked)} />
              <span>Quero deixar de ser Investidor</span>
            </label>

            {quer && (
              <div className="campo">
                <label htmlFor="motivo">Motivo *</label>
                <textarea
                  id="motivo"
                  rows="4"
                  maxLength={1000}
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Conte para nós o motivo. Um administrador entrará em contato."
                  required
                />
              </div>
            )}

            <button className="btn-principal" disabled={enviando || !quer}>
              {enviando ? 'Enviando...' : 'Enviar pedido'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
