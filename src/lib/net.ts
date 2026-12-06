/**
 * Two small things the till relies on that older tablets don't all have.
 *
 * `AbortSignal.timeout` arrived in Safari 16 and `crypto.randomUUID` in 15.4 (and only
 * on https). Where one is missing, calling it throws, and a throw inside the "Complete
 * sale" handler looks to the cashier like the button doing nothing. These fall back
 * to the long way round so billing works on whatever iPad the stall has.
 */

/** A signal that aborts after `ms`, so a hung request cannot hold the till for ever. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal)
    return AbortSignal.timeout(ms);
  const c = new AbortController();
  window.setTimeout(() => c.abort(), ms);
  return c.signal;
}

/** True for a request that was given up on by `timeoutSignal`. */
export const isTimeout = (err: unknown) =>
  err instanceof DOMException &&
  (err.name === "TimeoutError" || err.name === "AbortError");

/** A random v4 UUID, from `crypto.randomUUID` where there is one. */
export function uuid(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
