import { useEffect, useRef, useState } from "react";
import type { FundamentalsResponse } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";

/** PER of one compared stock: its value (null with `note` when not meaningful), or why it is missing. */
export type ComparedPer =
  | { status: "loading" }
  | { status: "ready"; value: number | null; note?: string }
  | { status: "error" };

/**
 * PER of each compared stock, read from GET /api/brvm30/fundamentals/:symbol (current price and
 * latest annual accounts) while `enabled`. A symbol already read is not fetched again; closing
 * the comparison or an unmount aborts the requests in flight.
 */
export function useComparedPer(symbols: string[], enabled: boolean): Record<string, ComparedPer> {
  const [perBySymbol, setPerBySymbol] = useState<Record<string, ComparedPer>>({});
  const readyRef = useRef(new Set<string>());
  const key = symbols.join(",");

  useEffect(() => {
    if (!enabled || !key) return;
    const controller = new AbortController();
    const toFetch = key.split(",").filter((s) => !readyRef.current.has(s));
    if (toFetch.length === 0) return;
    setPerBySymbol((c) => ({ ...c, ...Object.fromEntries(toFetch.map((s) => [s, { status: "loading" } as const])) }));

    for (const symbol of toFetch) {
      (async () => {
        let result: ComparedPer;
        try {
          const res = await fetch(`/api/brvm30/fundamentals/${encodeURIComponent(symbol)}`, { signal: controller.signal });
          const body = (await res.json()) as Partial<FundamentalsResponse>;
          if (!res.ok || !body.success || !body.analysis) throw new Error("PER indisponible");
          const per = body.analysis.latest.find((r) => r.id === "per");
          result = { status: "ready", value: per?.value ?? null, note: per?.note };
          readyRef.current.add(symbol);
        } catch (e) {
          if (isAbortError(e)) return;
          result = { status: "error" };
        }
        setPerBySymbol((c) => ({ ...c, [symbol]: result }));
      })();
    }
    return () => controller.abort();
  }, [key, enabled]);

  return perBySymbol;
}
