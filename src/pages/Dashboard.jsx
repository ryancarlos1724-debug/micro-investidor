import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { contarPedidosAbertos } from '../services/pedidos'
import { formatarMoeda } from '../utils/formatos'

export default function Dashboard() {
  const [dados, setDados] = useState(null)

  useEffect(() => {
    let ativo = true
    async function carregar() {
      const [membrosRes, pedidos] = await Promise.all([
        supabase
          .from('membros')
          .select('id, planos_contribuicao ( valor, vigencia_fim )')
          .eq('status', 'ativo'),
        contarPedidosAbertos(),
      ])
      if (!ativo) return
      const membros = membrosRes.data ?? []
      const previsto = membros.reduce((soma, m) => {
        const plano = m.planos_contribuicao.find((p) => !p.vigencia_fim)
        return soma + (plano ? Number(plano.valor) : 0)
      }, 0)
      setDados({ ativos: membros.length, previsto, pedidos })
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
          <strong>—</strong>
        </div>
        <div className="cartao-resumo">
          <span className="rotulo">Em atraso</span>
          <strong>—</strong>
        </div>
      </div>

      <p className="aviso">"Recebido" e "Em atraso" aparecem quando as contribuições mensais estiverem ativas.</p>
    </>
  )
}
