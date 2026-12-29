import React from "react";
import type { ModerationItem, ModerationResponse, ModerationState } from "@/lib/brvm/types";
import { adminCall } from "../../utils/adminApi";
import { REPORT_REASONS } from "../../utils/community";
import { postUrl } from "../../utils/route";
import { DANGER_BUTTON, SECONDARY_BUTTON } from "../account/controls";

const URL = "/api/community/moderation";

type Decision =
  | { action: "hide" | "restore" | "dismiss"; target: ModerationItem["target"]; id: string }
  | { action: "ban"; handle: string; hideAll: boolean }
  | { action: "unban"; handle: string };

/** One message with its reports; the text is shown as written, never rendered. */
const Message: React.FC<{ item: ModerationItem; children: React.ReactNode }> = ({ item, children }) => (
  <li className="border-2 border-ink bg-white p-3 space-y-2">
    <p>
      {item.target === "post" ? "Publication" : "Réponse"} de <strong>{item.author.isGone ? "Compte supprimé" : item.author.handle}</strong>
      {item.author.isBanned && " (bloqué)"}, le {new Date(item.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
    </p>
    {item.title && <p className="font-bold break-words">{item.title}</p>}
    {item.text && <p className="whitespace-pre-wrap break-words max-h-48 overflow-y-auto">{item.text}</p>}
    {item.reports.length > 0 && (
      <ul aria-label="Signalements" className="list-disc pl-5">
        {item.reports.map((report, index) => (
          <li key={index} className="break-words">
            {REPORT_REASONS[report.reason]}
            {report.details && ` : ${report.details}`}
          </li>
        ))}
      </ul>
    )}
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </li>
);

/** Asks what to do with the messages of a member before blocking them. */
const BanButton: React.FC<{ handle: string; isBusy: boolean; onBan: (hideAll: boolean) => void }> = ({ handle, isBusy, onBan }) => {
  const [isAsking, setIsAsking] = React.useState(false);
  const [hideAll, setHideAll] = React.useState(false);
  if (!isAsking) {
    return (
      <button type="button" disabled={isBusy} className={`${SECONDARY_BUTTON} sm:w-auto`} onClick={() => setIsAsking(true)}>
        Bloquer le membre
      </button>
    );
  }
  return (
    <div role="group" aria-label={`Bloquer ${handle}`} className="w-full space-y-2 border-2 border-ink p-3">
      <p className="font-bold">Bloquer {handle} ? Ce membre ne pourra plus publier, voter ni signaler.</p>
      <label className="flex min-h-[44px] items-center gap-2">
        <input type="checkbox" className="w-5 h-5" checked={hideAll} onChange={(e) => setHideAll(e.target.checked)} />
        Masquer aussi tous ses messages
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={isBusy} className={`${DANGER_BUTTON} sm:w-auto`} onClick={() => onBan(hideAll)}>
          Confirmer le blocage
        </button>
        <button type="button" disabled={isBusy} className={`${SECONDARY_BUTTON} sm:w-auto`} onClick={() => setIsAsking(false)}>
          Annuler
        </button>
      </div>
    </div>
  );
};

/** Moderation of the community: reported messages, hidden messages and blocked members. */
export const AdminModeration: React.FC<{ token: string }> = ({ token }) => {
  const [lists, setLists] = React.useState<ModerationState | null>(null);
  const [isBusy, setIsBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; ok: boolean } | null>(null);

  const call = async (decision?: Decision) => {
    setIsBusy(true);
    setMessage(null);
    const { ok, message: text, body } = await adminCall<ModerationResponse>(URL, token, {
      ...(decision && { method: "POST", body: decision }),
      fallback: "L'opération a échoué.",
    });
    if (body) setLists(body);
    if (!ok) setMessage({ text, ok });
    else if (decision) setMessage({ text: "Décision enregistrée.", ok });
    setIsBusy(false);
  };

  const button = (label: string, decision: Decision, style = SECONDARY_BUTTON) => (
    <button type="button" disabled={isBusy} className={`${style} sm:w-auto`} onClick={() => void call(decision)}>
      {label}
    </button>
  );
  const open = (item: ModerationItem) => (
    <a href={postUrl(item.postId)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center underline hover:no-underline">
      Ouvrir
    </a>
  );
  const ban = ({ author }: ModerationItem) =>
    !author.isBanned && !author.isGone && <BanButton handle={author.handle} isBusy={isBusy} onBan={(hideAll) => void call({ action: "ban", handle: author.handle, hideAll })} />;

  return (
    <section aria-labelledby="moderation-title" className="space-y-4">
      <h2 id="moderation-title" className="text-base font-bold uppercase tracking-wider font-sans">
        Modération de la communauté
      </h2>
      <button type="button" disabled={isBusy || token.trim() === ""} className={`${SECONDARY_BUTTON} sm:w-auto`} onClick={() => void call()}>
        {isBusy ? "Chargement…" : lists ? "Actualiser" : "Charger les signalements"}
      </button>
      {message && (
        <p role="status" className={message.ok ? "text-emerald-800" : "text-rose-800"}>
          {message.text}
        </p>
      )}
      {lists && (
        <>
          <h3 className="font-bold">Messages signalés ({lists.reportedTotal})</h3>
          {lists.reported.length === 0 && <p>Aucun signalement en attente.</p>}
          {lists.reportedTotal > lists.reported.length && <p>Les {lists.reported.length} plus anciens sont affichés.</p>}
          <ul className="space-y-3">
            {lists.reported.map((item) => (
              <Message key={`${item.target}-${item.id}`} item={item}>
                {!item.isHidden && button("Masquer", { action: "hide", target: item.target, id: item.id }, DANGER_BUTTON)}
                {button("Classer sans suite", { action: "dismiss", target: item.target, id: item.id })}
                {ban(item)}
                {!item.isHidden && open(item)}
              </Message>
            ))}
          </ul>
          <h3 className="font-bold">Derniers messages masqués</h3>
          {lists.hidden.length === 0 && <p>Aucun message masqué.</p>}
          <ul className="space-y-3">
            {lists.hidden.map((item) => (
              <Message key={`${item.target}-${item.id}`} item={item}>
                {button("Rétablir", { action: "restore", target: item.target, id: item.id })}
                {ban(item)}
              </Message>
            ))}
          </ul>
          <h3 className="font-bold">Derniers membres bloqués</h3>
          {lists.banned.length === 0 && <p>Aucun membre bloqué.</p>}
          <ul className="space-y-2">
            {lists.banned.map((handle) => (
              <li key={handle} className="flex flex-wrap items-center gap-3">
                <strong>{handle}</strong>
                {button("Débloquer", { action: "unban", handle })}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};
