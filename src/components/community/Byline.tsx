import React from "react";
import type { MemberAuthor, PostSubject } from "@/lib/brvm/types";
import { formatDate } from "../../utils/formatters";
import { indexLabel, subjectPrice } from "../../utils/community";
import { stockPageUrl } from "../../utils/route";
import { Avatar } from "../account/Avatar";

/** Author and date of a post or a comment. */
export const Byline: React.FC<{ author: MemberAuthor | null; createdAt: string; editedAt: string | null; isMine?: boolean }> = ({
  author,
  createdAt,
  editedAt,
  isMine = false,
}) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/70">
    {author && <Avatar seed={author.avatarSeed} className="w-5 h-5" />}
    <span className="font-bold text-ink break-all">{author ? author.handle : "Compte supprimé"}</span>
    {isMine && <span>(vous)</span>}
    <time dateTime={createdAt}>{formatDate(createdAt)}</time>
    {editedAt && <span title={`Modifié le ${formatDate(editedAt)}`}>· modifié</span>}
  </div>
);

/** Stock or index of a post, with its price on the day it was written. */
export const SubjectBadge: React.FC<{ subject: PostSubject }> = ({ subject }) => {
  const label = indexLabel(subject.code);
  const price = subjectPrice(subject);
  return (
    <p className="text-xs font-mono">
      {label ? (
        <span className="font-bold">{label}</span>
      ) : (
        <a href={stockPageUrl(subject.code)} className="font-bold underline hover:no-underline">
          {subject.code}
        </a>
      )}
      {price && <span className="text-ink/70"> · {price}</span>}
    </p>
  );
};
