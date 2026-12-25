import React from "react";
import { Info } from "lucide-react";

interface DividendLegendProps {
  lastYear: number;
}

export const DividendLegend: React.FC<DividendLegendProps> = ({ lastYear }) => {
  return (
    <div className="bg-white border-2 border-ink rounded-none px-4 py-3 shadow-[2px_2px_0px_var(--color-ink)] text-xs font-mono text-ink/80 flex items-center space-x-2.5">
      <Info className="w-4 h-4 text-emerald-700 flex-shrink-0" aria-hidden="true" />
      <span>
        <strong className="text-ink">Mention "D" (Score ≥ 3/5) :</strong> Attribuée aux entreprises ayant versé des dividendes sans interruption depuis au moins 3 exercices consécutifs (jusqu'à {lastYear}).{" "}
        <strong className="text-ink">Rendement :</strong> dernier dividende net connu ÷ cours actuel ; il ne préjuge pas du prochain dividende.
      </span>
    </div>
  );
};
