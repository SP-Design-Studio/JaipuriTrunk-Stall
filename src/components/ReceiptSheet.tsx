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
import Icon from "./Icon";
import { exitCollapse } from "@/lib/exitGhost";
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
  /** The "More" list under the main actions. */
  const [more, setMore] = useState(false);
  /** The link was just copied: its tile shows a tick for a moment. */
  const [copied, setCopied] = useState(false);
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
      setNote("Link copied");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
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
  // The main button: solid maroon with a layer that sweeps across on hover.
  const primary =
    "group relative flex min-h-14 w-full items-center justify-between overflow-hidden rounded-xl bg-maroon px-5 text-[15px] font-medium tracking-wide text-cream transition-transform duration-300 active:scale-[0.99]";
  const sweep =
    "absolute inset-0 -translate-x-full bg-maroon-deep transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0";
  // A small square action: its picture above, its name below.
  const tile =
    "group flex min-h-[4.75rem] flex-col items-center justify-center gap-1.5 border border-maroon/20 text-[13px] font-medium tracking-wide text-maroon transition-[background-color,border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-maroon/50 hover:bg-petal disabled:opacity-50";
  const tileIcon =
    "size-[22px] transition-transform duration-300 group-hover:scale-110";
  // A quiet outlined button, for the smaller actions.
  const quiet =
    "border-maroon/25 text-maroon hover:bg-petal inline-flex min-h-11 items-center justify-center border px-3 text-[13px] font-medium tracking-wide transition-colors disabled:opacity-45";
  // A row inside the More list.
  const row =
    "flex min-h-12 w-full items-center gap-3 text-left text-sm text-ink/80 transition-colors hover:text-maroon";
  const chev = "text-ink/35 size-4";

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
      still
    >
      <div className="grid gap-4 md:grid-cols-[384px_1fr]">
        <div
          className="bg-petal/60 relative max-h-[38dvh] overflow-y-auto rounded-xl p-3 md:max-h-[72dvh]"
          data-files-ready={ready}
        >
          <div className="relative mx-auto w-[360px] max-w-full">
            <Receipt ref={ref} sale={sale} />
            {cancelled && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <span className="stamp-in text-loss border-loss -rotate-12 border-4 px-4 py-1 text-4xl font-bold tracking-widest opacity-60">
                  CANCELLED
                </span>
              </div>
            )}
          </div>
          {/* The slip is revealed from the top, as if printing. This cover sits
              beside the receipt, not around it, so the image made of the receipt
              is never affected. */}
          <div
            aria-hidden="true"
            className="print-cover pointer-events-none absolute inset-0"
          />
        </div>

        <div className="sheet-rise flex flex-col gap-4 md:self-start">
          {failed && (
            <p role="alert" className="text-maroon text-sm">
              Couldn’t make the receipt files. The sale is saved; close this and
              open it again from Sales.
            </p>
          )}

          {cancelled && (
            <div className="reg-rise border-loss/40 bg-loss/5 space-y-2 border p-4 text-sm">
              <p className="text-loss flex items-center gap-2 font-semibold">
                <Icon name="ban" className="size-4" />
                Cancelled {prettyDate(sale.cancelledAt!)},{" "}
                {prettyTime(sale.cancelledAt!)}
              </p>
              <p className="text-ink/80">
                {sale.cancelReason || "No reason was given."}
              </p>
              <p className="text-ink/55 text-xs leading-relaxed">
                It is not counted in takings or analysis, and its pieces went
                back into stock. The bill number stays on record. The customer’s
                link now says it was cancelled.
              </p>
              {onCancel && (
                <button
                  onClick={() => void run(null)}
                  disabled={working}
                  className={`${quiet} mt-1 gap-2 px-4`}
                >
                  <Icon name="undo" className="size-4" />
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
              {/* Who it goes to: an initial, the name, the number, and a pencil. */}
              <div className="flex items-center gap-3.5">
                <span
                  aria-hidden="true"
                  className="font-display bg-maroon text-cream grid size-12 shrink-0 place-items-center rounded-full text-xl"
                >
                  {(sale.customerName || "W").trim().charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-maroon truncate text-xl leading-tight">
                    {sale.customerName || "Walk-in"}
                  </p>
                  <p className="text-ink/55 num mt-0.5 flex items-center gap-1.5 truncate text-sm">
                    <Icon name="phone" className="size-3.5 shrink-0" />
                    {sale.customerPhone || "No WhatsApp number yet"}
                  </p>
                </div>
                {onEditPhone && (
                  <button
                    onClick={() => onEditPhone(sale)}
                    aria-label={
                      sale.customerPhone
                        ? "Edit the WhatsApp number"
                        : "Add a WhatsApp number"
                    }
                    title={sale.customerPhone ? "Edit number" : "Add number"}
                    className="text-ink/55 hover:text-maroon hover:bg-petal grid size-11 shrink-0 place-items-center transition-colors"
                  >
                    <Icon name="pencil" className="size-[18px]" />
                  </button>
                )}
              </div>

              {/* The one thing to do: send it. A solid layer sweeps across on hover. */}
              {sale.customerPhone ? (
                <a
                  href={waLink(
                    sale.customerPhone,
                    receiptText(sale, link, templates, reviewLink),
                  )}
                  className={primary}
                >
                  <span aria-hidden="true" className={sweep} />
                  <span className="relative flex items-center gap-3">
                    <Icon name="send" className="size-5" />
                    Send on WhatsApp
                  </span>
                  <span
                    aria-hidden="true"
                    className="bg-cream/15 relative grid size-8 place-items-center rounded-full transition-transform duration-500 group-hover:translate-x-1"
                  >
                    <Icon name="arrow" className="size-4" />
                  </span>
                </a>
              ) : (
                <button
                  onClick={() => share(named?.png)}
                  disabled={!ready}
                  className={`${primary} disabled:opacity-60`}
                >
                  <span aria-hidden="true" className={sweep} />
                  <span className="relative flex items-center gap-3">
                    <Icon name="send" className="size-5" />
                    {!ready
                      ? "Preparing…"
                      : canShareFiles
                        ? "Share the receipt"
                        : "Download the receipt"}
                  </span>
                  <span
                    aria-hidden="true"
                    className="bg-cream/15 relative grid size-8 place-items-center rounded-full transition-transform duration-500 group-hover:translate-x-1"
                  >
                    <Icon name="arrow" className="size-4" />
                  </span>
                </button>
              )}
              {!link && (
                <p role="alert" className="text-maroon text-sm">
                  No receipt link: RECEIPT_SECRET isn’t set on this server. Add
                  it (32+ random characters) to the environment, restart or
                  redeploy, and new receipts will carry the link.
                </p>
              )}

              {/* Keep a copy: three tiles, each with its own picture. */}
              <div>
                <p className="text-ink/45 mb-2 text-[11px] tracking-[0.24em] uppercase">
                  Keep a copy
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      ["Image", "png", "image"],
                      ["PDF", "pdf", "doc"],
                    ] as const
                  ).map(([label, kind, icon]) => (
                    <button
                      key={kind}
                      onClick={() => share(named?.[kind])}
                      disabled={!ready}
                      className={tile}
                    >
                      {ready ? (
                        <Icon name={icon} className={tileIcon} />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="border-maroon/25 border-t-maroon size-5 animate-spin rounded-full border-2"
                        />
                      )}
                      {label}
                    </button>
                  ))}
                  <button
                    onClick={() => void copyLink()}
                    disabled={!link}
                    className={tile}
                  >
                    <span key={String(copied)} className="reg-bump">
                      <Icon
                        name={copied ? "check" : "link"}
                        className={`${tileIcon} ${copied ? "text-gain" : ""}`}
                      />
                    </span>
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              </div>

              {/* Everything else: one quiet row that opens smoothly. */}
              {(sale.customerPhone || onCancel) && !cancelling && (
                <div className="border-maroon/15 border-t">
                  <button
                    onClick={() => setMore((m) => !m)}
                    aria-expanded={more}
                    className="text-ink/65 hover:text-maroon flex min-h-12 w-full items-center justify-between text-sm transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon name="dots" className="size-5" />
                      More options
                    </span>
                    <Icon
                      name="down"
                      className={`size-4 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${more ? "rotate-180" : ""}`}
                    />
                  </button>
                  <div
                    inert={!more}
                    className={`grid transition-[grid-template-rows] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${more ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
                  >
                    <ul
                      className={`divide-maroon/10 overflow-hidden transition-opacity duration-500 ${more ? "opacity-100" : "opacity-0"} divide-y`}
                    >
                      {sale.customerPhone && reviewLink && (
                        <li>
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
                            className={row}
                          >
                            <Icon name="star" className="size-[18px]" />
                            <span className="flex-1">
                              Ask for a review on WhatsApp
                            </span>
                            <Icon name="right" className={chev} />
                          </a>
                        </li>
                      )}
                      {sale.customerPhone && (
                        <li>
                          <a
                            href={waWebLink(
                              sale.customerPhone,
                              receiptText(sale, link, templates, reviewLink),
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className={row}
                          >
                            <Icon name="globe" className="size-[18px]" />
                            <span className="flex-1">
                              Open WhatsApp on the web instead
                            </span>
                            <Icon name="right" className={chev} />
                          </a>
                        </li>
                      )}
                      {onCancel && (
                        <li>
                          <button
                            onClick={() => {
                              setMore(false);
                              setCancelling(true);
                            }}
                            className={`${row} text-loss`}
                          >
                            <Icon name="ban" className="size-[18px]" />
                            <span className="flex-1">Cancel this bill</span>
                            <Icon name="right" className={chev} />
                          </button>
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              )}
            </>
          )}

          {!cancelled && cancelling && (
            <div
              ref={exitCollapse}
              className="reg-rise border-loss/40 space-y-3 border p-4"
            >
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Icon name="ban" className="text-loss size-4" />
                  Cancel {sale.invoiceNo}?
                </p>
                <p className="text-ink/60 mt-1 text-xs leading-relaxed">
                  It stops counting in takings and analysis, and its pieces go
                  back into stock. The bill number is kept on record and you can
                  restore it later from Sales, Cancelled.
                </p>
              </div>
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
                    className={`min-h-9 rounded-lg border px-3 text-xs transition-colors ${
                      reason === r
                        ? "border-maroon bg-maroon text-cream"
                        : "border-maroon/25 text-ink/70 hover:border-maroon/60"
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
                placeholder="Or say why in your own words"
                aria-label="Reason for cancelling"
                className="border-maroon/25 focus:border-maroon placeholder:text-ink/35 min-h-11 w-full rounded-none border-0 border-b bg-transparent px-0 text-sm outline-none"
              />
              {problem && (
                <p role="alert" className="text-maroon text-xs">
                  {problem}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => {
                    setCancelling(false);
                    setProblem("");
                  }}
                  className={`${quiet} gap-2`}
                >
                  Keep the bill
                </button>
                <button
                  onClick={() => void run(reason)}
                  disabled={working || reason.trim().length < 2}
                  className="bg-loss text-cream inline-flex min-h-11 items-center justify-center gap-2 px-3 text-[13px] font-semibold tracking-wide transition-opacity disabled:opacity-40"
                >
                  <Icon name="ban" className="size-4" />
                  {working ? "Cancelling…" : "Cancel bill"}
                </button>
              </div>
            </div>
          )}

          {/* Done. After a sale this is the way on to the next customer. */}
          <div className="mt-1 flex flex-col gap-2">
            <button
              onClick={onClose}
              className={
                fresh && !cancelled
                  ? "border-maroon/30 text-maroon hover:bg-petal group flex min-h-12 w-full items-center justify-between border px-5 text-sm font-semibold tracking-wide transition-colors"
                  : "text-ink/60 hover:text-maroon flex min-h-11 w-full items-center justify-center text-sm tracking-wide transition-colors"
              }
            >
              {fresh && !cancelled ? (
                <>
                  <span>Next customer</span>
                  <Icon
                    name="arrow"
                    className="size-[18px] transition-transform duration-500 group-hover:translate-x-1"
                  />
                </>
              ) : (
                "Close"
              )}
            </button>
            <p className="text-ink/45 flex items-center justify-center gap-2 text-xs">
              <span
                aria-hidden="true"
                className="bg-gain soft-pulse size-1.5 rounded-full"
              />
              {note || "Saved to the cloud"}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
