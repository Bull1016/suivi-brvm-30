import React from "react";
import { LogIn } from "lucide-react";
import { useAccount } from "../../hooks/useAccount";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { AccountDialog } from "./AccountDialog";
import { Avatar } from "./Avatar";

/** Parameters added to the page URL by the return from Google. */
const RETURN_PARAMS = ["connexion", "error", "error_description"];

/** Reads the result of a Google sign-in from the URL, then removes it so that a reload does not repeat it. */
function takeSignInResult(): string | null {
  const params = new URLSearchParams(window.location.search);
  const result = params.get("connexion");
  if (result === null) return null;
  for (const name of RETURN_PARAMS) params.delete(name);
  const query = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  return result;
}

const BUTTON =
  "h-11 inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-ink text-xs font-bold border-2 border-ink shadow-[2px_2px_0px_var(--color-ink)] active:translate-x-0.5 active:translate-y-0.5 transition-all focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer";

/** "Se connecter" button, or avatar of the member, with its dialog. Hidden while accounts are not configured. */
export const AccountMenu: React.FC<{ showStatus: ShowStatus }> = ({ showStatus }) => {
  const account = useAccount();
  const [isOpen, setIsOpen] = React.useState(false);
  const close = React.useCallback(() => setIsOpen(false), []);

  React.useEffect(() => {
    const result = takeSignInResult();
    if (result === "ok") showStatus("Vous êtes connecté.", "success");
    else if (result) showStatus("La connexion avec Google n'a pas abouti.", "error");
  }, [showStatus]);

  if (!account.status) return null;
  const { profile, methods } = account.status;
  if (!profile && !methods.google && !methods.email) return null;

  return (
    <>
      {profile ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={`Mon compte : ${profile.handle}`}
          aria-haspopup="dialog"
          title={profile.handle}
          className={`${BUTTON} w-11 justify-center`}
          id="btn-account"
        >
          <Avatar seed={profile.avatarSeed} />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-haspopup="dialog"
          className={`${BUTTON} px-4 uppercase tracking-wider`}
          id="btn-account"
        >
          <LogIn className="w-4 h-4" aria-hidden="true" />
          <span>Se connecter</span>
        </button>
      )}
      {isOpen && <AccountDialog account={account} status={account.status} onClose={close} showStatus={showStatus} />}
    </>
  );
};
