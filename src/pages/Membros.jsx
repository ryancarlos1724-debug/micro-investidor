import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../services/supabase'
import { buscarTudo } from '../services/buscarTudo'
import MembroFormulario from '../components/MembroFormulario'
import {
  formatarData,
  formatarMoeda,
  formatarTelefone,
  mascararCpf,
  somenteDigitos,
} from '../utils/formatos'

export default function Membros() {
  const [membros, setMembros] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('ativo')
  const [formulario, setFormulario] = useState(null) // null = fechado; { membro } = aberto

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    const { data, error } = await buscarTudo(() => supabase
      .from('membros')
      .select(`
        id, nome, telefone, email, cpf, data_inicio, status, observacoes, token_publico, user_id,
        planos_contribuicao ( id, valor, dia_vencimento, vigencia_inicio, vigencia_fim )
      `)
      .order('nome')
      .order('id'))

    if (error) {
      setErro('Não foi possível carregar os membros: ' + error.message)
    } else {
      setMembros(
        data.map((m) => ({
          ...m,
          plano: m.planos_contribuicao.find((p) => !p.vigencia_fim) ?? null,
        })),
      )
    }
    setCarregando(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar()
  }, [carregar])

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const termoDigitos = somenteDigitos(busca)
    return membros.filter((m) => {
      if (filtroStatus !== 'todos' && m.status !== filtroStatus) return false
      if (!termo) return true
      return (
        m.nome.toLowerCase().includes(termo) ||
        (m.email ?? '').toLowerCase().includes(termo) ||
        (termoDigitos.length >= 3 &&
          (somenteDigitos(m.telefone).includes(termoDigitos) ||
            somenteDigitos(m.cpf).includes(termoDigitos)))
      )
    })
  }, [membros, busca, filtroStatus])

  const totalMensal = lista
    .filter((m) => m.status === 'ativo' && m.plano)
    .reduce((soma, m) => soma + Number(m.plano.valor), 0)

  function aoSalvar() {
    setFormulario(null)
    carregar()
  }

  return (
    <>
      <div className="topo-pagina">
        <h1 className="titulo-pagina">Membros</h1>
        <button className="btn-principal btn-auto" onClick={() => setFormulario({ membro: null })}>
          + Novo membro
        </button>
      </div>

      <div className="barra-filtros">
        <input
          className="campo-busca"
          type="search"
          placeholder="Buscar por nome, e-mail, telefone, CPF ou CNPJ"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
          <option value="ativo">Ativos</option>
          <option value="inativo">Inativos</option>
          <option value="todos">Todos</option>
        </select>
      </div>

      {erro && <div className="erro">{erro}</div>}

      {carregando ? (
        <p className="aviso">Carregando...</p>
      ) : lista.length === 0 ? (
        <p className="aviso">
          {membros.length === 0 ? 'Nenhum membro cadastrado ainda. Clique em "+ Novo membro".' : 'Nenhum membro encontrado.'}
        </p>
      ) : (
        <>
          <p className="resumo-lista">
            {lista.length} {lista.length === 1 ? 'membro' : 'membros'} · Total mensal (ativos):{' '}
            <strong>{formatarMoeda(totalMensal)}</strong>
          </p>
          <div className="tabela-container">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Telefone</th>
                  <th>CPF/CNPJ</th>
                  <th className="num">Valor</th>
                  <th className="num">Vence dia</th>
                  <th>Desde</th>
                  <th>Situação</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lista.map((m) => (
                  <tr key={m.id}>
                    <td>
                      {m.nome}
                      {m.user_id && <span className="selo selo-ativo selo-app" title="Tem acesso à Área do Investidor">App</span>}
                    </td>
                    <td>{formatarTelefone(m.telefone)}</td>
                    <td>{mascararCpf(m.cpf)}</td>
                    <td className="num">{formatarMoeda(m.plano?.valor)}</td>
                    <td className="num">{m.plano?.dia_vencimento ?? '—'}</td>
                    <td>{formatarData(m.data_inicio)}</td>
                    <td>
                      <span className={`selo selo-${m.status}`}>{m.status === 'ativo' ? 'Ativo' : 'Inativo'}</span>
                    </td>
                    <td>
                      <button className="btn-link" onClick={() => setFormulario({ membro: m })}>
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {formulario && (
        <MembroFormulario
          membro={formulario.membro}
          membros={membros}
          aoFechar={() => setFormulario(null)}
          aoSalvar={aoSalvar}
          aoAlterarAcesso={carregar}
        />
      )}
    </>
  )
}
