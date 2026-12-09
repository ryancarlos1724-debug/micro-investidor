import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './services/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Membros from './pages/Membros'
import Contribuicoes from './pages/Contribuicoes'
import PedidosSaida from './pages/PedidosSaida'
import SolicitarSaida from './pages/SolicitarSaida'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* Página pública do membro (sem login) */}
          <Route path="/saida/:token" element={<SolicitarSaida />} />

          <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/membros" element={<Membros />} />
            <Route path="/contribuicoes" element={<Contribuicoes />} />
            <Route path="/pedidos-saida" element={<PedidosSaida />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
