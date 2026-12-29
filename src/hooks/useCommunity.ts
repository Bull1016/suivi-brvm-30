import { useCallback, useEffect, useRef, useState } from "react";
import type { CommentItem, FeedResponse, FeedSort, PostDetail, PostResponse, PostSummary, ReportReason, VoteResponse, VoteValue } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";
import { apiErrorMessage } from "../utils/api";
import { postJson } from "./useAccount";

const COMMUNITY_API = "/api/community";

/** Failed read, with the HTTP status. */
class ReadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Reads a community route; throws a message that can be shown. */
async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(`${COMMUNITY_API}${path}`, { signal });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new ReadError(apiErrorMessage(data, "Impossible de charger la page. Réessayez."), res.status);
  return data as T;
}

/** Message of a failed read. */
const readMessage = (error: unknown) => (error instanceof ReadError ? error.message : "Connexion au serveur impossible. Réessayez.");

/**
 * Feed of the community for one subject or all of them (""), `limit` posts at a time (server default when
 * absent). Read again when `viewer`, the signed-in member, changes: the votes shown are those of the member.
 */
export function useFeed(subject: string, sort: FeedSort, viewer: string | null, limit?: number) {
  const [posts, setPosts] = useState<PostSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const shownList = useRef("");

  const load = useCallback(
    async (cursor: string | null) => {
      // A newer request replaces the previous one, so that an old filter never overwrites the new one.
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setIsLoading(true);
      setError(null);
      // Another list replaces the posts at once; the same one stays while it is read again.
      const list = `${subject} ${sort}`;
      if (shownList.current !== list) {
        shownList.current = list;
        setPosts([]);
        setNextCursor(null);
      }
      const query = new URLSearchParams({
        ...(subject && { subject }),
        ...(sort !== "recent" && { sort }),
        ...(limit && { limit: String(limit) }),
        ...(cursor && { cursor }),
      }).toString();
      try {
        const page = await read<FeedResponse>(`/posts${query ? `?${query}` : ""}`, controller.signal);
        if (controller.signal.aborted) return;
        setPosts((current) => {
          if (!cursor) return page.posts;
          // Votes may have moved a post to this page since the previous one was read.
          const known = new Set(current.map((post) => post.id));
          return [...current, ...page.posts.filter((post) => !known.has(post.id))];
        });
        setNextCursor(page.nextCursor);
      } catch (e) {
        if (isAbortError(e) || controller.signal.aborted) return;
        setError(readMessage(e));
      }
      setIsLoading(false);
    },
    [subject, sort, limit]
  );

  useEffect(() => {
    void load(null);
    return () => request.current?.abort();
  }, [load, viewer]);

  const reload = useCallback(() => load(null), [load]);
  const loadMore = useCallback(() => load(nextCursor), [load, nextCursor]);
  return { posts, hasMore: nextCursor !== null, isLoading, error, reload, loadMore };
}

/** Publishes a post. */
export async function publishPost(fields: { title: string; body: string; subject: string }) {
  return (await postJson(`${COMMUNITY_API}/posts`, fields)).error;
}

/** What can be voted for or reported. */
export type VoteTarget = "posts" | "comments";

/** Sends a vote, 0 to remove it; `result` is null when it failed. */
export async function castVote(target: VoteTarget, id: string, value: VoteValue) {
  const { data, error } = await postJson<VoteResponse>(`${COMMUNITY_API}/${target}/${encodeURIComponent(id)}/vote`, { value });
  const isKnown = !error && data.score !== undefined && data.myVote !== undefined;
  return { error, result: isKnown ? { score: data.score!, myVote: data.myVote! } : null };
}

/** Reports a message to the operators. */
export async function reportMessage(target: VoteTarget, id: string, reason: ReportReason, details: string) {
  return (await postJson(`${COMMUNITY_API}/${target}/${encodeURIComponent(id)}/report`, { reason, details })).error;
}

/** One post with its comments, and the actions of the reader. Read again when `viewer`, the signed-in member, changes. */
export function usePost(id: string, viewer: string | null) {
  const [data, setData] = useState<{ post: PostDetail; comments: CommentItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMissing, setIsMissing] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    try {
      const page = await read<PostResponse>(`/posts/${encodeURIComponent(id)}`, controller.signal);
      if (!controller.signal.aborted) setData({ post: page.post, comments: page.comments });
    } catch (e) {
      if (isAbortError(e) || controller.signal.aborted) return;
      if (e instanceof ReadError && e.status === 404) {
        setData(null);
        setIsMissing(true);
      } else setError(readMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load, viewer]);

  /** Sends a change, then reads the page again: others may have replied in the meantime. */
  const change = useCallback(
    async (path: string, body?: Record<string, string>) => {
      const { error: failure } = await postJson(`${COMMUNITY_API}${path}`, body);
      if (!failure) await load();
      return failure;
    },
    [load]
  );

  const postPath = `/posts/${encodeURIComponent(id)}`;
  return {
    data,
    error,
    isMissing,
    reload: load,
    editPost: (fields: { title: string; body: string }) => change(postPath, fields),
    deletePost: () => change(`${postPath}/delete`),
    comment: (body: string, parentId?: string) => change(`${postPath}/comments`, parentId ? { body, parentId } : { body }),
    editComment: (commentId: string, body: string) => change(`/comments/${commentId}`, { body }),
    deleteComment: (commentId: string) => change(`/comments/${commentId}/delete`),
  };
}
