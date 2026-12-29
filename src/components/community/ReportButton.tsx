import React from "react";
import type { ReportReason } from "@/lib/brvm/types";
import { reportMessage, type VoteTarget } from "../../hooks/useCommunity";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { REPORT_REASONS } from "../../utils/community";
import { FormError, LINK_BUTTON, SECONDARY_BUTTON, useAction } from "../account/controls";

interface ReportProps {
  target: VoteTarget;
  id: string;
  /** Handle of the author, to tell the buttons of a page apart. */
  author: string | null;
  isMember: boolean;
  onSignIn: () => void;
  showStatus: ShowStatus;
}

/** "Signaler" link that asks for the reason in place; a visitor is asked to sign in. */
export const ReportButton: React.FC<ReportProps> = ({ target, id, author, isMember, onSignIn, showStatus }) => {
  const [step, setStep] = React.useState<"idle" | "asking" | "sent">("idle");
  const [reason, setReason] = React.useState<ReportReason | "">("");
  const [details, setDetails] = React.useState("");
  const { isBusy, error, run, clearError } = useAction();
  const fieldId = React.useId();

  if (step === "sent") return <span className="min-h-[44px] inline-flex items-center text-xs text-ink/70">Signalé</span>;
  if (step === "idle" || !isMember) {
    return (
      <button type="button" className={LINK_BUTTON} aria-label={`Signaler le message de ${author ?? "ce membre"}`} onClick={() => (isMember ? setStep("asking") : onSignIn())}>
        Signaler
      </button>
    );
  }
  return (
    <form
      aria-label="Signaler ce message"
      className="w-full space-y-3 border-2 border-ink p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!reason || !(await run(() => reportMessage(target, id, reason, details)))) return;
        setStep("sent");
        showStatus("Merci, votre signalement a été transmis.", "success");
      }}
    >
      <div>
        <label htmlFor={`${fieldId}-reason`} className="block text-xs font-bold mb-1">
          Motif du signalement
        </label>
        <select
          id={`${fieldId}-reason`}
          autoFocus
          required
          value={reason}
          onChange={(e) => setReason(e.target.value as ReportReason | "")}
          className="h-11 w-full px-2 text-base bg-white text-ink border-2 border-ink focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          <option value="">Choisir un motif</option>
          {Object.entries(REPORT_REASONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${fieldId}-details`} className="block text-xs font-bold mb-1">
          Précisions (facultatif)
        </label>
        <textarea
          id={`${fieldId}-details`}
          rows={3}
          maxLength={1_000}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          className="w-full p-2 text-base bg-white text-ink border-2 border-ink focus-visible:ring-2 focus-visible:ring-emerald-500"
        />
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={isBusy || !reason} className={`${SECONDARY_BUTTON} sm:w-auto`}>
          {isBusy ? "Envoi…" : "Envoyer le signalement"}
        </button>
        <button
          type="button"
          disabled={isBusy}
          className={LINK_BUTTON}
          onClick={() => {
            clearError();
            setStep("idle");
          }}
        >
          Annuler
        </button>
      </div>
    </form>
  );
};
