import { apiErrorMessage } from "./api";

/** Outcome of an operator API call, with the message to show. */
export type AdminCallResult<T> = { ok: boolean; message: string; body: T | null };

/**
 * Calls an operator route with the ADMIN_TOKEN bearer. The token is only kept in the page
 * state, never stored. Network errors become a failed result.
 */
export async function adminCall<T = Record<string, unknown>>(
  url: string,
  token: string,
  { method = "GET", body, fallback }: { method?: "GET" | "POST"; body?: unknown; fallback: string }
): Promise<AdminCallResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json();
    const ok = res.ok && Boolean(data?.success);
    return { ok, message: apiErrorMessage(data, fallback), body: ok ? (data as T) : null };
  } catch {
    return { ok: false, message: "Erreur réseau.", body: null };
  }
}

/** Parses an amount typed in French ("1 334 874", "22,5", "-3"): null when empty, NaN when invalid. */
export function parseAmountInput(text: string): number | null {
  const compact = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (compact === "") return null;
  return /^-?\d+(\.\d+)?$/.test(compact) ? Number(compact) : Number.NaN;
}
