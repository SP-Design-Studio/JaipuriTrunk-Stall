import type { Line, Sale } from "./types";
import { dayKey } from "./time";

/**
 * Three read-only calculations over bills, all careful about stalls: no stall's
 * hours or products are ever averaged into another's without saying so.
 */

const HOUR = 3_600_000;

/** Which product a line is (see `catalogResolver`), so old and new bills of one product are one. */
export type Resolve = (l: Line) => { key: string; name: string };

/* ------------------------------ Running out soon ----------------------------- */

/**
 * The stall that was running most recently, and its bills. A stall is an event,
 * not a shop that opens daily, so pace is measured over that stall's own selling
 * days. Bills with no stall fall back to the last 7 days that had a bill.
 */
export function latestRun(
  allSales: Sale[],
): { label: string; sales: Sale[]; days: number } | null {
  if (allSales.length === 0) return null;
  const last = allSales.reduce((m, s) => (s.createdAt > m.createdAt ? s : m));
  const name = last.stall?.name;
  let sales: Sale[];
  if (name) sales = allSales.filter((s) => s.stall?.name === name);
  else {
    const keep = new Set(
      [...new Set(allSales.map((s) => dayKey(s.createdAt)))].sort().slice(-7),
    );
    sales = allSales.filter((s) => keep.has(dayKey(s.createdAt)));
  }
  const days = new Set(sales.map((s) => dayKey(s.createdAt))).size;
  return { label: name ?? "the last few days", sales, days };
}

export type RunningOut = {
  itemId: string;
  name: string;
  left: number;
  /** Pieces per selling day at the latest stall. */
  pace: number;
  daysLeft: number;
};

const soldBy = (sales: Sale[]) => {
  const sold = new Map<string, number>();
  for (const s of sales)
    for (const l of s.lines)
      if (l.itemId) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.qty);
  return sold;
};

/**
 * Stock is one count for every stall, and the next stall will probably sell like
 * the last one did, so the pace is pieces per selling day at the latest stall.
 * Items that are not counted, or that did not sell there, have no pace and are
 * left out.
 */
export function runningOut(
  allSales: Sale[],
  stock: Record<string, number>,
  names: Map<string, string>,
): { rows: RunningOut[]; days: number; label: string } | null {
  const run = latestRun(allSales);
  if (!run || run.days === 0) return null;
  const sold = soldBy(run.sales);
  const rows: RunningOut[] = [];
  for (const [itemId, left] of Object.entries(stock)) {
    const total = sold.get(itemId) ?? 0;
    if (!total) continue;
    const pace = total / run.days;
    rows.push({
      itemId,
      name: names.get(itemId) ?? "Item",
      left,
      pace,
      daysLeft: left / pace,
    });
  }
  rows.sort((a, b) => a.daysLeft - b.daysLeft || b.pace - a.pace);
  return { rows, days: run.days, label: run.label };
}

/* ---------------------------- First hour vs last hour ------------------------ */

export type StallDayCurve = {
  /** Share of the day's takings made in each hour after the first bill. */
  hours: number[];
  first: number;
  last: number;
};

export type OpeningHours = {
  /** Stall-days with enough bills to tell. */
  days: number;
  /** Average share of takings per hour since the first bill, equal weight per stall-day. */
  hours: number[];
  first: number;
  last: number;
  /** The same, one row per stall, when more than one stall is in the list. */
  byStall: {
    name: string;
    days: number;
    first: number;
    last: number;
    hours: number[];
  }[];
};

const MAX_HOURS = 8;

/**
 * How a selling day builds up. A stall's day is one stall on one date; its hours
 * are counted from its first bill (we do not know when it opened, only when it
 * first sold) and its takings are shares of THAT day, so a big stall does not
 * outweigh a small one. A day needs at least 4 bills and to run 3 hours or more
 * for its first and last hour to be different things.
 */
export function openingHours(sales: Sale[]): OpeningHours | null {
  const groups = new Map<string, Sale[]>();
  for (const s of sales) {
    const k = `${s.stall?.name ?? ""}|${dayKey(s.createdAt)}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const curves: { stall: string; c: StallDayCurve }[] = [];
  for (const [k, list] of groups) {
    if (list.length < 4) continue;
    const ts = list.map((s) => Date.parse(s.createdAt)).sort((a, b) => a - b);
    const t0 = ts[0];
    const t1 = ts[ts.length - 1];
    if (t1 - t0 < 3 * HOUR) continue;
    const total = list.reduce((n, s) => n + s.total, 0);
    if (!total) continue;
    const hours = Array<number>(MAX_HOURS).fill(0);
    let first = 0;
    let last = 0;
    for (const s of list) {
      const t = Date.parse(s.createdAt);
      hours[Math.min(MAX_HOURS - 1, Math.floor((t - t0) / HOUR))] +=
        s.total / total;
      if (t - t0 < HOUR) first += s.total / total;
      if (t1 - t < HOUR) last += s.total / total;
    }
    curves.push({ stall: k.split("|")[0], c: { hours, first, last } });
  }
  if (!curves.length) return null;
  const mean = (cs: StallDayCurve[]) => ({
    hours: Array.from(
      { length: MAX_HOURS },
      (_, i) => cs.reduce((n, c) => n + c.hours[i], 0) / cs.length,
    ),
    first: cs.reduce((n, c) => n + c.first, 0) / cs.length,
    last: cs.reduce((n, c) => n + c.last, 0) / cs.length,
  });
  const names = [...new Set(curves.map((x) => x.stall))].sort();
  return {
    days: curves.length,
    ...mean(curves.map((x) => x.c)),
    byStall:
      names.length > 1
        ? names.map((name) => {
            const mine = curves.filter((x) => x.stall === name).map((x) => x.c);
            return {
              name: name || "No stall",
              days: mine.length,
              ...mean(mine),
            };
          })
        : [],
  };
}

/* -------------------------------- Bought together ---------------------------- */

export type Pair = {
  a: string;
  b: string;
  /** Bills with both. */
  bills: number;
  /** Share of this stall's bills that had both. */
  share: number;
  /** How many times more often than chance (1 = no link). */
  lift: number;
};

export type TogetherByStall = {
  stall: string;
  bills: number;
  /** Null while the stall has too few bills to say anything. */
  pairs: Pair[] | null;
};

export const TOGETHER_MIN_BILLS = 20;

/**
 * Which products land in the same bill. Stalls sell different things to different
 * crowds, so this is done inside each stall: a pair is only counted from that
 * stall's own bills, and "more often than chance" is set against that stall's own
 * baseline. A pair must appear in at least 3 bills, and a stall needs
 * {@link TOGETHER_MIN_BILLS} bills before it says anything.
 */
export function boughtTogether(
  sales: Sale[],
  resolve: Resolve,
  limit = 6,
): TogetherByStall[] {
  const byStall = new Map<string, Sale[]>();
  for (const s of sales) {
    const k = s.stall?.name ?? "";
    byStall.set(k, [...(byStall.get(k) ?? []), s]);
  }
  const out: TogetherByStall[] = [];
  for (const [stall, bills] of byStall) {
    if (bills.length < TOGETHER_MIN_BILLS) {
      out.push({ stall, bills: bills.length, pairs: null });
      continue;
    }
    const names = new Map<string, string>();
    const single = new Map<string, number>();
    const both = new Map<string, number>();
    for (const s of bills) {
      const keys = [
        ...new Set(
          s.lines.map((l) => {
            const r = resolve(l);
            names.set(r.key, r.name);
            return r.key;
          }),
        ),
      ].sort();
      for (const k of keys) single.set(k, (single.get(k) ?? 0) + 1);
      for (let i = 0; i < keys.length; i++)
        for (let j = i + 1; j < keys.length; j++) {
          const pk = `${keys[i]}\u0000${keys[j]}`;
          both.set(pk, (both.get(pk) ?? 0) + 1);
        }
    }
    const n = bills.length;
    const pairs: Pair[] = [...both.entries()]
      .filter(([, c]) => c >= 3)
      .map(([pk, c]) => {
        const [a, b] = pk.split("\u0000");
        return {
          a: names.get(a)!,
          b: names.get(b)!,
          bills: c,
          share: c / n,
          lift: (c * n) / (single.get(a)! * single.get(b)!),
        };
      })
      // Most bills above what chance predicts first: frequent AND linked, not a fluke of 3.
      .sort(
        (x, y) =>
          y.bills - y.bills / y.lift - (x.bills - x.bills / x.lift) ||
          y.lift - x.lift,
      )
      .slice(0, limit);
    out.push({ stall, bills: n, pairs });
  }
  return out.sort((a, b) => b.bills - a.bills);
}

/* ----------------------------------- Slow stock ------------------------------ */

export type SlowStock = {
  itemId: string;
  name: string;
  left: number;
  /** Pieces sold at the latest stall. */
  sold: number;
  /** Selling days of stock at that stall's pace; null when nothing sold. */
  daysOfStock: number | null;
  /** Rupees held in it (stock x cost price), when the cost is known. */
  tiedUp: number | null;
};

/**
 * The other side of "running out": stock on the shelf that is not moving. It is
 * slow when nothing sold at the latest stall, or when what is left would last more
 * than 30 of that stall's selling days. Stock is one count for every stall.
 */
export function slowStock(
  allSales: Sale[],
  stock: Record<string, number>,
  names: Map<string, string>,
  costs: Map<string, number>,
): { rows: SlowStock[]; days: number; label: string; tiedUp: number } | null {
  const run = latestRun(allSales);
  if (!run || run.days === 0) return null;
  const sold = soldBy(run.sales);
  const rows: SlowStock[] = [];
  for (const [itemId, left] of Object.entries(stock)) {
    if (left <= 0) continue;
    const n = sold.get(itemId) ?? 0;
    const daysOfStock = n ? left / (n / run.days) : null;
    if (daysOfStock !== null && daysOfStock <= 30) continue;
    const cost = costs.get(itemId);
    rows.push({
      itemId,
      name: names.get(itemId) ?? "Item",
      left,
      sold: n,
      daysOfStock,
      tiedUp: cost === undefined ? null : cost * left,
    });
  }
  rows.sort((a, b) => (b.tiedUp ?? -1) - (a.tiedUp ?? -1) || b.left - a.left);
  return {
    rows,
    days: run.days,
    label: run.label,
    tiedUp: rows.reduce((n, r) => n + (r.tiedUp ?? 0), 0),
  };
}
