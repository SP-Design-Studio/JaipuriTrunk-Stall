"use client";

import { useEffect, useState } from "react";
import { BUSINESS } from "@/lib/config";
import {
  receiptText,
  reviewText,
  waLink,
  waWebLink,
  type Templates,
} from "@/lib/messages";
import { receiptBase } from "@/lib/receiptBase";
import { prettyDate, prettyTime } from "@/lib/time";
import type { Sale } from "@/lib/types";
import Modal from "./Modal";
import { useToast } from "./Toasts";
import Receipt from "./Receipt";
import { useReceiptFiles } from "./useReceiptFiles";

/**
 * The receipt on screen, as an image and as a PDF, and the ways to send either.
 *
 * Both files are made as soon as the sheet opens and held in memory, because
 * iPad Safari only lets `navigator.share` run directly inside the tap that
 * called it: an `await` before it (to render the file, say) uses up the user
 * activation and the share sheet silently refuses to open. A button that was
 * pressed and did nothing is the worst thing a till can do at a busy stall, so
 * the buttons stay disabled until the files exist.
 *
 * Sent through the share sheet, WhatsApp receives the PNG as a photo and the PDF
 * as a document. A WhatsApp *link* cannot carry either — that is a limit of the
 * link, not of this app — so "Open WhatsApp chat" sends text, and the text
 * carries the customer's own receipt link, where they can view and download it
 * whenever they like.
 */
export default function ReceiptSheet({
  sale,
  fresh,
  templates,
  onReviewAsked,
  onEditPhone,
  onCancel,
  onClose,
}: {
  sale: Sale;
  templates: Templates | null;
  /** Called after the review link was sent, so Sales can show it as requested. */
  onReviewAsked?: () => void;
  /** Opens the form to correct this bill's phone number. */
  onEditPhone?: (sale: Sale) => void;
  /** Cancels this bill with a reason, or brings a cancelled one back (reason null). */
  onCancel?: (
    sale: Sale,
    reason: string | null,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  /** True straight after a sale, so the close button reads "Next customer". */
  fresh: boolean;
  onClose: () => void;
}) {
  const { ref, named, failed } = useReceiptFiles(sale);
  const toastOnce = useToast();
  const [note, setNote] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState("");
  const cancelled = Boolean(sale.cancelledAt);

  async function run(why: string | null) {
    if (!onCancel) return;
    setWorking(true);
    setProblem("");
    const r = await onCancel(sale, why);
    setWorking(false);
    if (!r.ok) setProblem(r.message);
  }
  const toast = toastOnce;
  useEffect(() => {
    if (failed)
      toast.error("Couldn’t make the receipt files. The sale is saved.");
  }, [failed, toast]);
  // Can this device share files at all? (iPad/iPhone yes; most desktops no.)
  const [canShareFiles] = useState(
    () =>
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({
        files: [new File(["x"], "r.png", { type: "image/png" })],
      }),
  );
  // The link is relative on the server. Customers get the public address if one
  // is set (NEXT_PUBLIC_RECEIPT_BASE_URL, e.g. https://stall.jaipuritrunk.com),
  // whatever address the till itself was opened on; otherwise the till's own.
  const base = receiptBase();
  const link = sale.receiptPath ? `${base}${sale.receiptPath}` : undefined;
  const reviewLink = sale.reviewPath ? `${base}${sale.reviewPath}` : undefined;

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setNote("Link copied.");
      toast.success("Receipt link copied.");
    } catch {
      setNote(link);
    }
  }

  function save(file: File) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoked late: Safari starts the download after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote(`Saved ${file.name} to Files.`);
    toast.success(`Saved ${file.name}.`);
  }

  function share(file: File | undefined) {
    if (!file) return;
    if (navigator.canShare?.({ files: [file] })) {
      navigator
        .share({
          files: [file],
          title: `${BUSINESS.name} receipt`,
          text: receiptText(sale, link, templates, reviewLink),
        })
        .catch(() => {
          // Dismissing the sheet rejects with AbortError. Not an error.
        });
    } else {
      // No share sheet (a desktop browser): the next best thing is the file.
      save(file);
    }
  }

  const ready = Boolean(named);
  const btn =
    "inline-flex min-h-12 w-full items-center justify-center px-4 text-sm font-semibold tracking-wide transition-colors disabled:opacity-45";
  const outline = `${btn} border-maroon/30 text-maroon border hover:bg-petal`;

  return (
    <Modal
      title={
        cancelled
          ? `Cancelled: ${sale.invoiceNo}`
          : fresh
            ? "Sale saved"
            : sale.invoiceNo
      }
      onClose={onClose}
      large
    >
      <div className="grid gap-4 md:grid-cols-[384px_1fr]">
        <div
          className="max-h-[38dvh] overflow-y-auto bg-petal/60 p-3 md:max-h-[72dvh]"
          data-files-ready={ready}
        >
          <div className="relative mx-auto w-[360px] max-w-full">
            <Receipt ref={ref} sale={sale} />
            {cancelled && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <span className="text-loss border-loss -rotate-12 border-4 px-4 py-1 text-4xl font-bold tracking-widest opacity-60">
                  CANCELLED
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2 md:self-start">
          {failed && (
            <p role="alert" className="text-maroon text-sm">
              Couldn’t make the receipt files. The sale is saved; close this and
              open it again from Sales.
            </p>
          )}
          {cancelled && (
            <div className="border-loss/40 bg-loss/5 space-y-1 border p-3 text-sm">
              <p className="text-loss font-semibold">
                Cancelled {prettyDate(sale.cancelledAt!)},{" "}
                {prettyTime(sale.cancelledAt!)}
              </p>
              <p className="text-ink/75">
                {sale.cancelReason || "No reason was given."}
              </p>
              <p className="text-ink/55 text-xs">
                It is not counted in takings or analysis, and its pieces went
                back into stock. The bill number stays on record. The customer’s
                link now says it was cancelled.
              </p>
              {onCancel && (
                <button
                  onClick={() => void run(null)}
                  disabled={working}
                  className="border-maroon/30 text-maroon hover:bg-petal mt-1 min-h-11 border px-4 text-sm font-semibold disabled:opacity-45"
                >
                  {working ? "Restoring…" : "Restore this bill"}
                </button>
              )}
              {problem && (
                <p role="alert" className="text-maroon text-xs">
                  {problem}
                </p>
              )}
            </div>
          )}
          {!cancelled && (
            <>
              <p className="text-olive/80 text-xs tracking-[0.18em] uppercase">
                Send the receipt
              </p>
              {/* Where the device can share files (an iPad or phone), one Share button
              per file: its share sheet already has Save to Files and Print. Where it
              can't (a desktop browser), Share would only download, so the buttons
              say Download instead. */}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["Image (PNG)", "png"],
                    ["PDF", "pdf"],
                  ] as const
                ).map(([label, kind]) => (
                  <button
                    key={kind}
                    onClick={() => share(named?.[kind])}
                    disabled={!ready}
                    className={`${btn} bg-maroon text-cream hover:bg-maroon-deep`}
                  >
                    {!ready
                      ? "Preparing…"
                      : canShareFiles
                        ? `Share ${label}`
                        : `Download ${label}`}
                  </button>
                ))}
              </div>
              {canShareFiles && (
                <p className="text-ink/50 text-xs">
                  To keep a copy or print it, choose Save to Files or Print in
                  the share sheet.
                </p>
              )}

              {onEditPhone && (
                <div className="border-maroon/15 flex items-center justify-between gap-2 border-t pt-2 text-sm">
                  <span className="text-ink/70 min-w-0 truncate">
                    {sale.customerPhone
                      ? `WhatsApp: ${sale.customerPhone}`
                      : "No WhatsApp number"}
                  </span>
                  <button
                    onClick={() => onEditPhone(sale)}
                    className="text-maroon min-h-11 shrink-0 px-2 underline"
                  >
                    {sale.customerPhone ? "Edit number" : "Add number"}
                  </button>
                </div>
              )}
              {!link && (
                <p role="alert" className="text-maroon text-sm">
                  No receipt link: RECEIPT_SECRET isn’t set on this server. Add
                  it (32+ random characters) to the environment, restart or
                  redeploy, and new receipts will carry the link.
                </p>
              )}
              {sale.customerPhone && (
                <a
                  href={waLink(
                    sale.customerPhone,
                    receiptText(sale, link, templates, reviewLink),
                  )}
                  className={`${btn} border-olive/40 text-olive hover:bg-olive/10 border`}
                >
                  Open WhatsApp (sends the receipt link)
                </a>
              )}
              {sale.customerPhone && (
                <a
                  href={waWebLink(
                    sale.customerPhone,
                    receiptText(sale, link, templates, reviewLink),
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="text-ink/60 hover:text-ink block text-center text-xs underline"
                >
                  WhatsApp app not opening? Use the web link
                </a>
              )}
              {link && (
                <button onClick={copyLink} className={outline}>
                  Copy receipt link
                </button>
              )}
              {/* The customer is also asked for a review when they open their bill;
              this is for a nudge later, or if they skipped it. */}
              {sale.customerPhone && reviewLink && (
                <a
                  href={waLink(
                    sale.customerPhone,
                    reviewText(sale, reviewLink, templates),
                  )}
                  onClick={() => {
                    // Note that this customer was asked, so Sales can show it.
                    void fetch("/api/review-request", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ saleId: sale.id }),
                      keepalive: true,
                    })
                      .then(() => onReviewAsked?.())
                      .catch(() => {});
                  }}
                  className={`${btn} border-olive/40 text-olive hover:bg-olive/10 border`}
                >
                  Ask for a review on WhatsApp
                </a>
              )}
            </>
          )}
          {!cancelled && onCancel && !cancelling && (
            <button
              onClick={() => setCancelling(true)}
              className="text-loss min-h-11 w-full text-sm underline"
            >
              Cancel this bill
            </button>
          )}
          {!cancelled && cancelling && (
            <div className="border-loss/40 space-y-2 border p-3">
              <p className="text-sm font-semibold">Cancel {sale.invoiceNo}?</p>
              <p className="text-ink/60 text-xs">
                It stops counting in takings and analysis, and its pieces go
                back into stock. The bill number is kept on record and you can
                restore it later from Sales, Cancelled.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Customer changed their mind",
                  "Wrong item or price",
                  "Entered twice",
                  "Test bill",
                ].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    aria-pressed={reason === r}
                    className={`min-h-9 border px-2.5 text-xs ${
                      reason === r
                        ? "border-maroon bg-maroon text-cream"
                        : "border-maroon/25 bg-white text-ink/70"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
                placeholder="Why is it being cancelled?"
                aria-label="Reason for cancelling"
                className="border-maroon/25 min-h-11 w-full border bg-white px-3 text-sm"
              />
              {problem && (
                <p role="alert" className="text-maroon text-xs">
                  {problem}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    setCancelling(false);
                    setProblem("");
                  }}
                  className={`${btn} border-maroon/30 text-maroon border`}
                >
                  Keep the bill
                </button>
                <button
                  onClick={() => void run(reason)}
                  disabled={working || reason.trim().length < 2}
                  className={`${btn} bg-loss text-cream`}
                >
                  {working ? "Cancelling…" : "Cancel bill"}
                </button>
              </div>
            </div>
          )}
          <button
            onClick={onClose}
            className={`${btn} text-ink/70 hover:text-ink`}
          >
            {fresh ? "Next customer" : "Close"}
          </button>
          <p className="text-ink/50 min-h-5 text-center text-xs">
            {note || "Saved to the cloud."}
          </p>
        </div>
      </div>
    </Modal>
  );
}
