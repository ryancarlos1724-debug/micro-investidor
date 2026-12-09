import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { contarPedidosAbertos } from '../services/pedidos'
import { formatarMoeda, hojeIso } from '../utils/formatos'

export default function Dashboard() {
  const [dados, setDados] = useState(null)

  useEffect(() => {
    let ativo = true
    async function carregar() {
      const hoje = hojeIso()
      const competencia = `${hoje.slice(0, 7)}-01`
      const [membrosRes, doMesRes, atrasoRes, pedidos] = await Promise.all([
        supabase
          .from('membros')
          .select('id, planos_contribuicao ( valor, vigencia_fim )')
          .eq('status', 'ativo'),
        supabase
          .from('contribuicoes')
          .select('valor, status')
          .eq('competencia', competencia)
          .neq('status', 'cancelado'),
        supabase
          .from('contribuicoes')
          .select('valor')
          .in('status', ['pendente', 'atrasado'])
          .lt('vencimento', hoje),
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
  }, [])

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
    </>
  )
}
