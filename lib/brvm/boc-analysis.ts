import type { BulletinAnalysis } from "./types.js";
import { SCRAPE_HEADERS } from "./constants.js";
import { BusinessError } from "./errors.js";

/** OpenRouter model used to analyze bulletins (Claude Haiku 5.5 by default). */
export const BOC_ANALYSIS_MODEL = process.env.BOC_ANALYSIS_MODEL || "anthropic/claude-haiku-5.5";

const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";

/** Largest bulletin PDF accepted (a BOC weighs well under 5 MB). */
export const MAX_BULLETIN_PDF_BYTES = 15 * 1024 * 1024;

/** Download and analysis budgets, kept together under the 60 s limit of a Vercel function. */
const PDF_DOWNLOAD_TIMEOUT_MS = 15_000;
const ANALYSIS_TIMEOUT_MS = 38_000;
const MAX_OUTPUT_TOKENS = 4_000;

type FetchLike = typeof fetch;

/** True for an https URL served by www.brvm.org, the only origin bulletins come from. */
function isBrvmUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === "www.brvm.org";
  } catch {
    return false;
  }
}

/** Formats an eight-digit date code (AAAAMMJJ) as JJ/MM/AAAA. */
function displayDate(dateCode: string): string {
  return /^\d{8}$/.test(dateCode) ? `${dateCode.slice(6, 8)}/${dateCode.slice(4, 6)}/${dateCode.slice(0, 4)}` : dateCode;
}

/**
 * Downloads an official bulletin PDF from www.brvm.org on the server side, so that the
 * model reads the real document instead of fetching (or guessing) it itself.
 * Business failures (unreachable file, not a PDF, too large) throw a BusinessError.
 */
export async function downloadBulletinPdf(pdfUrl: string, fetchImpl: FetchLike = fetch): Promise<Uint8Array> {
  if (!isBrvmUrl(pdfUrl)) {
    throw new BusinessError("Seuls les bulletins publiés sur www.brvm.org peuvent être analysés.");
  }

  let res: Response;
  try {
    res = await fetchImpl(pdfUrl, {
      headers: { ...SCRAPE_HEADERS, Accept: "application/pdf,*/*;q=0.8" },
      signal: AbortSignal.timeout(PDF_DOWNLOAD_TIMEOUT_MS),
    });
  } catch (error) {
    console.error(`Bulletin download failed for ${pdfUrl}:`, error);
    throw new BusinessError("Le bulletin n'a pas pu être téléchargé depuis brvm.org. Réessayez plus tard.");
  }

  // A redirect must not lead outside the BRVM website.
  if (res.url && !isBrvmUrl(res.url)) {
    throw new BusinessError("Le lien du bulletin redirige hors de www.brvm.org.");
  }
  if (!res.ok) {
    console.error(`Bulletin download for ${pdfUrl} answered HTTP ${res.status}.`);
    throw new BusinessError("Le bulletin n'a pas pu être téléchargé depuis brvm.org. Réessayez plus tard.");
  }

  const declaredLength = Number(res.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BULLETIN_PDF_BYTES) {
    throw new BusinessError("Le fichier du bulletin est trop volumineux pour être analysé.");
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_BULLETIN_PDF_BYTES) {
    throw new BusinessError("Le fichier du bulletin est trop volumineux pour être analysé.");
  }
  // Every PDF starts with "%PDF-": an HTML error page served with status 200 is rejected here.
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new BusinessError("Le fichier téléchargé n'est pas un PDF de bulletin valide.");
  }
  return bytes;
}

/** Builds the analysis instructions; the model must rely on the attached document only. */
function bulletinPrompt(dateCode: string): string {
  return `Le document joint est le Bulletin Officiel de la Cote (BOC) de la BRVM (Bourse Régionale des Valeurs Mobilières) du ${displayDate(dateCode)}.
Rédige en français un rapport structuré en Markdown (titres ##, listes, tableaux Markdown si utile, jamais de HTML) couvrant :
- les indices (BRVM Composite, BRVM 30, BRVM Prestige) et leurs variations ;
- les volumes et valeurs échangés, et la capitalisation ;
- les principales hausses et baisses de la séance ;
- le marché obligataire ;
- les détachements de dividendes et opérations sur titres annoncés ;
- les faits saillants de la séance.
Règles strictes : n'utilise que les informations lues dans le document joint ; reprends les chiffres exactement comme imprimés ;
n'invente aucun chiffre, aucune valeur, aucune date ; si une rubrique est absente du document, écris qu'elle n'y figure pas.
Commence directement par le rapport, sans phrase d'introduction.`;
}

/** Shape of the OpenRouter chat completion fields read here. */
type OpenRouterResponse = {
  error?: { code?: number | string; message?: string };
  choices?: Array<{
    finish_reason?: string | null;
    error?: { code?: number | string; message?: string };
    message?: { content?: string | Array<{ type?: string; text?: string }> | null };
  }>;
};

/** Extracts the answer text, whether the content comes as a string or as text parts. */
function answerText(data: OpenRouterResponse): string {
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (part.type === "text" && typeof part.text === "string" ? part.text : ""))
      .join("")
      .trim();
  }
  return "";
}

/**
 * Analyzes an official bulletin PDF with Claude Haiku 5.5 through OpenRouter. The PDF is
 * sent as a file (native parsing: no OCR fee); the only source is the bulletin itself.
 * A missing key or a saturated provider throws a BusinessError; any other failure throws
 * a technical error whose message stays in the server logs.
 */
export async function analyzeBulletinPdf(
  dateCode: string,
  pdf: Uint8Array,
  pdfUrl: string,
  fetchImpl: FetchLike = fetch
): Promise<BulletinAnalysis> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new BusinessError("L'analyse des bulletins n'est pas configurée sur ce serveur.");
  }

  const body = {
    model: BOC_ANALYSIS_MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: bulletinPrompt(dateCode) },
          {
            type: "file",
            file: {
              filename: `BOC_${dateCode}.pdf`,
              file_data: `data:application/pdf;base64,${Buffer.from(pdf).toString("base64")}`,
            },
          },
        ],
      },
    ],
    plugins: [{ id: "file-parser", pdf: { engine: "native" } }],
  };

  let res: Response;
  try {
    res = await fetchImpl(OPENROUTER_CHAT_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ANALYSIS_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new BusinessError("L'analyse du bulletin a pris trop de temps. Réessayez dans quelques instants.");
    }
    throw error;
  }

  const data = (await res.json().catch(() => ({}))) as OpenRouterResponse;
  if (res.status === 429) {
    throw new BusinessError("Le service d'analyse est saturé. Réessayez dans quelques minutes.");
  }
  // 402: the OpenRouter account has no credit left (files need a paid balance). 401/403: key refused.
  // Both are configuration problems the operator must fix; the provider's text stays in the logs.
  if (res.status === 402) {
    console.error(`OpenRouter HTTP 402 for bulletin ${dateCode}: ${data.error?.message ?? "insufficient credits"}`);
    throw new BusinessError("Le crédit du service d'analyse (OpenRouter) est épuisé. L'administrateur doit le recharger.");
  }
  if (res.status === 401 || res.status === 403) {
    console.error(`OpenRouter HTTP ${res.status} for bulletin ${dateCode}: ${data.error?.message ?? "key refused"}`);
    throw new BusinessError("La clé du service d'analyse (OpenRouter) est refusée. L'administrateur doit la vérifier.");
  }
  if (!res.ok || data.error) {
    throw new Error(`OpenRouter HTTP ${res.status}: ${data.error?.message ?? "réponse sans détail"}`);
  }
  const choiceError = data.choices?.[0]?.error;
  if (choiceError) {
    throw new Error(`OpenRouter choice error ${choiceError.code ?? ""}: ${choiceError.message ?? ""}`);
  }

  const analysis = answerText(data);
  if (!analysis) {
    throw new Error(`OpenRouter returned no analysis (finish_reason: ${data.choices?.[0]?.finish_reason ?? "none"}).`);
  }
  if (data.choices?.[0]?.finish_reason === "length") {
    console.warn(`Bulletin ${dateCode} analysis was cut at ${MAX_OUTPUT_TOKENS} output tokens.`);
  }

  return {
    analysis,
    sources: [{ title: `Bulletin Officiel de la Cote du ${displayDate(dateCode)} (brvm.org)`, uri: pdfUrl }],
  };
}
