import assert from "node:assert/strict";
import { test } from "node:test";
import {
  geminiErrorStatus,
  isGeminiDailyQuotaError,
  isGeminiTransientError,
  parseGeminiRetryDelayMs,
  shouldRetryGeminiAttempt,
  withGeminiTransientRetry,
} from "./gemini-retry";

test("treats Gemini 503 high demand as retryable", () => {
  const message =
    '{"error":{"code":503,"message":"This model is currently experiencing high demand. Please try again later.","status":"UNAVAILABLE"}}';
  assert.equal(geminiErrorStatus({ status: 503, message }), 503);
  assert.equal(isGeminiTransientError(message, 503), true);
  assert.equal(shouldRetryGeminiAttempt(0, message, 503), true);
});

test("does not retry a daily free-tier quota exhaustion", () => {
  const message =
    "You exceeded your current quota. Generate content requests per day limit exceeded on Free Tier. Please retry in 22h11m54s.";
  assert.equal(isGeminiDailyQuotaError(message), true);
  assert.equal(isGeminiTransientError(message, 429), false);
  assert.equal(shouldRetryGeminiAttempt(0, message, 429), false);
  assert.equal(parseGeminiRetryDelayMs(message), 22 * 3_600_000 + 11 * 60_000 + 54_000);
});

test("retries a short per-minute 429", () => {
  const message = 'Rate limit exceeded. Please retry in 1.5s. {"retryDelay":"2s"}';
  assert.equal(isGeminiTransientError(message, 429), true);
  assert.equal(shouldRetryGeminiAttempt(0, message, 429), true);
  assert.equal(parseGeminiRetryDelayMs(message), 2000);
});

test("retries a 503 generateContent call until it succeeds", async () => {
  let calls = 0;
  const result = await withGeminiTransientRetry("test", async () => {
    calls += 1;
    if (calls < 3) {
      const error = new Error(
        '{"error":{"code":503,"message":"The model is overloaded. Please try again later.","status":"UNAVAILABLE"}}',
      ) as Error & { status: number };
      error.status = 503;
      throw error;
    }
    return "ok";
  });
  assert.equal(result, "ok");
  assert.equal(calls, 3);
});
