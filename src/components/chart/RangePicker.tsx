import React from "react";
import { CHART_RANGES, type ChartRange } from "../../utils/performance";

interface RangePickerProps {
  value: ChartRange;
  onChange: (range: ChartRange) => void;
  /** A range the history does not cover is disabled, never shown shortened. */
  isAvailable: (range: ChartRange) => boolean;
}

/** Row of range buttons placed above a price chart. */
export const RangePicker: React.FC<RangePickerProps> = ({ value, onChange, isAvailable }) => (
  <div role="group" aria-label="Période du graphique" className="flex flex-wrap gap-1.5">
    {CHART_RANGES.map(({ id, label, name }) => (
      <button
        key={id}
        type="button"
        onClick={() => onChange(id)}
        aria-pressed={value === id}
        aria-label={name}
        disabled={!isAvailable(id)}
        title={isAvailable(id) ? name : `${name} : historique insuffisant`}
        className={`h-11 min-w-[44px] px-2 border-2 border-ink font-bold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 ${
          value === id ? "bg-ink text-paper" : "bg-white hover:bg-slate-50"
        }`}
      >
        {label}
      </button>
    ))}
  </div>
);
