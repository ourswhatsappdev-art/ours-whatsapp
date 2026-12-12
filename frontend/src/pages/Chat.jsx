import { useCallback, useEffect, useRef, useState } from 'react'
import { api, uploadFile } from '../api'
import { useAuth } from '../AuthContext'
import { connectSocket } from '../socket'
import { getChats, putChats, getMessages, putMessages, clearCache } from '../lib/idb'
import { ensureKeyPair, encryptText } from '../lib/e2ee'
import { pushSupported, pushEnabled, enablePush, disablePush } from '../lib/push'
import { byTime, title, activity, preview, time } from '../lib/ui'
import { useCall } from '../hooks/useCall'
import Avatar from '../components/Avatar'
import MessageBubble from '../components/MessageBubble'
import CallOverlay from '../components/CallOverlay'
import PeoplePicker from '../components/PeoplePicker'

const MAX_FILE = 8 * 1024 * 1024

export default function Chat() {
  const { user, logout } = useAuth()
  const [chats, setChats] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [messages, setMessages] = useState({})
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [online, setOnline] = useState(navigator.onLine)
  const [typing, setTyping] = useState({})
  const [socket, setSocket] = useState(null)
  const [keys, setKeys] = useState(null)
  const [panel, setPanel] = useState(null) // 'create' | 'add' | null
  const [push, setPush] = useState('hidden') // hidden | off | on
  const [notice, setNotice] = useState('')
  const queueRef = useRef([])
  const lastTyping = useRef(0)
  const bottomRef = useRef(null)
  const fileRef = useRef(null)
  const { call, streams, callError, setCallError, start, accept, end } = useCall(socket, user.id)

  const bump = useCallback((m) => {
    setChats((prev) => prev.map((c) => (c.id === m.chatId ? { ...c, lastMessage: m } : c)).sort((a, b) => activity(b) - activity(a)))
  }, [])

  const addMessage = useCallback((m, removeId) => {
    setMessages((prev) => {
      const list = prev[m.chatId]
      if (!list) return prev
      return { ...prev, [m.chatId]: [...list.filter((x) => x.id !== m.id && x.id !== removeId), m].sort(byTime) }
    })
    putMessages(m.chatId, [m])
  }, [])

  const openChat = useCallback(async (id) => {
    setActiveId(id)
    const cached = await getMessages(id) // show saved history instantly / offline
    if (cached.length) setMessages((p) => (p[id] ? p : { ...p, [id]: cached }))
    try {
      const d = await api(`/chats/${id}/messages`)
      setMessages((p) => ({ ...p, [id]: [...d.messages, ...(p[id] || []).filter((m) => m.pending || m.failed)].sort(byTime) }))
      putMessages(id, d.messages)
    } catch { /* offline: cached messages stay */ }
  }, [])

  // Load chats: cache first, then network
  useEffect(() => {
    let alive = true
    getChats().then((c) => alive && c.length && setChats((prev) => (prev.length ? prev : c.sort((a, b) => activity(b) - activity(a)))))
    api('/chats')
      .then((d) => {
        if (!alive) return
        setChats(d.chats)
        const want = new URLSearchParams(window.location.search).get('c')
        if (want && d.chats.some((c) => c.id === want)) openChat(want)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [openChat])

  useEffect(() => { if (chats.length) putChats(chats) }, [chats])

  // Real-time events
  useEffect(() => {
    const s = connectSocket()
    setSocket(s)
    s.on('connect', () => api('/chats').then((d) => setChats(d.chats)).catch(() => {}))
    s.on('message:new', (m) => { addMessage(m); bump(m) })
    s.on('chat:new', (c) => setChats((prev) => (prev.some((x) => x.id === c.id) ? prev : [c, ...prev])))
    s.on('chat:update', (u) => setChats((prev) => prev.map((c) => (c.id === u.id ? { ...u, lastMessage: c.lastMessage } : c))))
    s.on('typing', ({ chatId }) => {
      setTyping((t) => ({ ...t, [chatId]: true }))
      setTimeout(() => setTyping((t) => ({ ...t, [chatId]: false })), 2000)
    })
    return () => s.disconnect()
  }, [addMessage, bump])

  // Encryption keys: create once per device, publish the public half
  useEffect(() => {
    ensureKeyPair(user.id)
      .then(async (k) => {
        setKeys(k)
        if (user.publicKey !== k.publicKey) await api('/keys', { method: 'PUT', body: { publicKey: k.publicKey } })
      })
      .catch(() => setNotice('Encryption is unavailable in this browser. Messages will be sent unencrypted.'))
  }, [user.id, user.publicKey])

  // Push notification availability
  useEffect(() => {
    if (!pushSupported()) return
    api('/push/key')
      .then(() => pushEnabled())
      .then((on) => setPush(on ? 'on' : 'off'))
      .catch(() => {})
  }, [])

  // Sending (with offline queue)
  const trySend = useCallback(
    async ({ chatId, payload, tempId }) => {
      try {
        const { message } = await api(`/chats/${chatId}/messages`, { method: 'POST', body: payload })
        addMessage(message, tempId)
        bump(message)
      } catch (err) {
        if (err.status) {
          setMessages((p) => ({ ...p, [chatId]: p[chatId].map((m) => (m.id === tempId ? { ...m, failed: true, pending: false } : m)) }))
        } else queueRef.current.push({ chatId, payload, tempId })
      }
    },
    [addMessage, bump],
  )
  const flush = useCallback(async () => {
    for (const item of queueRef.current.splice(0)) await trySend(item)
  }, [trySend])

  useEffect(() => {
    const on = () => { setOnline(true); flush() }
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [flush])

  useEffect(() => {
    if (query.trim().length < 2) return
    const t = setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(query.trim())}`).then((d) => setResults(d.users)).catch(() => {})
    }, 300)
    return () => clearTimeout(t)
  }, [query])
  const shown = query.trim().length >= 2 ? results : []

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, activeId])

  const active = chats.find((c) => c.id === activeId)
  const list = messages[activeId] || []
  const peerKey = active && !active.isGroup ? active.peer?.publicKey : null
  const secure = Boolean(keys && peerKey)

  const guard = (fn) => async (...a) => {
    try { await fn(...a) } catch (e) { setNotice(e.message || 'Something went wrong') }
  }

  const startChat = guard(async (person) => {
    const { chat } = await api('/chats', { method: 'POST', body: { userId: person.id } })
    setChats((prev) => (prev.some((c) => c.id === chat.id) ? prev : [chat, ...prev]))
    setQuery('')
    openChat(chat.id)
  })

  const createGroup = guard(async (name, userIds) => {
    const { chat } = await api('/chats/group', { method: 'POST', body: { name, userIds } })
    setChats((prev) => (prev.some((c) => c.id === chat.id) ? prev : [chat, ...prev]))
    setPanel(null)
    openChat(chat.id)
  })
  const addMembers = guard(async (_name, userIds) => {
    await api(`/chats/${activeId}/members`, { method: 'POST', body: { userIds } })
    setPanel(null)
  })
  const leaveGroup = guard(async () => {
    if (!window.confirm('Leave this group?')) return
    await api(`/chats/${activeId}/members/me`, { method: 'DELETE' })
    setChats((p) => p.filter((c) => c.id !== activeId))
    setActiveId(null)
  })

  const submit = guard(async (e) => {
    e.preventDefault()
    const body = text.trim()
    if (!body || !active) return
    let payload = { body }
    if (secure) {
      try {
        payload = { ...(await encryptText(keys.pair, user.id, peerKey, body)), encrypted: true }
      } catch {
        return setNotice('Could not encrypt the message, so it was not sent.')
      }
    }
    setText('')
    const tempId = `tmp-${Date.now()}`
    const temp = {
      id: tempId, chatId: active.id, body: payload.body, iv: payload.iv, encrypted: Boolean(payload.encrypted),
      text: body, createdAt: new Date().toISOString(), senderId: user.id, sender: { id: user.id, name: user.name }, pending: true,
    }
    setMessages((p) => ({ ...p, [active.id]: [...(p[active.id] || []), temp] }))
    if (navigator.onLine) trySend({ chatId: active.id, payload, tempId })
    else queueRef.current.push({ chatId: active.id, payload, tempId })
  })

  const pickFile = guard(async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file || !active) return
    if (file.size > MAX_FILE) return setNotice('Files must be 8 MB or smaller.')
    if (!navigator.onLine) return setNotice('Connect to the internet to send files.')
    const chatId = active.id
    const tempId = `tmp-${Date.now()}`
    const temp = {
      id: tempId, chatId, body: '', createdAt: new Date().toISOString(), senderId: user.id, sender: { id: user.id, name: user.name },
      attachment: { id: null, name: file.name, mime: file.type, size: file.size }, pending: true,
    }
    setMessages((p) => ({ ...p, [chatId]: [...(p[chatId] || []), temp] }))
    try {
      const { message } = await uploadFile(chatId, file)
      addMessage(message, tempId)
      bump(message)
    } catch (err) {
      setMessages((p) => ({ ...p, [chatId]: p[chatId].map((m) => (m.id === tempId ? { ...m, failed: true, pending: false } : m)) }))
      setNotice(err.message)
    }
  })

  function onType(e) {
    setText(e.target.value)
    if (activeId && Date.now() - lastTyping.current > 1500) {
      lastTyping.current = Date.now()
      socket?.emit('typing', { chatId: activeId })
    }
  }

  const toggleNotifications = guard(async () => {
    await enablePush()
    setPush('on')
  })

  const doLogout = async () => {
    await disablePush()
    await clearCache()
    await logout()
  }

  const callChat = call ? chats.find((c) => c.id === call.chatId) : null
  const banner = notice || callError

  return (
    <div className="flex h-dvh bg-[#e9edef]">
      <aside className={`${activeId ? 'hidden md:flex' : 'flex'} w-full flex-col border-r bg-white md:w-96`}>
        <header className="flex items-center justify-between bg-[#075e54] p-4 text-white">
          <div>
            <p className="font-bold">OUR WHATSAPP</p>
            <p className="text-xs text-[#cfefe6]">@{user.username}</p>
          </div>
          <div className="flex gap-2">
            {push === 'off' && <button onClick={toggleNotifications} title="Turn on notifications" className="rounded-lg bg-white/15 px-3 py-1 text-sm hover:bg-white/25">🔔</button>}
            <button onClick={() => setPanel('create')} className="rounded-lg bg-white/15 px-3 py-1 text-sm hover:bg-white/25">New group</button>
            <button onClick={doLogout} className="rounded-lg bg-white/15 px-3 py-1 text-sm hover:bg-white/25">Log out</button>
          </div>
        </header>
        <div className="p-3">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find people by name or @username"
            className="w-full rounded-lg bg-[#f0f2f5] p-2.5 outline-none focus:ring-2 focus:ring-[#25d366]" />
        </div>
        <div className="flex-1 overflow-y-auto">
          {shown.length > 0 && (
            <div className="border-b bg-[#f8fdf9]">
              <p className="px-4 pt-2 text-xs font-semibold text-gray-500">People</p>
              {shown.map((p) => (
                <button key={p.id} onClick={() => startChat(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#f0f2f5]">
                  <Avatar name={p.name} />
                  <span><b className="block">{p.name}</b><span className="text-sm text-gray-500">@{p.username}</span></span>
                </button>
              ))}
            </div>
          )}
          {chats.length === 0 && shown.length === 0 && (
            <p className="p-6 text-center text-sm text-gray-500">No chats yet. Search for someone above, or create a group.</p>
          )}
          {chats.map((c) => (
            <button key={c.id} onClick={() => openChat(c.id)}
              className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#f0f2f5] ${c.id === activeId ? 'bg-[#f0f2f5]' : ''}`}>
              <Avatar name={title(c)} />
              <span className="min-w-0 flex-1">
                <span className="flex justify-between"><b className="truncate">{c.isGroup && '👥 '}{title(c)}</b>
                  {c.lastMessage && <span className="text-xs text-gray-500">{time(c.lastMessage.createdAt)}</span>}</span>
                <span className="block truncate text-sm text-gray-500">{preview(c.lastMessage)}</span>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <main className={`${activeId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {!online && <p className="bg-amber-100 p-2 text-center text-sm text-amber-900">You are offline. You can read saved chats; messages will send when you reconnect.</p>}
        {banner && (
          <p className="flex justify-between bg-red-50 p-2 px-4 text-sm text-red-800">
            <span>{banner}</span>
            <button onClick={() => { setNotice(''); setCallError('') }} aria-label="Dismiss">&times;</button>
          </p>
        )}
        {!active ? (
          <div className="flex flex-1 items-center justify-center text-gray-500">Select a chat to start messaging</div>
        ) : (
          <>
            <header className="flex items-center gap-3 bg-[#075e54] p-3 text-white">
              <button onClick={() => setActiveId(null)} className="px-2 text-xl md:hidden" aria-label="Back">&larr;</button>
              <Avatar name={title(active)} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{title(active)}</p>
                <p className="truncate text-xs text-[#cfefe6]">
                  {typing[active.id] ? 'typing...'
                    : active.isGroup ? `${active.members?.length || 0} members - not end-to-end encrypted`
                    : secure ? '🔒 Messages are end-to-end encrypted (files are not)'
                    : 'Not encrypted yet (waiting for the other person to open the updated app)'}
                </p>
              </div>
              {active.isGroup ? (
                <>
                  <button onClick={() => setPanel('add')} className="rounded-lg bg-white/15 px-3 py-1 text-sm">Add</button>
                  <button onClick={leaveGroup} className="rounded-lg bg-white/15 px-3 py-1 text-sm">Leave</button>
                </>
              ) : (
                <>
                  <button disabled={!online || Boolean(call)} onClick={() => start(active.id, false)} title="Voice call" className="px-2 text-xl disabled:opacity-40">📞</button>
                  <button disabled={!online || Boolean(call)} onClick={() => start(active.id, true)} title="Video call" className="px-2 text-xl disabled:opacity-40">🎥</button>
                </>
              )}
            </header>
            <div className="flex-1 space-y-2 overflow-y-auto bg-[#efeae2] p-4">
              {list.map((m) => (
                <MessageBubble key={m.id} m={m} mine={(m.senderId || m.sender?.id) === user.id} chat={active} userId={user.id} keys={keys} />
              ))}
              <div ref={bottomRef} />
            </div>
            <form onSubmit={submit} className="flex items-center gap-2 bg-[#f0f2f5] p-3">
              <input ref={fileRef} type="file" onChange={pickFile} className="hidden" />
              <button type="button" onClick={() => fileRef.current?.click()} title="Attach a file or photo" className="px-2 text-xl">📎</button>
              <input value={text} onChange={onType} placeholder="Type a message" maxLength={4000}
                className="flex-1 rounded-full bg-white px-4 py-2.5 outline-none focus:ring-2 focus:ring-[#25d366]" />
              <button type="submit" className="rounded-full bg-[#075e54] px-5 py-2 font-semibold text-white hover:bg-[#064e46]">Send</button>
            </form>
          </>
        )}
      </main>

      {panel === 'create' && <PeoplePicker mode="create" onSubmit={createGroup} onClose={() => setPanel(null)} />}
      {panel === 'add' && active?.isGroup && (
        <PeoplePicker mode="add" excludeIds={(active.members || []).map((m) => m.id)} onSubmit={addMembers} onClose={() => setPanel(null)} />
      )}
      <CallOverlay call={call} streams={streams} name={callChat ? title(callChat) : ''} onAccept={accept} onEnd={end} />
    </div>
  )
}
