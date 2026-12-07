"use client";

import { useEffect, useState } from "react";

/**
 * Whether this iPad could open the till right now with no signal at all, as a
 * fact checked on the device rather than a promise.
 *
 * The service worker (public/sw.js) keeps the till's files, the till page and
 * the shop's lists. "ready" means every one of them is actually in storage:
 * the page, the item list, and each code file the till is running on now.
 *
 * - "off": development build; the worker only runs in production.
 * - "unsupported": this browser can't keep the till (Chrome on iPad, private
 *   browsing). It still sells online; use Safari for offline.
 * - "preparing": storing it now.
 * - "ready" / "notReady": the result of the last check.
 */
export type OfflineState =
  | "off"
  | "unsupported"
  | "preparing"
  | "ready"
  | "notReady";

/** The code files this page is running on, which a cold start would need. */
function runningFiles(): string[] {
  const urls = performance
    .getEntriesByType("resource")
    .map((e) => e.name)
    .filter(
      (u) =>
        u.startsWith(location.origin) &&
        /\/(_next\/static|images|fonts|api\/item-image)\//.test(u),
    );
  return [...new Set(urls)];
}

async function isStored(): Promise<boolean> {
  if (!navigator.serviceWorker?.controller || !("caches" in window))
    return false;
  const has = async (url: string, ignoreSearch = false) =>
    !!(await caches.match(url, { ignoreSearch, ignoreVary: true }));
  if (!(await has("/")) || !(await has("/api/catalog", true))) return false;
  const code = runningFiles().filter((u) => u.includes("/_next/static/"));
  for (const url of code) if (!(await has(url))) return false;
  return true;
}

export function useOfflineReady(): OfflineState {
  const [state, setState] = useState<OfflineState>(() =>
    process.env.NODE_ENV !== "production"
      ? "off"
      : typeof navigator !== "undefined" && "serviceWorker" in navigator
        ? "preparing"
        : "unsupported",
  );

  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator)
    )
      return;
    let alive = true;
    let reg: ServiceWorkerRegistration | null = null;
    let lastWarm = 0;

    // Hand the worker everything this visit loaded, so it can keep it (see
    // "warm" in public/sw.js). Not more than once every 30 seconds.
    const warm = () => {
      if (!reg?.active || !navigator.onLine) return;
      if (Date.now() - lastWarm < 30_000) return;
      lastWarm = Date.now();
      reg.active.postMessage({ type: "warm", urls: runningFiles() });
    };

    const check = async () => {
      const ok = await isStored().catch(() => false);
      if (!alive) return;
      setState(
        ok ? "ready" : lastWarm || !navigator.onLine ? "notReady" : "preparing",
      );
      if (!ok) warm();
    };

    const onMessage = (e: MessageEvent) => {
      if (e.data === "warm-done") void check();
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.addEventListener("controllerchange", check);
    const onVisible = () =>
      document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check);
    const timer = window.setInterval(() => void check(), 30_000);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((r) => {
        reg = r;
        // A moment's delay lets the till finish loading its own files first.
        window.setTimeout(() => void check(), 3000);
      })
      .catch(() => alive && setState("unsupported"));

    return () => {
      alive = false;
      navigator.serviceWorker.removeEventListener("message", onMessage);
      navigator.serviceWorker.removeEventListener("controllerchange", check);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", check);
      window.clearInterval(timer);
    };
  }, []);

  return state;
}
