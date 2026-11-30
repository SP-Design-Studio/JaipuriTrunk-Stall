"use client";

import { useMemo, useRef, useState } from "react";
import { inr, inrCompact, shareText } from "@/lib/money";
import { CATEGORY_COLOURS, OTHER_COLOUR } from "./categoryColours";
import { useWidth } from "./charts";

/**
 * Price and volume: every product as a bubble. Across is its average price per piece,
 * up is the pieces sold, and the bubble's area is the money it earned. The colour is
 * its category, so a product can be found by family as well as by name.
 *
 * Built to answer "which bubble is which":
 *  - hover, tap or keyboard-focus a bubble and it lifts while the rest recede, with a
 *    callout of its exact figures (taps work on an iPad, where there is no hover);
 *  - the biggest bubbles are drawn first so a small one is never hidden under a large
 *    one, and each carries a ring in the card colour so overlaps stay readable;
 *  - the biggest earners are labelled directly, without labels landing on each other;
 *  - the legend isolates a category; the table view shows the same numbers as text.
 *
 * Colour follows the category, never its rank: the first three categories of the
 * catalogue take the three colours and the rest share a grey, in a fixed order, so
 * filtering never repaints a category.
 */

export type PVProduct = {
  key: string;
  name: string;
  category: string;
  net: number;
  gross: number;
  offer: number;
  pieces: number;
  klass: "A" | "B" | "C";
};

const SERIES = CATEGORY_COLOURS;
const OTHER = OTHER_COLOUR;
// Read from the theme, so the chart follows Light and Dark (see globals.css).
const SURFACE = "var(--c-surface)";
const INK = "var(--c-ink)";
const MUTED = "var(--c-muted)";
const HAIR = "var(--c-hair)";

const clip = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s;

/** Whole-number ticks: the pieces axis never says 2.5. */
function intTicks(max: number, want = 4) {
  const raw = Math.max(max, 1) / want;
  const step =
    [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => s >= raw) ?? 1000;
  const top = Math.ceil(Math.max(max, 1) / step) * step;
  return { step, top, ticks: top / step };
}

function priceTicks(max: number, want = 4) {
  const raw = Math.max(max, 1) / want;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const top = Math.ceil(Math.max(max, 1) / step) * step;
  return { step, top, ticks: Math.round(top / step) };
}

export function PriceVolumeChart({
  products,
  order,
}: {
  products: PVProduct[];
  /** Category names in catalogue order: the first three take the three colours. */
  order: string[];
}) {
  const [ref, width] = useWidth();
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<"chart" | "table">("chart");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [hoverGroup, setHoverGroup] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);

  const w = width || 320;
  const h = w >= 640 ? 380 : w >= 440 ? 330 : 300;
  const padL = 46,
    padR = 18,
    padT = 22,
    padB = 42;

  const pts = useMemo(
    () => products.map((p) => ({ ...p, avg: p.net / Math.max(p.pieces, 1) })),
    [products],
  );

  const slotOf = (cat: string) => {
    const i = order.indexOf(cat);
    return i >= 0 && i < SERIES.length ? i : -1;
  };
  const groupOf = (p: { category: string }) =>
    slotOf(p.category) >= 0 ? p.category : "Other";
  const colourOf = (p: { category: string }) =>
    SERIES[slotOf(p.category)] ?? OTHER;

  /** The legend: the coloured categories that have products, then "Other". */
  const legend = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of pts) {
      const g = slotOf(p.category) >= 0 ? p.category : "Other";
      count.set(g, (count.get(g) ?? 0) + 1);
    }
    const named = order
      .slice(0, SERIES.length)
      .filter((c) => count.has(c))
      .map((c) => ({
        name: c,
        label: c,
        colour: SERIES[order.indexOf(c)],
        n: count.get(c)!,
      }));
    // The grey group is called by its own name when it is just one category.
    const others = new Set(
      pts.filter((p) => slotOf(p.category) < 0).map((p) => p.category),
    );
    return count.has("Other")
      ? [
          ...named,
          {
            name: "Other",
            label: others.size === 1 ? [...others][0] : "Other",
            colour: OTHER,
            n: count.get("Other")!,
          },
        ]
      : named;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, order]);

  // The frame comes from every product, so isolating a category never rescales it.
  const maxX = priceTicks(Math.max(...pts.map((p) => p.avg), 1) * 1.1);
  const maxY = intTicks(Math.max(...pts.map((p) => p.pieces), 1) * 1.12);
  const maxNet = Math.max(...pts.map((p) => p.net), 1);
  const totalNet = pts.reduce((n, p) => n + p.net, 0);
  const totalPieces = pts.reduce((n, p) => n + p.pieces, 0);
  const avgPrice = totalPieces ? totalNet / totalPieces : 0;
  const avgPieces = pts.length ? totalPieces / pts.length : 0;

  const x = (v: number) => padL + (v / maxX.top) * (w - padL - padR);
  const y = (v: number) => h - padB - (v / maxY.top) * (h - padT - padB);
  // Bubbles scale with the plot, so a phone does not get the same pile-up as it would
  // from desktop-sized circles in a 300px box.
  const rMax = w >= 640 ? 22 : w >= 440 ? 18 : 13;
  const radius = (net: number) => 4 + rMax * Math.sqrt(net / maxNet);

  const visible = pts.filter((p) => !off.has(groupOf(p)));
  // Biggest first, so the small ones sit on top and stay visible.
  const drawOrder = [...visible].sort((a, b) => b.net - a.net);
  // A pinned bubble whose category has since been hidden no longer pins anything.
  const pinnedLive = pinned !== null && visible.some((p) => p.key === pinned);
  const active = pinnedLive ? pinned : hover;
  const lit = hoverGroup;
  const activePt = visible.find((p) => p.key === active) ?? null;

  /**
   * Direct labels for the biggest earners. A label is only placed where it touches
   * neither another label nor another bubble; if none of the four places around a
   * bubble is clear, that bubble goes unlabelled and its name is one hover away.
   */
  const labelled = useMemo(() => {
    // The reference-line labels and corner captions are obstacles too.
    const charW = 6.2;
    const placed: { l: number; r: number; t: number; b: number }[] = [
      {
        l: x(avgPrice) + 5,
        r:
          x(avgPrice) +
          5 +
          `average ${inr(Math.round(avgPrice))}`.length * charW,
        t: padT,
        b: padT + 14,
      },
      {
        l:
          w -
          padR -
          4 -
          `average ${Math.round(avgPieces)} pieces`.length * charW,
        r: w - padR - 4,
        t: y(avgPieces) - 16,
        b: y(avgPieces) - 2,
      },
      {
        l: padL + 6,
        r: padL + 6 + 12 * charW,
        t: h - padB - 19,
        b: h - padB - 5,
      },
      {
        l: w - padR - 6 - 13 * charW,
        r: w - padR - 6,
        t: h - padB - 19,
        b: h - padB - 5,
      },
      {
        l: padL + 6,
        r: padL + 6 + 15 * charW,
        t: padT + 1,
        b: padT + 15,
      },
      {
        l: w - padR - 6 - 16 * charW,
        r: w - padR - 6,
        t: padT + 1,
        b: padT + 15,
      },
    ];
    const out = new Map<
      string,
      { x: number; y: number; anchor: "start" | "middle" | "end" }
    >();
    const room = w >= 640 ? 9 : w >= 440 ? 6 : 4;
    const bubbles = visible.map((p) => ({
      key: p.key,
      cx: x(p.avg),
      cy: y(p.pieces),
      r: radius(p.net),
    }));
    const hitsBubble = (
      box: { l: number; r: number; t: number; b: number },
      own: string,
    ) =>
      bubbles.some((b) => {
        if (b.key === own) return false;
        const dx = Math.max(box.l - b.cx, 0, b.cx - box.r);
        const dy = Math.max(box.t - b.cy, 0, b.cy - box.b);
        return Math.hypot(dx, dy) < b.r + 3;
      });
    for (const p of [...visible].sort((a, b) => b.net - a.net)) {
      if (out.size >= room) break;
      const text = clip(p.name, w >= 440 ? 24 : 18);
      const tw = text.length * charW;
      const r = radius(p.net);
      const cx = x(p.avg);
      const cy = y(p.pieces);
      const tries = [
        {
          x: cx,
          y: cy - r - 6,
          anchor: "middle" as const,
          l: cx - tw / 2,
          r: cx + tw / 2,
        },
        {
          x: cx + r + 6,
          y: cy + 4,
          anchor: "start" as const,
          l: cx + r + 6,
          r: cx + r + 6 + tw,
        },
        {
          x: cx,
          y: cy + r + 15,
          anchor: "middle" as const,
          l: cx - tw / 2,
          r: cx + tw / 2,
        },
        {
          x: cx - r - 6,
          y: cy + 4,
          anchor: "end" as const,
          l: cx - r - 6 - tw,
          r: cx - r - 6,
        },
      ];
      for (const t of tries) {
        const box = { l: t.l, r: t.r, t: t.y - 11, b: t.y + 3 };
        const inside =
          box.l >= padL - 4 &&
          box.r <= w - 4 &&
          box.t >= padT - 12 &&
          box.b <= h - padB + 2;
        const clash = placed.some(
          (q) => box.l < q.r && box.r > q.l && box.t < q.b && box.b > q.t,
        );
        if (inside && !clash && !hitsBubble(box, p.key)) {
          placed.push(box);
          out.set(p.key, { x: t.x, y: t.y, anchor: t.anchor });
          break;
        }
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, w, h, maxX.top, maxY.top, maxNet]);

  /** The bubble under the pointer: the smallest one it is inside, else the nearest edge. */
  const pick = (clientX: number, clientY: number): string | null => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return null;
    const px = clientX - box.left;
    const py = clientY - box.top;
    let inside: { key: string; r: number } | null = null;
    let near: { key: string; d: number } | null = null;
    for (const p of visible) {
      const r = radius(p.net);
      const d = Math.hypot(px - x(p.avg), py - y(p.pieces));
      if (d <= r && (!inside || r < inside.r)) inside = { key: p.key, r };
      else if (d <= r + 20 && (!near || d - r < near.d))
        near = { key: p.key, d: d - r };
    }
    return inside?.key ?? near?.key ?? null;
  };

  const toggleGroup = (g: string) =>
    setOff((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else if (legend.length - next.size > 1) next.add(g);
      return next;
    });

  const nets = pts.map((p) => p.net).sort((a, b) => a - b);
  const sizeKey = [
    nets[0],
    nets[Math.floor(nets.length / 2)],
    nets[nets.length - 1],
  ].filter((v, i, a) => v !== undefined && a.indexOf(v) === i);

  // Where the callout sits: above the bubble if there is room, else below, kept inside.
  const calloutAt = activePt
    ? (() => {
        const cx = x(activePt.avg);
        const cy = y(activePt.pieces);
        const r = radius(activePt.net);
        const cw = 206;
        const above = cy - r > 128;
        return {
          left: Math.min(Math.max(cx - cw / 2, 4), Math.max(w - cw - 4, 4)),
          top: above ? cy - r - 8 : cy + r + 8,
          above,
          cw,
        };
      })()
    : null;

  const byNet = [...pts].sort((a, b) => b.net - a.net);
  const top3 = byNet.slice(0, 3).reduce((n, p) => n + p.net, 0);
  const insight =
    byNet.length >= 4 && totalNet > 0
      ? `${byNet[0].name} earns the most, ${inr(byNet[0].net)}. The top three bring in ${Math.round((top3 / totalNet) * 100)}% of takings.`
      : null;

  const sortedForTable = [...visible].sort((a, b) => b.net - a.net);

  return (
    <div ref={ref} className="space-y-2">
      {insight && <p className="text-ink/75 text-sm">{insight}</p>}

      {/* One row above the plot: the legend (isolates a category) and the view switch. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul
          className="flex flex-wrap gap-1.5"
          aria-label="Categories: tap to show or hide"
        >
          {legend.map((l) => {
            const on = !off.has(l.name);
            return (
              <li key={l.name}>
                <button
                  type="button"
                  onClick={() => toggleGroup(l.name)}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setHoverGroup(l.name);
                  }}
                  onPointerLeave={() => setHoverGroup(null)}
                  onFocus={() => setHoverGroup(l.name)}
                  onBlur={() => setHoverGroup(null)}
                  aria-pressed={on}
                  className={`flex min-h-9 items-center gap-2 border px-2.5 text-xs transition-opacity ${
                    on
                      ? "border-maroon/25 bg-white"
                      : "border-maroon/10 opacity-50"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{
                      background: on ? l.colour : "transparent",
                      boxShadow: `inset 0 0 0 1.5px ${l.colour}`,
                    }}
                  />
                  <span className="text-ink/80">{l.label}</span>
                  <span className="text-ink/45 tabular-nums">{l.n}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex" role="group" aria-label="Show as">
          {(["chart", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={`min-h-9 border px-3 text-xs ${
                view === v
                  ? "border-maroon bg-maroon text-cream"
                  : "border-maroon/25 bg-white text-ink/70"
              }`}
            >
              {v === "chart" ? "Chart" : "Table"}
            </button>
          ))}
        </div>
      </div>

      {view === "table" ? (
        <div className="border-maroon/15 overflow-x-auto border bg-white/60">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="text-olive/80 text-xs tracking-wider uppercase">
              <tr>
                <th className="px-3 py-2 font-normal">Product</th>
                <th className="px-3 py-2 font-normal">Category</th>
                <th className="px-3 py-2 text-right font-normal">Pieces</th>
                <th className="px-3 py-2 text-right font-normal">
                  Average price
                </th>
                <th className="px-3 py-2 text-right font-normal">Takings</th>
                <th className="px-3 py-2 text-right font-normal">Share</th>
              </tr>
            </thead>
            <tbody>
              {sortedForTable.map((p) => (
                <tr key={p.key} className="border-maroon/10 border-t">
                  <td className="px-3 py-2">{p.name}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2.5 rounded-full"
                        style={{ background: colourOf(p) }}
                      />
                      <span className="text-ink/70">{p.category}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {p.pieces}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {inr(Math.round(p.avg))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {inr(p.net)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {shareText(p.net, totalNet)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" style={{ minHeight: h }}>
          <svg
            ref={svgRef}
            width={w}
            height={h}
            role="group"
            aria-label="Each product by its average price (across) and pieces sold (up); bubble area is money earned, colour is category. Use the Table view for the same figures as text."
            className="touch-manipulation select-none"
          >
            {/* Recessive solid hairlines. */}
            {Array.from(
              { length: maxY.ticks + 1 },
              (_, i) => i * maxY.step,
            ).map((v) => (
              <g key={`y${v}`}>
                <line
                  x1={padL}
                  x2={w - padR}
                  y1={y(v)}
                  y2={y(v)}
                  stroke={HAIR}
                />
                <text
                  x={padL - 8}
                  y={y(v) + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill={MUTED}
                >
                  {v}
                </text>
              </g>
            ))}
            {Array.from(
              { length: maxX.ticks + 1 },
              (_, i) => i * maxX.step,
            ).map((v) => (
              <text
                key={`x${v}`}
                x={x(v)}
                y={h - padB + 18}
                textAnchor={
                  x(v) > w - 30 ? "end" : x(v) < padL + 6 ? "start" : "middle"
                }
                fontSize="11"
                fill={MUTED}
              >
                {inrCompact(v)}
              </text>
            ))}
            <text x={padL} y={12} fontSize="11" fill={MUTED}>
              pieces sold ↑
            </text>
            <text
              x={w - padR}
              y={h - 6}
              textAnchor="end"
              fontSize="11"
              fill={MUTED}
            >
              average price per piece →
            </text>

            {/* The shop's own averages, as solid reference lines with their values. */}
            <line
              x1={x(avgPrice)}
              x2={x(avgPrice)}
              y1={padT}
              y2={h - padB}
              stroke={INK}
              strokeOpacity={0.28}
            />
            <text
              x={x(avgPrice) + 5}
              y={padT + 11}
              fontSize="11"
              fill={MUTED}
              stroke={SURFACE}
              strokeWidth="3"
              paintOrder="stroke"
              pointerEvents="none"
            >
              average {inr(Math.round(avgPrice))}
            </text>
            <line
              x1={padL}
              x2={w - padR}
              y1={y(avgPieces)}
              y2={y(avgPieces)}
              stroke={INK}
              strokeOpacity={0.28}
            />
            <text
              x={w - padR - 4}
              y={y(avgPieces) - 5}
              textAnchor="end"
              fontSize="11"
              fill={MUTED}
              stroke={SURFACE}
              strokeWidth="3"
              paintOrder="stroke"
              pointerEvents="none"
            >
              average {Math.round(avgPieces)} pieces
            </text>

            {/* What each corner means. */}
            <g fontSize="11" fill={MUTED} opacity="0.75">
              <text x={padL + 6} y={padT + 12}>
                cheap · popular
              </text>
              <text x={w - padR - 6} y={padT + 12} textAnchor="end">
                pricey · popular
              </text>
              <text x={padL + 6} y={h - padB - 8}>
                cheap · slow
              </text>
              <text x={w - padR - 6} y={h - padB - 8} textAnchor="end">
                pricey · slow
              </text>
            </g>

            {/* Bubbles: biggest first, a ring in the card colour where they overlap. */}
            {drawOrder.map((p) => {
              const on = active === p.key;
              const dim =
                (active !== null && !on) ||
                (lit !== null && active === null && groupOf(p) !== lit);
              return (
                <circle
                  key={p.key}
                  cx={x(p.avg)}
                  cy={y(p.pieces)}
                  r={radius(p.net)}
                  fill={colourOf(p)}
                  fillOpacity={dim ? 0.3 : 0.88}
                  stroke={on ? INK : SURFACE}
                  strokeWidth={on ? 2 : 2}
                  tabIndex={0}
                  role="button"
                  aria-pressed={pinnedLive && pinned === p.key}
                  aria-label={`${p.name}, ${p.category}: ${p.pieces} pieces at about ${inr(Math.round(p.avg))} each, ${inr(p.net)} in all`}
                  style={{
                    transition: "fill-opacity 160ms ease",
                    outline: "none",
                    cursor: "pointer",
                  }}
                  onFocus={() => setHover(p.key)}
                  onBlur={() => setHover(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setPinned((cur) => (cur === p.key ? null : p.key));
                    } else if (e.key === "Escape") setPinned(null);
                  }}
                />
              );
            })}

            {/* Direct labels: the biggest earners, never on top of each other. */}
            {active === null &&
              [...labelled.entries()].map(([key, t]) => {
                const p = visible.find((q) => q.key === key);
                return p ? (
                  <text
                    key={key}
                    x={t.x}
                    y={t.y}
                    textAnchor={t.anchor}
                    fontSize="11"
                    fill={INK}
                    stroke={SURFACE}
                    strokeWidth="3"
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {clip(p.name, w >= 440 ? 24 : 18)}
                  </text>
                ) : null;
              })}

            {/* The pointer layer: hits are "nearest bubble", so a small one is easy to land on. */}
            <rect
              x={padL - 6}
              y={padT - 12}
              width={w - padL - padR + 12}
              height={h - padT - padB + 16}
              fill="transparent"
              onPointerMove={(e) => {
                if (pinnedLive) return;
                setHover(pick(e.clientX, e.clientY));
              }}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                const k = pick(e.clientX, e.clientY);
                setPinned((cur) => (k === null || cur === k ? null : k));
                setHover(k);
              }}
            />
          </svg>

          {activePt && calloutAt && (
            <div
              role="status"
              className="pointer-events-none absolute z-10 border border-maroon/20 bg-white px-3 py-2 text-xs shadow-[0_6px_18px_rgba(38,26,28,0.12)]"
              style={{
                left: calloutAt.left,
                top: calloutAt.top,
                width: calloutAt.cw,
                transform: calloutAt.above ? "translateY(-100%)" : undefined,
              }}
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: colourOf(activePt) }}
                />
                <span className="text-ink truncate text-sm font-medium">
                  {activePt.name}
                </span>
              </div>
              <div className="text-ink/55 mt-0.5 pl-[1.1rem]">
                {activePt.category}
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                <dt className="text-ink/55">Earned</dt>
                <dd className="text-ink text-right text-sm font-medium tabular-nums">
                  {inr(activePt.net)}{" "}
                  <span className="text-ink/50 text-xs font-normal">
                    {shareText(activePt.net, totalNet)}
                  </span>
                </dd>
                <dt className="text-ink/55">Pieces</dt>
                <dd className="text-ink/85 text-right tabular-nums">
                  {activePt.pieces}
                </dd>
                <dt className="text-ink/55">Per piece</dt>
                <dd className="text-ink/85 text-right tabular-nums">
                  {inr(Math.round(activePt.avg))}
                </dd>
              </dl>
            </div>
          )}
        </div>
      )}

      {view === "chart" && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {/* How to read the size: nested circles on one baseline, each with a leader to its figure. */}
          {(() => {
            const rs = sizeKey.map((net) => ({ net, r: radius(net) }));
            const big = Math.max(...rs.map((k) => k.r), 6);
            const cx = big + 2;
            const base = big * 2 + 3;
            const labelX = big * 2 + 18;
            // Labels need 13px of height each; push them apart if circles are close in size.
            let lastY = -Infinity;
            const rows = [...rs]
              .sort((a, b) => b.r - a.r)
              .map((k) => {
                const ty = base - 2 * k.r;
                const ly = Math.max(ty + 4, lastY + 14);
                lastY = ly;
                return { ...k, ty, ly };
              });
            const h2 = base + 2;
            return (
              <div className="text-ink/55 flex items-center gap-3 text-xs">
                <svg
                  width={labelX + 52}
                  height={h2}
                  aria-hidden="true"
                  className="shrink-0 overflow-visible"
                >
                  {rows.map(({ net, r, ty, ly }) => (
                    <g key={net}>
                      <circle
                        cx={cx}
                        cy={base - r}
                        r={r}
                        fill="none"
                        stroke={INK}
                        strokeOpacity={0.4}
                      />
                      <polyline
                        points={`${cx},${ty} ${cx + big + 4},${ty} ${labelX - 4},${ly}`}
                        fill="none"
                        stroke={INK}
                        strokeOpacity={0.25}
                      />
                      <text x={labelX} y={ly + 3.5} fontSize="10" fill={MUTED}>
                        {inrCompact(net)}
                      </text>
                    </g>
                  ))}
                </svg>
                <span>
                  Circle area = money earned
                  <br />
                  <span className="text-ink/40">
                    from your smallest to your biggest product
                  </span>
                </span>
              </div>
            );
          })()}
          <p className="text-ink/45 text-xs">
            {pinned
              ? "Tap the bubble again, or an empty spot, to let go."
              : "Hover or tap a bubble for its numbers."}
          </p>
        </div>
      )}
    </div>
  );
}
