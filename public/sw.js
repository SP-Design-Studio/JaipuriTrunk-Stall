/*
 * The till's service worker: what lets it open and sell with a weak signal or
 * none at all.
 *
 * It keeps copies of the till's own files and of the shop's lists (items and
 * prices, photos, the UPI QR, stalls, message wording, stock), and answers from
 * them when the network is slow or gone. Sales themselves are NOT handled here:
 * a sale that can't reach the cloud waits in the till's outbox (see
 * src/lib/outbox.ts) and is sent from the page, where the till can show it.
 *
 * Nothing about customers is kept here: /api/sales, /api/reviews, /api/session
 * and the customers' receipt pages (/r/) always go to the network.
 *
 * Bump VERSION to throw every cached copy away on the next visit.
 */
const VERSION = "v1";
const FILES = `till-files-${VERSION}`; // hashed build files, fonts, pictures
const PAGES = `till-pages-${VERSION}`; // the till's HTML
const DATA = `till-data-${VERSION}`; // the shop's lists

/** How long to wait for the network before answering from the copy. */
const PAGE_WAIT_MS = 4000;
const DATA_WAIT_MS = 5000;

/** The shop's lists: kept, answered from the copy when the network is slow. */
const DATA_PATHS = [
  "/api/catalog",
  "/api/upi-qr",
  "/api/stalls",
  "/api/stock",
  "/api/wa-templates",
];

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = [FILES, PAGES, DATA];
      for (const name of await caches.keys())
        if (name.startsWith("till-") && !keep.includes(name))
          await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  // Build files have the content's hash in their name, and an item photo's
  // address changes when the photo does: a copy never goes stale.
  if (
    path.startsWith("/_next/static/") ||
    path.startsWith("/fonts/") ||
    path.startsWith("/images/") ||
    path.startsWith("/api/item-image/") ||
    /^\/(icon|apple-icon)\.png$/.test(path)
  ) {
    event.respondWith(cacheFirst(req, FILES));
    return;
  }

  // The till itself (and the sign-in page): fresh when the network answers in
  // time, the last good copy when it doesn't.
  if (req.mode === "navigate" && (path === "/" || path === "/login")) {
    event.respondWith(networkFirst(req, PAGES, PAGE_WAIT_MS));
    return;
  }

  if (DATA_PATHS.includes(path)) {
    event.respondWith(networkFirst(req, DATA, DATA_WAIT_MS));
  }
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") cache.put(req, res.clone());
  return res;
}

/**
 * Asks the network first. If it answers in time, that answer is used and kept.
 * If it is slow, the kept copy is used now and the network's answer, when it
 * comes, replaces the copy for next time. With no copy, it waits for the network.
 */
async function networkFirst(req, cacheName, waitMs) {
  const cache = await caches.open(cacheName);
  const network = fetch(req).then((res) => {
    // Only a real, signed-in answer is worth keeping: not an error, not a
    // redirect to the sign-in page.
    if (res.ok && !res.redirected && res.type === "basic")
      cache.put(req, res.clone());
    return res;
  });
  const copy = await cache.match(req, {
    ignoreSearch: true,
    ignoreVary: true,
  });
  if (!copy) return network;
  const timer = new Promise((resolve) =>
    setTimeout(() => resolve(null), waitMs),
  );
  try {
    const first = await Promise.race([network, timer]);
    // A server error falls back to the copy; anything else (signed out, say)
    // is the real answer and the till must see it.
    if (first) return first.status >= 500 ? copy : first;
  } catch {
    // Offline: the copy is the answer.
  }
  network.catch(() => {});
  return copy;
}

/**
 * Messages from the till.
 *
 * "warm": the first time the till opens, it loads before this worker is in
 * charge, so none of it was kept and the till couldn't open offline until a
 * second visit. The till therefore sends the files it has loaded, and the worker
 * fetches and keeps them, the till page itself, the shop's lists and every item
 * photo, so one visit with internet is enough.
 *
 * "clear-data": someone signed out; the shop's lists leave the iPad.
 */
self.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg === "clear-data")
    event.waitUntil(Promise.all([caches.delete(DATA), caches.delete(PAGES)]));
  else if (msg && msg.type === "warm")
    event.waitUntil(
      warm(Array.isArray(msg.urls) ? msg.urls : []).then(async () => {
        // Tell the till, so its "Ready offline" check runs again now.
        for (const c of await self.clients.matchAll({ type: "window" }))
          c.postMessage("warm-done");
      }),
    );
});

async function keep(cacheName, url, init) {
  try {
    const res = await fetch(url, init);
    if (res.ok && !res.redirected && res.type === "basic") {
      await (await caches.open(cacheName)).put(url, res.clone());
      return res;
    }
  } catch {
    // Offline or refused: kept next time.
  }
  return null;
}

async function warm(urls) {
  const files = await caches.open(FILES);
  const missing = async (url) =>
    !(await files.match(url, { ignoreVary: true }));

  // The build files the till is running on right now.
  for (const url of urls)
    if (new URL(url).origin === self.location.origin && (await missing(url)))
      await keep(FILES, url);

  // The till page, as a signed-in person sees it.
  await keep(PAGES, "/", { cache: "no-store" });

  // The shop's lists, and every item photo the list mentions.
  let catalog = null;
  for (const path of DATA_PATHS) {
    const res = await keep(DATA, path, { cache: "no-store" });
    if (res && path === "/api/catalog")
      catalog = await res.json().catch(() => null);
  }
  const photos = new Set();
  for (const cat of catalog?.catalog?.categories ?? [])
    for (const item of cat.items ?? [])
      if (
        typeof item.src === "string" &&
        (item.src.startsWith("/api/item-image/") ||
          item.src.startsWith("/images/"))
      )
        photos.add(item.src);
  for (const src of photos) {
    const url = new URL(src, self.location.origin).href;
    if (await missing(url)) await keep(FILES, url);
  }
}
