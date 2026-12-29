// @vitest-environment node
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toVercelGroupHandler, type AdapterRequest } from "../lib/brvm/adapters";
import { communityConfig } from "../lib/community/config";
import { unbanMember } from "../lib/community/moderation";
import { ensureProfile, handleProblem, randomHandle } from "../lib/community/profiles";

const MIGRATIONS = path.join(__dirname, "..", "db", "migrations");
const SITE = "https://suivi.example";
const EMAIL = "awa.kone@test.invalid";
const state = vi.hoisted(() => ({ pool: null as unknown }));
vi.mock("../lib/community/db", () => ({ getPool: async () => state.pool }));

const handler = toVercelGroupHandler("/api/community/account");
const fetchMock = vi.fn<typeof fetch>();
let db: PGlite;
let ip = 0;

type Reply = { status: number; body: Record<string, unknown>; headers: Record<string, string | string[]> };

/** Browser of one visitor: keeps the cookies between requests. */
class Browser {
  cookies = new Map<string, string>();
  lastCookies: string[] = [];

  async send(method: "GET" | "POST", resource: string, body?: unknown, query: Record<string, string> = {}, origin = SITE): Promise<Reply> {
    const reply: Reply = { status: 0, body: {}, headers: {} };
    const res = {
      status: (code: number) => ((reply.status = code), res),
      json: (value: unknown) => (reply.body = value as Record<string, unknown>),
      setHeader: (name: string, value: string | string[]) => (reply.headers[name.toLowerCase()] = value),
    };
    const headers: AdapterRequest["headers"] = { host: "suivi.example", "x-vercel-forwarded-for": `ip-${++ip}` };
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method === "POST") headers.origin = origin;
    await handler({ method, headers, body, query: { resource, ...query } }, res);
    this.lastCookies = (reply.headers["set-cookie"] as string[] | undefined) ?? [];
    for (const line of this.lastCookies) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (/max-age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return reply;
  }
}

/** Code of the last e-mail handed to Resend. */
function lastCode(): string {
  const [, init] = fetchMock.mock.calls.filter(([url]) => String(url).includes("resend")).at(-1)!;
  return /\d{6}/.exec(JSON.parse(String(init!.body)).text)![0];
}

/** Signs a browser in by e-mail. */
async function signedIn(email = EMAIL): Promise<Browser> {
  const browser = new Browser();
  expect((await browser.send("POST", "email-code", { email })).status).toBe(200);
  expect((await browser.send("POST", "email-sign-in", { email, code: lastCode() })).status).toBe(200);
  return browser;
}

/** Profile of the member, as the page reads it. */
async function profileOf(browser: Browser) {
  return (await browser.send("GET", "me")).body.profile as { handle: string; avatarSeed: string; canChangeHandle: boolean } | null;
}

const count = async (table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

beforeAll(async () => {
  db = await PGlite.create();
  for (const file of fs.readdirSync(MIGRATIONS).sort()) await db.exec(fs.readFileSync(path.join(MIGRATIONS, file), "utf-8"));
  // Better Auth expects a pg pool; PGlite has a single connection.
  const query = async (text: string, values?: unknown[]) => {
    const result = await db.query(text, values);
    return { ...result, command: text.trim().split(/\s/)[0].toUpperCase(), rowCount: result.affectedRows ?? result.rows.length };
  };
  state.pool = { query, connect: async () => ({ query, release: () => undefined }), end: async () => undefined };
}, 30_000);

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`TRUNCATE "user", "verification", profiles, posts, comments CASCADE`);
  for (const name of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"]) vi.stubEnv(name, "");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret-0123456789-abcdefghij");
  vi.stubEnv("BETTER_AUTH_URL", SITE);
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("AUTH_EMAIL_FROM", "Suivi <connexion@test.invalid>");
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
  fetchMock.mockReset().mockImplementation(async () => Response.json({ id: "mail" }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Configuration", () => {
  it("closes sign-in while a required setting is missing or unsafe", async () => {
    for (const [name, value] of [["DATABASE_URL", ""], ["BETTER_AUTH_SECRET", "short"], ["BETTER_AUTH_URL", "http://suivi.example"]]) {
      vi.stubEnv(name, value);
      expect(communityConfig(), name).toBeNull();
      const me = await new Browser().send("GET", "me");
      expect(me.body).toEqual({ success: true, isOpen: false, methods: { google: false, email: false }, profile: null });
      expect((await new Browser().send("POST", "email-code", { email: EMAIL })).status).toBe(503);
      expect((await new Browser().send("POST", "google", {})).status).toBe(503);
      vi.stubEnv(name, name === "DATABASE_URL" ? "postgres://unused" : name === "BETTER_AUTH_URL" ? SITE : "x".repeat(40));
    }
  });

  it("writes codes to the terminal in local development only", () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(communityConfig()?.email).toBeNull();
    vi.stubEnv("NODE_ENV", "development");
    expect(communityConfig()?.email).toEqual({ kind: "console" });
    vi.stubEnv("VERCEL", "1");
    expect(communityConfig()?.email).toBeNull();
  });
});

describe("Sign-in by e-mail code", () => {
  it("creates an anonymous profile and never returns the e-mail or the session token", async () => {
    const browser = new Browser();
    await browser.send("POST", "email-code", { email: ` ${EMAIL.toUpperCase()} ` });
    const signIn = await browser.send("POST", "email-sign-in", { email: EMAIL, code: lastCode() });
    expect(signIn.body).toEqual({ success: true });
    const cookie = browser.lastCookies.find((line) => line.includes("session_token"))!;
    expect(cookie).toMatch(/^__Secure-/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const me = await browser.send("GET", "me");
    expect(me.headers["cache-control"]).toBe("no-store");
    expect(me.body.profile).toEqual({ handle: expect.stringMatching(/^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/), avatarSeed: expect.any(String), canChangeHandle: true });
    expect(JSON.stringify(me.body)).not.toContain("awa");
  });

  it("keeps the same account and profile on the next sign-in", async () => {
    const first = await profileOf(await signedIn());
    expect(await profileOf(await signedIn())).toEqual(first);
    expect(await count('"user"')).toBe(1);
  });

  it("refuses a wrong code, then blocks the right one after three errors", async () => {
    const browser = new Browser();
    await browser.send("POST", "email-code", { email: "essais@test.invalid" });
    const good = lastCode();
    const wrong = good === "000000" ? "111111" : "000000";
    const attempt = (code: string) => browser.send("POST", "email-sign-in", { email: "essais@test.invalid", code });
    for (let i = 0; i < 3; i++) expect((await attempt(wrong)).status).toBe(400);
    const blocked = await attempt(good);
    expect(blocked.status).toBe(400);
    expect(blocked.body.message).toMatch(/Demandez-en un nouveau/);
    expect(await count('"user"')).toBe(0);
  });

  it("refuses an expired code and a code already used", async () => {
    const browser = new Browser();
    await browser.send("POST", "email-code", { email: "date@test.invalid" });
    const code = lastCode();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 11 * 60_000 });
    expect((await browser.send("POST", "email-sign-in", { email: "date@test.invalid", code })).body.message).toMatch(/expiré/);
    vi.useRealTimers();
    await browser.send("POST", "email-code", { email: "date@test.invalid" });
    const fresh = { email: "date@test.invalid", code: lastCode() };
    expect((await browser.send("POST", "email-sign-in", fresh)).status).toBe(200);
    expect((await browser.send("POST", "email-sign-in", fresh)).status).toBe(400);
  });

  it("stores the code hashed, and reports a delivery failure without its cause", async () => {
    const browser = new Browser();
    await browser.send("POST", "email-code", { email: "hash@test.invalid" });
    const { rows } = await db.query<{ value: string }>(`SELECT "value" FROM "verification"`);
    expect(rows).toHaveLength(1);
    expect(rows[0].value).not.toContain(lastCode());

    fetchMock.mockResolvedValueOnce(Response.json({ message: "domain not verified" }, { status: 403 }));
    const failed = await browser.send("POST", "email-code", { email: "hash@test.invalid" });
    expect(failed.status).toBe(502);
    expect(JSON.stringify(failed.body)).not.toContain("domain");
  });

  it("limits the codes sent to one address, whatever the caller", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await new Browser().send("POST", "email-code", { email: "cible@test.invalid" })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429]);
  });

  it("refuses malformed input and requests from another site", async () => {
    const browser = new Browser();
    for (const email of ["", "awa", "a@b", "a b@test.invalid", { x: 1 }, `${"a".repeat(250)}@test.invalid`]) {
      expect((await browser.send("POST", "email-code", { email })).status).toBe(400);
    }
    expect((await browser.send("POST", "email-sign-in", { email: EMAIL, code: "12ab56" })).status).toBe(400);
    expect((await browser.send("POST", "email-code", { email: EMAIL }, {}, "https://evil.example")).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Sign-in with Google", () => {
  /** Answers the Google token and key endpoints for one identity. */
  async function mockGoogle(claims: Record<string, unknown>) {
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const idToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer("https://accounts.google.com")
      .setAudience("client-id")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "secret-access", id_token: idToken, token_type: "Bearer", expires_in: 3600, scope: "openid email" });
      }
      if (url.includes("googleapis.com/oauth2")) return Response.json({ keys: [jwk] });
      return Response.json({ id: "mail" });
    });
  }
  const identity = { sub: "google-1", email: EMAIL, email_verified: true, name: "Awa Koné", picture: "https://photo.invalid/awa.jpg" };

  /** Runs the round trip and returns the final redirection. */
  async function roundTrip(browser: Browser, returnTo = "/action/SNTS?x=1") {
    const start = await browser.send("POST", "google", { returnTo });
    expect(start.status).toBe(200);
    const google = new URL(String(start.body.url));
    return { google, end: await browser.send("GET", "google-callback", undefined, { code: "c", state: google.searchParams.get("state")! }) };
  }

  it("asks for the e-mail only, signs in and returns to the same page", async () => {
    await mockGoogle(identity);
    const browser = new Browser();
    const { google, end } = await roundTrip(browser);
    expect(google.origin).toBe("https://accounts.google.com");
    expect(google.searchParams.get("scope")).toBe("openid email");
    expect(google.searchParams.get("redirect_uri")).toBe(`${SITE}/api/auth/callback/google`);
    expect(end.status).toBe(302);
    expect(end.headers.location).toBe(`${SITE}/action/SNTS?x=1&connexion=ok`);
    expect(await profileOf(browser)).not.toBeNull();
  });

  it("keeps neither the name, the photo nor the tokens", async () => {
    await mockGoogle(identity);
    await roundTrip(new Browser());
    const users = (await db.query(`SELECT "name", "image" FROM "user"`)).rows;
    expect(users).toEqual([{ name: "Membre", image: null }]);
    const accounts = (await db.query(`SELECT "accessToken", "refreshToken", "idToken" FROM "account"`)).rows;
    expect(accounts).toEqual([{ accessToken: null, refreshToken: null, idToken: null }]);
  });

  it("joins the account already opened by e-mail with the same address", async () => {
    const byEmail = await profileOf(await signedIn());
    await mockGoogle(identity);
    const browser = new Browser();
    await roundTrip(browser);
    expect(await profileOf(browser)).toEqual(byEmail);
    expect(await count('"user"')).toBe(1);
  });

  it("never joins an account on an address Google did not verify", async () => {
    await signedIn();
    await mockGoogle({ ...identity, email_verified: false });
    const browser = new Browser();
    const { end } = await roundTrip(browser);
    expect(String(end.headers.location)).toContain("connexion=echec");
    expect(await profileOf(browser)).toBeNull();
  });

  it("refuses a callback started in another browser", async () => {
    await mockGoogle(identity);
    const start = await new Browser().send("POST", "google", {});
    const victim = new Browser();
    const end = await victim.send("GET", "google-callback", undefined, {
      code: "c",
      state: new URL(String(start.body.url)).searchParams.get("state")!,
    });
    expect(String(end.headers.location)).toMatch(new RegExp(`^${SITE}/.*connexion=echec`));
    expect(await profileOf(victim)).toBeNull();
    expect(await count('"user"')).toBe(0);
  });

  it("refuses the address of a banned member who deleted the account, until the ban is lifted", async () => {
    const address = "bloque@test.invalid";
    const banned = await signedIn(address);
    const { handle } = (await profileOf(banned))!;
    await db.query("UPDATE profiles SET banned_at = now()");
    expect((await banned.send("POST", "delete-account", { handle })).status).toBe(200);
    expect(await count('"user"')).toBe(0);
    const { rows } = await db.query("SELECT * FROM profiles");
    expect(rows).toMatchObject([{ user_id: null, banned_email_hash: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
    expect(JSON.stringify(rows)).not.toContain(address);

    const byCode = new Browser();
    await byCode.send("POST", "email-code", { email: address });
    const refused = await byCode.send("POST", "email-sign-in", { email: address.toUpperCase(), code: lastCode() });
    expect(refused).toMatchObject({ status: 403, body: { success: false, message: expect.stringContaining("ne peut plus être utilisée") } });
    await mockGoogle({ ...identity, email: address });
    const byGoogle = new Browser();
    const { end } = await roundTrip(byGoogle);
    expect(end.status).toBe(302);
    expect(String(end.headers.location)).toMatch(/^https:\/\/suivi\.example\/.*connexion=echec/);
    expect(await profileOf(byGoogle)).toBeNull();
    expect(await count('"user"')).toBe(0);
    await signedIn("autre@test.invalid");

    expect(await unbanMember(db, handle)).toBe(true);
    expect(await profileOf(await signedIn(address))).not.toBeNull();
  });

  it("never redirects outside the site", async () => {
    await mockGoogle(identity);
    for (const returnTo of ["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      const { end } = await roundTrip(new Browser(), returnTo);
      expect(end.headers.location, returnTo).toBe(`${SITE}/?connexion=ok`);
    }
  });

  it("returns to the site when the member cancels", async () => {
    const browser = new Browser();
    const start = await browser.send("POST", "google", { returnTo: "/simulateur" });
    const cancelled = await browser.send("GET", "google-callback", undefined, {
      error: "access_denied",
      state: new URL(String(start.body.url)).searchParams.get("state")!,
    });
    expect(String(cancelled.headers.location)).toContain(`${SITE}/simulateur?connexion=echec`);
  });
});

describe("Profile and account", () => {
  it("accepts one handle change, and refuses a handle already taken", async () => {
    const [awa, issa] = [await signedIn("a@test.invalid"), await signedIn("b@test.invalid")];
    const renamed = await awa.send("POST", "handle", { handle: "Epargnant-Abidjan" });
    expect(renamed.body.profile).toMatchObject({ handle: "Epargnant-Abidjan", canChangeHandle: false });
    expect((await awa.send("POST", "handle", { handle: "Autre-Nom" })).status).toBe(409);
    const taken = await issa.send("POST", "handle", { handle: "epargnant-abidjan" });
    expect(taken.body.message).toMatch(/déjà pris/);
    // A refusal does not spend the only change.
    expect((await profileOf(issa))?.canChangeHandle).toBe(true);
  });

  it("refuses unsafe, too short and misleading handles", () => {
    for (const handle of ["ab", "x".repeat(31), "-abc", "abc-", "a b c", "Élan", "<b>", "Admin-1", "M-o-d-e-r-a-t-eur", "BRVM-officiel"]) {
      expect(handleProblem(handle), handle).not.toBeNull();
    }
    for (let i = 0; i < 200; i++) expect(handleProblem(randomHandle())).toBeNull();
  });

  it("draws another handle when the first is taken", async () => {
    await profileOf(await signedIn("a@test.invalid"));
    await db.query("UPDATE profiles SET handle = 'Baobab-Sage-1000'");
    await db.query(`INSERT INTO "user" ("id", "name", "email", "emailVerified") VALUES ('u2', 'Membre', 'c@test.invalid', true)`);
    const draws = ["Baobab-Sage-1000", "Lion-Franc-2000"];
    expect((await ensureProfile(db, "u2", () => draws.shift()!)).handle).toBe("Lion-Franc-2000");
  });

  it("ends the session on the server at sign-out", async () => {
    const browser = await signedIn();
    const stolen = new Browser();
    stolen.cookies = new Map(browser.cookies);
    expect((await browser.send("POST", "sign-out")).status).toBe(200);
    expect(await profileOf(browser)).toBeNull();
    expect(await profileOf(stolen)).toBeNull();
  });

  it("refuses a forged session", async () => {
    const forged = new Browser();
    forged.cookies.set("__Secure-better-auth.session_token", "forged.signature");
    expect(await profileOf(forged)).toBeNull();
    expect((await forged.send("POST", "handle", { handle: "Pirate" })).status).toBe(401);
  });

  it("deletes the account only with the exact handle, and leaves no personal data", async () => {
    const browser = await signedIn("fin@test.invalid");
    await browser.send("POST", "email-code", { email: "fin@test.invalid" });
    const { handle } = (await profileOf(browser))!;
    expect((await browser.send("POST", "delete-account", { handle: "autre" })).status).toBe(400);
    expect(await count('"user"')).toBe(1);

    expect((await browser.send("POST", "delete-account", { handle })).status).toBe(200);
    for (const table of ['"user"', '"session"', '"account"', '"verification"', "profiles"]) expect(await count(table), table).toBe(0);
    expect([...browser.cookies.keys()].some((name) => name.includes("session_token"))).toBe(false);
    expect(await profileOf(browser)).toBeNull();
  });

  it("keeps the posts of a deleted account, without link to it", async () => {
    const browser = await signedIn("auteur@test.invalid");
    const { handle } = (await profileOf(browser))!;
    await db.query("INSERT INTO posts (author_id, title) SELECT id, 'Quel PER retenir ?' FROM profiles");
    expect((await browser.send("POST", "delete-account", { handle })).status).toBe(200);
    expect((await db.query("SELECT user_id FROM profiles JOIN posts ON author_id = profiles.id")).rows).toEqual([{ user_id: null }]);
  });
});
