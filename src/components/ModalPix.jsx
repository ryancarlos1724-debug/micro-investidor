import { useEffect, useState } from 'react'
import { NOME_PROVEDOR, pedirPix, pixFoiPago } from '../services/pix'
import { linkWhatsApp } from '../services/pedidos'
import { formatarData, formatarMoeda } from '../utils/formatos'

// De quanto em quanto tempo a janela confere se o Pix foi pago, e por quanto tempo
const CONFERIR_A_CADA_MS = 6000
const CONFERIR_ATE_MS = 10 * 60 * 1000

// paraMembro = aberto pelo próprio membro na área dele (sem botões de envio)
export default function ModalPix({ contribuicao: c, aoFechar, paraMembro = false }) {
  const [pagamento, setPagamento] = useState(null)
  const [pago, setPago] = useState(false)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')

  useEffect(() => {
    let ativo = true
    async function gerar() {
      const r = await pedirPix(c.id)
      if (!ativo) return
      if (r?.pago) return setPago(true)
      if (!r?.pagamento) return setErro(r?.erro ?? 'Erro ao gerar o Pix.')
      setPagamento(r.pagamento)
    }
    gerar()
    return () => {
      ativo = false
    }
  }, [c.id])

  // Com o Pix na tela, confere de tempos em tempos se o pagamento foi aprovado
  useEffect(() => {
    if (!pagamento || pago) return
    let ativo = true
    let espera
    const inicio = Date.now()
    async function conferir() {
      const aprovado = document.visibilityState === 'visible' && (await pixFoiPago(c.id))
      if (!ativo) return
      if (aprovado) return setPago(true)
      if (Date.now() - inicio < CONFERIR_ATE_MS) espera = setTimeout(conferir, CONFERIR_A_CADA_MS)
    }
    espera = setTimeout(conferir, CONFERIR_A_CADA_MS)
    return () => {
      ativo = false
      clearTimeout(espera)
    }
  }, [pagamento, pago, c.id])

  async function copiar(texto, qual) {
    await navigator.clipboard.writeText(texto)
    setCopiado(qual)
    setTimeout(() => setCopiado(''), 2000)
  }

  const primeiroNome = (c.membros?.nome ?? '').split(' ')[0]
  const mensagem = pagamento
    ? `Olá, ${primeiroNome}! Segue sua contribuição Micro Investidor de ${formatarMoeda(c.valor)}, vencimento ${formatarData(c.vencimento)}.\n\n${pagamento.link_pagamento ? `Pague pelo link: ${pagamento.link_pagamento}\n\nOu use o` : 'Use o'} Pix copia e cola:\n${pagamento.pix_copia_cola}\n\nDeus abençoe!`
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
        {!erro && !pagamento && !pago && <p className="aviso">{paraMembro ? 'Gerando seu Pix...' : `Gerando Pix no ${NOME_PROVEDOR}...`}</p>}
        {pago && <div className="sucesso" role="status"><strong>Pagamento aprovado!</strong> A contribuição já está como paga.</div>}

        {pagamento && !pago && (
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
          {pagamento && !pago && !paraMembro && (
            <button type="button" className="btn-secundario" onClick={() => copiar(mensagem, 'msg')}>
              {copiado === 'msg' ? 'Mensagem copiada!' : 'Copiar mensagem'}
            </button>
          )}
          {pagamento && !pago && whats && !paraMembro && (
            <a className="btn-principal btn-auto" href={`${whats}?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noreferrer">
              Enviar no WhatsApp
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
