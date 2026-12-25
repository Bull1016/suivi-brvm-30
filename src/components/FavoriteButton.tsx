import React from "react";
import { Star } from "lucide-react";

interface FavoriteButtonProps {
  symbol: string;
  isFavorite: boolean;
  onToggle: (symbol: string) => void;
}

/** Star adding a stock to the favorites or removing it (FEAT-01), as a 44 px target. */
export const FavoriteButton: React.FC<FavoriteButtonProps> = ({ symbol, isFavorite, onToggle }) => (
  <button
    type="button"
    onClick={() => onToggle(symbol)}
    aria-pressed={isFavorite}
    aria-label={`${symbol} dans mes titres`}
    title={isFavorite ? "Retirer de mes titres" : "Ajouter à mes titres"}
    className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-ink/60 hover:text-ink cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
  >
    <Star className={`w-4 h-4 ${isFavorite ? "fill-amber-400 text-amber-700" : ""}`} aria-hidden="true" />
  </button>
);
