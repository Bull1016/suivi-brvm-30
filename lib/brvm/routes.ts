import {
  analyzeBulletin,
  companyDescription,
  confirmComposition,
  listBulletins,
  listStocks,
  syncDividendsBatch,
  syncDividendsForSymbol,
  saveManualFundamentals,
  marketFundamentals,
  qualitativeReview,
  stockNotices,
  stockAuditLog,
  updateQualitative,
  stockFundamentals,
  sectorPeers,
  priceHistory,
  syncQuotations,
  updateCorporateActions,
} from "./service.js";
import type { RateLimitProfile } from "./http.js";
import {
  accountStatus,
  changeHandle,
  finishGoogleSignIn,
  removeAccount,
  sendEmailCode,
  signInWithCode,
  signOut,
  startGoogleSignIn,
} from "../community/accounts.js";
import {
  feed,
  moderate,
  moderationLists,
  postPage,
  publishComment,
  publishPost,
  removeComment,
  removePost,
  report,
  updateComment,
  updatePost,
  vote,
} from "../community/forum.js";
import type { HeaderMap, SessionUser } from "../community/session.js";

/** HTTP methods used by the API. */
export type HttpMethod = "GET" | "POST";

/** Request data handed to a route, identical on Express and on Vercel. */
export type RouteContext = {
  /** Dynamic path segments (":symbol" → params.symbol). */
  params: Record<string, string>;
  /** Query string, first value of each key. */
  query: Record<string, string>;
  body: unknown;
  headers: HeaderMap;
  /** Caller IP as resolved by getCallerIp. */
  ip: string;
  /** Signed-in member, set by the adapter on "user" routes, and on "visitor" routes when there is one. */
  user?: SessionUser;
};

/** Result of a route: the services already return this `{ status, body }` shape. */
export type RouteResult = {
  status: number;
  body: unknown;
  /** Set-Cookie values (member accounts only). */
  cookies?: string[];
  /** Target of a redirection (3xx). */
  location?: string;
};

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
  /**
   * Required access: CRON_SECRET ("cron") or ADMIN_TOKEN ("admin") bearer token, or the session
   * cookie of a member ("user"). A "visitor" route reads that cookie too, but answers everyone.
   * "user" and "visitor" routes also refuse writes coming from another origin.
   */
  auth?: "cron" | "admin" | "user" | "visitor";
  rateLimit?: RouteRateLimit;
  /** Cache-Control sent with a successful (< 400) response; errors and routes with `auth` are always "no-store". */
  cacheControl?: string;
  /** Generic message returned on an unexpected error (audit M-03). */
  errorMessage: string;
  /** The route reads a JSON body; Express parses bodies for these routes only. */
  readsBody?: boolean;
  handle: (ctx: RouteContext) => Promise<RouteResult>;
};

/** Rate limit of the operator routes; failed token attempts are counted too. */
const ADMIN_RATE_LIMIT: RouteRateLimit = { profile: "admin", message: "Trop de requêtes. Réessayez dans quelques minutes." };

/** Rate limit of the sign-in routes, counted before anything is read. */
const SIGN_IN_RATE_LIMIT: RouteRateLimit = {
  profile: "signin",
  message: "Trop de tentatives de connexion. Réessayez dans 15 minutes.",
};

/** Rate limit of the profile changes. */
const PROFILE_RATE_LIMIT: RouteRateLimit = { profile: "profile", message: "Trop de requêtes. Réessayez dans quelques minutes." };

/** Rate limit of the community writes, on top of the limits of each account. */
const COMMUNITY_RATE_LIMIT: RouteRateLimit = { profile: "community", message: "Trop de requêtes depuis cette connexion. Réessayez dans quelques minutes." };

/** Returns the member of a "user" route; the adapter answered 401 before when there is none. */
function member(ctx: RouteContext): SessionUser {
  if (!ctx.user) throw new Error("Member route run without a session.");
  return ctx.user;
}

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
    // "?view=peers": the stocks of the same sector (PER and beta comparators of the stock page);
    // "?view=history": the daily closes of a stock or an index;
    // "?view=notices": passages of the analyzed bulletins that name the stock;
    // "/ALL?view=market": ratios and dividend events of the 30 stocks. All
    // served by the same function to stay within the 12 functions of the Vercel Hobby plan.
    method: "GET",
    path: "/api/brvm30/fundamentals/:symbol",
    cacheControl: "s-maxage=60, stale-while-revalidate=30",
    errorMessage: "Impossible de charger l'analyse fondamentale.",
    handle: async ({ params, query }) => {
      if (!params.symbol) return missingParam("Symbole manquant.");
      if (query.view === "market") return marketFundamentals();
      if (query.view === "history") return priceHistory(params.symbol);
      if (query.view === "notices") return stockNotices(params.symbol);
      return query.view === "peers" ? sectorPeers(params.symbol) : stockFundamentals(params.symbol);
    },
  },
  {
    // Operator manual entry (plan phase 3): ADMIN_TOKEN, rate limited before the token check.
    method: "POST",
    path: "/api/brvm30/fundamentals/:symbol",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Erreur lors de l'enregistrement de la saisie.",
    readsBody: true,
    handle: async ({ params, body }) =>
      params.symbol ? saveManualFundamentals(params.symbol, body) : missingParam("Symbole manquant."),
  },
  {
    method: "POST",
    path: "/api/brvm30/corporate-actions",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Erreur lors de l'enregistrement de l'opération sur titres.",
    readsBody: true,
    handle: ({ body }) => updateCorporateActions(body),
  },
  {
    method: "GET",
    path: "/api/brvm30/audit/:symbol",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Impossible de charger le journal.",
    handle: async ({ params, query }) =>
      params.symbol ? stockAuditLog(params.symbol, query.limit ?? "") : missingParam("Symbole manquant."),
  },
  {
    // AI qualitative profile (plan phase 6): proposal, review and publication by an operator.
    method: "GET",
    path: "/api/brvm30/qualitative/:symbol",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Impossible de charger le profil qualitatif.",
    handle: async ({ params }) => (params.symbol ? qualitativeReview(params.symbol) : missingParam("Symbole manquant.")),
  },
  {
    method: "POST",
    path: "/api/brvm30/qualitative/:symbol",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Erreur lors du traitement du profil qualitatif.",
    readsBody: true,
    handle: async ({ params, body, ip }) =>
      params.symbol ? updateQualitative(params.symbol, body, ip) : missingParam("Symbole manquant."),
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
  {
    // Member accounts (community plan, lot 1): ways to sign in, and profile of the member if any.
    method: "GET",
    path: "/api/community/me",
    auth: "visitor",
    errorMessage: "Impossible de charger votre compte.",
    handle: ({ user }) => accountStatus(user),
  },
  {
    method: "POST",
    path: "/api/community/handle",
    auth: "user",
    rateLimit: PROFILE_RATE_LIMIT,
    errorMessage: "Erreur lors du changement de pseudo.",
    readsBody: true,
    handle: async (ctx) => changeHandle(member(ctx), ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/delete-account",
    auth: "user",
    rateLimit: PROFILE_RATE_LIMIT,
    errorMessage: "Erreur lors de la suppression du compte.",
    readsBody: true,
    handle: async (ctx) => removeAccount(member(ctx), ctx.headers, ctx.body),
  },
  {
    method: "POST",
    path: "/api/auth/google",
    auth: "visitor",
    rateLimit: SIGN_IN_RATE_LIMIT,
    errorMessage: "Impossible d'ouvrir la connexion Google.",
    readsBody: true,
    handle: ({ headers, body }) => startGoogleSignIn(headers, body),
  },
  {
    // Address registered in the Google console: the browser comes back here, then is redirected.
    method: "GET",
    path: "/api/auth/callback/google",
    auth: "visitor",
    rateLimit: SIGN_IN_RATE_LIMIT,
    errorMessage: "La connexion avec Google a échoué.",
    handle: ({ headers, query }) => finishGoogleSignIn(headers, query),
  },
  {
    method: "POST",
    path: "/api/auth/email-code",
    auth: "visitor",
    rateLimit: { profile: "signinCode", message: "Trop de codes demandés. Réessayez dans 15 minutes." },
    errorMessage: "Impossible d'envoyer le code.",
    readsBody: true,
    handle: ({ body }) => sendEmailCode(body),
  },
  {
    method: "POST",
    path: "/api/auth/email-sign-in",
    auth: "visitor",
    rateLimit: SIGN_IN_RATE_LIMIT,
    errorMessage: "La connexion a échoué.",
    readsBody: true,
    handle: ({ headers, body }) => signInWithCode(headers, body),
  },
  {
    method: "POST",
    path: "/api/auth/sign-out",
    auth: "visitor",
    errorMessage: "La déconnexion a échoué.",
    handle: ({ headers }) => signOut(headers),
  },
  {
    // Posts and comments (community plan, lot 2): open to read, session required to write.
    method: "GET",
    path: "/api/community/posts",
    auth: "visitor",
    errorMessage: "Impossible de charger les publications.",
    handle: ({ user, query }) => feed(user, query),
  },
  {
    method: "POST",
    path: "/api/community/posts",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors de la publication.",
    readsBody: true,
    handle: async (ctx) => publishPost(member(ctx), ctx.body),
  },
  {
    method: "GET",
    path: "/api/community/posts/:id",
    auth: "visitor",
    errorMessage: "Impossible de charger la publication.",
    handle: ({ user, params }) => postPage(user, params.id ?? ""),
  },
  {
    method: "POST",
    path: "/api/community/posts/:id",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors de la modification.",
    readsBody: true,
    handle: async (ctx) => updatePost(member(ctx), ctx.params.id ?? "", ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/posts/:id/delete",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors de la suppression.",
    handle: async (ctx) => removePost(member(ctx), ctx.params.id ?? ""),
  },
  {
    method: "POST",
    path: "/api/community/posts/:id/comments",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors de l'envoi du commentaire.",
    readsBody: true,
    handle: async (ctx) => publishComment(member(ctx), ctx.params.id ?? "", ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/comments/:id",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors de la modification.",
    readsBody: true,
    handle: async (ctx) => updateComment(member(ctx), ctx.params.id ?? "", ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/comments/:id/delete",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors de la suppression.",
    handle: async (ctx) => removeComment(member(ctx), ctx.params.id ?? ""),
  },
  {
    method: "POST",
    path: "/api/community/posts/:id/vote",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors du vote.",
    readsBody: true,
    handle: async (ctx) => vote(member(ctx), "post", ctx.params.id ?? "", ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/comments/:id/vote",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors du vote.",
    readsBody: true,
    handle: async (ctx) => vote(member(ctx), "comment", ctx.params.id ?? "", ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/posts/:id/report",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors du signalement.",
    readsBody: true,
    handle: async (ctx) => report(member(ctx), "post", ctx.params.id ?? "", ctx.body),
  },
  {
    method: "POST",
    path: "/api/community/comments/:id/report",
    auth: "user",
    rateLimit: COMMUNITY_RATE_LIMIT,
    errorMessage: "Erreur lors du signalement.",
    readsBody: true,
    handle: async (ctx) => report(member(ctx), "comment", ctx.params.id ?? "", ctx.body),
  },
  {
    // Operator page: reported and hidden messages, banned members (community plan, lot 4).
    method: "GET",
    path: "/api/community/moderation",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Impossible de charger la modération.",
    handle: () => moderationLists(),
  },
  {
    method: "POST",
    path: "/api/community/moderation",
    auth: "admin",
    rateLimit: ADMIN_RATE_LIMIT,
    errorMessage: "Erreur lors de la modération.",
    readsBody: true,
    handle: ({ body }) => moderate(body),
  },
];

/** Query parameter naming the grouped route, set by the rewrites of vercel.json. */
export const GROUP_PARAM = "resource";

/**
 * Routes served by one shared Vercel function, to stay within the 12 functions of the Hobby plan.
 * Key: path of the function file; value: `?resource=` name → route path. Public URLs do not change:
 * vercel.json rewrites each of them to the function. Each route keeps its own auth and rate limit.
 */
export const VERCEL_GROUPS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "/api/brvm30/admin": {
    "corporate-actions": "/api/brvm30/corporate-actions",
    audit: "/api/brvm30/audit/:symbol",
    qualitative: "/api/brvm30/qualitative/:symbol",
  },
  "/api/community/account": {
    me: "/api/community/me",
    handle: "/api/community/handle",
    "delete-account": "/api/community/delete-account",
    google: "/api/auth/google",
    "google-callback": "/api/auth/callback/google",
    "email-code": "/api/auth/email-code",
    "email-sign-in": "/api/auth/email-sign-in",
    "sign-out": "/api/auth/sign-out",
  },
  "/api/community/forum": {
    posts: "/api/community/posts",
    post: "/api/community/posts/:id",
    "post-delete": "/api/community/posts/:id/delete",
    "post-comments": "/api/community/posts/:id/comments",
    comment: "/api/community/comments/:id",
    "comment-delete": "/api/community/comments/:id/delete",
    "post-vote": "/api/community/posts/:id/vote",
    "comment-vote": "/api/community/comments/:id/vote",
    "post-report": "/api/community/posts/:id/report",
    "comment-report": "/api/community/comments/:id/report",
    moderation: "/api/community/moderation",
  },
};

/** Returns the names of the dynamic segments of a route path ("/a/:b/:c" → ["b", "c"]). */
export function pathParamNames(path: string): string[] {
  return path
    .split("/")
    .filter((segment) => segment.startsWith(":"))
    .map((segment) => segment.slice(1));
}
