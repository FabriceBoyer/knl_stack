/* global self */
/* Shows reminders and opens their appointment. It keeps nothing in cache: pages always come from the site. */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const node = e.notification.data?.node
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!page) return self.clients.openWindow(node ? `./#/selection/${node}` : './')
    if (node) page.postMessage({ select: node })
    return page.focus()
  })())
})
