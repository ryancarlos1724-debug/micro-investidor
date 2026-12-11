import { useState } from 'react'
import { supabase } from '../../services/supabase'

const SITUACAO = {
  pendente: 'Recebido — aguardando contato da administração',
  contatado: 'A administração já entrou em contato',
  permaneceu: 'Você decidiu continuar como Investidor',
  desligado: 'Sua saída foi concluída',
}

export default function PedidoSaidaMembro({ pedido, ativo, aoEnviar }) {
  const [quer, setQuer] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  const aberto = pedido && ['pendente', 'contatado'].includes(pedido.status)

  async function enviar(e) {
    e.preventDefault()
    if (!quer) return setErro('Marque a opção "Quero deixar de ser Investidor".')
    if (motivo.trim().length < 3) return setErro('Escreva o motivo, por favor.')
    setErro('')
    setEnviando(true)
    const { error } = await supabase.rpc('membro_solicitar_saida', { p_motivo: motivo })
    setEnviando(false)
    if (error) return setErro(error.message)
    setQuer(false)
    setMotivo('')
    aoEnviar()
  }

  return (
    <>
      {pedido && (
        <div className="cartao-membro">
          <span className="rotulo">Seu último pedido · {new Date(pedido.created_at).toLocaleDateString('pt-BR')}</span>
          <strong>{SITUACAO[pedido.status] ?? pedido.status}</strong>
          <p className="pedido-motivo">{pedido.motivo}</p>
        </div>
      )}

      {!aberto && ativo && (
        <form className="cartao-membro" onSubmit={enviar}>
          <p className="dica">
            Se você deseja deixar de ser Investidor do Reino, envie o pedido abaixo com o motivo.
            Um administrador vai entrar em contato com você.
          </p>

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
                placeholder="Conte para nós o motivo."
                required
              />
            </div>
          )}

          <button className="btn-principal" disabled={enviando || !quer}>
            {enviando ? 'Enviando...' : 'Enviar pedido'}
          </button>
        </form>
      )}
    </>
  )
}
