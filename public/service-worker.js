self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = typeof payload.title === 'string' ? payload.title : 'FABSATTIRE update';
  const body = typeof payload.body === 'string' ? payload.body : 'A merchant you follow shared an update.';
  const url = typeof payload.url === 'string' ? payload.url : '/';

  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/logo.png',
    badge: '/favicon.svg',
    data: { url },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const requestedUrl = event.notification.data && typeof event.notification.data.url === 'string'
    ? event.notification.data.url
    : '/';
  const targetUrl = new URL(requestedUrl, self.location.origin);
  const safeUrl = targetUrl.origin === self.location.origin ? targetUrl.href : self.location.origin;

  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => client.url.startsWith(self.location.origin));
    if (existing) {
      return existing.navigate(safeUrl).then(() => existing.focus());
    }
    return self.clients.openWindow(safeUrl);
  }));
});
