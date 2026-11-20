import { NextResponse } from "next/server";
import { noStore, requestHasSession, sameOrigin } from "@/lib/guard";
import { withProof } from "@/lib/receiptlink";
import {
  available,
  consumeStock,
  findSale,
  returnStock,
  setSaleCancelled,
} from "@/lib/store";
import { parseCancelReason } from "@/lib/validate";

/**
 * Staff cancel a bill, or bring a cancelled one back. Nothing is deleted: the bill
 * keeps its number and its details, and only gets a cancelled time and a reason.
 * Cancelling puts its pieces back into stock; restoring takes them out again.
 * Asking for what is already the case does nothing, so a retry never moves the
 * stock twice. Session required.
 */
const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: noStore });
const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return reply({ error: "Bad origin." }, 403);
  if (!requestHasSession(request))
    return reply({ error: "Sign in again." }, 401);
  if (!available()) return reply({ error: "storage-not-configured" }, 503);

  let body: { saleId?: unknown; cancel?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply({ error: "Malformed request." }, 400);
  }
  if (typeof body.saleId !== "string" || !UUID.test(body.saleId))
    return reply({ error: "Bad bill." }, 400);
  if (typeof body.cancel !== "boolean")
    return reply({ error: "Say whether to cancel or restore." }, 400);
  const reason = body.cancel ? parseCancelReason(body.reason) : null;
  if (body.cancel && reason === null)
    return reply({ error: "Give a short reason (2 to 200 characters)." }, 400);

  try {
    const id = body.saleId.toLowerCase();
    const sale = await findSale(id);
    if (!sale) return reply({ error: "Not found." }, 404);
    // Already as asked: nothing to do, and the stock must not move again.
    if (body.cancel === Boolean(sale.cancelledAt))
      return reply({ ok: true, sale: withProof(sale) });

    const updated = await setSaleCancelled(id, reason);
    if (!updated) return reply({ error: "Not found." }, 404);

    const pieces: Record<string, number> = {};
    for (const l of sale.lines)
      if (l.itemId) pieces[l.itemId] = (pieces[l.itemId] ?? 0) + l.qty;
    if (Object.keys(pieces).length > 0)
      try {
        if (body.cancel) await returnStock(pieces);
        else await consumeStock(pieces);
      } catch (err) {
        // The bill is already changed; a stock problem is logged, not fatal.
        console.error("[stall] could not move stock for a cancel:", err);
      }
    return reply({ ok: true, sale: withProof(updated) });
  } catch (err) {
    console.error("[stall] could not cancel the bill:", err);
    return reply(
      {
        error:
          "Could not cancel the bill. If this keeps happening, run migration 0007 in Supabase.",
      },
      502,
    );
  }
}
