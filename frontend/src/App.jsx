import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Register from './pages/Register'
import Login from './pages/Login'
import Chat from './pages/Chat'
import { useAuth } from './AuthContext'

function Loading() {
  return <div className="flex min-h-screen items-center justify-center text-[#075e54]">Loading...</div>
}

function Private({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  return user ? children : <Navigate to="/login" replace />
}

function Public({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  return user ? <Navigate to="/chat" replace /> : children
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/chat" replace />} />
        <Route path="/register" element={<Public><Register /></Public>} />
        <Route path="/login" element={<Public><Login /></Public>} />
        <Route path="/chat" element={<Private><Chat /></Private>} />
        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
