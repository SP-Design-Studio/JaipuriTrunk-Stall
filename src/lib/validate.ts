import { totalsFor } from "./money";
import { PHONE_HINT, normalizePhone } from "./phone";
import {
  LIMITS,
  type Catalog,
  type CatalogCategory,
  type CatalogItem,
  type SizeSet,
} from "./catalog";
import type {
  Discount,
  Line,
  Sale,
  SaleInput,
  Stall,
  StallCost,
} from "./types";

type Result = { ok: true; sale: Sale } | { ok: false; error: string };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= max;

function parseDiscount(v: unknown): Discount | null {
  if (!isObj(v)) return null;
  if (v.kind === "none" || v.kind === "round10") return { kind: v.kind };
  if (v.kind === "pct" && int(v.value, 1, 100))
    return { kind: "pct", value: v.value };
  if (v.kind === "flat" && int(v.value, 0, 1_000_000))
    return { kind: "flat", value: v.value };
  return null;
}

function parseLine(v: unknown): Line | null {
  if (!isObj(v)) return null;
  if (!text(v.key, 120) || !text(v.name, 120) || v.name.trim() === "")
    return null;
  if (!int(v.price, 1, 1_000_000) || !int(v.qty, 1, 99)) return null;
  if (v.size !== undefined && !text(v.size, 20)) return null;
  if (v.color !== undefined && !text(v.color, 20)) return null;
  if (
    v.itemId !== undefined &&
    (typeof v.itemId !== "string" || !ID.test(v.itemId))
  )
    return null;
  return {
    key: v.key,
    name: v.name.trim(),
    price: v.price,
    qty: v.qty,
    ...(typeof v.size === "string" && v.size ? { size: v.size } : {}),
    ...(typeof v.color === "string" && v.color ? { color: v.color } : {}),
    ...(typeof v.itemId === "string" ? { itemId: v.itemId } : {}),
  };
}

/**
 * Everything the till sends is checked, and the totals are thrown away and
 * recomputed. The browser is the least trustworthy part of this system — it is
 * an iPad at a stall, on whatever network, running whatever version of the page
 * it last cached — so its arithmetic is treated as a suggestion.
 */
export function parseSale(
  body: unknown,
  /** Restoring a backup: keeps the bill number it had, and allows a blank name
   *  (bills from before the name was required have none). */
  restore = false,
): Result {
  if (!isObj(body)) return { ok: false, error: "Body must be an object." };

  if (typeof body.id !== "string" || !UUID.test(body.id))
    return { ok: false, error: "Bad sale id." };

  const created =
    typeof body.createdAt === "string" ? Date.parse(body.createdAt) : NaN;
  if (!Number.isFinite(created) || created > Date.now() + 24 * 3600 * 1000)
    return { ok: false, error: "Bad sale time." };

  if (
    restore &&
    (typeof body.invoiceNo !== "string" ||
      !/^JT-\d{8}-\d{6}-\d{4,}$/.test(body.invoiceNo))
  )
    return { ok: false, error: "Bad bill number." };
  if (!text(body.customerName, 80))
    return { ok: false, error: "Name is too long." };
  if (!restore && body.customerName.trim() === "")
    return { ok: false, error: "The customer’s name is needed." };
  // Any country: an Indian 10-digit mobile, or +country-code and number. Stored in
  // that one normal form; empty is allowed (a walk-in who would rather not say).
  if (typeof body.customerPhone !== "string")
    return { ok: false, error: "Bad phone number." };
  const phone =
    body.customerPhone.trim() === "" ? "" : normalizePhone(body.customerPhone);
  if (phone === null) return { ok: false, error: `Phone: ${PHONE_HINT}.` };
  if (typeof body.marketingOk !== "boolean")
    return { ok: false, error: "Missing consent flag." };

  if (
    !Array.isArray(body.lines) ||
    body.lines.length < 1 ||
    body.lines.length > 50
  )
    return { ok: false, error: "A sale needs between 1 and 50 lines." };
  const lines: Line[] = [];
  for (const raw of body.lines) {
    const line = parseLine(raw);
    if (!line) return { ok: false, error: "A line item is invalid." };
    lines.push(line);
  }

  const discount = parseDiscount(body.discount);
  if (!discount) return { ok: false, error: "Bad discount." };
  if (body.paymentMode !== "UPI" && body.paymentMode !== "Cash")
    return { ok: false, error: "Bad payment mode." };

  let stall: Stall | undefined;
  if (body.stall !== undefined && body.stall !== null) {
    const parsed = parseStall(body.stall);
    if (!parsed) return { ok: false, error: "Bad stall details." };
    stall = parsed;
  }

  const input: SaleInput = {
    id: body.id.toLowerCase(),
    // Given out by the server when the sale is stored; never taken from the till.
    invoiceNo: restore ? String(body.invoiceNo) : "",
    createdAt: new Date(created).toISOString(),
    customerName: body.customerName.trim(),
    customerPhone: phone,
    marketingOk: body.marketingOk,
    lines,
    discount,
    paymentMode: body.paymentMode,
    ...(stall ? { stall } : {}),
  };
  // A backup keeps which bills were cancelled. Anything else is never taken from the till.
  let cancel: { cancelledAt: string; cancelReason?: string } | undefined;
  if (restore && typeof body.cancelledAt === "string") {
    const t = Date.parse(body.cancelledAt);
    if (Number.isFinite(t))
      cancel = {
        cancelledAt: new Date(t).toISOString(),
        ...(typeof body.cancelReason === "string" &&
        body.cancelReason.trim() !== ""
          ? {
              cancelReason: body.cancelReason
                .trim()
                .slice(0, CANCEL_REASON_MAX),
            }
          : {}),
      };
  }
  return {
    ok: true,
    sale: { ...input, ...totalsFor(lines, discount), ...(cancel ?? {}) },
  };
}

export const CANCEL_REASON_MAX = 200;

/** A cancel reason: required, trimmed, short. Null if it is missing or too long. */
export function parseCancelReason(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= 2 && t.length <= CANCEL_REASON_MAX ? t : null;
}

const ID = /^[a-z0-9-]{1,40}$/i;

export const STALL_LIMITS = {
  name: 60,
  address: 160,
  phone: 30,
  count: 20,
  costs: 100,
  costLabel: 40,
};

/** What a stall cost to run: a short label and whole rupees, none empty. */
export function parseCosts(v: unknown): StallCost[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > STALL_LIMITS.costs) return null;
  const out: StallCost[] = [];
  for (const raw of v) {
    if (
      !isObj(raw) ||
      !text(raw.label, STALL_LIMITS.costLabel) ||
      raw.label.trim() === "" ||
      !int(raw.amount, 1, 10_000_000)
    )
      return null;
    out.push({ label: raw.label.trim(), amount: raw.amount as number });
  }
  return out;
}

/** A stall's details: a name, and optionally an address and phone to print. */
export function parseStall(v: unknown): Stall | null {
  if (!isObj(v)) return null;
  if (
    !text(v.name, STALL_LIMITS.name) ||
    v.name.trim() === "" ||
    !text(v.address, STALL_LIMITS.address) ||
    !text(v.phone, STALL_LIMITS.phone)
  )
    return null;
  // Dates are optional (bills from before they existed have none), but if one is
  // there both are, and the end is not before the start.
  const day = (d: unknown) =>
    typeof d === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
  const dated = v.from !== undefined || v.to !== undefined;
  if (
    dated &&
    (!day(v.from) || !day(v.to) || (v.to as string) < (v.from as string))
  )
    return null;
  return {
    name: v.name.trim(),
    address: v.address.trim(),
    phone: v.phone.trim(),
    ...(dated ? { from: v.from as string, to: v.to as string } : {}),
  };
}

/** A list of short labels (sizes, colours): bounded, trimmed, none empty. */
function labels(v: unknown, maxCount: number, maxLen: number): string[] | null {
  if (!Array.isArray(v) || v.length > maxCount) return null;
  const out: string[] = [];
  for (const x of v) {
    if (!text(x, maxLen) || x.trim() === "") return null;
    out.push(x.trim());
  }
  return out;
}
/** Only the bundled starter photographs. Anything else would be an arbitrary URL. */
const SRC =
  /^(\/images\/products\/[a-z0-9-]+\.webp|\/api\/item-image\/[a-z0-9-]{1,40}\?v=\d{1,15})$/;

type CatalogResult =
  | { ok: true; catalog: Catalog }
  | { ok: false; error: string };

/**
 * The saved list is checked as strictly as a sale, and for the same reason: it
 * arrives from a browser. Ids must be unique because they key the register's
 * tiles, and `src` is limited to the bundled pictures so a request cannot plant
 * a URL that the register would then try to load.
 */
export function parseCatalog(body: unknown): CatalogResult {
  if (!isObj(body) || !Array.isArray(body.categories))
    return { ok: false, error: "Body must contain categories." };
  if (body.categories.length > LIMITS.categories)
    return { ok: false, error: `At most ${LIMITS.categories} categories.` };

  const seen = new Set<string>();
  const claim = (id: string) => (seen.has(id) ? false : (seen.add(id), true));

  // Named size options, shared by categories and items.
  const rawSets = body.sizeSets === undefined ? [] : body.sizeSets;
  if (!Array.isArray(rawSets) || rawSets.length > LIMITS.sizeSets)
    return { ok: false, error: `At most ${LIMITS.sizeSets} size options.` };
  const sizeSets: SizeSet[] = [];
  for (const raw of rawSets) {
    if (
      !isObj(raw) ||
      typeof raw.id !== "string" ||
      !ID.test(raw.id) ||
      !claim(raw.id) ||
      !text(raw.name, LIMITS.setName) ||
      raw.name.trim() === ""
    )
      return { ok: false, error: "A size option needs a name." };
    const sizes = labels(raw.sizes, LIMITS.sizes, LIMITS.size);
    if (!sizes) return { ok: false, error: "Size option sizes are invalid." };
    sizeSets.push({ id: raw.id, name: raw.name.trim(), sizes });
  }
  // A choice that points at a size option that no longer exists is dropped.
  const knownSet = (v: unknown) =>
    typeof v === "string" && sizeSets.some((s) => s.id === v) ? v : undefined;
  let items = 0;
  const categories: CatalogCategory[] = [];

  for (const rawCat of body.categories) {
    if (!isObj(rawCat)) return { ok: false, error: "A category is invalid." };
    if (
      typeof rawCat.id !== "string" ||
      !ID.test(rawCat.id) ||
      !claim(rawCat.id)
    )
      return { ok: false, error: "A category id is missing or repeated." };
    if (!text(rawCat.title, LIMITS.title) || rawCat.title.trim() === "")
      return { ok: false, error: "Every category needs a name." };

    const sizes = labels(rawCat.sizes, LIMITS.sizes, LIMITS.size);
    if (!sizes) return { ok: false, error: "Sizes are invalid." };
    // Optional, so a list saved before colours existed is still accepted.
    const colors =
      rawCat.colors === undefined
        ? []
        : labels(rawCat.colors, LIMITS.colors, LIMITS.color);
    if (!colors) return { ok: false, error: "Colours are invalid." };
    const catSet = knownSet(rawCat.sizeSet);

    if (!Array.isArray(rawCat.items))
      return { ok: false, error: "A category has no item list." };
    const list: CatalogItem[] = [];
    for (const rawItem of rawCat.items) {
      if (++items > LIMITS.itemsTotal)
        return { ok: false, error: `At most ${LIMITS.itemsTotal} items.` };
      if (!isObj(rawItem)) return { ok: false, error: "An item is invalid." };
      if (
        typeof rawItem.id !== "string" ||
        !ID.test(rawItem.id) ||
        !claim(rawItem.id)
      )
        return { ok: false, error: "An item id is missing or repeated." };
      if (!text(rawItem.name, LIMITS.name) || rawItem.name.trim() === "")
        return { ok: false, error: "Every item needs a name." };
      if (rawItem.price !== null && !int(rawItem.price, 1, 1_000_000))
        return { ok: false, error: "A price must be whole rupees, or empty." };
      if (
        rawItem.cost !== undefined &&
        rawItem.cost !== null &&
        !int(rawItem.cost, 1, 1_000_000)
      )
        return { ok: false, error: "A cost must be whole rupees, or empty." };
      // Optional: absent means "use the category's sizes".
      const ownSizes =
        rawItem.sizes === undefined || rawItem.sizes === null
          ? undefined
          : labels(rawItem.sizes, LIMITS.sizes, LIMITS.size);
      if (ownSizes === null)
        return { ok: false, error: "An item's sizes are invalid." };
      if (
        rawItem.src !== undefined &&
        (typeof rawItem.src !== "string" || !SRC.test(rawItem.src))
      )
        return { ok: false, error: "An item picture is not allowed." };
      list.push({
        id: rawItem.id,
        name: rawItem.name.trim(),
        price: rawItem.price as number | null,
        ...(typeof rawItem.cost === "number" ? { cost: rawItem.cost } : {}),
        ...(ownSizes ? { sizes: ownSizes } : {}),
        ...(knownSet(rawItem.sizeSet)
          ? { sizeSet: knownSet(rawItem.sizeSet) }
          : {}),
        ...(typeof rawItem.src === "string" ? { src: rawItem.src } : {}),
      });
    }
    categories.push({
      id: rawCat.id,
      title: rawCat.title.trim(),
      sizes,
      ...(catSet ? { sizeSet: catSet } : {}),
      colors,
      items: list,
    });
  }
  return {
    ok: true,
    catalog: { categories, ...(sizeSets.length ? { sizeSets } : {}) },
  };
}

export const REVIEW_MAX = 500;

/** What a customer sends: a whole-number rating, an optional comment, and consent. */
export function parseReview(
  body: unknown,
):
  | { ok: true; rating: number; comment: string; showPublic: boolean }
  | { ok: false; error: string } {
  if (!isObj(body)) return { ok: false, error: "Malformed request." };
  if (!int(body.rating, 1, 5))
    return { ok: false, error: "Pick 1 to 5 stars." };
  if (body.comment !== undefined && !text(body.comment, REVIEW_MAX + 200))
    return { ok: false, error: "That comment is too long." };
  const comment = typeof body.comment === "string" ? body.comment.trim() : "";
  if (comment.length > REVIEW_MAX)
    return { ok: false, error: `Keep it to ${REVIEW_MAX} characters.` };
  if (body.showPublic !== undefined && typeof body.showPublic !== "boolean")
    return { ok: false, error: "Malformed request." };
  return {
    ok: true,
    rating: body.rating as number,
    comment,
    showPublic: body.showPublic === true,
  };
}
