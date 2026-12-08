import { useCallback, useEffect, useState } from "react";

/** User preference: follow the operating system, or force a theme. */
export type ThemePreference = "system" | "light" | "dark";

/** localStorage key, shared with public/theme-init.js (applied before the first render). */
export const THEME_STORAGE_KEY = "brvm:theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const CYCLE: Record<ThemePreference, ThemePreference> = { system: "light", light: "dark", dark: "system" };

/** Reads the stored preference; anything else than "light" or "dark" means "system". */
function readPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

/** Reports whether the operating system asks for a dark theme. */
function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/**
 * Colour theme: follows the system by default (live), a button forces light or dark,
 * and the forced choice is kept in localStorage. Applies the "dark" class on <html>.
 */
export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>(readPreference);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const isDark = preference === "dark" || (preference === "system" && systemDark);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  const choose = useCallback((next: ThemePreference) => {
    setPreference(next);
    try {
      if (next === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
      else window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (private mode): the choice lasts for this page only.
    }
  }, []);

  /** Moves to the next preference: system → light → dark → system. */
  const cycle = useCallback(() => choose(CYCLE[preference]), [choose, preference]);

  return { preference, isDark, choose, cycle };
}
