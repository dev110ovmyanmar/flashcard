import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { cleanAnnotateVocabItem, isAnnotateVocabOnly } from "@/lib/annotate-vocab-only";
import { cleanBurmeseField } from "@/lib/clean-burmese";
import {
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  shouldTryNextJlptModel,
} from "@/lib/gemini-jlpt";
import { withGeminiTransientRetry } from "@/lib/gemini-retry";
import { scriptGeminiModelChain, scriptGeminiModelName } from "@/lib/gemini-script";
import {
  ANNOTATE_PDF_SYSTEM_PROMPT,
  annotatePdfUserPrompt,
  type AnnotateKaiwaLine,
  type AnnotatePdfPage,
  type AnnotatePdfPayload,
  type AnnotateVocabItem,
} from "@/src/constants/annotatePdfPrompt";

/** Reuse Sumi's Flash-Lite default. gemini-2.5-flash is retired on this key. */
export const ANNOTATE_PDF_DEFAULT_MODEL = "gemini-3.5-flash-lite";
const REQUEST_TIMEOUT_MS = 90_000;
const ANNOTATE_PDF_MAX_OUTPUT_TOKENS = 32_768;
const MAX_VOCAB = 48;
const MAX_KAIWA = 24;

export const ANNOTATE_PDF_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    pages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pageNumber: { type: Type.NUMBER },
          originalSummary: { type: Type.STRING },
          vocabList: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                word: { type: Type.STRING },
                reading: { type: Type.STRING },
                burmeseMeaning: { type: Type.STRING },
              },
              required: ["word", "reading", "burmeseMeaning"],
            },
          },
          kaiwaLines: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speaker: { type: Type.STRING },
                japanese: { type: Type.STRING },
                burmese: { type: Type.STRING },
              },
              required: ["speaker", "japanese", "burmese"],
            },
          },
        },
        required: ["pageNumber", "originalSummary", "vocabList", "kaiwaLines"],
      },
    },
  },
  required: ["pages"],
};

export type AnnotatePdfCallResult =
  | { ok: true; payload: AnnotatePdfPayload; rawText: string; model: string }
  | {
      ok: false;
      error: string;
      model: string;
      kind: "auth" | "billing" | "timeout" | "network" | "http" | "parse";
    };

export function annotatePdfModelChain(preferred: string | undefined): string[] {
  return scriptGeminiModelChain(preferred || ANNOTATE_PDF_DEFAULT_MODEL);
}

export async function callAnnotatePdfGenerateContent(options: {
  apiKey: string;
  model: string;
  pdfBase64: string;
  pageNumbers: number[];
  structured?: boolean;
}): Promise<AnnotatePdfCallResult> {
  const { apiKey, model, structured = true } = options;
  const pdfBase64 = options.pdfBase64.replace(/\s+/g, "");
  if (!pdfBase64) {
    return { ok: false, error: "Choose a Japanese textbook PDF first.", model, kind: "parse" };
  }

  const ai = new GoogleGenAI({ apiKey });
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: ANNOTATE_PDF_SYSTEM_PROMPT },
    { text: annotatePdfUserPrompt(options.pageNumbers) },
    { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
  ];

  try {
    const response = await withGeminiTransientRetry("Gemini PDF Annotator", () =>
      ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          temperature: 0.2,
          maxOutputTokens: ANNOTATE_PDF_MAX_OUTPUT_TOKENS,
          responseMimeType: "application/json",
          ...(structured ? { responseSchema: ANNOTATE_PDF_RESPONSE_SCHEMA } : {}),
          httpOptions: { timeout: REQUEST_TIMEOUT_MS },
        },
      }),
    );

    const rawText = typeof response.text === "string" ? response.text : "";
    const parsed = payloadFromAnnotatePdf(rawText || response, options.pageNumbers);
    if (parsed.error && parsed.pages.length === 0) {
      return { ok: false, error: parsed.error, model, kind: "parse" };
    }
    return {
      ok: true,
      payload: { pages: parsed.pages },
      rawText: parsed.rawText || rawText,
      model,
    };
  } catch (error) {
    const message = sdkErrorMessage(error);
    return { ok: false, error: message, model, kind: classifyError(message, error) };
  }
}

export function payloadFromAnnotatePdf(
  payload: unknown,
  expectedPages: number[] = [],
): AnnotatePdfPayload & { rawText: string; error?: string } {
  const empty: AnnotatePdfPayload & { rawText: string; error?: string } = {
    pages: [],
    rawText: "",
  };

  if (typeof payload === "string") {
    const parsed = parseModelJson(payload, expectedPages);
    if (!parsed) return { ...empty, rawText: payload, error: "Gemini returned JSON that could not be parsed." };
    return { ...parsed, rawText: payload };
  }

  if (!isRecord(payload)) {
    return { ...empty, error: "Gemini returned an empty response." };
  }
  if (isRecord(payload.error) && typeof payload.error.message === "string") {
    return { ...empty, error: payload.error.message };
  }

  const normalized = normalizePayload(payload, expectedPages);
  if (normalized) return { ...normalized, rawText: safeJson(payload) };

  const text = extractText(payload);
  if (!text) return { ...empty, error: "Gemini returned no annotation for this PDF." };
  const parsed = parseModelJson(text, expectedPages);
  if (!parsed) return { ...empty, rawText: text, error: "Gemini returned JSON that could not be parsed." };
  return { ...parsed, rawText: text };
}

export function shouldTryNextAnnotateModel(message: string): boolean {
  return shouldTryNextJlptModel(message);
}

export {
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  scriptGeminiModelName,
};

function parseModelJson(text: string, expectedPages: number[]): AnnotatePdfPayload | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return normalizePayload(JSON.parse(trimmed) as unknown, expectedPages);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) {
      const arrayStart = trimmed.indexOf("[");
      const arrayEnd = trimmed.lastIndexOf("]");
      if (arrayStart < 0 || arrayEnd <= arrayStart) return null;
      try {
        return normalizePayload(JSON.parse(trimmed.slice(arrayStart, arrayEnd + 1)) as unknown, expectedPages);
      } catch {
        return null;
      }
    }
    try {
      return normalizePayload(JSON.parse(trimmed.slice(start, end + 1)) as unknown, expectedPages);
    } catch {
      return null;
    }
  }
}

function normalizePayload(value: unknown, expectedPages: number[]): AnnotatePdfPayload | null {
  const pagesRaw = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.pages)
      ? value.pages
      : isRecord(value) && Array.isArray(value.results)
        ? value.results
        : null;
  if (!pagesRaw) return null;

  const pages = pagesRaw
    .map((page, index) => normalizePage(page, expectedPages[index]))
    .filter((page): page is AnnotatePdfPage => Boolean(page));
  if (pages.length === 0) return null;
  return { pages: alignPageNumbers(pages, expectedPages) };
}

function alignPageNumbers(pages: AnnotatePdfPage[], expectedPages: number[]): AnnotatePdfPage[] {
  if (expectedPages.length === 0) return pages;
  return pages.map((page, index) => {
    const expected = expectedPages[index];
    if (expected == null) return page;
    if (expectedPages.includes(page.pageNumber)) return page;
    return { ...page, pageNumber: expected };
  });
}

function normalizePage(value: unknown, fallbackPage?: number): AnnotatePdfPage | null {
  if (!isRecord(value)) return null;
  const pageNumber = asPageNumber(value.pageNumber ?? value.page ?? value.page_number) ?? fallbackPage ?? 0;
  const originalSummary = asString(value.originalSummary ?? value.original_summary ?? value.summary ?? value.title);
  const vocabList = asArray(value.vocabList ?? value.vocab_list ?? value.vocabulary)
    .map(normalizeVocab)
    .filter((item): item is AnnotateVocabItem => Boolean(item))
    .map(cleanAnnotateVocabItem)
    .filter((item) => item.word && isAnnotateVocabOnly(item.word))
    .slice(0, MAX_VOCAB);
  const kaiwaLines = asArray(value.kaiwaLines ?? value.kaiwa_lines ?? value.kaiwa ?? value.dialogue)
    .map(normalizeKaiwa)
    .filter((item): item is AnnotateKaiwaLine => Boolean(item))
    .slice(0, MAX_KAIWA);

  if (!pageNumber && !originalSummary && vocabList.length === 0 && kaiwaLines.length === 0) {
    return null;
  }

  return {
    pageNumber: pageNumber || fallbackPage || 1,
    originalSummary,
    vocabList,
    kaiwaLines,
  };
}

function normalizeVocab(value: unknown): AnnotateVocabItem | null {
  if (!isRecord(value)) return null;
  const word = asString(value.word ?? value.kanji ?? value.term);
  const reading = asString(value.reading ?? value.hiragana);
  const burmeseMeaning = cleanBurmeseField(
    asString(value.burmeseMeaning ?? value.burmese_meaning ?? value.meaning_burmese ?? value.meaning),
  );
  if (!word || !burmeseMeaning) return null;
  return { word, reading, burmeseMeaning };
}

function normalizeKaiwa(value: unknown): AnnotateKaiwaLine | null {
  if (!isRecord(value)) return null;
  const speaker = asString(value.speaker ?? value.name ?? value.role);
  const japanese = asString(value.japanese ?? value.ja ?? value.text ?? value.line);
  const burmese = cleanBurmeseField(
    asString(value.burmese ?? value.burmeseTranslation ?? value.translation ?? value.myanmar),
  );
  if (!japanese || !burmese) return null;
  return { speaker, japanese, burmese };
}

function asPageNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(1, Math.round(value));
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Math.max(1, Number(value.trim()));
  return null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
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
