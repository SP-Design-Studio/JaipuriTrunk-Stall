"use client";

import Settings from "./Settings";
import { useTemplates } from "./useTemplates";
import { useUpiQr } from "./useUpiQr";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BUSINESS } from "@/lib/config";
import type { Sale } from "@/lib/types";
import EditPhone from "./EditPhone";
import ManageItems from "./ManageItems";
import ReceiptSheet from "./ReceiptSheet";
import Register from "./Register";
import Analysis from "./Analysis";
import Arrival from "./Arrival";
import OpeningScreen from "./OpeningScreen";
import { DEPART_KEY, arrivingNow, calmMotion, leaveNote } from "@/lib/fly";
import { useHandOff } from "./Handover";
import CountMoney from "./CountMoney";
import Icon, { type IconName } from "./Icon";
import { dayKey, todayKey } from "@/lib/time";
import { greetingFor } from "@/lib/greeting";
import { useRegisterTheme } from "@/lib/useRegisterTheme";
import Sales from "./Sales";
import SessionExpired from "./SessionExpired";
import { ToastProvider, useToast } from "./Toasts";
import { useCatalog } from "./useCatalog";
import { useStalls } from "./useStalls";
import { useReviews } from "./useReviews";
import { useSessionWatch } from "./useSessionWatch";
import { useStock } from "./useStock";
import { useSales, type SaveResult } from "./useSales";
import Modal from "./Modal";
import { useOfflineReady } from "./useOfflineReady";

function Gate({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-cream grid h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <h1 className="font-display text-maroon text-3xl">{title}</h1>
        <div className="text-ink/70 mt-4 space-y-4 text-base leading-relaxed">
          {children}
        </div>
      </div>
    </div>
  );
}

const gateButton =
  "bg-maroon text-cream hover:bg-maroon-deep inline-flex min-h-12 items-center px-6 font-semibold";

/** The till, with its toasts. */
export default function Pos() {
  return (
    <ToastProvider>
      <PosScreen />
    </ToastProvider>
  );
}

/** Wraps a page so it eases in whenever you switch to it. */
function Page({ children }: { children: React.ReactNode }) {
  return <div className="page-in flex min-h-0 flex-1 flex-col">{children}</div>;
}

function PosScreen() {
  const router = useRouter();
  const toast = useToast();
  /** Just signed in: the monogram flies into the header (see Arrival). */
  const [arriving] = useState(arrivingNow);
  const handOff = useHandOff();
  /** Light or dark for the whole till, chosen in Settings. */
  const [theme] = useRegisterTheme();
  const [greeting, setGreeting] = useState(() => greetingFor(new Date()));
  useEffect(() => {
    // Keeps "Good morning" honest through the day.
    const t = window.setInterval(
      () => setGreeting(greetingFor(new Date())),
      5 * 60_000,
    );
    return () => window.clearInterval(t);
  }, []);
  const {
    sales,
    cancelled,
    everything,
    conn,
    refresh,
    save,
    pending,
    flush,
    retryWaiting,
    discardWaiting,
    clear,
    patch,
    setCancelled,
  } = useSales();
  const items = useCatalog();
  const qr = useUpiQr();
  const templates = useTemplates();
  const stallList = useStalls();
  const stockApi = useStock();
  // Whether this iPad could open the till with no signal: checked, not assumed.
  const offline = useOfflineReady();
  // The bill whose phone number is being corrected, if the form is open.
  const [editingPhone, setEditingPhone] = useState<Sale | null>(null);
  /** The list of offline sales the cloud turned down, when open. */
  const [stuckOpen, setStuckOpen] = useState(false);
  const reviewsApi = useReviews();
  // A session that has timed out locks the whole till (see SessionExpired).
  const session = useSessionWatch(conn === "signedOut");
  const [view, setView] = useState<
    "register" | "sales" | "analysis" | "items" | "settings"
  >("register");
  /** Bumped after each sale: the Register clears its bill when this changes. */
  const [till, setTill] = useState(0);
  const [receipt, setReceipt] = useState<{ sale: Sale; fresh: boolean } | null>(
    null,
  );

  /** A receipt exists only for a sale the database has confirmed. */
  async function onSave(sale: Sale): Promise<SaveResult> {
    const result = await save(sale);
    if (result.status === "saved") {
      // The Register shows the sale as done for a beat, then asks for the receipt.
      toast.success(`Sale saved · ${result.sale.invoiceNo}`);
      // The server has lowered the counts; pick up the new numbers.
      void stockApi.refresh();
    } else if (result.status === "queued") {
      toast.info(
        "No signal: sale kept on this iPad. It uploads by itself when the signal is back.",
      );
    } else {
      toast.error(`Sale not saved: ${result.message}`);
    }
    return result;
  }

  // Say so when the cloud is lost, and when it is back.
  const lastConn = useRef(conn);
  useEffect(() => {
    const was = lastConn.current;
    lastConn.current = conn;
    if (conn === "down" && was !== "down")
      toast.error(
        "Can’t reach the cloud. Sales are kept on this iPad until it’s back.",
      );
    else if (conn === "ok" && was === "down") toast.success("Back online.");
    else if (conn === "signedOut" && was !== "signedOut")
      toast.warning("You’ve been signed out. Sign in again to keep selling.");
  }, [conn, toast]);

  // The item list is saved as it is edited; a failure must not go unnoticed.
  const saveKind = items.save.kind;
  const lastSave = useRef(saveKind);
  useEffect(() => {
    if (saveKind === "failed" && lastSave.current !== "failed")
      toast.error(
        "The item list wasn’t saved. Check the connection and retry.",
      );
    lastSave.current = saveKind;
  }, [saveKind, toast]);

  /**
   * After a failure that may have reached the server, ask it. If the sale is
   * there, that is the answer and the receipt opens; only if it is certainly
   * not there is it safe to let the bill be changed and sent again.
   */
  async function onCheck(sale: Sale): Promise<"saved" | "missing" | "unknown"> {
    const list = await refresh();
    if (!list) return "unknown";
    const stored = list.find((s) => s.id === sale.id);
    if (stored) {
      setReceipt({ sale: stored, fresh: true });
      void stockApi.refresh();
      return "saved";
    }
    return "missing";
  }

  /** Cancels a bill, or brings it back; the open receipt then shows the new state. */
  async function cancelBill(sale: Sale, reason: string | null) {
    const r = await setCancelled(sale, reason);
    if (!r.ok) return r;
    setReceipt((cur) => (cur ? { ...cur, sale: r.sale } : cur));
    toast.success(
      reason === null
        ? `${sale.invoiceNo} restored`
        : `${sale.invoiceNo} cancelled`,
    );
    // Cancelling puts the pieces back into stock (and restoring takes them out).
    void stockApi.refresh();
    return { ok: true as const };
  }

  function closeReceipt() {
    if (receipt?.fresh) setTill((n) => n + 1);
    setReceipt(null);
  }

  async function signOut() {
    // The monogram leaves the header for the middle of a maroon screen; the
    // sign-in page then lands it back on its own monogram (see Handover). The
    // session ends only AFTER that: while it plays, a refresh that got a "signed
    // out" answer would throw up the lock screen and hide the header mid-flight.
    if (!calmMotion() && leaveNote(DEPART_KEY))
      await handOff.run(
        document.querySelector<HTMLElement>("[data-till-mark]"),
        "Closing the till",
      );
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    // The shop's lists leave the iPad with the person. Sales still waiting to
    // upload stay: they are money taken, and go up after the next sign-in.
    navigator.serviceWorker?.controller?.postMessage("clear-data");
    router.replace("/login");
  }

  if (items.phase === "loading") {
    return <OpeningScreen />;
  }
  if (items.phase === "notSetUp") {
    return (
      <Gate title="Cloud storage isn’t set up">
        <p>
          This till keeps everything in the database and nothing on the iPad, so
          it can’t open without one.
        </p>
        <p className="text-sm">
          Set <code>SUPABASE_URL</code> and{" "}
          <code>SUPABASE_SERVICE_ROLE_KEY</code> for this deployment, run the
          files in <code>supabase/migrations</code>, then redeploy.
        </p>
      </Gate>
    );
  }
  if (items.phase === "signedOut") {
    return (
      <Gate title="Signed out">
        <a href="/login" className={gateButton}>
          Sign in again
        </a>
      </Gate>
    );
  }
  if (items.phase === "unreachable" || !items.catalog) {
    return (
      <Gate title="Can’t reach the cloud">
        <p>
          Check the Wi-Fi or the hotspot. Once the till has been opened with
          internet, it opens and sells without it too.
        </p>
        <button onClick={() => void items.reload()} className={gateButton}>
          Try again
        </button>
      </Gate>
    );
  }

  const stall = (stallList.stalls ?? []).find(
    (x) => x.id === stallList.currentId,
  );

  const waiting = pending.filter((w) => !w.problem).length;
  const stuck = pending.length - waiting;
  const status =
    stuck > 0
      ? {
          warn: true,
          text: `${stuck} offline ${stuck === 1 ? "sale" : "sales"} not accepted · tap`,
        }
      : waiting > 0
        ? {
            warn: true,
            text: `${waiting} ${waiting === 1 ? "sale" : "sales"} waiting to upload`,
          }
        : conn === "signedOut"
          ? { warn: true, text: "Signed out" }
          : conn === "down"
            ? { warn: true, text: "Can’t reach the cloud" }
            : items.save.kind === "failed"
              ? { warn: true, text: "Item list not saved · tap to retry" }
              : items.save.kind === "saving"
                ? { warn: false, text: "Saving…" }
                : { warn: false, text: "Connected" };

  const nav = (on: boolean) =>
    `relative inline-flex min-h-11 flex-1 items-center justify-center gap-2 px-3 text-[12px] font-medium tracking-[0.14em] uppercase transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:origin-left after:bg-sage after:transition-transform after:duration-500 after:ease-[cubic-bezier(0.16,1,0.3,1)] sm:flex-none sm:px-4 ${
      on
        ? "text-cream after:scale-x-100"
        : "text-petal/65 hover:text-cream after:scale-x-0"
    }`;

  const today = (() => {
    const k = todayKey();
    // Sales waiting on the iPad count too: the money is in the till.
    const list = [
      ...sales,
      ...pending
        .map((w) => w.sale)
        .filter((p) => !sales.some((x) => x.id === p.id)),
    ].filter((x) => dayKey(x.createdAt) === k);
    return { total: list.reduce((n, x) => n + x.total, 0), bills: list.length };
  })();

  const tabs: {
    id: typeof view;
    label: string;
    icon: IconName;
    go: () => void;
  }[] = [
    {
      id: "register",
      label: "Register",
      icon: "bag",
      go: () => setView("register"),
    },
    {
      id: "sales",
      label: "Sales",
      icon: "receipt",
      go: () => {
        setView("sales");
        void refresh();
        void stockApi.refresh();
        void reviewsApi.refresh();
      },
    },
    {
      id: "analysis",
      label: "Analysis",
      icon: "chart",
      go: () => {
        setView("analysis");
        void refresh();
        void reviewsApi.refresh();
      },
    },
    { id: "items", label: "Items", icon: "box", go: () => setView("items") },
    {
      id: "settings",
      label: "Settings",
      icon: "sliders",
      go: () => setView("settings"),
    },
  ];

  /** After signing in again, pick up anything that changed while locked. */
  function onSignedIn() {
    session.signedIn();
    void refresh();
    void stockApi.refresh();
    void reviewsApi.refresh();
  }

  return (
    <div data-theme={theme} className="contents">
      {session.signedOut && <SessionExpired onSignedIn={onSignedIn} />}
      {stuckOpen && (
        <Modal
          title="Offline sales not accepted"
          onClose={() => setStuckOpen(false)}
          wide
        >
          <p className="text-ink/70 mb-3 text-sm">
            These were rung up without signal and the cloud turned them down.
            They are still on this iPad. Try again, or ring the sale up again
            and remove the old one.
          </p>
          <ul className="divide-maroon/10 divide-y">
            {pending
              .filter((w) => w.problem)
              .map((w) => (
                <li key={w.sale.id} className="space-y-2 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">
                      {w.sale.customerName} ·{" "}
                      {new Date(w.sale.createdAt).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="num">
                      ₹{w.sale.total.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <p className="text-maroon text-sm">{w.problem}</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => retryWaiting(w.sale.id)}
                      className="border-maroon/30 text-maroon min-h-11 flex-1 border px-3 text-sm"
                    >
                      Try again
                    </button>
                    <button
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove ${w.sale.customerName}'s ₹${w.sale.total} sale from this iPad? This can't be undone.`,
                          )
                        )
                          discardWaiting(w.sale.id);
                      }}
                      className="text-loss min-h-11 flex-1 px-3 text-sm underline"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        </Modal>
      )}
      <div
        // Hidden and unreachable while locked, but still mounted, so a bill being
        // rung up survives the sign-in.
        inert={session.signedOut}
        aria-hidden={session.signedOut}
        className={`${arriving ? "" : "till-enter"} bg-cream text-ink fixed inset-0 flex flex-col overflow-clip ${session.signedOut ? "invisible" : ""}`}
      >
        <header className="till-header till-bar text-petal flex flex-wrap items-center justify-between gap-x-4 px-3 py-1 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:px-5 sm:py-2.5">
          {/* Three columns on wider screens, so the menu sits in the exact middle
            whatever the widths of the name and the status on either side. */}
          <div className="flex min-w-0 items-center gap-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/monogram-orange.png"
              alt=""
              data-till-mark
              className="h-9 w-auto sm:h-11"
            />
            <div className="min-w-0 leading-tight">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/wordmark-orange.png"
                alt={BUSINESS.name}
                className="h-4 w-auto sm:h-[1.15rem]"
              />
              {/* A greeting and where the till is today: a little company for the day. */}
              <p className="text-petal/60 mt-1.5 flex min-w-0 items-center gap-2 text-[11px] tracking-[0.1em]">
                <span className="hidden shrink-0 sm:inline">{greeting}</span>
                {stall ? (
                  <button
                    onClick={() => setView("settings")}
                    className="text-cream hover:text-sage flex min-w-0 items-center gap-1.5 truncate font-medium tracking-[0.12em] uppercase transition-colors sm:before:mr-0.5 sm:before:text-petal/35 sm:before:content-['·']"
                    title="Current stall — tap to change in Settings"
                  >
                    <span className="truncate">{stall.name}</span>
                  </button>
                ) : (stallList.stalls?.length ?? 0) > 0 ? (
                  <button
                    onClick={() => setView("settings")}
                    className="max-w-40 truncate bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-amber-950"
                    title="Bills aren’t being recorded against any stall"
                  >
                    No stall started
                  </button>
                ) : (
                  <span className="text-petal/60 uppercase">Stall</span>
                )}
              </p>
            </div>
          </div>

          <nav
            className="order-last flex w-full sm:order-none sm:w-auto sm:justify-self-center"
            aria-label="Sections"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={t.go}
                aria-current={view === t.id ? "page" : undefined}
                className={nav(view === t.id)}
              >
                <Icon name={t.icon} className="size-[18px]" />
                <span className="hidden min-[420px]:inline">{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:justify-self-end sm:gap-4">
            {/* Today at a glance: opens the bills. */}
            <button
              onClick={tabs[1].go}
              className="border-petal/15 hover:border-sage/60 hidden min-h-11 items-center gap-3 border px-3.5 text-left transition-colors lg:flex"
              title="Today's takings. Tap for the bills."
            >
              <span className="text-petal/55 text-[10px] tracking-[0.22em] uppercase">
                Today
              </span>
              <span className="font-display text-cream num text-lg leading-none">
                <CountMoney value={today.total} />
              </span>
              <span className="text-petal/55 num text-xs">
                {today.bills} {today.bills === 1 ? "bill" : "bills"}
              </span>
            </button>
            {offline !== "off" && (
              <button
                onClick={() =>
                  offline === "ready"
                    ? toast.success(
                        "Ready offline: this iPad has the till, items, prices and photos. It opens and sells with no signal. Sales upload when it's back.",
                      )
                    : offline === "unsupported"
                      ? toast.warning(
                          "This browser can't keep the till offline. Open the till in Safari (not private browsing) with internet once.",
                        )
                      : offline === "preparing"
                        ? toast.info(
                            "Storing the till on this iPad. Keep it open with internet for a minute.",
                          )
                        : toast.warning(
                            "Not ready offline yet. Open the till with internet and keep it open for a minute.",
                          )
                }
                className={`inline-flex min-h-11 items-center gap-2 text-xs ${offline === "ready" ? "text-sage" : "text-blush"}`}
                aria-label={
                  offline === "ready"
                    ? "Ready offline"
                    : offline === "unsupported"
                      ? "Offline not available in this browser"
                      : offline === "preparing"
                        ? "Getting ready offline"
                        : "Not ready offline"
                }
              >
                <span aria-hidden="true">
                  {offline === "ready" ? "✓" : "!"}
                </span>
                <span className="hidden md:inline">
                  {offline === "ready"
                    ? "Ready offline"
                    : offline === "unsupported"
                      ? "Online only · use Safari"
                      : offline === "preparing"
                        ? "Getting ready offline…"
                        : "Not ready offline"}
                </span>
              </button>
            )}
            <button
              onClick={() =>
                stuck > 0
                  ? setStuckOpen(true)
                  : items.save.kind === "failed"
                    ? items.retry()
                    : waiting > 0
                      ? void flush()
                      : void refresh()
              }
              className={`inline-flex min-h-11 items-center gap-2 text-xs ${status.warn ? "text-blush" : "text-petal/60"}`}
              aria-label={`${status.text}. Tap to check again.`}
            >
              <span
                className={`size-2 rounded-full ${status.warn ? "bg-blush" : "soft-pulse bg-sage"}`}
                aria-hidden="true"
              />
              <span className={status.warn ? "" : "hidden xl:inline"}>
                {status.text}
              </span>
            </button>
            {/* Sign out is something you must be able to find: a clear button, not a whisper. */}
            <button
              onClick={signOut}
              className="border-petal/30 text-cream hover:border-sage hover:text-sage group inline-flex min-h-11 items-center gap-2 border px-3.5 text-[12px] font-medium tracking-[0.14em] uppercase transition-colors"
            >
              <Icon
                name="logout"
                className="size-[18px] transition-transform duration-300 group-hover:translate-x-0.5"
              />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {/* The register stays mounted and is only hidden. Unmounting it threw away
          a half-built bill the moment someone looked at Sales or fixed a price,
          and the bill is exactly what must survive a glance elsewhere. */}
        <div
          className={`${view === "register" ? "flex" : "hidden"} min-h-0 flex-1 flex-col`}
        >
          <Register
            till={till}
            catalog={items.catalog}
            qr={qr.image}
            stock={stockApi.stock}
            stall={
              stall
                ? {
                    name: stall.name,
                    address: stall.address,
                    phone: stall.phone,
                    from: stall.from,
                    to: stall.to,
                  }
                : undefined
            }
            onSave={onSave}
            onReceipt={(sale) =>
              // A sale kept offline has no bill number or receipt link yet:
              // straight on to the next customer. Its receipt can be sent from
              // Sales once it has uploaded.
              sale.invoiceNo
                ? setReceipt({ sale, fresh: true })
                : setTill((n) => n + 1)
            }
            onCheck={onCheck}
          />
        </div>
        {view === "sales" && (
          <Page>
            <Sales
              sales={sales}
              cancelled={cancelled}
              templates={templates.saved}
              currentStall={stall?.name}
              stalls={stallList.stalls ?? []}
              catalog={items.catalog}
              stock={stockApi.stock}
              reviews={reviewsApi.reviews}
              reviewStatuses={reviewsApi.statuses}
              onEditPhone={setEditingPhone}
              onReviewAsked={() => void reviewsApi.refresh()}
              onOpen={(sale) => setReceipt({ sale, fresh: false })}
            />
          </Page>
        )}
        {view === "analysis" && (
          <Page>
            <Analysis
              sales={sales}
              catalog={items.catalog}
              reviews={reviewsApi.reviews}
              stalls={stallList.stalls ?? []}
              currentStall={stall?.name}
              stock={stockApi.stock}
            />
          </Page>
        )}
        {view === "items" && (
          <Page>
            <ManageItems
              catalog={items.catalog}
              status={items.save}
              onChange={items.update}
              onRetry={items.retry}
              stock={stockApi.stock}
              onStock={(id, q) => void stockApi.set(id, q)}
            />
          </Page>
        )}
        {view === "settings" && (
          <Page>
            <Settings
              qr={qr}
              stallList={stallList}
              templates={templates}
              sales={everything}
              onWiped={clear}
              onRestored={() => void refresh()}
            />
          </Page>
        )}

        {receipt && (
          <ReceiptSheet
            key={receipt.sale.id}
            sale={receipt.sale}
            fresh={receipt.fresh}
            templates={templates.saved}
            onReviewAsked={() => void reviewsApi.refresh()}
            onEditPhone={setEditingPhone}
            onCancel={cancelBill}
            onClose={closeReceipt}
          />
        )}
        {editingPhone && (
          <EditPhone
            // The list may have moved on since the form opened: use its latest copy.
            sale={sales.find((x) => x.id === editingPhone.id) ?? editingPhone}
            sharedWith={
              editingPhone.customerPhone
                ? sales.filter(
                    (x) =>
                      x.id !== editingPhone.id &&
                      x.customerPhone === editingPhone.customerPhone,
                  ).length
                : 0
            }
            onSaved={(updated) => {
              patch(updated);
              // If this bill's receipt is open, show the corrected copy.
              const mine = updated.find((u) => u.id === receipt?.sale.id);
              if (mine && receipt) setReceipt({ ...receipt, sale: mine });
              setEditingPhone(null);
            }}
            onClose={() => setEditingPhone(null)}
          />
        )}
      </div>
      <Arrival />
      {handOff.overlay}
    </div>
  );
}
