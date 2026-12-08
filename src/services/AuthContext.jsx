import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase'

const AuthContext = createContext(null)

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

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      if (data.session) setAdmin(await buscarAdmin(data.session.user.id))
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_evento, s) => {
      setSession(s)
      if (!s) setAdmin(null)
    })
    return () => subscription.unsubscribe()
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
  }

  async function sair() {
    await supabase.auth.signOut()
  }

  return (
    <AuthContext.Provider value={{ session, admin, loading, entrar, sair }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)