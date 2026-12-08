/*
 * Offline mode has been removed from the till. iPads and browsers that opened
 * the till while it was on still have its service worker installed, and it
 * would keep answering with a stored, out-of-date copy of the till.
 *
 * Browsers check this file for updates on their own. When they pick up this
 * version, it deletes everything the old one stored, unregisters itself and
 * reloads any open till, so from then on the till comes straight from the
 * server again.
 *
 * Safe to delete once every device has opened the till online since.
 */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("till-")) await caches.delete(name);
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: "window" }))
        client.navigate(client.url);
    })(),
  );
});
