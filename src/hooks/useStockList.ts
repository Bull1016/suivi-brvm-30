import { useEffect, useState } from "react";
import type { StockData } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";

/**
 * Stocks of the index, read once from GET /api/brvm30/stocks (no sync, no polling): what a
 * page other than the table needs to show the comparator. An unreadable answer gives an empty list.
 */
export function useStockList(): StockData[] {
  const [stocks, setStocks] = useState<StockData[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/brvm30/stocks", { signal: controller.signal });
        const body = (await res.json()) as { success?: boolean; stocks?: unknown };
        if (res.ok && body.success && Array.isArray(body.stocks)) setStocks(body.stocks as StockData[]);
      } catch (e) {
        if (!isAbortError(e)) console.error(e);
      }
    })();
    return () => controller.abort();
  }, []);

  return stocks;
}
