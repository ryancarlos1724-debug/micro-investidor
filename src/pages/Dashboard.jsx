import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { buscarTudo } from '../services/buscarTudo'
import { contarPedidosAbertos } from '../services/pedidos'
import { formatarData, formatarMoeda } from '../utils/formatos'
import { useDiaReferencia } from '../services/diaTeste'

export default function Dashboard() {
  const [dados, setDados] = useState(null)
  const hoje = useDiaReferencia() // dia de teste, se houver

  useEffect(() => {
    let ativo = true
    async function carregar() {
      const competencia = `${hoje.slice(0, 7)}-01`
      const [membrosRes, doMesRes, atrasoRes, pedidos] = await Promise.all([
        buscarTudo(() => supabase
          .from('membros')
          .select('id, planos_contribuicao ( valor, vigencia_fim )')
          .eq('status', 'ativo')
          .order('id')),
        buscarTudo(() => supabase
          .from('contribuicoes')
          .select('valor, status')
          .eq('competencia', competencia)
          .neq('status', 'cancelado')
          .order('id')),
        buscarTudo(() => supabase
          .from('contribuicoes')
          .select('valor')
          .in('status', ['pendente', 'atrasado'])
          .lt('vencimento', hoje)
          .order('id')),
        contarPedidosAbertos(),
      ])
      if (!ativo) return
      const membros = membrosRes.data ?? []
      const previsto = membros.reduce((soma, m) => {
        const plano = m.planos_contribuicao.find((p) => !p.vigencia_fim)
        return soma + (plano ? Number(plano.valor) : 0)
      }, 0)
      const doMes = doMesRes.data ?? []
      const recebido = doMes.filter((c) => c.status === 'pago').reduce((s, c) => s + Number(c.valor), 0)
      const atrasos = atrasoRes.data ?? []
      const emAtraso = atrasos.reduce((s, c) => s + Number(c.valor), 0)
      setDados({ ativos: membros.length, previsto, recebido, emAtraso, qtdAtraso: atrasos.length, pedidos })
    }
    carregar()
    return () => {
      ativo = false
    }
  }, [hoje])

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

      <div className="grade-cartoes">
        <div className="cartao-resumo">
          <span className="rotulo">Membros ativos</span>
          <strong>{dados ? dados.ativos : '…'}</strong>
        </div>
        <div className="cartao-resumo">
          <span className="rotulo">Previsto por mês</span>
          <strong>{dados ? formatarMoeda(dados.previsto) : '…'}</strong>
        </div>
        <div className="cartao-resumo">
          <span className="rotulo">Recebido no mês</span>
          <strong className="texto-ok">{dados ? formatarMoeda(dados.recebido) : '…'}</strong>
        </div>
        <Link to="/contribuicoes" className="cartao-resumo cartao-link">
          <span className="rotulo">Em atraso ({dados ? dados.qtdAtraso : '…'})</span>
          <strong className="texto-erro">{dados ? formatarMoeda(dados.emAtraso) : '…'}</strong>
        </Link>
      </div>

      <AtividadeMembros />
    </>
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
