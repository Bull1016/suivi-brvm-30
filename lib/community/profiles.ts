import { createHmac, randomBytes, randomInt } from "node:crypto";
import type { MemberProfile } from "../brvm/types.js";
import type { Database } from "./db.js";

/** Words of the generated handles: masculine and without accents, so that any pair agrees. */
const NOUNS = [
  "Baobab", "Fromager", "Kapokier", "Manguier", "Palmier", "Rocher", "Fleuve", "Soleil", "Harmattan", "Cauri",
  "Lion", "Calao", "Faucon", "Colibri", "Dauphin", "Varan", "Buffle", "Griot", "Tisserand", "Piroguier",
] as const;
const ADJECTIVES = [
  "Prudent", "Patient", "Serein", "Discret", "Constant", "Attentif", "Vaillant", "Curieux", "Paisible", "Habile",
  "Tenace", "Lucide", "Sage", "Agile", "Loyal", "Franc",
] as const;

/** Handle chosen by a member: letters, digits and inner hyphens. */
const HANDLE_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const HANDLE_MIN = 3;
const HANDLE_MAX = 30;

/** Words that would pass a member off as the site, its operators or the exchange. */
const RESERVED = ["admin", "moderat", "officiel", "operateur", "brvm", "comptesupprime"];

/** Attempts to find a free generated handle (about 2.9 million exist). */
const HANDLE_ATTEMPTS = 8;

/** Postgres error code of a unique constraint violation. */
const UNIQUE_VIOLATION = "23505";

type ProfileRow = { handle: string; avatar_seed: string; handle_changed_at: Date | string | null };

const PROFILE_COLUMNS = "handle, avatar_seed, handle_changed_at";

/** Public part of a profile, as shown to its owner. */
function toProfile(row: ProfileRow): MemberProfile {
  return { handle: row.handle, avatarSeed: row.avatar_seed, canChangeHandle: row.handle_changed_at === null };
}

/** Draws a handle such as "Baobab-Prudent-4821". */
export function randomHandle(): string {
  return `${NOUNS[randomInt(NOUNS.length)]}-${ADJECTIVES[randomInt(ADJECTIVES.length)]}-${randomInt(1000, 10_000)}`;
}

/**
 * Returns the anonymous profile of an account, created on first use. The handle and avatar are
 * random: nothing in them comes from the e-mail or the Google identity.
 */
export async function ensureProfile(db: Database, userId: string, drawHandle: () => string = randomHandle): Promise<MemberProfile> {
  for (let attempt = 0; attempt < HANDLE_ATTEMPTS; attempt++) {
    const found = await db.query<ProfileRow>(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE user_id = $1`, [userId]);
    if (found.rows[0]) return toProfile(found.rows[0]);
    // Nothing is inserted when the handle is taken or when a parallel request was faster: try again.
    const created = await db.query<ProfileRow>(
      `INSERT INTO profiles (user_id, handle, avatar_seed) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING ${PROFILE_COLUMNS}`,
      [userId, drawHandle(), randomBytes(8).toString("hex")]
    );
    if (created.rows[0]) return toProfile(created.rows[0]);
  }
  throw new Error("No free handle found for a new profile.");
}

/** Explains why a chosen handle is refused, null when it is acceptable. */
export function handleProblem(handle: string): string | null {
  if (handle.length < HANDLE_MIN || handle.length > HANDLE_MAX) {
    return `Le pseudo doit compter entre ${HANDLE_MIN} et ${HANDLE_MAX} caractères.`;
  }
  if (!HANDLE_PATTERN.test(handle)) {
    return "Le pseudo n'accepte que des lettres sans accent, des chiffres et des tirets, sans tiret au début ni à la fin.";
  }
  const compact = handle.toLowerCase().replaceAll("-", "");
  return RESERVED.some((word) => compact.includes(word)) ? "Ce pseudo est réservé. Choisissez-en un autre." : null;
}

/** Changes the handle of an account, once: "used" when the change was already spent, "taken" when it belongs to someone. */
export async function renameProfile(db: Database, userId: string, handle: string): Promise<MemberProfile | "used" | "taken"> {
  await ensureProfile(db, userId);
  try {
    const { rows } = await db.query<ProfileRow>(
      `UPDATE profiles SET handle = $2, handle_changed_at = now() WHERE user_id = $1 AND handle_changed_at IS NULL RETURNING ${PROFILE_COLUMNS}`,
      [userId, handle]
    );
    return rows[0] ? toProfile(rows[0]) : "used";
  } catch (error) {
    if ((error as { code?: unknown }).code === UNIQUE_VIOLATION) return "taken";
    throw error;
  }
}

/** Keyed hash of an address: it cannot be read back, nor guessed from the database alone. */
function bannedEmailHash(secret: string, email: string): string {
  return createHmac("sha256", secret).update(`banned-email:${email.toLowerCase()}`).digest("hex");
}

/** Whether an address belonged to a member banned before deleting the account. */
export async function isBannedEmail(db: Database, secret: string, email: string): Promise<boolean> {
  const { rows } = await db.query("SELECT 1 FROM profiles WHERE banned_email_hash = $1 LIMIT 1", [bannedEmailHash(secret, email)]);
  return rows.length > 0;
}

/**
 * Deletes an account with its sessions, Google link and pending code. The profile loses its link to
 * the account; it stays only when posts or comments still need an author ("Compte supprimé"), or when the
 * member was banned: it then keeps a hash of the address, so that the ban outlives the account.
 */
export async function deleteAccount(db: Database, userId: string, secret: string): Promise<void> {
  const { rows } = await db.query<{ id: string; email: string }>(
    `SELECT p.id, u."email" FROM profiles p JOIN "user" u ON u."id" = p.user_id WHERE p.user_id = $1`,
    [userId]
  );
  // Before the deletion: a failure in between must not let a banned member go.
  if (rows[0]) {
    await db.query("UPDATE profiles SET banned_email_hash = $2 WHERE id = $1 AND banned_at IS NOT NULL", [rows[0].id, bannedEmailHash(secret, rows[0].email)]);
  }
  await db.query(
    `WITH gone AS (DELETE FROM "user" WHERE "id" = $1 RETURNING "email")
     DELETE FROM "verification" USING gone WHERE "identifier" = 'sign-in-otp-' || gone."email"`,
    [userId]
  );
  if (!rows[0]) return;
  await db.query(
    `DELETE FROM profiles p WHERE p.id = $1 AND p.user_id IS NULL AND p.banned_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM posts WHERE author_id = p.id)
       AND NOT EXISTS (SELECT 1 FROM comments WHERE author_id = p.id)`,
    [rows[0].id]
  );
}
