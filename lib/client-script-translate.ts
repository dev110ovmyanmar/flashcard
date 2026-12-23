import { getAnalysisCache, setAnalysisCache } from "@/lib/analysis-cache";
import { fetchGeminiRoute } from "@/lib/client-gemini-fetch";
import {
  keepScriptTranslateLines,
  originalJapaneseTitle,
  pageTranslationNeedsRetry,
} from "@/lib/script-translate-sheet";
import type { ScriptTranslateLine, ScriptTranslatePayload } from "@/src/constants/scriptTranslatePrompt";

export type ScriptTranslateSuccess = {
  ok: true;
  source: "gemini" | "cache";
  title: string;
  lines: ScriptTranslateLine[];
  page_kind?: "script" | "empty" | "other";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLine(value: unknown): value is ScriptTranslateLine {
  return (
    isRecord(value) &&
    typeof value.kind === "string" &&
    typeof value.number === "string" &&
    typeof value.speaker === "string" &&
    typeof value.japanese === "string" &&
    typeof value.burmese === "string"
  );
}

function isSuccess(value: unknown): value is ScriptTranslateSuccess {
  return (
    isRecord(value) &&
    value.ok === true &&
    (value.source === "gemini" || value.source === "cache") &&
    typeof value.title === "string" &&
    Array.isArray(value.lines) &&
    value.lines.every(isLine)
  );
}

async function parseResponse(response: Response): Promise<ScriptTranslateSuccess> {
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !isSuccess(data)) {
    const message =
      isRecord(data) && typeof data.error === "string" ? data.error : "The script page couldn't be translated.";
    throw new Error(message);
  }
  return { ...data, source: "gemini" };
}

export async function requestScriptTranslatePage(
  input: { pageText?: string; imageBase64?: string; mimeType?: string },
  signal?: AbortSignal,
): Promise<ScriptTranslateSuccess> {
  const material = input.pageText?.trim()
    ? `text:${input.pageText.trim()}`
    : `${input.mimeType || "image/jpeg"}:${input.imageBase64 || ""}`;
  const cached = await getAnalysisCache<ScriptTranslateSuccess>("script-translate", material);
  if (cached && Array.isArray(cached.lines) && cached.lines.length > 0 && !pageTranslationNeedsRetry(cached)) {
    return {
      ok: true,
      source: "cache",
      title: originalJapaneseTitle(cached.title),
      lines: keepScriptTranslateLines(cached.lines),
      ...(cached.page_kind ? { page_kind: cached.page_kind } : {}),
    };
  }

  const response = await fetchGeminiRoute("/api/translate-script", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  const result = await parseResponse(response);
  const cleaned: ScriptTranslateSuccess = {
    ...result,
    title: originalJapaneseTitle(result.title),
    lines: keepScriptTranslateLines(result.lines),
  };
  if (cleaned.lines.length > 0 && !pageTranslationNeedsRetry(cleaned)) {
    void setAnalysisCache("script-translate", material, cleaned);
  }
  return cleaned;
}

export function asTranslatePayload(result: ScriptTranslateSuccess): ScriptTranslatePayload {
  return {
    title: originalJapaneseTitle(result.title),
    lines: keepScriptTranslateLines(result.lines),
    ...(result.page_kind ? { page_kind: result.page_kind } : {}),
  };
}
