"use client";

import { uuid } from "@/lib/net";
import { useMemo, useState } from "react";
import Image from "next/image";
import { tilesOf, type Catalog, type Tile } from "@/lib/catalog";
import { PHONE_HINT, normalizePhone } from "@/lib/phone";
import { describeDiscount, inr, lineTotal, totalsFor } from "@/lib/money";
import type { Discount, Line, PaymentMode, Sale, Stall } from "@/lib/types";
import Modal from "./Modal";
import StockBadge from "./StockBadge";
import { useToast } from "./Toasts";
import type { SaveResult } from "./useSales";
import { prettyDate } from "@/lib/time";
import { calmMotion } from "@/lib/fly";
import { exitCollapse } from "@/lib/exitGhost";
import { flyRememberedToBill, rememberTap } from "@/lib/flyToBill";
import CountMoney from "./CountMoney";
import Icon from "./Icon";

// Fields are a hairline underline that darkens on focus, not a box: quieter, and
// the form reads as one sheet of paper.
const input =
  "placeholder:text-ink/30 focus:border-maroon w-full rounded-none border-0 border-b border-maroon/25 bg-transparent px-0 py-2.5 text-base outline-none transition-colors";
const label =
  "text-olive/80 mb-0.5 block text-[11px] font-medium tracking-[0.2em] uppercase";
const chip = (on: boolean) =>
  `inline-flex min-h-11 shrink-0 items-center justify-center border px-4 text-sm font-medium tracking-wide whitespace-nowrap transition-[background-color,color,transform] active:scale-[0.97] ${
    on
      ? "bg-maroon border-maroon text-cream"
      : "border-maroon/25 text-maroon hover:bg-petal/70"
  }`;

const wholeRupees = (raw: string) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : null;
};

export default function Register({
  catalog,
  qr,
  stock,
  stall,
  till,
  onSave,
  onReceipt,
  onCheck,
}: {
  catalog: Catalog;
  /** Where this till is today; printed on the receipt and saved with the bill. */
  stall?: Stall;
  /** Pieces in stock per item id; null if stock cannot be read. Items not listed are not counted. */
  stock: Record<string, number> | null;
  /** The uploaded UPI QR: undefined while loading, null if none yet. */
  qr: string | null | undefined;
  /** Bumped after each sale. The bill clears when it changes; the items, stock and search stay as they were. */
  till: number;
  /** Resolves once the database has answered. The receipt opens only on "saved". */
  onSave: (sale: Sale) => Promise<SaveResult>;
  /** Opens the receipt, once the sale has been shown as done. */
  onReceipt: (sale: Sale) => void;
  /** Asks the database whether a sale landed. Used after a failure that may have. */
  onCheck: (sale: Sale) => Promise<"saved" | "missing" | "unknown">;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState<Discount>({ kind: "none" });
  const [flatText, setFlatText] = useState("");
  const [mode, setMode] = useState<PaymentMode>("UPI");
  const toast = useToast();
  const [qrOpen, setQrOpen] = useState(false);
  /** Phones only: the bill is a full-screen sheet over the items. */
  const [billOpen, setBillOpen] = useState(false);
  const [cashIn, setCashIn] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [marketingOk, setMarketingOk] = useState(false);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const [error, setError] = useState("");
  const [today] = useState(() => prettyDate(new Date().toISOString()));

  /**
   * The sale being saved, held still. After a failed save the SAME sale (same id,
   * same lines) is what gets retried, and the bill is locked until it is sorted
   * out: if the first attempt actually reached the database, sending a changed
   * bill under the same id would be silently ignored, and sending it under a new
   * id would count the customer twice.
   */
  const [frozen, setFrozen] = useState<Sale | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{
    message: string;
    maybeSaved: boolean;
  } | null>(null);
  /** The sale that has just been saved, while the "done" moment plays. */
  const [done, setDone] = useState<Sale | null>(null);
  /** The bill paper is being torn off, just before the receipt opens. */
  const [tearing, setTearing] = useState(false);
  const locked = saving || frozen !== null;

  const [sizeFor, setSizeFor] = useState<Tile | null>(null);
  const [colorFor, setColorFor] = useState<{
    item: Tile;
    size?: string;
  } | null>(null);
  const [priceFor, setPriceFor] = useState<{
    item: Tile;
    size?: string;
    color?: string;
  } | null>(null);
  const [priceText, setPriceText] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");

  // "Next customer": clear the bill in place. Rebuilding the whole Register here
  // used to replay every card's entrance and flash the stock; now only the bill
  // changes, and a fresh slip prints in.
  const [seenTill, setSeenTill] = useState(till);
  const [epoch, setEpoch] = useState(0);
  if (seenTill !== till) {
    setSeenTill(till);
    setEpoch((e) => e + 1);
    setLines([]);
    setDiscount({ kind: "none" });
    setFlatText("");
    setMode("UPI");
    setQrOpen(false);
    setBillOpen(false);
    setCashIn("");
    setName("");
    setPhone("");
    setMarketingOk(false);
    setQuery("");
    setError("");
    setFrozen(null);
    setSaving(false);
    setFailure(null);
    setDone(null);
    setTearing(false);
    setSizeFor(null);
    setColorFor(null);
    setPriceFor(null);
    setPriceText("");
    setCustomOpen(false);
    setCustomName("");
    setCustomPrice("");
  }

  /** The photo of each item, so a bill line looks like its card. */
  const thumbs = useMemo(
    () => new Map(tilesOf(catalog).map((t) => [t.id, t.src] as const)),
    [catalog],
  );

  const totals = totalsFor(lines, discount);
  const received = Number(cashIn) || 0;

  /**
   * The category chosen may have been deleted from the Items screen since; fall
   * back to "all" rather than showing an empty register with no explanation.
   */
  const activeCat = catalog.categories.some((c) => c.id === cat) ? cat : "all";

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tilesOf(catalog).filter(
      (i) =>
        (activeCat === "all" || i.categoryId === activeCat) &&
        (!q || i.name.toLowerCase().includes(q)),
    );
  }, [catalog, query, activeCat]);

  type Variant = { size?: string; color?: string };

  /** How many of an item are already on this bill (all sizes and colours). */
  const inBill = (itemId?: string) =>
    itemId
      ? lines.reduce((n, l) => (l.itemId === itemId ? n + l.qty : n), 0)
      : 0;

  /** Whether one more of this item can go on the bill; says so if not. */
  function haveStock(itemId?: string): boolean {
    const have = itemId ? stock?.[itemId] : undefined;
    if (have === undefined || !itemId) return true;
    if (inBill(itemId) < have) return true;
    toast.warning(
      have === 0 ? "That item is sold out." : `Only ${have} in stock.`,
    );
    return false;
  }

  function addLine(
    name: string,
    price: number,
    v: Variant = {},
    itemId?: string,
  ) {
    if (!haveStock(itemId)) return;
    flyRememberedToBill();
    const key = `${name}|${v.size ?? ""}|${v.color ?? ""}|${price}`;
    setLines((cur) => {
      const hit = cur.find((l) => l.key === key);
      if (hit)
        return cur.map((l) =>
          l.key === key ? { ...l, qty: Math.min(99, l.qty + 1) } : l,
        );
      return [
        ...cur,
        {
          key,
          name,
          price,
          qty: 1,
          ...(v.size ? { size: v.size } : {}),
          ...(v.color ? { color: v.color } : {}),
          ...(itemId ? { itemId } : {}),
        },
      ];
    });
    setError("");
  }

  /** Size, then colour, then price if there is none, then the bill. Each only if it applies. */
  function pick(item: Tile, v: Variant = {}) {
    if (item.sizes.length > 0 && v.size === undefined) return setSizeFor(item);
    if (item.colors.length > 0 && v.color === undefined)
      return setColorFor({ item, size: v.size });
    if (item.price === null) {
      setPriceText("");
      return setPriceFor({ item, ...v });
    }
    addLine(item.name, item.price, v, item.id);
  }

  function setQty(key: string, delta: number) {
    if (delta > 0 && !haveStock(lines.find((l) => l.key === key)?.itemId))
      return;
    setLines((cur) =>
      cur
        .map((l) =>
          l.key === key ? { ...l, qty: Math.min(99, l.qty + delta) } : l,
        )
        .filter((l) => l.qty > 0),
    );
  }

  function applyFlat(text: string) {
    setFlatText(text);
    const n = Number(text);
    setDiscount(
      Number.isInteger(n) && n > 0
        ? { kind: "flat", value: n }
        : { kind: "none" },
    );
  }

  function choose(d: Discount) {
    setFlatText("");
    setDiscount(d);
  }

  async function attempt(sale: Sale) {
    setSaving(true);
    setFailure(null);
    const result = await onSave(sale);
    setSaving(false);
    // Saved: show it as done for a beat, then the receipt opens, and closing the
    // receipt clears this till.
    // Queued (no signal): kept on the iPad and sent later. For the cashier it is
    // done all the same; the till then clears for the next customer.
    if (result.status === "saved" || result.status === "queued") {
      setDone(result.sale);
      if (calmMotion()) {
        window.setTimeout(() => onReceipt(result.sale), 200);
      } else {
        // The total locks in, then the bill feeds back into its slot, then the receipt opens.
        window.setTimeout(() => setTearing(true), 750);
        window.setTimeout(() => onReceipt(result.sale), 1650);
      }
      return;
    }
    setFailure({ message: result.message, maybeSaved: result.maybeSaved });
  }

  function complete() {
    if (frozen) return void attempt(frozen);
    if (lines.length === 0) return setError("Add something to the bill first.");
    if (!name.trim()) return setError("Add the customer’s name.");
    // Any country: normalise what was typed, or say how to write it.
    const normalPhone = phone.trim() ? normalizePhone(phone) : "";
    if (normalPhone === null)
      return setError(`Phone: ${PHONE_HINT}, or leave it empty.`);
    if (marketingOk && !normalPhone)
      return setError("Add their number to message them, or untick the box.");

    const now = new Date();
    const sale: Sale = {
      id: uuid(),
      invoiceNo: "", // the server numbers the bill when it saves it
      createdAt: now.toISOString(),
      customerName: name.trim(),
      customerPhone: normalPhone,
      marketingOk,
      lines,
      discount,
      paymentMode: mode,
      ...(stall ? { stall } : {}),
      ...totals,
    };
    setFrozen(sale);
    void attempt(sale);
  }

  /** Let the bill be changed again — but only once it is certain nothing was saved. */
  async function editBill() {
    if (!frozen) return;
    if (failure?.maybeSaved) {
      setSaving(true);
      const found = await onCheck(frozen);
      setSaving(false);
      if (found === "saved") return; // the receipt opens; nothing left to edit
      if (found === "unknown")
        return setFailure({
          message: "Can’t check right now. Try again in a moment.",
          maybeSaved: true,
        });
    }
    setFrozen(null);
    setFailure(null);
  }

  const isPct = (v: number) => discount.kind === "pct" && discount.value === v;

  return (
    <div className="reg-stage grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[1fr_400px] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[1fr_440px]">
      {/* ── Catalogue ─────────────────────────────────────────────── */}
      <section
        inert={locked}
        className="flex min-h-0 flex-col md:col-start-1 md:row-start-1"
      >
        <div className="space-y-3 px-4 pt-4 md:px-8 md:pt-7">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-[1.6rem] leading-none tracking-[-0.01em] text-[var(--on)] md:text-[2.1rem]">
                The Trunk
              </h2>
              <p className="mt-2 text-[11px] tracking-[0.24em] text-[var(--on-soft)] uppercase">
                {shown.length} piece{shown.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          <div className="flex items-end gap-4">
            <div className="relative flex-1">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="absolute bottom-3 left-0 size-4 text-[var(--on-soft)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4.5 4.5" />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search the trunk"
                inputMode="search"
                className="focus:border-sage w-full border-[var(--on-line)] text-[var(--on)] placeholder:text-[var(--on-faint)] rounded-none border-0 border-b bg-transparent py-2.5 pl-7 text-base outline-none transition-colors"
                aria-label="Search items"
              />
            </div>
            <button
              onClick={() => setCustomOpen(true)}
              className="inline-flex border-[var(--on-line)] text-[var(--on)] hover:bg-[var(--on-hover)] min-h-11 shrink-0 items-center border px-4 text-sm font-medium tracking-wide transition-colors"
            >
              + Other item
            </button>
          </div>
          {/* Categories as quiet tabs: the active one carries a marigold rule. */}
          <div className="-mx-4 flex gap-1 overflow-x-auto px-4 md:-mx-8 md:px-8">
            {[{ id: "all", title: "All" }, ...catalog.categories].map((c) => {
              const on = activeCat === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setCat(c.id)}
                  aria-pressed={on}
                  className={`relative min-h-11 shrink-0 px-3 text-sm tracking-wide whitespace-nowrap transition-colors ${
                    on
                      ? "font-semibold text-[var(--on)]"
                      : "text-[var(--on-soft)] hover:text-[var(--on)]"
                  }`}
                >
                  {c.title}
                  <span
                    aria-hidden="true"
                    className={`bg-sage absolute inset-x-3 bottom-0 h-0.5 origin-left transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${on ? "scale-x-100" : "scale-x-0"}`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Keyed on the category, so the cards rise in again when it changes. */}
        <div
          key={activeCat}
          className="reg-grid grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-4 pt-5 pb-8 sm:grid-cols-3 md:gap-5 md:px-8 lg:grid-cols-4 xl:grid-cols-5"
        >
          {shown.map((item, idx) => {
            const count = inBill(item.id);
            const out =
              stock?.[item.id] !== undefined && stock[item.id] - count <= 0;
            return (
              // The wrapper carries the entry rise; the button inside carries the
              // hover lift, so the two never fight over `transform`.
              <div
                key={item.id}
                className="reg-rise"
                style={{ "--i": Math.min(idx, 14) } as React.CSSProperties}
              >
                <button
                  onClick={(e) => {
                    rememberTap(e.currentTarget);
                    pick(item);
                  }}
                  disabled={out}
                  data-zone="paper"
                  data-in-bill={count > 0 ? "" : undefined}
                  className="reg-card group relative flex w-full flex-col bg-[var(--card)] text-left active:scale-[0.985] disabled:grayscale"
                >
                  <div className="relative aspect-[5/4] w-full overflow-hidden bg-[var(--photo)]">
                    {item.src?.startsWith("/api/") ? (
                      // Uploaded photo: already tile-sized, served by our own API.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.src}
                        alt=""
                        className="absolute inset-0 size-full object-contain transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.05]"
                      />
                    ) : item.src ? (
                      <Image
                        src={item.src}
                        alt=""
                        fill
                        sizes="(min-width: 1024px) 16vw, 30vw"
                        className="object-contain p-3 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.05]"
                      />
                    ) : (
                      <span className="font-display text-maroon/40 absolute inset-0 grid place-items-center px-2 text-center text-sm">
                        {item.name}
                      </span>
                    )}
                    {/* Which collection it belongs to, like a label on a catalogue plate. */}
                    <span className="text-maroon/50 absolute top-3 left-3.5 max-w-[60%] truncate text-[10px] tracking-[0.2em] uppercase">
                      {item.categoryTitle}
                    </span>
                    {/* On the bill already: a clear tick and how many. */}
                    {count > 0 && (
                      <span
                        key={count}
                        style={{ display: "inline-flex" }}
                        className="reg-bump bg-maroon text-cream num absolute top-2.5 right-2.5 h-7 items-center gap-1 rounded-full pr-2.5 pl-2 text-xs font-semibold shadow-md"
                      >
                        <Icon name="check" className="size-3.5" />
                        {count}
                      </span>
                    )}
                    {/* On hover a + rises into the corner: the card says what a tap does. */}
                    {!out && (
                      <span
                        aria-hidden="true"
                        className="bg-maroon text-cream absolute right-3 bottom-3 grid size-9 translate-y-2 scale-90 place-items-center rounded-full opacity-0 shadow-md transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100"
                      >
                        <Icon name="plus" className="size-[18px]" />
                      </span>
                    )}
                    {out && (
                      <span className="text-maroon absolute inset-0 grid place-items-center bg-[var(--card)]/70 text-[11px] font-semibold tracking-[0.3em] uppercase">
                        Sold out
                      </span>
                    )}
                  </div>
                  {/* On hover the strip fills with maroon from the left, as the buttons do. */}
                  <div className="relative overflow-hidden px-3.5 pt-3 pb-3.5">
                    <span
                      aria-hidden="true"
                      className="bg-maroon absolute inset-0 -translate-x-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0 group-disabled:hidden"
                    />
                    <div className="relative space-y-1.5">
                      <div className="reg-name text-[0.95rem] leading-snug">
                        {item.name}
                      </div>
                      {/* Price on the left, stock on the right, both easy to read. */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="reg-price font-display num text-[1.35rem] leading-none">
                          {item.price === null ? "Set price" : inr(item.price)}
                        </span>
                        {stock?.[item.id] !== undefined && (
                          <StockBadge left={stock[item.id] - inBill(item.id)} />
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
          {shown.length === 0 && (
            <p className="col-span-full py-10 text-center text-sm text-[var(--on-soft)]">
              {catalog.categories.some((c) => c.items.length > 0)
                ? "Nothing matches. Use “+ Other item” to add it by hand."
                : "The item list is empty. Add categories and items on the Items tab, or use “+ Other item” for a one-off."}
            </p>
          )}
        </div>
      </section>

      {/* ── Bill ──────────────────────────────────────────────────── */}
      {/* Phones: a bar under the items opens the bill as a full-screen sheet. */}
      <div className="border-t border-[var(--on-line)] bg-[var(--bar)] p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
        <button
          onClick={() => setBillOpen(true)}
          data-bill-target
          className="bg-sage text-maroon-deep flex min-h-14 w-full items-center justify-between px-5 text-base font-semibold tracking-wide"
        >
          <span>
            View bill · {lines.reduce((n, l) => n + l.qty, 0)} item
            {lines.reduce((n, l) => n + l.qty, 0) === 1 ? "" : "s"}
          </span>
          <span className="font-display num text-xl">
            <CountMoney value={totals.total} />
          </span>
        </button>
      </div>

      {/* The bill hangs from a feeder: a slot the paper retracts into when the sale is
          done, and feeds out of for the next customer. On a phone it is just the sheet. */}
      <div className="reg-feeder">
        <div
          aria-hidden="true"
          data-state={saving ? "busy" : done ? "done" : "idle"}
          className="reg-slot hidden md:block"
        >
          <span className="reg-led" />
        </div>
        <div className="reg-feed">
          <section
            key={epoch}
            data-zone="paper"
            className={`${epoch > 0 ? "reg-paper-in" : ""} ${billOpen ? "translate-y-0" : "invisible translate-y-full md:visible md:translate-y-0"} fixed inset-0 z-40 flex transition-[translate,visibility] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] md:transition-none ${tearing ? "reg-tear" : ""} reg-paper min-h-0 flex-col md:static md:z-auto md:flex md:h-full`}
          >
            <div className="border-maroon/15 flex items-center justify-between border-b px-2 md:hidden">
              <button
                onClick={() => setBillOpen(false)}
                className="text-maroon min-h-12 px-3 text-sm font-semibold"
              >
                ← Items
              </button>
              <span className="font-display text-maroon pr-3 text-lg">
                Bill
              </span>
            </div>
            {/* On wider screens the bill is headed like the printed receipt. */}
            <div className="border-maroon/25 hidden flex-col items-center border-b border-dashed px-5 pt-6 pb-4 text-center md:flex">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/monogram-black.png"
                alt=""
                className="h-9 w-auto opacity-85"
              />
              <h2
                data-bill-target
                className="font-display text-maroon mt-2 inline-block text-2xl tracking-[0.04em]"
              >
                Bill
              </h2>
              <span className="text-ink/45 mt-1 text-[11px] tracking-[0.22em] uppercase">
                {today} · {lines.reduce((n, l) => n + l.qty, 0)} item
                {lines.reduce((n, l) => n + l.qty, 0) === 1 ? "" : "s"}
              </span>
            </div>
            <div
              inert={locked}
              className="min-h-[88px] flex-1 overflow-y-auto px-5 py-2"
            >
              {lines.length === 0 ? (
                <div className="py-12 text-center">
                  <span className="bg-petal/70 text-maroon/50 mx-auto grid size-14 place-items-center rounded-full">
                    <Icon name="bag" className="size-6" />
                  </span>
                  <p className="font-display text-maroon/70 mt-4 text-lg">
                    Nothing on the bill yet
                  </p>
                  <p className="text-ink/45 mt-1 text-sm">
                    Tap an item to start the bill.
                  </p>
                </div>
              ) : (
                <ul className="divide-maroon/10 divide-y">
                  {lines.map((l) => (
                    <li
                      key={l.key}
                      ref={exitCollapse}
                      className="reg-pop flex items-center gap-3 py-3.5"
                    >
                      {/* The piece itself, as on its card. */}
                      <div className="bg-petal/70 grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg">
                        {l.itemId && thumbs.get(l.itemId) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumbs.get(l.itemId)}
                            alt=""
                            className="size-full object-contain p-0.5"
                          />
                        ) : (
                          <Icon name="bag" className="text-maroon/40 size-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm leading-snug font-medium">
                          {l.name}
                        </div>
                        {/* What was chosen, kept on the bill: size and colour. */}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {l.size && (
                            <span className="border-maroon/25 text-maroon rounded-md border px-1.5 py-0.5 text-[11px] leading-none">
                              {l.size}
                            </span>
                          )}
                          {l.color && (
                            <span className="border-olive/40 text-olive rounded-md border px-1.5 py-0.5 text-[11px] leading-none">
                              {l.color}
                            </span>
                          )}
                          <span className="text-ink/50 num text-xs">
                            {inr(l.price)} each
                          </span>
                        </div>
                      </div>
                      <div className="border-maroon/20 flex items-center rounded-xl border">
                        <button
                          onClick={() => setQty(l.key, -1)}
                          aria-label={
                            l.qty === 1
                              ? `Remove ${l.name}`
                              : `One fewer ${l.name}`
                          }
                          className="hover:bg-petal grid size-10 place-items-center rounded-lg"
                        >
                          <Icon
                            name={l.qty === 1 ? "trash" : "minus"}
                            className={`size-4 ${l.qty === 1 ? "text-loss" : ""}`}
                          />
                        </button>
                        <span
                          key={l.qty}
                          className="reg-bump num w-6 text-center text-sm font-semibold"
                        >
                          {l.qty}
                        </span>
                        <button
                          onClick={() => setQty(l.key, 1)}
                          aria-label={`One more ${l.name}`}
                          className="hover:bg-petal grid size-10 place-items-center rounded-lg"
                        >
                          <Icon name="plus" className="size-4" />
                        </button>
                      </div>
                      <div className="font-display text-maroon num w-[4.5rem] text-right text-lg">
                        {inr(lineTotal(l))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div
              inert={locked}
              className="border-maroon/15 min-h-0 flex-none space-y-4 overflow-y-auto border-t px-5 py-4 md:max-h-[58%]"
            >
              <div className="grid grid-cols-2 gap-x-5 gap-y-2">
                <div>
                  <label className={label} htmlFor="c-name">
                    Name
                  </label>
                  <div className="relative">
                    <Icon
                      name="user"
                      className="text-ink/35 absolute bottom-3 left-0 size-4"
                    />
                    <input
                      id="c-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={80}
                      placeholder="Required"
                      autoComplete="off"
                      className={`${input} pl-6`}
                    />
                  </div>
                </div>
                <div>
                  <label className={label} htmlFor="c-phone">
                    WhatsApp
                  </label>
                  <div className="relative">
                    <Icon
                      name="phone"
                      className="text-ink/35 absolute bottom-3 left-0 size-4"
                    />
                    <input
                      id="c-phone"
                      value={phone}
                      onChange={(e) =>
                        // Digits, "+", and the usual separators; the rest is dropped.
                        setPhone(
                          e.target.value
                            .replace(/[^\d+\s\-().]/g, "")
                            .slice(0, 22),
                        )
                      }
                      inputMode="tel"
                      type="tel"
                      placeholder="98765 43210 or +1 415…"
                      autoComplete="off"
                      className={`${input} pl-6`}
                    />
                  </div>
                  {/* A quiet check as they type, so a slip is caught at the stall. */}
                  {phone.trim() !== "" && (
                    <p
                      className={`mt-1 text-xs ${normalizePhone(phone) ? "text-ink/55" : "text-amber-700"}`}
                    >
                      {(() => {
                        const n = normalizePhone(phone);
                        if (!n) return "Not a valid number yet";
                        return n.startsWith("+")
                          ? `International · ${n}`
                          : "India · +91";
                      })()}
                    </p>
                  )}
                </div>
              </div>
              <label className="group text-ink/70 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={marketingOk}
                  onChange={(e) => setMarketingOk(e.target.checked)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className="bg-maroon/20 peer-checked:bg-maroon peer-focus-visible:outline-maroon relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform after:duration-300 after:ease-[cubic-bezier(0.34,1.56,0.64,1)] peer-checked:after:translate-x-5"
                />
                They’re happy to hear about our launch
              </label>

              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <span className={`${label} flex items-center gap-1.5`}>
                    <Icon name="tag" className="size-3.5" />
                    Discount
                  </span>
                  {totals.discountAmount > 0 && (
                    <span className="text-maroon text-sm">
                      −{inr(totals.discountAmount)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => choose({ kind: "none" })}
                    className={chip(discount.kind === "none")}
                  >
                    None
                  </button>
                  <button
                    onClick={() => choose({ kind: "pct", value: 5 })}
                    className={chip(isPct(5))}
                  >
                    5%
                  </button>
                  <button
                    onClick={() => choose({ kind: "pct", value: 10 })}
                    className={chip(isPct(10))}
                  >
                    10%
                  </button>
                  <button
                    onClick={() => choose({ kind: "round10" })}
                    className={chip(discount.kind === "round10")}
                  >
                    Round ₹10
                  </button>
                  <input
                    value={flatText}
                    onChange={(e) =>
                      applyFlat(e.target.value.replace(/\D/g, "").slice(0, 7))
                    }
                    inputMode="numeric"
                    placeholder="₹ off"
                    aria-label="Rupees off"
                    className={`${input} !w-24`}
                  />
                </div>
              </div>

              <div>
                <span className={`${label} mb-1.5 flex items-center gap-1.5`}>
                  <Icon name="cash" className="size-3.5" />
                  Paid by
                </span>
                <div className="border-maroon/25 relative grid grid-cols-2 overflow-hidden rounded-xl border">
                  {/* The highlight slides between the two, instead of one going dark
                  and the other light. */}
                  <span
                    aria-hidden="true"
                    className="bg-maroon absolute inset-y-0 left-0 w-1/2 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                    style={{
                      transform: mode === "Cash" ? "translateX(100%)" : "none",
                    }}
                  />
                  {(["UPI", "Cash"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMode(m)}
                      aria-pressed={mode === m}
                      className={`relative z-10 flex min-h-12 items-center justify-center gap-2 text-sm font-medium tracking-wide transition-colors duration-300 ${
                        mode === m ? "text-cream" : "text-maroon"
                      }`}
                    >
                      <Icon
                        name={m === "UPI" ? "qr" : "cash"}
                        className="size-[18px]"
                      />
                      {m}
                    </button>
                  ))}
                </div>
                {mode === "UPI" && (
                  <button
                    onClick={() => setQrOpen(true)}
                    disabled={!qr || totals.total <= 0}
                    className={`${chip(false)} mt-2 w-full gap-2 disabled:opacity-45`}
                  >
                    <Icon name="qr" className="size-[18px]" />
                    {qr
                      ? `Show UPI QR · ${inr(totals.total)}`
                      : qr === null
                        ? "No UPI QR yet — add it in Settings"
                        : "Loading UPI QR…"}
                  </button>
                )}
                {mode === "Cash" && (
                  <div className="reg-rise mt-2 flex items-center gap-3">
                    <Icon
                      name="cash"
                      className="text-ink/35 -mr-1 size-5 shrink-0"
                    />
                    <input
                      value={cashIn}
                      onChange={(e) =>
                        setCashIn(e.target.value.replace(/\D/g, "").slice(0, 7))
                      }
                      inputMode="numeric"
                      placeholder="Cash received"
                      aria-label="Cash received"
                      className={input}
                    />
                    <div className="text-sm whitespace-nowrap">
                      Change{" "}
                      <strong className="text-olive">
                        {inr(Math.max(0, received - totals.total))}
                      </strong>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Pinned: the total and the button must never scroll out of reach.
            On an iPad in landscape the form above is taller than the panel,
            and "Complete sale" was the thing that fell off the bottom. */}
            <div className="border-maroon/30 flex-none space-y-3 border-t border-dashed bg-[var(--paper)] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {/* How the total is made up, so it is never a surprise. */}
              {lines.length > 0 && (
                <dl className="num border-maroon/15 space-y-1.5 border-b pb-3 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-ink/60">
                      Subtotal · {lines.reduce((n, l) => n + l.qty, 0)}{" "}
                      {lines.reduce((n, l) => n + l.qty, 0) === 1
                        ? "item"
                        : "items"}
                    </dt>
                    <dd>{inr(totals.subtotal)}</dd>
                  </div>
                  {totals.discountAmount > 0 && (
                    <div className="text-loss flex justify-between gap-4">
                      <dt>{describeDiscount(discount)}</dt>
                      <dd>−{inr(totals.discountAmount)}</dd>
                    </div>
                  )}
                </dl>
              )}
              <div className="flex items-end justify-between">
                <span className="text-olive/80 pb-1.5 text-[11px] font-medium tracking-[0.2em] uppercase">
                  Total
                </span>
                <span
                  className={`font-display text-maroon num relative text-4xl leading-none ${done ? "reg-glow" : ""}`}
                >
                  <CountMoney value={totals.total} />
                  {/* On save, a rule draws itself under the total: it is locked in. */}
                  <span
                    aria-hidden="true"
                    className="bg-sage absolute inset-x-0 -bottom-1.5 h-0.5 origin-left transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]"
                    style={{ transform: done ? "scaleX(1)" : "scaleX(0)" }}
                  />
                </span>
              </div>

              {failure && (
                <div
                  ref={exitCollapse}
                  role="alert"
                  className="bg-blush/40 text-maroon-deep space-y-2 p-3 text-sm"
                >
                  <p>
                    <strong>Not saved.</strong> {failure.message}{" "}
                    {failure.maybeSaved
                      ? "It may or may not have gone through, so don’t take payment twice."
                      : "Nothing was recorded."}
                  </p>
                  <button
                    onClick={() => void editBill()}
                    disabled={saving}
                    className="underline disabled:opacity-50"
                  >
                    {failure.maybeSaved
                      ? "Check, then edit the bill"
                      : "Edit the bill"}
                  </button>
                </div>
              )}
              {error && (
                <p
                  ref={exitCollapse}
                  role="alert"
                  className="text-maroon text-sm"
                >
                  {error}
                </p>
              )}
              <button
                onClick={complete}
                disabled={saving || done !== null}
                className={`${done ? "bg-gain" : "bg-maroon hover:bg-maroon-deep"} text-cream group relative flex min-h-14 w-full items-center justify-between overflow-hidden px-6 text-base font-medium tracking-wide transition-colors duration-500 active:scale-[0.99] disabled:opacity-100`}
              >
                {done ? (
                  <span className="reg-rise flex items-center gap-3">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path className="reg-check" d="M3.5 10.5 8 15l8.5-9.5" />
                    </svg>
                    {done.invoiceNo ? "Sale saved" : "Saved on this iPad"} ·{" "}
                    {inr(done.total)}
                  </span>
                ) : (
                  <>
                    <span className="flex items-center gap-3">
                      {saving && (
                        <span
                          aria-hidden="true"
                          className="border-cream/35 border-t-cream size-4 animate-spin rounded-full border-2"
                        />
                      )}
                      {saving ? (
                        "Saving…"
                      ) : frozen ? (
                        `${failure ? "Try saving again" : "Saved"} · ${inr(frozen.total)}`
                      ) : (
                        <>
                          Complete sale · <CountMoney value={totals.total} />
                        </>
                      )}
                    </span>
                    <span
                      aria-hidden="true"
                      className="bg-cream/15 grid size-8 place-items-center rounded-full transition-transform duration-500 group-hover:translate-x-1"
                    >
                      <Icon name="arrow" className="size-4" />
                    </span>
                  </>
                )}
                {/* While saving, a thin light runs along the bottom edge. */}
                {saving && (
                  <span
                    aria-hidden="true"
                    className="opening-line absolute inset-x-0 bottom-0 h-0.5"
                  />
                )}
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* ── Pickers ───────────────────────────────────────────────── */}
      {sizeFor && (
        <Modal title={`${sizeFor.name}: size`} onClose={() => setSizeFor(null)}>
          <div className="grid grid-cols-4 gap-2">
            {sizeFor.sizes.map((s) => (
              <button
                key={s}
                onClick={() => {
                  const item = sizeFor;
                  setSizeFor(null);
                  pick(item, { size: s });
                }}
                className={`${chip(false)} justify-center`}
              >
                {s}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {colorFor && (
        <Modal
          title={`${colorFor.item.name}: colour`}
          onClose={() => setColorFor(null)}
        >
          <div className="grid grid-cols-3 gap-2">
            {colorFor.item.colors.map((c) => (
              <button
                key={c}
                onClick={() => {
                  const { item, size } = colorFor;
                  setColorFor(null);
                  pick(item, { size, color: c });
                }}
                className={`${chip(false)} justify-center`}
              >
                {c}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {priceFor && (
        <Modal title={priceFor.item.name} onClose={() => setPriceFor(null)}>
          <label className={label} htmlFor="p-price">
            Price (₹)
            {[priceFor.size, priceFor.color]
              .filter(Boolean)
              .map((x) => ` · ${x}`)
              .join("")}
          </label>
          <input
            id="p-price"
            value={priceText}
            onChange={(e) =>
              setPriceText(e.target.value.replace(/\D/g, "").slice(0, 7))
            }
            inputMode="numeric"
            autoFocus
            className={input}
          />
          <button
            onClick={() => {
              const price = wholeRupees(priceText);
              if (!price) return;
              addLine(
                priceFor.item.name,
                price,
                { size: priceFor.size, color: priceFor.color },
                priceFor.item.id,
              );
              setPriceFor(null);
            }}
            disabled={!wholeRupees(priceText)}
            className="bg-maroon text-cream mt-4 min-h-12 w-full font-semibold disabled:opacity-40"
          >
            Add to bill
          </button>
        </Modal>
      )}

      {customOpen && (
        <Modal title="Other item" onClose={() => setCustomOpen(false)}>
          <label className={label} htmlFor="o-name">
            What is it
          </label>
          <input
            id="o-name"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            maxLength={120}
            autoFocus
            className={input}
          />
          <label className={`${label} mt-3`} htmlFor="o-price">
            Price (₹)
          </label>
          <input
            id="o-price"
            value={customPrice}
            onChange={(e) =>
              setCustomPrice(e.target.value.replace(/\D/g, "").slice(0, 7))
            }
            inputMode="numeric"
            className={input}
          />
          <button
            onClick={() => {
              const price = wholeRupees(customPrice);
              if (!price || !customName.trim()) return;
              addLine(customName.trim(), price);
              setCustomName("");
              setCustomPrice("");
              setCustomOpen(false);
            }}
            disabled={!wholeRupees(customPrice) || !customName.trim()}
            className="bg-maroon text-cream mt-4 min-h-12 w-full font-semibold disabled:opacity-40"
          >
            Add to bill
          </button>
        </Modal>
      )}
      {qrOpen && qr && (
        <Modal title="Scan to pay" onClose={() => setQrOpen(false)} wide>
          <p className="font-display text-maroon text-center text-4xl">
            {inr(totals.total)}
          </p>
          {/* White card: a QR on a tinted background scans badly. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qr}
            alt="UPI QR code"
            className="mx-auto my-4 max-h-[55dvh] w-full max-w-sm bg-white object-contain p-3"
          />
          <p className="text-ink/60 text-center text-xs">
            Type the amount if their app doesn’t fill it in. Once it lands, tap
            Complete sale.
          </p>
        </Modal>
      )}
    </div>
  );
}
