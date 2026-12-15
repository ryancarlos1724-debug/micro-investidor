import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../services/supabase'
import { buscarTudo } from '../services/buscarTudo'
import { PIX_ATIVO } from '../services/pix'
import { enderecoSite, formatarData, formatarMoeda, hojeIso } from '../utils/formatos'
import { definirDiaTeste, useDiaReferencia } from '../services/diaTeste'

const TIPOS = {
  antes: '3 dias antes',
  dia: 'No dia',
  depois: 'Cobrança',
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
  manual: { rotulo: 'Enviado', classe: 'selo-contrib-pago' },
}

// Telefone no formato do WhatsApp: 55 + DDD + número (igual ao servidor)
function telefoneWhats(tel) {
  const d = (tel ?? '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) return '55' + d
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d
  return null
}

// Mensagem pronta do envio manual: antes, no dia ou depois do vencimento.
// Só fala em Pix quando ele está ligado (services/pix.js)
function mensagemAviso(a) {
  const nome = a.nome.split(' ')[0]
  const valor = formatarMoeda(a.valor)
  const venc = formatarData(a.vencimento)
  const link = `${enderecoSite()}/membro`
  const pagar = PIX_ATIVO
    ? `Para pagar com Pix, acesse a Área do Investidor: ${link} `
    : `Para ver suas contribuições, acesse a Área do Investidor: ${link} Para pagar, fale com a administração. `
  if (a.tipo === 'antes') {
    return `Olá, ${nome}! Passando para lembrar que sua contribuição de Micro Investidor, no valor de ${valor}, vence em ${venc}. ${pagar}Deus abençoe!`
  }
  if (a.tipo === 'dia') {
    return `Olá, ${nome}! Sua contribuição de Micro Investidor, no valor de ${valor}, vence hoje, ${venc}. ${pagar}Deus abençoe!`
  }
  return `Olá, ${nome}! Ainda não identificamos o pagamento da sua contribuição de Micro Investidor, no valor de ${valor}, que venceu em ${venc}. Se você já pagou, por favor desconsidere. ${pagar}${PIX_ATIVO ? 'Qualquer dúvida, fale com a administração. ' : ''}Deus abençoe!`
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
  // O dia escolhido aqui vira o "dia de teste" do sistema todo (status de atrasado)
  const dia = useDiaReferencia()
  const setDia = definirDiaTeste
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
      .neq('status', 'simulado') // registros de simulação não interessam aqui
      .order('created_at', { ascending: false })
      .limit(20)
    setHistorico(data ?? [])
  }, [])

  const verPrevia = useCallback(async (d) => {
    setErro('')
    setTrabalhando('listar')
    try {
      const r = await chamarFuncao({ dia: d, so_listar: true })
      setPrevia({ ...r, avisos: r.avisos.map((a) => ({ ...a, mensagem: mensagemAviso(a) })) })
    } catch (e) {
      setErro(e.message)
      setPrevia(null)
    }
    const { data: lista, error: erroAtrasados } = await buscarTudo(() => supabase
      .rpc('atrasados_para_cobrar', { p_dia: d })
      .order('vencimento')
      .order('nome')
      .order('contribuicao_id'))
    if (erroAtrasados) {
      setAtrasados([])
      if (erroAtrasados.message?.includes('atrasados_para_cobrar')) {
        setErro('Para a cobrança diária de atrasados, rode o SQL 013 no Supabase.')
      }
    } else {
      setAtrasados((lista ?? []).map((a) => ({ ...a, tipo: 'depois', mensagem: mensagemAviso({ ...a, tipo: 'depois' }) })))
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

  const simulacao = previa?.modo === 'simulacao'
  const modo = previa && !simulacao ? MODOS[previa.modo] : null

  function cartao({ chave, a, selo, classeSelo, info }) {
    const ocupado = trabalhando === `manual-${a.contribuicao_id}-${a.tipo}`
    const temTelefone = !!telefoneWhats(a.telefone)
    return (
      <div key={chave} className="cartao-pedido">
        <div className="pedido-topo">
          <strong>{a.nome}</strong>
          <span className={`selo ${classeSelo}`}>{selo}</span>
        </div>
        <p className="pedido-info">{info}</p>
        <details className="previa-mensagem">
          <summary>Ver mensagem</summary>
          <p className="pedido-motivo">{a.mensagem}</p>
        </details>
        <button
          className="btn-whats btn-pequeno"
          onClick={() => enviarManual(a)}
          disabled={!temTelefone || trabalhando !== ''}
        >
          {ocupado ? 'Registrando...' : temTelefone ? 'Enviar pelo WhatsApp' : 'Sem telefone cadastrado'}
        </button>
      </div>
    )
  }

  return (
    <>
      <h1 className="titulo-pagina">Avisos WhatsApp</h1>
      <p className="dica">Toque em "Enviar pelo WhatsApp": a mensagem já vai pronta, é só enviar.</p>

      {modo && (
        <div className={`aviso-modo modo-${previa.modo}`}>
          <strong>{modo.titulo}</strong> · {modo.texto}
        </div>
      )}

      <div className="barra-filtros">
        <label className="rotulo-dia">
          Dia
          <input type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
        </label>
        <button className="btn-secundario btn-pequeno" onClick={() => setDia(hojeIso())}>Hoje</button>
        {!simulacao && previa && (
          <button
            className="btn-principal btn-auto"
            onClick={enviar}
            disabled={trabalhando !== '' || !previa?.avisos?.length}
          >
            {trabalhando === 'enviar' ? 'Enviando...' : 'Enviar todos automaticamente'}
          </button>
        )}
      </div>

      {erro && <div className="erro">{erro}</div>}
      {aviso && <div className="sucesso">{aviso}</div>}

      <h2 className="subtitulo-membro">Vencimentos</h2>
      {trabalhando === 'listar' ? (
        <p className="aviso">Carregando...</p>
      ) : !previa ? null : previa.avisos.length === 0 ? (
        <p className="aviso">Nenhum aviso para este dia.</p>
      ) : (
        <div className="lista-pedidos">
          {previa.avisos.map((a) =>
            cartao({
              chave: `${a.contribuicao_id}-${a.tipo}`,
              a,
              selo: a.tipo === 'depois' ? '3 dias de atraso' : TIPOS[a.tipo],
              classeSelo: a.tipo === 'depois' ? 'selo-contrib-atrasado' : 'selo-contrib-pendente',
              info: `${formatarMoeda(a.valor)} · vence ${formatarData(a.vencimento)}`,
            }),
          )}
        </div>
      )}

      <h2 className="subtitulo-membro">Atrasados</h2>
      {trabalhando === 'listar' ? null : atrasados.length === 0 ? (
        <p className="aviso">Ninguém atrasado para cobrar neste dia.</p>
      ) : (
        <div className="lista-pedidos">
          {atrasados.map((a) =>
            cartao({
              chave: `atraso-${a.contribuicao_id}`,
              a,
              selo: `${a.dias_atraso} ${a.dias_atraso === 1 ? 'dia' : 'dias'} de atraso`,
              classeSelo: 'selo-contrib-atrasado',
              info: `${formatarMoeda(a.valor)} · venceu ${formatarData(a.vencimento)}`,
            }),
          )}
        </div>
      )}

      <h2 className="subtitulo-membro">Enviados</h2>
      {historico.length === 0 ? (
        <p className="aviso">Nenhum aviso enviado ainda.</p>
      ) : (
        <div className="tabela-container">
          <table className="tabela">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Membro</th>
                <th>Aviso</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {historico.map((h) => (
                <tr key={h.id} title={h.mensagem ?? ''}>
                  <td>{new Date(h.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td>{h.membros?.nome}</td>
                  <td>{TIPOS[h.tipo]}</td>
                  <td>
                    <span className={`selo ${STATUS[h.status]?.classe ?? ''}`}>{STATUS[h.status]?.rotulo ?? h.status}</span>
                    {h.erro && <div className="forma-pag erro-celula">{h.erro}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
