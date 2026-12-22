import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../services/supabase'
import { formatarData, formatarMoeda, hojeIso } from '../utils/formatos'
import ModalPix from '../components/ModalPix'
import CartaoResumo from '../components/CartaoResumo'
import { baixarPlanilha } from '../services/planilha'
import { buscarTudo } from '../services/buscarTudo'
import { encerrarPixAberto, PIX_ATIVO, PROVEDOR_PIX } from '../services/pix'
import { diaDeReferencia, useDiaReferencia } from '../services/diaTeste'

const ROTULOS = {
  pendente: 'Pendente',
  atrasado: 'Atrasado',
  pago: 'Pago',
  cancelado: 'Cancelado',
}

// "Atrasado" = pendente com vencimento já passado
function situacao(c, hoje) {
  if ((c.status === 'pendente' || c.status === 'atrasado') && c.vencimento < hoje) return 'atrasado'
  if (c.status === 'atrasado') return 'pendente'
  return c.status
}

function mesAtual() {
  return diaDeReferencia().slice(0, 7) // "AAAA-MM"
}

function nomeDoMes(mes) {
  const [ano, m] = mes.split('-').map(Number)
  const texto = new Date(ano, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

export default function Contribuicoes() {
  const [mes, setMes] = useState(mesAtual())
  const [lista, setLista] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [gerando, setGerando] = useState(false)
  const [exportando, setExportando] = useState(false)
  const [acao, setAcao] = useState(null) // { tipo: 'baixa'|'desfazer'|'cancelar', contribuicao }
  const hoje = useDiaReferencia() // dia de teste, se houver

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    const { data, error } = await buscarTudo(() => supabase
      .from('contribuicoes')
      .select('id, competencia, valor, vencimento, status, membros ( nome, telefone, cpf ), pagamentos ( id, provedor, status, pago_em )')
      .eq('competencia', `${mes}-01`)
      .order('vencimento')
      .order('id'))
    if (error) setErro('Não foi possível carregar: ' + error.message)
    else setLista(data.sort((a, b) => a.vencimento.localeCompare(b.vencimento) || (a.membros?.nome ?? '').localeCompare(b.membros?.nome ?? '')))
    setCarregando(false)
  }, [mes])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar()
  }, [carregar])

  async function gerar() {
    setGerando(true)
    setAviso('')
    setErro('')
    const { data, error } = await supabase.rpc('gerar_contribuicoes', { p_competencia: `${mes}-01` })
    setGerando(false)
    if (error) return setErro(error.message)
    setAviso(data === 0 ? 'Nenhuma contribuição nova: todas deste mês já tinham sido geradas.' : `${data} contribuição(ões) gerada(s).`)
    carregar()
  }

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return lista.filter((c) => {
      if (filtro !== 'todos' && situacao(c, hoje) !== filtro) return false
      if (termo && !(c.membros?.nome ?? '').toLowerCase().includes(termo)) return false
      return true
    })
  }, [lista, busca, filtro, hoje])

  const resumo = useMemo(() => {
    const r = {}
    for (const s of ['previsto', 'recebido', 'pendente', 'atrasado', 'cancelado']) r[s] = { valor: 0, qtd: 0 }
    const somar = (item, valor) => {
      item.valor += valor
      item.qtd++
    }
    for (const c of lista) {
      const s = situacao(c, hoje)
      const v = Number(c.valor)
      somar(r[s === 'pago' ? 'recebido' : s], v)
      if (s !== 'cancelado') somar(r.previsto, v)
    }
    return r
  }, [lista, hoje])

  function pagamentoAtivo(c) {
    return c.pagamentos?.find((p) => p.status === 'pago')
  }

  async function exportar() {
    setErro('')
    setExportando(true)
    const filtros = [filtro !== 'todos' && ROTULOS[filtro], busca.trim() && `busca "${busca.trim()}"`].filter(Boolean)
    try {
      await baixarPlanilha({
        nomeMes: nomeDoMes(mes),
        hoje,
        resumo,
        filtro: filtros.join(', '),
        linhas: visiveis.map((c) => {
          const pag = pagamentoAtivo(c)
          return {
            nome: c.membros?.nome ?? '',
            valor: c.valor,
            vencimento: c.vencimento,
            situacao: ROTULOS[situacao(c, hoje)],
            pagoEm: pag?.pago_em ? new Date(pag.pago_em).toLocaleDateString('sv-SE') : null, // AAAA-MM-DD
            forma: pag ? (pag.provedor === 'manual' ? 'Manual' : 'Pix') : '',
          }
        }),
      }, `contribuicoes-${mes}.xlsx`)
    } catch (falha) {
      setErro('Não foi possível gerar a planilha: ' + falha.message)
    }
    setExportando(false)
  }

  // Clicar num cartão mostra só aquelas pessoas; clicar de novo volta para todas
  function filtrarPor(situacaoEscolhida) {
    setBusca('')
    setFiltro(filtro === situacaoEscolhida ? 'todos' : situacaoEscolhida)
  }

  return (
    <>
      <div className="topo-pagina">
        <h1 className="titulo-pagina">Contribuições</h1>
        <div className="grupo-botoes">
          <button className="btn-secundario btn-pequeno" onClick={exportar} disabled={carregando || exportando || visiveis.length === 0}>
            {exportando ? 'Gerando planilha...' : 'Exportar planilha'}
          </button>
          <button className="btn-principal btn-auto" onClick={gerar} disabled={gerando}>
            {gerando ? 'Gerando...' : 'Gerar contribuições do mês'}
          </button>
        </div>
      </div>

      <div className="barra-filtros">
        <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        <input className="campo-busca" type="search" placeholder="Buscar membro" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="todos">Todas</option>
          <option value="pendente">Pendentes</option>
          <option value="atrasado">Atrasadas</option>
          <option value="pago">Pagas</option>
          <option value="cancelado">Canceladas</option>
        </select>
      </div>

      <div className="grade-cartoes">
        <CartaoResumo rotulo={`Previsto em ${nomeDoMes(mes)} (${resumo.previsto.qtd})`} valor={formatarMoeda(resumo.previsto.valor)} acao="Ver todas" onClick={() => filtrarPor('todos')} />
        <CartaoResumo rotulo={`Recebido (${resumo.recebido.qtd})`} valor={formatarMoeda(resumo.recebido.valor)} classe="texto-ok" aberto={filtro === 'pago'} onClick={() => filtrarPor('pago')} />
        <CartaoResumo rotulo={`A vencer (${resumo.pendente.qtd})`} valor={formatarMoeda(resumo.pendente.valor)} aberto={filtro === 'pendente'} onClick={() => filtrarPor('pendente')} />
        <CartaoResumo rotulo={`Em atraso (${resumo.atrasado.qtd})`} valor={formatarMoeda(resumo.atrasado.valor)} classe="texto-erro" aberto={filtro === 'atrasado'} onClick={() => filtrarPor('atrasado')} />
      </div>

      {erro && <div className="erro">{erro}</div>}
      {aviso && <div className="sucesso">{aviso}</div>}

      {carregando ? (
        <p className="aviso">Carregando...</p>
      ) : lista.length === 0 ? (
        <p className="aviso">Nenhuma contribuição gerada para {nomeDoMes(mes)}. Clique em "Gerar contribuições do mês".</p>
      ) : visiveis.length === 0 ? (
        <p className="aviso">Nenhuma contribuição com esse filtro.</p>
      ) : (
        <div className="tabela-container">
          <table className="tabela">
            <thead>
              <tr>
                <th>Membro</th>
                <th className="num">Valor</th>
                <th>Vencimento</th>
                <th>Situação</th>
                <th>Pago em</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((c) => {
                const s = situacao(c, hoje)
                const pag = pagamentoAtivo(c)
                return (
                  <tr key={c.id}>
                    <td>{c.membros?.nome}</td>
                    <td className="num">{formatarMoeda(c.valor)}</td>
                    <td>{formatarData(c.vencimento)}</td>
                    <td><span className={`selo selo-contrib-${s}`}>{ROTULOS[s]}</span></td>
                    <td>
                      {pag?.pago_em ? new Date(pag.pago_em).toLocaleDateString('pt-BR') : '—'}
                      {pag && <span className="forma-pag"> {pag.provedor === 'manual' ? '(manual)' : '(Pix)'}</span>}
                    </td>
                    <td className="acoes-linha">
                      {(s === 'pendente' || s === 'atrasado') && (
                        <>
                          {PIX_ATIVO && (
                            <button className="btn-link" onClick={() => setAcao({ tipo: 'pix', contribuicao: c })}>
                              {c.pagamentos?.some((p) => p.provedor === PROVEDOR_PIX && p.status === 'pendente') ? 'Ver Pix' : 'Gerar Pix'}
                            </button>
                          )}
                          <button className="btn-link" onClick={() => setAcao({ tipo: 'baixa', contribuicao: c })}>Dar baixa</button>
                          <button className="btn-link texto-cinza" onClick={() => setAcao({ tipo: 'cancelar', contribuicao: c })}>Cancelar</button>
                        </>
                      )}
                      {s === 'pago' && pag?.provedor === 'manual' && (
                        <button className="btn-link texto-cinza" onClick={() => setAcao({ tipo: 'desfazer', contribuicao: c })}>Desfazer baixa</button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {acao?.tipo === 'pix' && (
        <ModalPix
          contribuicao={acao.contribuicao}
          aoFechar={() => {
            setAcao(null)
            carregar()
          }}
        />
      )}

      {acao && acao.tipo !== 'pix' && (
        <ModalAcao
          acao={acao}
          aoFechar={() => setAcao(null)}
          aoSalvar={() => {
            setAcao(null)
            carregar()
          }}
        />
      )}
    </>
  )
}

function ModalAcao({ acao, aoFechar, aoSalvar }) {
  const { tipo, contribuicao: c } = acao
  const [data, setData] = useState(hojeIso())
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const titulos = {
    baixa: 'Dar baixa (pagamento recebido)',
    desfazer: 'Desfazer baixa',
    cancelar: 'Cancelar contribuição',
  }

  async function aoEnviar(e) {
    e.preventDefault()
    if (tipo !== 'baixa' && texto.trim().length < 3) return setErro('Informe o motivo.')
    setErro('')
    setSalvando(true)
    if (tipo !== 'desfazer') {
      const r = await encerrarPixAberto(c.id)
      if (r.pago) {
        window.alert('O Pix desta contribuição acabou de ser pago. Ela já está como paga, e nada mais foi feito.')
        return aoSalvar()
      }
      if (r.erro && !window.confirm(`O Pix desta contribuição continua aberto: ${r.erro}\n\nSe você continuar, alguém ainda pode pagar esse Pix. Continuar mesmo assim?`)) {
        return setSalvando(false)
      }
    }
    let resposta
    if (tipo === 'baixa') {
      resposta = await supabase.rpc('registrar_pagamento_manual', { p_contribuicao_id: c.id, p_pago_em: data, p_observacao: texto })
    } else if (tipo === 'desfazer') {
      resposta = await supabase.rpc('desfazer_baixa_manual', { p_contribuicao_id: c.id, p_motivo: texto })
    } else {
      resposta = await supabase.rpc('cancelar_contribuicao', { p_contribuicao_id: c.id, p_motivo: texto })
    }
    setSalvando(false)
    if (resposta.error) return setErro(resposta.error.message)
    aoSalvar()
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form className="modal modal-pequeno" onClick={(e) => e.stopPropagation()} onSubmit={aoEnviar}>
        <h2>{titulos[tipo]}</h2>
        <p className="dica">
          {c.membros?.nome} · {formatarMoeda(c.valor)} · vencimento {formatarData(c.vencimento)}
        </p>
        {erro && <div className="erro">{erro}</div>}

        {tipo === 'baixa' && (
          <div className="campo">
            <label htmlFor="data">Data do pagamento</label>
            <input id="data" type="date" value={data} max={hojeIso()} onChange={(e) => setData(e.target.value)} required />
          </div>
        )}
        <div className="campo">
          <label htmlFor="texto">{tipo === 'baixa' ? 'Observação (opcional)' : 'Motivo *'}</label>
          <textarea
            id="texto"
            rows="2"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={tipo === 'baixa' ? 'Ex.: pago em dinheiro na secretaria' : ''}
          />
        </div>

        <div className="acoes-modal">
          <button type="button" className="btn-secundario" onClick={aoFechar} disabled={salvando}>Voltar</button>
          <button className="btn-principal btn-auto" disabled={salvando}>{salvando ? 'Salvando...' : 'Confirmar'}</button>
        </div>
      </form>
    </div>
  )
}
