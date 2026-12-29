import React from "react";
import type { FeedSort } from "@/lib/brvm/types";
import { useFeed } from "../../hooks/useCommunity";
import { communityUrl } from "../../utils/route";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "../account/controls";
import { PostLine } from "./PostCard";

/** Posts shown outside the community tab. */
const PREVIEW_SIZE = 3;

/** A few posts, on one subject or all (""), with the links to ask a question and to see the rest. */
export const PostPreview: React.FC<{ subject: string; sort: FeedSort; empty: string }> = ({ subject, sort, empty }) => {
  const { posts, isLoading, error } = useFeed(subject, sort, null, PREVIEW_SIZE);
  return (
    <>
      {posts.length > 0 ? (
        <ul className="divide-y divide-ink/15">
          {posts.map((post) => (
            <PostLine key={post.id} post={post} />
          ))}
        </ul>
      ) : (
        <p role="status" className="text-sm">
          {isLoading ? "Chargement des publications…" : error ?? empty}
        </p>
      )}
      <div className="flex flex-wrap gap-2 pt-2">
        <a href={communityUrl({ subject, isWriting: true })} className={`${PRIMARY_BUTTON} sm:w-auto`}>
          Poser une question
        </a>
        <a href={communityUrl({ subject })} className={`${SECONDARY_BUTTON} sm:w-auto`}>
          Tout voir
        </a>
      </div>
    </>
  );
};

/** Block of the home page: the most popular posts. */
export const HomeDiscussions: React.FC = () => (
  <section aria-labelledby="home-community-title" className="mb-6 bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] text-ink p-3 sm:p-4 space-y-2">
    <h2 id="home-community-title" className="font-black uppercase tracking-wider text-sm">
      Discussions de la communauté
    </h2>
    <PostPreview subject="" sort="popular" empty="Aucune publication pour le moment. Lancez la première discussion." />
  </section>
);
