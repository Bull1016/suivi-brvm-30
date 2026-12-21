// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeBulletinPdf, BOC_ANALYSIS_MODEL, downloadBulletinPdf, MAX_BULLETIN_PDF_BYTES } from "../lib/brvm/boc-analysis";
import { BusinessError } from "../lib/brvm/errors";
import * as bulletins from "../lib/brvm/bulletins";
import * as bocAnalysis from "../lib/brvm/boc-analysis";
import { analyzeBulletin } from "../lib/brvm/service";

const URL_OK = "https://www.brvm.org/sites/default/files/boc_20261218_2.pdf";
const PDF = new TextEncoder().encode("%PDF-1.7 fake bulletin bytes");

/** Builds a fetch double answering with the given response, recording its calls. */
function fetchReturning(response: Response) {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response);
}

/** A fetch Response whose url is set, as after a real (possibly redirected) download. */
function responseAt(url: string, body: BodyInit | null, init: ResponseInit = {}): Response {
  const res = new Response(body, init);
  Object.defineProperty(res, "url", { value: url });
  return res;
}

function openRouterAnswer(content: unknown, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content } }], ...extra }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("downloadBulletinPdf", () => {
  it("returns the PDF bytes of an official bulletin", async () => {
    const fetchImpl = fetchReturning(responseAt(URL_OK, PDF, { status: 200 }));
    const bytes = await downloadBulletinPdf(URL_OK, fetchImpl);
    expect(new TextDecoder().decode(bytes)).toBe("%PDF-1.7 fake bulletin bytes");
    expect(fetchImpl).toHaveBeenCalledWith(URL_OK, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("refuses a URL outside www.brvm.org without downloading it", async () => {
    const fetchImpl = fetchReturning(responseAt(URL_OK, PDF));
    await expect(downloadBulletinPdf("https://evil.example/boc.pdf", fetchImpl)).rejects.toBeInstanceOf(BusinessError);
    await expect(downloadBulletinPdf("http://www.brvm.org/boc.pdf", fetchImpl)).rejects.toBeInstanceOf(BusinessError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a redirect leading outside www.brvm.org", async () => {
    const fetchImpl = fetchReturning(responseAt("https://evil.example/boc.pdf", PDF));
    await expect(downloadBulletinPdf(URL_OK, fetchImpl)).rejects.toThrow("redirige hors de www.brvm.org");
  });

  it("rejects an HTML page served instead of the PDF", async () => {
    const fetchImpl = fetchReturning(responseAt(URL_OK, "<html>Maintenance</html>", { status: 200 }));
    await expect(downloadBulletinPdf(URL_OK, fetchImpl)).rejects.toThrow("n'est pas un PDF");
  });

  it("turns an HTTP error or a network failure into a business error", async () => {
    await expect(downloadBulletinPdf(URL_OK, fetchReturning(responseAt(URL_OK, "", { status: 404 })))).rejects.toBeInstanceOf(
      BusinessError
    );
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(downloadBulletinPdf(URL_OK, failing)).rejects.toBeInstanceOf(BusinessError);
  });

  it("rejects a file declared larger than the limit", async () => {
    const res = responseAt(URL_OK, PDF, { status: 200, headers: { "content-length": String(MAX_BULLETIN_PDF_BYTES + 1) } });
    await expect(downloadBulletinPdf(URL_OK, fetchReturning(res))).rejects.toThrow("trop volumineux");
  });
});

describe("analyzeBulletinPdf", () => {
  beforeEach(() => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  });

  it("sends the PDF as a file to Claude Haiku 5.5 and cites the bulletin as the source", async () => {
    const fetchImpl = fetchReturning(openRouterAnswer("## Indices\nBRVM Composite en hausse."));
    const result = await analyzeBulletinPdf("20261218", PDF, URL_OK, fetchImpl);

    expect(result).toEqual({
      analysis: "## Indices\nBRVM Composite en hausse.",
      sources: [{ title: "Bulletin Officiel de la Cote du 18/12/2026 (brvm.org)", uri: URL_OK }],
    });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe(BOC_ANALYSIS_MODEL);
    expect(BOC_ANALYSIS_MODEL).toBe("anthropic/claude-haiku-5.5");
    expect(body.plugins).toEqual([{ id: "file-parser", pdf: { engine: "native" } }]);
    const file = body.messages[0].content.find((part: { type: string }) => part.type === "file");
    expect(file.file.file_data).toBe(`data:application/pdf;base64,${Buffer.from(PDF).toString("base64")}`);
    const text = body.messages[0].content.find((part: { type: string }) => part.type === "text");
    expect(text.text).toContain("18/12/2026");
    expect(text.text).toContain("n'invente aucun chiffre");
  });

  it("joins the text parts of an array content", async () => {
    const fetchImpl = fetchReturning(openRouterAnswer([{ type: "text", text: "## A" }, { type: "text", text: "\nB" }]));
    expect((await analyzeBulletinPdf("20261218", PDF, URL_OK, fetchImpl)).analysis).toBe("## A\nB");
  });

  it("fails as a business error without an OpenRouter key, without calling the network", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const fetchImpl = fetchReturning(openRouterAnswer("x"));
    await expect(analyzeBulletinPdf("20261218", PDF, URL_OK, fetchImpl)).rejects.toBeInstanceOf(BusinessError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps a saturated provider (429) to a business error", async () => {
    const fetchImpl = fetchReturning(new Response(JSON.stringify({ error: { code: 429, message: "rate" } }), { status: 429 }));
    await expect(analyzeBulletinPdf("20261218", PDF, URL_OK, fetchImpl)).rejects.toBeInstanceOf(BusinessError);
  });

  it("maps missing credits (402) and a refused key (401/403) to explicit business errors", async () => {
    const noCredit = fetchReturning(
      new Response(JSON.stringify({ error: { code: 402, message: "This request requires at least $0.50 in balance for files." } }), {
        status: 402,
      })
    );
    const err = await analyzeBulletinPdf("20261218", PDF, URL_OK, noCredit).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BusinessError);
    expect((err as Error).message).toContain("crédit");
    expect((err as Error).message).not.toContain("$0.50");

    for (const status of [401, 403]) {
      const refused = fetchReturning(new Response(JSON.stringify({ error: { code: status, message: "No auth" } }), { status }));
      await expect(analyzeBulletinPdf("20261218", PDF, URL_OK, refused)).rejects.toThrow("clé");
    }
  });

  it("keeps provider errors technical (never shown to the user)", async () => {
    const httpError = fetchReturning(new Response(JSON.stringify({ error: { code: 502, message: "Provider returned an error" } }), { status: 502 }));
    const err = await analyzeBulletinPdf("20261218", PDF, URL_OK, httpError).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(BusinessError);

    const choiceError = fetchReturning(
      new Response(JSON.stringify({ choices: [{ finish_reason: "error", error: { code: 500, message: "boom" } }] }), { status: 200 })
    );
    await expect(analyzeBulletinPdf("20261218", PDF, URL_OK, choiceError)).rejects.not.toBeInstanceOf(BusinessError);

    await expect(analyzeBulletinPdf("20261218", PDF, URL_OK, fetchReturning(openRouterAnswer("  ")))).rejects.toThrow(
      "no analysis"
    );
  });

  it("maps a timeout to a business error", async () => {
    const timingOut = vi.fn(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    await expect(analyzeBulletinPdf("20261218", PDF, URL_OK, timingOut)).rejects.toThrow("trop de temps");
  });
});

describe("analyzeBulletin service", () => {
  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("KV_REST_API_URL", "");
    vi.spyOn(bulletins, "scrapeOfficialBulletins").mockResolvedValue([
      { dateCode: "20261218", dateStr: "18/12/2026", url: URL_OK },
    ]);
  });

  it("returns a business failure message as is, with status 502", async () => {
    vi.spyOn(bocAnalysis, "downloadBulletinPdf").mockRejectedValue(
      new BusinessError("Le bulletin n'a pas pu être téléchargé depuis brvm.org. Réessayez plus tard.")
    );
    const result = await analyzeBulletin("20261218", URL_OK);
    expect(result).toEqual({
      status: 502,
      body: { success: false, message: "Le bulletin n'a pas pu être téléchargé depuis brvm.org. Réessayez plus tard." },
    });
  });

  it("hides a technical failure behind a generic message and an errorId", async () => {
    vi.spyOn(bocAnalysis, "downloadBulletinPdf").mockResolvedValue(PDF);
    vi.spyOn(bocAnalysis, "analyzeBulletinPdf").mockRejectedValue(new Error("OpenRouter HTTP 502: secret detail"));
    const result = await analyzeBulletin("20261218", URL_OK);
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.body)).not.toContain("secret detail");
    expect(result.body).toMatchObject({ success: false, message: "Erreur lors de la génération de l'analyse." });
  });

  it("caches and returns a successful analysis", async () => {
    vi.spyOn(bocAnalysis, "downloadBulletinPdf").mockResolvedValue(PDF);
    const analyze = vi
      .spyOn(bocAnalysis, "analyzeBulletinPdf")
      .mockResolvedValue({ analysis: "## Rapport", sources: [{ title: "BOC", uri: URL_OK }] });
    const first = await analyzeBulletin("20261218", URL_OK);
    expect(first).toEqual({ status: 200, body: { success: true, analysis: "## Rapport", sources: [{ title: "BOC", uri: URL_OK }] } });
    const second = await analyzeBulletin("20261218", URL_OK);
    expect(second.body).toMatchObject({ source: "cache" });
    expect(analyze).toHaveBeenCalledTimes(1);
  });
});
