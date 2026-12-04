import { GoogleGenAI, Type, type GenerateContentResponse } from "@google/genai";
import type { BulletinSource } from "./types.js";
import { parseQualitativeAnswer, type QualitativeContent } from "./fundamentals/qualitative.js";

export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";

let ai: GoogleGenAI | null | undefined;

/** Returns the lazily initialized Gemini client when an API key is configured. */
export function getGemini(): GoogleGenAI | null {
  if (ai !== undefined) return ai;
  if (!process.env.GEMINI_API_KEY) {
    ai = null;
    return ai;
  }
  ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
  });
  return ai;
}

/** Web sources cited by a grounded Gemini answer (Google Search), without duplicates. */
function groundingSources(response: GenerateContentResponse): BulletinSource[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: BulletinSource[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const web = (chunk as { web?: { title?: string; uri?: string } }).web;
    if (web?.uri && !seen.has(web.uri)) {
      seen.add(web.uri);
      sources.push({ title: web.title || web.uri, uri: web.uri });
    }
  }
  return sources;
}

/**
 * Generates a French company description grounded with Google Search (audit M-06).
 * Returns null without a client, without text, or when no web source backs the answer:
 * an unsourced description is never shown nor cached.
 */
export async function generateCompanyDescription(
  companyName: string,
  symbol: string,
  country: string
): Promise<{ description: string; sources: BulletinSource[] } | null> {
  const client = getGemini();
  if (!client) return null;

  const prompt = `Rédige en français une présentation factuelle de 1 à 3 paragraphes de l'entreprise "${companyName}", cotée à la BRVM (symbole ${symbol}, pays ${country.toUpperCase()}).
Utilise la recherche web et n'écris que ce que les sources trouvées confirment : activité principale, services, implantation.
N'invente aucune date, aucun chiffre, aucun classement. Si une information n'est pas confirmée par une source, omets-la.
Réponds uniquement par le texte de la présentation, sans titre, sans liste et sans mise en forme Markdown.`;

  // Plain text answer: the JSON response mode is not used together with the search tool.
  const response = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: { tools: [{ googleSearch: {} }] },
  });

  const description = response.text?.trim() || "";
  const sources = groundingSources(response);
  if (description.length <= 10 || sources.length === 0) return null;
  return { description, sources };
}

/**
 * Proposes the qualitative profile of a listed company (plan phase 6, D8), grounded with
 * Google Search. Returns null without a client, when the answer holds no usable JSON, or
 * when no web source backs it: nothing unsourced is ever kept. The proposal is only shown
 * after an operator validates it.
 */
export async function generateQualitativeProfile(
  companyName: string,
  symbol: string,
  country: string,
  sector: string
): Promise<{ content: QualitativeContent; sources: BulletinSource[] } | null> {
  const client = getGemini();
  if (!client) return null;

  const prompt = `Tu prépares la fiche qualitative de l'entreprise "${companyName}", cotée à la BRVM (symbole ${symbol}, pays ${country.toUpperCase()}, secteur ${sector}).
Utilise la recherche web et n'écris que ce que les sources trouvées confirment. N'invente aucune date, aucun chiffre, aucun classement, aucun nom.
Si une information n'est pas confirmée par une source, mets null.
Réponds uniquement par un objet JSON (sans texte autour), en français, avec exactement cette structure :
{
  "identity": {
    "foundedYear": nombre ou null,
    "listingYear": année d'introduction à la BRVM, nombre ou null,
    "activities": "activités principales" ou null,
    "marketPosition": "position sur ses marchés" ou null,
    "competitors": "principaux concurrents" ou null
  },
  "strategy": {
    "competitiveAdvantage": "ce qui différencie l'entreprise" ou null,
    "positioning": "leader ou non sur son marché" ou null,
    "competition": "évolution de la concurrence" ou null,
    "dependency": "dépendance à un client, un fournisseur, une matière première ou l'État" ou null,
    "regulation": "cadre réglementaire de l'activité" ou null,
    "investments": "projets d'investissement et perspectives" ou null,
    "innovation": "capacité d'adaptation" ou null,
    "governance": "gouvernance et actionnariat de référence" ou null,
    "risks": "principaux risques économiques et sectoriels" ou null
  }
}
Chaque texte fait au plus trois phrases, sans Markdown.`;

  // The JSON response mode is not used together with the search tool: the JSON is parsed from the text.
  const response = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: { tools: [{ googleSearch: {} }] },
  });

  const content = parseQualitativeAnswer(response.text ?? "");
  const sources = groundingSources(response);
  if (!content || sources.length === 0) return null;
  return { content, sources };
}

/**
 * Extracts the BRVM 30 composition from an official avis PDF.
 * The result is intentionally untyped: it is always validated mechanically
 * before being turned into a candidate (see `validateCompositionPayload`).
 */
export async function extractCompositionFromAvis(pdfUrl: string): Promise<unknown> {
  const client = getGemini();
  if (!client) {
    throw new Error("GEMINI_API_KEY n'est pas configurée.");
  }

  const prompt = `Tu lis un avis officiel de la BRVM (Bourse Régionale des Valeurs Mobilières) disponible ici : ${pdfUrl}.
Extrait la nouvelle composition de l'indice BRVM 30 annoncée par cet avis.
Règles strictes :
- Retourne exactement 30 titres, sans invention : si le document ne contient pas la liste complète, retourne seulement ce que tu lis réellement.
- Le symbole est le code BRVM du titre (ex. SNTS, SGBC), en majuscules, sans espace.
- Le pays est le code ISO à deux lettres en minuscules (ci, sn, bf, tg, bj, ml, ne).
- Le secteur doit être exactement l'un de : "Consommation de Base", "Consommation Discrétionnaire", "Énergie", "Industriels", "Services Financiers", "Services Publics", "Télécommunications".
- "avis" est le numéro d'avis tel qu'imprimé (ex. "191-2026") et "date" sa date au format AAAA-MM-JJ.`;

  const response = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      tools: [{ urlContext: { url: pdfUrl } }],
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          avis: { type: Type.STRING },
          date: { type: Type.STRING },
          stocks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                symbol: { type: Type.STRING },
                name: { type: Type.STRING },
                country: { type: Type.STRING },
                sector: { type: Type.STRING },
              },
              required: ["symbol", "name", "country", "sector"],
            },
          },
        },
        required: ["avis", "date", "stocks"],
      },
    },
  });

  const text = response.text?.trim() || "";
  if (!text) {
    throw new Error("Gemini n'a extrait aucune composition de l'avis.");
  }

  return JSON.parse(text) as unknown;
}

/** Generates a sourced Markdown analysis for a BRVM bulletin. */
export async function analyzeBulletinWithGemini(dateCode: string, pdfUrl: string) {
  const client = getGemini();
  if (!client) {
    throw new Error("GEMINI_API_KEY n'est pas configurée.");
  }

  const prompt = `Tu es un analyste financier de la Bourse Régionale des Valeurs Mobilières (BRVM).
Analyse le Bulletin Officiel de la Cote (BOC) du ${dateCode} disponible ici : ${pdfUrl}.
Rédige en français un rapport structuré (markdown) couvrant :
- indices (BRVM Composite, BRVM 30) et variations
- volumes et valeurs échangés
- principales hausses / baisses
- obligations et détachements de dividendes s'ils sont mentionnés
- faits saillants de la séance
Cite uniquement des informations cohérentes avec un BOC BRVM.`;

  const response = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }, { urlContext: { url: pdfUrl } }],
    },
  });

  const analysis = response.text?.trim() || "";
  if (!analysis) {
    throw new Error("Gemini n'a renvoyé aucune analyse.");
  }

  return { analysis, sources: groundingSources(response) };
}
