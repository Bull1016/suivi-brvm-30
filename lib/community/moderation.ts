import type { ModerationItem, ModerationState, ReportReason } from "../brvm/types.js";
import type { Database } from "./db.js";

/** Items returned in each list of the operator page. */
export const MODERATION_PAGE_SIZE = 50;

/** Characters of a message shown to the operator. */
const TEXT_LENGTH = 2_000;

/** What can be reported or hidden. */
export type ModerationTarget = "post" | "comment";

const TABLES = { post: "posts", comment: "comments" } as const;

/** Posts and comments under the same columns. A message erased by its author has nothing left to moderate. */
const MESSAGES = `(SELECT 'post' AS target, id, id AS post_id, title, body, author_id, created_at, hidden_at FROM posts WHERE deleted_at IS NULL
  UNION ALL SELECT 'comment', id, post_id, NULL, body, author_id, created_at, hidden_at FROM comments WHERE deleted_at IS NULL)`;

const ITEM_COLUMNS = `m.target, m.id::text, m.post_id::text, m.title, left(m.body, ${TEXT_LENGTH}) AS text, m.created_at,
  m.hidden_at IS NOT NULL AS is_hidden, a.handle, a.banned_at IS NOT NULL AS is_banned, a.user_id IS NULL AS is_gone`;

type ItemRow = {
  target: ModerationTarget;
  id: string;
  post_id: string;
  title: string | null;
  text: string;
  created_at: Date | string;
  is_hidden: boolean;
  handle: string;
  is_banned: boolean;
  is_gone: boolean;
  reports?: ModerationItem["reports"];
};

function toItem(row: ItemRow): ModerationItem {
  return {
    target: row.target,
    id: row.id,
    postId: row.post_id,
    title: row.title,
    text: row.text,
    createdAt: new Date(row.created_at).toISOString(),
    isHidden: row.is_hidden,
    author: { handle: row.handle, isBanned: row.is_banned, isGone: row.is_gone },
    reports: row.reports ?? [],
  };
}

/**
 * Reads what an operator has to look at: messages with open reports, the oldest report first, then the
 * hidden messages and the banned members, latest first. Who sent a report is never returned.
 */
export async function readModeration(db: Database): Promise<ModerationState> {
  const reported = await db.query<ItemRow & { total: number }>(
    `SELECT ${ITEM_COLUMNS}, r.reports, count(*) OVER ()::int AS total
       FROM (SELECT post_id, comment_id, min(created_at) AS first_at,
                    json_agg(json_build_object('reason', reason, 'details', details) ORDER BY created_at) AS reports
               FROM reports WHERE resolved_at IS NULL GROUP BY post_id, comment_id) r
       JOIN ${MESSAGES} m ON (m.target = 'post' AND m.id = r.post_id) OR (m.target = 'comment' AND m.id = r.comment_id)
       JOIN profiles a ON a.id = m.author_id
      ORDER BY r.first_at, m.id LIMIT ${MODERATION_PAGE_SIZE}`
  );
  const hidden = await db.query<ItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM ${MESSAGES} m JOIN profiles a ON a.id = m.author_id
      WHERE m.hidden_at IS NOT NULL ORDER BY m.hidden_at DESC, m.id DESC LIMIT ${MODERATION_PAGE_SIZE}`
  );
  const banned = await db.query<{ handle: string }>(
    `SELECT handle FROM profiles WHERE banned_at IS NOT NULL ORDER BY banned_at DESC, handle LIMIT ${MODERATION_PAGE_SIZE}`
  );
  return {
    reported: reported.rows.map(toItem),
    reportedTotal: reported.rows[0]?.total ?? 0,
    hidden: hidden.rows.map(toItem),
    banned: banned.rows.map((row) => row.handle),
  };
}

/**
 * Adds the report of a member, once per message. "first" when no other one was waiting on that message,
 * "missing" when the message is no longer visible, "own" when the member wrote it.
 */
export async function addReport(
  db: Database,
  reporterId: string,
  target: ModerationTarget,
  id: string,
  reason: ReportReason,
  details: string | null
): Promise<"first" | "added" | "missing" | "own"> {
  const found = await db.query<{ is_own: boolean }>(
    `SELECT author_id = $2 AS is_own FROM ${TABLES[target]} WHERE id = $1 AND deleted_at IS NULL AND hidden_at IS NULL`,
    [id, reporterId]
  );
  if (!found.rows[0]) return "missing";
  if (found.rows[0].is_own) return "own";
  const { rows } = await db.query<{ is_first: boolean }>(
    `INSERT INTO reports (${target}_id, reporter_id, reason, details) VALUES ($1, $2, $3, $4) ON CONFLICT (${target}_id, reporter_id) DO NOTHING
     RETURNING NOT EXISTS (SELECT 1 FROM reports r WHERE r.${target}_id = $1 AND r.resolved_at IS NULL) AS is_first`,
    [id, reporterId, reason, details]
  );
  return rows[0]?.is_first ? "first" : "added";
}

/** Hides a message from everyone, its author included, and closes its reports. false when there is no such message. */
export async function hideMessage(db: Database, target: ModerationTarget, id: string): Promise<boolean> {
  const { rows } = await db.query(
    `WITH closed AS (UPDATE reports SET resolved_at = now(), resolution = 'hidden' WHERE ${target}_id = $1 AND resolved_at IS NULL)
     UPDATE ${TABLES[target]} SET hidden_at = coalesce(hidden_at, now()) WHERE id = $1 RETURNING id`,
    [id]
  );
  return rows.length > 0;
}

/** Shows a hidden message again. */
export async function restoreMessage(db: Database, target: ModerationTarget, id: string): Promise<boolean> {
  const { rows } = await db.query(`UPDATE ${TABLES[target]} SET hidden_at = NULL WHERE id = $1 AND hidden_at IS NOT NULL RETURNING id`, [id]);
  return rows.length > 0;
}

/** Closes the open reports of a message, which stays visible. */
export async function dismissReports(db: Database, target: ModerationTarget, id: string): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE reports SET resolved_at = now(), resolution = 'dismissed' WHERE ${target}_id = $1 AND resolved_at IS NULL RETURNING id`,
    [id]
  );
  return rows.length > 0;
}

/** Stops a member from writing, voting and reporting; with `hideAll`, also hides everything they wrote. In one statement: all or nothing. */
export async function banMember(db: Database, handle: string, hideAll: boolean): Promise<boolean> {
  const { rows } = await db.query(
    `WITH member AS (UPDATE profiles SET banned_at = coalesce(banned_at, now()) WHERE lower(handle) = lower($1) RETURNING id),
     hidden_posts AS (UPDATE posts SET hidden_at = now() WHERE $2 AND author_id IN (SELECT id FROM member) AND hidden_at IS NULL RETURNING id),
     hidden_comments AS (UPDATE comments SET hidden_at = now() WHERE $2 AND author_id IN (SELECT id FROM member) AND hidden_at IS NULL RETURNING id),
     closed AS (UPDATE reports SET resolved_at = now(), resolution = 'hidden' WHERE resolved_at IS NULL
       AND (post_id IN (SELECT id FROM hidden_posts) OR comment_id IN (SELECT id FROM hidden_comments)))
     SELECT id FROM member`,
    [handle, hideAll]
  );
  return rows.length > 0;
}

/** Lets a banned member take part again; their hidden messages stay hidden. */
export async function unbanMember(db: Database, handle: string): Promise<boolean> {
  const { rows } = await db.query("UPDATE profiles SET banned_at = NULL, banned_email_hash = NULL WHERE lower(handle) = lower($1) AND banned_at IS NOT NULL RETURNING id", [handle]);
  return rows.length > 0;
}
