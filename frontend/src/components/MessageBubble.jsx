import { useEffect, useState } from 'react'
import { decryptText } from '../lib/e2ee'
import { isImage, fileSize, time } from '../lib/ui'

export default function MessageBubble({ m, mine, chat, userId, keys }) {
  const [plain, setPlain] = useState(undefined)
  const peerKey = chat.peer?.publicKey

  useEffect(() => {
    if (!m.encrypted || m.text !== undefined || !keys || !peerKey) return
    let alive = true
    decryptText(keys.pair, userId, peerKey, m.body, m.iv).then((t) => alive && setPlain(t))
    return () => { alive = false }
  }, [m.encrypted, m.text, m.body, m.iv, keys, peerKey, userId])

  let content = m.body
  if (m.encrypted) {
    content = m.text !== undefined ? m.text : plain === undefined ? '...' : (plain ?? '🔒 Cannot be decrypted on this device')
  }
  const a = m.attachment

  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-xl px-3 py-2 shadow-sm ${mine ? 'bg-[#d9fdd3]' : 'bg-white'}`}>
        {chat.isGroup && !mine && <p className="text-xs font-semibold text-[#128c7e]">{m.sender?.name}</p>}
        {a && isImage(a.mime) && a.id && (
          <a href={`/api/files/${a.id}`} target="_blank" rel="noreferrer">
            <img src={`/api/files/${a.id}`} alt={a.name} loading="lazy" className="mb-1 max-h-64 rounded-lg" />
          </a>
        )}
        {a && !(isImage(a.mime) && a.id) && (
          <a href={a.id ? `/api/files/${a.id}` : undefined} download={a.name}
            className="mb-1 flex items-center gap-2 rounded-lg bg-black/5 p-2 text-sm">
            <span>📎</span>
            <span className="min-w-0"><b className="block truncate">{a.name}</b><span className="text-xs text-gray-500">{fileSize(a.size)}</span></span>
          </a>
        )}
        {content && <p className="whitespace-pre-wrap break-words">{content}</p>}
        <p className="mt-0.5 text-right text-[10px] text-gray-500">
          {m.encrypted && '🔒 '}
          {m.failed ? 'Failed to send' : m.pending ? 'Sending...' : time(m.createdAt)}
        </p>
      </div>
    </div>
  )
}
