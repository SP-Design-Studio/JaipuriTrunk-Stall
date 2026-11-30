"use client";

import { useMemo, useState } from "react";
import type { Catalog } from "@/lib/catalog";
import { receiptBase } from "@/lib/receiptBase";
import Amount from "./Amount";
import { Money, Offer } from "./figures";
import ProfitCards from "./ProfitCards";
import { FilterBar, useSalesFilter } from "./useSalesFilter";
import { describe, reviewState } from "@/lib/reviewState";
import type { Review, ReviewStatus, StallEntry } from "@/lib/types";
import { itemsToCsv, salesToCsv } from "@/lib/csv";
import { download } from "@/lib/download";
import { itemRows } from "@/lib/report";
import {
  followUpText,
  reviewText,
  waLink,
  type Templates,
} from "@/lib/messages";
import { inr, shareText, variantOf } from "@/lib/money";
import {
  dayKey,
  prettyDate,
  prettyDay,
  prettyRange,
  prettyTime,
  todayKey,
} from "@/lib/time";
import type { Sale } from "@/lib/types";
import ExportBills from "./ExportBills";
import { useToast } from "./Toasts";
import StockBadge from "./StockBadge";
import VerifyBill from "./VerifyBill";
import PageHeader from "./PageHeader";
import CountMoney from "./CountMoney";
import { sectionTab as tab } from "./tabStyles";

/** A quiet outlined action: small capitals, hairline border. */
const ghost =
  "border-maroon/25 text-maroon hover:bg-petal inline-flex min-h-11 items-center border px-3.5 text-[11px] font-medium tracking-[0.16em] uppercase transition-colors disabled:opacity-40";

export default function Sales({
  sales,
  cancelled,
  templates,
  currentStall,
  stalls,
  catalog,
  stock,
  reviews,
  reviewStatuses,
  onReviewAsked,
  onEditPhone,
  onOpen,
}: {
  sales: Sale[];
  /** Bills staff cancelled, newest cancellation first. They are not in `sales`. */
  cancelled: Sale[];
  templates: Templates | null;
  /** The stall bills are being recorded against now, if one has been started. */
  currentStall?: string;
  /** Every stall in the list, so ones with no bills yet are still shown. */
  stalls: StallEntry[];
  /** The item list and stock counts, for the Stock tab. */
  catalog: Catalog | null;
  stock: Record<string, number> | null;
  /** Buyers' reviews; null if they cannot be read. */
  reviews: Review[] | null;
  /** When each bill was asked, skipped or nudged for a review. */
  reviewStatuses: ReviewStatus[];
  /** Called after staff sent a review link, so the list can refresh. */
  onReviewAsked: () => void;
  /** Opens the form to correct a bill's phone number. */
  onEditPhone: (sale: Sale) => void;
  onOpen: (sale: Sale) => void;
}) {
  const [view, setView] = useState<
    | "log"
    | "sold"
    | "days"
    | "stalls"
    | "stock"
    | "reviews"
    | "people"
    | "cancelled"
  >("log");
  const [verifying, setVerifying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const toast = useToast();

  const filter = useSalesFilter(sales, stalls, currentStall);
  const { range, setRange, stallFilter, setStallFilter, shown } = filter;

  const stats = useMemo(() => {
    const by = (m: string) =>
      shown.filter((s) => s.paymentMode === m).reduce((n, s) => n + s.total, 0);
    const revenue = shown.reduce((n, s) => n + s.total, 0);
    return {
      revenue,
      count: shown.length,
      units: shown.reduce(
        (n, s) => n + s.lines.reduce((m, l) => m + l.qty, 0),
        0,
      ),
      upi: by("UPI"),
      cash: by("Cash"),
      average: shown.length ? Math.round(revenue / shown.length) : 0,
      // Offers: what was knocked off, on how many bills, against what the bills
      // came to before any offer. Takings are after offers, so Takings + Offers
      // = the sales at full price.
      offers: shown.reduce((n, s) => n + s.discountAmount, 0),
      offerBills: shown.filter((s) => s.discountAmount > 0).length,
      gross: shown.reduce((n, s) => n + s.subtotal, 0),
    };
  }, [shown]);

  const sold = useMemo(() => itemRows(shown), [shown]);

  /** One row per phone number that agreed to be messaged, newest purchase first. */
  const people = useMemo(() => {
    const seen = new Map<string, Sale>();
    for (const s of sales) {
      if (s.customerPhone && s.marketingOk && !seen.has(s.customerPhone))
        seen.set(s.customerPhone, s);
    }
    return [...seen.values()];
  }, [sales]);

  /**
   * One row per stall across ALL bills (the Today / All and stall filters don't
   * apply here: this is the side-by-side view), newest stall first.
   */
  const stallRows = useMemo(() => {
    const by = new Map<
      string,
      {
        name: string;
        first: string;
        last: string;
        /** The days the stall was set up to run, when it says. */
        planned?: { from?: string; to?: string };
        days: Set<string>;
        bills: number;
        units: number;
        upi: number;
        cash: number;
        discount: number;
        total: number;
      }
    >();
    for (const s of sales) {
      const name = s.stall?.name ?? "";
      const r = by.get(name) ?? {
        name,
        first: s.createdAt,
        last: s.createdAt,
        planned: s.stall?.from
          ? { from: s.stall.from, to: s.stall.to }
          : undefined,
        days: new Set<string>(),
        bills: 0,
        units: 0,
        upi: 0,
        cash: 0,
        discount: 0,
        total: 0,
      };
      if (s.createdAt < r.first) r.first = s.createdAt;
      if (s.createdAt > r.last) r.last = s.createdAt;
      r.days.add(dayKey(s.createdAt));
      r.bills += 1;
      r.units += s.lines.reduce((n, l) => n + l.qty, 0);
      r.discount += s.discountAmount;
      r.total += s.total;
      if (s.paymentMode === "UPI") r.upi += s.total;
      else r.cash += s.total;
      by.set(name, r);
    }
    // Stalls in the list with no bills yet still get a row (of zeros).
    for (const st of stalls)
      if (!by.has(st.name)) {
        const when = `${st.from ?? "1970-01-01"}T00:00:00.000Z`;
        by.set(st.name, {
          name: st.name,
          first: when,
          last: when,
          planned: st.from ? { from: st.from, to: st.to } : undefined,
          days: new Set<string>(),
          bills: 0,
          units: 0,
          upi: 0,
          cash: 0,
          discount: 0,
          total: 0,
        });
      }
    return [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
  }, [sales, stalls]);

  /** Counted items with what is left and what sold in the current list. */
  const stockRows = useMemo(() => {
    if (!catalog || !stock) return [];
    const sold = new Map<string, number>();
    for (const s of shown)
      for (const l of s.lines)
        if (l.itemId) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.qty);
    return catalog.categories
      .flatMap((c) =>
        c.items
          .filter((i) => stock[i.id] !== undefined)
          .map((i) => ({
            id: i.id,
            name: i.name,
            category: c.title,
            left: stock[i.id],
            sold: sold.get(i.id) ?? 0,
          })),
      )
      .sort((a, b) => a.left - b.left || a.name.localeCompare(b.name));
  }, [catalog, stock, shown]);
  const reviewMap = useMemo(
    () => new Map((reviews ?? []).map((r) => [r.saleId, r])),
    [reviews],
  );
  const statusMap = useMemo(
    () => new Map(reviewStatuses.map((x) => [x.saleId, x])),
    [reviewStatuses],
  );
  /** Bills in the current list with no review yet, newest first. */
  const missingReviews = useMemo(
    () => shown.filter((x) => !reviewMap.has(x.id)),
    [shown, reviewMap],
  );
  const [reviewMode, setReviewMode] = useState<"written" | "missing">(
    "written",
  );
  const shownReviews = useMemo(
    () =>
      (reviews ?? []).filter(
        (r) =>
          (range === "all" || dayKey(r.createdAt) === todayKey()) &&
          (stallFilter === "all" || r.stallName === stallFilter),
      ),
    [reviews, range, stallFilter],
  );
  const needAttention = stockRows.filter((r) => r.left <= 3).length;

  /** One row per day in the list, newest first, for the books. */
  const days = useMemo(() => {
    const by = new Map<
      string,
      {
        key: string;
        label: string;
        bills: number;
        upi: number;
        cash: number;
        discount: number;
        total: number;
      }
    >();
    for (const s of shown) {
      const key = dayKey(s.createdAt);
      const d = by.get(key) ?? {
        key,
        label: prettyDate(s.createdAt),
        bills: 0,
        upi: 0,
        cash: 0,
        discount: 0,
        total: 0,
      };
      d.bills += 1;
      d.total += s.total;
      d.discount += s.discountAmount;
      if (s.paymentMode === "UPI") d.upi += s.total;
      else d.cash += s.total;
      by.set(key, d);
    }
    return [...by.values()].sort((a, b) => b.key.localeCompare(a.key));
  }, [shown]);

  /** The bills, newest first, grouped under their day. */
  const billGroups = useMemo(() => {
    const out: { key: string; at: string; bills: Sale[]; total: number }[] = [];
    for (const s of shown) {
      const key = dayKey(s.createdAt);
      const last = out[out.length - 1];
      if (last && last.key === key) {
        last.bills.push(s);
        last.total += s.total;
      } else out.push({ key, at: s.createdAt, bills: [s], total: s.total });
    }
    return out;
  }, [shown]);

  const empty = (text: string) => (
    <p className="text-ink/50 py-12 text-center text-sm">{text}</p>
  );
  const list = "divide-maroon/10 border-maroon/15 divide-y border bg-white/50";

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-5xl space-y-4 pb-8">
        <PageHeader title="Sales" note="Every bill, from every stall">
          {/* The ways to take the bills out: quiet, so they never compete with them. */}
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setExporting(true)}
              disabled={shown.length === 0}
              className={ghost}
            >
              Print / PDF
            </button>
            <button onClick={() => setVerifying(true)} className={ghost}>
              Verify receipt
            </button>
            <button
              onClick={() => {
                download(
                  `JaipuriTrunk-bills-${todayKey()}.csv`,
                  salesToCsv(shown),
                );
                toast.success("CSV downloaded.");
              }}
              disabled={shown.length === 0}
              className={ghost}
            >
              Bills CSV
            </button>
            <button
              onClick={() => {
                download(
                  `JaipuriTrunk-items-sold-${todayKey()}.csv`,
                  itemsToCsv(shown),
                );
                toast.success("CSV downloaded.");
              }}
              disabled={shown.length === 0}
              className={ghost}
            >
              Items CSV
            </button>
          </div>
        </PageHeader>

        <FilterBar filter={filter} />

        {/* The headline: what came in, and how it was paid. */}
        <section className="stagger border-maroon/15 grid gap-px overflow-hidden border bg-white/50 md:grid-cols-[1.5fr_1fr]">
          <div className="p-5 md:p-7">
            <div className="text-olive/80 text-[11px] tracking-[0.24em] uppercase">
              Takings
            </div>
            <div className="font-display text-maroon num mt-2 text-[clamp(2.6rem,6.5vw,4.6rem)] leading-none tracking-[-0.02em]">
              <CountMoney value={stats.revenue} />
            </div>
            <div className="text-ink/55 mt-2 text-sm">
              {stats.count} {stats.count === 1 ? "bill" : "bills"} ·{" "}
              {stats.units} {stats.units === 1 ? "piece" : "pieces"} handed over
            </div>
            {/* UPI against cash, drawn to scale. */}
            <div
              className="bg-maroon/10 mt-6 flex h-2 w-full overflow-hidden"
              role="img"
              aria-label={`Paid by UPI ${shareText(stats.upi, stats.revenue)}, by cash ${shareText(stats.cash, stats.revenue)}`}
            >
              <div
                className="bar-grow bg-maroon"
                style={{
                  width: `${stats.revenue ? (stats.upi / stats.revenue) * 100 : 0}%`,
                }}
              />
              <div
                className="bar-grow bg-sage"
                style={{
                  width: `${stats.revenue ? (stats.cash / stats.revenue) * 100 : 0}%`,
                  animationDelay: "120ms",
                }}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <span className="flex items-center gap-2">
                <i className="bg-maroon size-2.5 rounded-full" />
                <span className="text-ink/60">UPI</span>
                <b className="num font-semibold">
                  <Amount n={stats.upi} />
                </b>
                <span className="text-ink/45">
                  {shareText(stats.upi, stats.revenue)}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <i className="bg-sage size-2.5 rounded-full" />
                <span className="text-ink/60">Cash</span>
                <b className="num font-semibold">
                  <Amount n={stats.cash} />
                </b>
                <span className="text-ink/45">
                  {shareText(stats.cash, stats.revenue)} · in the box
                </span>
              </span>
            </div>
          </div>
          <dl className="divide-maroon/10 divide-y md:divide-y">
            {[
              ["Average bill", <CountMoney key="a" value={stats.average} />],
              [
                "Offers given",
                stats.offers > 0 ? (
                  <span key="o" className="text-loss">
                    −<CountMoney value={stats.offers} />
                  </span>
                ) : (
                  <span key="o" className="text-ink/30">
                    —
                  </span>
                ),
                stats.offerBills === 0
                  ? "no offers"
                  : `${stats.offerBills} of ${stats.count} bills · ${shareText(stats.offers, stats.gross)} of sales`,
              ],
              [
                "Items sold",
                <span key="u">{stats.units}</span>,
                "pieces handed over",
              ],
            ].map(([label, value, note]) => (
              <div
                key={label as string}
                className="flex items-baseline justify-between gap-4 px-5 py-4 md:px-7"
              >
                <div>
                  <dt className="text-olive/80 text-[11px] tracking-[0.24em] uppercase">
                    {label}
                  </dt>
                  {note && <p className="text-ink/45 mt-1 text-xs">{note}</p>}
                </div>
                <dd className="font-display text-maroon num text-2xl">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <ProfitCards
          shown={shown}
          sales={sales}
          stalls={stalls}
          catalog={catalog}
          focus={stallFilter !== "all" ? stallFilter : currentStall}
        />

        <div className="border-maroon/15 flex flex-wrap gap-x-1 border-b">
          <button
            onClick={() => setView("log")}
            className={tab(view === "log")}
          >
            Bills
          </button>
          <button
            onClick={() => setView("sold")}
            className={tab(view === "sold")}
          >
            What sold
          </button>
          <button
            onClick={() => setView("stock")}
            className={tab(view === "stock")}
          >
            Stock
            {needAttention > 0 && (
              <span className="ml-2 bg-amber-400 px-1.5 text-xs font-semibold text-amber-950">
                {needAttention} low
              </span>
            )}
          </button>
          <button
            onClick={() => setView("reviews")}
            className={tab(view === "reviews")}
          >
            Reviews
            {shownReviews.length > 0 && (
              <span className="text-ink/50 ml-1">({shownReviews.length})</span>
            )}
          </button>
          <button
            onClick={() => setView("stalls")}
            className={tab(view === "stalls")}
          >
            By stall
          </button>
          <button
            onClick={() => setView("days")}
            className={tab(view === "days")}
          >
            By day
          </button>
          <button
            onClick={() => setView("people")}
            className={tab(view === "people")}
          >
            Customers to message ({people.length})
          </button>
          <button
            onClick={() => setView("cancelled")}
            className={tab(view === "cancelled")}
          >
            Cancelled
            {cancelled.length > 0 && (
              <span key={cancelled.length} className="reg-bump ml-1 opacity-70">
                ({cancelled.length})
              </span>
            )}
          </button>
        </div>

        <div key={view} className="page-in space-y-4">
          {view === "cancelled" &&
            (cancelled.length === 0 ? (
              empty("No cancelled bills. Open a bill to cancel it.")
            ) : (
              <>
                <p className="text-ink/60 text-sm">
                  {cancelled.length} cancelled bill
                  {cancelled.length === 1 ? "" : "s"}, worth{" "}
                  <b className="num">
                    {inr(cancelled.reduce((n, s) => n + s.total, 0))}
                  </b>
                  . They are not counted in takings or analysis, and their
                  pieces went back into stock. Tap one to see it or restore it.
                </p>
                <ul className={list}>
                  {cancelled.map((s) => (
                    <li key={s.id}>
                      <button
                        onClick={() => onOpen(s)}
                        className="hover:bg-petal/60 flex min-h-16 w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left sm:flex-nowrap"
                      >
                        <div className="w-full shrink-0 sm:w-52">
                          <div className="strike-draw text-sm font-semibold">
                            {s.invoiceNo}
                          </div>
                          <div className="text-ink/45 text-xs">
                            Sold {prettyDate(s.createdAt)},{" "}
                            {prettyTime(s.createdAt)}
                            {s.stall ? ` · ${s.stall.name}` : ""}
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm">
                            {s.customerName || "Walk-in"}
                          </div>
                          <div className="text-loss truncate text-xs">
                            Cancelled {prettyDate(s.cancelledAt!)},{" "}
                            {prettyTime(s.cancelledAt!)}
                            {s.cancelReason ? ` · ${s.cancelReason}` : ""}
                          </div>
                          <div className="text-ink/50 truncate text-xs">
                            {s.lines
                              .map(
                                (l) =>
                                  `${l.name}${variantOf(l) ? ` (${variantOf(l)})` : ""} ×${l.qty}`,
                              )
                              .join(", ")}
                          </div>
                        </div>
                        <div className="num ml-auto w-24 shrink-0 text-right text-sm font-semibold">
                          {inr(s.total)}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ))}

          {view === "log" &&
            (shown.length === 0 ? (
              stallFilter !== "all" ? (
                <div className="py-12 text-center text-sm">
                  <p className="text-ink/60">
                    No bills at “{stallFilter}” yet
                    {range === "today" ? " today" : ""}.
                  </p>
                  <button
                    onClick={() => {
                      setStallFilter("all");
                      setRange("all");
                    }}
                    className="text-maroon mt-2 min-h-11 px-3 underline"
                  >
                    Show bills from every stall
                  </button>
                </div>
              ) : (
                empty(
                  range === "today"
                    ? "No sales yet today."
                    : "No sales recorded.",
                )
              )
            ) : (
              <>
                {billGroups.map((g) => (
                  <section key={g.key} className="mb-6 last:mb-0">
                    {/* Each day has its own heading, with what it came to. */}
                    <div className="bg-cream/95 border-maroon/15 sticky top-0 z-10 flex items-baseline justify-between gap-4 border-b py-2.5 backdrop-blur-sm">
                      <h3 className="font-display text-maroon text-lg">
                        {g.key === todayKey() ? "Today" : prettyDay(g.at)}
                        {g.key === todayKey() && (
                          <span className="text-ink/45 ml-2 text-sm">
                            {prettyDay(g.at)}
                          </span>
                        )}
                      </h3>
                      <span className="text-ink/55 num text-sm">
                        {g.bills.length}{" "}
                        {g.bills.length === 1 ? "bill" : "bills"} ·{" "}
                        <b className="text-maroon font-semibold">
                          {inr(g.total)}
                        </b>
                      </span>
                    </div>
                    <ul>
                      {g.bills.map((s, i) => (
                        <li
                          key={s.id}
                          className="reg-rise border-maroon/10 border-b"
                          style={
                            { "--i": Math.min(i, 12) } as React.CSSProperties
                          }
                        >
                          <button
                            onClick={() => onOpen(s)}
                            className="group relative flex min-h-[4.5rem] w-full flex-wrap items-center gap-x-5 gap-y-1 px-1 py-3.5 text-left transition-colors hover:bg-petal/50 sm:flex-nowrap sm:px-3"
                          >
                            {/* A marigold bar draws down the edge of the row under the pointer. */}
                            <span
                              aria-hidden="true"
                              className="bg-sage absolute inset-y-0 left-0 w-0.5 origin-top scale-y-0 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-y-100"
                            />
                            <div className="w-16 shrink-0">
                              <div className="num text-ink/85 text-sm font-medium">
                                {prettyTime(s.createdAt)}
                              </div>
                              <div
                                className={`mt-1 inline-block border px-1.5 py-0.5 text-[10px] leading-none tracking-[0.16em] uppercase ${
                                  s.paymentMode === "UPI"
                                    ? "border-maroon/30 text-maroon"
                                    : "border-olive/40 text-olive"
                                }`}
                              >
                                {s.paymentMode}
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[0.95rem]">
                                <span className="font-medium">
                                  {s.customerName || "Walk-in"}
                                </span>
                                <ReviewBadge
                                  state={reviewState(s, reviewMap, statusMap)}
                                />
                                {s.customerPhone && (
                                  <span className="text-ink/45">
                                    {" "}
                                    · {s.customerPhone}
                                  </span>
                                )}
                              </div>
                              <div className="text-ink/55 truncate text-xs">
                                {s.lines
                                  .map(
                                    (l) =>
                                      `${l.name}${variantOf(l) ? ` (${variantOf(l)})` : ""} ×${l.qty}`,
                                  )
                                  .join(", ")}
                              </div>
                              <div className="text-ink/40 mt-0.5 text-[11px] tracking-[0.1em]">
                                {s.invoiceNo}
                                {s.stall ? ` · ${s.stall.name}` : ""}
                              </div>
                            </div>
                            <div className="ml-auto shrink-0 text-right sm:ml-0">
                              <div className="font-display text-maroon num text-xl leading-tight">
                                {inr(s.total)}
                              </div>
                              {/* What was knocked off this bill, and how. */}
                              {s.discountAmount > 0 && (
                                <div className="num text-loss text-xs">
                                  −{inr(s.discountAmount)} ·{" "}
                                  {offerLabel(s.discount)}
                                </div>
                              )}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            ))}

          {view === "sold" &&
            (sold.length === 0 ? (
              empty(
                range === "today"
                  ? "Nothing sold yet today."
                  : "Nothing sold yet.",
              )
            ) : (
              <>
                <ul className="space-y-3">
                  {sold.map((item) => (
                    <li
                      key={item.name}
                      className="border-maroon/15 border bg-white/50"
                    >
                      <div className="flex items-baseline justify-between gap-3 px-4 pt-3">
                        <div className="font-display text-ink text-lg">
                          {item.name}
                        </div>
                        <div className="text-right">
                          <span className="text-maroon text-lg font-semibold">
                            {item.units}
                          </span>
                          <span className="text-ink/50 text-sm">
                            {" "}
                            sold · {inr(item.revenue)}
                          </span>
                        </div>
                      </div>
                      <table className="mt-2 w-full text-sm">
                        <thead>
                          <tr className="text-olive/70 text-xs tracking-[0.14em] uppercase">
                            <th className="px-4 py-1 text-left font-normal">
                              Size · colour
                            </th>
                            <th className="px-2 py-1 text-right font-normal">
                              Qty
                            </th>
                            <th className="px-2 py-1 text-right font-normal">
                              Price
                            </th>
                            <th className="px-4 py-1 text-right font-normal">
                              Total
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-maroon/10 divide-y">
                          {item.variants.map((v) => (
                            <tr key={`${v.label}|${v.price}`}>
                              <td className="px-4 py-2">
                                {v.label || (
                                  <span className="text-ink/40">—</span>
                                )}
                              </td>
                              <td className="px-2 py-2 text-right font-semibold">
                                {v.qty}
                              </td>
                              <td className="px-2 py-2 text-right">
                                {inr(v.price)}
                              </td>
                              <td className="px-4 py-2 text-right">
                                {inr(v.price * v.qty)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </li>
                  ))}
                </ul>
                <p className="text-ink/45 text-xs">
                  Item totals are before any bill discount, so together they can
                  run a little above Takings.
                </p>
              </>
            ))}

          {view === "stock" &&
            (stockRows.length === 0 ? (
              empty(
                "No items are being counted yet. Type a stock number next to an item on the Items tab.",
              )
            ) : (
              <>
                <div className="border-maroon/15 overflow-x-auto border bg-white/50">
                  <table className="w-full min-w-[34rem] text-left text-sm">
                    <thead className="text-olive/80 border-maroon/15 border-b text-xs tracking-[0.14em] uppercase">
                      <tr>
                        <th className="px-4 py-3 font-normal">Item</th>
                        <th className="px-4 py-3 font-normal">Category</th>
                        <th className="px-4 py-3 text-right font-normal">
                          In stock
                        </th>
                        <th className="px-4 py-3 text-right font-normal">
                          Sold (this list)
                        </th>
                        <th className="px-4 py-3 font-normal">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-maroon/10 divide-y">
                      {stockRows.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3 font-semibold">{r.name}</td>
                          <td className="text-ink/60 px-4 py-3">
                            {r.category}
                          </td>
                          <td className="px-4 py-3 text-right">{r.left}</td>
                          <td className="px-4 py-3 text-right">{r.sold}</td>
                          <td className="px-4 py-3">
                            <StockBadge left={r.left} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-ink/50 text-xs">
                  {stockRows.length} counted item
                  {stockRows.length === 1 ? "" : "s"}, lowest stock first.
                  “Sold” follows the Today / stall filter above and counts bills
                  made since stock tracking began. Change a number on the Items
                  tab.
                </p>
              </>
            ))}

          {view === "reviews" && (
            <>
              {/* Who has written one: out of the bills in this list. */}
              <div className="border-maroon/15 flex flex-wrap items-center gap-x-6 gap-y-1 border bg-white/50 p-4">
                <div>
                  <span className="font-display text-maroon text-3xl">
                    {shown.length - missingReviews.length}
                  </span>
                  <span className="text-ink/50 text-sm">
                    {" "}
                    of {shown.length} bills reviewed
                  </span>
                </div>
                {shown.length > 0 && (
                  <div className="text-ink/60 text-sm">
                    {Math.round(
                      ((shown.length - missingReviews.length) / shown.length) *
                        100,
                    )}
                    % ·{" "}
                    {shownReviews.length > 0 &&
                      `average ${(shownReviews.reduce((n, r) => n + r.rating, 0) / shownReviews.length).toFixed(1)} / 5 · `}
                    {shownReviews.filter((r) => r.showPublic).length} OK to show
                    publicly
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setReviewMode("written")}
                  className={tab(reviewMode === "written")}
                >
                  Written ({shownReviews.length})
                </button>
                <button
                  onClick={() => setReviewMode("missing")}
                  className={tab(reviewMode === "missing")}
                >
                  Not reviewed ({missingReviews.length})
                </button>
              </div>

              {reviewMode === "written" &&
                (shownReviews.length === 0 ? (
                  empty(
                    reviews === null
                      ? "Reviews aren’t available yet."
                      : "No reviews in this list yet. Customers are asked when they open their bill.",
                  )
                ) : (
                  <ul className={list}>
                    {shownReviews.map((r) => (
                      <li key={r.saleId} className="space-y-1 px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Stars n={r.rating} />
                          {r.showPublic && (
                            <span className="bg-emerald-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                              OK to show
                            </span>
                          )}
                        </div>
                        {r.comment && (
                          <p className="text-sm whitespace-pre-wrap">
                            {r.comment}
                          </p>
                        )}
                        <p className="text-ink/50 text-xs">
                          {r.firstName || "Customer"} · {r.invoiceNo}
                          {r.stallName ? ` · ${r.stallName}` : ""} ·{" "}
                          {prettyDate(r.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                ))}

              {/* The people to follow up with: who skipped, who was nudged, who
                hasn't been asked, each with a one-tap WhatsApp. */}
              {reviewMode === "missing" &&
                (missingReviews.length === 0 ? (
                  empty("Everyone in this list has reviewed. Lovely.")
                ) : (
                  <ul className={list}>
                    {missingReviews.map((x) => {
                      const state = reviewState(x, reviewMap, statusMap);
                      return (
                        <li
                          key={x.id}
                          className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm">
                              {x.customerName || "Walk-in"}
                              <span className="text-ink/45">
                                {" "}
                                · {x.customerPhone || "no number"}
                              </span>
                            </div>
                            <div className="text-ink/50 text-xs">
                              {x.invoiceNo} ·{" "}
                              <span
                                className={
                                  state.kind === "skipped"
                                    ? "font-semibold text-amber-700"
                                    : ""
                                }
                              >
                                {describe(state, prettyDate)}
                              </span>
                            </div>
                          </div>
                          {x.customerPhone && x.reviewPath ? (
                            <a
                              href={waLink(
                                x.customerPhone,
                                reviewText(
                                  x,
                                  `${receiptBase()}${x.reviewPath}`,
                                  templates,
                                ),
                              )}
                              onClick={() => {
                                // Note that they were asked, so this list stays honest.
                                void fetch("/api/review-request", {
                                  method: "POST",
                                  headers: {
                                    "content-type": "application/json",
                                  },
                                  body: JSON.stringify({ saleId: x.id }),
                                  keepalive: true,
                                })
                                  .then(() => onReviewAsked())
                                  .catch(() => {});
                              }}
                              className="border-olive/40 text-olive hover:bg-olive/10 inline-flex min-h-11 items-center border px-4 text-sm"
                            >
                              {state.kind === "requested"
                                ? "Ask again"
                                : "Ask on WhatsApp"}
                            </a>
                          ) : (
                            <span className="text-ink/40 text-xs">
                              No number to message
                            </span>
                          )}
                          {/* A wrong number is the usual reason nothing arrives. */}
                          <button
                            onClick={() => onEditPhone(x)}
                            className="text-maroon min-h-11 px-2 text-sm underline"
                          >
                            {x.customerPhone ? "Edit number" : "Add number"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ))}
            </>
          )}

          {view === "stalls" &&
            (stallRows.length === 0 ? (
              empty("No bills yet.")
            ) : (
              <>
                <div className="border-maroon/15 overflow-x-auto border bg-white/50">
                  <table className="w-full min-w-[46rem] text-left text-sm">
                    <thead className="text-olive/80 border-maroon/15 border-b text-xs tracking-[0.14em] uppercase">
                      <tr>
                        <th className="sticky left-0 z-10 bg-[var(--c-sticky)] px-4 py-3 font-normal">
                          Stall
                        </th>
                        <th className="px-4 py-3 font-normal">Dates</th>
                        <th className="num px-4 py-3 text-right font-normal">
                          Bills
                        </th>
                        <th className="num px-4 py-3 text-right font-normal">
                          Items
                        </th>
                        <th className="num px-4 py-3 text-right font-normal">
                          UPI
                        </th>
                        <th className="num px-4 py-3 text-right font-normal">
                          Cash
                        </th>
                        <th className="num px-4 py-3 text-right font-normal">
                          Discounts
                        </th>
                        <th className="num px-4 py-3 text-right font-normal">
                          Takings
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-maroon/10 divide-y">
                      {stallRows.map((r) => (
                        <tr
                          key={r.name || "none"}
                          onClick={() => {
                            // Open that stall's own bills.
                            setStallFilter(r.name || "all");
                            setRange("all");
                            setView("log");
                          }}
                          className="hover:bg-petal/60 cursor-pointer"
                        >
                          <td className="sticky left-0 z-10 bg-[var(--c-sticky)] px-4 py-3">
                            <span className="font-semibold">
                              {r.name || "No stall"}
                            </span>
                            {r.name && r.name === currentStall && (
                              <span className="ml-2 bg-emerald-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                                Current
                              </span>
                            )}
                          </td>
                          <td className="text-ink/70 px-4 py-3">
                            {r.planned?.from
                              ? prettyRange(r.planned.from, r.planned.to)
                              : `${prettyDate(r.first)}${
                                  dayKey(r.first) !== dayKey(r.last)
                                    ? ` – ${prettyDate(r.last)}`
                                    : ""
                                }`}
                            <span className="text-ink/45 block text-xs">
                              {r.bills === 0
                                ? "no bills yet"
                                : `${r.days.size} day${r.days.size === 1 ? "" : "s"}`}
                            </span>
                          </td>
                          <td className="num px-4 py-3 text-right">
                            {r.bills}
                          </td>
                          <td className="num px-4 py-3 text-right">
                            {r.units}
                          </td>
                          <td className="num px-4 py-3 text-right">
                            <Money n={r.upi} />
                          </td>
                          <td className="num px-4 py-3 text-right">
                            <Money n={r.cash} />
                          </td>
                          <td className="num px-4 py-3 text-right">
                            <Offer n={r.discount} />
                          </td>
                          <td className="text-maroon num px-4 py-3 text-right font-semibold">
                            {inr(r.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-maroon/30 border-t-2 font-semibold">
                      <tr>
                        <td className="px-4 py-3" colSpan={2}>
                          All stalls
                        </td>
                        <td className="num px-4 py-3 text-right">
                          {stallRows.reduce((n, r) => n + r.bills, 0)}
                        </td>
                        <td className="num px-4 py-3 text-right">
                          {stallRows.reduce((n, r) => n + r.units, 0)}
                        </td>
                        <td className="num px-4 py-3 text-right">
                          <Money n={stallRows.reduce((n, r) => n + r.upi, 0)} />
                        </td>
                        <td className="num px-4 py-3 text-right">
                          <Money
                            n={stallRows.reduce((n, r) => n + r.cash, 0)}
                          />
                        </td>
                        <td className="num px-4 py-3 text-right">
                          <Offer
                            n={stallRows.reduce((n, r) => n + r.discount, 0)}
                          />
                        </td>
                        <td className="text-maroon num px-4 py-3 text-right">
                          {inr(stallRows.reduce((n, r) => n + r.total, 0))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="text-ink/50 text-xs">
                  Every bill, whatever the Today / All filter says. Tap a stall
                  to open its bills. Item counts are pieces sold.
                </p>
              </>
            ))}

          {view === "days" &&
            (days.length === 0 ? (
              empty("No bills in this list.")
            ) : (
              <div className="border-maroon/15 overflow-x-auto border bg-white/50">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="text-olive/80 border-maroon/15 border-b text-xs tracking-[0.14em] uppercase">
                    <tr>
                      <th className="sticky left-0 z-10 bg-[var(--c-sticky)] px-4 py-3 font-normal">
                        Day
                      </th>
                      <th className="num px-4 py-3 text-right font-normal">
                        Bills
                      </th>
                      <th className="num px-4 py-3 text-right font-normal">
                        UPI
                      </th>
                      <th className="num px-4 py-3 text-right font-normal">
                        Cash
                      </th>
                      <th className="num px-4 py-3 text-right font-normal">
                        Discounts
                      </th>
                      <th className="num px-4 py-3 text-right font-normal">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-maroon/10 divide-y">
                    {days.map((d) => (
                      <tr key={d.key}>
                        <td className="sticky left-0 z-10 bg-[var(--c-sticky)] px-4 py-3">
                          {d.label}
                        </td>
                        <td className="num px-4 py-3 text-right">{d.bills}</td>
                        <td className="num px-4 py-3 text-right">
                          <Money n={d.upi} />
                        </td>
                        <td className="num px-4 py-3 text-right">
                          <Money n={d.cash} />
                        </td>
                        <td className="num px-4 py-3 text-right">
                          <Offer n={d.discount} />
                        </td>
                        <td className="text-maroon num px-4 py-3 text-right font-semibold">
                          {inr(d.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-maroon/30 border-t-2 font-semibold">
                    <tr>
                      <td className="px-4 py-3">All days</td>
                      <td className="num px-4 py-3 text-right">
                        {stats.count}
                      </td>
                      <td className="num px-4 py-3 text-right">
                        <Money n={stats.upi} />
                      </td>
                      <td className="num px-4 py-3 text-right">
                        <Money n={stats.cash} />
                      </td>
                      <td className="num px-4 py-3 text-right">
                        <Offer n={days.reduce((n, d) => n + d.discount, 0)} />
                      </td>
                      <td className="text-maroon num px-4 py-3 text-right">
                        {inr(stats.revenue)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ))}

          {view === "people" &&
            (people.length === 0 ? (
              empty(
                "Nobody yet. A customer appears here when you take their number and tick “happy to hear about our launch”.",
              )
            ) : (
              <ul className={list}>
                {people.map((p) => (
                  <li
                    key={p.customerPhone}
                    className="flex min-h-16 items-center gap-4 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">
                        {p.customerName || "No name"}
                      </div>
                      <div className="text-ink/50 text-xs">
                        {p.customerPhone} · last bought{" "}
                        {prettyDate(p.createdAt)}
                      </div>
                    </div>
                    <a
                      href={waLink(
                        p.customerPhone,
                        followUpText(p.customerName, templates),
                      )}
                      className="border-olive/40 text-olive hover:bg-olive/10 inline-flex min-h-11 items-center border px-4 text-sm"
                    >
                      WhatsApp
                    </a>
                  </li>
                ))}
              </ul>
            ))}
        </div>
      </div>
      {verifying && <VerifyBill onClose={() => setVerifying(false)} />}
      {exporting && (
        <ExportBills
          sales={shown}
          label={
            stallFilter !== "all"
              ? stallFilter
              : range === "today"
                ? "Today"
                : "All sales"
          }
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}

/** Filled stars out of five, for a review's rating. */
function Stars({ n }: { n: number }) {
  return (
    <span
      aria-label={`${n} out of 5 stars`}
      className="tracking-wider text-[#f49b49]"
    >
      {"★".repeat(n)}
      <span className="text-ink/20">{"★".repeat(5 - n)}</span>
    </span>
  );
}

/** A small tag on a bill: reviewed, skipped, or the link was sent. Quiet otherwise. */
function ReviewBadge({ state }: { state: ReturnType<typeof reviewState> }) {
  if (state.kind === "reviewed")
    return (
      <span className="ml-2 bg-emerald-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
        ★ {state.rating}
      </span>
    );
  if (state.kind === "skipped")
    return (
      <span className="ml-2 bg-amber-400 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950">
        Skipped review
      </span>
    );
  if (state.kind === "requested")
    return (
      <span className="ml-2 bg-sky-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
        Review link sent
      </span>
    );
  return null;
}

/** How an offer was given, for the Bills list. */
function offerLabel(d: Sale["discount"]): string {
  switch (d.kind) {
    case "pct":
      return `${d.value}% off`;
    case "flat":
      return "Flat amount off";
    case "round10":
      return "Rounded to ₹10";
    default:
      return "";
  }
}
