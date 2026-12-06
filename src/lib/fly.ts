/**
 * Moves one element from where it is to where another one is, as a single smooth
 * movement (position and size together). The element is expected to be
 * `position: fixed` at `from`; it ends up covering `to`. Used to carry the
 * monogram from the sign-in page, through the opening screen, into the till's
 * header, so it reads as one thing travelling and not three pictures.
 */
export function fly(
  el: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  ms: number,
  easing = "cubic-bezier(0.16, 1, 0.3, 1)",
): Animation {
  el.style.transformOrigin = "0 0";
  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const k = from.width ? to.width / from.width : 1;
  return el.animate(
    [
      { transform: "translate(0px, 0px) scale(1)" },
      { transform: `translate(${dx}px, ${dy}px) scale(${k})` },
    ],
    { duration: ms, easing, fill: "forwards" },
  );
}

/** Set by the sign-in page just before it hands over, read once by the till. */
export const ARRIVE_KEY = "jt-arrive";

/**
 * Motion is switched off across the till: the stall's iPad stuttered on the
 * flights, the tear-off and the sheet entrances, and staff found them slow.
 * Every animation in code asks `calmMotion()` first, and the matching CSS
 * switch is the "Motion off" block at the end of globals.css. To bring the
 * motion back, set this to true and delete that block.
 */
export const MOTION_ON = false;

export const calmMotion = () =>
  !MOTION_ON ||
  (typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/** Set by the till just before it signs out, read once by the sign-in page. */
export const DEPART_KEY = "jt-depart";

/** True when a hand-over note was left for this page (read before it is cleared). */
export const pendingHandover = (key: string) => {
  try {
    return (
      typeof window !== "undefined" &&
      sessionStorage.getItem(key) === "1" &&
      !calmMotion()
    );
  } catch {
    return false;
  }
};

/** True when the till should play the hand-over from sign-in. */
export const arrivingNow = () => pendingHandover(ARRIVE_KEY);

/** Leaves the note for the next page; false if storage is blocked. */
export const leaveNote = (key: string) => {
  try {
    sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
};
