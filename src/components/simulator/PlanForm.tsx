import React from "react";
import { X } from "lucide-react";
import type { StockData } from "@/lib/brvm/types";
import { equalWeights } from "../../utils/simulation";
import { parseAmountInput } from "../../utils/fundamentalsFormat";
import { GlossaryHint } from "../GlossaryHint";

/** Most stocks in one plan. */
export const MAX_SIMULATED = 5;

/** Plan as typed by the visitor. */
export interface PlanInput {
  stocks: { symbol: string; weight: string }[];
  initial: string;
  monthly: string;
  fee: string;
  reinvest: boolean;
}

/** Messages about the fields that prevent the simulation, empty when the plan is usable. */
export function planErrors(plan: PlanInput): string[] {
  const errors: string[] = [];
  const amount = (text: string) => parseAmountInput(text) ?? 0;
  const isAmount = (text: string) => amount(text) >= 0 && amount(text) <= 1e12;
  if (!isAmount(plan.initial)) errors.push("Le montant de départ n'est pas un montant valide.");
  if (!isAmount(plan.monthly)) errors.push("Le versement mensuel n'est pas un montant valide.");
  if (errors.length === 0 && amount(plan.initial) + amount(plan.monthly) === 0) errors.push("Indiquez un montant de départ ou un versement mensuel.");
  if (!(amount(plan.fee) >= 0 && amount(plan.fee) <= 10)) errors.push("Les frais doivent être compris entre 0 et 10 %.");
  const weights = plan.stocks.map((s) => amount(s.weight));
  if (!weights.every((w) => w > 0)) errors.push("Chaque titre doit recevoir une part supérieure à 0 %.");
  else if (weights.length > 0 && Math.abs(weights.reduce((a, b) => a + b, 0) - 100) > 0.01) errors.push("La répartition doit totaliser 100 %.");
  return errors;
}

const INPUT = "h-11 w-full min-w-0 border-2 border-ink bg-paper/30 px-2 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500";

interface PlanFormProps {
  plan: PlanInput;
  onChange: (plan: PlanInput) => void;
  stocks: StockData[];
}

/** Settings of the simulated plan: stocks and their shares, payments, fees, dividends. */
export const PlanForm: React.FC<PlanFormProps> = ({ plan, onChange, stocks }) => {
  const id = React.useId();
  /** Changes the list of stocks and shares the payments equally again. */
  const setSymbols = (symbols: string[]) => {
    const weights = equalWeights(symbols.length);
    onChange({ ...plan, stocks: symbols.map((symbol, i) => ({ symbol, weight: String(weights[i]) })) });
  };
  const symbols = plan.stocks.map((s) => s.symbol);
  const nameOf = (symbol: string) => stocks.find((s) => s.symbol === symbol)?.name;
  const field = (key: "initial" | "monthly" | "fee", label: string, detail?: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="font-bold">
        {label}
      </label>
      <input
        id={`${id}-${key}`}
        type="text"
        inputMode="decimal"
        value={plan[key]}
        onChange={(e) => onChange({ ...plan, [key]: e.target.value })}
        aria-describedby={detail ? `${id}-${key}-detail` : undefined}
        className={INPUT}
      />
      {detail && (
        <p id={`${id}-${key}-detail`} className="text-ink/70">
          {detail}
        </p>
      )}
    </div>
  );

  return (
    <section aria-labelledby={`${id}-title`} className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-4">
      <h2 id={`${id}-title`} className="text-sm font-black uppercase tracking-wider font-sans">
        Votre placement
      </h2>
      <div className="space-y-2">
        <label htmlFor={`${id}-add`} className="font-bold">
          Titres ({symbols.length}/{MAX_SIMULATED})
        </label>
        <select
          id={`${id}-add`}
          value=""
          disabled={symbols.length >= MAX_SIMULATED}
          onChange={(e) => e.target.value && setSymbols([...symbols, e.target.value])}
          className="block h-11 w-full max-w-md border-2 border-ink bg-white px-2 font-bold cursor-pointer disabled:opacity-50"
        >
          <option value="">{symbols.length >= MAX_SIMULATED ? "Cinq titres au maximum" : "Ajouter un titre…"}</option>
          {[...stocks]
            .filter((s) => !symbols.includes(s.symbol))
            .sort((a, b) => a.name.localeCompare(b.name, "fr"))
            .map((s) => (
              <option key={s.symbol} value={s.symbol}>
                {s.name} ({s.symbol})
              </option>
            ))}
        </select>
        <ul className="space-y-2 max-w-md">
          {plan.stocks.map(({ symbol, weight }) => (
            <li key={symbol} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                <strong>{symbol}</strong> <span className="font-sans text-ink/80">{nameOf(symbol)}</span>
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={weight}
                onChange={(e) => onChange({ ...plan, stocks: plan.stocks.map((s) => (s.symbol === symbol ? { ...s, weight: e.target.value } : s)) })}
                aria-label={`Part de ${symbol} en %`}
                className="h-11 w-16 border-2 border-ink bg-paper/30 px-2 text-right outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
              />
              <span aria-hidden="true">%</span>
              <button
                type="button"
                onClick={() => setSymbols(symbols.filter((s) => s !== symbol))}
                aria-label={`Retirer ${symbol}`}
                className="h-11 w-11 inline-flex items-center justify-center hover:text-rose-700 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {field("initial", "Montant de départ (FCFA)")}
        {field("monthly", "Versement mensuel (FCFA)", "0 pour un versement unique")}
        {field("fee", "Frais de courtage (%)", "Ceux de votre SGI, appliqués à chaque achat")}
      </div>
      <fieldset>
        <legend className="font-bold">
          Dividendes nets
          <GlossaryHint id="totalReturn" />
        </legend>
        <div className="flex flex-wrap gap-x-5">
          {[true, false].map((reinvest) => (
            <label key={String(reinvest)} className="inline-flex min-h-[44px] items-center gap-2 cursor-pointer">
              <input type="radio" name={`${id}-dividends`} checked={plan.reinvest === reinvest} onChange={() => onChange({ ...plan, reinvest })} />
              {reinvest ? "Réinvestis dans le même titre" : "Gardés en liquidités"}
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
};
