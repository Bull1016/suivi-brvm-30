import type { CommentItem, FeedSort, MemberAuthor, PostDetail, PostSubject, PostSummary, VoteValue } from "../brvm/types.js";
import type { Database } from "./db.js";

/** Posts returned per page of the feed. */
export const FEED_PAGE_SIZE = 20;

/** Comments accepted under one post: the whole thread is read at once. */
export const MAX_COMMENTS = 1000;

/** Characters of the text shown in the feed. */
const EXCERPT_LENGTH = 280;

/** Texts left in the database once an author deletes a post or a comment: the original is erased. */
const ERASED_TITLE = "[supprimée]";
const ERASED_BODY = "[supprimé]";

/** Seconds of age that ten times more votes make up for in the "popular" order: two days. */
const POPULAR_DECAY_SECONDS = 172_800;

type AuthorRow = { handle: string; avatar_seed: string; is_gone: boolean; is_mine: boolean };
type VoteRow = { score: number; my_vote: VoteValue };
type PostRow = AuthorRow & VoteRow & {
  id: string;
  title: string;
  text: string;
  subject_code: string | null;
  subject_price: number | null;
  subject_price_date: string | null;
  created_at: Date | string;
  edited_at: Date | string | null;
  comment_count: number;
};
type CommentRow = AuthorRow & VoteRow & {
  id: string;
  parent_id: string | null;
  body: string;
  created_at: Date | string;
  edited_at: Date | string | null;
  is_visible: boolean;
};

/** Author columns; `$1` is the account of the reader, null when signed out. The account id itself is never selected. */
const AUTHOR_COLUMNS = "a.handle, a.avatar_seed, a.user_id IS NULL AS is_gone, coalesce(a.user_id = $1::text, false) AS is_mine";

/** Sum of the votes on a post (`p`) or a comment (`c`). */
const scoreOf = (target: "p" | "c") =>
  `(SELECT coalesce(sum(v.value), 0)::int FROM votes v WHERE v.${target === "p" ? "post_id" : "comment_id"} = ${target}.id)`;

/** Score, and vote of the reader (`$1`). */
const voteColumns = (target: "p" | "c") => `${scoreOf(target)} AS score,
  coalesce((SELECT v.value::int FROM votes v JOIN profiles me ON me.id = v.voter_id
    WHERE v.${target === "p" ? "post_id" : "comment_id"} = ${target}.id AND me.user_id = $1::text), 0) AS my_vote`;

/**
 * Sort key of a post. "popular" adds the magnitude of the score, from the first vote on, to the date, so that a post keeps its key
 * as time goes by: a page asked for later still follows the previous one.
 */
const SORT_KEYS: Record<FeedSort, string> = {
  recent: "p.created_at",
  popular: `(SELECT sign(s.score) * log((abs(s.score) + 1)::numeric) + extract(epoch FROM p.created_at) / ${POPULAR_DECAY_SECONDS}
    FROM (SELECT ${scoreOf("p")} AS score) s)`,
};

/** Post columns, with ids and amounts in the same type for every driver. */
const POST_COLUMNS = `p.id::text, p.title, p.subject_code, p.subject_price::float8, p.subject_price_date::text, p.created_at, p.edited_at, ${AUTHOR_COLUMNS}, ${voteColumns("p")},
  (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL AND c.hidden_at IS NULL) AS comment_count`;

const VISIBLE_POST = "p.deleted_at IS NULL AND p.hidden_at IS NULL";

/** Formats a timestamp in ISO, null kept. */
function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/** Public author; null once the account is deleted. */
function toAuthor(row: AuthorRow): MemberAuthor | null {
  return row.is_gone ? null : { handle: row.handle, avatarSeed: row.avatar_seed };
}

/** Fields shared by the feed and the post page. */
function toPost(row: PostRow) {
  return {
    id: row.id,
    title: row.title,
    subject: row.subject_code ? { code: row.subject_code, price: row.subject_price, priceDate: row.subject_price_date } : null,
    author: toAuthor(row),
    isMine: row.is_mine,
    createdAt: iso(row.created_at)!,
    editedAt: iso(row.edited_at),
    commentCount: row.comment_count,
    score: row.score,
    myVote: row.my_vote,
  };
}

/** Reads one page of the feed, after the post `cursor` and for one subject when given. */
export async function listPosts(
  db: Database,
  viewer: string | null,
  { subject, cursor, sort, limit }: { subject: string | null; cursor: string | null; sort: FeedSort; limit: number }
): Promise<{ posts: PostSummary[]; nextCursor: string | null }> {
  const key = SORT_KEYS[sort];
  const { rows } = await db.query<PostRow>(
    `SELECT ${POST_COLUMNS}, left(p.body, ${EXCERPT_LENGTH}) AS text
       FROM posts p JOIN profiles a ON a.id = p.author_id
      WHERE ${VISIBLE_POST}
        AND ($2::text IS NULL OR p.subject_code = $2)
        AND ($3::bigint IS NULL OR (${key}, p.id) < (SELECT ${key}, p.id FROM posts p WHERE p.id = $3))
      ORDER BY ${key} DESC, p.id DESC LIMIT ${limit + 1}`,
    [viewer, subject, cursor]
  );
  const page = rows.slice(0, limit);
  return {
    posts: page.map((row) => ({ ...toPost(row), excerpt: row.text })),
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
  };
}

/**
 * Puts comments in reading order, each reply under its parent, with its depth. A removed comment is
 * kept, without text or author, only while a visible reply still depends on it.
 */
export function orderThread(rows: readonly CommentRow[]): CommentItem[] {
  const children = new Map<string | null, CommentRow[]>();
  for (const row of rows) children.set(row.parent_id, [...(children.get(row.parent_id) ?? []), row]);

  // Replies come after their parent: reading backwards, the fate of every reply is known first.
  const kept = new Set<string>();
  for (const row of [...rows].reverse()) {
    if (row.is_visible || children.get(row.id)?.some((child) => kept.has(child.id))) kept.add(row.id);
  }

  const ordered: CommentItem[] = [];
  // A stack, not recursion: the depth of a thread is chosen by its members.
  const stack = (children.get(null) ?? []).map((row) => ({ row, depth: 0 })).reverse();
  while (stack.length > 0) {
    const { row, depth } = stack.pop()!;
    if (!kept.has(row.id)) continue;
    ordered.push({
      id: row.id,
      depth,
      body: row.is_visible ? row.body : null,
      author: row.is_visible ? toAuthor(row) : null,
      isMine: row.is_visible && row.is_mine,
      createdAt: iso(row.created_at)!,
      editedAt: row.is_visible ? iso(row.edited_at) : null,
      score: row.is_visible ? row.score : 0,
      myVote: row.is_visible ? row.my_vote : 0,
    });
    for (const child of [...(children.get(row.id) ?? [])].reverse()) stack.push({ row: child, depth: depth + 1 });
  }
  return ordered;
}

/**
 * Reads a post and its comments. A post deleted by its author stays readable, without its text, while
 * it has replies. null when there is nothing to show.
 */
export async function readPost(db: Database, viewer: string | null, id: string): Promise<{ post: PostDetail; comments: CommentItem[] } | null> {
  const found = await db.query<PostRow & { is_deleted: boolean }>(
    `SELECT ${POST_COLUMNS}, p.body AS text, p.deleted_at IS NOT NULL AS is_deleted
       FROM posts p JOIN profiles a ON a.id = p.author_id WHERE p.id = $2 AND p.hidden_at IS NULL`,
    [viewer, id]
  );
  const row = found.rows[0];
  if (!row || (row.is_deleted && row.comment_count === 0)) return null;
  const { rows } = await db.query<CommentRow>(
    `SELECT c.id::text, c.parent_id::text, c.body, c.created_at, c.edited_at, ${AUTHOR_COLUMNS}, ${voteColumns("c")},
            c.deleted_at IS NULL AND c.hidden_at IS NULL AS is_visible
       FROM comments c JOIN profiles a ON a.id = c.author_id WHERE c.post_id = $2 ORDER BY c.id`,
    [viewer, id]
  );
  const post: PostDetail = row.is_deleted
    ? { ...toPost(row), title: "Publication supprimée", body: null, author: null, isMine: false, editedAt: null }
    : { ...toPost(row), body: row.text };
  return { post, comments: orderThread(rows) };
}

/** Creates a post and returns its id. */
export async function createPost(db: Database, authorId: string, post: { title: string; body: string; subject: PostSubject | null }): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO posts (author_id, title, body, subject_code, subject_price, subject_price_date)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text`,
    [authorId, post.title, post.body, post.subject?.code ?? null, post.subject?.price ?? null, post.subject?.priceDate ?? null]
  );
  return rows[0].id;
}

/** Changes the title and text of a post of this author; false when it is not theirs or no longer visible. */
export async function editPost(db: Database, authorId: string, id: string, title: string, body: string): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE posts p SET title = $3, body = $4, edited_at = now() WHERE p.id = $1 AND p.author_id = $2 AND ${VISIBLE_POST} RETURNING p.id`,
    [id, authorId, title, body]
  );
  return rows.length > 0;
}

/** Deletes a post of this author: its text is erased, its row stays for the replies. */
export async function deletePost(db: Database, authorId: string, id: string): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE posts p SET title = $3, body = '', subject_code = NULL, subject_price = NULL, subject_price_date = NULL, deleted_at = now()
      WHERE p.id = $1 AND p.author_id = $2 AND ${VISIBLE_POST} RETURNING p.id`,
    [id, authorId, ERASED_TITLE]
  );
  return rows.length > 0;
}

/**
 * Adds a comment under a post, or under one of its comments. "missing" when the post or the parent
 * is no longer visible, "full" when the thread reached its limit.
 */
export async function createComment(
  db: Database,
  authorId: string,
  postId: string,
  parentId: string | null,
  body: string
): Promise<{ id: string } | "missing" | "full"> {
  const target = await db.query<{ total: number }>(
    `SELECT (SELECT count(*)::int FROM comments WHERE post_id = p.id) AS total FROM posts p
      WHERE p.id = $1 AND ${VISIBLE_POST}
        AND ($2::bigint IS NULL OR EXISTS (
          SELECT 1 FROM comments c WHERE c.id = $2 AND c.post_id = p.id AND c.deleted_at IS NULL AND c.hidden_at IS NULL))`,
    [postId, parentId]
  );
  if (!target.rows[0]) return "missing";
  if (target.rows[0].total >= MAX_COMMENTS) return "full";
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO comments (post_id, parent_id, author_id, body) VALUES ($1, $2, $3, $4) RETURNING id::text",
    [postId, parentId, authorId, body]
  );
  return rows[0];
}

/** Changes the text of a comment of this author; false when it is not theirs or no longer visible. */
export async function editComment(db: Database, authorId: string, id: string, body: string): Promise<boolean> {
  const { rows } = await db.query(
    "UPDATE comments SET body = $3, edited_at = now() WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL AND hidden_at IS NULL RETURNING id",
    [id, authorId, body]
  );
  return rows.length > 0;
}

/** Deletes a comment of this author: its text is erased, its row stays for the replies. */
export async function deleteComment(db: Database, authorId: string, id: string): Promise<boolean> {
  const { rows } = await db.query(
    "UPDATE comments SET body = $3, deleted_at = now() WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL AND hidden_at IS NULL RETURNING id",
    [id, authorId, ERASED_BODY]
  );
  return rows.length > 0;
}

/** Visible target of a vote; `$1` is its id, `$2` the voter. */
const VOTE_TARGETS = {
  post: `SELECT p.author_id = $2 AS is_own FROM posts p WHERE p.id = $1 AND ${VISIBLE_POST}`,
  comment: `SELECT c.author_id = $2 AS is_own FROM comments c JOIN posts p ON p.id = c.post_id
    WHERE c.id = $1 AND c.deleted_at IS NULL AND c.hidden_at IS NULL AND ${VISIBLE_POST}`,
};

/**
 * Sets the vote of a member on a post or a comment, 0 to remove it, and returns the new score.
 * "missing" when the target is no longer visible, "own" when the member wrote it.
 */
export async function castVote(
  db: Database,
  voterId: string,
  target: keyof typeof VOTE_TARGETS,
  id: string,
  value: VoteValue
): Promise<number | "missing" | "own"> {
  const found = await db.query<{ is_own: boolean }>(VOTE_TARGETS[target], [id, voterId]);
  if (!found.rows[0]) return "missing";
  if (found.rows[0].is_own) return "own";
  const column = `${target}_id`;
  if (value === 0) await db.query(`DELETE FROM votes WHERE ${column} = $1 AND voter_id = $2`, [id, voterId]);
  else {
    await db.query(
      `INSERT INTO votes (${column}, voter_id, value) VALUES ($1, $2, $3)
       ON CONFLICT (${column}, voter_id) DO UPDATE SET value = EXCLUDED.value`,
      [id, voterId, value]
    );
  }
  const { rows } = await db.query<{ score: number }>(`SELECT coalesce(sum(value), 0)::int AS score FROM votes WHERE ${column} = $1`, [id]);
  return rows[0].score;
}
