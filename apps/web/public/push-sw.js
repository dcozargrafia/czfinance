// A page of this app, as a path; anything else, another origin included, falls back to the home.
function pageOf(value) {
  if (typeof value !== 'string') return '/';
  try {
    const url = new URL(value, self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

// Web Push handler. Chrome and Edge drop a subscription that pushes without a visible
// notification, so every push shows one, whatever the payload looks like.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    const data = event.data ? event.data.json() : null;
    if (data && typeof data === 'object') payload = data;
  } catch {
    payload = {};
  }
  const title = typeof payload.title === 'string' ? payload.title : 'CZFinance';
  const body = typeof payload.body === 'string' ? payload.body : undefined;
  const url = pageOf(payload.url);

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, { body, data: { url } });
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) client.postMessage({ type: 'finance-changed' });
    })(),
  );
});

// A push that names a page (the monthly summary opens /spending) takes an open window there; any
// other push only brings the app forward, wherever the user left it.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? '/';
  event.waitUntil(
    (async () => {
      const [client] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (!client) {
        await self.clients.openWindow(url);
        return;
      }
      await client.focus();
      if (url === '/') return;
      try {
        await client.navigate(url);
      } catch {
        // navigate() refuses a window this worker does not control yet: open the page beside it.
        await self.clients.openWindow(url);
      }
    })(),
  );
});
