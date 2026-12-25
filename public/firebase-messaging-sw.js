/* Firebase Cloud Messaging background push handler (ready to connect with your FCM sender key) */
self.addEventListener('push', (event) => {
  let payload = {
    title: 'DomiYa — Alerta de Pedido',
    body: 'Tienes una nueva actualización de domicilio.',
    url: '/',
  };
  if (event.data) {
    try {
      const json = event.data.json();
      payload = {
        title: json.notification?.title || json.data?.title || payload.title,
        body: json.notification?.body || json.data?.body || payload.body,
        url: json.data?.url || '/',
      };
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      vibrate: [400, 150, 400, 150, 600],
      requireInteraction: true,
      tag: 'domiya-order-alert',
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
