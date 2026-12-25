/** Placeholder shown when a market value is unknown (pending stock, invalid number). */
export const MISSING_VALUE = "—";

/** Formats an FCFA amount; an unknown value is shown as "—", never as "0 FCFA". */
export const formatPrice = (price: number | null | undefined): string => {
  if (price === undefined || price === null || !Number.isFinite(price)) return MISSING_VALUE;
  const formatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: price % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(price);
  return `${formatted} FCFA`;
};

/** Formats a daily variation with its sign ("+1.25%", "-0.40%", "0.00%"); unknown → "—". */
export const formatVariation = (variation: number | null | undefined): string => {
  if (variation === undefined || variation === null || !Number.isFinite(variation)) return MISSING_VALUE;
  return `${variation > 0 ? "+" : ""}${variation.toFixed(2)}%`;
};

/** Formats a dividend yield ("6,35 %"); unknown → "—", never "0 %". */
export const formatYield = (value: number | null | undefined): string => {
  if (value === undefined || value === null || !Number.isFinite(value)) return MISSING_VALUE;
  return `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} %`;
};

/** Formats a signed change in French ("+4,62 %", "-1,20 %"). */
export const formatPercent = (value: number): string =>
  `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(value)} %`;

/** Formats an index value ("475,96"). */
export const formatIndexValue = (value: number): string =>
  new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

/** Formats a session date without time zone shift ("2026-12-24" → "24/12/2026"). */
export const formatSessionDate = (isoDate: string): string => isoDate.split("-").reverse().join("/");

export const formatDate = (dateStr: string): string => {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  const datePart = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const timePart = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return `${datePart} à ${timePart}`;
};
