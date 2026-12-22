import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import CartaoResumo from '../components/CartaoResumo'
import { supabase } from '../services/supabase'
import { buscarTudo } from '../services/buscarTudo'
import { contarPedidosAbertos } from '../services/pedidos'
import { formatarData, formatarMoeda } from '../utils/formatos'
import { useDiaReferencia } from '../services/diaTeste'

export default function Dashboard() {
  const [dados, setDados] = useState(null)
  const [aberto, setAberto] = useState(null) // cartão com a lista aberta
  const [erro, setErro] = useState('')
  const hoje = useDiaReferencia() // dia de teste, se houver

  useEffect(() => {
    let ativo = true
    async function carregar() {
      const competencia = `${hoje.slice(0, 7)}-01`
      const [membrosRes, doMesRes, atrasoRes, pedidos] = await Promise.all([
        buscarTudo(() => supabase
          .from('membros')
          .select('id, nome, planos_contribuicao ( valor, dia_vencimento, vigencia_fim )')
          .eq('status', 'ativo')
          .order('id')),
        buscarTudo(() => supabase
          .from('contribuicoes')
          .select('id, valor, status, vencimento, membros ( nome ), pagamentos ( provedor, status, pago_em )')
          .eq('competencia', competencia)
          .neq('status', 'cancelado')
          .order('id')),
        buscarTudo(() => supabase
          .from('contribuicoes')
          .select('id, valor, vencimento, membros ( nome )')
          .in('status', ['pendente', 'atrasado'])
          .lt('vencimento', hoje)
          .order('id')),
        contarPedidosAbertos(),
      ])
      if (!ativo) return
      const falha = [membrosRes, doMesRes, atrasoRes].find((r) => r.error)
      if (falha) return setErro('Não foi possível carregar: ' + falha.error.message)
      setErro('')
      const porNome = (a, b) => a.nome.localeCompare(b.nome)
      const membros = membrosRes.data.map((m) => {
        const plano = m.planos_contribuicao.find((p) => !p.vigencia_fim)
        return { id: m.id, nome: m.nome, valor: Number(plano?.valor ?? 0), detalhe: plano ? `Dia ${plano.dia_vencimento}` : 'Sem plano' }
      }).sort(porNome)
      const recebidas = doMesRes.data.filter((c) => c.status === 'pago').map((c) => {
        const pag = c.pagamentos.find((p) => p.status === 'pago')
        const quando = pag?.pago_em ? new Date(pag.pago_em).toLocaleDateString('pt-BR') : '—'
        return { id: c.id, nome: c.membros?.nome ?? '', valor: Number(c.valor), detalhe: quando }
      }).sort(porNome)
      const atrasadas = atrasoRes.data
        .map((c) => ({ id: c.id, nome: c.membros?.nome ?? '', valor: Number(c.valor), vencimento: c.vencimento, detalhe: formatarData(c.vencimento) }))
        .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || porNome(a, b))
      setDados({ membros, recebidas, atrasadas, pedidos })
    }
    carregar()
    return () => {
      ativo = false
    }
  }, [hoje])

  const cartoes = [
    { id: 'ativos', rotulo: 'Membros ativos', lista: dados?.membros, valor: dados?.membros.length, coluna: 'Vencimento', link: '/membros', textoLink: 'Abrir Membros' },
    { id: 'previsto', rotulo: 'Previsto por mês', lista: dados?.membros, coluna: 'Vencimento', link: '/membros', textoLink: 'Abrir Membros' },
    { id: 'recebido', rotulo: 'Recebido no mês', lista: dados?.recebidas, classe: 'texto-ok', coluna: 'Pago em', link: '/contribuicoes', textoLink: 'Abrir Contribuições' },
    { id: 'atraso', rotulo: `Em atraso (${dados ? dados.atrasadas.length : '…'})`, lista: dados?.atrasadas, classe: 'texto-erro', coluna: 'Venceu em', link: '/avisos', textoLink: 'Cobrar pelo WhatsApp' },
  ]
  const cartaoAberto = dados && cartoes.find((c) => c.id === aberto)

  return (
    <>
      <h1 className="titulo-pagina">Dashboard financeiro</h1>

      {dados?.pedidos > 0 && (
        <Link to="/pedidos-saida" className="alerta-pedidos">
          <strong>
            {dados.pedidos} {dados.pedidos === 1 ? 'pedido de saída aguardando' : 'pedidos de saída aguardando'} contato
          </strong>
          <span>Ver pedidos →</span>
        </Link>
      )}

      <PagamentosParaConferir />

      {erro && <div className="erro">{erro}</div>}

      <div className="grade-cartoes">
        {cartoes.map((c) => (
          <CartaoResumo
            key={c.id}
            rotulo={c.rotulo}
            valor={dados ? (c.valor ?? formatarMoeda(somar(c.lista))) : '…'}
            classe={c.classe}
            aberto={aberto === c.id}
            onClick={() => setAberto(aberto === c.id ? null : c.id)}
          />
        ))}
      </div>

      {cartaoAberto && <ListaDoCartao key={cartaoAberto.id} cartao={cartaoAberto} />}

      <AtividadeMembros />
    </>
  )
}

function somar(lista) {
  return lista.reduce((total, item) => total + item.valor, 0)
}

// Pessoas que formam o número do cartão clicado
function ListaDoCartao({ cartao }) {
  const { rotulo, lista, coluna, link, textoLink } = cartao
  const painel = useRef(null)

  // No celular a lista abre abaixo dos quatro cartões: leva a tela até ela
  useEffect(() => {
    painel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])

  return (
    <section className="painel-lista" ref={painel}>
      <div className="topo-pagina">
        <h2 className="subtitulo-membro">{rotulo}</h2>
        <Link to={link}>{textoLink} →</Link>
      </div>
      {lista.length === 0 ? (
        <p className="aviso">Ninguém nesta lista.</p>
      ) : (
        <div className="tabela-container">
          <table className="tabela">
            <thead>
              <tr>
                <th>Membro</th>
                <th className="num">Valor</th>
                <th>{coluna}</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((item) => (
                <tr key={item.id}>
                  <td>{item.nome}</td>
                  <td className="num">{formatarMoeda(item.valor)}</td>
                  <td>{item.detalhe}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const DESCRICAO = {
  entrou: 'entrou na Área do Investidor',
  trocou_senha: 'trocou a senha',
  abriu_pix: 'abriu o Pix para pagar',
  pix_pago: 'pagou com Pix',
  pediu_saida: 'pediu para deixar de ser Investidor',
  acesso_criado: 'recebeu acesso ao app (criado pelo ADM)',
  nova_senha: 'recebeu senha provisória nova (pelo ADM)',
  acesso_removido: 'teve o acesso ao app removido (pelo ADM)',
}

function mesDe(competencia) {
  if (!competencia) return ''
  const [ano, mes] = competencia.split('-')
  return ` · ${mes}/${ano}`
}

// Alerta: a mesma contribuição paga duas vezes, ou paga depois de cancelada
function PagamentosParaConferir() {
  const [lista, setLista] = useState([])

  useEffect(() => {
    let ativo = true
    supabase.rpc('pagamentos_para_conferir').then(({ data }) => ativo && setLista(data ?? []))
    return () => {
      ativo = false
    }
  }, [])

  if (lista.length === 0) return null
  return (
    <div className="erro" role="alert">
      <strong>Pagamento para conferir</strong>
      <ul>
        {lista.map((p) => (
          <li key={p.contribuicao_id}>
            {p.nome}, {formatarData(p.competencia).slice(3)}:{' '}
            {p.situacao === 'cancelado'
              ? `recebeu ${formatarMoeda(p.total_pago)}, mas a contribuição está cancelada.`
              : `${p.pagamentos} pagamentos, somando ${formatarMoeda(p.total_pago)}. O valor era ${formatarMoeda(p.valor)}.`}
          </li>
        ))}
      </ul>
      Se o dinheiro entrou em dobro, devolva pelo Mercado Pago. Se a baixa manual foi engano, desfaça em Contribuições.
    </div>
  )
}

// Últimas ações feitas na Área do Investidor (e acessos criados pelos ADM)
function AtividadeMembros() {
  const [lista, setLista] = useState(null)

  useEffect(() => {
    let ativo = true
    supabase.rpc('atividades_recentes', { p_limite: 15 }).then(({ data }) => ativo && setLista(data ?? []))
    return () => {
      ativo = false
    }
  }, [])

  return (
    <>
      <h2 className="subtitulo-membro">Atividade na Área do Investidor</h2>
      {lista === null ? (
        <p className="aviso">Carregando...</p>
      ) : lista.length === 0 ? (
        <p className="aviso">Nenhuma atividade ainda.</p>
      ) : (
        <ul className="lista-atividades">
          {lista.map((a) => (
            <li key={a.id}>
              <span>
                <strong>{a.membro_nome}</strong> {DESCRICAO[a.acao] ?? a.acao}
                {a.detalhes?.valor ? ` · ${formatarMoeda(a.detalhes.valor)}` : ''}
                {mesDe(a.detalhes?.competencia)}
              </span>
              <time>{new Date(a.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</time>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
