// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCompanyPresentation } from "../lib/brvm/scrape";

type Service = typeof import("../lib/brvm/service");
type Store = typeof import("../lib/brvm/store");

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@google/genai")>()),
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

const TEXT = "Sonatel est l'opérateur historique de télécommunications du Sénégal.";
const SOURCE = { title: "Sonatel", uri: "https://www.sonatel.sn" };

/** Gemini answer with the given text and grounding sources. */
function answer(text: string, sources: { title?: string; uri?: string }[]) {
  return {
    text,
    candidates: [{ groundingMetadata: { groundingChunks: sources.map((web) => ({ web })) } }],
  };
}

/** Loads fresh store and service modules in memory mode. */
async function load(): Promise<{ service: Service; store: Store }> {
  vi.resetModules();
  return { store: await import("../lib/brvm/store"), service: await import("../lib/brvm/service") };
}

beforeEach(() => {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  generateContent.mockReset();
  // No network in tests: by default the Sika company page is unavailable.
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Sourced company descriptions (audit M-06)", () => {
  it("asks Gemini with Google Search, returns the sources and caches the description", async () => {
    const { service, store } = await load();
    generateContent.mockResolvedValue(answer(TEXT, [SOURCE, SOURCE, { title: "Wiki", uri: "https://fr.wikipedia.org/wiki/Sonatel" }]));

    const result = await service.companyDescription("SNTS", "sn");

    expect(generateContent.mock.calls[0][0].config.tools).toEqual([{ googleSearch: {} }]);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      success: true,
      description: TEXT,
      source: "ai-generation",
      sources: [SOURCE, { title: "Wiki", uri: "https://fr.wikipedia.org/wiki/Sonatel" }],
    });
    expect(await store.getDescription("SNTS.sn")).toMatchObject({ description: TEXT, sources: [SOURCE, expect.anything()] });

    // Served from the cache next time, without a model call.
    const again = await service.companyDescription("SNTS", "sn");
    expect(again.body).toMatchObject({ description: TEXT, source: "cache", sources: [SOURCE, expect.anything()] });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("rejects a description without any source: nothing shown, nothing cached", async () => {
    const { service, store } = await load();
    generateContent.mockResolvedValue(answer(TEXT, []));

    const result = await service.companyDescription("SNTS", "sn");

    expect(result.body).toEqual({ success: true, description: null, sources: [], source: "none" });
    expect(await store.getDescription("SNTS.sn")).toBeNull();
  });

  it("answers no description when Gemini is not configured or fails", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    let { service } = await load();
    expect((await service.companyDescription("SNTS", "sn")).body).toMatchObject({ description: null, source: "none" });

    vi.stubEnv("GEMINI_API_KEY", "test-key");
    ({ service } = await load());
    generateContent.mockRejectedValue(new Error("quota"));
    expect((await service.companyDescription("SNTS", "sn")).body).toMatchObject({ description: null, source: "none" });
  });

  it("still answers 404 for a stock outside the index", async () => {
    const { service } = await load();
    expect((await service.companyDescription("ZZZZ", "ci")).status).toBe(404);
    expect(generateContent).not.toHaveBeenCalled();
  });
});

const SHEC_HTML = fs.readFileSync(path.join(__dirname, "fixtures", "sika-societe-SHEC.html"), "utf-8");

describe("Company presentation from Sika Finance (Tonen comment)", () => {
  it("reads the 'La société' paragraph, one line per source line, and nothing else", () => {
    const text = parseCompanyPresentation(SHEC_HTML);
    expect(text?.split("\n")).toHaveLength(3);
    expect(text).toMatch(/^VIVO ENERGY Côte d'Ivoire est l'un des principaux acteurs/);
    expect(text).not.toContain("Téléphone");
    expect(text).not.toMatch(/ {2}/);
    expect(parseCompanyPresentation("<p><b>La société : </b>Court.</p>")).toBeNull();
    expect(parseCompanyPresentation("<p><b>Téléphone : </b>(+225) 21-75-27-27</p>")).toBeNull();
  });

  it("serves the Sika presentation first, without calling Gemini, and caches it with its origin", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(SHEC_HTML, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, store } = await load();

    const result = await service.companyDescription("SHEC", "ci");

    expect(fetchMock.mock.calls[0][0]).toBe("https://www.sikafinance.com/marches/societe/SHEC.ci");
    expect(generateContent).not.toHaveBeenCalled();
    expect(result.body).toMatchObject({
      success: true,
      origin: "sika",
      source: "sika",
      sources: [{ title: "Sika Finance — fiche société", uri: "https://www.sikafinance.com/marches/societe/SHEC.ci" }],
    });
    expect((result.body as { description: string }).description).toMatch(/^VIVO ENERGY/);
    expect(await store.getDescription("SHEC.ci")).toMatchObject({ origin: "sika" });

    const again = await service.companyDescription("SHEC", "ci");
    expect(again.body).toMatchObject({ source: "cache", origin: "sika" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to Gemini when Sika has no presentation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html><body><p>Rien</p></body></html>", { status: 200 })));
    const { service } = await load();
    generateContent.mockResolvedValue(answer(TEXT, [SOURCE]));

    const result = await service.companyDescription("SNTS", "sn");

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(result.body).toMatchObject({ description: TEXT, origin: "ai", source: "ai-generation" });
  });
});
