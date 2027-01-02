/* Shows staff notifications sent by the server. No caching: the app is always loaded fresh. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data.json(); } catch { /* an empty or unreadable push still has to show something */ }
  event.waitUntil(self.registration.showNotification(data.title || 'Light.Bill', {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag,
    data: { url: data.url || '/dashboard' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.url, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
    const open = windows.find((w) => w.url === url);
    if (open) return open.focus();
    return self.clients.openWindow(url);
  }));
});
