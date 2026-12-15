import { useState } from 'react'
import { supabase } from '../services/supabase'
import { linkSaida, linkWhatsApp } from '../services/pedidos'
import { PIX_ATIVO } from '../services/pix'
import {
  converterValor,
  enderecoSite,
  formatarCpf,
  formatarData,
  formatarMoeda,
  hojeIso,
  normalizarNome,
  somenteDigitos,
  tipoDocumento,
  validarDocumento,
} from '../utils/formatos'

// membro = null para cadastrar um novo; ou o membro (com .plano) para editar
export default function MembroFormulario({ membro, membros = [], aoFechar, aoSalvar, aoAlterarAcesso }) {
  const editando = Boolean(membro)
  const [form, setForm] = useState({
    nome: membro?.nome ?? '',
    telefone: membro?.telefone ?? '',
    email: membro?.email ?? '',
    cpf: membro?.cpf ? formatarCpf(membro.cpf) : '',
    data_inicio: membro?.data_inicio ?? hojeIso(),
    observacoes: membro?.observacoes ?? '',
    status: membro?.status ?? 'ativo',
    valor: membro?.plano ? String(membro.plano.valor).replace('.', ',') : '',
    dia_vencimento: membro?.plano ? String(membro.plano.dia_vencimento) : '',
  })
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  function alterar(campo) {
    return (e) => setForm({ ...form, [campo]: e.target.value })
  }

  function validar() {
    if (!form.nome.trim()) return 'Informe o nome do membro.'
    if (form.cpf && !validarDocumento(form.cpf)) {
      const tipo = tipoDocumento(form.cpf)
      return tipo
        ? `${tipo} inválido. Confira os números ou deixe em branco.`
        : 'Documento inválido: digite um CPF (11 números) ou um CNPJ (14 números), ou deixe em branco.'
    }
    const tel = somenteDigitos(form.telefone)
    if (form.telefone && (tel.length < 10 || tel.length > 11)) return 'Telefone deve ter DDD + número (10 ou 11 dígitos).'
    const valor = converterValor(form.valor)
    if (Number.isNaN(valor) || valor <= 0) return 'Informe um valor válido, por exemplo 100 ou 150,50.'
    const dia = Number(form.dia_vencimento)
    if (!Number.isInteger(dia) || dia < 1 || dia > 28) return 'O dia de vencimento deve ser entre 1 e 28.'
    return ''
  }

  async function aoEnviar(e) {
    e.preventDefault()
    const problema = validar()
    if (problema) return setErro(problema)

    // Nome igual pode ser a mesma pessoa cadastrada de novo: pergunta antes
    const igual = !editando && membros.find((m) => normalizarNome(m.nome) === normalizarNome(form.nome))
    if (igual) {
      const situacao = igual.status === 'ativo' ? 'ativo' : 'inativo'
      if (!window.confirm(`Já existe um membro ${situacao} chamado ${igual.nome}. Se for a mesma pessoa, ela será cobrada duas vezes. Cadastrar mesmo assim?`)) return
    }

    setErro('')
    setSalvando(true)
    const valor = converterValor(form.valor)
    const dia = Number(form.dia_vencimento)
    const cpf = somenteDigitos(form.cpf)
    const telefone = somenteDigitos(form.telefone)

    try {
      if (!editando) {
        const { error } = await supabase.rpc('cadastrar_membro', {
          p_nome: form.nome,
          p_telefone: telefone,
          p_email: form.email,
          p_cpf: cpf,
          p_data_inicio: form.data_inicio,
          p_observacoes: form.observacoes,
          p_valor: valor,
          p_dia_vencimento: dia,
        })
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('membros')
          .update({
            nome: form.nome.trim(),
            telefone: telefone || null,
            email: form.email.trim().toLowerCase() || null,
            cpf: cpf || null,
            data_inicio: form.data_inicio,
            observacoes: form.observacoes.trim() || null,
            status: form.status,
            updated_at: new Date().toISOString(),
          })
          .eq('id', membro.id)
        if (error) throw error

        const mudouPlano =
          !membro.plano ||
          Number(membro.plano.valor) !== valor ||
          Number(membro.plano.dia_vencimento) !== dia
        if (mudouPlano) {
          const { error: erroPlano } = await supabase.rpc('alterar_plano', {
            p_membro_id: membro.id,
            p_valor: valor,
            p_dia_vencimento: dia,
          })
          if (erroPlano) throw erroPlano
        }
      }
      aoSalvar()
    } catch (err) {
      setErro(traduzirErro(err))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={aoEnviar}>
        <h2>{editando ? 'Editar membro' : 'Novo membro'}</h2>

        {erro && <div className="erro">{erro}</div>}

        <div className="campo">
          <label htmlFor="nome">Nome completo *</label>
          <input id="nome" value={form.nome} onChange={alterar('nome')} required autoFocus />
        </div>

        <div className="linha-campos">
          <div className="campo">
            <label htmlFor="telefone">Telefone (WhatsApp)</label>
            <input id="telefone" value={form.telefone} onChange={alterar('telefone')} placeholder="(11) 91234-5678" />
          </div>
          <div className="campo">
            <label htmlFor="email">E-mail</label>
            <input id="email" type="email" value={form.email} onChange={alterar('email')} />
          </div>
        </div>

        <div className="linha-campos">
          <div className="campo">
            <label htmlFor="cpf">CPF ou CNPJ{PIX_ATIVO && ' (obrigatório para pagar por Pix)'}</label>
            <input id="cpf" value={form.cpf} onChange={alterar('cpf')} placeholder="CPF ou CNPJ (igreja)" onBlur={() => setForm((f) => ({ ...f, cpf: formatarCpf(f.cpf) }))} />
          </div>
          <div className="campo">
            <label htmlFor="data_inicio">Membro desde *</label>
            <input id="data_inicio" type="date" value={form.data_inicio} onChange={alterar('data_inicio')} required />
          </div>
        </div>

        <fieldset className="grupo-plano">
          <legend>Contribuição mensal</legend>
          <div className="linha-campos">
            <div className="campo">
              <label htmlFor="valor">Valor (R$) *</label>
              <input id="valor" inputMode="decimal" value={form.valor} onChange={alterar('valor')} placeholder="100,00" required />
            </div>
            <div className="campo">
              <label htmlFor="dia">Dia do vencimento (1 a 28) *</label>
              <input id="dia" type="number" min="1" max="28" value={form.dia_vencimento} onChange={alterar('dia_vencimento')} required />
            </div>
          </div>
          {editando && (
            <p className="dica">
              Se mudar o valor ou o dia, o novo plano vale a partir de hoje. Contribuições já geradas não mudam.
            </p>
          )}
          {editando && membro.planos_contribuicao?.length > 0 && (
            <div className="historico-planos">
              <strong>Histórico de valores</strong>
              <table>
                <thead>
                  <tr>
                    <th>Valor</th>
                    <th>Dia</th>
                    <th>De</th>
                    <th>Até</th>
                  </tr>
                </thead>
                <tbody>
                  {[...membro.planos_contribuicao]
                    .sort((a, b) => b.vigencia_inicio.localeCompare(a.vigencia_inicio))
                    .map((p) => (
                      <tr key={p.id}>
                        <td>{formatarMoeda(p.valor)}</td>
                        <td>{p.dia_vencimento}</td>
                        <td>{formatarData(p.vigencia_inicio)}</td>
                        <td>{p.vigencia_fim ? formatarData(p.vigencia_fim) : 'atual'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </fieldset>

        {editando && (
          <div className="campo">
            <label htmlFor="status">Situação</label>
            <select id="status" value={form.status} onChange={alterar('status')}>
              <option value="ativo">Ativo</option>
              <option value="inativo">Inativo</option>
            </select>
          </div>
        )}

        {editando && <AcessoApp membro={membro} aoAlterar={aoAlterarAcesso} />}

        {editando && membro.token_publico && <LinkPessoal token={membro.token_publico} />}

        <div className="campo">
          <label htmlFor="observacoes">Observações</label>
          <textarea id="observacoes" rows="2" value={form.observacoes} onChange={alterar('observacoes')} />
        </div>

        <div className="acoes-modal">
          <button type="button" className="btn-secundario" onClick={aoFechar} disabled={salvando}>
            Cancelar
          </button>
          <button className="btn-principal btn-auto" disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
    </div>
  )
}

function LinkPessoal({ token }) {
  const [copiado, setCopiado] = useState(false)
  const link = linkSaida(token)

  async function copiar() {
    await navigator.clipboard.writeText(link)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  return (
    <div className="campo">
      <label>Link pessoal do membro (solicitações / deixar de ser investidor)</label>
      <div className="link-pessoal">
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn-secundario btn-pequeno" onClick={copiar}>
          {copiado ? 'Copiado!' : 'Copiar'}
        </button>
      </div>
    </div>
  )
}

function traduzirErro(err) {
  const msg = err?.message ?? ''
  if (msg.includes('Could not find the function')) {
    return 'As funções do banco ainda não foram criadas. Rode o arquivo supabase/sql/002_funcoes_membros.sql no SQL Editor.'
  }
  if (msg.includes('row-level security') || err?.code === '42501') {
    return 'Sem permissão para salvar. Verifique se você está logado como administrador.'
  }
  if (err?.code === '23505') {
    const det = `${msg} ${err?.details ?? ''}`.toLowerCase()
    if (det.includes('cpf')) return 'Este CPF/CNPJ já está cadastrado em outro membro. Procure em Membros, inclusive nos inativos.'
    if (det.includes('telefone')) return 'Este telefone já está em outro membro. Rode o SQL 015 no Supabase para permitir o mesmo telefone em mais de um cadastro (ex.: igreja e pessoa).'
    if (det.includes('email')) return 'Este e-mail já está cadastrado em outro membro. Use outro e-mail ou deixe em branco.'
    return 'Já existe um registro com esses dados (possível duplicidade).'
  }
  if (err?.code === '23514') return `Valor não permitido pelo banco: ${msg}`
  return msg || 'Erro ao salvar. Tente novamente.'
}

// Acesso do membro à Área do Investidor (login com e-mail e senha)
function AcessoApp({ membro, aoAlterar }) {
  const [temAcesso, setTemAcesso] = useState(Boolean(membro.user_id))
  const [resultado, setResultado] = useState(null) // { email, senha }
  const [erro, setErro] = useState('')
  const [trabalhando, setTrabalhando] = useState(false)
  const [copiado, setCopiado] = useState(false)

  async function executar(acao) {
    if (acao === 'remover' && !window.confirm(`Remover o acesso de ${membro.nome} ao app? O cadastro e o histórico continuam.`)) return
    setErro('')
    setResultado(null)
    setTrabalhando(true)
    const { data, error } = await supabase.functions.invoke('membro-acesso', {
      body: { membro_id: membro.id, acao },
    })
    setTrabalhando(false)
    if (error) {
      let msg = error.message
      try {
        msg = (await error.context.json())?.erro ?? msg
      } catch {
        if (msg?.includes('Failed to send')) msg = 'Não foi possível falar com o servidor. Verifique se a função "membro-acesso" foi publicada no Supabase.'
      }
      return setErro(msg)
    }
    if (data?.erro) return setErro(data.erro)
    if (acao === 'remover') {
      setTemAcesso(false)
    } else {
      setTemAcesso(true)
      setResultado(data)
    }
    aoAlterar?.()
  }

  const primeiroNome = membro.nome.split(' ')[0]
  const mensagem = resultado
    ? `Olá, ${primeiroNome}! Seu acesso à Área do Micro Investidor está pronto.\n\nToque no link para entrar:\n${enderecoSite()}/membro/entrar\n\nE-mail: ${resultado.email}\nSenha provisória: ${resultado.senha}\n\nNo primeiro acesso você vai criar sua própria senha. Lá você vê suas contribuições${PIX_ATIVO ? ' e pode pagar com Pix' : ''}.\n\nDeus abençoe!`
    : ''
  const whats = linkWhatsApp(membro.telefone)

  async function copiar() {
    await navigator.clipboard.writeText(mensagem)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  return (
    <div className="acesso-app">
      <strong>Acesso à Área do Investidor (app do membro)</strong>
      <p className="dica" style={{ margin: '4px 0 0' }}>
        {temAcesso
          ? 'Este membro já tem login. Se ele esqueceu a senha, gere uma senha provisória nova.'
          : 'O membro entra com o e-mail do cadastro e uma senha provisória, que ele troca no primeiro acesso.'}
      </p>

      {erro && <div className="erro" style={{ marginTop: 10 }}>{erro}</div>}

      {resultado && (
        <div className="senha-provisoria">
          E-mail: <code>{resultado.email}</code>
          <br />
          Senha provisória: <code>{resultado.senha}</code>
          <p className="dica" style={{ margin: '6px 0 0' }}>Envie para o membro agora. Esta senha não aparece de novo.</p>
        </div>
      )}

      <div className="grupo-botoes">
        {!temAcesso && (
          <button type="button" className="btn-principal btn-auto btn-pequeno" onClick={() => executar('criar')} disabled={trabalhando}>
            {trabalhando ? 'Criando...' : 'Criar acesso'}
          </button>
        )}
        {temAcesso && (
          <>
            <button type="button" className="btn-secundario btn-pequeno" onClick={() => executar('nova_senha')} disabled={trabalhando}>
              {trabalhando ? 'Gerando...' : 'Gerar senha provisória'}
            </button>
            <button type="button" className="btn-link" onClick={() => executar('remover')} disabled={trabalhando}>
              Remover acesso
            </button>
          </>
        )}
        {resultado && (
          <>
            <button type="button" className="btn-secundario btn-pequeno" onClick={copiar}>
              {copiado ? 'Mensagem copiada!' : 'Copiar mensagem'}
            </button>
            {whats && (
              <a className="btn-principal btn-auto btn-pequeno" href={`${whats}?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noreferrer">
                Enviar no WhatsApp
              </a>
            )}
          </>
        )}
      </div>
    </div>
  )
}
