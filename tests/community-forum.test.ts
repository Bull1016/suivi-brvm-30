// @vitest-environment node
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toVercelGroupHandler, type AdapterRequest } from "../lib/brvm/adapters";
import type { CommentItem, FeedResponse, ModerationResponse, PostResponse } from "../lib/brvm/types";
import { FEED_PAGE_SIZE, orderThread } from "../lib/community/posts";
import { deleteAccount } from "../lib/community/profiles";

const MIGRATIONS = path.join(__dirname, "..", "db", "migrations");
const SITE = "https://suivi.example";
const state = vi.hoisted(() => ({ pool: null as unknown, market: {} as Record<string, unknown> }));
vi.mock("../lib/community/db", () => ({ getPool: async () => state.pool }));
vi.mock("../lib/brvm/store", async (original) => ({ ...(await original<object>()), getState: async () => state.market }));
// Sign-in has its own tests: here the cookie names the member.
vi.mock("../lib/community/session", async (original) => ({
  ...(await original<object>()),
  getSessionUser: async (headers: { cookie?: string }) => (headers.cookie ? { id: headers.cookie } : null),
}));

const handler = toVercelGroupHandler("/api/community/forum");
let db: PGlite;
let members = 0;

/** Creates an account and returns its id; a new one per use, as the limits are kept in memory. */
async function member(): Promise<string> {
  const id = `user-${++members}`;
  await db.query(`INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, 'Membre', $2, true)`, [id, `${id}@test.invalid`]);
  return id;
}

/** Calls one forum route as a member, or signed out (null). */
async function call(user: string | null, method: "GET" | "POST", resource: string, query: Record<string, string> = {}, body: unknown = {}, origin = SITE) {
  const reply = { status: 0, body: {} as Record<string, unknown>, headers: {} as Record<string, unknown> };
  const res = {
    status: (code: number) => ((reply.status = code), res),
    json: (value: unknown) => (reply.body = value as Record<string, unknown>),
    setHeader: (name: string, value: string | string[]) => (reply.headers[name.toLowerCase()] = value),
  };
  const headers: AdapterRequest["headers"] = { host: "suivi.example", "x-vercel-forwarded-for": "203.0.113.1" };
  if (user) headers.cookie = user;
  if (method === "POST") headers.origin = origin;
  await handler({ method, headers, body, query: { resource, ...query } }, res);
  return reply;
}

const publish = async (user: string, fields: object = {}) => {
  const reply = await call(user, "POST", "posts", {}, { title: "Un titre correct", body: "Texte", ...fields });
  expect(reply.status).toBe(201);
  return reply.body.id as string;
};
const comment = async (user: string, id: string, body: string, parentId?: string) => {
  const reply = await call(user, "POST", "post-comments", { id }, { body, parentId });
  expect(reply.status).toBe(201);
  return reply.body.id as string;
};
const page = async (id: string, user: string | null = null) => (await call(user, "GET", "post", { id })).body as unknown as PostResponse;
const feed = async (query: Record<string, string> = {}, user: string | null = null) => (await call(user, "GET", "posts", query)).body as unknown as FeedResponse;
const outline = (comments: CommentItem[]) => comments.map((c) => `${"-".repeat(c.depth)}${c.body}`);

beforeAll(async () => {
  db = await PGlite.create();
  for (const file of fs.readdirSync(MIGRATIONS).sort()) await db.exec(fs.readFileSync(path.join(MIGRATIONS, file), "utf-8"));
  const query = (text: string, values?: unknown[]) => db.query(text, values);
  state.pool = { query, connect: async () => ({ query, release: () => undefined }) };
}, 30_000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`TRUNCATE "user", profiles, posts, comments CASCADE`);
  state.market = {
    sessionDate: "2026-12-24",
    stocks: [{ symbol: "SNTS", currentPrice: 25000 }, { symbol: "BOAB", currentPrice: null }],
    indices: [{ code: "BRVMC", value: 330.5, variation: 0, date: "2026-12-23" }],
  };
  for (const name of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"]) vi.stubEnv(name, "");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret-0123456789-abcdefghij");
  vi.stubEnv("BETTER_AUTH_URL", SITE);
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Access", () => {
  it("answers 503 while the community is not configured", async () => {
    vi.stubEnv("DATABASE_URL", "");
    expect((await call(null, "GET", "posts")).status).toBe(503);
    expect((await call(null, "GET", "post", { id: "1" })).status).toBe(503);
    expect((await call("someone", "POST", "posts", {}, { title: "Un titre correct" })).status).toBe(503);
  });

  it("lets anyone read, and only members write from this site", async () => {
    const id = await publish(await member());
    expect((await page(id)).post.title).toBe("Un titre correct");
    const writes: [string, Record<string, string>][] = [
      ["posts", {}], ["post", { id }], ["post-delete", { id }], ["post-comments", { id }], ["comment", { id }], ["comment-delete", { id }],
      ["post-vote", { id }], ["comment-vote", { id }], ["post-report", { id }], ["comment-report", { id }],
    ];
    const other = await member();
    for (const [resource, query] of writes) {
      expect((await call(null, "POST", resource, query, { title: "Un titre correct", body: "x" })).status, resource).toBe(401);
      expect((await call(other, "POST", resource, query, { title: "Un titre correct", body: "x" }, "https://evil.example")).status, resource).toBe(403);
    }
    expect((await page(id)).comments).toEqual([]);
  });

  it("refuses a banned member, who can still erase what they wrote", async () => {
    const user = await member();
    const id = await publish(user);
    await db.query("UPDATE profiles SET banned_at = now() WHERE user_id = $1", [user]);
    expect((await call(user, "POST", "posts", {}, { title: "Un titre correct" })).status).toBe(403);
    expect((await call(user, "POST", "post-comments", { id }, { body: "x" })).status).toBe(403);
    expect((await call(user, "POST", "post-vote", { id }, { value: 1 })).status).toBe(403);
    expect((await call(user, "POST", "post-report", { id }, { reason: "spam" })).status).toBe(403);
    expect((await call(user, "POST", "post-delete", { id })).status).toBe(200);
  });
});

describe("Posts", () => {
  it("shows the anonymous author, never the account", async () => {
    const user = await member();
    const id = await publish(user, { title: "  Résultats \n annuels ", body: "Bonjour\u0000\u202E\r\n**monde**" });
    const reply = await call(user, "GET", "post", { id });
    expect(reply.headers["cache-control"]).toBe("no-store");
    const { post } = reply.body as unknown as PostResponse;
    expect(post).toMatchObject({ title: "Résultats annuels", body: "Bonjour\n**monde**", isMine: true, subject: null, editedAt: null, commentCount: 0 });
    expect(post.author).toEqual({ handle: expect.any(String), avatarSeed: expect.any(String) });
    expect(JSON.stringify(reply.body)).not.toContain(user);
    expect((await page(id)).post.isMine).toBe(false);
  });

  it("keeps the price of the day, or none when it is unknown", async () => {
    const user = await member();
    const subjects = [];
    for (const subject of ["snts", "BOAB", "BRVMC", "BRVMPR"]) subjects.push((await page(await publish(user, { subject }))).post.subject);
    expect(subjects).toEqual([
      { code: "SNTS", price: 25000, priceDate: "2026-12-24" },
      { code: "BOAB", price: null, priceDate: null },
      { code: "BRVMC", price: 330.5, priceDate: "2026-12-23" },
      { code: "BRVMPR", price: null, priceDate: null },
    ]);
    state.market = { ...state.market, sessionDate: null };
    expect((await page(await publish(user, { subject: "SNTS" }))).post.subject).toEqual({ code: "SNTS", price: null, priceDate: null });
    expect((await call(user, "POST", "posts", {}, { title: "Un titre correct", subject: "AAPL" })).status).toBe(400);
  });

  it("checks the lengths in characters", async () => {
    const user = await member();
    const status = async (fields: object) => (await call(user, "POST", "posts", {}, fields)).status;
    expect(await status({ title: "abcd" })).toBe(400);
    expect(await status({ title: "a".repeat(201) })).toBe(400);
    expect(await status({ title: 12345 })).toBe(400);
    expect(await status({ title: "Un titre correct", body: "a".repeat(10_001) })).toBe(400);
    expect(await status({ title: "📈".repeat(200), body: "a".repeat(10_000) })).toBe(201);
  });

  it("pages the feed without gap or repeat, and filters it", async () => {
    const user = await member();
    const total = FEED_PAGE_SIZE + 3;
    await publish(user, { subject: "SNTS" });
    // Same date for all: the order then rests on the id.
    await db.query(
      `INSERT INTO posts (author_id, title, created_at) SELECT author_id, 'Titre ' || n, created_at FROM posts, generate_series(2, ${total}) n`
    );
    const first = await feed();
    const second = await feed({ cursor: first.nextCursor! });
    expect(first.posts).toHaveLength(FEED_PAGE_SIZE);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.posts, ...second.posts].map((p) => p.id)).size).toBe(total);
    expect((await feed({ subject: "snts" })).posts).toHaveLength(1);
    expect((await feed({ subject: "BOAB" })).posts).toEqual([]);
    const malformed: Record<string, string>[] = [{ cursor: "1 OR 1=1" }, { subject: "a'b" }];
    for (const query of malformed) expect((await call(null, "GET", "posts", query)).status).toBe(400);
  });

  it("is edited and deleted by its author only", async () => {
    const [author, other] = [await member(), await member()];
    const id = await publish(author, { subject: "SNTS" });
    const edit = { title: "Un nouveau titre", body: "Corrigé" };
    expect((await call(other, "POST", "post", { id }, edit)).status).toBe(404);
    expect((await call(other, "POST", "post-delete", { id })).status).toBe(404);
    expect((await call(author, "POST", "post", { id }, edit)).status).toBe(200);
    expect((await page(id)).post).toMatchObject({ ...edit, editedAt: expect.any(String), subject: { code: "SNTS" } });

    await comment(other, id, "Réponse");
    expect((await call(author, "POST", "post-delete", { id })).status).toBe(200);
    expect((await feed()).posts).toEqual([]);
    const deleted = await page(id, author);
    expect(deleted.post).toMatchObject({ title: "Publication supprimée", body: null, author: null, isMine: false, subject: null });
    expect(outline(deleted.comments)).toEqual(["Réponse"]);
    expect(JSON.stringify((await db.query("SELECT * FROM posts")).rows)).not.toMatch(/Corrigé|nouveau titre/);
    expect((await call(author, "POST", "post", { id }, edit)).status).toBe(404);
    expect((await call(other, "POST", "post-comments", { id }, { body: "Trop tard" })).status).toBe(404);
  });

  it("is not found once deleted without reply, hidden, or with a malformed id", async () => {
    const user = await member();
    const [deleted, hidden] = [await publish(user), await publish(user)];
    await call(user, "POST", "post-delete", { id: deleted });
    await db.query("UPDATE posts SET hidden_at = now() WHERE id = $1", [hidden]);
    for (const id of [deleted, hidden, "abc", "0", "9".repeat(30)]) expect((await call(user, "GET", "post", { id })).status, id).toBe(404);
  });

  it("stays without author once the account is deleted", async () => {
    const user = await member();
    const id = await publish(user);
    await deleteAccount(state.pool as Parameters<typeof deleteAccount>[0], user, "test-only-secret");
    expect((await page(id)).post).toMatchObject({ author: null, body: "Texte" });
  });

  it("limits the posts of one member, not those of the others", async () => {
    const user = await member();
    for (let i = 0; i < 10; i++) await publish(user);
    expect((await call(user, "POST", "posts", {}, { title: "Un titre correct" })).status).toBe(429);
    await publish(await member());
  });
});

describe("Votes", () => {
  const vote = (user: string, resource: "post-vote" | "comment-vote", id: string, value: unknown) => call(user, "POST", resource, { id }, { value });

  it("counts one vote per member, changed or removed at will", async () => {
    const [author, a, b] = [await member(), await member(), await member()];
    const id = await publish(author);
    expect((await vote(a, "post-vote", id, 1)).body).toEqual({ success: true, score: 1, myVote: 1 });
    expect((await vote(a, "post-vote", id, 1)).body).toMatchObject({ score: 1 });
    expect((await vote(b, "post-vote", id, 1)).body).toMatchObject({ score: 2 });
    expect((await vote(a, "post-vote", id, -1)).body).toEqual({ success: true, score: 0, myVote: -1 });
    expect((await page(id, a)).post).toMatchObject({ score: 0, myVote: -1 });
    expect((await feed({}, b)).posts[0]).toMatchObject({ score: 0, myVote: 1 });
    expect((await feed()).posts[0]).toMatchObject({ score: 0, myVote: 0 });
    expect((await vote(a, "post-vote", id, 0)).body).toEqual({ success: true, score: 1, myVote: 0 });

    const reply = await comment(author, id, "Réponse");
    expect((await vote(b, "comment-vote", reply, -1)).body).toEqual({ success: true, score: -1, myVote: -1 });
    expect((await page(id, b)).comments[0]).toMatchObject({ score: -1, myVote: -1 });
    expect((await page(id, b)).post.score).toBe(1);
  });

  it("refuses the author, an invalid value and a message no longer visible", async () => {
    const [author, other] = [await member(), await member()];
    const id = await publish(author);
    const reply = await comment(author, id, "Réponse");
    expect((await vote(author, "post-vote", id, 1)).status).toBe(403);
    expect((await vote(author, "comment-vote", reply, 1)).status).toBe(403);
    for (const value of [2, "1", null, 0.5, undefined]) expect((await vote(other, "post-vote", id, value)).status).toBe(400);
    expect((await vote(other, "post-vote", "999", 1)).status).toBe(404);
    await call(author, "POST", "post-delete", { id });
    expect((await vote(other, "post-vote", id, 1)).status).toBe(404);
    expect((await vote(other, "comment-vote", reply, 1)).status).toBe(404);
  });

  it("ranks by votes, with an advantage to recent posts, page after page", async () => {
    const author = await member();
    const ids: Record<string, string> = {};
    for (const name of ["liked", "fresh", "disliked", "old"]) ids[name] = await publish(author);
    const votes = async (id: string, count: number, value: number) => {
      for (let i = 0; i < count; i++) await vote(await member(), "post-vote", id, value);
    };
    await db.exec("UPDATE posts SET created_at = '2026-12-28T12:00:00Z'");
    // Ten votes make up for two days, not for three.
    await db.query("UPDATE posts SET created_at = '2026-12-25T12:00:00Z' WHERE id = $1", [ids.old]);
    await votes(ids.old, 10, 1);
    // A single vote is enough to move a post among those of the same date.
    await votes(ids.liked, 1, 1);
    await votes(ids.disliked, 1, -1);
    const expected = [ids.liked, ids.fresh, ids.disliked, ids.old];
    expect((await feed({ sort: "popular" })).posts.map((p) => p.id)).toEqual(expected);

    const read: string[] = [];
    let cursor: string | null = null;
    do {
      const next: FeedResponse = await feed({ sort: "popular", limit: "1", ...(cursor && { cursor }) });
      read.push(...next.posts.map((p) => p.id));
      cursor = next.nextCursor;
    } while (cursor);
    expect(read).toEqual(expected);
    const malformed: Record<string, string>[] = [{ sort: "id; DROP" }, { limit: "0" }, { limit: "21" }, { limit: "x" }];
    for (const query of malformed) expect((await call(null, "GET", "posts", query)).status).toBe(400);
  });
});

describe("Report alerts", () => {
  const sent = vi.fn<typeof fetch>();
  const report = async (id: string, resource = "post-report") =>
    expect((await call(await member(), "POST", resource, { id }, { reason: "spam", details: "https://piege.example" })).status).toBe(200);

  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("AUTH_EMAIL_FROM", "Suivi <connexion@test.invalid>");
    vi.stubEnv("MODERATION_EMAIL", "moderation@test.invalid");
    sent.mockReset().mockImplementation(async () => Response.json({ id: "mail" }));
    vi.stubGlobal("fetch", sent);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends one e-mail per message waiting, without any member text", async () => {
    const id = await publish(await member(), { title: "Titre du membre" });
    await report(id);
    await report(id);
    expect(sent).toHaveBeenCalledTimes(1);
    const mail = JSON.parse(String(sent.mock.calls[0][1]?.body));
    expect(mail.to).toEqual(["moderation@test.invalid"]);
    expect(mail.text).toContain("Une publication a été signalée. Motif : publicité ou arnaque.");
    expect(mail.text).toContain(`${SITE}/admin`);
    expect(JSON.stringify(mail)).not.toMatch(/Titre du membre|piege/);
    // Once handled, a new report alerts again.
    await db.query("UPDATE reports SET resolved_at = now(), resolution = 'dismissed'");
    await report(id);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it("saves the report without an address, or when the e-mail fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const id = await publish(await member());
    vi.stubEnv("MODERATION_EMAIL", "");
    await report(id);
    expect(sent).not.toHaveBeenCalled();
    vi.stubEnv("MODERATION_EMAIL", "moderation@test.invalid");
    sent.mockRejectedValue(new Error("network"));
    await report(await comment(await member(), id, "Réponse"), "comment-report");
    expect(sent).toHaveBeenCalledTimes(1);
    expect((await db.query("SELECT 1 FROM reports")).rows).toHaveLength(2);
  });
});

describe("Moderation", () => {
  const report = (user: string, resource: string, id: string, body: object = { reason: "spam" }) => call(user, "POST", resource, { id }, body);

  /** Calls the operator route, with the right token unless told otherwise. */
  async function operator(body?: object, token = "admin-token") {
    vi.stubEnv("ADMIN_TOKEN", "admin-token");
    const reply = { status: 0, body: {} as ModerationResponse };
    const res = {
      status: (code: number) => ((reply.status = code), res),
      json: (value: unknown) => (reply.body = value as ModerationResponse),
      setHeader: () => undefined,
    };
    const headers = { host: "suivi.example", "x-vercel-forwarded-for": "203.0.113.2", authorization: `Bearer ${token}` };
    await handler({ method: body ? "POST" : "GET", headers, body, query: { resource: "moderation" } }, res);
    return reply;
  }

  it("records one report per member, on the visible messages of others", async () => {
    const [author, reader] = [await member(), await member()];
    const id = await publish(author);
    const answer = await comment(author, id, "Réponse");
    expect((await report(author, "post-report", id)).status).toBe(403);
    expect((await report(reader, "post-report", id, { reason: "ennui" })).status).toBe(400);
    expect((await report(reader, "post-report", id, { reason: "other", details: "x".repeat(1_001) })).status).toBe(400);
    expect((await report(reader, "post-report", "x")).status).toBe(404);
    expect((await report(reader, "comment-report", "999999")).status).toBe(404);
    for (const details of ["Premier", "Second"]) expect((await report(reader, "post-report", id, { reason: "spam", details })).status).toBe(200);
    expect((await report(reader, "comment-report", answer, { reason: "abuse" })).status).toBe(200);

    const { body } = await operator();
    expect(body.reportedTotal).toBe(2);
    expect(body.reported.map((m) => [m.target, m.id, m.postId, m.reports])).toEqual([
      ["post", id, id, [{ reason: "spam", details: "Premier" }]],
      ["comment", answer, id, [{ reason: "abuse", details: null }]],
    ]);
    // Neither account is named: only the public handle of the author.
    expect(JSON.stringify(body)).not.toMatch(/user-\d|test\.invalid/);
  });

  it("is reserved to the operator token", async () => {
    const id = await publish(await member());
    expect((await operator(undefined, "wrong")).status).toBe(401);
    expect((await operator({ action: "hide", target: "post", id }, "wrong")).status).toBe(401);
    expect((await call(await member(), "GET", "moderation")).status).toBe(401);
    expect((await page(id)).post).toBeTruthy();
  });

  it("hides a message from everyone, then shows it again", async () => {
    const [author, reader] = [await member(), await member()];
    const id = await publish(author);
    const answer = await comment(reader, id, "Réponse");
    await report(reader, "post-report", id);
    const hidden = await operator({ action: "hide", target: "post", id });
    expect(hidden.body).toMatchObject({ reported: [], reportedTotal: 0, hidden: [{ target: "post", id, isHidden: true }] });
    expect((await call(author, "GET", "post", { id })).status).toBe(404);
    expect((await feed()).posts).toEqual([]);
    expect((await operator({ action: "restore", target: "post", id })).body.hidden).toEqual([]);
    expect((await feed()).posts).toHaveLength(1);

    await operator({ action: "hide", target: "comment", id: answer });
    expect((await page(id)).comments).toEqual([]);
    expect((await page(id)).post.commentCount).toBe(0);
  });

  it("closes the reports of a message that stays visible", async () => {
    const [author, reader] = [await member(), await member()];
    const id = await publish(author);
    await report(reader, "post-report", id);
    expect((await operator({ action: "dismiss", target: "post", id })).body.reported).toEqual([]);
    expect((await operator({ action: "dismiss", target: "post", id })).status).toBe(404);
    expect((await feed()).posts).toHaveLength(1);
  });

  it("bans a member, with or without their messages", async () => {
    const [author, other] = [await member(), await member()];
    const id = await publish(author);
    const kept = await publish(other);
    await comment(author, kept, "Réponse");
    await report(other, "post-report", id);
    const handle = (await page(id)).post.author!.handle;
    const banned = await operator({ action: "ban", handle });
    expect(banned.body).toMatchObject({ banned: [handle], reportedTotal: 1, hidden: [] });
    expect((await call(author, "POST", "posts", {}, { title: "Un titre correct" })).status).toBe(403);
    expect((await feed()).posts).toHaveLength(2);

    const erased = await operator({ action: "ban", handle, hideAll: true });
    expect(erased.body.hidden).toHaveLength(2);
    expect(erased.body.reportedTotal).toBe(0);
    expect((await feed()).posts.map((p) => p.id)).toEqual([kept]);
    expect((await page(kept)).comments).toEqual([]);

    expect((await operator({ action: "unban", handle })).body.banned).toEqual([]);
    expect((await call(author, "POST", "posts", {}, { title: "Un titre correct" })).status).toBe(201);
    expect((await operator({ action: "unban", handle })).status).toBe(404);
  });

  it("refuses an unknown decision", async () => {
    for (const body of [{}, { action: "hide", target: "profile", id: "1" }, { action: "hide", target: "post", id: "1 OR 1=1" }, { action: "ban" }, { action: "erase", target: "post", id: "1" }]) {
      expect((await operator(body)).status).toBe(400);
    }
  });
});

describe("Comments", () => {
  it("puts each reply under its parent", async () => {
    const user = await member();
    const id = await publish(user);
    const a = await comment(user, id, "A");
    const b = await comment(user, id, "B");
    await comment(user, id, "B1", b);
    const a1 = await comment(user, id, "A1", a);
    await comment(user, id, "A2", a);
    await comment(user, id, "A1a", a1);
    const { post, comments } = await page(id);
    expect(outline(comments)).toEqual(["A", "-A1", "--A1a", "-A2", "B", "-B1"]);
    expect(post.commentCount).toBe(6);
  });

  it("refuses an empty text and a parent from another post", async () => {
    const user = await member();
    const [id, other] = [await publish(user), await publish(user)];
    const parentId = await comment(user, other, "Ailleurs");
    expect((await call(user, "POST", "post-comments", { id }, { body: "x", parentId })).status).toBe(404);
    expect((await call(user, "POST", "post-comments", { id }, { body: " \n " })).status).toBe(400);
    expect((await call(user, "POST", "post-comments", { id }, { body: "a".repeat(5_001) })).status).toBe(400);
  });

  it("is changed by its author only, and keeps its place while it has replies", async () => {
    const [author, other] = [await member(), await member()];
    const id = await publish(author);
    const parent = await comment(author, id, "Secret");
    const reply = await comment(other, id, "Réponse", parent);
    expect((await call(other, "POST", "comment", { id: parent }, { body: "Piraté" })).status).toBe(404);
    expect((await call(other, "POST", "comment-delete", { id: parent })).status).toBe(404);
    expect((await call(author, "POST", "comment", { id: parent }, { body: "Corrigé" })).status).toBe(200);
    expect((await page(id)).comments[0]).toMatchObject({ body: "Corrigé", editedAt: expect.any(String) });

    expect((await call(author, "POST", "comment-delete", { id: parent })).status).toBe(200);
    const { comments, post } = await page(id, author);
    expect(comments[0]).toMatchObject({ body: null, author: null, isMine: false, editedAt: null });
    expect(comments).toHaveLength(2);
    expect(post.commentCount).toBe(1);
    expect((await call(other, "POST", "post-comments", { id }, { body: "x", parentId: parent })).status).toBe(404);

    await call(other, "POST", "comment-delete", { id: reply });
    expect((await page(id)).comments).toEqual([]);
  });

  it("orders a very deep thread", () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i + 1), parent_id: i ? String(i) : null, body: "x", created_at: "2026-12-29T00:00:00Z", edited_at: null,
      is_visible: true, handle: "h", avatar_seed: "s", is_gone: false, is_mine: false, score: 0, my_vote: 0 as const,
    }));
    expect(orderThread(rows).at(-1)).toMatchObject({ id: "1000", depth: 999 });
  });
});
