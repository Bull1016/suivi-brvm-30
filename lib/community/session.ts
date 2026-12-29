import { getCommunity } from "./auth.js";

/** Request headers, as given by Express and Vercel. */
export type HeaderMap = Record<string, string | string[] | undefined>;

/** Signed-in member. Only the account id: the e-mail and Google identity never leave the auth layer. */
export type SessionUser = {
  /** Better Auth user id; the public profile is found from it, and it is never sent to a client. */
  id: string;
};

/** Reads a header that must have exactly one value. */
export function singleHeader(headers: HeaderMap, name: string): string {
  const value = headers[name];
  return typeof value === "string" ? value : "";
}

/**
 * Checks that a request comes from a page of this site, from its Origin and Host headers.
 * A missing or malformed Origin is refused: browsers send it on every POST.
 */
export function isSameOrigin(headers: HeaderMap): boolean {
  const origin = singleHeader(headers, "origin");
  const host = singleHeader(headers, "host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host.toLowerCase();
  } catch {
    return false;
  }
}

/** Returns the member of the session cookie, null when signed out or while accounts are not configured. */
export async function getSessionUser(headers: HeaderMap): Promise<SessionUser | null> {
  const cookie = singleHeader(headers, "cookie");
  // Most visitors have no session: answer without loading the auth layer or the database.
  if (!cookie.includes("session_token=")) return null;
  const community = await getCommunity();
  const session = await community?.auth.api.getSession({ headers: new Headers({ cookie }) });
  return session ? { id: session.user.id } : null;
}
