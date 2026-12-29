type HeaderMap = Record<string, string | string[] | undefined>;

/** Signed-in member. Only the account id: the e-mail and Google identity never leave the auth layer. */
export type SessionUser = {
  /** Better Auth user id; the public profile is found from it, and it is never sent to a client. */
  id: string;
};

/** Reads a header that must have exactly one value. */
function singleHeader(headers: HeaderMap, name: string): string {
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

/**
 * Returns the member of the session cookie, null when signed out. Sign-in is not available yet
 * (community plan, lot 1): every caller is signed out, so "user" routes stay closed.
 */
export async function getSessionUser(_headers: HeaderMap): Promise<SessionUser | null> {
  return null;
}
