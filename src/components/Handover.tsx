"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fly, pendingHandover } from "@/lib/fly";
import OpeningScreen from "./OpeningScreen";

/**
 * The monogram hand-over between the sign-in page and the till, both ways.
 *
 * Leaving a page (`useHandOff`): the page fades to the maroon opening screen while
 * its own monogram travels to the middle of it. Arriving on the next page
 * (`Landing`): the same maroon screen is there with the monogram in the same
 * place; the monogram then flies to this page's monogram while the maroon lifts.
 * The two halves are joined by a one-word note in sessionStorage, so a refresh
 * or a direct visit never plays a landing.
 */

function Traveller({
  imgRef,
}: {
  imgRef: React.RefObject<HTMLImageElement | null>;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src="/images/monogram-orange.png"
      alt=""
      style={{ position: "fixed", visibility: "hidden" }}
    />
  );
}

function place(el: HTMLElement, r: DOMRect) {
  Object.assign(el.style, {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    visibility: "visible",
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The leaving half. Render `overlay`; call `run` with the page's monogram. */
export function useHandOff() {
  const [label, setLabel] = useState<string | null>(null);
  const cover = useRef<HTMLDivElement>(null);
  const traveller = useRef<HTMLImageElement>(null);

  async function run(mark: HTMLElement | null, text: string) {
    if (!mark) return;
    const from = mark.getBoundingClientRect();
    setLabel(text);
    await wait(30); // let the maroon screen mount so its monogram can be measured
    const el = cover.current;
    const there = el?.querySelector<HTMLElement>("[data-opening-mark]");
    const fl = traveller.current;
    if (!el || !there || !fl) return;
    const to = there.getBoundingClientRect();
    there.style.visibility = "hidden";
    place(fl, from);
    mark.style.visibility = "hidden";
    el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 650,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
      fill: "forwards",
    });
    await fly(fl, from, to, 950).finished.catch(() => {});
    // Land: the monogram on the maroon screen takes over from the traveller.
    there.style.visibility = "visible";
    fl.style.visibility = "hidden";
  }

  const overlay =
    label === null ? null : (
      <div
        className="pointer-events-none fixed inset-0 z-[100]"
        aria-hidden="true"
      >
        <div ref={cover} className="absolute inset-0 opacity-0">
          <OpeningScreen label={label} />
        </div>
        <Traveller imgRef={traveller} />
      </div>
    );

  return { overlay, run };
}

/**
 * Whether a hand-over note was waiting when this page opened, read once and held.
 * The server (and the first pass of a full page load) always answer "no", so the
 * page the server sent and the page the browser builds agree; a client-side
 * navigation, which is how the till hands over, answers truthfully from the first
 * paint. Held until the arriving layer goes, so clearing the note cannot cut it short.
 */
const held = new Map<string, boolean>();
const noop = () => () => {};
function useNote(note: string) {
  return useSyncExternalStore(
    noop,
    () => {
      if (!held.has(note)) held.set(note, pendingHandover(note));
      return held.get(note) as boolean;
    },
    () => false,
  );
}

/**
 * The arriving half. Shows the maroon screen at once, then flies its monogram to
 * `target` while the maroon lifts. While it runs, `data-handover` is set on <html>
 * (so the page can hide its own monogram) and `data-handover-hold` until the
 * maroon starts to lift (so the page can hold its entry animations).
 */
export function Landing({
  note,
  target,
  label,
}: {
  note: string;
  target: string;
  label: string;
}) {
  const active = useNote(note);
  const [done, setDone] = useState(false);
  const cover = useRef<HTMLDivElement>(null);
  const traveller = useRef<HTMLImageElement>(null);

  useEffect(() => {
    try {
      sessionStorage.removeItem(note);
    } catch {
      // Storage blocked: nothing to clear.
    }
    if (!active) return;
    const root = document.documentElement;
    root.setAttribute("data-handover", "");
    root.setAttribute("data-handover-hold", "");
    let off = false;
    const timers: number[] = [];
    const finish = () => {
      root.removeAttribute("data-handover");
      root.removeAttribute("data-handover-hold");
      if (!off) setDone(true);
    };

    const el = cover.current;
    const mark = el?.querySelector<HTMLElement>("[data-opening-mark]");
    const goal = document.querySelector<HTMLElement>(target);
    const fl = traveller.current;
    if (!el || !mark || !goal || !fl) {
      finish();
      return;
    }
    const from = mark.getBoundingClientRect();
    place(fl, from);
    mark.style.visibility = "hidden";

    // A held breath; the label goes; the monogram flies; the maroon lifts.
    timers.push(
      window.setTimeout(() => {
        el.querySelectorAll<HTMLElement>("p, span").forEach((n) =>
          n.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 300,
            fill: "forwards",
          }),
        );
      }, 120),
      window.setTimeout(() => {
        const go = () => {
          if (off) return;
          // Measured now, once the fonts have settled, so the layout cannot shift
          // under the monogram after it has landed.
          const to = goal.getBoundingClientRect();
          const a = fly(fl, from, to, 1000);
          el.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 800,
            delay: 150,
            easing: "cubic-bezier(0.4, 0, 0.2, 1)",
            fill: "forwards",
          });
          timers.push(
            window.setTimeout(
              () => root.removeAttribute("data-handover-hold"),
              250,
            ),
          );
          a.onfinish = finish;
        };
        if (document.fonts?.ready) void document.fonts.ready.then(go);
        else go();
      }, 260),
    );
    return () => {
      off = true;
      timers.forEach(clearTimeout);
      root.removeAttribute("data-handover");
      root.removeAttribute("data-handover-hold");
      held.delete(note);
    };
  }, [active, note, target]);

  if (!active || done) return null;
  return (
    <div
      className="pointer-events-none fixed inset-0 z-[100]"
      aria-hidden="true"
    >
      <div ref={cover} className="absolute inset-0">
        <OpeningScreen label={label} />
      </div>
      <Traveller imgRef={traveller} />
    </div>
  );
}
