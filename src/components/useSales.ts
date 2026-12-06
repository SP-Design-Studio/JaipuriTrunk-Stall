"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Sale } from "@/lib/types";

/**
 * Sales live in the database and nowhere else. This hook holds what is on screen
 * and nothing more: no outbox, no cache, no localStorage. Close the tab and the
 * browser keeps nothing, which is the point — customer phone numbers are not
 * left on a tablet that sits on a market stall.
 *
 * The price of that is that a sale is only real once the server says so. `save`
 * therefore reports the outcome plainly, and the till does not show a receipt
 * for a sale that did not land.
 */
export type Connection = "unknown" | "ok" | "down" | "signedOut" | "notSetUp";

export type SaveResult =
  /** `sale` is the stored copy, which carries the bill number the server gave it. */
  | { status: "saved"; sale: Sale }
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
        signal: AbortSignal.timeout(15_000),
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

  const save = useCallback(async (sale: Sale): Promise<SaveResult> => {
    let res: Response;
    try {
      // A bad signal at a stall can leave a request hanging for ever, and the till
      // with it. After 20 seconds give up and let the cashier try again: saving is
      // safe to repeat, the server recognises a sale it already has by its id.
      res = await fetch("/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sale),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      setConn("down");
      const slow = err instanceof DOMException && err.name === "TimeoutError";
      return {
        status: "failed",
        message: slow
          ? "Taking too long. Check the signal, then try again."
          : "No connection.",
        maybeSaved: true,
      };
    }

    if (res.ok) {
      try {
        const { sale: stored } = (await res.json()) as { sale: Sale };
        setConn("ok");
        setSales((cur) => [stored, ...cur.filter((s) => s.id !== stored.id)]);
        return { status: "saved", sale: stored };
      } catch {
        // The bill was saved but the reply was cut off: have the till check.
        return {
          status: "failed",
          message: "Saved, but the reply was lost. Try again to open it.",
          maybeSaved: true,
        };
      }
    }

    const { error } = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (res.status === 401) {
      setConn("signedOut");
      return {
        status: "failed",
        message: "You have been signed out.",
        maybeSaved: false,
      };
    }
    if (res.status === 503) {
      setConn("notSetUp");
      return {
        status: "failed",
        message: "Cloud storage isn’t set up.",
        maybeSaved: false,
      };
    }
    if (res.status === 409) {
      return {
        status: "failed",
        message: error ?? "Couldn’t number the bill.",
        maybeSaved: false,
      };
    }
    // 5xx: the server may have written the row before it failed to answer.
    return {
      status: "failed",
      message: error ?? "The cloud didn’t accept it.",
      maybeSaved: res.status >= 500,
    };
  }, []);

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
    clear,
    patch,
    setCancelled,
  };
}
