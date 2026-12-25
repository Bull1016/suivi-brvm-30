import type { PerformancePeriod, Performances } from "@/lib/brvm/types";

/** Period of the performance column of the table. */
export type TablePeriod = keyof Performances;

/** Periods of the table, with their short label and their name in the URL. */
export const TABLE_PERIODS: readonly { id: TablePeriod; label: string; short: string; param: string }[] = [
  { id: "w1", label: "1 semaine", short: "1 sem.", param: "1s" },
  { id: "m1", label: "1 mois", short: "1 mois", param: "1m" },
  { id: "ytd", label: "Année en cours", short: "YTD", param: "ytd" },
  { id: "y1", label: "1 an", short: "1 an", param: "1a" },
  { id: "y5", label: "5 ans", short: "5 ans", param: "5a" },
];

/** Range of a chart: a period, or the whole history available. */
export type ChartRange = PerformancePeriod | "all";

/** Ranges of the price charts, shortest first. */
export const CHART_RANGES: readonly { id: ChartRange; label: string; name: string }[] = [
  { id: "m1", label: "1M", name: "1 mois" },
  { id: "m3", label: "3M", name: "3 mois" },
  { id: "m6", label: "6M", name: "6 mois" },
  { id: "ytd", label: "YTD", name: "Depuis le 1er janvier" },
  { id: "y1", label: "1A", name: "1 an" },
  { id: "y5", label: "5A", name: "5 ans" },
  { id: "all", label: "Tout", name: "Tout l'historique disponible" },
];
