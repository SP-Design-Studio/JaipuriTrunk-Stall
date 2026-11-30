"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Landing, useHandOff } from "@/components/Handover";
import Icon from "@/components/Icon";
import Showcase from "./Showcase";
import { BUSINESS } from "@/lib/config";
import { ARRIVE_KEY, DEPART_KEY, calmMotion, leaveNote } from "@/lib/fly";
import s from "./login.module.css";

/** A stagger step for the entry animation. */
const step = (i: number) => ({ "--i": i }) as React.CSSProperties;

/**
 * Staff sign-in. One login for the till (POS_EMAIL / POS_PASSWORD on the server);
 * nobody can create an account here. The left half is decoration only and is
 * hidden from screen readers; everything that matters is in the form.
 *
 * Signing in carries the monogram over: the page fades to maroon while the
 * monogram travels to the middle of the screen, and the till picks it up there
 * and flies it into its header (see Arrival).
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const markRef = useRef<HTMLImageElement>(null);
  const [caps, setCaps] = useState(false);
  /** Bumped when the form is pressed empty, so the button gives a small shake. */
  const [shake, setShake] = useState(0);
  const handOff = useHandOff();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      setShake((n) => n + 1);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (res.ok) {
        if (!calmMotion() && leaveNote(ARRIVE_KEY))
          await handOff.run(markRef.current, "Opening the till");
        router.replace("/");
        return;
      }
      const { error: message } = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(message ?? "Could not sign in.");
    } catch {
      setError("No connection. Check the Wi-Fi and try again.");
    }
    setBusy(false);
  }

  const label =
    "text-olive/80 block text-[11px] font-medium tracking-[0.22em] uppercase";

  return (
    <main className="bg-cream grid min-h-dvh md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <Showcase className="h-[34dvh] min-h-60 md:h-auto md:min-h-dvh" />

      {/* The form. */}
      <section className="relative flex flex-col px-6 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-12 md:px-[clamp(2.5rem,5vw,5rem)] md:pt-10">
        <div className="mx-auto my-auto w-full max-w-[24rem] py-6 md:py-10">
          {/* No entrance animation here: this is where the logo lands after sign-out,
              so it must already be exactly in place. */}
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={markRef}
              data-login-mark
              src="/images/monogram-orange.png"
              alt={BUSINESS.name}
              className="h-11 w-auto md:h-16"
            />
          </div>
          <h1
            className={`${s.rise} font-display text-maroon mt-5 text-[clamp(2.4rem,4.4vw,3.4rem)] leading-[1] tracking-[-0.02em] md:mt-8`}
            style={step(2)}
          >
            Sign in
          </h1>
          <p
            className={`${s.rise} text-ink/55 mt-3 text-base leading-relaxed`}
            style={step(3)}
          >
            to open the till.
          </p>

          <form
            onSubmit={submit}
            className="mt-7 space-y-6 md:mt-10 md:space-y-7"
            noValidate
          >
            <div className={s.rise} style={step(4)}>
              <label htmlFor="email" className={label}>
                Email
              </label>
              <div className={s.field}>
                <Icon
                  name="mail"
                  className="text-olive/70 pointer-events-none absolute bottom-3 left-0 size-[18px]"
                />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  className={`${s.input} ${s.withIcon}`}
                />
              </div>
            </div>

            <div className={s.rise} style={step(5)}>
              <label htmlFor="password" className={label}>
                Password
              </label>
              <div className={s.field}>
                <Icon
                  name="lock"
                  className="text-olive/70 pointer-events-none absolute bottom-3 left-0 size-[18px]"
                />
                <input
                  id="password"
                  type={show ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  onKeyDown={(e) => setCaps(e.getModifierState("CapsLock"))}
                  onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
                  required
                  className={`${s.input} ${s.withIcon} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-pressed={show}
                  aria-label={show ? "Hide password" : "Show password"}
                  title={show ? "Hide password" : "Show password"}
                  className="text-olive hover:text-maroon absolute right-0 bottom-0 grid size-11 place-items-center transition-colors"
                >
                  <Icon name={show ? "eyeoff" : "eye"} className="size-5" />
                </button>
              </div>
            </div>

            {caps && (
              <p
                role="status"
                className="text-olive -mt-3 flex items-center gap-2 text-xs"
              >
                <Icon name="lock" className="size-4" />
                Caps Lock is on
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="border-loss bg-loss/5 text-loss border-l-2 px-3 py-2 text-sm"
              >
                {error}
              </p>
            )}

            <div className={s.rise} style={step(6)}>
              {/* Never greyed out: an empty form is answered when you press it. */}
              <div key={shake} className={shake ? s.shake : ""}>
                <button
                  type="submit"
                  disabled={busy}
                  className="group bg-maroon text-cream relative flex min-h-14 w-full items-center justify-between overflow-hidden rounded-xl px-6 text-[15px] font-medium tracking-wide transition-transform duration-300 active:scale-[0.99] disabled:opacity-90"
                >
                  <span
                    aria-hidden="true"
                    className="bg-maroon-deep absolute inset-0 -translate-x-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0"
                  />
                  <span className="relative">
                    {busy ? "Opening the till…" : "Open the till"}
                  </span>
                  <span
                    aria-hidden="true"
                    className="bg-cream/15 relative grid size-9 place-items-center rounded-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-1"
                  >
                    {busy ? (
                      <span className={s.spinner} />
                    ) : (
                      <Icon name="arrow" className="size-[18px]" />
                    )}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>

        <p
          className={`${s.rise} text-ink/35 flex flex-wrap justify-between gap-2 text-[11px] tracking-[0.14em] uppercase`}
          style={step(7)}
        >
          <span>{BUSINESS.name}</span>
          <span>{BUSINESS.instagram}</span>
        </p>
      </section>

      {/* Signing in: the page fades to maroon while the monogram travels to the
          middle; the till picks it up from there (see Handover). */}
      {handOff.overlay}
      {/* Just signed out: the till left the monogram in the middle of the maroon
          screen; it flies back to its place on the form. */}
      <Landing
        note={DEPART_KEY}
        target="[data-login-mark]"
        label="Closing the till"
      />
    </main>
  );
}
