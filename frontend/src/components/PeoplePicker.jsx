import { useEffect, useState } from 'react'
import { api } from '../api'

// mode "create": name + members -> new group. mode "add": pick people to add to the open group.
export default function PeoplePicker({ mode, excludeIds = [], onSubmit, onClose }) {
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [picked, setPicked] = useState([])

  useEffect(() => {
    if (query.trim().length < 2) return
    const t = setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(query.trim())}`).then((d) => setResults(d.users)).catch(() => {})
    }, 300)
    return () => clearTimeout(t)
  }, [query])

  const shown = (query.trim().length >= 2 ? results : []).filter(
    (u) => !picked.some((p) => p.id === u.id) && !excludeIds.includes(u.id),
  )
  const ready = picked.length > 0 && (mode === 'add' || name.trim())

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="text-lg font-bold text-[#075e54]">{mode === 'create' ? 'New group' : 'Add people'}</h2>
        {mode === 'create' && (
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Group name"
            className="w-full rounded-lg border p-2.5 outline-none focus:ring-2 focus:ring-[#25d366]" />
        )}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or @username"
          className="w-full rounded-lg border p-2.5 outline-none focus:ring-2 focus:ring-[#25d366]" />
        <div className="flex flex-wrap gap-2">
          {picked.map((p) => (
            <button key={p.id} onClick={() => setPicked((l) => l.filter((x) => x.id !== p.id))}
              className="rounded-full bg-[#d9fdd3] px-3 py-1 text-sm">{p.name} &times;</button>
          ))}
        </div>
        <div className="max-h-48 overflow-y-auto">
          {shown.map((u) => (
            <button key={u.id} onClick={() => setPicked((l) => [...l, u])} className="block w-full rounded-lg p-2 text-left hover:bg-[#f0f2f5]">
              <b>{u.name}</b> <span className="text-sm text-gray-500">@{u.username}</span>
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-gray-600 hover:bg-[#f0f2f5]">Cancel</button>
          <button disabled={!ready} onClick={() => onSubmit(name.trim(), picked.map((p) => p.id))}
            className="rounded-lg bg-[#075e54] px-4 py-2 font-semibold text-white disabled:opacity-50">
            {mode === 'create' ? 'Create group' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  )
}
