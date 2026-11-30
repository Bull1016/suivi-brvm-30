import { randomUUID } from "node:crypto";

/**
 * Error whose message is written for the end user and is safe to return as is
 * (no infrastructure detail). Any other error is replaced by a generic message (audit M-03).
 */
export class BusinessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BusinessError";
  }
}

/** Body of a failed API response caused by an unexpected error. */
export type InternalErrorBody = {
  success: false;
  message: string;
  /** Correlation id, also written to the server logs with the full error. */
  errorId: string;
};

/**
 * Logs an unexpected error with a fresh correlation id and returns the generic 500
 * response sent to the client: the original message never leaves the server.
 */
export function internalError(
  error: unknown,
  message: string,
  context: string
): { status: 500; body: InternalErrorBody } {
  const errorId = randomUUID();
  console.error(`[${errorId}] ${context}:`, error);
  return { status: 500, body: { success: false, message, errorId } };
}
