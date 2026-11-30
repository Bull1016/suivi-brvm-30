import { useCallback, useEffect, useRef, useState } from "react";

export type StatusType = "success" | "error" | "info";
export type StatusMessage = { text: string; type: StatusType };
export type ShowStatus = (text: string, type: StatusType) => void;

/** Toast message shown for `durationMs` (5 s by default), replaced by the next one. */
export function useStatusMessage(durationMs = 5000) {
  const [statusMsg, setStatusMsg] = useState<StatusMessage | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    []
  );

  const showStatus = useCallback<ShowStatus>(
    (text, type) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setStatusMsg({ text, type });
      timeoutRef.current = setTimeout(() => setStatusMsg(null), durationMs);
    },
    [durationMs]
  );

  return { statusMsg, showStatus };
}
