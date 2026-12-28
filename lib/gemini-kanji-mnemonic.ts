import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  KANJI_MNEMONIC_SYSTEM_PROMPT,
  type KanjiMnemonicResponse,
  type KanjiRadical,
} from "@/src/constants/kanjiMnemonicPrompt";
import { cleanBurmeseField } from "@/lib/clean-burmese";
import { extractKanjiWord, hanCharactersInWord, isCompoundKanjiWord } from "@/lib/kanji-char";
import {
  fallbackRadicalMeaning,
  getKanjiComponents,
  pinMnemonicRadicals,
  pinnedRadicalMeaning,
} from "@/lib/kanji-components";
import { KANJI_GLOSS } from "@/lib/kanji-gloss";
import { cleanKanjiReading, kanjiFlashcardGlossMeaning, kanjiFlashcardReading } from "@/lib/kanji-to-flashcard";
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
const KANJI_MNEMONIC_MAX_OUTPUT_TOKENS = 3_072;
const MAX_RADICALS = 8;
const JLPT_LEVELS = new Set(["N5", "N4", "N3", "N2", "N1"]);

export const KANJI_MNEMONIC_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kanji: { type: Type.STRING },
    jlptLevel: { type: Type.STRING },
    reading: { type: Type.STRING },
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
    noteBurmese: { type: Type.STRING },
  },
  required: ["kanji", "jlptLevel", "reading", "meaningBurmese", "radicals", "noteBurmese"],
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

export { extractKanjiWord, extractSingleKanji } from "@/lib/kanji-char";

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

function stripUnexpectedScripts(text: string): string {
  return text
    .replace(/[^\p{Script=Myanmar}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{M}\p{N}\p{P}\p{Zs}ー]/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function cleanLearnerBurmese(value: unknown): string {
  return stripUnexpectedScripts(stripLatinGlosses(cleanBurmeseField(value)));
}

/** Drop textbook-style “this form means …” endings so the field stays a short note. */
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
    return true;
  });
  const next = kept.join(" ").trim();
  return next || text.trim();
}

function promptPartLine(symbol: string): string {
  const pinned = pinnedRadicalMeaning(symbol);
  if (pinned) return `- ${symbol} = ${pinned}`;
  const hint = fallbackRadicalMeaning(symbol);
  return hint === "အစိတ်အပိုင်း"
    ? `- ${symbol} （意味は短いビルマ語。覚え方でもその意味を使う）`
    : `- ${symbol} = ${hint} （必要ならより自然なビルマ語に直してよい。覚え方ではカードと同じ意味を使う）`;
}

export function kanjiMnemonicUserPrompt(kanji: string): string {
  const word = extractKanjiWord(kanji) ?? kanji;
  if (isCompoundKanjiWord(word)) {
    const hans = hanCharactersInWord(word);
    const lines = hans.map((symbol) => promptPartLine(symbol)).join("\n");
    return [
      "次の言葉の漢字は確定済みです。symbol と順番を変えないでください。",
      "指定JSONだけを返してください。画数・英語は出さない。",
      "kanji には入力の言葉をそのまま書く。",
      "radicals はこの漢字一覧と一致させる。各漢字の短いビルマ語の意味を書く。",
      "noteBurmese はN5ノートの赤い覚え方。各漢字の意味を出してから、言葉の意味へつなげる。",
      "reading には言葉の読みをひらがなで1つ書く。訓読み・音読みの一覧と関連語は書かない。長い物語は書かない。",
      "",
      `言葉: ${word}`,
      "漢字:",
      lines,
    ].join("\n");
  }

  const single = hanCharactersInWord(word)[0] ?? word;
  const parts = getKanjiComponents(single);
  const lines = parts.map((symbol) => promptPartLine(symbol)).join("\n");
  const gloss = KANJI_GLOSS[single];
  return [
    "次の漢字1字の部品は確定済みです。symbol と順番を変えないでください。",
    "指定JSONだけを返してください。画数・英語は出さない。",
    word === single
      ? "reading には単独でよく使う読みをひらがなで1つ書く。訓読み・音読みの一覧と関連語は出さない。"
      : `kanji には入力の言葉「${word}」をそのまま書く。reading にはその言葉の読みをひらがなで1つ書く。訓読み・音読みの一覧と関連語は出さない。`,
    "noteBurmese はN5ノートの赤い覚え方。まず形、次に部品、最後に意味。",
    word === single
      ? "絵に見える漢字なら何の絵かを言う。部品があるなら意味を全部使い、漢字の意味へつなげる。"
      : `部品の意味を全部使い、言葉「${word}」の意味へつなげてください。覚え方では入力の言葉を使う。`,
    "",
    word === single ? `漢字: ${single}` : `言葉: ${word}`,
    word === single ? "" : `漢字: ${single}`,
    gloss ? `参考意味: ${gloss.meaning}` : "",
    "部品:",
    lines,
  ]
    .filter(Boolean)
    .join("\n");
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
  const expected = expectedKanji ? extractKanjiWord(expectedKanji) : null;
  const returned = extractKanjiWord(asString(value.kanji) || expected || "");
  const kanji = returned ?? expected ?? "";
  const meaningBurmese =
    cleanLearnerBurmese(value.meaningBurmese ?? value.meaning_burmese ?? value.meaning) ||
    kanjiFlashcardGlossMeaning(kanji);
  const listReading = [
    ...(Array.isArray(value.kunyomi) ? value.kunyomi : []),
    ...(Array.isArray(value.onyomi) ? value.onyomi : []),
  ].find((item) => cleanKanjiReading(item));
  const reading =
    cleanKanjiReading(value.reading ?? value.yomi ?? value.readingKana ?? value.reading_kana) ||
    kanjiFlashcardReading(kanji) ||
    cleanKanjiReading(listReading);
  const noteBurmese = stripMnemonicMeta(
    cleanLearnerBurmese(
      value.noteBurmese ?? value.note_burmese ?? value.storyBurmese ?? value.story_burmese ?? value.story ?? value.note,
    ),
  );
  const radicals = pinMnemonicRadicals(kanji, tidyRadicals(value.radicals ?? value.parts ?? value.components));
  const jlptLevel = normalizeJlptLevel(value.jlptLevel ?? value.jlpt_level ?? value.jlpt);

  if (!kanji || !extractKanjiWord(kanji)) {
    return { payload: null, rawText, error: "Gemini did not return a kanji." };
  }
  if (expected && kanji !== expected) {
    return { payload: null, rawText, error: "Gemini returned a different kanji." };
  }
  if (!meaningBurmese) {
    return { payload: null, rawText, error: "Gemini did not return a Burmese meaning." };
  }
  if (!reading) {
    return { payload: null, rawText, error: "Gemini did not return a reading." };
  }
  if (radicals.length === 0) {
    return { payload: null, rawText, error: "Gemini did not return a radical breakdown." };
  }
  if (!noteBurmese) {
    return { payload: null, rawText, error: "Gemini did not return a Burmese memory note." };
  }

  return {
    payload: {
      kanji,
      jlptLevel,
      reading,
      meaningBurmese,
      radicals: pinMnemonicRadicals(kanji, radicals),
      noteBurmese,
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
  const kanji = extractKanjiWord(options.kanji);
  if (!kanji) {
    return { ok: false, error: "Enter a kanji or a word that contains kanji.", model, kind: "parse" };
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
        temperature: 0.35,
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
