// @vitest-environment node
import fs from "fs";
import path from "path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeRoute, mountExpressRoutes, toVercelGroupHandler, toVercelHandler, type AdapterRequest } from "../lib/brvm/adapters";
import { getCallerIp } from "../lib/brvm/http";
import { pathParamNames, ROUTES, VERCEL_GROUPS, type RouteContext, type RouteDefinition } from "../lib/brvm/routes";
import * as service from "../lib/brvm/service";
import { getSessionUser, isSameOrigin } from "../lib/community/session";

vi.mock("../lib/brvm/service", () => ({
  listStocks: vi.fn(),
  syncQuotations: vi.fn(),
  syncDividendsForSymbol: vi.fn(),
  syncDividendsBatch: vi.fn(),
  confirmComposition: vi.fn(),
  companyDescription: vi.fn(),
  listBulletins: vi.fn(),
  analyzeBulletin: vi.fn(),
  stockFundamentals: vi.fn(),
  sectorPeers: vi.fn(),
  updateCorporateActions: vi.fn(),
  stockAuditLog: vi.fn(),
  qualitativeReview: vi.fn(),
  updateQualitative: vi.fn(),
}));
vi.mock("../lib/community/session", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/community/session")>();
  return { ...original, getSessionUser: vi.fn(original.getSessionUser) };
});

const mocked = vi.mocked(service);
const ROOT = path.join(__dirname, "..");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Minimal Vercel-like response capturing status, headers and JSON body. */
function fakeResponse() {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
      return res;
    },
  };
  return res;
}

let ipCounter = 0;
/** Builds a Vercel-like request with a unique caller IP so rate limits never leak between tests. */
function fakeRequest(overrides: Partial<AdapterRequest> = {}): AdapterRequest {
  ipCounter += 1;
  return {
    method: "GET",
    headers: { "x-vercel-forwarded-for": `203.0.113.${ipCounter}` },
    query: {},
    ...overrides,
  };
}

/** Lists the Vercel function files under api/. */
function apiFiles(dir = path.join(ROOT, "api")): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? apiFiles(full) : entry.name.endsWith(".ts") ? [full] : [];
  });
}

/** Maps "api/brvm30/sync-dividends/[symbol].ts" to "/api/brvm30/sync-dividends/:symbol". */
function routePathOfFile(file: string): string {
  const relative = path.relative(ROOT, file).replace(/\\/g, "/").replace(/\.ts$/, "");
  return `/${relative.replace(/\[([^\]]+)\]/g, ":$1")}`;
}

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.stubEnv("ADMIN_TOKEN", "admin-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("Route table coherence (audit M-02)", () => {
  it("every api/ file serves the route table path matching its location, and vice versa", async () => {
    const files = apiFiles();
    const filePaths = files.map(routePathOfFile).sort();
    const grouped = Object.values(VERCEL_GROUPS).flatMap((group) => Object.values(group));
    const ownPaths = [...new Set(ROUTES.map((r) => r.path))].filter((p) => !grouped.includes(p));
    expect(filePaths).toEqual([...ownPaths, ...Object.keys(VERCEL_GROUPS)].sort());

    for (const file of files) {
      const module = await import(file);
      expect(module.default.routePath).toBe(routePathOfFile(file));
      expect(module.config).toEqual({ maxDuration: 60 });
    }
  });

  it("stays within the 12 serverless functions of the Vercel Hobby plan", () => {
    expect(apiFiles().length).toBeLessThanOrEqual(12);
  });

  it("rewrites every grouped route to its shared function in vercel.json", () => {
    const { rewrites } = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf-8")) as {
      rewrites: { source: string; destination: string }[];
    };
    const expected = Object.entries(VERCEL_GROUPS).flatMap(([file, group]) =>
      Object.entries(group).map(([name, source]) => {
        expect(ROUTES.some((r) => r.path === source), source).toBe(true);
        const params = pathParamNames(source).map((param) => `&${param}=:${param}`);
        return { source, destination: `${file}?resource=${name}${params.join("")}` };
      })
    );
    expect(rewrites.filter((r) => r.source.startsWith("/api/"))).toEqual(expected);
  });

  it("serves the sector comparators from the fundamentals function (?view=peers)", async () => {
    mocked.stockFundamentals.mockResolvedValue({ status: 200, body: { success: true, kind: "fundamentals" } } as never);
    mocked.sectorPeers.mockResolvedValue({ status: 200, body: { success: true, kind: "peers" } } as never);
    const handler = toVercelHandler("/api/brvm30/fundamentals/:symbol");
    const peers = fakeResponse();
    await handler(fakeRequest({ query: { symbol: "SNTS", view: "peers" } }), peers);
    expect(peers.body).toEqual({ success: true, kind: "peers" });
    expect(mocked.sectorPeers).toHaveBeenCalledWith("SNTS");
    const own = fakeResponse();
    await handler(fakeRequest({ query: { symbol: "SNTS" } }), own);
    expect(own.body).toEqual({ success: true, kind: "fundamentals" });
  });

  it("every Vercel cron path is a GET route protected by CRON_SECRET", () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf-8"));
    expect(vercel.crons.length).toBeGreaterThan(0);
    for (const cron of vercel.crons as { path: string }[]) {
      const route = ROUTES.find((r) => r.path === cron.path && r.method === "GET");
      expect(route, cron.path).toBeDefined();
      expect(route?.auth).toBe("cron");
    }
  });

  it("declares each method/path pair only once", () => {
    const keys = ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("toVercelHandler refuses a path missing from the table", () => {
    expect(() => toVercelHandler("/api/unknown")).toThrow(/No API route/);
  });
});

describe("Vercel adapter", () => {
  it("answers 405 with the allowed methods for an undeclared method", async () => {
    const res = fakeResponse();
    await toVercelHandler("/api/brvm30/stocks")(fakeRequest({ method: "POST" }), res);
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("GET");
    expect(mocked.listStocks).not.toHaveBeenCalled();
  });

  it("serves the stocks with their Cache-Control", async () => {
    mocked.listStocks.mockResolvedValue({ success: true } as Awaited<ReturnType<typeof service.listStocks>>);
    const res = fakeResponse();
    await toVercelHandler("/api/brvm30/stocks")(fakeRequest(), res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("s-maxage=60, stale-while-revalidate=30");
  });

  it("requires CRON_SECRET on the cron routes", async () => {
    mocked.syncQuotations.mockResolvedValue({ status: 200, body: { success: true } } as never);
    const handler = toVercelHandler("/api/brvm30/sync");

    const denied = fakeResponse();
    await handler(fakeRequest({ headers: { authorization: "Bearer wrong" } }), denied);
    expect(denied.statusCode).toBe(401);
    expect(mocked.syncQuotations).not.toHaveBeenCalled();

    const allowed = fakeResponse();
    await handler(fakeRequest({ headers: { authorization: "Bearer cron-secret" } }), allowed);
    expect(allowed.statusCode).toBe(200);
    expect(mocked.syncQuotations).toHaveBeenCalledTimes(1);
  });

  it("reads the request body lazily, inside the error handling (Vercel parses it on access)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocked.syncQuotations.mockResolvedValue({ status: 200, body: { success: true } } as never);
    /** Request whose body getter throws like Vercel's parser on malformed JSON. */
    const withInvalidJson = (overrides: Partial<AdapterRequest>) => {
      const req = fakeRequest(overrides);
      Object.defineProperty(req, "body", {
        get() {
          throw Object.assign(new Error("Invalid JSON"), { statusCode: 400 });
        },
      });
      return req;
    };

    // A route that ignores the body never triggers parsing.
    const sync = fakeResponse();
    await toVercelHandler("/api/brvm30/sync")(withInvalidJson({ method: "POST" }), sync);
    expect(sync.statusCode).toBe(200);

    // Auth is checked before the body is read.
    const unauthorized = fakeResponse();
    await toVercelHandler("/api/brvm30/confirm-composition")(withInvalidJson({ method: "POST" }), unauthorized);
    expect(unauthorized.statusCode).toBe(401);

    // A parsing failure in a route that reads the body is caught: generic 500, no raw error.
    const confirm = fakeResponse();
    await toVercelHandler("/api/brvm30/confirm-composition")(
      withInvalidJson({ method: "POST", headers: { authorization: "Bearer admin-token" } }),
      confirm
    );
    expect(confirm.statusCode).toBe(500);
    expect(confirm.body).toMatchObject({ success: false, message: "Erreur lors de la confirmation de la composition." });
    expect(mocked.confirmComposition).not.toHaveBeenCalled();
  });

  it("refuses the cron secret on the operator route", async () => {
    const res = fakeResponse();
    await toVercelHandler("/api/brvm30/confirm-composition")(
      fakeRequest({ method: "POST", headers: { authorization: "Bearer cron-secret" }, body: { id: "x" } }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(mocked.confirmComposition).not.toHaveBeenCalled();
  });

  it("applies the sync rate limit per caller on POST /sync", async () => {
    mocked.syncQuotations.mockResolvedValue({ status: 200, body: { success: true } } as never);
    const handler = toVercelHandler("/api/brvm30/sync");
    const ip = "198.51.100.77";
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = fakeResponse();
      await handler(fakeRequest({ method: "POST", headers: { "x-vercel-forwarded-for": ip } }), res);
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("passes dynamic segments and query values to the service", async () => {
    mocked.syncDividendsForSymbol.mockResolvedValue({ status: 200, body: { success: true } } as never);
    mocked.analyzeBulletin.mockResolvedValue({ status: 200, body: { success: true } } as never);

    const req = fakeRequest({ method: "POST", query: { symbol: "SNTS" } });
    await toVercelHandler("/api/brvm30/sync-dividends/:symbol")(req, fakeResponse());
    expect(mocked.syncDividendsForSymbol).toHaveBeenCalledWith("SNTS", req.headers["x-vercel-forwarded-for"]);

    await toVercelHandler("/api/brvm/analyze-bulletin/:date")(
      fakeRequest({ query: { date: "20261127", url: ["https://www.brvm.org/a.pdf", "ignored"] } }),
      fakeResponse()
    );
    expect(mocked.analyzeBulletin).toHaveBeenCalledWith("20261127", "https://www.brvm.org/a.pdf", expect.any(String));
  });

  it("answers 400 when a dynamic segment is missing", async () => {
    const res = fakeResponse();
    await toVercelHandler("/api/brvm30/company-description/:symbol/:country")(fakeRequest({ query: { symbol: "SNTS" } }), res);
    expect(res.statusCode).toBe(400);
    expect(mocked.companyDescription).not.toHaveBeenCalled();
  });

  it("hides an unexpected error behind a generic message and a logged correlation id (audit M-03)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocked.listBulletins.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:6379"));
    const res = fakeResponse();
    await toVercelHandler("/api/brvm/bulletins")(fakeRequest(), res);

    expect(res.statusCode).toBe(500);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.body as { success: boolean; message: string; errorId: string };
    expect(body.success).toBe(false);
    expect(body.message).toBe("Impossible de charger les bulletins de la cote.");
    expect(body.errorId).toMatch(UUID);
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
    expect(log).toHaveBeenCalledWith(expect.stringContaining(body.errorId), expect.any(Error));
  });
});

describe("Grouped Vercel function (community plan, lot 0)", () => {
  const handler = toVercelGroupHandler("/api/brvm30/admin");
  const admin = { authorization: "Bearer admin-token" };

  it("runs the route named by ?resource= with its parameters", async () => {
    mocked.stockAuditLog.mockResolvedValue({ status: 200, body: { success: true, kind: "audit" } } as never);
    mocked.updateCorporateActions.mockResolvedValue({ status: 200, body: { success: true } } as never);
    mocked.updateQualitative.mockResolvedValue({ status: 200, body: { success: true } } as never);

    const audit = fakeResponse();
    await handler(fakeRequest({ headers: admin, query: { resource: "audit", symbol: "SNTS", limit: "5" } }), audit);
    expect(audit.body).toEqual({ success: true, kind: "audit" });
    expect(mocked.stockAuditLog).toHaveBeenCalledWith("SNTS", "5");

    const body = { action: "x" };
    await handler(fakeRequest({ method: "POST", headers: admin, query: { resource: "corporate-actions" }, body }), fakeResponse());
    expect(mocked.updateCorporateActions).toHaveBeenCalledWith(body);
    await handler(
      fakeRequest({ method: "POST", headers: admin, query: { resource: "qualitative", symbol: "SNTS" }, body }),
      fakeResponse()
    );
    expect(mocked.updateQualitative).toHaveBeenCalledWith("SNTS", body, expect.any(String));
  });

  it("keeps the operator token and the methods of each route", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const [resource, method] of [["corporate-actions", "POST"], ["audit", "GET"], ["qualitative", "GET"]]) {
      const res = fakeResponse();
      await handler(fakeRequest({ method, query: { resource, symbol: "SNTS" } }), res);
      expect(res.statusCode, resource).toBe(401);
    }
    const wrongMethod = fakeResponse();
    await handler(fakeRequest({ method: "POST", headers: admin, query: { resource: "audit", symbol: "SNTS" } }), wrongMethod);
    expect(wrongMethod.statusCode).toBe(405);
    expect(wrongMethod.headers.allow).toBe("GET");
  });

  it("answers 404 for an unknown or missing resource, and refuses an undeclared group", async () => {
    for (const query of [{}, { resource: "stocks" }, { resource: "constructor" }]) {
      const res = fakeResponse();
      await handler(fakeRequest({ headers: admin, query }), res);
      expect(res.statusCode).toBe(404);
    }
    expect(() => toVercelGroupHandler("/api/unknown")).toThrow(/No API route group/);
  });
});

describe("Member routes (auth: user)", () => {
  const handle = vi.fn(async ({ user }: RouteContext) => ({ status: 200, body: { success: true, id: user?.id } }));
  const route = (method: "GET" | "POST"): RouteDefinition => ({
    method,
    path: "/api/test",
    auth: "user",
    cacheControl: "s-maxage=60",
    errorMessage: "Erreur.",
    handle,
  });
  const run = async (method: "GET" | "POST", headers: Record<string, string>) => {
    const res = fakeResponse();
    await executeRoute(route(method), { method, headers }, res, {
      params: {},
      query: {},
      headers,
      ip: "203.0.113.200",
      get body(): unknown {
        throw new Error("body read before the service asked for it");
      },
    });
    return res;
  };
  const ownPage = { host: "suivi.example", origin: "https://suivi.example" };

  it("refuses everyone while accounts are not configured", async () => {
    expect((await run("GET", { cookie: "better-auth.session_token=forged" })).statusCode).toBe(401);
    expect(handle).not.toHaveBeenCalled();
  });

  it("hands the member to the service and never caches the response", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({ id: "u1" });
    const res = await run("POST", ownPage);
    expect(res.body).toEqual({ success: true, id: "u1" });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("refuses a write from another origin before reading the session", async () => {
    const res = await run("POST", { ...ownPage, origin: "https://evil.example" });
    expect(res.statusCode).toBe(403);
    expect(getSessionUser).not.toHaveBeenCalled();
    expect(handle).not.toHaveBeenCalled();
  });

  it("stays closed when the session cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(getSessionUser).mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const res = await run("GET", {});
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("ECONNREFUSED");
    expect(handle).not.toHaveBeenCalled();
  });

  it("compares the origin with the host, port included", () => {
    expect(isSameOrigin({ origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" })).toBe(true);
    expect(isSameOrigin({ origin: "http://127.0.0.1:4000", host: "127.0.0.1:3000" })).toBe(false);
    expect(isSameOrigin({ origin: "https://suivi.example.evil.com", host: "suivi.example" })).toBe(false);
    expect(isSameOrigin({ origin: "null", host: "suivi.example" })).toBe(false);
    expect(isSameOrigin({ host: "suivi.example" })).toBe(false);
  });
});

describe("getCallerIp", () => {
  it("uses the Vercel platform header, then the socket, then a default", () => {
    expect(getCallerIp({ headers: { "x-vercel-forwarded-for": "203.0.113.9" } }, "vercel")).toBe("203.0.113.9");
    expect(getCallerIp({ headers: { "x-vercel-forwarded-for": ["203.0.113.8", "x"] } }, "vercel")).toBe("203.0.113.8");
    expect(getCallerIp({ headers: {}, socket: { remoteAddress: "198.51.100.1" } }, "vercel")).toBe("198.51.100.1");
    expect(getCallerIp({ headers: {} }, "vercel")).toBe("127.0.0.1");
  });

  it("uses req.ip on Express and ignores the Vercel header", () => {
    expect(getCallerIp({ ip: "198.51.100.2", headers: { "x-vercel-forwarded-for": "203.0.113.9" } }, "express")).toBe(
      "198.51.100.2"
    );
    expect(getCallerIp({ headers: {}, socket: { remoteAddress: "198.51.100.3" } }, "express")).toBe("198.51.100.3");
    expect(getCallerIp({ headers: {} }, "express")).toBe("127.0.0.1");
  });
});

describe("Express adapter", () => {
  it("registers exactly the method/path pairs of the table", () => {
    const app = express();
    mountExpressRoutes(app, express.json());
    const stack = (app as unknown as { _router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } })
      ._router.stack;
    const registered = stack
      // app.all() (the 405 fallback) registers every method on its layer, app.head() rejects HEAD:
      // keep the single-method GET/POST layers.
      .filter((layer) => layer.route && Object.keys(layer.route.methods).length === 1 && !layer.route.methods.head)
      .flatMap((layer) => Object.keys(layer.route!.methods).map((m) => `${m.toUpperCase()} ${layer.route!.path}`))
      .sort();
    expect(registered).toEqual(ROUTES.map((r) => `${r.method} ${r.path}`).sort());
  });

  it("serves the cron routes locally with the same auth, 405 and HEAD handling as Vercel", async () => {
    mocked.syncDividendsBatch.mockResolvedValue({ success: true, updated: ["SNTS"], cursor: 2 });
    mocked.confirmComposition.mockResolvedValue({ status: 200, body: { success: true, message: "ok" } } as never);
    const app = express();
    mountExpressRoutes(app, express.json());
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    try {
      expect((await fetch(`${base}/api/brvm30/sync`)).status).toBe(401);
      const cron = await fetch(`${base}/api/brvm30/sync-dividends-cron`, {
        headers: { Authorization: "Bearer cron-secret" },
      });
      expect(cron.status).toBe(200);
      expect(await cron.json()).toEqual({ success: true, updated: ["SNTS"], cursor: 2 });
      const wrongMethod = await fetch(`${base}/api/brvm30/stocks`, { method: "POST" });
      expect(wrongMethod.status).toBe(405);
      expect(wrongMethod.headers.get("allow")).toBe("GET");

      // The method is checked before any body parsing, and HEAD is refused like on Vercel.
      const malformed = await fetch(`${base}/api/brvm30/stocks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not json",
      });
      expect(malformed.status).toBe(405);
      expect(malformed.headers.get("allow")).toBe("GET");
      const head = await fetch(`${base}/api/brvm30/stocks`, { method: "HEAD" });
      expect(head.status).toBe(405);
      expect(head.headers.get("allow")).toBe("GET");
      expect(mocked.listStocks).not.toHaveBeenCalled();

      // The confirmation route still receives its parsed JSON body.
      const confirm = await fetch(`${base}/api/brvm30/confirm-composition`, {
        method: "POST",
        headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
        body: JSON.stringify({ id: " cand-1 " }),
      });
      expect(confirm.status).toBe(200);
      expect(mocked.confirmComposition).toHaveBeenCalledWith("cand-1");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });
});
