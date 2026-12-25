/** Page served for a location of the SPA (no router dependency, plan phase 5). */
export type AppRoute = { page: "home" } | { page: "admin" } | { page: "methodology" } | { page: "stock"; symbol: string };

/** Path of the methodology page. */
export const METHODOLOGY_PATH = "/methodologie";

/** Symbols are 2 to 8 letters or digits (BRVM tickers). */
const SYMBOL_PATTERN = /^[A-Za-z0-9]{2,8}$/;

/**
 * Resolves a pathname: "/admin", "/methodologie", "/action/<SYMB>" (any case, trailing slash allowed), anything
 * else is the home page. A malformed symbol still opens the stock page, which reports it.
 */
export function resolveRoute(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return { page: "admin" };
  if (path === METHODOLOGY_PATH) return { page: "methodology" };
  const match = path.match(/^\/action\/([^/]+)$/);
  if (match) {
    let symbol = match[1];
    try {
      symbol = decodeURIComponent(symbol);
    } catch {
      // Keep the raw segment: the page will show "titre introuvable".
    }
    return { page: "stock", symbol: SYMBOL_PATTERN.test(symbol) ? symbol.toUpperCase() : symbol };
  }
  return { page: "home" };
}

/** URL of the full analysis page of a stock. */
export function stockPageUrl(symbol: string): string {
  return `/action/${encodeURIComponent(symbol)}`;
}
