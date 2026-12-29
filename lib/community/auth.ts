import type { Pool } from "pg";
import { communityConfig, type CommunityConfig } from "./config.js";
import { getPool } from "./db.js";
import { isBannedEmail } from "./profiles.js";

/** Lifetime of a session. It is not extended on use, so the cookie and the database always agree. */
const SESSION_SECONDS = 30 * 24 * 60 * 60;

/** Validity of a sign-in code sent by e-mail. */
export const CODE_MINUTES = 10;

/** Name stored for every account: the real one is never kept, the public name is the profile handle. */
const ACCOUNT_NAME = "Membre";

/** Error code of an account refused because its address belongs to a banned member. */
export const BANNED_ADDRESS = "BANNED_ADDRESS";

/** OAuth tokens of an account: useless after sign-in, and the ID token holds the name and photo. */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/**
 * Builds Better Auth on a Postgres pool. Its HTTP routes are never exposed: they return the e-mail
 * and the session token. Only accounts.ts calls it, after our own rate limits (lib/brvm/routes.ts).
 */
export async function createAuth(config: CommunityConfig, database: Pool) {
  // Loaded on demand: the functions that only serve quotations never pay for it.
  const [{ betterAuth }, { APIError }, { emailOTP }] = await Promise.all([
    import("better-auth"),
    import("better-auth/api"),
    import("better-auth/plugins/email-otp"),
  ]);
  return betterAuth({
    appName: "Suivi BRVM 30",
    baseURL: config.baseUrl,
    secret: config.secret,
    database,
    telemetry: { enabled: false },
    socialProviders: config.google
      ? { google: { ...config.google, disableDefaultScope: true, scope: ["openid", "email"], includeGrantedScopes: false, prompt: "select_account" } }
      : {},
    session: { expiresIn: SESSION_SECONDS, disableSessionRefresh: true },
    account: { updateAccountOnSignIn: false },
    onAPIError: { errorURL: `${config.baseUrl}/?connexion=echec` },
    rateLimit: { enabled: false },
    advanced: { ipAddress: { disableIpTracking: true } },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // The address is proven at this point, by the code or by Google.
            if (await isBannedEmail(database, config.secret, user.email)) throw new APIError("FORBIDDEN", { code: BANNED_ADDRESS, message: "Banned address" });
            return { data: { ...user, name: ACCOUNT_NAME, image: null } };
          },
        },
      },
      account: { create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) } },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        // Better Auth hides a failed delivery: accounts.ts creates the code and sends it itself.
        sendVerificationOTP: async () => {
          throw new Error("Sign-in codes are sent by accounts.ts.");
        },
      }),
    ],
  });
}

/** Better Auth instance with the options of the site. */
export type Auth = Awaited<ReturnType<typeof createAuth>>;

/** Everything an account route needs. */
export type Community = { config: CommunityConfig; db: Pool; auth: Auth };

let current: { key: string; community: Promise<Community> } | null = null;

/** Returns the account services, null while they are not configured. Built once per configuration. */
export async function getCommunity(): Promise<Community | null> {
  const config = communityConfig();
  if (!config) return null;
  const key = JSON.stringify(config);
  if (current?.key === key) return current.community;
  const community = (async () => {
    const db = await getPool(config.databaseUrl);
    return { config, db, auth: await createAuth(config, db) };
  })();
  current = { key, community };
  // A failed start is retried by the next request.
  community.catch(() => {
    if (current?.community === community) current = null;
  });
  return community;
}
