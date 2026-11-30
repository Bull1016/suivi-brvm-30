// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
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
