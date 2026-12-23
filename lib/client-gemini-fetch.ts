/** Retry a local Gemini route once when the API answers 503 busy. */

const BUSY_RETRY_WAIT_MS = 1_200;

export async function fetchGeminiRoute(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const first = await fetch(input, init);
  if (first.status !== 503 || init?.signal?.aborted) return first;
  await wait(BUSY_RETRY_WAIT_MS, init?.signal);
  if (init?.signal?.aborted) return first;
  return fetch(input, init);
}

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
