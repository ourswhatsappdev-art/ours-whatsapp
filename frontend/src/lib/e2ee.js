// End-to-end encryption for 1-to-1 text messages.
// ECDH (P-256) key pair per user per device; the private key is non-extractable and never leaves IndexedDB.
// Shared secret -> HKDF-SHA256 -> AES-GCM 256. The server only stores ciphertext + IV.
import { getKeys, saveKeys } from './idb'

const subtle = crypto.subtle
const enc = new TextEncoder()
const dec = new TextDecoder()
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const cache = new Map()

export async function ensureKeyPair(userId) {
  let pair = await getKeys(userId)
  if (!pair) {
    pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
    await saveKeys(userId, pair)
  }
  const jwk = await subtle.exportKey('jwk', pair.publicKey)
  return { pair, publicKey: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }) }
}

async function sharedKey(pair, userId, peerPublicJson) {
  const id = `${userId}|${peerPublicJson}`
  if (cache.has(id)) return cache.get(id)
  const peer = await subtle.importKey('jwk', JSON.parse(peerPublicJson), { name: 'ECDH', namedCurve: 'P-256' }, true, [])
  const bits = await subtle.deriveBits({ name: 'ECDH', public: peer }, pair.privateKey, 256)
  const hkdf = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey'])
  const key = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('ours-whatsapp-e2ee-v1') },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  cache.set(id, key)
  return key
}

export async function encryptText(pair, userId, peerPublicJson, text) {
  const key = await sharedKey(pair, userId, peerPublicJson)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text))
  return { body: toB64(ct), iv: toB64(iv) }
}

// Returns the text, or null if this device cannot decrypt it (different keys)
export async function decryptText(pair, userId, peerPublicJson, body, iv) {
  try {
    const key = await sharedKey(pair, userId, peerPublicJson)
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(body))
    return dec.decode(pt)
  } catch {
    return null
  }
}
