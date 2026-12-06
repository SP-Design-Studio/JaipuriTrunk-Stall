"use client";

import { isTimeout, timeoutSignal } from "@/lib/net";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addToOutbox,
  markOutboxProblem,
  readOutbox,
  removeFromOutbox,
  retryOutbox,
  type Waiting,
} from "@/lib/outbox";
import type { Sale } from "@/lib/types";

/**
 * Sales live in the database. This hook holds what is on screen, plus one
 * exception: a sale rung up while the cloud can't be reached waits in the
 * outbox on this iPad (src/lib/outbox.ts) and is sent by itself as soon as the
 * signal is back. Once sent it leaves the iPad.
 *
 * A sale is only a numbered bill once the server says so. `save` therefore
 * reports one of three outcomes: saved (with its bill number), queued (kept on
 * the iPad, numbered when it uploads), or failed (turned down, with the reason).
 */
export type Connection = "unknown" | "ok" | "down" | "signedOut" | "notSetUp";

export type SaveResult =
  /** `sale` is the stored copy, which carries the bill number the server gave it. */
  | { status: "saved"; sale: Sale }
  /** Kept on this iPad to send later; it has no bill number yet. */
  | { status: "queued"; sale: Sale }
  | {
      status: "failed";
      message: string;
      /** The request may have reached the server before the connection died. */
      maybeSaved: boolean;
    };

/** Keys an earlier version of the till wrote to the iPad. Removed on sight. */
const LEGACY = [
  "jts-outbox-v1",
  "jts-cache-v1",
  "jts-catalog-v1",
  "jts-catalog-dirty-v1",
];

export function useSales() {
  // Every bill, cancelled ones included. `sales` (what the till, Sales and Analysis
  // work from) leaves the cancelled ones out, so nothing downstream counts them.
  const [everything, setSales] = useState<Sale[]>([]);
  const sales = useMemo(
    () => everything.filter((s) => !s.cancelledAt),
    [everything],
  );
  const cancelled = useMemo(
    () =>
      everything
        .filter((s) => s.cancelledAt)
        .sort((a, b) =>
          (b.cancelledAt ?? "").localeCompare(a.cancelledAt ?? ""),
        ),
    [everything],
  );
  const [conn, setConn] = useState<Connection>("unknown");

  /** Returns the list it fetched, or null if it could not. */
  const refresh = useCallback(async (): Promise<Sale[] | null> => {
    try {
      const res = await fetch("/api/sales", {
        cache: "no-store",
        signal: timeoutSignal(15_000),
      });
      if (res.status === 401) {
        setConn("signedOut");
        return null;
      }
      if (res.status === 503) {
        setConn("notSetUp");
        return null;
      }
      if (!res.ok) {
        setConn("down");
        return null;
      }
      const list = ((await res.json()) as { sales: Sale[] }).sales;
      setSales(list);
      setConn("ok");
      return list;
    } catch {
      setConn("down");
      return null;
    }
  }, []);

  /** Sales waiting on this iPad to be sent. */
  const [pending, setPending] = useState<Waiting[]>([]);

  /**
   * One attempt to store a sale. "offline" covers everything that says the
   * cloud wasn't reached properly (no signal, too slow, a server error), as
   * opposed to the server reading the sale and turning it down.
   */
  const send = useCallback(
    async (
      sale: Sale,
    ): Promise<
      | { kind: "stored"; sale: Sale }
      | { kind: "offline"; slow: boolean }
      | { kind: "rejected"; status: number; error?: string }
    > => {
      let res: Response;
      try {
        // A bad signal can leave a request hanging for ever, and the till with
        // it, so it is given 20 seconds.
        res = await fetch("/api/sales", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(sale),
          signal: timeoutSignal(20_000),
        });
      } catch (err) {
        return { kind: "offline", slow: isTimeout(err) };
      }
      if (res.ok) {
        try {
          const { sale: stored } = (await res.json()) as { sale: Sale };
          return { kind: "stored", sale: stored };
        } catch {
          // Stored, but the answer was cut off. Sending it again is safe.
          return { kind: "offline", slow: false };
        }
      }
      if (res.status >= 500 && res.status !== 503)
        return { kind: "offline", slow: false };
      const { error } = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      return { kind: "rejected", status: res.status, error };
    },
    [],
  );

  const save = useCallback(
    async (sale: Sale): Promise<SaveResult> => {
      const r = await send(sale);
      if (r.kind === "stored") {
        setConn("ok");
        setSales((cur) => [r.sale, ...cur.filter((s) => s.id !== r.sale.id)]);
        return { status: "saved", sale: r.sale };
      }
      if (r.kind === "offline") {
        setConn("down");
        // Kept on the iPad and sent later, so the next customer isn't kept
        // waiting. If the iPad won't store it either, say so plainly.
        if (addToOutbox(sale)) {
          setPending(readOutbox());
          return { status: "queued", sale };
        }
        return {
          status: "failed",
          message: r.slow
            ? "Taking too long. Check the signal, then try again."
            : "No connection.",
          maybeSaved: true,
        };
      }
      if (r.status === 401) {
        setConn("signedOut");
        return {
          status: "failed",
          message: "You have been signed out.",
          maybeSaved: false,
        };
      }
      if (r.status === 503) {
        setConn("notSetUp");
        return {
          status: "failed",
          message: "Cloud storage isn’t set up.",
          maybeSaved: false,
        };
      }
      return {
        status: "failed",
        message:
          r.error ??
          (r.status === 409
            ? "Couldn’t number the bill."
            : "The cloud didn’t accept it."),
        maybeSaved: false,
      };
    },
    [send],
  );

  /**
   * Sends whatever is waiting, oldest first. Stops at the first sign the cloud
   * is still out of reach, and tries again on the next nudge (the signal coming
   * back, the till coming back on screen, or every 20 seconds).
   */
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (const w of readOutbox()) {
        if (w.problem) continue;
        const r = await send(w.sale);
        if (r.kind === "stored") {
          removeFromOutbox(w.sale.id);
          setConn("ok");
          setSales((cur) => [r.sale, ...cur.filter((s) => s.id !== r.sale.id)]);
          continue;
        }
        if (r.kind === "offline") break;
        if (r.status === 401) {
          setConn("signedOut");
          break;
        }
        if (r.status === 409 || r.status === 503) break;
        // Turned down for good (it doesn't pass the checks): keep it, and show
        // it, rather than lose a sale or retry it for ever.
        markOutboxProblem(
          w.sale.id,
          r.error ?? "The cloud didn’t accept this sale.",
        );
      }
    } finally {
      flushing.current = false;
      setPending(readOutbox());
    }
  }, [send]);

  /** A turned-down offline sale: try it again, or (by a person's choice) drop it. */
  const retryWaiting = useCallback(
    (id: string) => {
      retryOutbox(id);
      void flush();
    },
    [flush],
  );
  const discardWaiting = useCallback((id: string) => {
    removeFromOutbox(id);
    setPending(readOutbox());
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => {
      setPending(readOutbox());
      void flush();
    }, 0);
    const nudge = () => void flush();
    const onVisible = () => document.visibilityState === "visible" && nudge();
    window.addEventListener("online", nudge);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (readOutbox().some((w) => !w.problem)) nudge();
    }, 20_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("online", nudge);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [flush]);

  useEffect(() => {
    try {
      LEGACY.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Storage blocked: nothing to clear.
    }
    // Next tick, from a timer callback — see the note in useCatalog.
    const first = window.setTimeout(() => void refresh(), 0);
    const onVisible = () =>
      document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => {
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [refresh]);

  /** After the server has deleted everything: empty the list on screen. */
  const clear = useCallback(() => setSales([]), []);

  /** After a bill's details were corrected on the server: swap them in the list. */
  const patch = useCallback(
    (updated: Sale[]) =>
      setSales((cur) =>
        cur.map((s) => updated.find((u) => u.id === s.id) ?? s),
      ),
    [],
  );

  /** Cancels a bill (with a reason), or brings it back when `reason` is null. */
  const setCancelled = useCallback(
    async (
      sale: Sale,
      reason: string | null,
    ): Promise<{ ok: true; sale: Sale } | { ok: false; message: string }> => {
      try {
        const res = await fetch("/api/sales/cancel", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            reason === null
              ? { saleId: sale.id, cancel: false }
              : { saleId: sale.id, cancel: true, reason },
          ),
        });
        const body = (await res.json().catch(() => ({}))) as {
          sale?: Sale;
          error?: string;
        };
        if (!res.ok || !body.sale)
          return {
            ok: false,
            message:
              res.status === 401
                ? "You have been signed out."
                : (body.error ?? "Couldn’t update the bill."),
          };
        const updated = body.sale;
        setSales((cur) => cur.map((s) => (s.id === updated.id ? updated : s)));
        return { ok: true, sale: updated };
      } catch {
        return { ok: false, message: "No connection." };
      }
    },
    [],
  );

  return {
    sales,
    cancelled,
    everything,
    conn,
    refresh,
    save,
    pending,
    flush,
    retryWaiting,
    discardWaiting,
    clear,
    patch,
    setCancelled,
  };
}
