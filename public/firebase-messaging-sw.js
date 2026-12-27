/* Background Push & Order Alert Service Worker for DomiYa */
const DEFAULT_VIBRATE = [600, 180, 600, 180, 600, 180, 1000];

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function showOrderNotification(payload) {
  const title = payload.title || 'DomiYa — Alerta de Pedido';
  const body = payload.body || 'Tienes una nueva actualización de domicilio.';
  const url = payload.url || '/';
  const tag = payload.tag || 'domiya-order-alert';
  const urgent = Boolean(payload.urgent);

  return self.registration.showNotification(title, {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    vibrate: urgent ? [800, 150, 800, 150, 1000, 150, 1000] : DEFAULT_VIBRATE,
    requireInteraction: true,
    renotify: true,
    silent: false,
    tag,
    actions: [
      { action: 'open', title: 'Abrir pedido' },
      { action: 'silence', title: 'Silenciar' },
    ],
    data: { url },
  });
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'DomiYa — Alerta de Pedido',
    body: 'Tienes una nueva actualización de domicilio.',
    url: '/',
    urgent: true,
  };
  if (event.data) {
    try {
      const json = event.data.json();
      payload = {
        title: json.notification?.title || json.data?.title || payload.title,
        body: json.notification?.body || json.data?.body || payload.body,
        url: json.data?.url || '/',
        urgent: json.data?.urgent !== 'false',
      };
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(showOrderNotification(payload));
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'SHOW_ORDER_NOTIFICATION') return;
  event.waitUntil(showOrderNotification(msg.payload || {}));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'silence') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
        for (const c of clientsArr) {
          c.postMessage({ type: 'SILENCE_ALARM' });
        }
      })
    );
    return;
  }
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
