/**
 * Input fields of the fundamental analysis, per BRVM sector grid (docs/PLAN_ANALYSE_FONDAMENTALE.md
 * §3, D2 and D19). Single configuration table shared by the server validation and the
 * /admin form: adding a field here is enough for both.
 */
import type { AnalysisGrid } from "../types.js";

/** Unit of an input field: amounts in millions of FCFA (D10), per-share amounts in FCFA. */
export type FieldUnit = "MFCFA" | "FCFA" | "%" | "nombre";

/** One input field; `path` is its place in a FinancialPeriod ("income.revenue", "sector.costOfRisk"). */
export type FieldDefinition = { path: string; label: string; unit: FieldUnit };

/** Group of fields shown together in the form. */
export type FieldGroup = { id: string; title: string; fields: FieldDefinition[] };

/** The seven grids, in the order of the plan (§3). */
export const ANALYSIS_GRIDS = [
  "Services Financiers",
  "Télécommunications",
  "Services Publics",
  "Consommation de Base",
  "Consommation Discrétionnaire",
  "Industriels",
  "Énergie",
] as const satisfies readonly AnalysisGrid[];

/** Field of the common base (§4.1), relabelled for one grid when needed. */
function field(path: string, label: string, unit: FieldUnit = "MFCFA"): FieldDefinition {
  return { path, label, unit };
}

/** Common base of every grid: income statement, balance sheet, cash flows, per-share amounts. */
function commonGroups(grid: string): FieldGroup[] {
  const bank = grid === "Services Financiers";
  return [
    {
      id: "income",
      title: "Compte de résultat",
      fields: [
        field("income.revenue", bank ? "Produit net bancaire (PNB)" : "Chiffre d'affaires"),
        field("income.costOfSales", "Coût des ventes"),
        field("income.ebitda", "EBITDA"),
        field("income.depreciation", "Dotations aux amortissements"),
        field("income.operatingIncome", bank ? "Résultat brut d'exploitation" : "Résultat d'exploitation"),
        field("income.financialResult", "Résultat financier"),
        field("income.preTaxIncome", "Résultat avant impôt"),
        field("income.netIncome", "Résultat net"),
        field("income.netIncomeGroupShare", "Résultat net part du groupe"),
      ],
    },
    {
      id: "balance",
      title: "Bilan",
      fields: [
        field("balance.totalAssets", "Total actif"),
        field("balance.fixedAssets", "Actif immobilisé"),
        field("balance.inventories", "Stocks"),
        field("balance.receivables", "Créances clients"),
        field("balance.cash", "Trésorerie"),
        field("balance.currentAssets", "Actif circulant"),
        field("balance.equity", "Capitaux propres"),
        field("balance.financialDebt", "Dettes financières"),
        field("balance.payables", "Dettes fournisseurs"),
        field("balance.currentLiabilities", "Passif circulant"),
        field("balance.totalLiabilities", "Total passif (capitaux propres compris)"),
      ],
    },
    {
      id: "cashFlow",
      title: "Flux de trésorerie",
      fields: [
        field("cashFlow.operating", "Flux d'exploitation"),
        field("cashFlow.investing", "Flux d'investissement"),
        field("cashFlow.financing", "Flux de financement"),
        field("cashFlow.capex", "Investissements (CAPEX)"),
      ],
    },
    {
      id: "perShare",
      title: "Par action (base de l'époque, net)",
      fields: [field("perShare.eps", "Bénéfice par action", "FCFA"), field("perShare.dps", "Dividende net par action", "FCFA")],
    },
  ];
}

/** Grid-specific fields (§3); EBITDA, CAPEX, stocks and cost of sales are in the common base. */
const SECTOR_FIELDS: Record<(typeof ANALYSIS_GRIDS)[number], FieldDefinition[]> = {
  "Services Financiers": [
    field("sector.operatingExpenses", "Charges d'exploitation"),
    field("sector.costOfRisk", "Coût du risque"),
    field("sector.loans", "Encours de crédits"),
    field("sector.customerDeposits", "Dépôts de la clientèle"),
    field("sector.nonPerformingLoans", "Créances en souffrance"),
    field("sector.regulatoryCapital", "Fonds propres réglementaires"),
    field("sector.solvencyRatio", "Ratio de solvabilité", "%"),
  ],
  Télécommunications: [field("sector.subscribers", "Nombre d'abonnés", "nombre")],
  "Services Publics": [field("sector.stateReceivables", "Créances sur l'État")],
  "Consommation de Base": [
    field("sector.workingCapital", "Besoin en fonds de roulement (BFR)"),
    field("sector.productionVolume", "Volumes produits", "nombre"),
  ],
  "Consommation Discrétionnaire": [field("sector.workingCapital", "Besoin en fonds de roulement (BFR)")],
  Industriels: [field("sector.workingCapital", "Besoin en fonds de roulement (BFR)")],
  Énergie: [
    field("sector.workingCapital", "Besoin en fonds de roulement (BFR)"),
    field("sector.salesVolume", "Volumes vendus", "nombre"),
  ],
};

/** Reports whether a sector label is one of the seven grids. */
export function isAnalysisGrid(grid: string): grid is (typeof ANALYSIS_GRIDS)[number] {
  return (ANALYSIS_GRIDS as readonly string[]).includes(grid);
}

/** Field groups of a grid: the common base, then the grid's own fields (none for an unknown sector). */
export function gridFieldGroups(grid: string): FieldGroup[] {
  const groups = commonGroups(grid);
  const own = isAnalysisGrid(grid) ? SECTOR_FIELDS[grid] : [];
  return own.length > 0 ? [...groups, { id: "sector", title: `Indicateurs propres — ${grid}`, fields: own }] : groups;
}

/** Every field path accepted for a grid. */
export function gridFieldPaths(grid: string): Set<string> {
  return new Set(gridFieldGroups(grid).flatMap((group) => group.fields.map((f) => f.path)));
}
