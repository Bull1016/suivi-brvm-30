import React from "react";
import type { ActionError } from "../../hooks/useAccount";
import { FormError, PRIMARY_BUTTON, SECONDARY_BUTTON, TextField, useAction } from "../account/controls";

const FIELD = "w-full px-3 text-base bg-white text-ink border-2 border-ink focus-visible:ring-2 focus-visible:ring-emerald-500";

interface TextFormProps {
  /** Label of the text area. */
  label: string;
  submitLabel: string;
  maxLength: number;
  /** Starting values; the title field is shown only when a title is given. */
  title?: string;
  body?: string;
  /** Extra field between the title and the text. */
  children?: React.ReactNode;
  autoFocus?: boolean;
  /** Sends the text; the form is emptied on success. */
  onSubmit: (fields: { title: string; body: string }) => Promise<ActionError>;
  onCancel?: () => void;
}

/** Form of a post or a comment. What was typed is kept when sending fails. */
export const TextForm: React.FC<TextFormProps> = ({ label, submitLabel, maxLength, title, body = "", children, autoFocus, onSubmit, onCancel }) => {
  const id = React.useId();
  const hasTitle = title !== undefined;
  const [titleText, setTitleText] = React.useState(title ?? "");
  const [text, setText] = React.useState(body);
  const { isBusy, error, run } = useAction();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await run(() => onSubmit({ title: titleText, body: text }))) {
      setTitleText(title ?? "");
      setText(body);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {hasTitle && (
        <TextField label="Titre" value={titleText} onChange={(e) => setTitleText(e.target.value)} required minLength={5} maxLength={200} autoFocus={autoFocus} />
      )}
      {children}
      <div>
        <label htmlFor={id} className="block text-xs font-bold mb-1">
          {label}
        </label>
        <textarea
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={hasTitle ? 8 : 4}
          required={!hasTitle}
          maxLength={maxLength}
          autoFocus={autoFocus && !hasTitle}
          aria-describedby={`${id}-hint`}
          className={`${FIELD} py-2`}
        />
        <p id={`${id}-hint`} className="mt-1 text-xs text-ink/70">
          Mise en forme Markdown acceptée : **gras**, listes, liens.
        </p>
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={isBusy} className={`${PRIMARY_BUTTON} sm:w-auto`}>
          {isBusy ? "Envoi…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={isBusy} className={`${SECONDARY_BUTTON} sm:w-auto`}>
            Annuler
          </button>
        )}
      </div>
    </form>
  );
};
