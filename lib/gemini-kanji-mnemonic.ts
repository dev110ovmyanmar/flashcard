import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  KANJI_MNEMONIC_SYSTEM_PROMPT,
  type KanjiMnemonicResponse,
  type KanjiRadical,
} from "@/src/constants/kanjiMnemonicPrompt";
import { cleanBurmeseField } from "@/lib/clean-burmese";
import { extractSingleKanji } from "@/lib/kanji-char";
import {
  fallbackRadicalMeaning,
  getKanjiComponents,
  pinKanjiRadicals,
  pinnedRadicalMeaning,
} from "@/lib/kanji-components";
import {
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  shouldTryNextJlptModel,
} from "@/lib/gemini-jlpt";

export const KANJI_MNEMONIC_DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const KANJI_MNEMONIC_GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
] as const;

const REQUEST_TIMEOUT_MS = 30_000;
const KANJI_MNEMONIC_MAX_OUTPUT_TOKENS = 2_048;
const MAX_RADICALS = 6;
const JLPT_LEVELS = new Set(["N5", "N4", "N3", "N2", "N1"]);

export const KANJI_MNEMONIC_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kanji: { type: Type.STRING },
    jlptLevel: { type: Type.STRING },
    meaningBurmese: { type: Type.STRING },
    radicals: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          symbol: { type: Type.STRING },
          meaningBurmese: { type: Type.STRING },
        },
        required: ["symbol", "meaningBurmese"],
      },
    },
    storyBurmese: { type: Type.STRING },
  },
  required: ["kanji", "jlptLevel", "meaningBurmese", "radicals", "storyBurmese"],
};

export type KanjiMnemonicGeminiResult =
  | { ok: true; payload: KanjiMnemonicResponse; rawText: string; model: string }
  | {
      ok: false;
      error: string;
      model: string;
      kind: "auth" | "billing" | "timeout" | "network" | "http" | "parse";
    };

export function kanjiMnemonicGeminiModelName(value: string | undefined): string {
  const trimmed = value?.trim().replace(/^models\//, "");
  if (trimmed && /^[A-Za-z0-9._-]{1,80}$/.test(trimmed)) return trimmed;
  return KANJI_MNEMONIC_DEFAULT_GEMINI_MODEL;
}

export function kanjiMnemonicGeminiModelChain(preferred: string | undefined): string[] {
  const primary = kanjiMnemonicGeminiModelName(preferred);
  return [primary, ...KANJI_MNEMONIC_GEMINI_FALLBACK_MODELS.filter((model) => model !== primary)];
}

export { extractSingleKanji };

export function shouldTryNextKanjiMnemonicModel(message: string): boolean {
  return shouldTryNextJlptModel(message);
}

export {
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stripLatinGlosses(text: string): string {
  return text
    .replace(/\(\s*[A-Za-z][^)]*\)/g, "")
    .replace(/[A-Za-z][A-Za-z'’-]*/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([။,.])/g, "$1")
    .trim();
}

function cleanLearnerBurmese(value: unknown): string {
  return stripLatinGlosses(cleanBurmeseField(value));
}

/** Drop textbook-style “this form means …” endings so the field stays a story. */
export function stripMnemonicMeta(text: string): string {
  if (!text) return "";
  const sentences = text
    .split(/(?<=[။!?])\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const kept = sentences.filter((sentence) => {
    const compact = sentence.replace(/\s+/g, "");
    if (/^ဤပုံစံ/.test(compact) || /^ဤသို့ဖြင့်/.test(compact)) return false;
    if (/မှတ်သားနိုင်သည်/.test(compact)) return false;
    if (/အဓိပ္ပာယ်ကိုဖြစ်ပေါ်စေသည်/.test(compact)) return false;
    if (/ဟုအဓိပ္ပာယ်ရသည်/.test(compact)) return false;
    if (/^ဒီလိုနဲ့/.test(compact) || /^ထို့ကြောင့်/.test(compact)) return false;
    return true;
  });
  const next = kept.join(" ").trim();
  return next || text.trim();
}

export function kanjiMnemonicUserPrompt(kanji: string): string {
  const parts = getKanjiComponents(kanji);
  const lines = parts
    .map((symbol) => {
      const pinned = pinnedRadicalMeaning(symbol);
      if (pinned) return `- ${symbol} = ${pinned}`;
      const hint = fallbackRadicalMeaning(symbol);
      return hint === "အစိတ်အပိုင်း"
        ? `- ${symbol} （意味は短いビルマ語。物語でもその意味を使う）`
        : `- ${symbol} = ${hint} （必要ならより自然なビルマ語に直してよい。物語ではカードと同じ意味を使う）`;
    })
    .join("\n");
  return [
    "次の漢字1字の部品は確定済みです。symbol と順番を変えないでください。",
    "指定JSONだけを返してください。画数・読み・熟語・英語は出さない。",
    "storyBurmese は解説ではなく、下の部品の意味が登場する短いビルマ語の物語にしてください。",
    "တစ်နေ့မှာ から始まる場面を書き、部品の意味を全部使い、漢字の意味が物語の結末の出来事になるようにしてください。",
    "意味の説明文や「ဒီလိုနဲ့」でまとめる文は書かないでください。",
    "",
    `漢字: ${kanji}`,
    "部品:",
    lines,
  ].join("\n");
}

function normalizeJlptLevel(value: unknown): string {
  const raw = asString(value).toUpperCase().replace(/\s+/g, "");
  if (JLPT_LEVELS.has(raw)) return raw;
  const matched = raw.match(/N[1-5]/);
  if (matched && JLPT_LEVELS.has(matched[0])) return matched[0];
  return "—";
}

function tidyRadicalSymbol(value: unknown): string {
  const raw = asString(value).replace(/\s+/g, "");
  if (!raw) return "";
  const chars = [...raw];
  if (chars.length === 1) return chars[0] ?? "";
  const han = chars.filter((char) => /\p{Script=Han}/u.test(char) || /[\u2E80-\u2EFF\u2F00-\u2FDF]/u.test(char));
  return han.slice(0, 2).join("");
}

function tidyRadicals(value: unknown): KanjiRadical[] {
  if (!Array.isArray(value)) return [];
  const rows: KanjiRadical[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const symbol = tidyRadicalSymbol(item.symbol ?? item.radical ?? item.part);
    const meaningBurmese = cleanLearnerBurmese(
      item.meaningBurmese ?? item.meaning_burmese ?? item.meaning ?? item.burmese,
    );
    if (!symbol || !meaningBurmese) continue;
    rows.push({ symbol, meaningBurmese });
    if (rows.length >= MAX_RADICALS) break;
  }
  return rows;
}

export function kanjiMnemonicFromGemini(
  payload: unknown,
  expectedKanji?: string,
): { payload: KanjiMnemonicResponse | null; rawText: string; error?: string } {
  if (typeof payload === "string") {
    const parsed = parseMnemonicJson(payload);
    if (!parsed) {
      return { payload: null, rawText: payload, error: "Gemini returned JSON that could not be parsed." };
    }
    return normalizeMnemonic(parsed, payload, expectedKanji);
  }

  if (!isRecord(payload)) {
    return { payload: null, rawText: "", error: "Gemini returned an empty response." };
  }
  if (isRecord(payload.error) && typeof payload.error.message === "string") {
    return { payload: null, rawText: "", error: payload.error.message };
  }

  if (
    typeof payload.kanji === "string" ||
    typeof payload.meaningBurmese === "string" ||
    typeof payload.meaning_burmese === "string" ||
    Array.isArray(payload.radicals)
  ) {
    return normalizeMnemonic(payload, safeJson(payload), expectedKanji);
  }

  const text = extractText(payload);
  if (!text) {
    return { payload: null, rawText: "", error: "Gemini returned no text for this kanji." };
  }
  const parsed = parseMnemonicJson(text);
  if (!parsed) {
    return { payload: null, rawText: text, error: "Gemini returned JSON that could not be parsed." };
  }
  return normalizeMnemonic(parsed, text, expectedKanji);
}

function parseMnemonicJson(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.search(/[{[]/);
  if (start < 0) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start)) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeMnemonic(
  value: Record<string, unknown>,
  rawText: string,
  expectedKanji?: string,
): { payload: KanjiMnemonicResponse | null; rawText: string; error?: string } {
  const kanji = extractSingleKanji(asString(value.kanji) || expectedKanji || "") ?? expectedKanji ?? "";
  const meaningBurmese = cleanLearnerBurmese(
    value.meaningBurmese ?? value.meaning_burmese ?? value.meaning,
  );
  const storyBurmese = stripMnemonicMeta(
    cleanLearnerBurmese(value.storyBurmese ?? value.story_burmese ?? value.story),
  );
  const radicals = pinKanjiRadicals(kanji, tidyRadicals(value.radicals ?? value.parts ?? value.components));
  const jlptLevel = normalizeJlptLevel(value.jlptLevel ?? value.jlpt_level ?? value.jlpt);

  if (!kanji || !/\p{Script=Han}/u.test(kanji)) {
    return { payload: null, rawText, error: "Gemini did not return a kanji." };
  }
  if (expectedKanji && kanji !== expectedKanji) {
    return { payload: null, rawText, error: "Gemini returned a different kanji." };
  }
  if (!meaningBurmese) {
    return { payload: null, rawText, error: "Gemini did not return a Burmese meaning." };
  }
  if (radicals.length === 0) {
    return { payload: null, rawText, error: "Gemini did not return a radical breakdown." };
  }
  if (!storyBurmese) {
    return { payload: null, rawText, error: "Gemini did not return a Burmese mnemonic story." };
  }

  return {
    payload: {
      kanji,
      jlptLevel,
      meaningBurmese,
      radicals: pinKanjiRadicals(kanji, radicals),
      storyBurmese,
    },
    rawText,
  };
}

function extractText(payload: Record<string, unknown>): string {
  if (typeof payload.text === "string" && payload.text.trim()) return payload.text.trim();
  if (typeof payload.output_text === "string" && payload.output_text.trim()) return payload.output_text.trim();
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const chunks: string[] = [];
  for (const candidate of candidates) {
    if (!isRecord(candidate) || !isRecord(candidate.content)) continue;
    const parts = Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
    for (const part of parts) {
      if (isRecord(part) && typeof part.text === "string") chunks.push(part.text);
    }
  }
  return chunks.join("").trim();
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function classifyError(
  message: string,
  error: unknown,
): "auth" | "billing" | "timeout" | "network" | "http" | "parse" {
  if (isGeminiAuthError(message)) return "auth";
  if (isGeminiBillingError(message)) return "billing";
  const name = error instanceof Error ? error.name : "";
  const combined = `${name} ${message}`;
  if (/timeout|timed out|abort/i.test(combined) || name === "AbortError") return "timeout";
  if (isNetworkOrTimeoutError(message)) return "network";
  if (isStructuredOutputError(message)) return "parse";
  return "http";
}

function sdkErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim()) {
    const raw = error.trim();
    if (/abort/i.test(raw)) {
      return `Gemini request timed out after ${REQUEST_TIMEOUT_MS / 1000}s. Try again.`;
    }
    return raw.slice(0, 400);
  }
  if (!isRecord(error)) return "Gemini request failed.";
  const nested = isRecord(error.error) ? error.error : null;
  const name = typeof error.name === "string" ? error.name : "";
  const message =
    (typeof error.message === "string" && error.message.trim() ? error.message.trim() : undefined) ??
    (typeof nested?.message === "string" && nested.message.trim() ? nested.message.trim() : undefined) ??
    (typeof error.status === "number" ? `Gemini returned ${error.status}` : undefined) ??
    "Gemini request failed.";
  if (name === "AbortError" || /abort/i.test(message)) {
    return `Gemini request timed out after ${REQUEST_TIMEOUT_MS / 1000}s. Try again.`;
  }
  return message.slice(0, 400);
}

function safeMessage(message: string): string {
  return message.replace(/key=[^&\s]+/gi, "key=…").slice(0, 400);
}

export async function callKanjiMnemonicGenerateContent(options: {
  apiKey: string;
  model: string;
  kanji: string;
  structured?: boolean;
}): Promise<KanjiMnemonicGeminiResult> {
  const { apiKey, model, structured = true } = options;
  const kanji = extractSingleKanji(options.kanji);
  if (!kanji) {
    return { ok: false, error: "Enter one kanji.", model, kind: "parse" };
  }

  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [
            { text: KANJI_MNEMONIC_SYSTEM_PROMPT },
            { text: kanjiMnemonicUserPrompt(kanji) },
          ],
        },
      ],
      config: {
        temperature: 0.7,
        maxOutputTokens: KANJI_MNEMONIC_MAX_OUTPUT_TOKENS,
        responseMimeType: "application/json",
        ...(structured ? { responseSchema: KANJI_MNEMONIC_RESPONSE_SCHEMA } : {}),
        httpOptions: { timeout: REQUEST_TIMEOUT_MS },
      },
    });

    const rawText = typeof response.text === "string" ? response.text : "";
    const parsed = kanjiMnemonicFromGemini(rawText || response, kanji);
    if (!parsed.payload) {
      return { ok: false, error: parsed.error || "Gemini returned an incomplete mnemonic.", model, kind: "parse" };
    }
    return { ok: true, payload: parsed.payload, rawText: parsed.rawText || rawText, model };
  } catch (error) {
    const message = sdkErrorMessage(error);
    const kind = classifyError(message, error);
    console.error("[Gemini Kanji Mnemonic] failed", { model, kind, message: safeMessage(message) });
    return { ok: false, error: message, model, kind };
  }
}
