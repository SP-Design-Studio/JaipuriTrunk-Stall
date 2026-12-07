"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import OpeningScreen from "./OpeningScreen";

/**
 * Rendered only in the browser. The till reads `window` and `document` as soon
 * as it mounts (the clock, visibility, the share sheet), none of which exist on
 * the server, and rendering it there first would only produce a flash of a
 * different page that hydration then has to correct.
 */
const Pos = dynamic(() => import("./Pos"), {
  ssr: false,
  loading: () => <OpeningScreen />,
});

export default function PosShell() {
  // The service worker (public/sw.js) keeps the till's files and the shop's
  // lists on the iPad, so it opens and sells with a weak signal or none. Only
  // in a production build: in development it would serve stale code.
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator)
    )
      return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // Hand the worker everything this visit loaded before it was in
        // charge, so the very first open with internet is enough to work
        // offline afterwards (see "warm" in public/sw.js). A moment's delay
        // lets the till finish loading its own files first.
        window.setTimeout(() => {
          const urls = performance
            .getEntriesByType("resource")
            .map((e) => e.name)
            .filter(
              (u) =>
                u.startsWith(location.origin) &&
                /\/(_next\/static|images|fonts|api\/item-image)\//.test(u),
            );
          reg.active?.postMessage({ type: "warm", urls: [...new Set(urls)] });
        }, 3000);
      })
      .catch(() => {
        // No worker: the till still works, online only.
      });
  }, []);
  return <Pos />;
}
