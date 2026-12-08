// @vitest-environment node
import fs from "fs";
import path from "path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CSP_DIRECTIVES, PERMISSIONS_POLICY, cspHeaderValue } from "../lib/brvm/security-headers";

const captured = vi.hoisted(() => ({ app: null as Express | null }));
vi.mock("dotenv/config", () => ({}));
vi.mock("vite", () => ({
  createServer: vi.fn(async () => ({ middlewares: (_req: unknown, _res: unknown, next: () => void) => next() })),
}));
vi.mock("../lib/brvm/service.js", () => ({
  companyDescription: vi.fn(),
  listStocks: vi.fn(async () => ({ status: 200, body: { success: true, stocks: [] } })),
  syncDividendsForSymbol: vi.fn(),
  syncDividendsBatch: vi.fn(),
  syncQuotations: vi.fn(),
  confirmComposition: vi.fn(),
  listBulletins: vi.fn(),
  analyzeBulletin: vi.fn(),
}));
vi.mock("express", async (importOriginal) => {
  const { default: express } = await importOriginal<{ default: typeof import("express") }>();
  return {
    default: Object.assign(() => {
      const app = express();
      vi.spyOn(app, "listen").mockImplementation(() => undefined as never);
      captured.app = app;
      return app;
    }, express),
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Parses a Content-Security-Policy value into directive -> sources (separator spacing ignored). */
function parseCsp(value: string | null | undefined): Record<string, string[]> {
  const directives: Record<string, string[]> = {};
  for (const part of (value ?? "").split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) directives[name] = values;
  }
  return directives;
}

/** Starts the Express app of server.ts for NODE_ENV and returns the headers of `GET urlPath`. */
async function headersFor(nodeEnv: string, urlPath: string): Promise<Headers> {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  await import("../server");
  const server = createServer(captured.app!);
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}${urlPath}`);
    return response.headers;
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

describe("Express security headers (M-10)", () => {
  // Only an API route: "/" needs dist/, which CI builds after the tests.
  it.each(["/api/brvm30/stocks"])("sends the full policy in production on %s", async (urlPath) => {
    const headers = await headersFor("production", urlPath);
    expect(parseCsp(headers.get("content-security-policy"))).toEqual(CSP_DIRECTIVES);
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("permissions-policy")).toBe(PERMISSIONS_POLICY);
    expect(headers.get("strict-transport-security")).toContain("max-age=");
  });

  it("omits CSP and HSTS in development (Vite HMR) but keeps the other headers", async () => {
    const headers = await headersFor("development", "/api/brvm30/stocks");
    expect(headers.get("content-security-policy")).toBeNull();
    expect(headers.get("strict-transport-security")).toBeNull();
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("vercel.json security headers (M-10)", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf-8")) as {
    headers?: { source: string; headers: { key: string; value: string }[] }[];
  };
  const block = vercel.headers?.find((entry) => entry.source === "/(.*)");
  const value = (key: string) => block?.headers.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;

  it("applies to every path", () => {
    expect(block).toBeDefined();
  });

  it("declares every CSP directive", () => {
    expect(parseCsp(value("Content-Security-Policy"))).toEqual(CSP_DIRECTIVES);
    expect(parseCsp(cspHeaderValue())).toEqual(CSP_DIRECTIVES);
  });

  it("declares the other security headers", () => {
    expect(value("X-Content-Type-Options")).toBe("nosniff");
    expect(value("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(value("X-Frame-Options")).toBe("DENY");
    expect(value("Permissions-Policy")).toBe(PERMISSIONS_POLICY);
    expect(value("Strict-Transport-Security")).toContain("max-age=");
  });
});
