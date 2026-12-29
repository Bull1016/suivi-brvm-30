import { useCallback, useEffect, useState } from "react";
import type { AccountStatus, MemberProfile } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";
import { apiErrorMessage } from "../utils/api";

/** Result of an account action: null on success, otherwise the message to show. */
export type ActionError = string | null;

/** Response of the account routes. */
type AccountResponse = { success?: boolean; message?: unknown; errorId?: unknown; url?: string; profile?: MemberProfile };

const NETWORK_ERROR = "Connexion au serveur impossible. Réessayez.";

/** Posts JSON to a community route; never throws. */
export async function postJson<T extends { success?: boolean; message?: unknown; errorId?: unknown }>(
  path: string,
  body: Record<string, string | number> = {}
): Promise<{ data: Partial<T>; error: ActionError }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as T;
    return { data, error: res.ok && data.success ? null : apiErrorMessage(data, "L'opération a échoué. Réessayez.") };
  } catch {
    return { data: {}, error: NETWORK_ERROR };
  }
}

/** Posts to an account route. */
const post = (path: string, body?: Record<string, string>) => postJson<AccountResponse>(path, body);

/** Reads the account status; throws when the server does not answer as expected. */
async function fetchStatus(signal?: AbortSignal): Promise<AccountStatus> {
  const res = await fetch("/api/community/me", { signal });
  const data = await res.json();
  if (!res.ok || !data?.success || !data.methods) throw new Error("Account status unavailable");
  return data as AccountStatus;
}

/** Account of the visitor: ways to sign in, anonymous profile and actions. `status` is null until known, or when unavailable. */
export function useAccount() {
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const openDialog = useCallback(() => setIsDialogOpen(true), []);
  const closeDialog = useCallback(() => setIsDialogOpen(false), []);

  useEffect(() => {
    const controller = new AbortController();
    fetchStatus(controller.signal)
      .then(setStatus)
      .catch((e) => {
        // Without an account service the button stays hidden: the site is fully usable signed out.
        if (!isAbortError(e)) setStatus(null);
      });
    return () => controller.abort();
  }, []);

  const setProfile = useCallback((profile: MemberProfile | null) => setStatus((s) => (s ? { ...s, profile } : s)), []);

  const signInWithGoogle = useCallback(async (): Promise<ActionError> => {
    const { data, error } = await post("/api/auth/google", { returnTo: window.location.pathname + window.location.search });
    if (error || !data.url) return error ?? NETWORK_ERROR;
    window.location.assign(data.url);
    return null;
  }, []);

  const requestCode = useCallback(async (email: string) => (await post("/api/auth/email-code", { email })).error, []);

  const signInWithCode = useCallback(async (email: string, code: string): Promise<ActionError> => {
    const { error } = await post("/api/auth/email-sign-in", { email, code });
    if (error) return error;
    try {
      setStatus(await fetchStatus());
      return null;
    } catch {
      return "Vous êtes connecté, mais votre profil n'a pas pu être chargé. Rechargez la page.";
    }
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await post("/api/auth/sign-out");
    if (!error) setProfile(null);
    return error;
  }, [setProfile]);

  const changeHandle = useCallback(
    async (handle: string) => {
      const { data, error } = await post("/api/community/handle", { handle });
      if (!error && data.profile) setProfile(data.profile);
      return error;
    },
    [setProfile]
  );

  const deleteAccount = useCallback(
    async (handle: string) => {
      const { error } = await post("/api/community/delete-account", { handle });
      if (!error) setProfile(null);
      return error;
    },
    [setProfile]
  );

  return { status, isDialogOpen, openDialog, closeDialog, signInWithGoogle, requestCode, signInWithCode, signOut, changeHandle, deleteAccount };
}

/** Account state and actions, as handed to the dialog. */
export type Account = ReturnType<typeof useAccount>;
