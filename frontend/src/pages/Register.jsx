import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../AuthContext'

const input = 'mt-1 w-full rounded-lg border p-3 outline-none focus:ring-2 focus:ring-[#25d366]'

export default function Register() {
  const { register } = useAuth()
  const [form, setForm] = useState({ name: '', username: '', email: '', password: '', confirmPassword: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function update(e) {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (form.password !== form.confirmPassword) return setError('Passwords do not match.')
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(form.username))
      return setError('Username must be 3-20 characters (letters, numbers or underscores).')
    setBusy(true)
    try {
      const { name, username, email, password } = form
      await register({ name, username, email, password })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const field = (label, name, extra = {}) => (
    <label className="block text-sm font-medium">
      {label}
      <input required name={name} value={form[name]} onChange={update} className={input} {...extra} />
    </label>
  )

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#e9edef] p-5">
      <form onSubmit={handleSubmit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-center text-3xl font-bold text-[#075e54]">OUR WHATSAPP</h1>
        <p className="text-center text-gray-500">Create your account</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {field('Full name', 'name', { placeholder: 'Your name' })}
        {field('Username', 'username', { placeholder: 'yourusername', autoComplete: 'username' })}
        {field('Email', 'email', { type: 'email', placeholder: 'you@example.com', autoComplete: 'email' })}
        {field('Password', 'password', { type: 'password', minLength: 8, placeholder: 'At least 8 characters', autoComplete: 'new-password' })}
        {field('Confirm password', 'confirmPassword', { type: 'password', placeholder: 'Enter password again', autoComplete: 'new-password' })}

        <button type="submit" disabled={busy}
          className="w-full rounded-lg bg-[#075e54] p-3 font-semibold text-white hover:bg-[#064e46] disabled:opacity-60">
          {busy ? 'Creating...' : 'Create account'}
        </button>
        <p className="text-center text-sm text-gray-500">
          Already registered? <Link to="/login" className="font-semibold text-[#075e54]">Log in</Link>
        </p>
      </form>
    </main>
  )
}
