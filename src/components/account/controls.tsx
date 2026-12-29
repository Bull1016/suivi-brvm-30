import React from "react";
import type { ActionError } from "../../hooks/useAccount";

const BUTTON_BASE =
  "min-h-[44px] w-full inline-flex items-center justify-center px-4 text-xs font-bold uppercase tracking-wider border-2 border-ink focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed";

/** Styles of the account buttons. */
export const PRIMARY_BUTTON = `${BUTTON_BASE} bg-blue-600 hover:bg-blue-700 text-white`;
export const SECONDARY_BUTTON = `${BUTTON_BASE} bg-white hover:bg-slate-50 text-ink`;
export const DANGER_BUTTON = `${BUTTON_BASE} bg-rose-100 hover:bg-rose-200 text-ink`;
export const LINK_BUTTON = "min-h-[44px] inline-flex items-center underline hover:no-underline text-xs cursor-pointer disabled:opacity-60";

/** Labelled text input of the account dialog. */
export const TextField: React.FC<{ label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>> = ({ label, hint, ...input }) => {
  const id = React.useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-bold mb-1">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="h-11 w-full px-3 text-base bg-white text-ink border-2 border-ink focus-visible:ring-2 focus-visible:ring-emerald-500"
        {...input}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-ink/70">
          {hint}
        </p>
      )}
    </div>
  );
};

/** Error of the last action, announced to screen readers. */
export const FormError: React.FC<{ message: ActionError }> = ({ message }) =>
  message ? (
    <p role="alert" className="border-2 border-ink bg-rose-100 px-3 py-2 text-xs font-bold">
      {message}
    </p>
  ) : null;

/** Runs one action at a time and keeps its error; `run` returns true on success. */
export function useAction() {
  const [isBusy, setIsBusy] = React.useState(false);
  const [error, setError] = React.useState<ActionError>(null);
  const run = React.useCallback(async (action: () => Promise<ActionError>) => {
    setIsBusy(true);
    setError(null);
    const failure = await action();
    setIsBusy(false);
    setError(failure);
    return failure === null;
  }, []);
  const clearError = React.useCallback(() => setError(null), []);
  return { isBusy, error, run, clearError };
}
