// No fetch handler. This worker only receives opted-in game reminders.
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    const data = event.data?.json();
    if (!data || Date.now() >= data.expires) return;
    const state = await (await (await caches.open('get-them-out-reminders')).match('/reminder-state'))?.json();
    if (state?.revision !== data.revision || !Object.hasOwn(state.bodies, data.kind)) return;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some(client => client.visibilityState === 'visible')) return;
    await self.registration.showNotification('Get Them Out', {
      body: state.bodies[data.kind], tag: 'reminder-' + data.kind, data: { kind: data.kind }, icon: '/game-icon.png',
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const kind = event.notification.data.kind;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const game = windows.find(client => new URL(client.url).pathname === '/');
    if (game) { await game.focus(); game.postMessage({ reminder: kind }); }
    else await self.clients.openWindow('/?reminder=' + encodeURIComponent(kind));
  })());
});
