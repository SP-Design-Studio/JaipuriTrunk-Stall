"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import s from "./login.module.css";

/**
 * The left half of the sign-in: the brand line set very large, revealed one line at
 * a time, with a few small stickers from the brand's own artwork (the same pieces as
 * the website) above it: Jaipur's Hawa Mahal, Hyderabad's Charminar, and two
 * karigars' hands between. Each sticker peels on and floats a little. Nothing here
 * comes from the till's catalogue. Decorative only, so hidden from screen readers.
 */
const clock = () =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());

type Sticker = {
  src: string;
  w: number;
  h: number;
  /** Where it sits, as a share of the panel, and how wide. */
  style: React.CSSProperties;
  /** The lean it settles at. */
  rotate: number;
  /** Phones show only some. */
  phone: boolean;
  delay: number;
};

const STICKERS: Sticker[] = [
  {
    src: "/images/stickers/hawa-mahal-sticker.webp",
    w: 1968,
    h: 1378,
    style: { top: "13%", left: "9%", width: "26%" },
    rotate: -5,
    phone: true,
    delay: 300,
  },
  {
    src: "/images/stickers/craft-hands-1-sticker.webp",
    w: 976,
    h: 1190,
    style: { top: "11%", left: "41%", width: "11%" },
    rotate: -9,
    phone: false,
    delay: 640,
  },
  {
    src: "/images/stickers/craft-hands-2-sticker.webp",
    w: 892,
    h: 1082,
    style: { top: "17%", left: "55%", width: "10%" },
    rotate: 8,
    phone: false,
    delay: 760,
  },
  {
    src: "/images/stickers/charminar.webp",
    w: 1124,
    h: 1287,
    style: { top: "9%", right: "8%", width: "17%" },
    rotate: 4,
    phone: true,
    delay: 460,
  },
];

/** One line of the headline: its own mask, so the words rise into place. */
function Line({ i, children }: { i: number; children: React.ReactNode }) {
  return (
    <span className={s.line}>
      <span className={s.lineIn} style={{ "--i": i } as React.CSSProperties}>
        {children}
      </span>
    </span>
  );
}

export default function Showcase({ className }: { className: string }) {
  const [time, setTime] = useState(clock);
  useEffect(() => {
    const t = window.setInterval(() => setTime(clock()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <section
      aria-hidden="true"
      className={`${s.showcase} ${s.fade} ${className}`}
    >
      {/* Each sticker floats a little, and peels on when the page opens. */}
      {STICKERS.map((st) => (
        <div
          key={st.src}
          className={`${s.parallax} ${st.phone ? "" : "hidden md:block"}`}
          style={st.style}
        >
          <div
            className={s.float}
            style={{ "--d": st.delay } as React.CSSProperties}
          >
            <Image
              src={st.src}
              alt=""
              width={st.w}
              height={st.h}
              sizes="(min-width: 768px) 20vw, 30vw"
              preload={st.delay < 500}
              className={s.peel}
              style={
                {
                  "--r": `${st.rotate}deg`,
                  "--d": `${st.delay}ms`,
                } as React.CSSProperties
              }
            />
          </div>
        </div>
      ))}

      <div className="pointer-events-none relative z-[4] flex h-full flex-col justify-between p-6 md:p-12">
        <div className="flex items-start justify-between gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/wordmark-orange.png"
            alt=""
            className="h-auto w-[8.5rem] pt-[env(safe-area-inset-top)] md:w-[10.5rem]"
          />
          <p
            suppressHydrationWarning
            className="text-cream/70 num hidden items-center gap-2.5 text-[11px] tracking-[0.28em] uppercase md:flex"
          >
            <span
              aria-hidden="true"
              className="bg-sage soft-pulse size-1.5 rounded-full"
            />
            Hyderabad {time}
          </p>
        </div>

        <div>
          <p className="text-sage/90 mb-4 text-[11px] tracking-[0.34em] uppercase md:mb-6">
            The stall till
          </p>
          <h2 className="font-display text-cream text-[clamp(1.9rem,7.4vw,2.8rem)] leading-[1.02] tracking-[-0.025em] md:text-[clamp(3rem,min(6.4vw,10dvh),6.6rem)] md:leading-[0.95]">
            <Line i={0}>Handpicked</Line>
            <Line i={1}>
              in <span className="text-sage">Jaipur.</span>
            </Line>
            <Line i={2}>Unpacked</Line>
            <Line i={3}>in Hyderabad.</Line>
          </h2>
          <div className="mt-7 hidden md:block">
            <div className={s.rule} />
            <div className="text-cream/50 num mt-3 flex justify-between text-[10px] tracking-[0.24em] uppercase">
              <span>Jaipur · 26.91° N 75.79° E</span>
              <span>Hyderabad · 17.38° N 78.49° E</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
