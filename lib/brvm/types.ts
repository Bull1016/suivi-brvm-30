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
  /** Year of `latestDividend`; null when neither year paid one. Derived on read. */
  latestDividendYear?: number | null;
  /** Net dividend yield in % (latestDividend / currentPrice); null when either is unknown. Derived on read. */
  dividendYield?: number | null;
  /** currentPrice × shares outstanding, in millions of FCFA; null when unknown. Derived on read. */
  marketCap?: number | null;
  /** Price performances computed at the last recorded session; absent before the first one. */
  performances?: Performances;
  /** Performance over the period chosen in the table (set by the front only). */
  performance?: number | null;
  lastUpdated: string;
  source: "scraped" | "fallback" | "pending";
}

/** One session: ISO date, close (FCFA, on the current share base), traded shares (null: unknown). */
export type PricePoint = [date: string, close: number, volume: number | null];

/** Periods of the price performances. */
export type PerformancePeriod = "w1" | "m1" | "m3" | "m6" | "ytd" | "y1" | "y5";

/** Price performances in %, dividends left out; null when the history is too short. */
export type Performances = Record<"w1" | "m1" | "ytd" | "y1" | "y5", number | null>;

/** Risk and liquidity over the last 12 months, or over the shorter history available. */
export interface RiskProfile {
  from: string;
  to: string;
  sessions: number;
  /** Annualized volatility of the daily returns, in %. */
  volatility: number;
  /** Largest fall from a peak, in % (0 or negative). */
  maxDrawdown: number;
  drawdownFrom: string | null;
  drawdownTo: string | null;
  /** Share of the market sessions without a trade, in %; null when the market calendar is too short. */
  untradedShare: number | null;
}

/** Return with net dividends reinvested, in %, and the number of dividends counted. */
export interface TotalReturn {
  value: number;
  dividends: number;
}

/** Body returned by GET /api/brvm30/fundamentals/:symbol?view=history (stock or index code). */
export interface PriceHistoryResponse {
  success: true;
  symbol: string;
  points: PricePoint[];
  risk: RiskProfile | null;
}

/** Sika code of a followed market index. */
export type MarketIndexCode = "BRVM30" | "BRVMC" | "BRVMPR";

/** Closing value of a BRVM index for one session. */
export interface MarketIndex {
  code: MarketIndexCode;
  value: number;
  /** Change versus the previous session's close, in %, computed from the two closes. */
  variation: number | null;
  /** Session date (YYYY-MM-DD). */
  date: string;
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
  /** Market indices of the last session read. */
  indices?: MarketIndex[];
  /** Session of the served quotations (YYYY-MM-DD); null when it could not be established. */
  sessionDate?: string | null;
  /** Performances of each stock, computed when `historyDate` was recorded. */
  performances?: Record<string, Performances>;
  /** Last session recorded in the price histories. */
  historyDate?: string;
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

/**
 * Company description: the Sika Finance presentation, else one generated with Google Search
 * grounding; never stored without a source (audit M-06).
 */
export interface CompanyDescription {
  description: string;
  sources: BulletinSource[];
  /** Where the text comes from; absent on entries cached before Sika was read (then "ai"). */
  origin?: CompanyDescriptionOrigin;
  /** ISO timestamp of the generation. */
  generatedAt: string;
}

/** Origin of a company description: Sika Finance's own presentation or an AI text. */
export type CompanyDescriptionOrigin = "sika" | "ai";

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
  indices?: MarketIndex[];
  sessionDate?: string | null;
}

// ---------------------------------------------------------------------------
// Fundamental analysis (docs/PLAN_ANALYSE_FONDAMENTALE.md, §4.1)
// ---------------------------------------------------------------------------

/** One grid per BRVM sector (D2); the value is the sector label of the composition. */
export type AnalysisGrid = CompositionEntry["sector"];

/**
 * Accounts perimeter of a reporting period (D10). "unknown" for a period created by the Sika
 * import, which does not state it; the operator sets it in /admin.
 */
export type AccountsScope = "consolidated" | "standalone" | "unknown";

/** Origin of a stored value: imported from Sika or entered in /admin (manual wins, D11). */
export type FieldSource = "sika" | "manual";

/** Reporting period: "FY" = annual accounts, then interim periods (D16). */
export type PeriodKind = "FY" | "H1" | "Q1" | "Q3" | "9M";

/** Tax basis of a dividend amount (D20: amounts are served net). */
export type DividendBasis = "net" | "gross";

/** One shareholder of the Sika company page ("NAME*42,3"). */
export interface Shareholder {
  name: string;
  pct: number;
}

/** Sika company + quote + history pages (one record per stock, D9 and D14). */
export interface MarketProfile {
  sharesOutstanding: number | null;
  floatPct: number | null;
  shareholders: Shareholder[];
  executives: string | null;
  high52w: number | null;
  low52w: number | null;
  /** Average traded shares per session over `avgVolumeSessions` sessions. */
  avgVolume: number | null;
  avgVolumeSessions: number;
  beta1y: number | null;
  fetchedAt: string;
}

/** Income statement of one period, in millions of FCFA (D10). For banks, `revenue` is the PNB. */
export interface IncomeStatement {
  revenue: number | null;
  costOfSales: number | null;
  operatingIncome: number | null;
  financialResult: number | null;
  preTaxIncome: number | null;
  netIncome: number | null;
  netIncomeGroupShare: number | null;
  ebitda: number | null;
  depreciation: number | null;
}

/** Balance sheet at the end of one period, in millions of FCFA. */
export interface BalanceSheet {
  totalAssets: number | null;
  fixedAssets: number | null;
  inventories: number | null;
  receivables: number | null;
  cash: number | null;
  currentAssets: number | null;
  equity: number | null;
  financialDebt: number | null;
  payables: number | null;
  currentLiabilities: number | null;
  totalLiabilities: number | null;
}

/** Cash flow statement of one period, in millions of FCFA. */
export interface CashFlowStatement {
  operating: number | null;
  investing: number | null;
  financing: number | null;
  capex: number | null;
}

/**
 * Per-share amounts in FCFA. Manual entries are on the share base of that period and are
 * adjusted on read (D12); Sika amounts are already on the current base (phase 0, §10.4).
 * Dividends are net (D20).
 */
export interface PerShareAmounts {
  eps: number | null;
  dps: number | null;
}

/** Sika value that disagrees with a manual one (D11); the manual value stays authoritative. */
export interface SikaDiscrepancy {
  sika: number;
  manual: number;
  detectedAt: string;
}

/** One reporting period, amounts in MFCFA, every field nullable (never invented). */
export interface FinancialPeriod {
  year: number;
  period: PeriodKind;
  scope: AccountsScope;
  income: IncomeStatement;
  balance?: BalanceSheet;
  cashFlow?: CashFlowStatement;
  /** Grid-specific fields (plan §3), e.g. "pnb", "costOfRisk". */
  sector?: Record<string, number | null>;
  perShare: PerShareAmounts;
  /** Source of each filled field, by path ("income.revenue", "perShare.dps"…). */
  fieldSources: Record<string, FieldSource>;
  /**
   * Sika values kept beside a manual value they differ from by more than 1 % (D11), by
   * field path; per-share amounts compared on the current share base. Shown in /admin.
   */
  discrepancies?: Record<string, SikaDiscrepancy>;
  documentUrl?: string;
  updatedAt: string;
}

/** Split, bonus issue…: per-share amounts dated before `date` are divided by `factor` (D12). */
export interface CorporateAction {
  symbol: string;
  /** ISO date (YYYY-MM-DD) of the first session on the new share base. */
  date: string;
  /** New shares per old share (10 for a 10-for-1 split, 2 for a 1-for-1 bonus issue). */
  factor: number;
  label: string;
}

/** Dividend event from the Sika events page (D17): raw amount, on the share base of its date. */
export interface DividendEvent {
  /** Ex-dividend date (first date of the Sika period, phase 0 §10.3). */
  exDate: string;
  paymentDate?: string;
  amount: number;
  basis: DividendBasis;
  /**
   * True when the import could not match the amount with the quote page dividend, net or
   * gross (missing corporate action, unknown tax rate…): `basis` is then assumed "net".
   */
  basisUnverified?: boolean;
}

/** One admin change (D18). */
export interface AuditEntry {
  at: string;
  symbol: string;
  path: string;
  before: unknown;
  after: unknown;
}

/** Qualitative profile proposed by Gemini, served only once validated (D8). */
export interface QualitativeProfile {
  status: "pending" | "validated";
  identity: {
    foundedYear: number | null;
    listingYear: number | null;
    activities: string | null;
    marketPosition: string | null;
    competitors: string | null;
  };
  strategy: {
    competitiveAdvantage: string | null;
    positioning: string | null;
    competition: string | null;
    dependency: string | null;
    regulation: string | null;
    investments: string | null;
    innovation: string | null;
    governance: string | null;
    risks: string | null;
  };
  sources: BulletinSource[];
  generatedAt: string;
  validatedAt?: string;
}

/** Fundamental fields of brvm:stock:<SYMB>; a missing field means "no data yet". */
export interface StockFundamentalsRecord {
  market?: MarketProfile;
  financials?: FinancialPeriod[];
  dividendEvents?: DividendEvent[];
  qualitative?: QualitativeProfile;
}

/** Financial period as served: per-share amounts on the current share base. */
export interface ServedFinancialPeriod extends FinancialPeriod {
  /** Divisor applied to the manual per-share amounts (1 when none). */
  perShareAdjustment: number;
  /** Per-share amounts as stored (manual ones on the share base of the period), for /admin. */
  storedPerShare: PerShareAmounts;
}

/** Dividend event as served: raw amount kept, net amount on the current share base. */
export interface ServedDividendEvent extends DividendEvent {
  /** Net amount on the current share base; null when a gross amount has no known tax rate. */
  netAdjustedAmount: number | null;
  adjustmentFactor: number;
}

/** Body returned by GET /api/brvm30/fundamentals/:symbol. */
export interface FundamentalsResponse {
  success: true;
  symbol: string;
  name: string;
  country: string;
  grid: AnalysisGrid;
  /** "pending" when no fundamental data has been imported or entered yet. */
  status: "pending" | "available";
  currentPrice: number | null;
  /** currentPrice × sharesOutstanding, in millions of FCFA. */
  marketCap: number | null;
  market: MarketProfile | null;
  financials: ServedFinancialPeriod[];
  dividendEvents: ServedDividendEvent[];
  corporateActions: CorporateAction[];
  /** Validated profile only (D8). */
  qualitative: QualitativeProfile | null;
  /** Ratios, history and completeness (plan phase 4). */
  analysis: FundamentalAnalysis;
}

/** One stock of a sector, as compared on the stock page (PER and beta comparators). */
export interface SectorPeer {
  symbol: string;
  name: string;
  country: string;
  /** In millions of FCFA; null without a price or a share count. */
  marketCap: number | null;
  /** PER on the current price and the latest annual accounts; null when missing or not meaningful. */
  per: number | null;
  /** Why the PER is null ("non significatif (résultat net)"), when it is not meaningful. */
  perNote?: string;
  /** Year of the accounts behind the PER. */
  perYear: number | null;
  /** One-year beta from Sika. */
  beta1y: number | null;
}

/** Sector-level aggregates of the comparators; each null when no peer has the input. */
export interface SectorAggregates {
  /**
   * Sector PER: total market cap / total implied earnings (Σ cap / Σ cap÷PER), over the peers
   * with both a market cap and a meaningful PER (loss-making stocks left out).
   */
  per: number | null;
  /** Number of peers behind `per`. */
  perCount: number;
  medianPer: number | null;
  medianBeta: number | null;
  /** Beta weighted by market cap, over the peers with both values. */
  weightedBeta: number | null;
  betaCount: number;
}

/** Body returned by GET /api/brvm30/fundamentals/:symbol?view=peers. */
export interface SectorPeersResponse {
  success: true;
  symbol: string;
  sector: string;
  /** Every stock of the sector in the index, the requested one included. */
  peers: SectorPeer[];
  aggregates: SectorAggregates;
  /** Ratios of the requested stock known for at least 3 stocks of the sector, by ratio id. */
  positions: Record<string, RatioPosition>;
}

/** One ratio of a stock against the median of its sector. */
export interface RatioPosition {
  value: number;
  median: number;
  /** Stocks of the sector with a known value, this one included. */
  count: number;
  /** Side of the median, read in the direction of the ratio; null when it has none. */
  side: "better" | "worse" | "equal" | null;
}

/** Figures of one stock for the ratio filters and the dividend calendar. */
export interface MarketFundamentals {
  symbol: string;
  latestYear: number | null;
  /** Completeness score, in %. */
  completeness: number;
  /** Ratios of the latest annual accounts, by id; null when missing or not meaningful. */
  ratios: Record<string, number | null>;
  dividendEvents: Pick<ServedDividendEvent, "exDate" | "paymentDate" | "netAdjustedAmount" | "basisUnverified">[];
}

/** Body returned by GET /api/brvm30/fundamentals/ALL?view=market. */
export interface MarketFundamentalsResponse {
  success: true;
  stocks: MarketFundamentals[];
}

/** Passages of one analyzed bulletin that name a stock. */
export interface StockNotice {
  dateCode: string;
  date: string;
  url: string;
  passages: string[];
}

/** Body returned by GET /api/brvm30/fundamentals/:symbol?view=notices. */
export interface StockNoticesResponse {
  success: true;
  symbol: string;
  notices: StockNotice[];
  /** Bulletins already analyzed, among the `listed` latest ones. */
  analyzed: number;
  listed: number;
}

/** Unit of a computed ratio. */
export type RatioUnit = "%" | "x" | "FCFA" | "MFCFA" | "jours";

/**
 * One computed ratio (plan phase 4). `value` is null when an input is missing (listed in
 * `missing`, never replaced by 0) or when the ratio is not meaningful (`note`).
 */
export interface RatioValue {
  id: string;
  label: string;
  unit: RatioUnit;
  value: number | null;
  missing: string[];
  note?: string;
}

/** Ratios of one annual period, in the grid's display order (hidden ratios left out). */
export interface PeriodRatios {
  year: number;
  ratios: RatioValue[];
}

/** One line of the 5-year history (§5): yearly values, year-on-year growth and CAGR. */
export interface HistoryLine {
  id: string;
  label: string;
  unit: RatioUnit;
  values: { year: number; value: number | null }[];
  /** Growth versus the previous year, in %; null when not computable or not meaningful. */
  growth: { year: number; value: number | null }[];
  /** Compound annual growth rate over the years available (at most 5), in %. */
  cagr: RatioValue;
}

/** Status of one item of the §10 checklist. */
export type CompletenessStatus = "complete" | "partial" | "missing" | "later";

/** One item of the §10 checklist. */
export interface CompletenessItem {
  id: number;
  label: string;
  priority: "indispensable" | "importante";
  status: CompletenessStatus;
  detail: string;
}

/** Ratios, history and completeness of one stock, recomputed on every read (never stored). */
export interface FundamentalAnalysis {
  /** Latest annual period with data; the market ratios use it with the current price. */
  latestYear: number | null;
  /** Ratios of the latest annual period, market ratios included. */
  latest: RatioValue[];
  /** Ratios of every annual period, newest first (market ratios left out). */
  byYear: PeriodRatios[];
  history: HistoryLine[];
  completeness: {
    items: CompletenessItem[];
    /** Share of the checklist covered, in % (complete = 1, partial = 0.5; "later" items, if any, excluded). */
    score: number;
  };
}

/** Anonymous profile of the signed-in member: nothing here identifies the person. */
export interface MemberProfile {
  handle: string;
  /** Random text the avatar is drawn from. */
  avatarSeed: string;
  /** The handle can be changed once. */
  canChangeHandle: boolean;
}

/** Response of GET /api/community/me. */
export interface AccountStatus {
  success: true;
  /** false while the community is not configured: its tab stays hidden. */
  isOpen: boolean;
  /** Ways to sign in that are configured; the sign-in button is hidden when there is none. */
  methods: { google: boolean; email: boolean };
  /** null when signed out. */
  profile: MemberProfile | null;
}

/** Public author of a post or a comment. */
export interface MemberAuthor {
  handle: string;
  avatarSeed: string;
}

/** Stock or index a post is about, with its last price when the post was written. */
export interface PostSubject {
  code: string;
  /** In FCFA for a stock, in points for an index; null when unknown. */
  price: number | null;
  /** Session of the price (YYYY-MM-DD). */
  priceDate: string | null;
}

/** Vote for (1), against (-1), or none (0). */
export type VoteValue = -1 | 0 | 1;

/** Order of the feed: newest first, or best voted with an advantage to recent posts. */
export type FeedSort = "recent" | "popular";

/** Response of a vote. */
export interface VoteResponse {
  success: true;
  score: number;
  myVote: VoteValue;
}

/** Fields shared by the feed and the page of a post. */
interface PostBase {
  id: string;
  title: string;
  subject: PostSubject | null;
  /** null once the account is deleted. */
  author: MemberAuthor | null;
  /** Written by the reader. */
  isMine: boolean;
  createdAt: string;
  editedAt: string | null;
  commentCount: number;
  /** Votes for minus votes against. */
  score: number;
  /** Vote of the reader: 1, -1, or 0 for none. */
  myVote: VoteValue;
}

/** Post of the feed, with the start of its Markdown text. */
export interface PostSummary extends PostBase {
  excerpt: string;
}

/** Whole post; `body` (Markdown) is null once deleted by its author. */
export interface PostDetail extends PostBase {
  body: string | null;
}

/** Comment of a post, in reading order. */
export interface CommentItem {
  id: string;
  /** 0 for a direct comment, 1 for a reply to it, and so on. */
  depth: number;
  /** Markdown; null when removed but still holding visible replies. */
  body: string | null;
  author: MemberAuthor | null;
  isMine: boolean;
  createdAt: string;
  editedAt: string | null;
  score: number;
  myVote: VoteValue;
}

/** Response of GET /api/community/posts. */
export interface FeedResponse {
  success: true;
  posts: PostSummary[];
  /** Value of `cursor` for the next page; null at the end. */
  nextCursor: string | null;
}

/** Response of GET /api/community/posts/:id. */
export interface PostResponse {
  success: true;
  post: PostDetail;
  comments: CommentItem[];
}

/** Reason of a report. */
export type ReportReason = "spam" | "abuse" | "misinformation" | "personal_data" | "other";

/** Post or comment as an operator sees it, with its open reports. */
export interface ModerationItem {
  target: "post" | "comment";
  id: string;
  /** Post to open: itself, or the one the comment belongs to. */
  postId: string;
  /** null for a comment. */
  title: string | null;
  /** Start of the Markdown text. */
  text: string;
  createdAt: string;
  isHidden: boolean;
  author: { handle: string; isBanned: boolean; /** Account deleted. */ isGone: boolean };
  reports: { reason: ReportReason; details: string | null }[];
}

/** Moderation lists of the operator page. */
export interface ModerationState {
  reported: ModerationItem[];
  /** Messages with open reports, beyond those listed. */
  reportedTotal: number;
  hidden: ModerationItem[];
  /** Handles of the banned members. */
  banned: string[];
}

/** Response of GET and POST /api/community/moderation. */
export interface ModerationResponse extends ModerationState {
  success: true;
}
