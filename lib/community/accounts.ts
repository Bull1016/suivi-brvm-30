import { createHash } from "node:crypto";
import { checkRateLimit } from "../brvm/http.js";
import type { RouteResult } from "../brvm/routes.js";
import type { AccountStatus } from "../brvm/types.js";
import { BANNED_ADDRESS, getCommunity, type Community } from "./auth.js";
import { communityConfig } from "./config.js";
import { sendSignInCode } from "./email.js";
import { deleteAccount, ensureProfile, handleProblem, renameProfile } from "./profiles.js";
import { singleHeader, type HeaderMap, type SessionUser } from "./session.js";

const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]+$/;
const EMAIL_MAX = 254;
const CODE_PATTERN = /^\d{6}$/;
const RETURN_PATH_MAX = 500;

/** Parameters Google may add to the callback; anything else is dropped. */
const CALLBACK_PARAMS = ["code", "state", "error", "iss"] as const;

/** Messages of the Better Auth errors a member can act on. */
const CODE_ERRORS: Record<string, string> = {
  INVALID_OTP: "Code incorrect. Vérifiez-le et réessayez.",
  OTP_EXPIRED: "Ce code a expiré. Demandez-en un nouveau.",
  TOO_MANY_ATTEMPTS: "Trop d'essais avec ce code. Demandez-en un nouveau.",
};

/** Builds a failure response. */
function failure(status: number, message: string): RouteResult {
  return { status, body: { success: false, message } };
}

/** Response while the accounts, or one way to sign in, are not configured. */
function unavailable(): RouteResult {
  return failure(503, "La connexion n'est pas disponible pour le moment.");
}

/** Reads a text field of a JSON body, trimmed; "" when absent or not a string. */
function field(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === "string" ? value.trim() : "";
}

/** Reads the e-mail of a body in lower case, "" when malformed. */
function emailField(body: unknown): string {
  const email = field(body, "email").toLowerCase();
  return email.length <= EMAIL_MAX && EMAIL_PATTERN.test(email) ? email : "";
}

/** Calls one Better Auth route with only the cookie and origin of the request. */
async function callAuth({ auth, config }: Community, headers: HeaderMap, path: string, body?: unknown): Promise<Response> {
  const forwarded = new Headers();
  for (const name of ["cookie", "origin"]) {
    const value = singleHeader(headers, name);
    if (value) forwarded.set(name, value);
  }
  if (body !== undefined) forwarded.set("content-type", "application/json");
  return auth.handler(
    new Request(`${config.baseUrl}/api/auth${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: forwarded,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
}

/** Logs a refusal of Better Auth by its code only, and returns that code. */
async function errorCode(response: Response, context: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof data?.code === "string" ? data.code : "";
  console.warn(`${context} refused: HTTP ${response.status} ${code}`);
  return code;
}

/** Turns the page to come back to into a URL of this site, with the result of the sign-in; the home page by default. */
function returnUrl(baseUrl: string, path: string, result: "ok" | "echec"): string {
  let url = new URL("/", baseUrl);
  try {
    const target = new URL(path || "/", baseUrl);
    if (path.length <= RETURN_PATH_MAX && target.origin === url.origin) url = target;
  } catch {
    // Malformed path: keep the home page.
  }
  url.searchParams.set("connexion", result);
  return url.href;
}

/** Tells the page how to sign in and who is signed in. */
export async function accountStatus(user: SessionUser | undefined): Promise<RouteResult> {
  const config = communityConfig();
  const community = user ? await getCommunity() : null;
  const body: AccountStatus = {
    success: true,
    isOpen: config !== null,
    methods: { google: Boolean(config?.google), email: Boolean(config?.email) },
    profile: user && community ? await ensureProfile(community.db, user.id) : null,
  };
  return { status: 200, body };
}

/** Starts a Google sign-in and returns the Google page to open. */
export async function startGoogleSignIn(headers: HeaderMap, body: unknown): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community?.config.google) return unavailable();
  const path = field(body, "returnTo");
  const response = await callAuth(community, headers, "/sign-in/social", {
    provider: "google",
    disableRedirect: true,
    callbackURL: returnUrl(community.config.baseUrl, path, "ok"),
    errorCallbackURL: returnUrl(community.config.baseUrl, path, "echec"),
  });
  if (!response.ok) {
    await errorCode(response, "Google sign-in");
    return failure(502, "Impossible d'ouvrir la connexion Google. Réessayez.");
  }
  const { url } = (await response.json()) as { url: string };
  return { status: 200, body: { success: true, url }, cookies: response.headers.getSetCookie() };
}

/** Ends a Google sign-in: opens the session, then sends the browser back to the site. */
export async function finishGoogleSignIn(headers: HeaderMap, query: Record<string, string>): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community?.config.google) return unavailable();
  const params = new URLSearchParams();
  for (const name of CALLBACK_PARAMS) if (query[name]) params.set(name, query[name]);
  const response = await callAuth(community, headers, `/callback/google?${params}`);
  const location = response.headers.get("location");
  if (!location) await errorCode(response, "Google callback");
  return {
    status: 302,
    body: { success: true },
    location: location ?? returnUrl(community.config.baseUrl, "/", "echec"),
    cookies: response.headers.getSetCookie(),
  };
}

/** Sends a sign-in code. The answer is the same whether the address already has an account or not. */
export async function sendEmailCode(body: unknown): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community?.config.email) return unavailable();
  const email = emailField(body);
  if (!email) return failure(400, "Adresse e-mail invalide.");
  // Per address too, whatever the caller IP: protects the mailbox. Hashed: Redis never sees it.
  if (!(await checkRateLimit("signinAddress", createHash("sha256").update(email).digest("hex")))) {
    return failure(429, "Trop de codes demandés pour cette adresse. Réessayez dans une heure.");
  }
  const code = await community.auth.api.createVerificationOTP({ body: { email, type: "sign-in" } });
  try {
    await sendSignInCode(community.config.email, email, code);
  } catch (error) {
    console.error("Sign-in e-mail not sent:", error);
    return failure(502, "Le code n'a pas pu être envoyé. Réessayez dans quelques minutes.");
  }
  return { status: 200, body: { success: true } };
}

/** Opens a session with a code received by e-mail; the account is created on the first one. */
export async function signInWithCode(headers: HeaderMap, body: unknown): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community?.config.email) return unavailable();
  const email = emailField(body);
  const otp = field(body, "code").replaceAll(" ", "");
  if (!email) return failure(400, "Adresse e-mail invalide.");
  if (!CODE_PATTERN.test(otp)) return failure(400, "Le code compte 6 chiffres.");
  const response = await callAuth(community, headers, "/sign-in/email-otp", { email, otp });
  if (!response.ok) {
    const code = await errorCode(response, "E-mail sign-in");
    if (code === BANNED_ADDRESS) return failure(403, "Cette adresse ne peut plus être utilisée pour la communauté.");
    const message = CODE_ERRORS[code];
    return message ? failure(400, message) : failure(502, "La connexion a échoué. Réessayez.");
  }
  // The Better Auth body holds the e-mail and the session token: it stays here.
  return { status: 200, body: { success: true }, cookies: response.headers.getSetCookie() };
}

/** Ends the session of this browser. */
export async function signOut(headers: HeaderMap): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return unavailable();
  const response = await callAuth(community, headers, "/sign-out", {});
  if (!response.ok) {
    await errorCode(response, "Sign-out");
    return failure(502, "La déconnexion a échoué. Réessayez.");
  }
  return { status: 200, body: { success: true }, cookies: response.headers.getSetCookie() };
}

/** Changes the handle of the member, allowed once. */
export async function changeHandle(user: SessionUser, body: unknown): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return unavailable();
  const handle = field(body, "handle");
  const problem = handleProblem(handle);
  if (problem) return failure(400, problem);
  const result = await renameProfile(community.db, user.id, handle);
  if (result === "used") return failure(409, "Vous avez déjà changé de pseudo : ce choix est définitif.");
  if (result === "taken") return failure(409, "Ce pseudo est déjà pris.");
  return { status: 200, body: { success: true, profile: result } };
}

/** Deletes the account of the member, who confirms by typing the handle. */
export async function removeAccount(user: SessionUser, headers: HeaderMap, body: unknown): Promise<RouteResult> {
  const community = await getCommunity();
  if (!community) return unavailable();
  const { handle } = await ensureProfile(community.db, user.id);
  if (field(body, "handle") !== handle) return failure(400, "Saisissez votre pseudo exact pour confirmer la suppression.");
  await deleteAccount(community.db, user.id, community.config.secret);
  // The account is gone: a failure here only leaves a cookie without session.
  const { cookies } = await signOut(headers);
  return { status: 200, body: { success: true }, cookies };
}
