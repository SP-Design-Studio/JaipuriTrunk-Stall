/**
 * Section tabs: quiet text with an orange rule that slides in under the current
 * one. Used for the tabs inside Sales and Analysis (the filters above them keep
 * their boxed look, so the two never get mistaken for each other).
 */
export const sectionTab = (on: boolean) =>
  `relative inline-flex min-h-11 items-center px-3.5 text-sm tracking-wide transition-colors after:absolute after:inset-x-3.5 after:bottom-0 after:h-0.5 after:origin-left after:bg-sage after:transition-transform after:duration-500 after:ease-[cubic-bezier(0.16,1,0.3,1)] ${
    on
      ? "text-maroon font-semibold after:scale-x-100"
      : "text-ink/55 hover:text-maroon after:scale-x-0"
  }`;
