import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../services/supabase'
import { buscarTudo } from '../services/buscarTudo'
import { avisarPedidosAtualizados, linkWhatsApp, STATUS_PEDIDO } from '../services/pedidos'
import { formatarTelefone } from '../utils/formatos'

function formatarDataHora(iso) {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export default function PedidosSaida() {
  const [pedidos, setPedidos] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [filtro, setFiltro] = useState('abertos')
  const [atendendo, setAtendendo] = useState(null) // pedido em atendimento
  const [registrando, setRegistrando] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    let consulta = supabase
      .from('solicitacoes_saida')
      .select('id, motivo, origem, status, observacao_admin, created_at, atendido_em, membros ( id, nome, telefone )')
      .order('created_at', { ascending: false })
    if (filtro === 'abertos') consulta = consulta.in('status', ['pendente', 'contatado'])
    const { data, error } = await consulta
    if (error) setErro('Não foi possível carregar os pedidos: ' + error.message)
    else setPedidos(data)
    setCarregando(false)
  }, [filtro])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar()
  }, [carregar])

  function aposSalvar() {
    setAtendendo(null)
    setRegistrando(false)
    avisarPedidosAtualizados()
    carregar()
  }

  return (
    <>
      <div className="topo-pagina">
        <h1 className="titulo-pagina">Pedidos de saída</h1>
        <button className="btn-principal btn-auto" onClick={() => setRegistrando(true)}>
          + Registrar pedido
        </button>
      </div>

      <div className="barra-filtros">
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="abertos">Em aberto</option>
          <option value="todos">Todos</option>
        </select>
      </div>

      {erro && <div className="erro">{erro}</div>}

      {carregando ? (
        <p className="aviso">Carregando...</p>
      ) : pedidos.length === 0 ? (
        <p className="aviso">{filtro === 'abertos' ? 'Nenhum pedido aguardando atendimento.' : 'Nenhum pedido registrado.'}</p>
      ) : (
        <div className="lista-pedidos">
          {pedidos.map((p) => {
            const whats = linkWhatsApp(p.membros?.telefone)
            const aberto = p.status === 'pendente' || p.status === 'contatado'
            return (
              <div key={p.id} className={`cartao-pedido status-${p.status}`}>
                <div className="pedido-topo">
                  <strong>{p.membros?.nome ?? 'Membro removido'}</strong>
                  <span className={`selo selo-pedido-${p.status}`}>{STATUS_PEDIDO[p.status]}</span>
                </div>
                <p className="pedido-info">
                  {formatarDataHora(p.created_at)} · {p.origem === 'membro' ? 'Enviado pelo membro' : 'Registrado por administrador'}
                  {p.membros?.telefone && <> · {formatarTelefone(p.membros.telefone)}</>}
                </p>
                <p className="pedido-motivo">“{p.motivo}”</p>
                {p.observacao_admin && (
                  <p className="pedido-obs">
                    <strong>Observação:</strong> {p.observacao_admin}
                  </p>
                )}
                <div className="pedido-acoes">
                  {whats && (
                    <a className="btn-secundario btn-pequeno" href={whats} target="_blank" rel="noreferrer">
                      Abrir WhatsApp
                    </a>
                  )}
                  {aberto && (
                    <button className="btn-principal btn-auto btn-pequeno" onClick={() => setAtendendo(p)}>
                      Atender
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {atendendo && <ModalAtender pedido={atendendo} aoFechar={() => setAtendendo(null)} aoSalvar={aposSalvar} />}
      {registrando && <ModalRegistrar aoFechar={() => setRegistrando(false)} aoSalvar={aposSalvar} />}
    </>
  )
}

function ModalAtender({ pedido, aoFechar, aoSalvar }) {
  const [status, setStatus] = useState(pedido.status === 'pendente' ? 'contatado' : 'permaneceu')
  const [observacao, setObservacao] = useState(pedido.observacao_admin ?? '')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  async function aoEnviar(e) {
    e.preventDefault()
    if (status === 'desligado' && !window.confirm(`Confirmar o desligamento de ${pedido.membros?.nome}? O membro ficará inativo e não receberá novas cobranças.`)) {
      return
    }
    setSalvando(true)
    const { error } = await supabase.rpc('atender_pedido_saida', {
      p_pedido_id: pedido.id,
      p_status: status,
      p_observacao: observacao,
    })
    setSalvando(false)
    if (error) return setErro(error.message)
    aoSalvar()
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={aoEnviar}>
        <h2>Atender pedido de {pedido.membros?.nome}</h2>
        {erro && <div className="erro">{erro}</div>}
        <p className="pedido-motivo">“{pedido.motivo}”</p>

        <div className="campo">
          <label htmlFor="status">Resultado</label>
          <select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {pedido.status === 'pendente' && <option value="contatado">Contatado (conversa em andamento)</option>}
            <option value="permaneceu">Permaneceu como investidor</option>
            <option value="desligado">Confirmar desligamento</option>
          </select>
        </div>
        <div className="campo">
          <label htmlFor="obs">Observação</label>
          <textarea id="obs" rows="3" value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Ex.: conversei por telefone em 10/12" />
        </div>

        <div className="acoes-modal">
          <button type="button" className="btn-secundario" onClick={aoFechar} disabled={salvando}>Cancelar</button>
          <button className="btn-principal btn-auto" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </form>
    </div>
  )
}

function ModalRegistrar({ aoFechar, aoSalvar }) {
  const [membros, setMembros] = useState([])
  const [membroId, setMembroId] = useState('')
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    buscarTudo(() => supabase
      .from('membros')
      .select('id, nome')
      .eq('status', 'ativo')
      .order('nome')
      .order('id'))
      .then(({ data }) => setMembros(data ?? []))
  }, [])

  async function aoEnviar(e) {
    e.preventDefault()
    if (!membroId) return setErro('Escolha o membro.')
    if (motivo.trim().length < 3) return setErro('Escreva o motivo.')
    setSalvando(true)
    const { error } = await supabase
      .from('solicitacoes_saida')
      .insert({ membro_id: membroId, motivo: motivo.trim(), origem: 'administrador' })
    setSalvando(false)
    if (error) {
      return setErro(error.code === '23505' ? 'Este membro já tem um pedido em aberto.' : error.message)
    }
    aoSalvar()
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={aoEnviar}>
        <h2>Registrar pedido de saída</h2>
        <p className="dica">Use quando o membro avisar por WhatsApp, telefone ou pessoalmente.</p>
        {erro && <div className="erro">{erro}</div>}

        <div className="campo">
          <label htmlFor="membro">Membro *</label>
          <select id="membro" value={membroId} onChange={(e) => setMembroId(e.target.value)} required>
            <option value="">Selecione...</option>
            {membros.map((m) => (
              <option key={m.id} value={m.id}>{m.nome}</option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="motivo">Motivo informado *</label>
          <textarea id="motivo" rows="3" maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
        </div>

        <div className="acoes-modal">
          <button type="button" className="btn-secundario" onClick={aoFechar} disabled={salvando}>Cancelar</button>
          <button className="btn-principal btn-auto" disabled={salvando}>{salvando ? 'Salvando...' : 'Registrar'}</button>
        </div>
      </form>
    </div>
  )
}
