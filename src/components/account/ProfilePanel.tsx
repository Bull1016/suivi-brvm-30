import React from "react";
import type { MemberProfile } from "@/lib/brvm/types";
import type { Account } from "../../hooks/useAccount";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { Avatar } from "./Avatar";
import { DANGER_BUTTON, FormError, LINK_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON, TextField, useAction } from "./controls";

interface ProfilePanelProps {
  account: Account;
  profile: MemberProfile;
  onClose: () => void;
  showStatus: ShowStatus;
}

/** Anonymous profile of the member: handle (changeable once), sign-out and account deletion. */
export const ProfilePanel: React.FC<ProfilePanelProps> = ({ account, profile, onClose, showStatus }) => {
  const [form, setForm] = React.useState<"rename" | "delete" | null>(null);
  const [text, setText] = React.useState("");
  const { isBusy, error, run, clearError } = useAction();

  const open = (next: typeof form) => {
    clearError();
    setText("");
    setForm(next);
  };
  const rename = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await run(() => account.changeHandle(text.trim()))) {
      open(null);
      showStatus("Pseudo modifié.", "success");
    }
  };
  /** Runs an action that ends the session, then closes the dialog. */
  const leave = async (action: () => Promise<string | null>, message: string) => {
    if (await run(action)) {
      onClose();
      showStatus(message, "success");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar seed={profile.avatarSeed} className="w-14 h-14" />
        <div className="min-w-0">
          <p className="font-black text-base break-all">{profile.handle}</p>
          <p className="text-xs text-ink/70">Seuls ce pseudo et cet avatar sont visibles des autres membres.</p>
        </div>
      </div>

      {form === "rename" && (
        <form onSubmit={rename} className="space-y-3">
          <TextField
            label="Nouveau pseudo"
            hint="3 à 30 lettres sans accent, chiffres ou tirets. Ce changement n'est possible qu'une fois."
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={30}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
          />
          <button type="submit" disabled={isBusy} className={PRIMARY_BUTTON}>
            {isBusy ? "Enregistrement…" : "Enregistrer définitivement"}
          </button>
        </form>
      )}

      {form === "delete" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void leave(() => account.deleteAccount(text.trim()), "Compte supprimé.");
          }}
          className="space-y-3"
        >
          <p>
            Votre adresse e-mail et vos connexions seront effacées. Vos éventuelles publications resteront visibles sous « Compte supprimé ». Cette action est
            irréversible.
          </p>
          <TextField
            label={`Saisissez ${profile.handle} pour confirmer`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
          />
          <button type="submit" disabled={isBusy || text.trim() !== profile.handle} className={DANGER_BUTTON}>
            {isBusy ? "Suppression…" : "Supprimer mon compte"}
          </button>
        </form>
      )}

      <FormError message={error} />

      {form ? (
        <button type="button" disabled={isBusy} onClick={() => open(null)} className={SECONDARY_BUTTON}>
          Annuler
        </button>
      ) : (
        <>
          {profile.canChangeHandle && (
            <button type="button" onClick={() => open("rename")} className={SECONDARY_BUTTON}>
              Changer de pseudo
            </button>
          )}
          <button type="button" disabled={isBusy} onClick={() => void leave(account.signOut, "Vous êtes déconnecté.")} className={SECONDARY_BUTTON}>
            {isBusy ? "Déconnexion…" : "Se déconnecter"}
          </button>
          <button type="button" onClick={() => open("delete")} className={LINK_BUTTON}>
            Supprimer mon compte
          </button>
        </>
      )}
    </div>
  );
};
