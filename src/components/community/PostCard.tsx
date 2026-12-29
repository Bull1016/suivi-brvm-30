import React from "react";
import { MessageSquare } from "lucide-react";
import type { PostSummary } from "@/lib/brvm/types";
import { plainExcerpt } from "../../utils/community";
import { postUrl } from "../../utils/route";
import { Byline, SubjectBadge } from "./Byline";
import { ScoreText } from "./VoteControl";

/** "Répondre" or the number of replies of a post, as a link to its page. */
const RepliesLink: React.FC<{ post: PostSummary }> = ({ post }) => (
  <a href={postUrl(post.id)} className="min-h-[44px] inline-flex items-center gap-1.5 text-xs underline hover:no-underline">
    <MessageSquare className="w-4 h-4" aria-hidden="true" />
    {post.commentCount === 0 ? "Répondre" : `${post.commentCount} réponse${post.commentCount > 1 ? "s" : ""}`}
    <span className="sr-only"> : {post.title}</span>
  </a>
);

/** One post of the feed; `votes` takes the place of the plain score. */
export const PostCard: React.FC<{ post: PostSummary; votes?: React.ReactNode }> = ({ post, votes }) => {
  const excerpt = plainExcerpt(post.excerpt);
  return (
    <li className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-2">
      <Byline author={post.author} createdAt={post.createdAt} editedAt={post.editedAt} isMine={post.isMine} />
      <h3 className="text-base font-black break-words">
        <a href={postUrl(post.id)} className="hover:underline">
          {post.title}
        </a>
      </h3>
      {post.subject && <SubjectBadge subject={post.subject} />}
      {excerpt && <p className="text-sm text-ink/80 break-words line-clamp-3">{excerpt}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {votes ?? <ScoreText score={post.score} />}
        <RepliesLink post={post} />
      </div>
    </li>
  );
};

/** One post in a short list: title, author and figures. */
export const PostLine: React.FC<{ post: PostSummary }> = ({ post }) => (
  <li className="py-2 space-y-1">
    <a href={postUrl(post.id)} className="min-h-[44px] flex items-center text-sm font-bold break-words underline hover:no-underline">
      {post.title}
    </a>
    <Byline author={post.author} createdAt={post.createdAt} editedAt={null} isMine={post.isMine} />
    <p className="flex flex-wrap items-center gap-x-3 text-xs text-ink/70">
      {post.subject && <span className="font-mono font-bold">{post.subject.code}</span>}
      <ScoreText score={post.score} />
      <span>
        {post.commentCount} réponse{post.commentCount > 1 ? "s" : ""}
      </span>
    </p>
  </li>
);
