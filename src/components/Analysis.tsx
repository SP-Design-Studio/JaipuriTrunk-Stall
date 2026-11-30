"use client";

import { useMemo, useState } from "react";
import type { Catalog } from "@/lib/catalog";
import type { Review, Sale, StallEntry } from "@/lib/types";
import CompareStalls from "./CompareStalls";
import Insights from "./Insights";
import PaceInsights, {
  ProfitByProduct,
  SlowStockCard,
  StockWatch,
} from "./PaceInsights";
import OffersView from "./OffersView";
import StallsView from "./StallsView";
import TrendView from "./TrendView";
import { stallStats } from "@/lib/stallStats";
import ProductMoney from "./ProductMoney";
import ProfitCards from "./ProfitCards";
import { FilterBar, useSalesFilter } from "./useSalesFilter";
import PageHeader from "./PageHeader";
import { sectionTab as tab } from "./tabStyles";

/** Read-only analysis of the sales: money by product, and shopper patterns. */
export default function Analysis({
  sales,
  catalog,
  reviews,
  stalls,
  currentStall,
  stock,
}: {
  sales: Sale[];
  catalog: Catalog | null;
  /** Buyers' reviews; null if they cannot be read. */
  reviews: Review[] | null;
  stalls: StallEntry[];
  currentStall?: string;
  /** Stock per item (one count for every stall); null if it cannot be read. */
  stock?: Record<string, number> | null;
}) {
  const filter = useSalesFilter(sales, stalls, currentStall);
  const [view, setView] = useState<
    "money" | "offers" | "stalls" | "compare" | "trend" | "insights"
  >("money");
  const reviewMap = useMemo(
    () => new Map((reviews ?? []).map((r) => [r.saleId, r])),
    [reviews],
  );
  const { shown, stallFilter, range } = filter;
  // Stalls and trends compare every stall, so they ignore the Today / stall filter.
  const stats = useMemo(
    () => stallStats(sales, stalls, catalog),
    [sales, stalls, catalog],
  );
  const looseBills = useMemo(
    () => sales.filter((s) => !s.stall?.name).length,
    [sales],
  );
  const allStalls = view === "stalls" || view === "compare" || view === "trend";

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-5xl space-y-4 pb-8">
        <PageHeader title="Analysis" note="What sold, where, and when">
          {!allStalls && (
            <p className="text-ink/55 num text-sm">
              {shown.length} {shown.length === 1 ? "bill" : "bills"} in view
            </p>
          )}
        </PageHeader>
        {!allStalls && <FilterBar filter={filter} />}
        {!allStalls && (
          <ProfitCards
            shown={shown}
            sales={sales}
            stalls={stalls}
            catalog={catalog}
            focus={stallFilter !== "all" ? stallFilter : currentStall}
          />
        )}
        <div className="border-maroon/15 flex flex-wrap gap-x-1 border-b">
          <button
            onClick={() => setView("money")}
            className={tab(view === "money")}
          >
            Products &amp; money
          </button>
          <button
            onClick={() => setView("offers")}
            className={tab(view === "offers")}
          >
            Offers
          </button>
          <button
            onClick={() => setView("stalls")}
            className={tab(view === "stalls")}
          >
            Stalls &amp; profit
          </button>
          <button
            onClick={() => setView("compare")}
            className={tab(view === "compare")}
          >
            Compare stalls
          </button>
          <button
            onClick={() => setView("trend")}
            className={tab(view === "trend")}
          >
            Trend
          </button>
          <button
            onClick={() => setView("insights")}
            className={tab(view === "insights")}
          >
            Insights
          </button>
        </div>

        <div key={view} className="page-in space-y-4">
          {view === "money" && (
            <div className="gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
              <StockWatch
                allSales={sales}
                stock={stock ?? null}
                catalog={catalog}
              />
              <SlowStockCard
                allSales={sales}
                stock={stock ?? null}
                catalog={catalog}
              />
            </div>
          )}
          {view === "money" && (
            <ProductMoney
              sales={shown}
              catalog={catalog}
              label={
                stallFilter !== "all"
                  ? stallFilter
                  : range === "today"
                    ? "today"
                    : "all-sales"
              }
            />
          )}
          {view === "money" && (
            <ProfitByProduct sales={shown} catalog={catalog} />
          )}
          {view === "offers" && <OffersView sales={shown} catalog={catalog} />}
          {view === "stalls" && (
            <StallsView stats={stats} looseBills={looseBills} />
          )}
          {view === "compare" && <CompareStalls stats={stats} sales={sales} />}
          {view === "trend" && <TrendView stats={stats} />}
          {view === "insights" && (
            <div className="space-y-4">
              <PaceInsights sales={shown} catalog={catalog} />
              <Insights sales={shown} allSales={sales} reviews={reviewMap} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
