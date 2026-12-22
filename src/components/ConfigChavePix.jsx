import { useState } from 'react'
import { lerChavePix, salvarChavePix } from '../services/chavePix'

// Mostra e altera a chave Pix que vai nas mensagens
export default function ConfigChavePix({ pix, aoSalvar }) {
  const [editando, setEditando] = useState(false)
  const [chave, setChave] = useState('')
  const [recebedor, setRecebedor] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const lida = lerChavePix(chave)

  function abrir() {
    setChave(pix?.chave ?? '')
    setRecebedor(pix?.recebedor ?? '')
    setErro('')
    setEditando(true)
  }

  async function salvar(e) {
    e.preventDefault()
    if (!lida) return setErro('Chave Pix inválida. Use CPF, CNPJ, celular com DDD, e-mail ou chave aleatória.')
    if (recebedor.trim().length < 2) return setErro('Informe o nome de quem recebe, como aparece no banco.')
    setErro('')
    setSalvando(true)
    try {
      await salvarChavePix(lida.chave, recebedor.trim())
      aoSalvar({ chave: lida.chave, recebedor: recebedor.trim() })
      setEditando(false)
    } catch (falha) {
      setErro(falha.message)
    }
    setSalvando(false)
  }

  if (!editando) {
    return (
      <div className={`config-pix ${pix ? '' : 'falta'}`}>
        <span>
          {pix ? (
            <>Chave Pix nas mensagens: <strong>{pix.chave}</strong> ({pix.recebedor})</>
          ) : (
            <><strong>Falta cadastrar a chave Pix.</strong> Sem ela, as mensagens vão sem a chave.</>
          )}
        </span>
        <button className="btn-secundario btn-pequeno" onClick={abrir}>{pix ? 'Alterar' : 'Cadastrar chave Pix'}</button>
      </div>
    )
  }

  return (
    <form className="config-pix" onSubmit={salvar}>
      <div className="campo">
        <label htmlFor="chave-pix">Chave Pix</label>
        <input id="chave-pix" value={chave} onChange={(e) => setChave(e.target.value)} autoComplete="off" autoFocus />
        <p className="dica">{lida ? `${lida.tipo}: ${lida.chave}` : 'CPF, CNPJ, celular com DDD, e-mail ou chave aleatória'}</p>
      </div>
      <div className="campo">
        <label htmlFor="recebedor-pix">Nome de quem recebe</label>
        <input id="recebedor-pix" value={recebedor} onChange={(e) => setRecebedor(e.target.value)} maxLength={100} autoComplete="off" />
        <p className="dica">Como aparece no banco, para o membro conferir antes de pagar.</p>
      </div>
      {erro && <div className="erro">{erro}</div>}
      <div className="acoes-modal">
        <button type="button" className="btn-secundario btn-pequeno" onClick={() => setEditando(false)}>Cancelar</button>
        <button className="btn-principal btn-auto" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar chave'}</button>
      </div>
    </form>
  )
}
