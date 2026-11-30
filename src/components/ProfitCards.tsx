"use client";

import { useMemo } from "react";
import type { Catalog } from "@/lib/catalog";
import { inr } from "@/lib/money";
import CountMoney from "./CountMoney";
import { profitSummary } from "@/lib/profitSummary";
import type { Sale, StallEntry } from "@/lib/types";

/**
 * Profit or loss, and break-even, for the stalls in the list. Two cards in the
 * same style as the figures around them; without any costs entered they say where
 * to add them instead of showing a number that means nothing.
 */
export default function ProfitCards({
  shown,
  sales,
  stalls,
  catalog,
  focus,
}: {
  shown: Sale[];
  sales: Sale[];
  stalls: StallEntry[];
  catalog: Catalog | null;
  /** The stall in view when the list is empty (see profitSummary). */
  focus?: string;
}) {
  const p = useMemo(
    () => profitSummary(shown, sales, stalls, catalog, focus),
    [shown, sales, stalls, catalog, focus],
  );
  const takings = shown.reduce((n, s) => n + s.total, 0);
  // How far the takings have got towards covering the stall's costs.
  const reach = !p.hasStallCosts
    ? 0
    : p.gap <= 0
      ? 1
      : p.breakEvenTakings
        ? Math.min(1, takings / p.breakEvenTakings)
        : 0;
  const scope = `${p.label}${p.wholeStall ? ", the whole stall" : ""}`;
  const label =
    "text-olive/80 text-[11px] font-medium tracking-[0.24em] uppercase";

  return (
    <section className="stagger border-maroon/15 grid overflow-hidden border bg-white/50 md:grid-cols-2">
      {/* Profit or loss: the figure the whole page is working towards. */}
      <div className="p-5 md:p-7">
        <div className={label}>Profit / loss</div>
        <div className="font-display num mt-2 text-[clamp(2.2rem,5vw,3.4rem)] leading-none tracking-[-0.02em]">
          {p.hasCosts ? (
            <span className={p.profit < 0 ? "text-loss" : "text-gain"}>
              {p.profit < 0 ? "−" : "+"}
              <CountMoney value={Math.abs(p.profit)} />
              {p.partial && <span className="text-ink/45 text-xl"> *</span>}
            </span>
          ) : (
            <span className="text-ink/30">—</span>
          )}
        </div>
        <p className="text-ink/55 mt-2 text-sm">
          {p.hasCosts
            ? takings === 0
              ? `${scope} · nothing sold yet, so this is only the costs so far`
              : `${scope}${p.partial ? " · * some items have no cost price" : ""}`
            : "Add costs in Items and Settings → Stalls"}
        </p>
      </div>

      {/* Break-even, drawn as a meter that fills as the takings catch up. */}
      <div className="border-maroon/15 border-t p-5 md:border-t-0 md:border-l md:p-7">
        <div className={label}>Break-even</div>
        <div className="font-display num mt-2 text-[clamp(2.2rem,5vw,3.4rem)] leading-none tracking-[-0.02em]">
          {p.hasStallCosts ? (
            p.gap <= 0 ? (
              <span className="text-gain">Covered</span>
            ) : (
              <span className="text-loss">
                <CountMoney value={p.gap} />
                <span className="text-ink/45 text-xl"> to go</span>
              </span>
            )
          ) : (
            <span className="text-ink/30">—</span>
          )}
        </div>
        {p.hasStallCosts && (
          <div
            className="bg-maroon/10 mt-4 h-2 w-full overflow-hidden"
            role="img"
            aria-label={`${Math.round(reach * 100)}% of the way to break-even`}
          >
            <div
              className={p.gap <= 0 ? "bg-gain h-2" : "bg-sage h-2"}
              style={{ width: `${reach * 100}%` }}
            />
          </div>
        )}
        <p className="text-ink/55 mt-2 text-sm">
          {p.hasStallCosts
            ? p.gap <= 0
              ? `${inr(-p.gap)} to spare · ${scope}`
              : takings === 0
                ? `${scope} · ${inr(p.gap)} of costs to cover before the first rupee of profit`
                : p.breakEvenTakings !== null
                  ? `${Math.round(reach * 100)}% of the way · breaks even at ${inr(p.breakEvenTakings)} takings`
                  : scope
            : "Add the stall’s costs in Settings → Stalls"}
        </p>
      </div>
    </section>
  );
}
