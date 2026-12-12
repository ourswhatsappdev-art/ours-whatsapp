export const time = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
export const byTime = (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
export const title = (c) => (c.isGroup ? c.name : c.peer?.name) || 'Chat'
export const activity = (c) => new Date(c.lastMessage?.createdAt || c.createdAt)
export const isImage = (mime) => /^image\/(png|jpe?g|gif|webp)$/.test(mime || '')
export const fileSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
export const preview = (m) => {
  if (!m) return 'Say hello'
  if (m.encrypted) return '🔒 Message'
  if (m.attachment) return `${isImage(m.attachment.mime) ? '📷' : '📎'} ${m.body || m.attachment.name}`
  return m.body
}
