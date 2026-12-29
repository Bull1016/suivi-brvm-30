import React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { AccountStatus } from "@/lib/brvm/types";
import type { Account } from "../../hooks/useAccount";
import { useModalDialog } from "../../hooks/useModalDialog";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { ProfilePanel } from "./ProfilePanel";
import { SignInPanel } from "./SignInPanel";

interface AccountDialogProps {
  account: Account;
  status: AccountStatus;
  onClose: () => void;
  showStatus: ShowStatus;
}

/** Modal dialog: sign-in when signed out, profile of the member otherwise. */
export const AccountDialog: React.FC<AccountDialogProps> = ({ account, status, onClose, showStatus }) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  useModalDialog(true, dialogRef, closeButtonRef, onClose);
  const { profile } = status;

  // Out of the header, whose own layer would otherwise hold the dialog under the page.
  return createPortal(
    <>
      <div className="fixed inset-0 bg-scrim/60 z-40" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-title"
        tabIndex={-1}
        className="fixed z-50 inset-x-3 top-1/2 -translate-y-1/2 mx-auto max-w-md max-h-[90vh] overflow-y-auto bg-white border-4 border-ink shadow-[6px_6px_0px_var(--color-ink)] text-sm text-ink"
      >
        <div className="p-4 border-b-2 border-ink flex items-center justify-between bg-paper/40">
          <h2 id="account-title" className="text-sm font-black uppercase tracking-wider font-mono">
            {profile ? "Mon compte" : "Se connecter"}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="h-11 w-11 inline-flex items-center justify-center border-2 border-ink bg-white hover:bg-slate-50 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-4 sm:p-5">
          {profile ? (
            <ProfilePanel account={account} profile={profile} onClose={onClose} showStatus={showStatus} />
          ) : (
            <SignInPanel account={account} methods={status.methods} />
          )}
        </div>
      </div>
    </>,
    document.body
  );
};
