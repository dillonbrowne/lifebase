// Vite injects the build-specific cache name and two exact lists of public files:
// shell is stored on install, later is stored the first time each file is used.
self.addEventListener('install', (event) => {
  // Never pair the new offline assets with a previous build's cached document.
  const files = shell.map((path) => (path === '/' ? new Request(path, { cache: 'reload' }) : path))
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)))
})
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
    !(shell.includes(url.pathname) || later.includes(url.pathname))
  )
    return
  const cached = () => caches.open(cacheName).then((cache) => cache.match(url.pathname))
  const load = async () => {
    const response = await fetch(request)
    if (response.ok && later.includes(url.pathname)) {
      const copy = response.clone()
      event.waitUntil(
        caches
          .open(cacheName)
          .then((cache) => cache.put(url.pathname, copy))
          .catch(() => {}),
      )
    }
    return response
  }
  event.respondWith(
    url.pathname === '/'
      ? fetch(request, { cache: 'reload' }).catch(cached)
      : cached().then((hit) => hit || load()),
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
