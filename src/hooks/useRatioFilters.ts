import { useCallback, useEffect, useState } from "react";
import { activeRatioFilters, parseRatioBounds, serializeRatioBounds, type Bounds, type RatioBounds, type RatioFilterId } from "../utils/ratioFilters";

/** Bounds of the ratio filters, mirrored in the URL like the other filters of the table. */
export function useRatioFilters() {
  const [bounds, setBounds] = useState<RatioBounds>(() => parseRatioBounds(window.location.search));

  useEffect(() => {
    const { search, pathname, hash } = window.location;
    if (serializeRatioBounds(bounds) === serializeRatioBounds(parseRatioBounds(search))) return;
    // Bounds are typed: one history entry per digit would break the back button.
    window.history.replaceState(window.history.state, "", `${pathname}${serializeRatioBounds(bounds, search)}${hash}`);
  }, [bounds]);

  useEffect(() => {
    const onPopState = () => setBounds(parseRatioBounds(window.location.search));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const setBound = useCallback(
    (id: RatioFilterId, bound: Partial<Bounds>) => setBounds((c) => ({ ...c, [id]: { ...(c[id] ?? { min: "", max: "" }), ...bound } })),
    []
  );
  const clear = useCallback(() => setBounds({}), []);
  return { bounds, setBound, clear, activeCount: activeRatioFilters(bounds).length };
}
