import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { THEME_STORAGE_KEY, useTheme } from "../src/hooks/useTheme";
import { ThemeToggle } from "../src/components/ThemeToggle";

/** Fake matchMedia whose "prefers dark" answer can be changed live. */
function mockSystemTheme(initiallyDark: boolean) {
  let dark = initiallyDark;
  const listeners = new Set<(event: { matches: boolean }) => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("dark") ? dark : false;
    },
    media: query,
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
  }));
  return {
    set(next: boolean) {
      dark = next;
      for (const listener of listeners) listener({ matches: next });
    },
  };
}

const html = () => document.documentElement;

beforeEach(() => {
  window.localStorage.clear();
  html().classList.remove("dark");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useTheme (FEAT-11 dark mode)", () => {
  it("follows the system theme by default, live", () => {
    const system = mockSystemTheme(true);
    const { result } = renderHook(() => useTheme());
    expect(result.current.preference).toBe("system");
    expect(result.current.isDark).toBe(true);
    expect(html().classList.contains("dark")).toBe(true);

    act(() => system.set(false));
    expect(result.current.isDark).toBe(false);
    expect(html().classList.contains("dark")).toBe(false);
  });

  it("forces a theme, stores it, and goes back to the system theme", () => {
    mockSystemTheme(false);
    const { result } = renderHook(() => useTheme());

    act(() => result.current.choose("dark"));
    expect(html().classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    act(() => result.current.choose("system"));
    expect(html().classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("reads the stored choice on mount, over the system theme", () => {
    mockSystemTheme(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    const { result } = renderHook(() => useTheme());
    expect(result.current.preference).toBe("light");
    expect(html().classList.contains("dark")).toBe(false);
  });
});

describe("ThemeToggle", () => {
  it("cycles system → light → dark → system with an explicit label", () => {
    mockSystemTheme(false);
    const { getByRole } = render(<ThemeToggle />);
    const button = () => getByRole("button");

    expect(button().getAttribute("aria-label")).toBe("Thème : Système (clair). Passer au thème clair");
    fireEvent.click(button());
    expect(button().getAttribute("aria-label")).toBe("Thème : Clair. Passer au thème sombre");
    fireEvent.click(button());
    expect(button().getAttribute("aria-label")).toBe("Thème : Sombre. Passer au thème système");
    expect(html().classList.contains("dark")).toBe(true);
    fireEvent.click(button());
    expect(button().getAttribute("aria-label")).toBe("Thème : Système (clair). Passer au thème clair");
    expect(html().classList.contains("dark")).toBe(false);
  });
});
