import { calmMotion } from "./fly";

/**
 * Exits for things React removes the instant their state turns false.
 *
 * Put `ref={exitModal}` (or exitPop, exitToast, exitCollapse, exitFade) on the element. When
 * it is removed, a lookalike copy is left behind in its place, plays the way out,
 * and deletes itself. Nothing about the component changes: the real element is
 * gone at once, so state and focus behave exactly as before, and the copy is
 * inert and hidden from screen readers.
 *
 * Needs React 19 ref cleanups, which run before the element leaves the page.
 */
type Kind = "modal" | "pop" | "toast" | "collapse" | "fade";

function ghostOut(node: HTMLElement, kind: Kind) {
  const parent = node.parentNode;
  if (calmMotion() || !node.isConnected || !parent) return;

  const ghost = node.cloneNode(true) as HTMLElement;
  // A copy must not repeat the entrance of anything it contains, nor clash on ids.
  ghost.removeAttribute("id");
  ghost
    .querySelectorAll<HTMLElement>("[id]")
    .forEach((e) => e.removeAttribute("id"));
  ghost.style.animation = "none";
  ghost
    .querySelectorAll<HTMLElement>("*")
    .forEach((e) => (e.style.animation = "none"));
  ghost.querySelectorAll<HTMLElement>(".print-cover").forEach((e) => {
    e.style.display = "none";
  });
  ghost.setAttribute("aria-hidden", "true");
  ghost.setAttribute("inert", "");
  ghost.style.pointerEvents = "none";

  const rect = node.getBoundingClientRect();
  parent.insertBefore(ghost, node.nextSibling);

  const ease = "cubic-bezier(0.4, 0, 1, 1)";
  let done: Animation;
  if (kind === "modal") {
    ghost.animate(
      [
        { backgroundColor: "rgba(38, 26, 28, 0.55)" },
        { backgroundColor: "rgba(38, 26, 28, 0)" },
      ],
      { duration: 280, easing: "ease", fill: "forwards" },
    );
    const panel = ghost.firstElementChild as HTMLElement | null;
    done = (panel ?? ghost).animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(16px) scale(0.985)" },
      ],
      { duration: 280, easing: ease, fill: "forwards" },
    );
  } else if (kind === "pop") {
    ghost.style.transformOrigin = "top";
    done = ghost.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(-4px) scaleY(0.94)" },
      ],
      { duration: 170, easing: ease, fill: "forwards" },
    );
  } else if (kind === "fade") {
    done = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 320,
      easing: "ease",
      fill: "forwards",
    });
  } else {
    // toast and collapse: fade, drift, and give the space back smoothly.
    ghost.style.overflow = "hidden";
    done = ghost.animate(
      [
        {
          opacity: 1,
          transform: "none",
          height: `${rect.height}px`,
        },
        {
          opacity: 0,
          transform:
            kind === "toast" ? "translateY(-12px) scale(0.97)" : "none",
          height: "0px",
          paddingTop: "0px",
          paddingBottom: "0px",
          marginTop: "0px",
          marginBottom: "0px",
          borderTopWidth: "0px",
          borderBottomWidth: "0px",
        },
      ],
      {
        duration: kind === "toast" ? 320 : 380,
        easing: ease,
        fill: "forwards",
      },
    );
  }
  const remove = () => ghost.remove();
  done.onfinish = remove;
  done.oncancel = remove;
  window.setTimeout(remove, 1500);
}

const make = (kind: Kind) => (el: HTMLElement | null) => {
  if (!el) return;
  const born = performance.now();
  return () => {
    // React's development double-run attaches and detaches at once: not a real exit.
    if (performance.now() - born < 80) return;
    ghostOut(el, kind);
  };
};

export const exitModal = make("modal");
export const exitPop = make("pop");
export const exitToast = make("toast");
export const exitCollapse = make("collapse");
export const exitFade = make("fade");
