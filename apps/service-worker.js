// Vite injects the exact public asset allowlist and build-specific cache name.
self.addEventListener('install', (event) =>
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell))),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('lifebase-shell-') && key !== cacheName) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.search ||
    !shell.includes(url.pathname)
  )
    return
  const cached = () => caches.open(cacheName).then((cache) => cache.match(url.pathname))
  event.respondWith(
    url.pathname === '/' ? fetch(request).catch(cached) : cached().then((hit) => hit || fetch(request)),
  )
})
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Lifebase', {
      body: 'You have a reminder.',
      icon: '/icon-192.png',
      tag: 'lifebase-reminders',
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/#/shared'))
})
