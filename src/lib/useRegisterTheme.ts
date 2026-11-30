"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Light or dark Register, chosen in Settings and read by the Register. The only
 * thing kept on the device is this one word. Same-tab changes are announced with
 * an event (the browser's own storage event only fires in other tabs).
 */
export type Theme = "light" | "dark";
const KEY = "jt-register-theme";
const EVENT = "jt-register-theme-change";

// Used when the browser will not let us store anything: the choice then lasts
// until the page is closed instead of silently doing nothing.
let memory: Theme | null = null;

function read(): Theme {
  if (memory) return memory;
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useRegisterTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as Theme);
  const set = useCallback((t: Theme) => {
    memory = t;
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // Blocked storage: `memory` carries the choice for this visit.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [theme, set];
}
