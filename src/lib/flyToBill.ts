import { calmMotion } from "./fly";

/**
 * A little copy of the item's photo lifts off its card, arcs over, and shrinks
 * into the bill, which then gives a small pulse. It only decorates: nothing waits
 * on it, and it removes itself even if the animation is cut short.
 */
export function flyToBill(src: string, from: DOMRect, target: HTMLElement) {
  if (calmMotion() || from.width === 0) return;
  const to = target.getBoundingClientRect();
  if (to.width === 0) return;

  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  Object.assign(img.style, {
    position: "fixed",
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    objectFit: "contain",
    zIndex: "90",
    pointerEvents: "none",
    // Moved by the compositor alone: no filter (a drop-shadow is repainted on every
    // frame of the flight), and the layer is promoted up front.
    willChange: "transform, opacity",
  });
  img.decoding = "async";
  document.body.appendChild(img);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const a = img.animate(
    [
      { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
      {
        transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 80}px) scale(0.55)`,
        opacity: 1,
        offset: 0.5,
      },
      {
        transform: `translate(${dx}px, ${dy}px) scale(0.12)`,
        opacity: 0.2,
      },
    ],
    { duration: 780, easing: "cubic-bezier(0.5, 0, 0.2, 1)" },
  );
  a.onfinish = () => {
    img.remove();
    const big = to.width > 200;
    target.animate(
      [
        { transform: "scale(1)" },
        { transform: `scale(${big ? 1.025 : 1.18})` },
        { transform: "scale(1)" },
      ],
      { duration: 460, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
    );
  };
  a.oncancel = () => img.remove();
}

// The photo of the card that was tapped last. A size or colour question can sit
// between the tap and the item reaching the bill, so it is remembered here for a
// few seconds rather than passed along.
let tapped: { src: string; rect: DOMRect; at: number } | null = null;

/** Notes the photo inside a tapped card (or forgets it, if the card has none). */
export function rememberTap(card: HTMLElement) {
  const img = card.querySelector("img");
  tapped = img
    ? {
        src: img.currentSrc || img.src,
        rect: img.getBoundingClientRect(),
        at: Date.now(),
      }
    : null;
}

/** Flies the remembered photo to whichever bill is on screen, once. */
export function flyRememberedToBill() {
  const f = tapped;
  tapped = null;
  if (!f || Date.now() - f.at > 8000) return;
  const target = [
    ...document.querySelectorAll<HTMLElement>("[data-bill-target]"),
  ].find((el) => el.getBoundingClientRect().width > 0);
  if (target) flyToBill(f.src, f.rect, target);
}
