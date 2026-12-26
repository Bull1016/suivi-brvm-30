import React from "react";
import { ArrowLeft } from "lucide-react";
import { useSimulatorData } from "../../hooks/useSimulatorData";
import { useStockList } from "../../hooks/useStockList";
import { parseAmountInput } from "../../utils/fundamentalsFormat";
import { METHODOLOGY_PATH, simulatedSymbols } from "../../utils/route";
import { commonPeriod, equalWeights, reliablePayments, runScenarios, simulate, type SimulatedAsset, type SimulationPlan } from "../../utils/simulation";
import { ThemeToggle } from "../ThemeToggle";
import { MAX_SIMULATED, PlanForm, planErrors, type PlanInput } from "./PlanForm";
import { ReplaySection } from "./ReplaySection";
import { ScenariosSection } from "./ScenariosSection";

/** Plan shown first, with the stocks of the link that opened the page. */
function initialPlan(): PlanInput {
  const symbols = simulatedSymbols(window.location.search).slice(0, MAX_SIMULATED);
  const weights = equalWeights(symbols.length);
  return { stocks: symbols.map((symbol, i) => ({ symbol, weight: String(weights[i]) })), initial: "500 000", monthly: "0", fee: "0", reinvest: true };
}

/** Page /simulateur: replays an investment on the past closes, then on every past period. */
export const SimulatorPage: React.FC = () => {
  const stocks = useStockList();
  const [input, setInput] = React.useState(initialPlan);
  const [chosenStart, setChosenStart] = React.useState<string | null>(null);
  const [years, setYears] = React.useState<number>(1);

  React.useEffect(() => {
    document.title = "Simulateur de placement | Suivi BRVM 30";
  }, []);

  const symbols = input.stocks.map((s) => s.symbol);
  const { histories, index, events, isLoading, failed, dividendsError, retryDividends } = useSimulatorData(symbols);
  const errors = planErrors(input);
  const isReady = symbols.length > 0 && errors.length === 0 && !isLoading;
  const period = React.useMemo(() => commonPeriod(Object.values(histories)), [histories]);
  // By default, the longest replay that can be compared with the BRVM 30 (January 2023 at the earliest).
  const indexFirst = index[0]?.[0] ?? "";
  const defaultStart = period && indexFirst > period.first && indexFirst < period.last ? indexFirst : (period?.first ?? "");
  const start = chosenStart ?? defaultStart;

  /** Assets of the plan; the dividends must be reliable from `from` on. */
  const { replay, scenarios, withoutDividends, scenariosWithoutDividends } = React.useMemo(() => {
    const none = { replay: null, scenarios: null, withoutDividends: [], scenariosWithoutDividends: [] };
    if (!isReady || !period) return none;
    const amount = (text: string) => parseAmountInput(text) ?? 0;
    const plan: SimulationPlan = { initial: amount(input.initial), monthly: amount(input.monthly), feePct: amount(input.fee), reinvestDividends: input.reinvest };
    const assetsFrom = (from: string): SimulatedAsset[] =>
      input.stocks.map(({ symbol, weight }) => ({
        symbol,
        weight: amount(weight) / 100,
        points: histories[symbol],
        payments: reliablePayments(events?.[symbol]?.dividendEvents, histories[symbol], from),
      }));
    const missing = (assets: SimulatedAsset[]) => assets.filter((a) => a.payments === null).map((a) => a.symbol);
    const recent = assetsFrom(start);
    // One rule for every period, or the scenarios would not be comparable.
    const whole = assetsFrom(period.first);
    return {
      replay: simulate(recent, plan, start, period.last),
      scenarios: runScenarios(whole, plan, years),
      withoutDividends: missing(recent),
      scenariosWithoutDividends: missing(whole),
    };
  }, [isReady, period, input, histories, events, start, years]);

  const dividendNote = (list: string[]) =>
    list.length > 0 && (
      <p role="status" className="border-2 border-ink bg-amber-100 p-3">
        <strong>Dividendes non comptés pour {list.join(", ")}</strong> : montants inconnus ou à vérifier. Le résultat est donc sous-estimé si des dividendes ont été
        versés.
      </p>
    );

  return (
    <div className="min-h-screen bg-paper text-ink font-sans antialiased pb-12">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-5 font-mono text-xs">
        <div className="flex items-center justify-between gap-2">
          <a href="/" className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Retour au tableau
          </a>
          <ThemeToggle />
        </div>
        <header className="space-y-2">
          <h1 className="text-2xl font-black uppercase font-sans">Simulateur de placement</h1>
          <p className="font-sans text-sm">Ce qu'un placement passé serait devenu, calculé sur les cours réels. Le passé ne prédit pas l'avenir.</p>
        </header>

        <PlanForm plan={input} onChange={setInput} stocks={stocks} />

        {symbols.length === 0 && <p role="status">Ajoutez un titre pour lancer la simulation.</p>}
        {symbols.length > 0 && errors.length > 0 && (
          <ul role="alert" className="text-rose-800 font-bold">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {isLoading && <p role="status">Chargement des cours et des dividendes…</p>}
        {!isLoading && dividendsError && symbols.length > 0 && (
          <p role="alert">
            {dividendsError} Les résultats sont donnés hors dividendes.{" "}
            <button type="button" onClick={retryDividends} className="min-h-[44px] font-bold underline cursor-pointer">
              Réessayer
            </button>
          </p>
        )}
        {isReady && !period && (
          <p role="alert">
            {failed.length > 0 ? `Cours indisponibles pour ${failed.join(", ")}.` : "Historique des cours insuffisant pour simuler ces titres ensemble."}
          </p>
        )}

        {isReady && period && (
          <>
            {dividendNote(withoutDividends)}
            <ReplaySection result={replay} index={index} first={period.first} last={period.last} start={start} onStartChange={setChosenStart} />
            {scenariosWithoutDividends.join() !== withoutDividends.join() && dividendNote(scenariosWithoutDividends)}
            {scenarios && <ScenariosSection years={years} onYearsChange={setYears} scenarios={scenarios} />}
          </>
        )}

        <p className="text-ink/80">
          Achats en actions entières, au cours de clôture ; le reste demeure en liquidités et la répartition n'est pas rééquilibrée. Frais de vente, impôt personnel
          et difficulté à trouver un acheteur ne sont pas pris en compte. Rien de ce que vous saisissez n'est enregistré ni envoyé. Informations indicatives, sans
          conseil en investissement.{" "}
          <a href={METHODOLOGY_PATH} className="underline hover:no-underline">
            Voir la méthodologie
          </a>
        </p>
      </main>
    </div>
  );
};
