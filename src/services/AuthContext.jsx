import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import AnimacaoEntrada from '../components/AnimacaoEntrada'
import { CHAVE_MOTIVO } from './sessao'

const AuthContext = createContext(null)

// ---- Limites de sessão (segurança) ----
// Sem usar o app por 30 minutos -> pede login de novo
const INATIVIDADE_MS = 30 * 60 * 1000
// Mesmo usando, depois de 12 horas -> pede login de novo
const MAXIMO_MS = 12 * 60 * 60 * 1000

const CHAVE_INICIO = 'idr_sessao_inicio'
const CHAVE_ATIVIDADE = 'idr_sessao_atividade'

function agora() {
  return Date.now()
}

function marcarInicio() {
  localStorage.setItem(CHAVE_INICIO, String(agora()))
  localStorage.setItem(CHAVE_ATIVIDADE, String(agora()))
}

function limparMarcas() {
  localStorage.removeItem(CHAVE_INICIO)
  localStorage.removeItem(CHAVE_ATIVIDADE)
}

function sessaoVencida() {
  const inicio = Number(localStorage.getItem(CHAVE_INICIO))
  const atividade = Number(localStorage.getItem(CHAVE_ATIVIDADE))
  // Sessão de antes desta regra: começa a contar agora
  if (!inicio || !atividade) {
    marcarInicio()
    return false
  }
  return agora() - atividade > INATIVIDADE_MS || agora() - inicio > MAXIMO_MS
}

async function buscarAdmin(userId) {
  const { data, error } = await supabase
    .from('administradores')
    .select('*')
    .eq('user_id', userId)
    .eq('ativo', true)
    .maybeSingle()
  if (error) return null
  return data
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [admin, setAdmin] = useState(null)
  const [loading, setLoading] = useState(true)
  // Animação do logo: toda vez que o app abre e depois do login
  const [animar, setAnimar] = useState(true)
  const ultimaAnimacao = useRef(0)

  const encerrarPorTempo = useCallback(async () => {
    sessionStorage.setItem(CHAVE_MOTIVO, 'expirou')
    limparMarcas()
    await supabase.auth.signOut()
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session && sessaoVencida()) {
        await encerrarPorTempo()
        setSession(null)
        setLoading(false)
        return
      }
      setSession(data.session)
      if (data.session) setAdmin(await buscarAdmin(data.session.user.id))
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, s) => {
      if (evento === 'SIGNED_OUT') limparMarcas()
      setSession(s)
      if (!s) setAdmin(null)
    })
    return () => subscription.unsubscribe()
  }, [encerrarPorTempo])

  // Conta o uso do app e confere os limites de tempo
  useEffect(() => {
    if (!session) return

    let ultimaGravacao = 0
    function registrarUso() {
      if (agora() - ultimaGravacao < 15000) return
      ultimaGravacao = agora()
      localStorage.setItem(CHAVE_ATIVIDADE, String(agora()))
    }
    function conferir() {
      if (sessaoVencida()) encerrarPorTempo()
    }
    function aoVoltar() {
      if (document.visibilityState === 'visible') conferir()
    }

    const eventos = ['pointerdown', 'keydown', 'touchstart', 'scroll']
    eventos.forEach((ev) => window.addEventListener(ev, registrarUso, { passive: true }))
    document.addEventListener('visibilitychange', aoVoltar)
    window.addEventListener('focus', conferir)
    const relogio = setInterval(conferir, 30000)

    return () => {
      eventos.forEach((ev) => window.removeEventListener(ev, registrarUso))
      document.removeEventListener('visibilitychange', aoVoltar)
      window.removeEventListener('focus', conferir)
      clearInterval(relogio)
    }
  }, [session, encerrarPorTempo])

  // Chamado pelas telas de login quando a senha confere
  const loginFeito = useCallback(() => {
    marcarInicio()
    sessionStorage.removeItem(CHAVE_MOTIVO)
    // Se o app acabou de abrir (animação há pouco), não repete
    if (Date.now() - ultimaAnimacao.current > 20000) setAnimar(true)
  }, [])

  const fimAnimacao = useCallback(() => {
    ultimaAnimacao.current = Date.now()
    setAnimar(false)
  }, [])

  async function entrar(email, senha) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha })
    if (error) throw new Error('E-mail ou senha inválidos.')

    const adm = await buscarAdmin(data.user.id)
    if (!adm) {
      await supabase.auth.signOut()
      throw new Error('Este usuário não tem permissão administrativa.')
    }
    setAdmin(adm)
    loginFeito()
  }

  async function sair() {
    await supabase.auth.signOut()
  }

  return (
    <AuthContext.Provider value={{ session, admin, loading, entrar, sair, loginFeito }}>
      {children}
      {animar && <AnimacaoEntrada aoTerminar={fimAnimacao} />}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)

