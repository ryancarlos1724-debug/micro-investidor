import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../services/supabase'
import { formatarData, formatarMoeda, hojeIso } from '../utils/formatos'

const TIPOS = {
  antes: '3 dias antes',
  dia: 'No dia',
  depois: 'Depois do vencimento',
}

const MODOS = {
  simulacao: {
    titulo: 'Modo simulação',
    texto: 'O envio automático ainda não está ativo. Use o botão "Enviar pelo WhatsApp" em cada aviso: o seu WhatsApp abre com a mensagem pronta, é só tocar em enviar.',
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
  manual: { rotulo: 'Enviado (manual)', classe: 'selo-contrib-pago' },
}

// Telefone no formato do WhatsApp: 55 + DDD + número (igual ao servidor)
function telefoneWhats(tel) {
  const d = (tel ?? '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) return '55' + d
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d
  return null
}

// Mesmo texto do aviso "depois" da função avisos-whatsapp (modelo aviso_apos_vencimento)
function mensagemCobranca(a) {
  const nome = String(a.nome).split(' ')[0]
  const link = `${window.location.origin}/membro`
  return `Olá, ${nome}! Ainda não identificamos o pagamento da sua contribuição de Investidor do Reino, no valor de ${formatarMoeda(a.valor)}, que venceu em ${formatarData(a.vencimento)}. Se você já pagou, por favor desconsidere. Para pagar com Pix, acesse a Área do Investidor: ${link} Qualquer dúvida, fale com a administração. Deus abençoe!`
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
  const [atrasados, setAtrasados] = useState([])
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
    const { data: lista, error: erroAtrasados } = await supabase.rpc('atrasados_para_cobrar', { p_dia: d })
    if (erroAtrasados) {
      setAtrasados([])
      if (erroAtrasados.message?.includes('atrasados_para_cobrar')) {
        setErro('Para a cobrança diária de atrasados, rode o SQL 013 no Supabase.')
      }
    } else {
      setAtrasados((lista ?? []).map((a) => ({ ...a, tipo: 'depois', mensagem: mensagemCobranca(a) })))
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

  // Plano B: abre o WhatsApp do ADM com a mensagem pronta e registra o aviso
  async function enviarManual(a) {
    const numero = telefoneWhats(a.telefone)
    if (!numero) return
    // Abre antes de qualquer espera, para o navegador não bloquear a janela
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(a.mensagem)}`, '_blank', 'noopener')
    setErro('')
    setAviso('')
    setTrabalhando(`manual-${a.contribuicao_id}-${a.tipo}`)
    const { error } = await supabase.rpc('registrar_aviso_manual', {
      p_contribuicao_id: a.contribuicao_id,
      p_tipo: a.tipo,
      p_dia: dia,
      p_telefone: numero,
      p_mensagem: a.mensagem,
    })
    setTrabalhando('')
    if (error) {
      setErro(
        error.message?.includes('registrar_aviso_manual')
          ? 'O WhatsApp abriu, mas o aviso não foi registrado: rode o SQL 012 no Supabase.'
          : `O WhatsApp abriu, mas o aviso não foi registrado: ${error.message}`,
      )
      return
    }
    setAviso(`WhatsApp aberto para ${a.nome}. Confira a mensagem e toque em enviar.`)
    await carregarHistorico()
    await verPrevia(dia)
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
              <button
                className="btn-whats btn-pequeno"
                onClick={() => enviarManual(a)}
                disabled={!telefoneWhats(a.telefone) || trabalhando !== ''}
                title={telefoneWhats(a.telefone) ? 'Abre o seu WhatsApp com a mensagem pronta' : 'Membro sem telefone válido'}
              >
                {trabalhando === `manual-${a.contribuicao_id}-${a.tipo}` ? 'Registrando...' : 'Enviar pelo WhatsApp'}
              </button>
            </div>
          ))}
        </div>
      )}

      <h2 className="subtitulo-membro">Cobrança de atrasados em {formatarData(dia)}</h2>
      <p className="dica">
        Quem está com contribuição vencida e ainda não pagou. Você pode mandar uma cobrança por dia para cada um.
      </p>
      {trabalhando === 'listar' ? null : atrasados.length === 0 ? (
        <p className="aviso">Ninguém atrasado para cobrar neste dia (ou a cobrança de hoje já foi enviada).</p>
      ) : (
        <div className="lista-pedidos">
          {atrasados.map((a) => (
            <div key={`atraso-${a.contribuicao_id}`} className="cartao-pedido">
              <div className="pedido-topo">
                <strong>{a.nome}</strong>
                <span className="selo selo-contrib-atrasado">
                  {a.dias_atraso} {a.dias_atraso === 1 ? 'dia' : 'dias'} de atraso
                </span>
              </div>
              <p className="pedido-info">
                {formatarMoeda(a.valor)} · venceu {formatarData(a.vencimento)} · {a.telefone || 'sem telefone'}
              </p>
              <p className="pedido-motivo">{a.mensagem}</p>
              <button
                className="btn-whats btn-pequeno"
                onClick={() => enviarManual(a)}
                disabled={!telefoneWhats(a.telefone) || trabalhando !== ''}
                title={telefoneWhats(a.telefone) ? 'Abre o seu WhatsApp com a mensagem pronta' : 'Membro sem telefone válido'}
              >
                {trabalhando === `manual-${a.contribuicao_id}-${a.tipo}` ? 'Registrando...' : 'Enviar pelo WhatsApp'}
              </button>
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
