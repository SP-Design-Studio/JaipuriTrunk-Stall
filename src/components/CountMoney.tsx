"use client";

import { useEffect, useRef, useState } from "react";
import { inr } from "@/lib/money";
import { calmMotion } from "@/lib/fly";

/**
 * A rupee amount that counts to its new value instead of jumping, so a tap on an
 * item or a discount is felt in the total. With reduced motion it just changes.
 */
export default function CountMoney({
  value,
  plain = false,
}: {
  value: number;
  /** A bare number (a count), not rupees. */
  plain?: boolean;
}) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    if (current.current === value) return;
    let raf = 0;
    if (calmMotion()) {
      raf = requestAnimationFrame(() => {
        current.current = value;
        setShown(value);
      });
      return () => cancelAnimationFrame(raf);
    }
    const from = current.current;
    const start = performance.now();
    const ms = 420;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = t === 1 ? value : Math.round(from + (value - from) * eased);
      current.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{plain ? shown.toLocaleString("en-IN") : inr(shown)}</>;
}
