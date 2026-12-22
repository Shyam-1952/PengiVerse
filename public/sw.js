const CACHE_NAME = 'pengiverse-shell-v5'
const APP_SHELL = [
  '/PengiVerse/',
  '/PengiVerse/index.html',
  '/PengiVerse/favicon.png',
  '/PengiVerse/pengiverse-192.png',
  '/PengiVerse/pengiverse-logo.png',
  '/PengiVerse/manifest.webmanifest',
  '/PengiVerse/privacy.html',
]

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL).catch(() => undefined)),
  )
  self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))),
    ),
  )
  self.clients.claim()
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.includes('/api/')) return

  event.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone()
          caches.open(CACHE_NAME).then(cache => cache.put(req, clone)).catch(() => undefined)
        }
        return res
      })
      .catch(() => caches.match(req).then(hit => hit || caches.match('/PengiVerse/index.html'))),
  )
})

self.addEventListener('push', event => {
  let payload = { title: 'PengiVerse', body: 'New encrypted activity', tag: 'pengiverse' }
  try {
    if (event.data) payload = { ...payload, ...event.data.json() }
  } catch { /* ignore invalid push json */ }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'PengiVerse', {
      body: payload.body || 'New encrypted message',
      icon: '/PengiVerse/pengiverse-192.png',
      badge: '/PengiVerse/favicon.png',
      tag: payload.tag || 'pengiverse',
    }),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if ('focus' in client) return client.focus()
      }
      return self.clients.openWindow('/PengiVerse/')
    }),
  )
})
