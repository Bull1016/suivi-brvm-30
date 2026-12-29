import { useCallback, useEffect, useRef, useState } from "react";
import type { CommentItem, FeedResponse, PostDetail, PostResponse, PostSummary } from "@/lib/brvm/types";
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

/** Feed of the community, newest first, for one subject or all of them (""). */
export function useFeed(subject: string) {
  const [posts, setPosts] = useState<PostSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(
    async (cursor: string | null) => {
      // A newer request replaces the previous one, so that an old filter never overwrites the new one.
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setIsLoading(true);
      setError(null);
      if (!cursor) {
        setPosts([]);
        setNextCursor(null);
      }
      const query = new URLSearchParams({ ...(subject && { subject }), ...(cursor && { cursor }) }).toString();
      try {
        const page = await read<FeedResponse>(`/posts${query ? `?${query}` : ""}`, controller.signal);
        if (controller.signal.aborted) return;
        setPosts((current) => (cursor ? [...current, ...page.posts] : page.posts));
        setNextCursor(page.nextCursor);
      } catch (e) {
        if (isAbortError(e) || controller.signal.aborted) return;
        setError(readMessage(e));
      }
      setIsLoading(false);
    },
    [subject]
  );

  useEffect(() => {
    void load(null);
    return () => request.current?.abort();
  }, [load]);

  const reload = useCallback(() => load(null), [load]);
  const loadMore = useCallback(() => load(nextCursor), [load, nextCursor]);
  return { posts, hasMore: nextCursor !== null, isLoading, error, reload, loadMore };
}

/** Publishes a post. */
export async function publishPost(fields: { title: string; body: string; subject: string }) {
  return (await postJson(`${COMMUNITY_API}/posts`, fields)).error;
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
