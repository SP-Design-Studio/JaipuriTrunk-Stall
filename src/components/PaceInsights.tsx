"use client";

import { useMemo, useState } from "react";
import type { Catalog } from "@/lib/catalog";
import { costPrices, productProfits } from "@/lib/profit";
import { inr } from "@/lib/money";
import { catalogResolver, moneyLines, productRows } from "@/lib/productMoney";
import {
  TOGETHER_MIN_BILLS,
  slowStock,
  boughtTogether,
  openingHours,
  runningOut,
} from "@/lib/paceStats";
import type { Sale } from "@/lib/types";

const MAROON = "var(--c-maroon)";
const MARIGOLD = "#f49b49";
const pct = (x: number) => `${Math.round(x * 100)}%`;

function Card({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-maroon/15 space-y-3 border bg-white/50 p-4">
      <div>
        <span aria-hidden="true" className="bg-sage mb-2.5 block h-0.5 w-6" />
        <h3 className="font-display text-maroon text-xl">{title}</h3>
        {note && <p className="text-ink/50 text-xs">{note}</p>}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="text-ink/50 text-sm">{children}</p>
);

/* ------------------------------ Running out soon ----------------------------- */

/** Stock against sales pace. Stock is one count for every stall, so this ignores the stall filter. */
export function StockWatch({
  allSales,
  stock,
  catalog,
}: {
  allSales: Sale[];
  stock: Record<string, number> | null;
  catalog: Catalog | null;
}) {
  const r = useMemo(() => {
    if (!stock) return null;
    return runningOut(allSales, stock, itemNames(catalog));
  }, [allSales, stock, catalog]);

  if (!r || r.rows.length === 0) return null;
  const soon = r.rows.filter((x) => x.daysLeft < 3);
  const shown = r.rows.slice(0, 6);
  const max = Math.max(...shown.map((x) => Math.min(x.daysLeft, 14)), 1);
  return (
    <Card
      title="Running out soon"
      note={`Stock left, at the pace of ${r.label} (${r.days} selling day${r.days === 1 ? "" : "s"}). Stock is one count for every stall`}
    >
      {soon.length > 0 && (
        <p className="text-sm text-[var(--c-loss)]">
          Reorder first: {soon.map((x) => x.name).join(", ")}.
        </p>
      )}
      <ul className="space-y-2">
        {shown.map((x) => (
          <li key={x.itemId} className="space-y-1">
            <div className="num flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate">{x.name}</span>
              <span className="shrink-0">
                {x.left === 0 ? (
                  <b className="text-[var(--c-loss)]">sold out</b>
                ) : (
                  <b className={x.daysLeft < 3 ? "text-[var(--c-loss)]" : ""}>
                    {x.daysLeft < 1
                      ? "under a day"
                      : `${Math.round(x.daysLeft)} days`}
                  </b>
                )}
                <span className="text-ink/45">
                  {" "}
                  · {x.left} left ·{" "}
                  {x.pace < 10 ? x.pace.toFixed(1) : Math.round(x.pace)}/day
                </span>
              </span>
            </div>
            <div className="bg-maroon/10 h-2 w-full" aria-hidden="true">
              <div
                className="h-2"
                style={{
                  width: `${(Math.min(x.daysLeft, 14) / max) * 100}%`,
                  background: x.daysLeft < 3 ? "var(--c-loss)" : MAROON,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const itemNames = (catalog: Catalog | null) =>
  new Map(
    (catalog?.categories ?? []).flatMap((c) =>
      c.items.map((i) => [i.id, i.name] as const),
    ),
  );

/* ----------------------------------- Slow stock ------------------------------ */

/** Stock that is not moving, and the rupees tied up in it. Ignores the stall filter, like Running out soon. */
export function SlowStockCard({
  allSales,
  stock,
  catalog,
}: {
  allSales: Sale[];
  stock: Record<string, number> | null;
  catalog: Catalog | null;
}) {
  const r = useMemo(
    () =>
      stock
        ? slowStock(allSales, stock, itemNames(catalog), costPrices(catalog))
        : null,
    [allSales, stock, catalog],
  );
  if (!r) return null;
  const shown = r.rows.slice(0, 6);
  return (
    <Card
      title="Slow stock"
      note={`Counted stock that did not sell at ${r.label}, or has more than 30 selling days' worth left at its pace. Stock is one count for every stall`}
    >
      {r.rows.length === 0 ? (
        <Empty>Nothing is sitting still. Every counted item is moving.</Empty>
      ) : (
        <>
          {r.tiedUp > 0 && (
            <p className="text-sm">
              <b className="num">{inr(r.tiedUp)}</b> is tied up in slow stock
              (at cost price).
            </p>
          )}
          <ul className="divide-maroon/10 divide-y">
            {shown.map((x) => (
              <li
                key={x.itemId}
                className="flex items-baseline justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">{x.name}</span>
                <span className="num text-ink/60 shrink-0 text-xs">
                  {x.left} left ·{" "}
                  {x.daysOfStock === null
                    ? "none sold there"
                    : `${Math.round(x.daysOfStock)} days' worth`}
                  {x.tiedUp !== null && (
                    <b className="text-ink ml-2 text-sm">{inr(x.tiedUp)}</b>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {r.rows.some((x) => x.tiedUp === null) && (
            <p className="text-ink/45 text-xs">
              Items without a cost price (Items screen) show no rupee figure.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

/* --------------------------------- Takings vs profit ------------------------- */

/** Where a product ranks by takings against where it ranks by profit. Follows the filter. */
export function ProfitByProduct({
  sales,
  catalog,
}: {
  sales: Sale[];
  catalog: Catalog | null;
}) {
  const d = useMemo(() => {
    const rows = productRows(moneyLines(sales), catalogResolver(catalog));
    const profits = productProfits(rows, costPrices(catalog));
    const costed = rows
      .filter((r) => profits.has(r.key))
      .map((r) => ({
        ...r,
        profit: profits.get(r.key)!.profit,
        margin: profits.get(r.key)!.margin,
        perPiece: r.pieces ? profits.get(r.key)!.profit / r.pieces : 0,
      }));
    const byNet = [...costed].sort((a, b) => b.net - a.net);
    const byProfit = [...costed].sort((a, b) => b.profit - a.profit);
    return {
      all: rows.length,
      list: byProfit.slice(0, 8).map((r) => ({
        ...r,
        move: byNet.findIndex((x) => x.key === r.key) - byProfit.indexOf(r),
        rankNet: byNet.findIndex((x) => x.key === r.key) + 1,
      })),
      count: costed.length,
    };
  }, [sales, catalog]);

  return (
    <Card
      title="Takings vs profit"
      note="Ranked by profit. The arrow shows where it ranks by takings: a best-seller can earn less than it looks"
    >
      {d.count < 2 ? (
        <Empty>
          Needs a cost price on at least 2 products that sold (set it on the
          Items screen).
        </Empty>
      ) : (
        <>
          <ul className="space-y-2.5">
            {d.list.map((r, i) => {
              const maxNet = Math.max(...d.list.map((x) => x.net), 1);
              return (
                <li key={r.key} className="space-y-1">
                  <div className="num flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate">
                      <span className="text-ink/40">{i + 1}. </span>
                      {r.name}
                    </span>
                    <span className="text-ink/55 shrink-0 text-xs">
                      {inr(Math.round(r.perPiece))}/piece · {r.margin}% margin
                      {r.move !== 0 && (
                        <span
                          className={
                            r.move > 0
                              ? "text-[var(--c-gain)]"
                              : "text-[var(--c-loss)]"
                          }
                          title={`Ranks ${r.rankNet} by takings`}
                        >
                          {" "}
                          {r.move > 0 ? "▲" : "▼"} #{r.rankNet} by takings
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="space-y-0.5" aria-hidden="true">
                    <div
                      className="bar-grow h-1.5"
                      style={{
                        width: `${(r.net / maxNet) * 100}%`,
                        background: MAROON,
                        opacity: 0.35,
                      }}
                    />
                    <div
                      className="bar-grow h-1.5"
                      style={{
                        width: `${(Math.max(r.profit, 0) / maxNet) * 100}%`,
                        background: MARIGOLD,
                      }}
                    />
                  </div>
                  <div className="num text-ink/50 flex gap-4 text-xs">
                    <span>takings {inr(r.net)}</span>
                    <span>profit {inr(r.profit)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="text-ink/45 text-xs">
            Pale bar = takings, orange bar = profit, on one scale. Cost known
            for {d.count} of {d.all} products.
          </p>
        </>
      )}
    </Card>
  );
}

/* -------------------------------- Bought together ---------------------------- */

function BoughtTogether({
  sales,
  catalog,
}: {
  sales: Sale[];
  catalog: Catalog | null;
}) {
  const all = useMemo(
    () => boughtTogether(sales, catalogResolver(catalog)),
    [sales, catalog],
  );
  const [pick, setPick] = useState<string | null>(null);
  if (all.length === 0) return null;
  const cur = all.find((x) => x.stall === pick) ?? all[0];
  return (
    <Card
      title="Bought together"
      note="Products that land in the same bill. Worked out inside one stall at a time, because stalls sell to different crowds"
    >
      {all.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Stall">
          {all.map((x) => (
            <button
              key={x.stall}
              type="button"
              aria-pressed={x === cur}
              onClick={() => setPick(x.stall)}
              className={`min-h-9 border px-2.5 text-xs ${
                x === cur
                  ? "border-maroon bg-maroon text-cream"
                  : "border-maroon/25 bg-white text-ink/70"
              }`}
            >
              {x.stall || "No stall"} · {x.bills}
            </button>
          ))}
        </div>
      )}
      {cur.pairs === null ? (
        <>
          <Empty>
            {cur.stall || "This stall"} has {cur.bills} bill
            {cur.bills === 1 ? "" : "s"}. Pairs show from {TOGETHER_MIN_BILLS},
            and they get steadier with a few hundred.
          </Empty>
          <Example />
        </>
      ) : cur.pairs.length === 0 ? (
        <>
          <Empty>No two products have shared 3 or more bills yet.</Empty>
          <Example />
        </>
      ) : (
        <>
          <ul className="divide-maroon/10 divide-y">
            {cur.pairs.map((p) => (
              <li key={`${p.a}|${p.b}`} className="py-2 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span>
                    {p.a} <span className="text-ink/40">+</span> {p.b}
                  </span>
                  <span
                    className="num shrink-0 font-semibold"
                    title="How many times more often than if they were bought independently"
                  >
                    {p.lift >= 10 ? Math.round(p.lift) : p.lift.toFixed(1)}×
                  </span>
                </div>
                <div className="text-ink/50 text-xs">
                  together in {p.bills} bills ({pct(p.share)} of this
                  stall&apos;s bills)
                </div>
              </li>
            ))}
          </ul>
          <p className="text-ink/45 text-xs">
            Read “2.7×” as: these two end up in the same bill 2.7 times more
            often than if shoppers picked at random. Above 1× means a link; the
            bills count shows how much to trust it.
          </p>
        </>
      )}
    </Card>
  );
}

/** What a result will look like, shown until there are enough bills. Made-up figures, clearly marked. */
function Example() {
  return (
    <div
      className="border-maroon/20 border border-dashed p-3 text-sm"
      aria-label="Example"
    >
      <p className="text-ink/45 mb-1 text-[10px] tracking-wider uppercase">
        Example (not your data)
      </p>
      <div className="flex items-baseline justify-between gap-3">
        <span>
          Jhumkas <span className="text-ink/40">+</span> Khadas
        </span>
        <span className="num font-semibold">2.7×</span>
      </div>
      <p className="text-ink/50 text-xs">
        together in 29 bills (30% of this stall&apos;s bills). Bought together
        2.7 times more often than chance, so worth a bundle offer or placing
        side by side.
      </p>
    </div>
  );
}

/* ---------------------------- First hour vs last hour ------------------------ */

function HoursBars({ hours }: { hours: number[] }) {
  const last = hours.reduce((m, v, i) => (v > 0.005 ? i : m), 0);
  const shown = hours.slice(0, Math.max(last + 1, 4));
  const max = Math.max(...shown, 0.01);
  return (
    <div
      className="flex h-24 items-end gap-1.5"
      role="img"
      aria-label={`Share of a day's takings by hour since the first bill: ${shown.map((v, i) => `hour ${i + 1}, ${pct(v)}`).join("; ")}`}
    >
      {shown.map((v, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <span className="num text-ink/60 text-[10px]">{pct(v)}</span>
          <div
            className="bar-up w-full"
            style={{
              height: `${Math.max((v / max) * 64, 2)}px`,
              background: i === 0 ? MARIGOLD : MAROON,
              opacity: i === 0 || i === shown.length - 1 ? 1 : 0.7,
            }}
          />
          <span className="text-ink/45 text-[10px]">
            {i + 1}
            {i === hours.length - 1 ? "+" : ""}
          </span>
        </div>
      ))}
    </div>
  );
}

function OpeningHours({ sales }: { sales: Sale[] }) {
  const o = useMemo(() => openingHours(sales), [sales]);
  return (
    <Card
      title="First hour vs last hour"
      note="Share of a day's takings by hour since that stall's first bill"
    >
      {!o ? (
        <>
          <Empty>
            Needs a stall-day with 4 or more bills running 3 hours or longer.
          </Empty>
          <p className="border-maroon/20 text-ink/50 border border-dashed p-3 text-xs">
            Example (not your data): “The first hour brings in 21% of a
            day&apos;s takings; the last hour 11%.” A tall first bar means
            opening on time pays; a tall last bar means people come late, so
            stay open.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm">
            The first hour brings in <b>{pct(o.first)}</b> of a day&apos;s
            takings; the last hour <b>{pct(o.last)}</b>.
          </p>
          <HoursBars hours={o.hours} />
          <p className="text-ink/45 text-xs">
            Average of {o.days} stall-day{o.days === 1 ? "" : "s"}, each counted
            equally. Hours run from the first bill, since the opening time is
            not recorded.
          </p>
          {o.byStall.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead className="text-olive/80 tracking-wider uppercase">
                <tr>
                  <th className="py-1 font-normal">Stall</th>
                  <th className="py-1 text-right font-normal">Days</th>
                  <th className="py-1 text-right font-normal">First hour</th>
                  <th className="py-1 text-right font-normal">Last hour</th>
                </tr>
              </thead>
              <tbody>
                {o.byStall.map((s) => (
                  <tr key={s.name} className="border-maroon/10 num border-t">
                    <td className="py-1.5">{s.name}</td>
                    <td className="py-1.5 text-right">{s.days}</td>
                    <td className="py-1.5 text-right">{pct(s.first)}</td>
                    <td className="py-1.5 text-right">{pct(s.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Card>
  );
}

/** The cards that follow the Today / All / stall filter. */
export default function PaceInsights({
  sales,
  catalog,
}: {
  sales: Sale[];
  catalog: Catalog | null;
}) {
  if (sales.length === 0) return null;
  // Columns, not a grid: cards of different heights then fill both sides with no gaps.
  return (
    <div className="gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
      <BoughtTogether sales={sales} catalog={catalog} />
      <OpeningHours sales={sales} />
    </div>
  );
}
