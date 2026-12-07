/* Solarium Service Worker — Mastodon Web Push receiver */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Solarium', body: event.data.text() };
  }

  const title = payload.title || 'Solarium Notification';
  const body = payload.body || '';
  const icon = payload.icon || '/favicon.svg';
  const notifId = payload.notification_id ? String(payload.notification_id) : undefined;
  const notifType = payload.notification_type ? String(payload.notification_type) : undefined;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge: '/favicon.svg',
      tag: notifId ? `solarium-notif-${notifId}` : undefined,
      data: {
        url: '/notifications',
        notification_id: notifId,
        notification_type: notifType,
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client && typeof client.navigate === 'function') {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
