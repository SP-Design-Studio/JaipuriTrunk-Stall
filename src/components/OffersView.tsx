"use client";

import SectionHeading from "./SectionHeading";
import CountMoney from "./CountMoney";
import { useMemo } from "react";
import type { Catalog } from "@/lib/catalog";
import { inr } from "@/lib/money";
import {
  MIN_BILLS,
  byKind,
  byProduct,
  overall,
  type Verdict,
} from "@/lib/offerEffect";
import type { Sale } from "@/lib/types";
import { Delta } from "./figures";

const VERDICTS: Record<Verdict, { label: string; tone: string; hint: string }> =
  {
    paid: {
      label: "Paid off",
      tone: "bg-gain/15 text-gain",
      hint: "More money per bill with an offer, even after the discount",
    },
    lifted: {
      label: "More pieces, less money",
      tone: "bg-amber-400/25 text-amber-900",
      hint: "People bought more, but not enough to cover the discount",
    },
    cut: {
      label: "Just cut the price",
      tone: "bg-loss/15 text-loss",
      hint: "No extra pieces, and less money per bill",
    },
    few: {
      label: "Too few bills",
      tone: "bg-ink/10 text-ink/55",
      hint: `Needs at least ${MIN_BILLS} bills with and without an offer`,
    },
  };

const one = (n: number) => (Math.round(n * 10) / 10).toString();

function Chip({ v }: { v: Verdict }) {
  const x = VERDICTS[v];
  return (
    <span
      title={x.hint}
      className={`inline-block px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${x.tone}`}
    >
      {x.label}
    </span>
  );
}

/**
 * Did offers actually help? Bills that had an offer against bills that did not,
 * overall, by kind of offer, and product by product. These are bills as they
 * happened, not an experiment: an offer may be given to people already buying
 * more, so a result is a hint about the pattern.
 */
export default function OffersView({
  sales,
  catalog,
}: {
  sales: Sale[];
  catalog: Catalog | null;
}) {
  const all = useMemo(() => overall(sales), [sales]);
  const kinds = useMemo(() => byKind(sales), [sales]);
  const products = useMemo(() => byProduct(sales, catalog), [sales, catalog]);

  if (sales.length === 0)
    return (
      <p className="text-ink/50 py-12 text-center text-sm">
        No bills in this list to analyse.
      </p>
    );
  if (all.offer.bills === 0)
    return (
      <p className="text-ink/50 py-12 text-center text-sm">
        No offers were given in this list, so there is nothing to compare.
      </p>
    );

  const th = "px-3 py-2 font-normal";
  const num = "num px-3 py-2.5 text-right whitespace-nowrap";
  const head =
    "text-olive/80 border-maroon/15 border-b text-[11px] tracking-[0.14em] uppercase";
  const box = "border-maroon/15 overflow-x-auto border bg-white/50";
  const compare = [
    ["Bills", all.plain.bills, all.offer.bills, String, "up"],
    ["Pieces per bill", all.plain.basket, all.offer.basket, one, "up"],
    [
      "Average bill",
      all.plain.average,
      all.offer.average,
      (n: number) => inr(Math.round(n)),
      "up",
    ],
    [
      "Money per piece",
      all.plain.perPiece,
      all.offer.perPiece,
      (n: number) => inr(Math.round(n)),
      "up",
    ],
  ] as const;

  const sentence = {
    paid: "Bills with an offer brought in more money than bills without, even after the discount, so the offers look like they paid for themselves.",
    lifted:
      "People bought more pieces when there was an offer, but not enough to make up for the discount.",
    cut: "Offers did not lift the number of pieces, and bills with one brought in less. They mostly cut the price.",
    few: `There are not enough bills yet (at least ${MIN_BILLS} with and without an offer) to say.`,
  }[all.verdict];

  return (
    <div className="space-y-5">
      {/* The verdict: what the offers cost, and whether they paid for themselves. */}
      <section className="stagger border-maroon/15 overflow-hidden border bg-white/50">
        <div className="p-5 md:p-7">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-olive/80 text-[11px] font-medium tracking-[0.24em] uppercase">
              Offers given away
            </span>
            <Chip v={all.verdict} />
          </div>
          <div className="font-display text-loss num mt-2 text-[clamp(2.4rem,6vw,4rem)] leading-none tracking-[-0.02em]">
            −<CountMoney value={all.given} />
          </div>
          <p className="text-ink/55 mt-2 text-sm">
            across {all.offer.bills} of {sales.length} bills
          </p>
          <p className="mt-4 max-w-2xl text-[0.95rem] leading-relaxed">
            {sentence}
          </p>
        </div>
        {/* Bills without an offer against bills with one, figure by figure. */}
        <div className="grid grid-cols-2 md:grid-cols-4">
          {compare.map(([label, plain, offer, show]) => (
            <div
              key={label}
              className="border-maroon/10 border-t p-4 even:border-l md:border-l md:first:border-l-0 md:px-5"
            >
              <div className="text-olive/80 text-[11px] tracking-[0.2em] uppercase">
                {label}
              </div>
              <div className="num mt-2 flex items-baseline gap-2">
                <span className="text-ink/45 text-sm">{show(plain)}</span>
                <span className="text-ink/30 text-xs">→</span>
                <span className="font-display text-maroon text-xl">
                  {show(offer)}
                </span>
              </div>
              <div className="mt-1 text-xs">
                {label === "Bills" ? (
                  <span className="text-ink/40">no offer → with offer</span>
                ) : (
                  <Delta from={plain} to={offer} />
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <SectionHeading>By kind of offer</SectionHeading>
        <div className={box}>
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className={head}>
              <tr>
                <th className={th}>Offer</th>
                <th className={`${th} text-right`}>Bills</th>
                <th className={`${th} text-right`}>Given away</th>
                <th className={`${th} text-right`}>Off the price</th>
                <th className={`${th} text-right`}>Pieces per bill</th>
                <th className={`${th} text-right`}>Average bill</th>
              </tr>
            </thead>
            <tbody className="divide-maroon/10 divide-y">
              {kinds.map((k) => (
                <tr key={k.name}>
                  <td className="px-3 py-2.5 font-semibold">{k.name}</td>
                  <td className={num}>{k.bills}</td>
                  <td className={`${num} text-loss`}>−{inr(k.given)}</td>
                  <td className={num}>{k.pctOff}%</td>
                  <td className={num}>{one(k.basket)}</td>
                  <td className={`${num} text-maroon font-semibold`}>
                    {inr(Math.round(k.average))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <SectionHeading>Product by product</SectionHeading>
        <div className={box}>
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className={head}>
              <tr>
                <th className={`${th} sticky left-0 z-10 bg-[var(--c-sticky)]`}>
                  Product
                </th>
                <th className={`${th} text-right`}>Bills</th>
                <th
                  className={`${th} text-right`}
                  title="Share of this product's bills that had an offer"
                >
                  With offer
                </th>
                <th className={`${th} text-right`}>Given away</th>
                <th
                  className={`${th} text-right`}
                  title="Offer as a share of the price before offers"
                >
                  Off price
                </th>
                <th
                  className={`${th} text-right`}
                  title="This product's pieces per bill: no offer → with an offer"
                >
                  Pieces / bill
                </th>
                <th
                  className={`${th} text-right`}
                  title="This product's money per bill after the offer: no offer → with an offer"
                >
                  Money / bill
                </th>
                <th className={th}>Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-maroon/10 divide-y">
              {products.map((p) => {
                const ok = p.verdict !== "few";
                const pc = (s: { bills: number; pieces: number }) =>
                  s.bills ? s.pieces / s.bills : 0;
                const mc = (s: { bills: number; money: number }) =>
                  s.bills ? s.money / s.bills : 0;
                return (
                  <tr key={p.key}>
                    <td className="sticky left-0 z-10 bg-[var(--c-sticky)] px-3 py-2.5 font-semibold">
                      {p.name}
                    </td>
                    <td className={num}>{p.bills}</td>
                    <td className={num}>
                      {p.offerShare}%{" "}
                      <span className="text-ink/40 text-xs">
                        ({p.offerBills})
                      </span>
                    </td>
                    <td
                      className={`${num} ${p.given > 0 ? "text-loss" : "text-ink/30"}`}
                    >
                      {p.given > 0 ? `−${inr(p.given)}` : "—"}
                    </td>
                    <td className={num}>
                      {p.given > 0 ? `${p.pctOff}%` : "—"}
                    </td>
                    <td className={num}>
                      {ok ? (
                        <>
                          {one(pc(p.without))} → {one(pc(p.withOffer))}
                        </>
                      ) : (
                        <span className="text-ink/30">—</span>
                      )}
                    </td>
                    <td className={num}>
                      {ok ? (
                        <>
                          {inr(Math.round(mc(p.without)))} →{" "}
                          <span
                            className={
                              mc(p.withOffer) >= mc(p.without)
                                ? "text-gain"
                                : "text-loss"
                            }
                          >
                            {inr(Math.round(mc(p.withOffer)))}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink/30">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Chip v={p.verdict} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-ink/50 text-xs">
          For each product this looks only at the bills it was on, and at its
          own pieces and money (after its share of the offer), so the rest of
          the basket does not blur it. “Paid off” means more money per bill with
          an offer than without. The most discounted products are first. These
          are bills as they happened, not a test: an offer may go to people who
          were already buying more, so treat a verdict as a hint. Needs at least{" "}
          {MIN_BILLS} bills with and without an offer.
        </p>
      </section>
    </div>
  );
}
