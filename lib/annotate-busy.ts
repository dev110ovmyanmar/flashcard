/** Detect the annotator's Gemini busy error so a batch can be skipped. */

export function isAnnotateBusyError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /gemini is busy right now/i.test(message);
}
