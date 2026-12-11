import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './services/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Membros from './pages/Membros'
import Contribuicoes from './pages/Contribuicoes'
import PedidosSaida from './pages/PedidosSaida'
import AvisosWhatsapp from './pages/AvisosWhatsapp'
import SolicitarSaida from './pages/SolicitarSaida'
import MembroEntrar from './pages/membro/MembroEntrar'
import AreaMembro from './pages/membro/AreaMembro'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* Página pública do membro (sem login) */}
          <Route path="/saida/:token" element={<SolicitarSaida />} />
          {/* Área do membro (login próprio do membro) */}
          <Route path="/membro/entrar" element={<MembroEntrar />} />
          <Route path="/membro" element={<AreaMembro />} />

          <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/membros" element={<Membros />} />
            <Route path="/contribuicoes" element={<Contribuicoes />} />
            <Route path="/pedidos-saida" element={<PedidosSaida />} />
            <Route path="/avisos" element={<AvisosWhatsapp />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
