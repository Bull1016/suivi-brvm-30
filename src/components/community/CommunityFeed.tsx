import React from "react";
import { MessageSquare, PenLine } from "lucide-react";
import type { PostSummary, StockData } from "@/lib/brvm/types";
import type { Account } from "../../hooks/useAccount";
import { publishPost, useFeed } from "../../hooks/useCommunity";
import type { ShowStatus } from "../../hooks/useStatusMessage";
import { INDEX_SUBJECTS, plainExcerpt } from "../../utils/community";
import { postUrl } from "../../utils/route";
import { FormError, PRIMARY_BUTTON, SECONDARY_BUTTON } from "../account/controls";
import { Byline, SubjectBadge } from "./Byline";
import { TextForm } from "./TextForm";

const CARD = "bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5";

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

/** One post of the feed. */
const PostCard: React.FC<{ post: PostSummary }> = ({ post }) => {
  const excerpt = plainExcerpt(post.excerpt);
  return (
    <li className={`${CARD} space-y-2`}>
      <Byline author={post.author} createdAt={post.createdAt} editedAt={post.editedAt} isMine={post.isMine} />
      <h3 className="text-base font-black break-words">
        <a href={postUrl(post.id)} className="hover:underline">
          {post.title}
        </a>
      </h3>
      {post.subject && <SubjectBadge subject={post.subject} />}
      {excerpt && <p className="text-sm text-ink/80 break-words line-clamp-3">{excerpt}</p>}
      <a href={postUrl(post.id)} className="min-h-[44px] inline-flex items-center gap-1.5 text-xs underline hover:no-underline">
        <MessageSquare className="w-4 h-4" aria-hidden="true" />
        {post.commentCount === 0 ? "Répondre" : `${post.commentCount} réponse${post.commentCount > 1 ? "s" : ""}`}
        <span className="sr-only"> : {post.title}</span>
      </a>
    </li>
  );
};

/** Community tab: posts of the members, newest first, and the form to publish one. */
export const CommunityFeed: React.FC<{ account: Account; stocks: StockData[]; showStatus: ShowStatus }> = ({ account, stocks, showStatus }) => {
  const [filter, setFilter] = React.useState("");
  const [isWriting, setIsWriting] = React.useState(false);
  const [subject, setSubject] = React.useState("");
  const feed = useFeed(filter);
  const isMember = Boolean(account.status?.profile);

  const publish = async (fields: { title: string; body: string }) => {
    const error = await publishPost({ ...fields, subject });
    if (error) return error;
    setIsWriting(false);
    setSubject("");
    showStatus("Votre publication est en ligne.", "success");
    // The new post must be visible, whatever the filter was.
    if (filter) setFilter("");
    else void feed.reload();
    return null;
  };

  return (
    <section aria-labelledby="community-title" className="max-w-3xl mx-auto space-y-4 mb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="community-title" className="text-lg font-black uppercase">
          Communauté
        </h2>
        {account.status?.isOpen && !isWriting && (
          <button type="button" className={`${PRIMARY_BUTTON} sm:w-auto gap-2`} onClick={isMember ? () => setIsWriting(true) : account.openDialog}>
            <PenLine className="w-4 h-4" aria-hidden="true" />
            {isMember ? "Publier" : "Se connecter pour publier"}
          </button>
        )}
      </div>
      <p className="text-xs text-ink/70">
        Les messages n'engagent que leurs auteurs et ne constituent pas un conseil en investissement.
      </p>

      {isWriting && isMember && (
        <div className={CARD}>
          <TextForm label="Texte (facultatif)" submitLabel="Publier" maxLength={10_000} title="" autoFocus onSubmit={publish} onCancel={() => setIsWriting(false)}>
            <SubjectSelect label="Valeur ou indice concerné (facultatif)" emptyLabel="Aucun" value={subject} onChange={setSubject} stocks={stocks} />
          </TextForm>
        </div>
      )}

      <SubjectSelect label="Afficher" emptyLabel="Toutes les publications" value={filter} onChange={setFilter} stocks={stocks} />

      {feed.posts.length > 0 && (
        <ul className="space-y-4">
          {feed.posts.map((post) => (
            <PostCard key={post.id} post={post} />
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
