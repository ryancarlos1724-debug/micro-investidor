import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../services/AuthContext'
import ModalPix from '../../components/ModalPix'
import { PIX_ATIVO } from '../../services/pix'
import { formatarData, formatarMoeda, formatarTelefone, hojeIso } from '../../utils/formatos'
import TrocarSenha from './TrocarSenha'
import PedidoSaidaMembro from './PedidoSaidaMembro'

const ABAS = [
  { id: 'inicio', rotulo: 'Início' },
  { id: 'contribuicoes', rotulo: 'Contribuições' },
  { id: 'dados', rotulo: 'Meus dados' },
  { id: 'saida', rotulo: 'Deixar de ser Investidor' },
]

const ROTULOS = { pendente: 'Em aberto', atrasado: 'Atrasada', pago: 'Paga' }

function situacao(c, hoje) {
  if (c.status === 'pago') return 'pago'
  return c.vencimento < hoje ? 'atrasado' : 'pendente'
}

function nomeDoMes(competencia) {
  const [ano, mes] = competencia.split('-').map(Number)
  const texto = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

export default function AreaMembro() {
  const { session, loading, sair } = useAuth()

  if (loading) return <p className="aviso" style={{ padding: 24 }}>Carregando...</p>
  if (!session) return <Navigate to="/membro/entrar" replace />
  if (session.user.user_metadata?.trocar_senha) return <TrocarSenha primeiroAcesso />

  return <Area sair={sair} userId={session.user.id} />
}

function Area({ sair, userId }) {
  const [dados, setDados] = useState(undefined) // undefined = carregando; null = não é membro
  const [erro, setErro] = useState('')
  const [aba, setAba] = useState('inicio')
  const [pix, setPix] = useState(null)
  const [trocandoSenha, setTrocandoSenha] = useState(false)
  const hoje = hojeIso()

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('minha_area')
    if (error) return setErro('Não foi possível carregar seus dados. Tente novamente mais tarde.')
    setErro('')
    setDados(data)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar()
    // Registra a entrada uma vez por sessão do navegador (aparece para o ADM)
    const chave = `entrada-registrada-${userId}`
    if (!sessionStorage.getItem(chave)) {
      sessionStorage.setItem(chave, '1')
      supabase.rpc('membro_registrar_acao', { p_acao: 'entrou' })
    }
  }, [carregar, userId])

  if (erro) return <Moldura sair={sair}><div className="erro">{erro}</div></Moldura>
  if (dados === undefined) return <Moldura sair={sair}><p className="aviso">Carregando...</p></Moldura>
  if (dados === null) {
    return (
      <Moldura sair={sair}>
        <div className="cartao-membro">
          <h2>Acesso não encontrado</h2>
          <p>Este login não está ligado a nenhum Investidor. Fale com a administração da igreja.</p>
        </div>
      </Moldura>
    )
  }

  if (trocandoSenha) return <TrocarSenha aoTerminar={() => setTrocandoSenha(false)} />

  const { membro, plano, contribuicoes, pedido_saida: pedido } = dados
  const emAberto = contribuicoes.filter((c) => c.status !== 'pago')
  const primeiroNome = membro.nome.split(' ')[0]

  function fecharPix() {
    setPix(null)
    carregar()
  }

  return (
    <Moldura sair={sair}>
      <h1 className="titulo-membro">Olá, {primeiroNome}!</h1>

      <nav className="abas-membro">
        {ABAS.map((a) => (
          <button key={a.id} className={`aba ${aba === a.id ? 'ativa' : ''}`} onClick={() => setAba(a.id)}>
            {a.rotulo}
          </button>
        ))}
      </nav>

      {aba === 'inicio' && (
        <>
          {membro.status !== 'ativo' && (
            <div className="erro">Seu cadastro está inativo. Em caso de dúvida, fale com a administração.</div>
          )}
          {pedido && ['pendente', 'contatado'].includes(pedido.status) && (
            <div className="alerta-pedidos alerta-estatico">
              <strong>Seu pedido de saída foi recebido.</strong>
              <span>Um administrador entrará em contato.</span>
            </div>
          )}

          <div className="cartao-membro">
            <span className="rotulo">Sua contribuição mensal</span>
            <strong className="valor-grande">{plano ? formatarMoeda(plano.valor) : '—'}</strong>
            {plano && <span className="dica">Vencimento todo dia {plano.dia_vencimento}</span>}
          </div>

          <h2 className="subtitulo-membro">Em aberto</h2>
          {emAberto.length === 0 ? (
            <div className="cartao-membro">
              <p className="texto-ok">Tudo em dia. Obrigado pela sua fidelidade!</p>
            </div>
          ) : (
            <>
              <ListaContribuicoes lista={emAberto} hoje={hoje} aoPagar={setPix} />
              {!PIX_ATIVO && <p className="dica">Para pagar, fale com a administração da igreja.</p>}
            </>
          )}
        </>
      )}

      {aba === 'contribuicoes' && (
        contribuicoes.length === 0
          ? <p className="aviso">Nenhuma contribuição gerada ainda.</p>
          : <ListaContribuicoes lista={contribuicoes} hoje={hoje} aoPagar={setPix} />
      )}

      {aba === 'dados' && (
        <div className="cartao-membro">
          <dl className="dados-membro">
            <dt>Nome</dt><dd>{membro.nome}</dd>
            <dt>E-mail</dt><dd>{membro.email || '—'}</dd>
            <dt>Telefone</dt><dd>{formatarTelefone(membro.telefone)}</dd>
            <dt>CPF/CNPJ</dt><dd>{membro.cpf_final ? `terminado em ${membro.cpf_final}` : "—"}</dd>
            <dt>Investidor desde</dt><dd>{formatarData(membro.data_inicio)}</dd>
            <dt>Situação</dt><dd>{membro.status === 'ativo' ? 'Ativo' : 'Inativo'}</dd>
          </dl>
          <p className="dica">Algum dado errado? Fale com a administração da igreja para corrigir.</p>
          <button className="btn-secundario btn-pequeno" onClick={() => setTrocandoSenha(true)}>
            Trocar minha senha
          </button>
        </div>
      )}

      {aba === 'saida' && (
        <PedidoSaidaMembro pedido={pedido} ativo={membro.status === 'ativo'} aoEnviar={carregar} />
      )}

      {pix && (
        <ModalPix contribuicao={{ ...pix, membros: { nome: membro.nome } }} aoFechar={fecharPix} paraMembro />
      )}
    </Moldura>
  )
}

function ListaContribuicoes({ lista, hoje, aoPagar }) {
  return (
    <div className="lista-membro">
      {lista.map((c) => {
        const s = situacao(c, hoje)
        return (
          <div key={c.id} className="cartao-membro linha-contribuicao">
            <div>
              <strong>{nomeDoMes(c.competencia)}</strong>
              <span className="dica">
                {formatarMoeda(c.valor)} · vence {formatarData(c.vencimento)}
                {c.pago_em && ` · paga em ${new Date(c.pago_em).toLocaleDateString('pt-BR')}`}
              </span>
            </div>
            {s === 'pago' ? (
              <span className="selo selo-contrib-pago">{ROTULOS[s]}</span>
            ) : (
              <div className="acao-contribuicao">
                <span className={`selo selo-contrib-${s}`}>{ROTULOS[s]}</span>
                {PIX_ATIVO && <button className="btn-principal btn-pequeno" onClick={() => aoPagar(c)}>Pagar com Pix</button>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Moldura({ sair, children }) {
  return (
    <div className="membro-fundo">
      <header className="membro-topo">
        <img src="/logo.svg" alt="Micro Investidor" className="membro-logo" />
        <button className="btn-sair" onClick={sair}>Sair da conta</button>
      </header>
      <main className="membro-conteudo">{children}</main>
    </div>
  )
}
