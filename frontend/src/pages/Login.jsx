import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../AuthContext'

const input = 'mt-1 w-full rounded-lg border p-3 outline-none focus:ring-2 focus:ring-[#25d366]'

export default function Login() {
  const { login } = useAuth()
  const [form, setForm] = useState({ identifier: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(form.identifier, form.password)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#e9edef] p-5">
      <form onSubmit={handleSubmit} className="w-full max-w-md space-y-5 rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-center text-3xl font-bold text-[#075e54]">OUR WHATSAPP</h1>
        <p className="text-center text-gray-500">Welcome back!</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <label className="block text-sm font-medium">
          Username or email
          <input required value={form.identifier} autoComplete="username" placeholder="@yourusername or email"
            onChange={(e) => setForm({ ...form, identifier: e.target.value })} className={input} />
        </label>
        <label className="block text-sm font-medium">
          Password
          <input required type="password" value={form.password} autoComplete="current-password" placeholder="Your password"
            onChange={(e) => setForm({ ...form, password: e.target.value })} className={input} />
        </label>

        <button type="submit" disabled={busy}
          className="w-full rounded-lg bg-[#075e54] p-3 font-semibold text-white hover:bg-[#064e46] disabled:opacity-60">
          {busy ? 'Logging in...' : 'Log in'}
        </button>
        <p className="text-center text-sm text-gray-500">
          New to OURS? <Link to="/register" className="font-semibold text-[#075e54]">Create account</Link>
        </p>
      </form>
    </main>
  )
}
