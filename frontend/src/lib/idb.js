// Small IndexedDB wrapper: offline cache for chats/messages + per-user encryption keys.
function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('ours', 1)
    r.onupgradeneeded = () => {
      const d = r.result
      d.createObjectStore('keys')
      d.createObjectStore('chats', { keyPath: 'id' })
      d.createObjectStore('messages', { keyPath: 'id' }).createIndex('chatId', 'chatId')
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function run(store, mode, fn) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const req = fn(tx.objectStore(store))
    tx.oncomplete = () => { db.close(); resolve(req?.result) }
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

const safe = (fn, fallback) => fn().catch(() => fallback) // storage can be unavailable (private mode)
const real = (m) => !m.pending && !m.failed && !String(m.id).startsWith('tmp-')

export const getKeys = (uid) => safe(() => run('keys', 'readonly', (s) => s.get(uid)), undefined)
export const saveKeys = (uid, pair) => safe(() => run('keys', 'readwrite', (s) => s.put(pair, uid)))

export const getChats = () => safe(() => run('chats', 'readonly', (s) => s.getAll()), [])
export const putChats = (chats) =>
  safe(() => run('chats', 'readwrite', (s) => { s.clear(); chats.forEach((c) => s.put(c)) }))

export const getMessages = async (chatId) => {
  const list = await safe(() => run('messages', 'readonly', (s) => s.index('chatId').getAll(chatId)), [])
  return list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
}
export const putMessages = (chatId, msgs) =>
  safe(() => run('messages', 'readwrite', (s) => { msgs.filter(real).forEach((m) => s.put({ ...m, chatId })) }))

// Called on logout: remove chat history from this device (encryption keys are kept so history stays readable next login)
export const clearCache = () =>
  safe(async () => {
    await run('chats', 'readwrite', (s) => s.clear())
    await run('messages', 'readwrite', (s) => s.clear())
  })
