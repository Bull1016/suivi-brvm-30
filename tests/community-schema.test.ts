// @vitest-environment node
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRATIONS = path.join(__dirname, "..", "db", "migrations");
let db: PGlite;

/** Creates an account and its profile, and returns the profile id. */
async function member(id: string, handle: string): Promise<string> {
  await db.query(`INSERT INTO "user" ("id", "name", "email", "emailVerified") VALUES ($1, $1, $2, true)`, [id, `${id}@test.invalid`]);
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO profiles (user_id, handle, avatar_seed) VALUES ($1, $2, $1) RETURNING id",
    [id, handle]
  );
  return rows[0].id;
}

/** Creates a post and returns its id. */
async function post(author: string, title = "Quel PER retenir ?"): Promise<number> {
  const { rows } = await db.query<{ id: number }>("INSERT INTO posts (author_id, title) VALUES ($1, $2) RETURNING id", [author, title]);
  return rows[0].id;
}

/** Creates a comment and returns its id. */
async function comment(postId: number, author: string, parentId: number | null = null): Promise<number> {
  const { rows } = await db.query<{ id: number }>(
    "INSERT INTO comments (post_id, author_id, parent_id, body) VALUES ($1, $2, $3, 'Réponse') RETURNING id",
    [postId, author, parentId]
  );
  return rows[0].id;
}

beforeAll(async () => {
  db = await PGlite.create();
  for (const file of fs.readdirSync(MIGRATIONS).sort()) await db.exec(fs.readFileSync(path.join(MIGRATIONS, file), "utf-8"));
}, 30_000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`TRUNCATE "user", profiles, posts, comments, votes, reports CASCADE`);
});

describe("Community schema (db/migrations)", () => {
  it("keeps the posts of a deleted account, without any link to it", async () => {
    const author = await member("u1", "Baobab-Prudent-4821");
    await post(author);
    await db.query(`DELETE FROM "user" WHERE "id" = 'u1'`);
    const { rows } = await db.query("SELECT p.user_id, count(*)::int AS posts FROM profiles p JOIN posts ON author_id = p.id GROUP BY 1");
    expect(rows).toEqual([{ user_id: null, posts: 1 }]);
  });

  it("refuses two handles that differ only by case, and unsafe characters", async () => {
    await member("u1", "Baobab-Prudent-4821");
    await expect(member("u2", "baobab-prudent-4821")).rejects.toThrow(/profiles_handle_key/);
    await expect(member("u3", "<script>")).rejects.toThrow(/check constraint/);
  });

  it("keeps a reply inside the post of its parent", async () => {
    const author = await member("u1", "Baobab-1");
    const [first, second] = [await post(author), await post(author)];
    const parent = await comment(first, author);
    await expect(comment(first, author, parent)).resolves.toBeTypeOf("number");
    await expect(comment(second, author, parent)).rejects.toThrow(/foreign key/);
  });

  it("accepts one vote per member on a target, and exactly one target", async () => {
    const author = await member("u1", "Baobab-1");
    const target = await post(author);
    const reply = await comment(target, author);
    const vote = (postId: number | null, commentId: number | null, value = 1) =>
      db.query("INSERT INTO votes (voter_id, post_id, comment_id, value) VALUES ($1, $2, $3, $4)", [author, postId, commentId, value]);
    await vote(target, null);
    await vote(null, reply, -1);
    await expect(vote(target, null, -1)).rejects.toThrow(/unique/);
    await expect(vote(null, reply)).rejects.toThrow(/unique/);
    await expect(vote(target, reply)).rejects.toThrow(/check constraint/);
    await expect(vote(null, null)).rejects.toThrow(/check constraint/);
    await expect(vote(await post(author), null, 5)).rejects.toThrow(/check constraint/);
  });

  it("refuses a blank title and a price without its subject or date", async () => {
    const author = await member("u1", "Baobab-1");
    await expect(post(author, "         ")).rejects.toThrow(/check constraint/);
    const priced = (code: string | null, date: string | null) =>
      db.query("INSERT INTO posts (author_id, title, subject_code, subject_price, subject_price_date) VALUES ($1, 'Titre valide', $2, 100, $3)", [
        author,
        code,
        date,
      ]);
    await priced("SNTS", "2026-12-24");
    await expect(priced(null, "2026-12-24")).rejects.toThrow(/check constraint/);
    await expect(priced("SNTS", null)).rejects.toThrow(/check constraint/);
  });
});
