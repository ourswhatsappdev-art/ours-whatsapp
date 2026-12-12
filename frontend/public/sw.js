// Service worker: app shell offline + automatic updates.
const CACHE = 'ours-v2'
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/socket.io')) return

  // Pages: network first so new deployments appear at once, cached shell when offline
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/index.html')))
    return
  }
  // Built assets have hashed names: cache first
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy))
          return res
        }),
    ),
  )
})

// ---- Push notifications ----
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data.json() } catch { /* no payload */ }
  e.waitUntil(
    self.registration.showNotification(d.title || 'OUR WHATSAPP', {
      body: d.body || 'New message',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: d.chatId,
      data: { chatId: d.chatId },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = '/chat' + (e.notification.data?.chatId ? '?c=' + e.notification.data.chatId : '')
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w) { w.navigate(url); return w.focus() }
      }
      return self.clients.openWindow(url)
    }),
  )
})
