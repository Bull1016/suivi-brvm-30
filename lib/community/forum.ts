import { checkRateLimit, type RateLimitProfile } from "../brvm/http.js";
import type { RouteResult } from "../brvm/routes.js";
import { getState } from "../brvm/store.js";
import type { FeedSort, MarketIndexCode, PostSubject, ReportReason, VoteValue } from "../brvm/types.js";
import { getCommunity } from "./auth.js";
import type { Database } from "./db.js";
import { sendReportAlert } from "./email.js";
import {
  addReport,
  banMember,
  dismissReports,
  hideMessage,
  readModeration,
  restoreMessage,
  unbanMember,
  type ModerationTarget,
} from "./moderation.js";
import { castVote, FEED_PAGE_SIZE, createComment, createPost, deleteComment, deletePost, editComment, editPost, listPosts, readPost } from "./posts.js";
import { ensureProfile } from "./profiles.js";
import type { SessionUser } from "./session.js";

const TITLE_MIN = 5;
const TITLE_MAX = 200;
const POST_MAX = 10_000;
const COMMENT_MAX = 5_000;

/** Database ids: positive integers that fit a bigint. */
const ID_PATTERN = /^[1-9]\d{0,17}$/;
const SUBJECT_PATTERN = /^[A-Z0-9]{2,8}$/;

/** Reasons a member can give, as the database accepts them, and how the operator alert names them. */
const REPORT_REASONS: Readonly<Record<ReportReason, string>> = {
  spam: "publicité ou arnaque",
  abuse: "insulte, menace ou harcèlement",
  misinformation: "fausse information ou manipulation de cours",
  personal_data: "données personnelles",
  other: "autre motif",
};
const REPORT_DETAILS_MAX = 1_000;

/** Indices a post can be about, besides the stocks of the BRVM 30. */
const INDEX_CODES: readonly MarketIndexCode[] = ["BRVM30", "BRVMC", "BRVMPR"];

/** Control characters except tab and newline, and the marks that reverse the reading direction of the page. */
const UNSAFE_CHARACTERS = /(?![\n\t])\p{Cc}|[\u202A-\u202E\u2066-\u2069]/gu;

/** Builds a failure response. */
function failure(status: number, message: string): RouteResult {
  return { status, body: { success: false, message } };
}

const NOT_AVAILABLE = "L'espace Communauté n'est pas disponible pour le moment.";
const POST_NOT_FOUND = "Publication introuvable.";
const COMMENT_NOT_FOUND = "Commentaire introuvable.";

/** Reads a text of a JSON body, cleaned and trimmed; "" when absent or not a string. */
function textField(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === "string" ? value.replaceAll("\r\n", "\n").replace(UNSAFE_CHARACTERS, "").trim() : "";
}

/** Reads the title and text of a post, or explains what is wrong. */
function postFields(body: unknown): { title: string; text: string } | string {
  const title = textField(body, "title").replace(/\s+/g, " ");
  const text = textField(body, "body");
  // Counted in characters, as the database does, not in UTF-16 units.
  const length = [...title].length;
  if (length < TITLE_MIN || length > TITLE_MAX) return `Le titre doit compter entre ${TITLE_MIN} et ${TITLE_MAX} caractères.`;
  if ([...text].length > POST_MAX) return "Le texte ne doit pas dépasser 10 000 caractères.";
  return { title, text };
}

/** Reads the text of a comment, or explains what is wrong. */
function commentText(body: unknown): { text: string } | string {
  const text = textField(body, "body");
  if (!text) return "Écrivez votre commentaire.";
  return [...text].length > COMMENT_MAX ? "Le commentaire ne doit pas dépasser 5 000 caractères." : { text };
}

/**
 * Finds the subject of a post with its last known price, which stays attached to the post. The price
 * is left out when its session is unknown. null when the code is not followed by the site.
 */
async function findSubject(code: string): Promise<PostSubject | null> {
  const state = await getState();
  if (INDEX_CODES.some((known) => known === code)) {
    const index = state.indices?.find((i) => i.code === code);
    return { code, price: index?.value ?? null, priceDate: index?.date ?? null };
  }
  const stock = state.stocks.find((s) => s.symbol === code);
  if (!stock) return null;
  const isDated = Boolean(stock.currentPrice && state.sessionDate);
  return { code, price: isDated ? stock.currentPrice : null, priceDate: isDated ? state.sessionDate! : null };
}

/**
 * Runs a write for a member, counted against the limit of the account. A banned member is refused, except
 * to delete (`limit` null): everyone keeps the right to erase what they wrote.
 */
async function asWriter(
  user: SessionUser,
  limit: RateLimitProfile | null,
  write: (db: Database, authorId: string) => Promise<RouteResult>
): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return failure(503, NOT_AVAILABLE);
  await ensureProfile(community.db, user.id);
  const { rows } = await community.db.query<{ id: string; is_banned: boolean }>(
    "SELECT id, banned_at IS NOT NULL AS is_banned FROM profiles WHERE user_id = $1",
    [user.id]
  );
  if (!rows[0] || (rows[0].is_banned && limit)) return failure(403, "Votre compte ne peut plus participer.");
  if (limit && !(await checkRateLimit(limit, user.id))) return failure(429, "Vous allez trop vite. Réessayez un peu plus tard.");
  return write(community.db, rows[0].id);
}

/** Answer of an edit or a deletion. */
function changed(done: boolean, notFound: string): RouteResult {
  return done ? { status: 200, body: { success: true } } : failure(404, notFound);
}

/** Returns one page of the feed. */
export async function feed(user: SessionUser | undefined, query: Record<string, string>): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return failure(503, NOT_AVAILABLE);
  const subject = (query.subject ?? "").toUpperCase();
  const cursor = query.cursor ?? "";
  const sort = (query.sort || "recent") as FeedSort;
  const limit = query.limit ? Number(query.limit) : FEED_PAGE_SIZE;
  if (!["recent", "popular"].includes(sort) || !Number.isInteger(limit) || limit < 1 || limit > FEED_PAGE_SIZE) return failure(400, "Filtre invalide.");
  if ((subject && !SUBJECT_PATTERN.test(subject)) || (cursor && !ID_PATTERN.test(cursor))) return failure(400, "Filtre invalide.");
  const page = await listPosts(community.db, user?.id ?? null, { subject: subject || null, cursor: cursor || null, sort, limit });
  return { status: 200, body: { success: true, ...page } };
}

/** Returns a post and its comments. */
export async function postPage(user: SessionUser | undefined, id: string): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return failure(503, NOT_AVAILABLE);
  const page = ID_PATTERN.test(id) ? await readPost(community.db, user?.id ?? null, id) : null;
  return page ? { status: 200, body: { success: true, ...page } } : failure(404, POST_NOT_FOUND);
}

/** Publishes a post. */
export async function publishPost(user: SessionUser, body: unknown): Promise<RouteResult> {
  const fields = postFields(body);
  if (typeof fields === "string") return failure(400, fields);
  const code = textField(body, "subject").toUpperCase();
  const subject = code ? await findSubject(code) : null;
  if (code && !subject) return failure(400, "Ce titre ne fait pas partie des valeurs suivies.");
  return asWriter(user, "publish", async (db, authorId) => ({
    status: 201,
    body: { success: true, id: await createPost(db, authorId, { title: fields.title, body: fields.text, subject }) },
  }));
}

/** Edits a post of the member. Its subject stays: the price attached to it belongs to the day it was written. */
export async function updatePost(user: SessionUser, id: string, body: unknown): Promise<RouteResult> {
  const fields = postFields(body);
  if (typeof fields === "string") return failure(400, fields);
  if (!ID_PATTERN.test(id)) return failure(404, POST_NOT_FOUND);
  return asWriter(user, "comment", async (db, authorId) => changed(await editPost(db, authorId, id, fields.title, fields.text), POST_NOT_FOUND));
}

/** Deletes a post of the member. */
export async function removePost(user: SessionUser, id: string): Promise<RouteResult> {
  if (!ID_PATTERN.test(id)) return failure(404, POST_NOT_FOUND);
  return asWriter(user, null, async (db, authorId) => changed(await deletePost(db, authorId, id), POST_NOT_FOUND));
}

/** Adds a comment to a post, or a reply to one of its comments (`parentId`). */
export async function publishComment(user: SessionUser, postId: string, body: unknown): Promise<RouteResult> {
  const fields = commentText(body);
  if (typeof fields === "string") return failure(400, fields);
  const parentId = textField(body, "parentId");
  if (!ID_PATTERN.test(postId) || (parentId && !ID_PATTERN.test(parentId))) return failure(404, POST_NOT_FOUND);
  return asWriter(user, "comment", async (db, authorId) => {
    const result = await createComment(db, authorId, postId, parentId || null, fields.text);
    if (result === "missing") return failure(404, "Cette publication ou ce commentaire n'est plus disponible.");
    if (result === "full") return failure(409, "Cette discussion a atteint sa taille maximale.");
    return { status: 201, body: { success: true, id: result.id } };
  });
}

/** Edits a comment of the member. */
export async function updateComment(user: SessionUser, id: string, body: unknown): Promise<RouteResult> {
  const fields = commentText(body);
  if (typeof fields === "string") return failure(400, fields);
  if (!ID_PATTERN.test(id)) return failure(404, COMMENT_NOT_FOUND);
  return asWriter(user, "comment", async (db, authorId) => changed(await editComment(db, authorId, id, fields.text), COMMENT_NOT_FOUND));
}

/** Deletes a comment of the member. */
export async function removeComment(user: SessionUser, id: string): Promise<RouteResult> {
  if (!ID_PATTERN.test(id)) return failure(404, COMMENT_NOT_FOUND);
  return asWriter(user, null, async (db, authorId) => changed(await deleteComment(db, authorId, id), COMMENT_NOT_FOUND));
}

/** Sets, changes or removes (0) the vote of the member on a post or a comment of someone else. */
export async function vote(user: SessionUser, target: "post" | "comment", id: string, body: unknown): Promise<RouteResult> {
  const value = (body as { value?: unknown } | null | undefined)?.value;
  if (value !== 1 && value !== -1 && value !== 0) return failure(400, "Vote invalide.");
  const notFound = target === "post" ? POST_NOT_FOUND : COMMENT_NOT_FOUND;
  if (!ID_PATTERN.test(id)) return failure(404, notFound);
  return asWriter(user, "vote", async (db, voterId) => {
    const score = await castVote(db, voterId, target, id, value as VoteValue);
    if (score === "missing") return failure(404, notFound);
    if (score === "own") return failure(403, "Vous ne pouvez pas voter pour votre propre message.");
    return { status: 200, body: { success: true, score, myVote: value } };
  });
}

/** Alerts the operator by e-mail when an address is set. A failure is only logged: the report itself is saved. */
async function alertOperator(target: ModerationTarget, reason: ReportReason): Promise<void> {
  const community = await getCommunity();
  if (!community?.config.moderationEmail || !community.config.email) return;
  try {
    // One counter for everyone: a wave of reports must not flood the mailbox.
    if (!(await checkRateLimit("reportAlert", "operator"))) return;
    const what = `Une ${target === "post" ? "publication" : "réponse"} a été signalée. Motif : ${REPORT_REASONS[reason]}.`;
    await sendReportAlert(community.config.email, community.config.moderationEmail, what, community.config.baseUrl);
  } catch (error) {
    console.error("Report alert not sent:", error);
  }
}

/** Reports a post or a comment of someone else to the operators. Reporting it again changes nothing. */
export async function report(user: SessionUser, target: ModerationTarget, id: string, body: unknown): Promise<RouteResult> {
  const reason = (Object.keys(REPORT_REASONS) as ReportReason[]).find((known) => known === textField(body, "reason"));
  const details = textField(body, "details");
  if (!reason) return failure(400, "Choisissez un motif.");
  if ([...details].length > REPORT_DETAILS_MAX) return failure(400, "Les précisions ne doivent pas dépasser 1 000 caractères.");
  const notFound = target === "post" ? POST_NOT_FOUND : COMMENT_NOT_FOUND;
  if (!ID_PATTERN.test(id)) return failure(404, notFound);
  return asWriter(user, "report", async (db, reporterId) => {
    const result = await addReport(db, reporterId, target, id, reason, details || null);
    if (result === "missing") return failure(404, notFound);
    if (result === "own") return failure(403, "Vous pouvez modifier ou supprimer votre propre message.");
    if (result === "first") await alertOperator(target, reason);
    return { status: 200, body: { success: true } };
  });
}

/** Returns the moderation lists to an operator. */
export async function moderationLists(): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return failure(503, NOT_AVAILABLE);
  return { status: 200, body: { success: true, ...(await readModeration(community.db)) } };
}

/**
 * Applies an operator decision, then returns the lists again: "hide", "restore" or "dismiss" a message
 * (`target`, `id`), "ban" (`hideAll` to hide everything written) or "unban" a member (`handle`).
 */
export async function moderate(body: unknown): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return failure(503, NOT_AVAILABLE);
  const { db } = community;
  const action = textField(body, "action");
  let isDone: boolean;
  if (action === "ban" || action === "unban") {
    const handle = textField(body, "handle");
    if (!handle) return failure(400, "Pseudo manquant.");
    isDone = action === "ban" ? await banMember(db, handle, (body as { hideAll?: unknown }).hideAll === true) : await unbanMember(db, handle);
  } else {
    const apply = action === "hide" ? hideMessage : action === "restore" ? restoreMessage : action === "dismiss" ? dismissReports : null;
    const target = textField(body, "target");
    const id = textField(body, "id");
    if (!apply || (target !== "post" && target !== "comment") || !ID_PATTERN.test(id)) return failure(400, "Action invalide.");
    isDone = await apply(db, target, id);
  }
  return isDone ? moderationLists() : failure(404, "Rien à modifier : la liste a peut-être changé. Actualisez-la.");
}
