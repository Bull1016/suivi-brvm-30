// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as scrape from "../lib/brvm/scrape";
import { BusinessError } from "../lib/brvm/errors";
import { syncDividendsForSymbol, syncQuotations } from "../lib/brvm/service";
import { apiErrorMessage } from "../src/utils/api";

vi.mock("../lib/brvm/scrape", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/brvm/scrape")>()),
  scrapeSikaQuotes: vi.fn(),
  fetchMarketIndices: vi.fn(async () => []),
  fetchBRVMSectors: vi.fn(),
  scrapeStockDividends: vi.fn(),
  scrapeStockFundamentals: vi.fn(async () => ({ company: null, quote: null, history: null, events: null, errors: [] })),
}));

const mocked = vi.mocked(scrape);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mocked.fetchBRVMSectors.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Audit M-03: only messages written for the user reach the client.
describe("Service error messages (audit M-03)", () => {
  it("returns a business error message as is", async () => {
    mocked.scrapeSikaQuotes.mockResolvedValue([]);
    const result = await syncQuotations();
    expect(result.status).toBe(500);
    expect(result.body).toEqual({
      success: false,
      message: "La synchronisation a échoué: Aucune cotation n'a pu être extraite de Sika Finance.",
    });
  });

  it("replaces a technical error with a generic message and a correlation id", async () => {
    mocked.scrapeSikaQuotes.mockRejectedValue(new Error("getaddrinfo ENOTFOUND internal-proxy.local"));
    const result = await syncQuotations();
    expect(result.status).toBe(500);
    const body = result.body as { message: string; errorId: string };
    expect(body.message).toBe("La synchronisation a échoué.");
    expect(body.errorId).toMatch(UUID);
    expect(JSON.stringify(body)).not.toContain("ENOTFOUND");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(body.errorId), expect.any(Error));
  });

  it("applies the same rule to the dividend synchronization", async () => {
    mocked.scrapeStockDividends.mockRejectedValueOnce(new BusinessError("Aucun tableau de dividendes n'a pu être extrait de la page."));
    const business = await syncDividendsForSymbol("SNTS");
    expect(business.body).toEqual({
      success: false,
      message: "La synchronisation des dividendes a échoué: Aucun tableau de dividendes n'a pu être extrait de la page.",
    });

    mocked.scrapeStockDividends.mockRejectedValueOnce(new Error("Failed to fetch cotation detail: HTTP 503"));
    const technical = await syncDividendsForSymbol("SNTS");
    expect(technical.status).toBe(500);
    expect((technical.body as { message: string }).message).toBe("La synchronisation des dividendes a échoué.");
    expect((technical.body as { errorId: string }).errorId).toMatch(UUID);
  });
});

describe("apiErrorMessage", () => {
  it("appends the short correlation id when the server returned one", () => {
    expect(
      apiErrorMessage({ message: "Échec.", errorId: "1a2b3c4d-0000-4000-8000-000000000000" }, "fallback")
    ).toBe("Échec. (réf. 1a2b3c4d)");
  });

  it("falls back when no usable message is returned", () => {
    expect(apiErrorMessage({ message: "Échec." }, "fallback")).toBe("Échec.");
    expect(apiErrorMessage({}, "fallback")).toBe("fallback");
    expect(apiErrorMessage(null, "fallback")).toBe("fallback");
    expect(apiErrorMessage({ message: 42 }, "fallback")).toBe("fallback");
  });
});
