import type { StockData } from "@/lib/brvm/types";
import { TABLE_PERIODS } from "./performance";
import { COUNTRIES_MAP, DIVIDEND_STATUS_LABELS } from "../constants/brvmData";

/** Byte order mark: lets Excel (French locale) read the file as UTF-8. */
export const CSV_BOM = "﻿";
const SEPARATOR = ";";
const LINE_END = "\r\n";

/** Columns of the export, in the order of the table. */
const COLUMNS: { header: string; value: (stock: StockData) => string | number | null | undefined }[] = [
  { header: "Symbole", value: (s) => s.symbol },
  { header: "Entreprise", value: (s) => s.name },
  { header: "Pays", value: (s) => COUNTRIES_MAP[s.country]?.name ?? s.country },
  { header: "Secteur", value: (s) => s.sector },
  { header: "Cours (FCFA)", value: (s) => s.currentPrice },
  { header: "Plus haut (FCFA)", value: (s) => s.high },
  { header: "Plus bas (FCFA)", value: (s) => s.low },
  { header: "Variation (%)", value: (s) => s.variation },
  { header: "Dernier dividende (FCFA)", value: (s) => s.latestDividend },
  { header: "Rendement net (%)", value: (s) => (s.dividendYield != null ? Math.round(s.dividendYield * 100) / 100 : null) },
  ...TABLE_PERIODS.map((p) => ({ header: `Performance ${p.label.toLowerCase()} (%)`, value: (s: StockData) => s.performances?.[p.id] })),
  { header: "Statut dividende", value: (s) => (s.dividendStatus ? DIVIDEND_STATUS_LABELS[s.dividendStatus] : "") },
  { header: "Série (années)", value: (s) => s.streak },
  { header: "Dernière mise à jour", value: (s) => s.lastUpdated },
];

/** Formats one cell: French decimal comma, empty for null, quoted when needed. */
function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "number" ? (Number.isFinite(value) ? String(value).replace(".", ",") : "") : value;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Serializes stocks as CSV for Excel in French: ";" separator, decimal comma, CRLF line
 * endings and a UTF-8 BOM. Missing values (pending stock) are empty cells.
 */
export function stocksToCsv(stocks: StockData[]): string {
  const lines = [
    COLUMNS.map((c) => cell(c.header)).join(SEPARATOR),
    ...stocks.map((stock) => COLUMNS.map((c) => cell(c.value(stock))).join(SEPARATOR)),
  ];
  return CSV_BOM + lines.join(LINE_END) + LINE_END;
}

/** File name of an export made on `date` (local day): brvm30_AAAA-MM-JJ.csv. */
export function csvFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `brvm30_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.csv`;
}

/** Downloads stocks as a CSV file through a Blob URL (no inline script: CSP compatible). */
export function downloadStocksCsv(stocks: StockData[], date: Date = new Date()): void {
  const url = URL.createObjectURL(new Blob([stocksToCsv(stocks)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = csvFileName(date);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
