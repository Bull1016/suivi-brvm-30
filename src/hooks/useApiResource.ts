import { useCallback, useEffect, useState } from "react";
import { apiErrorMessage } from "../utils/api";
import { isAbortError } from "../utils/abort";

/**
 * Reads one GET resource of the API while `url` is set, and keeps it for that URL. A new URL
 * or an unmount aborts the request in flight; `retry` asks again after an error.
 */
export function useApiResource<T extends { success: true }>(url: string | null, errorMessage: string) {
  const [state, setState] = useState<{ url: string; data: T | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setState((c) => (c?.url === url && c.data ? c : null));
    (async () => {
      try {
        const res = await fetch(url, { signal: controller.signal });
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(apiErrorMessage(body, errorMessage));
        setState({ url, data: body as T, error: null });
      } catch (e) {
        if (isAbortError(e)) return;
        setState({ url, data: null, error: errorMessage });
      }
    })();
    return () => controller.abort();
  }, [url, errorMessage, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const current = state?.url === url ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? null, isLoading: url !== null && current === null, retry };
}
