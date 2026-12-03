import {
  analyzeBulletin,
  companyDescription,
  confirmComposition,
  listBulletins,
  listStocks,
  syncDividendsBatch,
  syncDividendsForSymbol,
  stockFundamentals,
  syncQuotations,
} from "./service.js";
import type { RateLimitProfile } from "./http.js";

/** HTTP methods used by the API. */
export type HttpMethod = "GET" | "POST";

/** Request data handed to a route, identical on Express and on Vercel. */
export type RouteContext = {
  /** Dynamic path segments (":symbol" → params.symbol). */
  params: Record<string, string>;
  /** Query string, first value of each key. */
  query: Record<string, string>;
  body: unknown;
  /** Caller IP as resolved by getCallerIp. */
  ip: string;
};

/** Result of a route: the services already return this `{ status, body }` shape. */
export type RouteResult = { status: number; body: unknown };

/**
 * Rate limit applied by the adapter before the service runs. Limits checked only on a
 * cache miss (descriptions, bulletin analyses) or per symbol stay inside the services.
 */
export type RouteRateLimit = {
  profile: RateLimitProfile;
  /** Message of the 429 response. */
  message: string;
};

/** One API route, shared by the Express server and the Vercel functions (audit M-02). */
export type RouteDefinition = {
  method: HttpMethod;
  /** Express path syntax; each segment ":name" matches one Vercel "[name]" file segment. */
  path: string;
  /** Required bearer token: CRON_SECRET ("cron") or ADMIN_TOKEN ("admin"). */
  auth?: "cron" | "admin";
  rateLimit?: RouteRateLimit;
  /** Cache-Control sent with a successful (< 400) response; errors are always "no-store". */
  cacheControl?: string;
  /** Generic message returned on an unexpected error (audit M-03). */
  errorMessage: string;
  /** The route reads a JSON body; Express parses bodies for these routes only. */
  readsBody?: boolean;
  handle: (ctx: RouteContext) => Promise<RouteResult>;
};

/** Returns a 400 response for a missing required parameter. */
function missingParam(message: string): RouteResult {
  return { status: 400, body: { success: false, message } };
}

/** Every API route. Vercel files in api/ and server.ts are both generated from this table. */
export const ROUTES: readonly RouteDefinition[] = [
  {
    method: "GET",
    path: "/api/brvm30/stocks",
    cacheControl: "s-maxage=60, stale-while-revalidate=30",
    errorMessage: "Impossible de charger les cotations.",
    handle: async () => ({ status: 200, body: await listStocks() }),
  },
  {
    // Vercel cron (01:00 UTC), also callable by hand with the CRON_SECRET token.
    method: "GET",
    path: "/api/brvm30/sync",
    auth: "cron",
    errorMessage: "Erreur lors de la synchronisation.",
    handle: () => syncQuotations(),
  },
  {
    // "Actualiser" button.
    method: "POST",
    path: "/api/brvm30/sync",
    rateLimit: {
      profile: "sync",
      message: "Trop de requêtes. Veuillez patienter avant la prochaine synchronisation.",
    },
    errorMessage: "Erreur lors de la synchronisation.",
    handle: () => syncQuotations(),
  },
  {
    method: "POST",
    path: "/api/brvm30/sync-dividends/:symbol",
    errorMessage: "Erreur lors de la synchronisation des dividendes.",
    handle: async ({ params, ip }) =>
      params.symbol ? syncDividendsForSymbol(params.symbol, ip) : missingParam("Symbole manquant."),
  },
  ...(["GET", "POST"] as const).map(
    (method): RouteDefinition => ({
      // Vercel cron (02:00 UTC), also callable by hand with the CRON_SECRET token.
      method,
      path: "/api/brvm30/sync-dividends-cron",
      auth: "cron",
      errorMessage: "La synchronisation des dividendes a échoué.",
      handle: async () => ({ status: 200, body: await syncDividendsBatch() }),
    })
  ),
  {
    // Operator action: ADMIN_TOKEN (distinct from CRON_SECRET), rate limited against guessing.
    // The rate limit is checked before the token so failed attempts are counted.
    method: "POST",
    path: "/api/brvm30/confirm-composition",
    auth: "admin",
    rateLimit: { profile: "confirm", message: "Trop de tentatives. Réessayez dans 15 minutes." },
    errorMessage: "Erreur lors de la confirmation de la composition.",
    readsBody: true,
    handle: async ({ body }) => {
      const rawId = (body as { id?: unknown } | null | undefined)?.id;
      return confirmComposition(typeof rawId === "string" ? rawId.trim() : "");
    },
  },
  {
    method: "GET",
    path: "/api/brvm30/company-description/:symbol/:country",
    errorMessage: "Impossible de générer la description.",
    handle: async ({ params, ip }) =>
      params.symbol && params.country
        ? companyDescription(params.symbol, params.country, ip)
        : missingParam("Symbole ou pays manquant."),
  },
  {
    method: "GET",
    path: "/api/brvm30/fundamentals/:symbol",
    cacheControl: "s-maxage=60, stale-while-revalidate=30",
    errorMessage: "Impossible de charger l'analyse fondamentale.",
    handle: async ({ params }) =>
      params.symbol ? stockFundamentals(params.symbol) : missingParam("Symbole manquant."),
  },
  {
    method: "GET",
    path: "/api/brvm/bulletins",
    cacheControl: "s-maxage=300, stale-while-revalidate=60",
    errorMessage: "Impossible de charger les bulletins de la cote.",
    handle: () => listBulletins(),
  },
  {
    method: "GET",
    path: "/api/brvm/analyze-bulletin/:date",
    errorMessage: "Erreur lors de la génération de l'analyse.",
    handle: ({ params, query, ip }) => analyzeBulletin(params.date ?? "", query.url ?? "", ip),
  },
];

/** Returns the names of the dynamic segments of a route path ("/a/:b/:c" → ["b", "c"]). */
export function pathParamNames(path: string): string[] {
  return path
    .split("/")
    .filter((segment) => segment.startsWith(":"))
    .map((segment) => segment.slice(1));
}
