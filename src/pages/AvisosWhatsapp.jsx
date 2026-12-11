import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../services/supabase'
import { formatarData, formatarMoeda, hojeIso } from '../utils/formatos'

const TIPOS = {
  antes: '3 dias antes',
  dia: 'No dia',
  depois: '3 dias depois',
}

const MODOS = {
  simulacao: {
    titulo: 'Modo simulação',
    texto: 'O WhatsApp ainda não foi configurado. Nada é enviado: os avisos só ficam registrados aqui para você conferir.',
  },
  teste: {
    titulo: 'Modo teste',
    texto: 'Todas as mensagens vão para o número de teste configurado no Supabase, e não para os membros.',
  },
  real: {
    titulo: 'Envio real',
    texto: 'Cada membro recebe o aviso no próprio WhatsApp.',
  },
}

const STATUS = {
  enviado: { rotulo: 'Enviado', classe: 'selo-contrib-pago' },
  teste: { rotulo: 'Teste', classe: 'selo-contrib-pendente' },
  simulado: { rotulo: 'Simulado', classe: 'selo-contrib-cancelado' },
  erro: { rotulo: 'Erro', classe: 'selo-contrib-atrasado' },
}

async function chamarFuncao(corpo) {
  const { data, error } = await supabase.functions.invoke('avisos-whatsapp', { body: corpo })
  if (error) {
    const msg = await error.context?.json?.().then((c) => c?.erro).catch(() => null)
    if (msg) throw new Error(msg)
    throw new Error(
      error.message?.includes('Failed to send')
        ? 'Não foi possível falar com o servidor. Verifique se a função "avisos-whatsapp" foi publicada no Supabase.'
        : error.message,
    )
  }
  if (data?.erro) throw new Error(data.erro)
  return data
}

export default function AvisosWhatsapp() {
  const [dia, setDia] = useState(hojeIso())
  const [previa, setPrevia] = useState(null) // { modo, dia, avisos }
  const [historico, setHistorico] = useState([])
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [trabalhando, setTrabalhando] = useState('')

  const carregarHistorico = useCallback(async () => {
    const { data } = await supabase
      .from('avisos_whatsapp')
      .select('id, tipo, status, erro, telefone, mensagem, dia_referencia, disparado_por, created_at, membros ( nome )')
      .order('created_at', { ascending: false })
      .limit(50)
    setHistorico(data ?? [])
  }, [])

  const verPrevia = useCallback(async (d) => {
    setErro('')
    setTrabalhando('listar')
    try {
      setPrevia(await chamarFuncao({ dia: d, so_listar: true }))
    } catch (e) {
      setErro(e.message)
      setPrevia(null)
    }
    setTrabalhando('')
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregarHistorico()
  }, [carregarHistorico])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    verPrevia(dia)
  }, [dia, verPrevia])

  async function enviar() {
    const qtd = previa?.avisos?.length ?? 0
    const destino = previa?.modo === 'real' ? 'para os membros' : previa?.modo === 'teste' ? 'para o número de teste' : '(simulação, nada é enviado)'
    if (!window.confirm(`Enviar ${qtd} aviso(s) do dia ${formatarData(dia)} ${destino}?`)) return
    setErro('')
    setAviso('')
    setTrabalhando('enviar')
    try {
      const r = await chamarFuncao({ dia })
      const comErro = r.enviados.filter((x) => x.status === 'erro').length
      setAviso(`${r.enviados.length - comErro} aviso(s) processado(s)` + (comErro ? `, ${comErro} com erro (veja abaixo).` : '.'))
      await carregarHistorico()
      await verPrevia(dia)
    } catch (e) {
      setErro(e.message)
    }
    setTrabalhando('')
  }

  const modo = previa ? MODOS[previa.modo] : null

  return (
    <>
      <h1 className="titulo-pagina">Avisos WhatsApp</h1>

      <p className="dica">
        Todo dia às 9h o sistema envia sozinho: lembrete <strong>3 dias antes</strong> do vencimento, aviso{' '}
        <strong>no dia</strong> e cobrança <strong>3 dias depois</strong> (só para quem ainda não pagou). Cada aviso
        vai uma vez só. Para testar, escolha outro dia abaixo e veja quem receberia.
      </p>

      {modo && (
        <div className={`aviso-modo modo-${previa.modo}`}>
          <strong>{modo.titulo}</strong> · {modo.texto}
        </div>
      )}

      <div className="barra-filtros">
        <label className="rotulo-dia">
          Simular o dia
          <input type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
        </label>
        <button className="btn-secundario btn-pequeno" onClick={() => setDia(hojeIso())}>Hoje</button>
        <button
          className="btn-principal btn-auto"
          onClick={enviar}
          disabled={trabalhando !== '' || !previa?.avisos?.length}
        >
          {trabalhando === 'enviar' ? 'Enviando...' : 'Enviar agora'}
        </button>
      </div>

      {erro && <div className="erro">{erro}</div>}
      {aviso && <div className="sucesso">{aviso}</div>}

      <h2 className="subtitulo-membro">Quem recebe aviso em {formatarData(dia)}</h2>
      {trabalhando === 'listar' ? (
        <p className="aviso">Carregando...</p>
      ) : !previa ? null : previa.avisos.length === 0 ? (
        <p className="aviso">Ninguém para avisar neste dia (ou os avisos já foram enviados).</p>
      ) : (
        <div className="lista-pedidos">
          {previa.avisos.map((a) => (
            <div key={`${a.contribuicao_id}-${a.tipo}`} className="cartao-pedido">
              <div className="pedido-topo">
                <strong>{a.nome}</strong>
                <span className="selo selo-contrib-pendente">{TIPOS[a.tipo]}</span>
              </div>
              <p className="pedido-info">
                {formatarMoeda(a.valor)} · vence {formatarData(a.vencimento)} · {a.telefone || 'sem telefone'}
              </p>
              <p className="pedido-motivo">{a.mensagem}</p>
            </div>
          ))}
        </div>
      )}

      <h2 className="subtitulo-membro">Últimos avisos</h2>
      {historico.length === 0 ? (
        <p className="aviso">Nenhum aviso registrado ainda.</p>
      ) : (
        <div className="tabela-container">
          <table className="tabela">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Membro</th>
                <th>Aviso</th>
                <th>Situação</th>
                <th>Por</th>
              </tr>
            </thead>
            <tbody>
              {historico.map((h) => (
                <tr key={h.id} title={h.mensagem ?? ''}>
                  <td>{new Date(h.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td>{h.membros?.nome}</td>
                  <td>{TIPOS[h.tipo]}{h.dia_referencia ? ` (dia ${formatarData(h.dia_referencia)})` : ''}</td>
                  <td>
                    <span className={`selo ${STATUS[h.status]?.classe ?? ''}`}>{STATUS[h.status]?.rotulo ?? h.status}</span>
                    {h.erro && <div className="forma-pag erro-celula">{h.erro}</div>}
                  </td>
                  <td>{h.disparado_por === 'administrador' ? 'ADM' : 'Automático'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
