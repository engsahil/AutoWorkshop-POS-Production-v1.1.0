/*
 * Retires the offline service worker shipped with builds up to 1.1.0.
 *
 * Those builds precached the entire app, so browsers that visited them keep
 * running it with no server at all until this file replaces the old worker.
 * DO NOT DELETE this file: without it /sw.js falls through to index.html, the
 * update check fails, and old installations stay on the offline copy.
 *
 * It has no fetch handler and caches nothing. IndexedDB is not touched.
 */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('workbox-')).map((k) => caches.delete(k)));
    // Claim first: a tab reloaded during the handover is still running the old
    // app but is not controlled by this worker, and only controlled tabs can be
    // sent to the current build.
    await self.clients.claim();
    await self.registration.unregister();
    const tabs = await self.clients.matchAll({ type: 'window' });
    for (const tab of tabs) tab.navigate(tab.url).catch(() => undefined);
  })());
});
