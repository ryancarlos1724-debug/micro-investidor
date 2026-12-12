// Chave usada para lembrar por que a sessão acabou (mostrada na tela de login)
export const CHAVE_MOTIVO = 'idr_sessao_motivo'

// Mensagem para mostrar na tela de login quando a sessão acabou por tempo
export function lerMotivoSaida() {
  const motivo = sessionStorage.getItem(CHAVE_MOTIVO) // apagado no próximo login
  return motivo === 'expirou' ? 'Por segurança, sua sessão foi encerrada. Entre novamente.' : ''
}
