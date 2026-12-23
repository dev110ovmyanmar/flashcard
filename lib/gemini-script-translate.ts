import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { cleanBurmeseField } from "@/lib/clean-burmese";
import {
  cleanImageBase64,
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  normalizeImageMimeType,
  shouldTryNextJlptModel,
} from "@/lib/gemini-jlpt";
import { withGeminiTransientRetry } from "@/lib/gemini-retry";
import { scriptGeminiModelChain, scriptGeminiModelName } from "@/lib/gemini-script";
import {
  isUntranslatedTitleLine,
  japaneseCharCount,
  looksLikeScriptSentence,
  myanmarCharCount,
  originalJapaneseTitle,
} from "@/lib/script-translate-sheet";
import {
  SCRIPT_TRANSLATE_SYSTEM_PROMPT,
  type ScriptTranslateLine,
  type ScriptTranslateLineKind,
  type ScriptTranslatePayload,
} from "@/src/constants/scriptTranslatePrompt";

export const SCRIPT_TRANSLATE_DEFAULT_MODEL = "gemini-3.5-flash-lite";
const REQUEST_TIMEOUT_MS = 70_000;
const SCRIPT_TRANSLATE_MAX_OUTPUT_TOKENS = 16_384;
const MAX_PAGE_CHARS = 12_000;

const LINE_KINDS = new Set<ScriptTranslateLineKind>([
  "header",
  "section",
  "scene",
  "dialogue",
  "narration",
  "question",
  "option",
  "answer",
  "note",
]);

export const SCRIPT_TRANSLATE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    page_kind: { type: Type.STRING },
    lines: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING },
          number: { type: Type.STRING },
          speaker: { type: Type.STRING },
          japanese: { type: Type.STRING },
          burmese: { type: Type.STRING },
        },
        required: ["kind", "number", "speaker", "japanese", "burmese"],
      },
    },
  },
  required: ["title", "lines", "page_kind"],
};

export type ScriptTranslateCallResult =
  | { ok: true; payload: ScriptTranslatePayload; rawText: string; model: string }
  | {
      ok: false;
      error: string;
      model: string;
      kind: "auth" | "billing" | "timeout" | "network" | "http" | "parse";
    };

export function scriptTranslateModelChain(preferred: string | undefined): string[] {
  return scriptGeminiModelChain(preferred || SCRIPT_TRANSLATE_DEFAULT_MODEL);
}

export function normalizeTranslatePageText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim().slice(0, MAX_PAGE_CHARS);
}

export async function callScriptTranslateGenerateContent(options: {
  apiKey: string;
  model: string;
  pageText?: string;
  imageBase64?: string;
  mimeType?: string;
  structured?: boolean;
}): Promise<ScriptTranslateCallResult> {
  const { apiKey, model, structured = true } = options;
  const pageText = options.pageText ? normalizeTranslatePageText(options.pageText) : "";
  const imageBase64 = options.imageBase64 ? cleanImageBase64(options.imageBase64) : "";
  const mimeType = options.mimeType ? normalizeImageMimeType(options.mimeType) : "image/jpeg";

  if (!pageText && !imageBase64) {
    return { ok: false, error: "Choose a listening script PDF first.", model, kind: "parse" };
  }

  const ai = new GoogleGenAI({ apiKey });
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: SCRIPT_TRANSLATE_SYSTEM_PROMPT },
  ];

  if (imageBase64) {
    parts.push({
      text: "次の画像は日本語の聴解スクリプト／試験ページです。各行の japanese と burmese を対応させて JSON で返してください。要約せず、話者ラベルと設問を残してください。見出しは訳さず、burmese は必ずミャンマー文字にしてください。日本語を burmese にコピーしないでください。",
    });
    parts.push({ inlineData: { mimeType, data: imageBase64 } });
  }

  if (pageText) {
    parts.push({
      text: `次の日本語テキストは聴解スクリプトの1ページです。各行の japanese と burmese を対応させて JSON で返してください。要約せず、話者ラベルと設問を残してください。見出しは訳さず、burmese は必ずミャンマー文字にしてください。日本語を burmese にコピーしないでください。\n\n---\n${pageText}\n---`,
    });
  }

  try {
    const response = await withGeminiTransientRetry("Gemini Script Translate", () =>
      ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          temperature: 0.1,
          maxOutputTokens: SCRIPT_TRANSLATE_MAX_OUTPUT_TOKENS,
          responseMimeType: "application/json",
          ...(structured ? { responseSchema: SCRIPT_TRANSLATE_RESPONSE_SCHEMA } : {}),
          httpOptions: { timeout: REQUEST_TIMEOUT_MS },
        },
      }),
    );

    const rawText = typeof response.text === "string" ? response.text : "";
    const parsed = payloadFromScriptTranslate(rawText || response);
    if (parsed.error && parsed.lines.length === 0 && parsed.page_kind !== "empty" && parsed.page_kind !== "other") {
      return { ok: false, error: parsed.error, model, kind: "parse" };
    }
    return {
      ok: true,
      payload: {
        title: parsed.title,
        lines: parsed.lines,
        ...(parsed.page_kind ? { page_kind: parsed.page_kind } : {}),
      },
      rawText: parsed.rawText || rawText,
      model,
    };
  } catch (error) {
    const message = sdkErrorMessage(error);
    return { ok: false, error: message, model, kind: classifyError(message, error) };
  }
}

export function payloadFromScriptTranslate(payload: unknown): ScriptTranslatePayload & {
  rawText: string;
  error?: string;
} {
  const empty: ScriptTranslatePayload & { rawText: string; error?: string } = {
    title: "",
    lines: [],
    rawText: "",
  };

  if (typeof payload === "string") {
    const parsed = parseModelJson(payload);
    if (!parsed) return { ...empty, rawText: payload, error: "Gemini returned JSON that could not be parsed." };
    return { ...parsed, rawText: payload };
  }

  if (!isRecord(payload)) {
    return { ...empty, error: "Gemini returned an empty response." };
  }
  if (isRecord(payload.error) && typeof payload.error.message === "string") {
    return { ...empty, error: payload.error.message };
  }

  const normalized = normalizePayload(payload);
  if (normalized) return { ...normalized, rawText: safeJson(payload) };

  const text = extractText(payload);
  if (!text) return { ...empty, error: "Gemini returned no text for this script page." };
  const parsed = parseModelJson(text);
  if (!parsed) return { ...empty, rawText: text, error: "Gemini returned JSON that could not be parsed." };
  return { ...parsed, rawText: text };
}

export function shouldTryNextTranslateModel(message: string): boolean {
  return shouldTryNextJlptModel(message);
}

export { isGeminiAuthError, isGeminiBillingError, isGeminiQuotaError, isNetworkOrTimeoutError, isStructuredOutputError };
export { scriptGeminiModelName };

function parseModelJson(text: string): ScriptTranslatePayload | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return normalizePayload(JSON.parse(trimmed) as unknown);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return normalizePayload(JSON.parse(trimmed.slice(start, end + 1)) as unknown);
    } catch {
      return null;
    }
  }
}

function normalizePayload(value: unknown): ScriptTranslatePayload | null {
  if (!isRecord(value)) return null;
  const linesRaw = Array.isArray(value.lines) ? value.lines : Array.isArray(value.items) ? value.items : [];
  const lines = linesRaw.map(normalizeLine).filter((line): line is ScriptTranslateLine => Boolean(line));
  const pageKind = asPageKind(value.page_kind ?? value.pageKind);
  if (lines.length === 0 && !pageKind && typeof value.title !== "string") return null;
  const normalizedLines = lines.map((line) =>
    isUntranslatedTitleLine(line) ? { ...line, burmese: "" } : line,
  );
  const rawTitle = asString(value.title);
  const sceneTitle = looksLikeScriptSentence(rawTitle) ? rawTitle : "";
  const withScene = sceneTitle && !normalizedLines.some((line) => line.japanese.includes(sceneTitle))
    ? [
        {
          kind: "scene" as const,
          number: "",
          speaker: "",
          japanese: sceneTitle,
          burmese: "",
        },
        ...normalizedLines,
      ]
    : normalizedLines;
  const cleanedTitle = originalJapaneseTitle(rawTitle);
  const heading = withScene.find((line) => isUntranslatedTitleLine(line))?.japanese.trim() || "";
  return {
    title: japaneseCharCount(cleanedTitle) >= 2 ? cleanedTitle : heading || cleanedTitle,
    lines: withScene,
    ...(pageKind ? { page_kind: pageKind } : {}),
  };
}

function hasUnexpectedLetters(text: string): boolean {
  for (const char of text) {
    if (!/\p{L}/u.test(char)) continue;
    if (myanmarCharCount(char) > 0) continue;
    if (japaneseCharCount(char) > 0) continue;
    if (/[A-Za-z]/u.test(char)) continue;
    return true;
  }
  return false;
}

export function sanitizeTranslateBurmese(text: string): string {
  const cleaned = cleanBurmeseField(text);
  if (!cleaned) return "";
  if (myanmarCharCount(cleaned) === 0) return "";
  const withoutJapanese =
    japaneseCharCount(cleaned) === 0
      ? cleaned
      : cleaned
          .replace(/[\u3040-\u30ff\u3400-\u9fff]+/gu, "")
          .replace(/[ \t]{2,}/g, " ")
          .trim();
  if (!withoutJapanese || myanmarCharCount(withoutJapanese) === 0) return "";
  if (hasUnexpectedLetters(withoutJapanese)) return "";
  return withoutJapanese;
}

function normalizeLine(value: unknown): ScriptTranslateLine | null {
  if (!isRecord(value)) return null;
  const japanese = asString(value.japanese ?? value.jp ?? value.script ?? value.text);
  const burmese = sanitizeTranslateBurmese(asString(value.burmese ?? value.myanmar ?? value.translation ?? value.my));
  if (!japanese && !burmese) return null;
  return {
    kind: asKind(value.kind ?? value.role),
    number: asString(value.number ?? value.no ?? value.item),
    speaker: asString(value.speaker ?? value.label),
    japanese,
    burmese,
  };
}

function asKind(value: unknown): ScriptTranslateLineKind {
  const text = asString(value).toLowerCase();
  if (LINE_KINDS.has(text as ScriptTranslateLineKind)) return text as ScriptTranslateLineKind;
  return "dialogue";
}

function asPageKind(value: unknown): ScriptTranslatePayload["page_kind"] | undefined {
  const text = asString(value).toLowerCase();
  if (text === "script" || text === "empty" || text === "other") return text;
  return undefined;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function extractText(payload: Record<string, unknown>): string {
  if (typeof payload.text === "string" && payload.text.trim()) return payload.text.trim();
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const chunks: string[] = [];
  for (const candidate of candidates) {
    if (!isRecord(candidate) || !isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) continue;
    for (const part of candidate.content.parts) {
      if (isRecord(part) && typeof part.text === "string" && part.text.trim()) chunks.push(part.text);
    }
  }
  return chunks.join("\n").trim();
}

function classifyError(
  message: string,
  error: unknown,
): "auth" | "billing" | "timeout" | "network" | "http" | "parse" {
  if (isGeminiAuthError(message)) return "auth";
  if (isGeminiBillingError(message)) return "billing";
  if (isNetworkOrTimeoutError(message)) {
    const name = error instanceof Error ? error.name : "";
    if (/timeout|abort/i.test(`${name} ${message}`)) return "timeout";
    return "network";
  }
  if (isStructuredOutputError(message)) return "parse";
  return "http";
}

function sdkErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error.trim().slice(0, 400);
  if (!isRecord(error)) return "Gemini request failed.";
  const nested = isRecord(error.error) ? error.error : null;
  const status = typeof error.status === "number" ? error.status : undefined;
  const message =
    (typeof error.message === "string" && error.message.trim()) ||
    (nested && typeof nested.message === "string" && nested.message.trim()) ||
    (status != null ? `Gemini returned ${status}` : "") ||
    "Gemini request failed.";
  if (status != null && !message.includes(String(status))) {
    return `${message} (${status})`.slice(0, 800);
  }
  return message.slice(0, 800);
}
