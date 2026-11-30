/**
 * Types shared by the server (lib/, api/, server.ts) and the React front (imported as
 * "@/lib/brvm/types"). This file must stay types-only: no runtime value.
 */

export type DividendStatus = "a_jour" | "en_attente" | "interrompu" | "aucun";

export interface DividendHistory {
  year: number;
  amount: number;
  paid: boolean;
}

export interface StockData {
  name: string;
  symbol: string;
  country: string;
  sector: string;
  /** Market data is `null` for a "pending" stock that was never quoted. */
  currentPrice: number | null;
  high: number | null;
  low: number | null;
  variation: number | null;
  dividends: DividendHistory[];
  streak: number;
  dividendStatus?: DividendStatus;
  /** Dividend for the latest paid year among N-1 and N-2. */
  latestDividend: number | null;
  lastUpdated: string;
  source: "scraped" | "fallback" | "pending";
}

/** One entry of an official BRVM 30 composition avis (avis n°191-2026 and successors). */
export interface CompositionEntry {
  symbol: string;
  name: string;
  country: string;
  sector: string;
}

/**
 * Candidate composition extracted from an official avis.
 * Kept isolated from the served stocks until a human confirms it (see RAPPORT, section 3.3).
 */
export interface PendingComposition {
  id: string;
  url: string;
  avis: string;
  date: string;
  archivedPdfUrl: string;
  stocks: CompositionEntry[];
}

export interface BrvmState {
  stocks: StockData[];
  lastSync: string;
  compositionVersion?: string;
  /** URL of the composition avis that was confirmed and activated. */
  lastAnalyzedAvisUrl?: string;
  /** URL associated with the latest composition analysis attempt (successful or not). */
  lastCompositionCheckUrl?: string;
  /** Persistent timestamp of the latest composition analysis attempt, kept even on failure. */
  lastCompositionCheckAt?: string;
  /**
   * URL whose successful extraction showed a composition identical to the active one.
   * Stored so the same avis is never sent to the model twice.
   */
  lastUnchangedAvisUrl?: string;
  /** Candidate composition awaiting explicit human confirmation. */
  pendingComposition?: PendingComposition;
}

export interface BulletinItem {
  dateStr: string;
  dateCode: string;
  url: string;
}

/** Web source cited by an AI bulletin analysis. */
export interface BulletinSource {
  title: string;
  uri: string;
}

/** Company description generated with Google Search grounding; never stored without a source (audit M-06). */
export interface CompanyDescription {
  description: string;
  sources: BulletinSource[];
  /** ISO timestamp of the generation. */
  generatedAt: string;
}

export interface BulletinAnalysis {
  analysis: string;
  sources: BulletinSource[];
}

/** Body returned by GET /api/brvm30/stocks. */
export interface BRVMResponse {
  success: boolean;
  stocks: StockData[];
  lastSync: string;
  isSyncing: boolean;
  message?: string;
  brvm30Url?: string;
  compositionVersion?: string;
  /** Pending composition awaiting operator confirmation. */
  compositionUpdate?: PendingComposition | null;
}
