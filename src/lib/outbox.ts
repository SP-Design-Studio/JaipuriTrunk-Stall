import type { Sale } from "./types";

/**
 * Sales rung up while the cloud couldn't be reached, waiting on this iPad to be
 * sent. Each is a complete sale with its own id; the server ignores an id it
 * already has, so sending one twice (say the first try did land but its answer
 * was lost) can never bill a customer twice.
 *
 * This is the one place the till keeps customer details on the device, and only
 * until they are sent: an uploaded sale leaves the outbox at once.
 *
 * localStorage, not IndexedDB: a day's worth of sales is a few hundred
 * kilobytes at most, and it is synchronous, so a sale is on the iPad before the
 * till says "Saved". Storage can be blocked (private browsing); then `add`
 * reports false and the till says the sale was not saved.
 */
const KEY = "jt-outbox-v2";

export type Waiting = {
  sale: Sale;
  /** Set when the server turned the sale down; it then waits for a person. */
  problem?: string;
};

export function readOutbox(): Waiting[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw)
      ? raw.filter(
          (w): w is Waiting =>
            typeof w === "object" &&
            w !== null &&
            typeof (w as Waiting).sale?.id === "string",
        )
      : [];
  } catch {
    return [];
  }
}

function write(list: Waiting[]): boolean {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

/** Keeps a sale to send later. False if the iPad wouldn't store it. */
export function addToOutbox(sale: Sale): boolean {
  const list = readOutbox().filter((w) => w.sale.id !== sale.id);
  return write([...list, { sale }]);
}

export function removeFromOutbox(id: string) {
  write(readOutbox().filter((w) => w.sale.id !== id));
}

export function markOutboxProblem(id: string, problem: string) {
  write(readOutbox().map((w) => (w.sale.id === id ? { ...w, problem } : w)));
}

/** Clears a sale's problem so the next send tries it again. */
export function retryOutbox(id: string) {
  write(readOutbox().map((w) => (w.sale.id === id ? { sale: w.sale } : w)));
}
