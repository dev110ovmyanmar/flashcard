import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  SCRIPT_ANALYZE_SYSTEM_PROMPT,
  type JlptLevel,
  type ScriptAnalyzePayload,
  type ScriptGrammarItem,
  type ScriptVocabItem,
} from "@/src/constants/scriptPrompt";
import { stripForeignGlosses } from "@/lib/clean-burmese";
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

/** Primary model for script text analysis — Flash-Lite for lowest latency. */
export const SCRIPT_DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const SCRIPT_GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
] as const;

const REQUEST_TIMEOUT_MS = 60_000;
/** Higher budget so fuller vocab + grammar lists are not truncated mid-JSON. */
const SCRIPT_MAX_OUTPUT_TOKENS = 32_768;
const MAX_SCRIPT_CHARS = 28_000;

export const SCRIPT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    script_text: {
      type: Type.STRING,
      description: "Full Japanese script / dialogue with speaker labels; 漢字《ひらがな》 when useful",
    },
    translation_burmese: {
      type: Type.STRING,
      description: "Full natural Burmese translation of the entire conversation / narration",
    },
    question_text: {
      type: Type.STRING,
      description: "Listening comprehension question in Japanese; empty if none",
    },
    correct_answer: {
      type: Type.STRING,
      description: "Short correct answer in Japanese; empty if no question",
    },
    correct_answer_burmese: {
      type: Type.STRING,
      description: "Short correct answer in natural Burmese; empty if no question",
    },
    answer_analysis_burmese: {
      type: Type.STRING,
      description:
        "Deep sensei-style Burmese analysis of why the answer is correct, citing dialogue clues",
    },
    vocabulary: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          word: { type: Type.STRING },
          reading: { type: Type.STRING },
          meaning_burmese: { type: Type.STRING },
          explanation_burmese: { type: Type.STRING },
          example_sentence: { type: Type.STRING },
          jlpt_level: {
            type: Type.STRING,
            description: 'Estimated JLPT level: "N1"|"N2"|"N3"|"N4"|"N5"|""',
          },
        },
        required: [
          "word",
          "reading",
          "meaning_burmese",
          "explanation_burmese",
          "example_sentence",
          "jlpt_level",
        ],
      },
    },
    grammar: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pattern: { type: Type.STRING },
          reading: { type: Type.STRING },
          explanation_burmese: { type: Type.STRING },
          usage_in_script: { type: Type.STRING },
          usage_burmese: { type: Type.STRING },
          nuance_burmese: { type: Type.STRING },
          context_example: { type: Type.STRING },
          jlpt_level: {
            type: Type.STRING,
            description: 'Estimated JLPT level: "N1"|"N2"|"N3"|"N4"|"N5"|""',
          },
        },
        required: [
          "pattern",
          "reading",
          "explanation_burmese",
          "usage_in_script",
          "usage_burmese",
          "nuance_burmese",
          "context_example",
          "jlpt_level",
        ],
      },
    },
    page_kind: { type: Type.STRING },
  },
  required: [
    "script_text",
    "translation_burmese",
    "question_text",
    "correct_answer",
    "correct_answer_burmese",
    "answer_analysis_burmese",
    "vocabulary",
    "grammar",
    "page_kind",
  ],
};

export type ScriptGeminiCallResult =
  | { ok: true; payload: ScriptAnalyzePayload; rawText: string; model: string }
  | {
      ok: false;
      error: string;
      model: string;
      kind: "auth" | "billing" | "timeout" | "network" | "http" | "parse";
    };

export function scriptGeminiModelName(value: string | undefined): string {
  const trimmed = value?.trim().replace(/^models\//, "");
  if (trimmed && /^[A-Za-z0-9._-]{1,80}$/.test(trimmed)) return trimmed;
  return SCRIPT_DEFAULT_GEMINI_MODEL;
}

export function scriptGeminiModelChain(preferred: string | undefined): string[] {
  const primary = scriptGeminiModelName(preferred);
  return [primary, ...SCRIPT_GEMINI_FALLBACK_MODELS.filter((model) => model !== primary)];
}

export function normalizeScriptText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim().slice(0, MAX_SCRIPT_CHARS);
}

export async function callScriptGenerateContent(options: {
  apiKey: string;
  model: string;
  scriptText?: string;
  imageBase64?: string;
  mimeType?: string;
  structured?: boolean;
}): Promise<ScriptGeminiCallResult> {
  const { apiKey, model, structured = true } = options;
  const scriptText = options.scriptText ? normalizeScriptText(options.scriptText) : "";
  const imageBase64 = options.imageBase64 ? cleanImageBase64(options.imageBase64) : "";
  const mimeType = options.mimeType ? normalizeImageMimeType(options.mimeType) : "image/jpeg";

  if (!scriptText && !imageBase64) {
    return { ok: false, error: "Paste a script or choose a photo first.", model, kind: "parse" };
  }

  console.info(
    "[Gemini Script] request",
    JSON.stringify({
      model,
      structured,
      scriptChars: scriptText.length,
      hasImage: Boolean(imageBase64),
      mimeType: imageBase64 ? mimeType : undefined,
      base64Chars: imageBase64.length || undefined,
      timeoutMs: REQUEST_TIMEOUT_MS,
      apiKeyPresent: Boolean(apiKey),
    }),
  );

  const ai = new GoogleGenAI({ apiKey });

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: SCRIPT_ANALYZE_SYSTEM_PROMPT },
  ];

  if (imageBase64) {
    parts.push({
      text: "次の画像は日本語の聴解スクリプト／学習テキストです。画像を読み取り、script_text（読みやすい全文）・translation_burmese（魅力的な全文ビルマ語訳）・question_text / correct_answer / correct_answer_burmese / answer_analysis_burmese（設問があれば正解分析）・vocabulary・grammar をすべてJSONで返してください。会話は途中で切らず、一部だけに絞らないでください。",
    });
    parts.push({
      inlineData: {
        mimeType,
        data: imageBase64,
      },
    });
  }

  if (scriptText) {
    parts.push({
      text: `次の日本語スクリプトを分析し、script_text・translation_burmese・question_text・correct_answer・correct_answer_burmese・answer_analysis_burmese・vocabulary・grammar をすべてJSONで返してください。script_text は話者ごとに改行した読みやすい台本にし、translation_burmese は会話全体の自然で読みたくなるビルマ語全文訳です。設問があれば正解と根拠を answer_analysis_burmese で深く解説し、なければそれらの欄は空文字にしてください。語彙・文法はできるだけすべて列挙し、一部だけに絞らないでください。\n\n---\n${scriptText}\n---`,
    });
  }

  try {
    const response = await withGeminiTransientRetry("Gemini Script", () =>
      ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts,
          },
        ],
        config: {
          temperature: 0.1,
          maxOutputTokens: SCRIPT_MAX_OUTPUT_TOKENS,
          responseMimeType: "application/json",
          ...(structured ? { responseSchema: SCRIPT_RESPONSE_SCHEMA } : {}),
          httpOptions: { timeout: REQUEST_TIMEOUT_MS },
        },
      }),
    );

    const rawText = typeof response.text === "string" ? response.text : "";
    const parsed = payloadFromScriptGemini(rawText || response);

    if (parsed.error && parsed.vocabulary.length === 0 && parsed.grammar.length === 0) {
      console.error("[Gemini Script] parse failed", {
        model,
        message: parsed.error,
        rawSnippet: (parsed.rawText || rawText).slice(0, 500),
      });
      return { ok: false, error: parsed.error, model, kind: "parse" };
    }

    const pageKind = extractScriptPageKind(parsed.rawText || rawText, parsed);
    return {
      ok: true,
      payload: {
        script_text: parsed.script_text,
        translation_burmese: parsed.translation_burmese,
        question_text: parsed.question_text,
        correct_answer: parsed.correct_answer,
        correct_answer_burmese: parsed.correct_answer_burmese,
        answer_analysis_burmese: parsed.answer_analysis_burmese,
        vocabulary: parsed.vocabulary,
        grammar: parsed.grammar,
        ...(pageKind ? { page_kind: pageKind } : {}),
      },
      rawText: parsed.rawText || rawText,
      model,
    };
  } catch (error) {
    const message = scriptSdkErrorMessage(error);
    const kind = classifyScriptError(message, error);
    console.error("[Gemini Script] call failed", {
      model,
      kind,
      message: safeMessage(message),
    });
    return { ok: false, error: message, model, kind };
  }
}

export function payloadFromScriptGemini(payload: unknown): {
  script_text: string;
  translation_burmese: string;
  question_text: string;
  correct_answer: string;
  correct_answer_burmese: string;
  answer_analysis_burmese: string;
  vocabulary: ScriptVocabItem[];
  grammar: ScriptGrammarItem[];
  rawText: string;
  error?: string;
} {
  const empty = {
    script_text: "",
    translation_burmese: "",
    question_text: "",
    correct_answer: "",
    correct_answer_burmese: "",
    answer_analysis_burmese: "",
    vocabulary: [] as ScriptVocabItem[],
    grammar: [] as ScriptGrammarItem[],
  };

  if (typeof payload === "string") {
    const parsed = parseModelJson(payload);
    if (!parsed) {
      return {
        ...empty,
        rawText: payload,
        error: "Gemini returned JSON that could not be parsed.",
      };
    }
    return {
      script_text: parsed.script_text,
      translation_burmese: parsed.translation_burmese,
      question_text: parsed.question_text,
      correct_answer: parsed.correct_answer,
      correct_answer_burmese: parsed.correct_answer_burmese,
      answer_analysis_burmese: parsed.answer_analysis_burmese,
      vocabulary: parsed.vocabulary,
      grammar: parsed.grammar,
      rawText: payload,
    };
  }

  if (!isRecord(payload)) {
    return {
      ...empty,
      rawText: "",
      error: "Gemini returned an empty response.",
    };
  }
  if (isRecord(payload.error) && typeof payload.error.message === "string") {
    return {
      ...empty,
      rawText: "",
      error: payload.error.message,
    };
  }

  const normalizedObject = normalizeScriptValue(payload);
  if (normalizedObject) {
    return {
      script_text: normalizedObject.script_text,
      translation_burmese: normalizedObject.translation_burmese,
      question_text: normalizedObject.question_text,
      correct_answer: normalizedObject.correct_answer,
      correct_answer_burmese: normalizedObject.correct_answer_burmese,
      answer_analysis_burmese: normalizedObject.answer_analysis_burmese,
      vocabulary: normalizedObject.vocabulary,
      grammar: normalizedObject.grammar,
      rawText: safeJson(payload),
    };
  }

  const text = extractText(payload);
  if (!text) {
    return {
      ...empty,
      rawText: "",
      error: "Gemini returned no text for this script.",
    };
  }

  const parsed = parseModelJson(text);
  if (!parsed) {
    return {
      ...empty,
      rawText: text,
      error: "Gemini returned JSON that could not be parsed.",
    };
  }

  return {
    script_text: parsed.script_text,
    translation_burmese: parsed.translation_burmese,
    question_text: parsed.question_text,
    correct_answer: parsed.correct_answer,
    correct_answer_burmese: parsed.correct_answer_burmese,
    answer_analysis_burmese: parsed.answer_analysis_burmese,
    vocabulary: parsed.vocabulary,
    grammar: parsed.grammar,
    rawText: text,
  };
}

export function shouldTryNextScriptModel(message: string): boolean {
  return shouldTryNextJlptModel(message);
}

export {
  cleanImageBase64,
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  normalizeImageMimeType,
};

function parseModelJson(text: string): ScriptAnalyzePayload | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.search(/[{[]/);
  if (start < 0) return null;
  try {
    return normalizeScriptValue(JSON.parse(candidate.slice(start)) as unknown);
  } catch {
    return null;
  }
}

function extractScriptPageKind(
  rawText: string,
  parsed: {
    script_text: string;
    translation_burmese: string;
    question_text: string;
    correct_answer: string;
    correct_answer_burmese: string;
    answer_analysis_burmese: string;
    vocabulary: ScriptVocabItem[];
    grammar: ScriptGrammarItem[];
  },
): ScriptAnalyzePayload["page_kind"] | undefined {
  try {
    const start = rawText.search(/[{[]/);
    if (start >= 0) {
      const root = JSON.parse(rawText.slice(start)) as unknown;
      if (isRecord(root)) {
        const raw = root.page_kind ?? root.pageKind;
        if (typeof raw === "string" && raw.trim()) {
          return raw.trim() as ScriptAnalyzePayload["page_kind"];
        }
      }
    }
  } catch {
    // fall through
  }
  void parsed;
  return undefined;
}

function normalizeScriptValue(value: unknown): ScriptAnalyzePayload | null {
  if (!isRecord(value) && !Array.isArray(value)) return null;

  const vocabList = vocabArray(value);
  const grammarList = grammarArray(value);
  const record = isRecord(value) ? value : null;
  const script_text = asString(
    record?.script_text ?? record?.scriptText ?? record?.dialogue ?? record?.text,
  );
  const translation_burmese = stripForeignGlosses(
    asString(
      record?.translation_burmese ??
        record?.translationBurmese ??
        record?.full_translation_burmese ??
        record?.conversation_burmese,
    ),
  );
  const question_text = asString(
    record?.question_text ?? record?.questionText ?? record?.question,
  );
  const correct_answer = asString(
    record?.correct_answer ?? record?.correctAnswer ?? record?.answer,
  );
  const correct_answer_burmese = stripForeignGlosses(
    asString(
      record?.correct_answer_burmese ??
        record?.correctAnswerBurmese ??
        record?.answer_burmese,
    ),
  );
  const answer_analysis_burmese = stripForeignGlosses(
    asString(
      record?.answer_analysis_burmese ??
        record?.answerAnalysisBurmese ??
        record?.analysis_burmese ??
        record?.answer_reason_burmese,
    ),
  );
  const page_kindRaw = record?.page_kind ?? record?.pageKind;
  const page_kind =
    typeof page_kindRaw === "string"
      ? (page_kindRaw as ScriptAnalyzePayload["page_kind"])
      : undefined;

  if (
    !vocabList &&
    !grammarList &&
    !script_text &&
    !translation_burmese &&
    !question_text &&
    !correct_answer &&
    !answer_analysis_burmese
  ) {
    if (page_kind) {
      return {
        script_text: "",
        translation_burmese: "",
        question_text: "",
        correct_answer: "",
        correct_answer_burmese: "",
        answer_analysis_burmese: "",
        vocabulary: [],
        grammar: [],
        page_kind,
      };
    }
    return null;
  }

  const vocabulary: ScriptVocabItem[] = [];
  for (const item of vocabList ?? []) {
    const row = tidyVocab(item);
    if (row) vocabulary.push(row);
  }

  const grammar: ScriptGrammarItem[] = [];
  for (const item of grammarList ?? []) {
    const row = tidyGrammar(item);
    if (row) grammar.push(row);
  }

  return {
    script_text,
    translation_burmese,
    question_text,
    correct_answer,
    correct_answer_burmese,
    answer_analysis_burmese,
    vocabulary,
    grammar,
    ...(page_kind ? { page_kind } : {}),
  };
}

function vocabArray(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return null;
  if (Array.isArray(value.vocabulary)) return value.vocabulary;
  if (Array.isArray(value.vocab)) return value.vocab;
  if (Array.isArray(value.goi)) return value.goi;
  if (Array.isArray(value.words)) return value.words;
  return null;
}

function grammarArray(value: unknown): unknown[] | null {
  if (!isRecord(value)) return null;
  if (Array.isArray(value.grammar)) return value.grammar;
  if (Array.isArray(value.bunpou)) return value.bunpou;
  if (Array.isArray(value.patterns)) return value.patterns;
  return null;
}

function tidyVocab(value: unknown): ScriptVocabItem | null {
  if (!isRecord(value)) return null;
  const word = asString(value.word ?? value.kanji ?? value.surface ?? value.headword);
  const reading = asString(value.reading ?? value.kana ?? value.yomi);
  const meaning_burmese = stripForeignGlosses(
    asString(value.meaning_burmese ?? value.meaningBurmese ?? value.burmese ?? value.myanmar),
  );
  // Do not fall back to generic `explanation` — models often fill that in Japanese.
  const explanation_burmese = stripForeignGlosses(
    asString(value.explanation_burmese ?? value.explanationBurmese ?? value.usage_burmese),
  );
  const example_sentence = asString(
    value.example_sentence ?? value.exampleSentence ?? value.example ?? value.sentence,
  );
  const jlpt_level = asJlptLevel(value.jlpt_level ?? value.jlptLevel ?? value.level);

  if (!word && !reading) return null;

  return { word, reading, meaning_burmese, explanation_burmese, example_sentence, jlpt_level };
}

function tidyGrammar(value: unknown): ScriptGrammarItem | null {
  if (!isRecord(value)) return null;
  const pattern = asString(value.pattern ?? value.grammarPattern ?? value.grammar_pattern ?? value.form);
  const reading = asString(value.reading ?? value.yomi);
  // Prefer Burmese keys only — generic `explanation` often comes back Korean/English/Japanese.
  const explanation_burmese = stripForeignGlosses(
    asString(value.explanation_burmese ?? value.explanationBurmese ?? value.meaning_burmese ?? value.burmese),
  );
  const usage_in_script = asString(
    value.usage_in_script ?? value.usageInScript ?? value.example_sentence ?? value.usage ?? value.example,
  );
  const usage_burmese = stripForeignGlosses(
    asString(value.usage_burmese ?? value.usageBurmese ?? value.usage_explanation_burmese),
  );
  const nuance_burmese = stripForeignGlosses(
    asString(value.nuance_burmese ?? value.nuanceBurmese ?? value.nuance_note ?? value.nuance),
  );
  const context_example = asString(
    value.context_example ?? value.contextExample ?? value.extra_example,
  );
  const jlpt_level = asJlptLevel(value.jlpt_level ?? value.jlptLevel ?? value.level);

  if (!pattern && !reading) return null;

  return {
    pattern,
    reading,
    explanation_burmese,
    usage_in_script,
    usage_burmese,
    nuance_burmese,
    context_example,
    jlpt_level,
  };
}

function asJlptLevel(value: unknown): JlptLevel {
  const text = asString(value).toUpperCase();
  if (text === "N1" || text === "N2" || text === "N3" || text === "N4" || text === "N5") return text;
  return "";
}

function classifyScriptError(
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

function scriptSdkErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error.trim().slice(0, 400);
  if (!isRecord(error)) return "Gemini request failed.";

  const nested = isRecord(error.error) ? error.error : null;
  const status = typeof error.status === "number" ? error.status : undefined;
  const message =
    textValue(error.message) ??
    textValue(nested?.message) ??
    (status != null ? `Gemini returned ${status}` : undefined) ??
    "Gemini request failed.";

  if (status != null && !message.includes(String(status))) {
    return `${message} (${status})`.slice(0, 800);
  }
  return message.slice(0, 800);
}

function extractText(payload: Record<string, unknown>): string {
  if (typeof payload.text === "string" && payload.text.trim()) return payload.text.trim();
  if (typeof payload.output_text === "string" && payload.output_text.trim()) return payload.output_text.trim();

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

function asString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function textValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}

function safeMessage(message: string): string {
  return message.replace(/key=[^&\s]+/gi, "key=…").slice(0, 400);
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value).slice(0, 2000);
  } catch {
    return String(value);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
