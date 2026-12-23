/** Retry Gemini 503 / 429 / 500 spikes before giving up or changing models. */

export const GEMINI_TRANSIENT_ATTEMPTS = 3;
export const GEMINI_RETRY_MAX_WAIT_MS = 8_000;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function geminiErrorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  if (typeof error.status === "number") return error.status;
  const nested = isRecord(error.error) ? error.error : null;
  if (nested && typeof nested.code === "number") return nested.code;
  if (typeof error.message === "string") {
    const fromJson = statusFromMessage(error.message);
    if (fromJson != null) return fromJson;
  }
  return undefined;
}

export function geminiUnknownErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (isRecord(error) && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  const status = geminiErrorStatus(error);
  return status != null ? `Gemini returned ${status}` : "Gemini request failed.";
}

/** Daily free-tier caps last hours, so another model is the useful next step. */
export function isGeminiDailyQuotaError(message: string): boolean {
  return /per day limit exceeded|requests per day|GenerateRequestsPerDay|retry in \d+h/i.test(message);
}

export function parseGeminiRetryDelayMs(message: string): number | null {
  const retryDelay = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelay?.[1]) return secondsToMs(retryDelay[1]);

  const retryIn = message.match(/please retry in\s+((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s))+)/i);
  if (!retryIn?.[1]) return null;
  return durationToMs(retryIn[1]);
}

export function isGeminiTransientError(message: string, status?: number): boolean {
  if (isGeminiDailyQuotaError(message)) return false;
  if (status === 429 || status === 500 || status === 503 || status === 504) return true;
  return /unavailable|overloaded|high demand|currently experiencing|try again later|internal error|resource exhausted|too many requests|rate limit|\b429\b|\b500\b|\b503\b|\b504\b/i.test(
    message,
  );
}

export function shouldRetryGeminiAttempt(attempt: number, message: string, status?: number): boolean {
  if (attempt >= GEMINI_TRANSIENT_ATTEMPTS - 1) return false;
  if (!isGeminiTransientError(message, status)) return false;
  const hinted = parseGeminiRetryDelayMs(message);
  if (hinted != null && hinted > GEMINI_RETRY_MAX_WAIT_MS) return false;
  return true;
}

export function geminiRetryWaitMs(attempt: number, message: string): number {
  const hinted = parseGeminiRetryDelayMs(message);
  if (hinted != null) return Math.min(Math.max(hinted, 250), GEMINI_RETRY_MAX_WAIT_MS);
  const base = Math.min(700 * 2 ** attempt, 4_000);
  return base + Math.floor(Math.random() * 200);
}

export async function withGeminiTransientRetry<T>(
  label: string,
  operation: () => Promise<T>,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < GEMINI_TRANSIENT_ATTEMPTS; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const message = geminiUnknownErrorMessage(error);
      const status = geminiErrorStatus(error) ?? statusFromMessage(message);
      if (!shouldRetryGeminiAttempt(attempt, message, status)) throw error;
      const waitMs = geminiRetryWaitMs(attempt, message);
      console.warn(`[${label}] transient Gemini error, retrying`, {
        attempt: attempt + 1,
        status,
        waitMs,
        message: message.slice(0, 180),
      });
      await sleep(waitMs);
    }
  }
  throw lastError;
}

export async function waitForGeminiRetry(attempt: number, message: string, status?: number): Promise<boolean> {
  if (!shouldRetryGeminiAttempt(attempt, message, status)) return false;
  await sleep(geminiRetryWaitMs(attempt, message));
  return true;
}

function statusFromMessage(message: string): number | undefined {
  const jsonCode = message.match(/"code"\s*:\s*(429|500|503|504)/);
  if (jsonCode?.[1]) return Number(jsonCode[1]);
  const returned = message.match(/Gemini returned (429|500|503|504)\b/);
  if (returned?.[1]) return Number(returned[1]);
  return undefined;
}

function secondsToMs(value: string): number | null {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 1000);
}

function durationToMs(value: string): number | null {
  const parts = [...value.matchAll(/(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi)];
  if (parts.length === 0) {
    const seconds = Number(value.trim());
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
  }
  let total = 0;
  for (const part of parts) {
    const amount = Number(part[1]);
    if (!Number.isFinite(amount) || amount < 0) return null;
    const unit = part[2]?.toLowerCase();
    if (unit === "ms") total += amount;
    else if (unit === "s") total += amount * 1000;
    else if (unit === "m") total += amount * 60_000;
    else if (unit === "h") total += amount * 3_600_000;
  }
  return Math.round(total);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
