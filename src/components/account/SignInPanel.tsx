import React from "react";
import type { AccountStatus } from "@/lib/brvm/types";
import type { Account } from "../../hooks/useAccount";
import { PRIVACY_PATH } from "../../utils/route";
import { FormError, LINK_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON, TextField, useAction } from "./controls";

/** Sign-in with Google, or with a 6-digit code sent by e-mail. The first sign-in creates the account. */
export const SignInPanel: React.FC<{ account: Account; methods: AccountStatus["methods"] }> = ({ account, methods }) => {
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  /** Address the code was sent to; null while it is being entered. */
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [resent, setResent] = React.useState(false);
  const { isBusy, error, run, clearError } = useAction();

  const sendCode = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (await run(() => account.requestCode(address))) setSentTo(address);
  };
  const resend = async (address: string) => {
    setResent(false);
    setCode("");
    if (await run(() => account.requestCode(address))) setResent(true);
  };

  if (sentTo) {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => account.signInWithCode(sentTo, code));
        }}
      >
        <p role="status">
          {resent ? "Un nouveau code a été envoyé à " : "Un code a été envoyé à "}
          <strong className="break-all">{sentTo}</strong>. Il est valable 10 minutes. Pensez à regarder dans les indésirables.
        </p>
        <TextField
          label="Code à 6 chiffres"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          required
        />
        <FormError message={error} />
        <button type="submit" disabled={isBusy || code.length !== 6} className={PRIMARY_BUTTON}>
          {isBusy ? "Vérification…" : "Se connecter"}
        </button>
        <div className="flex flex-wrap gap-x-6">
          <button type="button" disabled={isBusy} onClick={() => void resend(sentTo)} className={LINK_BUTTON}>
            Renvoyer un code
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              clearError();
              setSentTo(null);
              setCode("");
              setResent(false);
            }}
            className={LINK_BUTTON}
          >
            Changer d'adresse
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <p>
        Un pseudo et un avatar vous sont attribués au hasard. Votre e-mail et votre nom ne sont jamais affichés aux autres membres.
      </p>
      {methods.google && (
        <button type="button" disabled={isBusy} onClick={() => void run(account.signInWithGoogle)} className={SECONDARY_BUTTON}>
          Continuer avec Google
        </button>
      )}
      {methods.google && methods.email && <p className="text-center text-xs font-mono">ou</p>}
      {methods.email && (
        <form onSubmit={sendCode} className="space-y-4">
          <TextField
            label="Adresse e-mail"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            maxLength={254}
            required
          />
          <button type="submit" disabled={isBusy} className={PRIMARY_BUTTON}>
            {isBusy ? "Envoi…" : "Recevoir un code"}
          </button>
        </form>
      )}
      <FormError message={error} />
      <p className="text-xs text-ink/70">
        Le site conserve votre adresse e-mail pour vous reconnaître : son exploitant peut donc relier un pseudo à une adresse. Vous pouvez supprimer votre compte à
        tout moment.{" "}
        <a href={PRIVACY_PATH} className="underline hover:no-underline">
          Confidentialité
        </a>
      </p>
    </div>
  );
};
