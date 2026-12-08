/** Failure fields an API response may carry (see lib/brvm/errors.ts). */
export type ApiFailure = { message?: unknown; errorId?: unknown };

/**
 * Builds the message shown for a failed API call. When the server logged an unexpected
 * error, its correlation id is appended ("réf. 1a2b3c4d") so support can find it in the logs.
 */
export function apiErrorMessage(data: ApiFailure | null | undefined, fallback: string): string {
  const message = typeof data?.message === "string" && data.message ? data.message : fallback;
  const errorId = typeof data?.errorId === "string" ? data.errorId : "";
  return errorId ? `${message} (réf. ${errorId.slice(0, 8)})` : message;
}
