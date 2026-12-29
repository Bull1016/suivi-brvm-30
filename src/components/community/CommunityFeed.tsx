import React from "react";
import { PenLine } from "lucide-react";
import type { FeedSort, StockData } from "@/lib/brvm/types";
import type { Account } from "../../hooks/useAccount";
import { publishPost, useFeed } from "../../hooks/useCommunity";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { INDEX_SUBJECTS } from "../../utils/community";
import { RULES_PATH, parseCommunityView, withCommunitySubject } from "../../utils/route";
import { FormError, PRIMARY_BUTTON, SECONDARY_BUTTON } from "../account/controls";
import { PostCard } from "./PostCard";
import { TextForm } from "./TextForm";
import { VoteControl } from "./VoteControl";

const CARD = "bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5";

/** Orders of the feed. */
const SORTS: readonly { id: FeedSort; label: string }[] = [
  { id: "recent", label: "Récent" },
  { id: "popular", label: "Populaire" },
];

/** Choice of a stock or an index. */
const SubjectSelect: React.FC<{ label: string; emptyLabel: string; value: string; onChange: (code: string) => void; stocks: StockData[] }> = ({
  label,
  emptyLabel,
  value,
  onChange,
  stocks,
}) => {
  const id = React.useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-bold mb-1">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full px-2 text-base bg-white text-ink border-2 border-ink focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        <option value="">{emptyLabel}</option>
        <optgroup label="Indices">
          {INDEX_SUBJECTS.map((s) => (
            <option key={s.code} value={s.code}>
              {s.label}
            </option>
          ))}
        </optgroup>
        <optgroup label="Valeurs">
          {[...stocks]
            .sort((a, b) => a.symbol.localeCompare(b.symbol))
            .map((s) => (
              <option key={s.symbol} value={s.symbol}>
                {s.symbol} — {s.name}
              </option>
            ))}
        </optgroup>
      </select>
    </div>
  );
};

/** Community tab: posts of the members, by date or votes, and the form to publish one. Its address may name a subject and open the form. */
export const CommunityFeed: React.FC<{ account: Account; stocks: StockData[]; showStatus: ShowStatus }> = ({ account, stocks, showStatus }) => {
  const [initial] = React.useState(() => parseCommunityView(window.location.search));
  const [filter, setFilter] = React.useState(initial.subject);
  const [sort, setSort] = React.useState<FeedSort>("recent");
  const [isWriting, setIsWriting] = React.useState(initial.isWriting);
  const [subject, setSubject] = React.useState(initial.subject);
  const profile = account.status?.profile ?? null;
  const isMember = profile !== null;
  const feed = useFeed(filter, sort, profile?.handle ?? null);
  const { openDialog } = account;

  // The filter can be linked; the request to write is honoured once.
  React.useEffect(() => {
    const { pathname, search, hash } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${withCommunitySubject(search, filter)}${hash}`);
  }, [filter]);

  // Address asking to write, opened by a visitor: sign-in comes first, then the form appears.
  const mustSignIn = initial.isWriting && account.status?.isOpen === true && !isMember;
  const hasAsked = React.useRef(false);
  React.useEffect(() => {
    if (hasAsked.current || !(mustSignIn || isMember)) return;
    hasAsked.current = true;
    if (mustSignIn) openDialog();
  }, [mustSignIn, isMember, openDialog]);

  const startWriting = () => {
    setSubject(filter);
    setIsWriting(true);
    if (!isMember) openDialog();
  };

  const publish = async (fields: { title: string; body: string }) => {
    const error = await publishPost({ ...fields, subject });
    if (error) return error;
    setIsWriting(false);
    setSubject("");
    showStatus("Votre publication est en ligne.", "success");
    // The new post must be visible, whatever the filter and the order were.
    if (filter || sort !== "recent") {
      setFilter("");
      setSort("recent");
    } else void feed.reload();
    return null;
  };

  return (
    <section aria-labelledby="community-title" className="max-w-3xl mx-auto space-y-4 mb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="community-title" className="text-lg font-black uppercase">
          Communauté
        </h2>
        {account.status?.isOpen && !(isWriting && isMember) && (
          <button type="button" className={`${PRIMARY_BUTTON} sm:w-auto gap-2`} onClick={startWriting}>
            <PenLine className="w-4 h-4" aria-hidden="true" />
            {isMember ? "Publier" : "Se connecter pour publier"}
          </button>
        )}
      </div>
      <p className="text-xs text-ink/70">
        Les messages n'engagent que leurs auteurs et ne constituent pas un conseil en investissement.{" "}
        <a href={RULES_PATH} className="underline hover:no-underline">
          Règles de la communauté
        </a>
      </p>

      {isWriting && isMember && (
        <div className={CARD}>
          <TextForm label="Texte (facultatif)" submitLabel="Publier" maxLength={10_000} title="" autoFocus onSubmit={publish} onCancel={() => setIsWriting(false)}>
            <SubjectSelect label="Valeur ou indice concerné (facultatif)" emptyLabel="Aucun" value={subject} onChange={setSubject} stocks={stocks} />
          </TextForm>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0">
          <SubjectSelect label="Afficher" emptyLabel="Toutes les publications" value={filter} onChange={setFilter} stocks={stocks} />
        </div>
        <div role="group" aria-label="Trier les publications" className="flex border-2 border-ink">
          {SORTS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={sort === id}
              onClick={() => setSort(id)}
              className={`h-10 flex-1 px-4 text-xs font-bold uppercase tracking-wider cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-500 ${sort === id ? "bg-ink text-paper" : "bg-white text-ink hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feed.posts.length > 0 && (
        <ul className="space-y-4">
          {feed.posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              votes={
                <VoteControl
                  target="posts"
                  id={post.id}
                  score={post.score}
                  myVote={post.myVote}
                  isLocked={post.isMine}
                  isMember={isMember}
                  onSignIn={openDialog}
                  showStatus={showStatus}
                />
              }
            />
          ))}
        </ul>
      )}
      {feed.isLoading && <p role="status" className="text-xs font-mono">Chargement des publications…</p>}
      {feed.error && (
        <div className="space-y-2">
          <FormError message={feed.error} />
          <button type="button" className={`${SECONDARY_BUTTON} sm:w-auto`} onClick={feed.posts.length > 0 ? feed.loadMore : feed.reload}>
            Réessayer
          </button>
        </div>
      )}
      {!feed.isLoading && !feed.error && feed.posts.length === 0 && (
        <p className={`${CARD} text-sm`}>{filter ? "Aucune publication sur cette valeur." : "Aucune publication pour le moment."}</p>
      )}
      {feed.hasMore && !feed.isLoading && !feed.error && (
        <button type="button" className={SECONDARY_BUTTON} onClick={feed.loadMore}>
          Afficher la suite
        </button>
      )}
    </section>
  );
};
