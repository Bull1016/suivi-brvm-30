import React from "react";
import type { ActionError } from "../../hooks/useAccount";
import { DANGER_BUTTON, FormError, LINK_BUTTON, useAction } from "../account/controls";

/** "Supprimer" link that asks for a confirmation in place. */
export const DeleteButton: React.FC<{ question: string; onDelete: () => Promise<ActionError> }> = ({ question, onDelete }) => {
  const [isAsking, setIsAsking] = React.useState(false);
  const { isBusy, error, run } = useAction();
  if (!isAsking) {
    return (
      <button type="button" className={LINK_BUTTON} onClick={() => setIsAsking(true)}>
        Supprimer
      </button>
    );
  }
  return (
    <div className="w-full space-y-2" role="group" aria-label={question}>
      <p className="text-xs font-bold">{question}</p>
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          autoFocus
          disabled={isBusy}
          className={`${DANGER_BUTTON} sm:w-auto`}
          onClick={async () => {
            if (await run(onDelete)) setIsAsking(false);
          }}
        >
          Supprimer définitivement
        </button>
        <button type="button" disabled={isBusy} className={LINK_BUTTON} onClick={() => setIsAsking(false)}>
          Annuler
        </button>
      </div>
    </div>
  );
};
