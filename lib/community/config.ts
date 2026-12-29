/** Shortest BETTER_AUTH_SECRET accepted: it signs the session cookies. */
const MIN_SECRET_LENGTH = 32;

/** How sign-in codes leave the server: Resend, or the terminal of a local development server. */
export type EmailDelivery = { kind: "resend"; apiKey: string; from: string } | { kind: "console" };

/** Settings of the member accounts, read from the environment. */
export type CommunityConfig = {
  databaseUrl: string;
  secret: string;
  /** Public origin of the site: Google only accepts the callback registered for it. */
  baseUrl: string;
  google: { clientId: string; clientSecret: string } | null;
  email: EmailDelivery | null;
  /** Address told about new reports; null = no alert. */
  moderationEmail: string | null;
};

/** Reads an environment variable, "" when unset. */
function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

/** Returns the origin of BETTER_AUTH_URL; "" when it is malformed, or not https outside this machine. */
function publicOrigin(value: string): string {
  try {
    const { origin, protocol, hostname } = new URL(value);
    const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
    return protocol === "https:" || (protocol === "http:" && isLocal) ? origin : "";
  } catch {
    return "";
  }
}

/** Chooses the delivery of the codes; they are never written to the logs of a deployed server. */
function emailDelivery(): EmailDelivery | null {
  const apiKey = env("RESEND_API_KEY");
  const from = env("AUTH_EMAIL_FROM");
  if (apiKey && from) return { kind: "resend", apiKey, from };
  return process.env.NODE_ENV === "development" && !process.env.VERCEL ? { kind: "console" } : null;
}

let warned = false;

/**
 * Returns the account settings, null while a required one is missing or unsafe: sign-in is then
 * closed and its button hidden, and the rest of the site works as before.
 */
export function communityConfig(): CommunityConfig | null {
  const databaseUrl = env("DATABASE_URL");
  if (!databaseUrl) return null;
  const secret = env("BETTER_AUTH_SECRET");
  const baseUrl = publicOrigin(env("BETTER_AUTH_URL"));
  if (secret.length < MIN_SECRET_LENGTH || !baseUrl) {
    if (!warned) {
      console.warn(
        `Member accounts are closed: BETTER_AUTH_SECRET (${MIN_SECRET_LENGTH} characters or more) and BETTER_AUTH_URL (https) are required.`
      );
    }
    warned = true;
    return null;
  }
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  return { databaseUrl, secret, baseUrl, google: clientId && clientSecret ? { clientId, clientSecret } : null, email: emailDelivery(), moderationEmail: env("MODERATION_EMAIL") || null };
}
