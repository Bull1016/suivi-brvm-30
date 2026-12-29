import type { Express, Request as ExpressRequest, RequestHandler } from "express";
import { getSessionUser, isSameOrigin, type HeaderMap } from "../community/session.js";
import { internalError } from "./errors.js";
import {
  checkRateLimit,
  getCallerIp,
  isAdminAuthorized,
  isCronAuthorized,
  warnIfRedisMissingInProduction,
} from "./http.js";
import { GROUP_PARAM, pathParamNames, ROUTES, VERCEL_GROUPS, type RouteContext, type RouteDefinition, type RouteResult } from "./routes.js";

/** Request fields read by the adapters (structurally compatible with Express and Vercel). */
export type AdapterRequest = {
  method?: string;
  headers: HeaderMap;
  query?: Record<string, unknown>;
  body?: unknown;
  socket?: { remoteAddress?: string };
  ip?: string;
};

/** Response methods used by the adapters (structurally compatible with Express and Vercel). */
export type AdapterResponse = {
  status(code: number): AdapterResponse;
  json(body: unknown): unknown;
  setHeader(name: string, value: string | string[]): unknown;
};

/** Vercel function produced from the route table; `routePath` lets tests check the wiring. */
export type VercelRouteHandler = ((req: AdapterRequest, res: AdapterResponse) => Promise<void>) & {
  routePath: string;
};

/** Access checked with a bearer token. */
type TokenAuth = Exclude<NonNullable<RouteDefinition["auth"]>, "user" | "visitor">;

const UNAUTHORIZED_MESSAGES: Record<TokenAuth, string> = {
  cron: "Non autorisé. Jeton CRON_SECRET invalide.",
  admin: "Non autorisé. Jeton opérateur invalide.",
};

/** Reduces a query value to one string ("" when absent or not a string). */
function firstString(value: unknown): string {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : "";
  return typeof value === "string" ? value : "";
}

/** Converts a parsed query object to string values. */
function toStringRecord(query: Record<string, unknown> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(query ?? {})) result[key] = firstString(value);
  return result;
}

/** Checks the bearer token required by a route. */
function isAuthorized(auth: TokenAuth, req: AdapterRequest): boolean {
  return auth === "admin" ? isAdminAuthorized(req) : isCronAuthorized(req);
}

/** Sends a JSON response with the route caching policy (errors and protected routes are never cached). */
function send(res: AdapterResponse, route: RouteDefinition, { status, body, cookies, location }: RouteResult): void {
  res.setHeader("Cache-Control", status < 400 && !route.auth && route.cacheControl ? route.cacheControl : "no-store");
  if (cookies?.length) res.setHeader("Set-Cookie", cookies);
  if (location) res.setHeader("Location", location);
  res.status(status).json(body);
}

/**
 * Runs one route: rate limit → authorization → service. Any unexpected error becomes a
 * generic 500 with a correlation id; the full error is only logged (audit M-03).
 */
export async function executeRoute(
  route: RouteDefinition,
  req: AdapterRequest,
  res: AdapterResponse,
  ctx: RouteContext
): Promise<void> {
  // On Vercel there is no startup hook: the first request reports a missing Redis.
  warnIfRedisMissingInProduction();
  try {
    if (route.rateLimit && !(await checkRateLimit(route.rateLimit.profile, ctx.ip))) {
      return send(res, route, { status: 429, body: { success: false, message: route.rateLimit.message } });
    }
    if (route.auth === "user" || route.auth === "visitor") {
      // The session cookie is sent by the browser on its own: a write must come from our pages.
      if (route.method !== "GET" && !isSameOrigin(req.headers)) {
        return send(res, route, { status: 403, body: { success: false, message: "Requête refusée : origine non autorisée." } });
      }
      const user = await getSessionUser(req.headers);
      if (!user && route.auth === "user") return send(res, route, { status: 401, body: { success: false, message: "Connectez-vous pour continuer." } });
      // Assigned, not spread: copying ctx would read the lazy Vercel body.
      if (user) ctx.user = user;
    } else if (route.auth && !isAuthorized(route.auth, req)) {
      console.warn(`Unauthorized ${route.method} ${route.path}: invalid ${route.auth} token.`);
      return send(res, route, { status: 401, body: { success: false, message: UNAUTHORIZED_MESSAGES[route.auth] } });
    }
    send(res, route, await route.handle(ctx));
  } catch (error) {
    send(res, route, internalError(error, route.errorMessage, `${route.method} ${route.path}`));
  }
}

/** Returns the routes declared for a path; throws when there is none (wiring error). */
function routesFor(path: string): RouteDefinition[] {
  const routes = ROUTES.filter((route) => route.path === path);
  if (routes.length === 0) throw new Error(`No API route declared for ${path}.`);
  return routes;
}

/** Sends 405 with the methods allowed on the path. */
function methodNotAllowed(res: AdapterResponse, allowed: string[]): void {
  res.setHeader("Allow", allowed.join(", "));
  res.setHeader("Cache-Control", "no-store");
  res.status(405).json({ success: false, message: "Méthode non autorisée." });
}

/**
 * Builds the Vercel function for one path of the route table. Dynamic segments
 * (":symbol") are read from `req.query`, where Vercel puts the "[symbol]" file segments.
 */
export function toVercelHandler(path: string): VercelRouteHandler {
  const routes = routesFor(path);
  const paramNames = pathParamNames(path);

  const handler = async (req: AdapterRequest, res: AdapterResponse) => {
    const route = routes.find((r) => r.method === (req.method || "GET").toUpperCase());
    if (!route) return methodNotAllowed(res, routes.map((r) => r.method));

    const query = toStringRecord(req.query);
    const params: Record<string, string> = {};
    for (const name of paramNames) {
      params[name] = query[name] ?? "";
      delete query[name];
    }
    const ctx: RouteContext = {
      params,
      query,
      headers: req.headers,
      ip: getCallerIp(req, "vercel"),
      // Vercel parses the body lazily and throws on invalid JSON: read it only when a route
      // uses it, inside executeRoute's error handling, after the rate limit and auth checks.
      get body() {
        return req.body;
      },
    };
    await executeRoute(route, req, res, ctx);
  };
  return Object.assign(handler, { routePath: path });
}

/**
 * Builds the Vercel function shared by the routes of a group (VERCEL_GROUPS). `?resource=`, set by
 * the rewrites of vercel.json, names the route; each one runs with its own auth and rate limit.
 */
export function toVercelGroupHandler(path: string): VercelRouteHandler {
  const group = VERCEL_GROUPS[path];
  if (!group) throw new Error(`No API route group declared for ${path}.`);
  const handlers = new Map(Object.entries(group).map(([name, routePath]) => [name, toVercelHandler(routePath)]));

  const handler = async (req: AdapterRequest, res: AdapterResponse) => {
    const target = handlers.get(firstString(req.query?.[GROUP_PARAM]));
    if (!target) {
      res.setHeader("Cache-Control", "no-store");
      res.status(404).json({ success: false, message: "Ressource introuvable." });
      return;
    }
    await target(req, res);
  };
  return Object.assign(handler, { routePath: path });
}

/**
 * Registers every route of the table on the Express app, plus a 405 for other methods.
 * `jsonParser` (express.json()) runs only on routes that read a body, after the method
 * matched: an unsupported method or a route without body never parses it, as on Vercel.
 * HEAD is answered 405 like on Vercel, instead of Express running the GET handler.
 */
export function mountExpressRoutes(app: Express, jsonParser: RequestHandler): void {
  const allowedMethods = (path: string) => ROUTES.filter((route) => route.path === path).map((route) => route.method);
  for (const path of new Set(ROUTES.map((route) => route.path))) {
    app.head(path, (_req, res) => methodNotAllowed(res, allowedMethods(path)));
  }
  for (const route of ROUTES) {
    const register = route.method === "GET" ? app.get.bind(app) : app.post.bind(app);
    const parsers = route.readsBody ? [jsonParser] : [];
    register(route.path, ...parsers, async (req: ExpressRequest, res) => {
      await executeRoute(route, req, res, {
        params: { ...req.params },
        query: toStringRecord(req.query as Record<string, unknown>),
        body: req.body,
        headers: req.headers,
        ip: getCallerIp(req, "express"),
      });
    });
  }
  for (const path of new Set(ROUTES.map((route) => route.path))) {
    app.all(path, (_req, res) => methodNotAllowed(res, allowedMethods(path)));
  }
}
