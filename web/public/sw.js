/* 拼豆计划 Service Worker - 仅处理安装激活与 Web Push 通知 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = typeof payload.title === 'string' && payload.title.trim()
    ? payload.title.trim()
    : '拼豆计划';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const tag = typeof payload.tag === 'string' && payload.tag.trim()
    ? payload.tag.trim()
    : 'doudou-quest';
  const url = typeof payload.url === 'string' && payload.url.trim()
    ? payload.url.trim()
    : '/child';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = event.notification && event.notification.data && event.notification.data.url;
  const targetUrl = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : '/child';
  const absoluteTarget = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          const clientOrigin = new URL(client.url).origin;
          if (clientOrigin === self.location.origin) {
            if (client.url !== absoluteTarget && 'navigate' in client) {
              return client.navigate(absoluteTarget).then((navigated) => (navigated || client).focus());
            }
            return client.focus();
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteTarget);
      }
      return undefined;
    }),
  );
});
