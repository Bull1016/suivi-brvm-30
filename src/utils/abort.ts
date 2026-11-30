/** Reports whether an error comes from an aborted fetch (AbortController). */
export function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}
