import { useEffect, useState } from 'react'
import { supabase } from '../services/supabase'
import { linkWhatsApp } from '../services/pedidos'
import { formatarData, formatarMoeda } from '../utils/formatos'

// Lê a mensagem de erro devolvida pela Edge Function
async function mensagemDeErro(error) {
  try {
    const corpo = await error.context.json()
    if (corpo?.erro) return corpo.erro
  } catch {
    // sem corpo legível
  }
  if (error?.message?.includes('Failed to send')) {
    return 'Não foi possível falar com o servidor. Verifique se a função "asaas-criar-pix" foi publicada no Supabase.'
  }
  return error?.message ?? 'Erro ao gerar o Pix.'
}

// Evita pedir o mesmo Pix duas vezes ao mesmo tempo (ex.: duplo clique ou
// o React abrindo a janela duas vezes no modo de desenvolvimento)
const emAndamento = new Map()
function pedirPix(contribuicaoId) {
  if (!emAndamento.has(contribuicaoId)) {
    const pedido = supabase.functions
      .invoke('asaas-criar-pix', { body: { contribuicao_id: contribuicaoId } })
      .finally(() => emAndamento.delete(contribuicaoId))
    emAndamento.set(contribuicaoId, pedido)
  }
  return emAndamento.get(contribuicaoId)
}

// paraMembro = aberto pelo próprio membro na área dele (sem botões de envio)
export default function ModalPix({ contribuicao: c, aoFechar, paraMembro = false }) {
  const [pagamento, setPagamento] = useState(null)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')

  useEffect(() => {
    let ativo = true
    async function gerar() {
      const { data, error } = await pedirPix(c.id)
      if (!ativo) return
      if (error) return setErro(await mensagemDeErro(error))
      if (data?.erro) return setErro(data.erro)
      setPagamento(data.pagamento)
    }
    gerar()
    return () => {
      ativo = false
    }
  }, [c.id])

  async function copiar(texto, qual) {
    await navigator.clipboard.writeText(texto)
    setCopiado(qual)
    setTimeout(() => setCopiado(''), 2000)
  }

  const primeiroNome = (c.membros?.nome ?? '').split(' ')[0]
  const mensagem = pagamento
    ? `Olá, ${primeiroNome}! Segue sua contribuição Investidores do Reino de ${formatarMoeda(c.valor)}, vencimento ${formatarData(c.vencimento)}.\n\nPague pelo link: ${pagamento.link_pagamento}\n\nOu use o Pix copia e cola:\n${pagamento.pix_copia_cola}\n\nDeus abençoe!`
    : ''
  const whats = linkWhatsApp(c.membros?.telefone)

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <div className="modal modal-pequeno" onClick={(e) => e.stopPropagation()}>
        <h2>{paraMembro ? 'Pagar com Pix' : 'Pix da contribuição'}</h2>
        <p className="dica">
          {!paraMembro && <>{c.membros?.nome} · </>}{formatarMoeda(c.valor)} · vencimento {formatarData(c.vencimento)}
        </p>

        {erro && <div className="erro">{erro}</div>}
        {!erro && !pagamento && <p className="aviso">{paraMembro ? 'Gerando seu Pix...' : 'Gerando Pix no Asaas...'}</p>}

        {pagamento && (
          <>
            {pagamento.qr_code_url && (
              <img className="qr-pix" src={pagamento.qr_code_url} alt="QR Code Pix" />
            )}

            <div className="campo">
              <label>Pix copia e cola</label>
              <div className="link-pessoal">
                <input readOnly value={pagamento.pix_copia_cola ?? ''} onFocus={(e) => e.target.select()} />
                <button type="button" className="btn-secundario btn-pequeno" onClick={() => copiar(pagamento.pix_copia_cola, 'pix')}>
                  {copiado === 'pix' ? 'Copiado!' : 'Copiar'}
                </button>
              </div>
            </div>

            {pagamento.link_pagamento && (
              <div className="campo">
                <label>Link de pagamento</label>
                <div className="link-pessoal">
                  <input readOnly value={pagamento.link_pagamento} onFocus={(e) => e.target.select()} />
                  <button type="button" className="btn-secundario btn-pequeno" onClick={() => copiar(pagamento.link_pagamento, 'link')}>
                    {copiado === 'link' ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
              </div>
            )}

            <p className="dica">
              {paraMembro
                ? 'Abra o app do seu banco, escolha Pix e leia o QR Code ou cole o código. A confirmação aparece aqui em alguns instantes depois do pagamento.'
                : 'Quando o membro pagar, a contribuição muda para "Pago" automaticamente.'}
            </p>
          </>
        )}

        <div className="acoes-modal">
          <button type="button" className="btn-secundario" onClick={aoFechar}>Fechar</button>
          {pagamento && !paraMembro && (
            <button type="button" className="btn-secundario" onClick={() => copiar(mensagem, 'msg')}>
              {copiado === 'msg' ? 'Mensagem copiada!' : 'Copiar mensagem'}
            </button>
          )}
          {pagamento && whats && !paraMembro && (
            <a className="btn-principal btn-auto" href={`${whats}?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noreferrer">
              Enviar no WhatsApp
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
