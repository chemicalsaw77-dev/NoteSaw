// NoteSaw Service Worker (Web Push Notifications)

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
  var data = {
    title: 'NoteSaw แจ้งเตือน',
    body: 'คุณมีโน้ตที่ถึงกำหนดแจ้งเตือนแล้ว',
    url: '/',
    tag: 'notesaw-reminder',
  };

  if (event.data) {
    try {
      var parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        if (parsed.title) data.title = String(parsed.title);
        if (parsed.body) data.body = String(parsed.body);
        if (parsed.url) data.url = String(parsed.url);
        if (parsed.tag) data.tag = String(parsed.tag);
      }
    } catch (_err) {
      data.body = event.data.text() || data.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: data.tag,
      renotify: true,
      data: { url: data.url },
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
      for (var i = 0; i < clients.length; i++) {
        var client = clients[i];
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
