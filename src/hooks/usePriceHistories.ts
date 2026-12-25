import { useEffect, useRef, useState } from "react";
import type { PriceHistoryResponse } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";

/** Loading state of one price history. */
export type PriceHistoryState = { status: "loading" } | { status: "ready"; data: PriceHistoryResponse } | { status: "error" };

/**
 * Daily closes of stocks and indices, from GET /api/brvm30/fundamentals/:symbol?view=history,
 * while `enabled`. A history already read is not fetched again; an unmount aborts the requests.
 */
export function usePriceHistories(codes: string[], enabled = true): Record<string, PriceHistoryState> {
  const [histories, setHistories] = useState<Record<string, PriceHistoryState>>({});
  const readyRef = useRef(new Set<string>());
  const key = codes.join(",");

  useEffect(() => {
    if (!enabled || !key) return;
    const controller = new AbortController();
    const toFetch = key.split(",").filter((code) => !readyRef.current.has(code));
    if (toFetch.length === 0) return;
    setHistories((c) => ({ ...c, ...Object.fromEntries(toFetch.map((code) => [code, { status: "loading" } as const])) }));
    for (const code of toFetch) {
      (async () => {
        let result: PriceHistoryState;
        try {
          const res = await fetch(`/api/brvm30/fundamentals/${encodeURIComponent(code)}?view=history`, { signal: controller.signal });
          const body = (await res.json()) as Partial<PriceHistoryResponse>;
          if (!res.ok || !body.success || !Array.isArray(body.points)) throw new Error("Historique indisponible");
          result = { status: "ready", data: body as PriceHistoryResponse };
          readyRef.current.add(code);
        } catch (e) {
          if (isAbortError(e)) return;
          result = { status: "error" };
        }
        if (!controller.signal.aborted) setHistories((c) => ({ ...c, [code]: result }));
      })();
    }
    return () => controller.abort();
  }, [key, enabled]);

  return histories;
}
