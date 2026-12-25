import { useCallback, useEffect, useState } from "react";

/** localStorage key of the favorite symbols: kept on this browser only, never sent. */
export const FAVORITES_STORAGE_KEY = "brvm:favorites";

/** Reads the stored favorites; anything unreadable gives an empty list. */
function readStoredFavorites(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? [...new Set(parsed.filter((s): s is string => typeof s === "string"))] : [];
  } catch {
    return [];
  }
}

/** Favorite stocks of the visitor (FEAT-01), kept in the browser and shared between its tabs. */
export function useFavorites() {
  const [favorites, setFavorites] = useState<string[]>(readStoredFavorites);

  // A change made in another tab replaces the list, so neither tab overwrites the other.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === FAVORITES_STORAGE_KEY || event.key === null) setFavorites(readStoredFavorites());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleFavorite = useCallback(
    (symbol: string) => {
      const next = favorites.includes(symbol) ? favorites.filter((s) => s !== symbol) : [...favorites, symbol];
      setFavorites(next);
      try {
        window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable (private mode, quota): the favorites stay in memory.
      }
    },
    [favorites]
  );

  return { favorites, toggleFavorite };
}
