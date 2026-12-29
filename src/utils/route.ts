/** Page served for a location of the SPA (no router dependency, plan phase 5). */
export type AppRoute = { page: "home" } | { page: "admin" } | { page: "methodology" } | { page: "simulator" } | { page: "community" } | { page: "rules" } | { page: "privacy" } | { page: "post"; id: string } | { page: "stock"; symbol: string };

/** Path of the methodology page. */
export const METHODOLOGY_PATH = "/methodologie";

/** Path of the investment simulator. */
export const SIMULATOR_PATH = "/simulateur";

/** Path of the community feed, a tab of the home page. */
export const COMMUNITY_PATH = "/communaute";

/** Path of the community rules. */
export const RULES_PATH = `${COMMUNITY_PATH}/regles`;

/** Path of the privacy page. */
export const PRIVACY_PATH = "/confidentialite";

/** Symbols are 2 to 8 letters or digits (BRVM tickers). */
const SYMBOL_PATTERN = /^[A-Za-z0-9]{2,8}$/;

/**
 * Resolves a pathname: "/admin", "/methodologie", "/simulateur", "/confidentialite", "/communaute", "/communaute/regles", "/communaute/<id>", "/action/<SYMB>" (any case, trailing slash allowed), anything
 * else is the home page. A malformed symbol still opens the stock page, which reports it.
 */
export function resolveRoute(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return { page: "admin" };
  if (path === METHODOLOGY_PATH) return { page: "methodology" };
  if (path === SIMULATOR_PATH) return { page: "simulator" };
  if (path === COMMUNITY_PATH) return { page: "community" };
  if (path === RULES_PATH) return { page: "rules" };
  if (path === PRIVACY_PATH) return { page: "privacy" };
  const post = path.match(/^\/communaute\/([^/]+)$/);
  // The id is checked by the server, which answers "introuvable".
  if (post) return { page: "post", id: post[1] };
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

/** URL of a community post. */
export function postUrl(id: string): string {
  return `${COMMUNITY_PATH}/${encodeURIComponent(id)}`;
}

/** What an address of the community tab asks for: a subject, and the publishing form open. */
export type CommunityView = { subject: string; isWriting: boolean };

/** URL of the community tab, on one subject and with the publishing form open when asked. */
export function communityUrl({ subject = "", isWriting = false }: Partial<CommunityView>): string {
  const query = new URLSearchParams({ ...(subject && { titre: subject }), ...(isWriting && { publier: "1" }) }).toString();
  return `${COMMUNITY_PATH}${query ? `?${query}` : ""}`;
}

/** Reads what a community address asks for; a malformed subject is left out. */
export function parseCommunityView(search: string): CommunityView {
  const params = new URLSearchParams(search);
  const subject = params.get("titre") ?? "";
  return { subject: SYMBOL_PATTERN.test(subject) ? subject.toUpperCase() : "", isWriting: params.has("publier") };
}

/** Query string with the community parameters set to `subject` alone, the others kept. */
export function withCommunitySubject(search: string, subject: string): string {
  const params = new URLSearchParams(search);
  params.delete("publier");
  if (subject) params.set("titre", subject);
  else params.delete("titre");
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** URL of the simulator with these stocks already chosen. */
export function simulatorUrl(symbols: readonly string[]): string {
  return `${SIMULATOR_PATH}?titres=${symbols.map(encodeURIComponent).join(",")}`;
}

/** Stocks named by a simulator URL, malformed and repeated ones left out. */
export function simulatedSymbols(search: string): string[] {
  const symbols = (new URLSearchParams(search).get("titres") ?? "").split(",").map((s) => s.trim().toUpperCase());
  return [...new Set(symbols.filter((s) => SYMBOL_PATTERN.test(s)))];
}
