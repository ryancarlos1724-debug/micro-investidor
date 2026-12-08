import { Navigate } from 'react-router-dom'
import { useAuth } from '../services/AuthContext'

export default function ProtectedRoute({ children }) {
  const { session, admin, loading } = useAuth()

  if (loading) return <p style={{ padding: 24 }}>Carregando...</p>
  if (!session || !admin) return <Navigate to="/login" replace />

  return children
}