// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keptSources, parseQualitativeAnswer, sanitizeQualitativeContent } from "../lib/brvm/fundamentals/qualitative";
import type { AuditEntry, FundamentalsResponse, QualitativeProfile } from "../lib/brvm/types";

type Service = typeof import("../lib/brvm/service");
type Store = typeof import("../lib/brvm/store");

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@google/genai")>()),
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

const SOURCES = [
  { title: "Sonatel — rapport annuel", uri: "https://www.sonatel.sn/rapport" },
  { title: "Article", uri: "https://example.com/article" },
];
const ANSWER = {
  identity: { foundedYear: 1985, listingYear: "1998", activities: "Télécommunications fixes et mobiles.", marketPosition: null, competitors: "Free, Expresso" },
  strategy: { risks: "Concurrence et fiscalité du secteur. [1]", investments: "<b>Fibre</b> et 5G.", innovation: "null" },
};

/** Gemini answer with the given text and grounding sources. */
function answer(text: string, sources: { title?: string; uri?: string }[]) {
  return { text, candidates: [{ groundingMetadata: { groundingChunks: sources.map((web) => ({ web })) } }] };
}

/** Loads fresh store and service modules in memory mode. */
async function load(): Promise<{ service: Service; store: Store }> {
  vi.resetModules();
  return { store: await import("../lib/brvm/store"), service: await import("../lib/brvm/service") };
}

beforeEach(() => {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) vi.stubEnv(name, "");
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  generateContent.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Qualitative answer parsing (D8)", () => {
  it("reads a fenced JSON answer and cleans every field", () => {
    const content = parseQualitativeAnswer("Voici la fiche :\n```json\n" + JSON.stringify(ANSWER) + "\n```");
    expect(content?.identity).toEqual({
      foundedYear: 1985,
      listingYear: 1998,
      activities: "Télécommunications fixes et mobiles.",
      marketPosition: null,
      competitors: "Free, Expresso",
    });
    expect(content?.strategy.risks).toBe("Concurrence et fiscalité du secteur.");
    expect(content?.strategy.investments).toBe("Fibre et 5G.");
    expect(content?.strategy.innovation).toBeNull();
    expect(content?.strategy.governance).toBeNull();
  });

  it("rejects an answer without JSON or without any value", () => {
    expect(parseQualitativeAnswer("Je ne sais pas.")).toBeNull();
    expect(parseQualitativeAnswer("{ pas du json }")).toBeNull();
    expect(parseQualitativeAnswer(JSON.stringify({ identity: {}, strategy: { risks: null } }))).toBeNull();
  });

  it("keeps implausible years and over-long texts out", () => {
    const content = sanitizeQualitativeContent({ identity: { foundedYear: 3000, activities: "x".repeat(5000) } });
    expect(content.identity.foundedYear).toBeNull();
    expect(content.identity.activities).toHaveLength(2000);
  });

  it("only keeps sources of the proposal", () => {
    expect(keptSources(SOURCES, ["https://example.com/article", "https://evil.example/x"])).toEqual([SOURCES[1]]);
    expect(keptSources(SOURCES, undefined)).toEqual(SOURCES);
  });
});

describe("Qualitative workflow (plan phase 6)", () => {
  it("asks Gemini with Google Search and keeps nothing unsourced", async () => {
    const { service, store } = await load();
    generateContent.mockResolvedValue(answer(JSON.stringify(ANSWER), []));
    const result = await service.updateQualitative("SNTS", { action: "generate" });
    expect(generateContent.mock.calls[0][0].config.tools).toEqual([{ googleSearch: {} }]);
    expect(generateContent.mock.calls[0][0].contents).toContain("symbole SNTS");
    expect(result.status).toBe(422);
    expect(await store.getPendingQualitative("SNTS")).toBeNull();
  });

  it("keeps a proposal pending, unseen by visitors, then publishes the operator's version", async () => {
    const { service, store } = await load();
    generateContent.mockResolvedValue(answer(JSON.stringify(ANSWER), SOURCES));

    const generated = await service.updateQualitative("SNTS", { action: "generate" });
    expect(generated.status).toBe(200);
    const pending = (await store.getPendingQualitative("SNTS")) as QualitativeProfile;
    expect(pending).toMatchObject({ status: "pending", sources: SOURCES });
    expect(((await service.stockFundamentals("SNTS")).body as FundamentalsResponse).qualitative).toBeNull();

    const edited = { identity: { ...pending.identity, marketPosition: "Opérateur historique du Sénégal." }, strategy: pending.strategy };
    const validated = await service.updateQualitative("SNTS", { action: "validate", profile: edited, sourceUris: [SOURCES[0].uri] });
    expect(validated.status).toBe(200);
    expect(await store.getPendingQualitative("SNTS")).toBeNull();

    const served = ((await service.stockFundamentals("SNTS")).body as FundamentalsResponse).qualitative;
    expect(served).toMatchObject({ status: "validated", sources: [SOURCES[0]], identity: { marketPosition: "Opérateur historique du Sénégal." } });

    const journal = (await store.getAuditEntries("SNTS")) as AuditEntry[];
    expect(journal[0]).toMatchObject({ path: "qualitative.status", before: null, after: "validated" });
    expect(journal.some((e) => e.path === "qualitative.identity.marketPosition" && e.after === "Opérateur historique du Sénégal.")).toBe(true);
    expect(journal.at(-1)).toMatchObject({ path: "qualitative.pending", after: "generated" });
    // The checklist counts the validated profile.
    const completeness = ((await service.stockFundamentals("SNTS")).body as FundamentalsResponse).analysis.completeness.items;
    expect(completeness.find((i) => i.id === 14)?.status).toBe("complete");
  });

  it("rejects a proposal, and refuses a validation without source or without proposal", async () => {
    const { service, store } = await load();
    generateContent.mockResolvedValue(answer(JSON.stringify(ANSWER), SOURCES));
    await service.updateQualitative("SNTS", { action: "generate" });
    expect((await service.updateQualitative("SNTS", { action: "validate", sourceUris: [] })).status).toBe(400);
    expect((await service.updateQualitative("SNTS", { action: "reject" })).status).toBe(200);
    expect(await store.getPendingQualitative("SNTS")).toBeNull();
    expect((await service.updateQualitative("SNTS", { action: "validate" })).status).toBe(404);
    expect((await service.updateQualitative("SNTS", { action: "other" })).status).toBe(400);
    expect((await service.updateQualitative("ZZZZ", { action: "generate" })).status).toBe(404);
  });

  it("limits generations per caller (dedicated rate limit profile)", async () => {
    const { service } = await load();
    generateContent.mockResolvedValue(answer(JSON.stringify(ANSWER), SOURCES));
    for (let i = 0; i < 10; i++) expect((await service.updateQualitative("BOAB", { action: "generate" }, "198.51.100.7")).status).toBe(200);
    expect((await service.updateQualitative("BOAB", { action: "generate" }, "198.51.100.7")).status).toBe(429);
    expect(generateContent).toHaveBeenCalledTimes(10);
  });

  it("requires the operator token on both routes", async () => {
    vi.stubEnv("ADMIN_TOKEN", "admin-token-0123456789");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();
    const { toVercelHandler } = await import("../lib/brvm/adapters");
    for (const method of ["GET", "POST"]) {
      const res = { statusCode: 0, status(c: number) { res.statusCode = c; return res; }, json() { return res; }, setHeader() { return res; } };
      await toVercelHandler("/api/brvm30/qualitative/:symbol")({ method, headers: { "x-vercel-forwarded-for": "203.0.113.99" }, query: { symbol: "SNTS" }, body: { action: "generate" } }, res);
      expect(res.statusCode).toBe(401);
    }
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("returns a generic error when Gemini fails", async () => {
    const { service } = await load();
    generateContent.mockRejectedValue(new Error("quota exceeded: secret details"));
    const result = await service.updateQualitative("SNTS", { action: "generate" });
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.body)).not.toContain("secret details");
  });
});
