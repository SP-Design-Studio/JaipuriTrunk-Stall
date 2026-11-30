"use client";

import SectionHeading from "./SectionHeading";
import CountMoney from "./CountMoney";
import { useMemo, useState } from "react";
import { inr } from "@/lib/money";
import type { StallStat } from "@/lib/stallStats";
import { prettyRange } from "@/lib/time";
import type { Sale } from "@/lib/types";
import { Delta } from "./figures";

const MAROON = "var(--c-maroon)";
const MARIGOLD = "#f49b49";
const round1 = (n: number) => (Math.round(n * 10) / 10).toString();

type Metric = {
  label: string;
  hint?: string;
  a: number;
  b: number;
  fmt: (n: number) => string;
  better?: "up" | "down" | "none";
  /** Shown as plain text when a figure cannot be worked out. */
  skip?: boolean;
};

/**
 * Two stalls side by side. A stall is an event, run on its own days and perhaps
 * months apart, so nothing here assumes they overlap or were the same length:
 * totals are shown, but the comparison leans on per-selling-day figures.
 */
export default function CompareStalls({
  stats,
  sales,
}: {
  stats: StallStat[];
  /** Every bill, for the figures that are not in the stall summary (payment mix). */
  sales: Sale[];
}) {
  const active = useMemo(() => stats.filter((s) => s.bills > 0), [stats]);
  const [pickA, setPickA] = useState<string | null>(null);
  const [pickB, setPickB] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  if (active.length < 2)
    return (
      <p className="text-ink/50 mx-auto max-w-md py-12 text-center text-sm">
        {active.length === 1 ? `Only ${active[0].name} has bills so far. ` : ""}
        Comparing needs two stalls with bills. Once the next stall has sold
        something, you can set it against this one here.
      </p>
    );

  const byName = (n: string | null) => active.find((s) => s.name === n);
  const A = byName(pickA) ?? active[active.length - 2];
  let B = byName(pickB) ?? active[active.length - 1];
  if (B.name === A.name) B = active.find((s) => s.name !== A.name) ?? B;

  return (
    <Body
      key={`${A.name}|${B.name}`}
      A={A}
      B={B}
      active={active}
      sales={sales}
      all={all}
      setAll={setAll}
      setA={setPickA}
      setB={setPickB}
    />
  );
}

function Body({
  A,
  B,
  active,
  sales,
  all,
  setAll,
  setA,
  setB,
}: {
  A: StallStat;
  B: StallStat;
  active: StallStat[];
  sales: Sale[];
  all: boolean;
  setAll: (v: boolean) => void;
  setA: (n: string) => void;
  setB: (n: string) => void;
}) {
  const upiShare = (name: string) => {
    const list = sales.filter((s) => s.stall?.name === name);
    const total = list.reduce((n, s) => n + s.total, 0);
    const upi = list
      .filter((s) => s.paymentMode === "UPI")
      .reduce((n, s) => n + s.total, 0);
    return total ? (upi / total) * 100 : 0;
  };
  const costed = (s: StallStat) =>
    (s.anyGoodsCost || s.stallCosts > 0) && s.unknownPieces === 0;
  const both = costed(A) && costed(B);

  const metrics: Metric[] = [
    {
      label: "Takings",
      hint: "After offers. Depends on how long the stall ran",
      a: A.takings,
      b: B.takings,
      fmt: inr,
    },
    {
      label: "Selling days",
      a: A.days,
      b: B.days,
      fmt: (n) => String(n),
      better: "none",
    },
    {
      label: "Takings per selling day",
      hint: "The fair comparison when the stalls were different lengths",
      a: A.perDay,
      b: B.perDay,
      fmt: inr,
    },
    {
      label: "Bills per selling day",
      a: A.days ? A.bills / A.days : 0,
      b: B.days ? B.bills / B.days : 0,
      fmt: round1,
    },
    { label: "Average bill", a: A.average, b: B.average, fmt: inr },
    {
      label: "Pieces per bill",
      a: A.bills ? A.pieces / A.bills : 0,
      b: B.bills ? B.pieces / B.bills : 0,
      fmt: round1,
    },
    {
      label: "Offers, share of pre-offer sales",
      a: A.gross ? (A.offers / A.gross) * 100 : 0,
      b: B.gross ? (B.offers / B.gross) * 100 : 0,
      fmt: (n) => `${round1(n)}%`,
      better: "down",
    },
    {
      label: "Paid by UPI",
      a: upiShare(A.name),
      b: upiShare(B.name),
      fmt: (n) => `${Math.round(n)}%`,
      better: "none",
    },
    {
      label: "Profit",
      hint: "Takings minus goods and the stall's own costs. Needs cost prices",
      a: A.profit,
      b: B.profit,
      fmt: inr,
      skip: !both,
    },
  ];

  // Products: pieces per selling day at each stall, so a longer stall is not favoured.
  const keys = new Map<string, string>();
  for (const s of [A, B]) for (const [k, v] of s.pieceMap) keys.set(k, v.name);
  const per = (s: StallStat, k: string) =>
    s.days ? (s.pieceMap.get(k)?.pieces ?? 0) / s.days : 0;
  const products = [...keys.entries()]
    .map(([key, name]) => ({ key, name, a: per(A, key), b: per(B, key) }))
    .sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b));
  const onlyA = products.filter((p) => p.b === 0).length;
  const onlyB = products.filter((p) => p.a === 0).length;
  const shown = all ? products : products.slice(0, 10);
  const top = Math.max(...products.map((p) => Math.max(p.a, p.b)), 0.01);

  const select = (value: string, on: (n: string) => void, label: string) => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => on(e.target.value)}
      className="border-maroon/25 text-ink min-h-11 w-full border bg-white px-3 text-sm"
    >
      {active.map((s) => (
        <option key={s.name} value={s.name}>
          {s.name}
        </option>
      ))}
    </select>
  );
  const th = "px-3 py-2 font-normal";
  const head =
    "text-olive/80 border-maroon/15 border-b text-[11px] tracking-[0.14em] uppercase";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(
          [
            [A, MAROON, setA, "First stall"],
            [B, MARIGOLD, setB, "Second stall"],
          ] as const
        ).map(([s, colour, on, label]) => (
          <div
            key={label}
            className="border-maroon/15 relative space-y-2 overflow-hidden border bg-white/50 p-4 pl-5"
          >
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1"
              style={{ background: colour }}
            />
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-3 rounded-full"
                style={{ background: colour }}
              />
              <span className="text-olive/80 text-xs tracking-[0.18em] uppercase">
                {label}
              </span>
            </div>
            {select(s.name, on, label)}
            <div className="font-display text-maroon num pt-1 text-[1.9rem] leading-none">
              <CountMoney value={s.takings} />
            </div>
            <p className="text-ink/55 text-xs">
              {s.from ? `${prettyRange(s.from, s.to)} · ` : ""}
              {s.days} selling day{s.days === 1 ? "" : "s"} · {s.bills} bills
            </p>
          </div>
        ))}
      </div>

      <section className="space-y-2">
        <SectionHeading>Side by side</SectionHeading>
        <div className="border-maroon/15 overflow-x-auto border bg-white/50">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className={head}>
              <tr>
                <th className={th}> </th>
                <th className={`${th} text-right`}>{A.name}</th>
                <th className={`${th} text-right`}>{B.name}</th>
                <th className={`${th} text-right`}>
                  {B.name} vs {A.name}
                </th>
                <th className={`${th} hidden w-36 sm:table-cell`}>
                  <span className="sr-only">Split</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-maroon/10 divide-y">
              {metrics.map((m) => (
                <tr key={m.label} title={m.hint}>
                  <td className="px-3 py-2.5">{m.label}</td>
                  {m.skip ? (
                    <td
                      colSpan={4}
                      className="text-ink/40 px-3 py-2.5 text-right text-xs"
                    >
                      needs a cost price for everything sold, and each
                      stall&apos;s costs
                    </td>
                  ) : (
                    <>
                      <td className="num px-3 py-2.5 text-right">
                        {m.fmt(m.a)}
                      </td>
                      <td className="num px-3 py-2.5 text-right">
                        {m.fmt(m.b)}
                      </td>
                      <td className="num px-3 py-2.5 text-right whitespace-nowrap">
                        <Delta from={m.a} to={m.b} better={m.better ?? "up"} />
                      </td>
                      <td className="hidden px-3 sm:table-cell">
                        {m.a + m.b > 0 && m.better !== "none" ? (
                          <div
                            aria-hidden="true"
                            className="flex h-1.5 w-full overflow-hidden rounded-sm"
                          >
                            <div
                              className="bar-grow"
                              style={{
                                width: `${(m.a / (m.a + m.b)) * 100}%`,
                                background: MAROON,
                              }}
                            />
                            <div
                              className="bar-grow"
                              style={{
                                width: `${(m.b / (m.a + m.b)) * 100}%`,
                                background: MARIGOLD,
                                animationDelay: "120ms",
                              }}
                            />
                          </div>
                        ) : null}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-ink/50 text-xs">
          Stalls differ in length and season, so lean on the per-day rows.
        </p>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <SectionHeading>What sold at each</SectionHeading>
          <p className="text-ink/55 text-xs">
            {onlyA > 0 && `${onlyA} only at ${A.name}`}
            {onlyA > 0 && onlyB > 0 && " · "}
            {onlyB > 0 && `${onlyB} only at ${B.name}`}
            {onlyA === 0 && onlyB === 0 && "Every product sold at both"}
          </p>
        </div>
        <div className="border-maroon/15 border bg-white/50 p-4">
          <ul className="space-y-3">
            {shown.map((p) => (
              <li key={p.key} className="space-y-1">
                <div className="num flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate">{p.name}</span>
                  <span className="text-ink/55 shrink-0 text-xs">
                    {round1(p.a)} → {round1(p.b)} / day{" "}
                    {p.a === 0 ? (
                      <b className="text-gain">only at {B.name}</b>
                    ) : p.b === 0 ? (
                      <b className="text-loss">only at {A.name}</b>
                    ) : (
                      <Delta from={p.a} to={p.b} />
                    )}
                  </span>
                </div>
                <div className="space-y-0.5" aria-hidden="true">
                  <div
                    className="bar-grow h-1.5"
                    style={{
                      width: `${(p.a / top) * 100}%`,
                      background: MAROON,
                    }}
                  />
                  <div
                    className="bar-grow h-1.5"
                    style={{
                      width: `${(p.b / top) * 100}%`,
                      background: MARIGOLD,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
          {products.length > 10 && (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="border-maroon/25 text-maroon hover:bg-petal mt-4 min-h-11 border px-4 text-sm"
            >
              {all ? "Show fewer" : `Show all ${products.length}`}
            </button>
          )}
        </div>
        <p className="text-ink/50 text-xs">
          Pieces per selling day, {A.name} (maroon) against {B.name} (orange),
          so a longer stall is not favoured. Sorted by the larger of the two.
        </p>
      </section>
    </div>
  );
}
