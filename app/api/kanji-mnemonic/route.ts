import {
  callKanjiMnemonicGenerateContent,
  extractKanjiWord,
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  kanjiMnemonicGeminiModelChain,
  shouldTryNextKanjiMnemonicModel,
} from "@/lib/gemini-kanji-mnemonic";
import type { KanjiMnemonicResponse } from "@/src/constants/kanjiMnemonicPrompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function geminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const trimmed = key?.trim();
  return trimmed ? trimmed : null;
}

function json(body: KanjiMnemonicResponse | { error: string } | { configured: boolean }, status = 200) {
  return Response.json(body, { status });
}

function safeMessage(message: string): string {
  return message.replace(/key=[^&\s]+/gi, "key=…").slice(0, 400);
}

async function readKanji(request: Request): Promise<{ ok: true; kanji: string } | { ok: false; error: string; status: number }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, error: "Send a kanji or word as JSON.", status: 400 };
  }

  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Send a kanji or word as JSON.", status: 400 };
  }

  const record = body as { kanji?: unknown; text?: unknown; textInput?: unknown };
  const raw =
    typeof record.kanji === "string"
      ? record.kanji
      : typeof record.text === "string"
        ? record.text
        : typeof record.textInput === "string"
          ? record.textInput
          : "";
  const kanji = extractKanjiWord(raw);
  if (!kanji) {
    return { ok: false, error: "Enter a kanji or a word that contains kanji.", status: 400 };
  }
  return { ok: true, kanji };
}

export async function GET() {
  return json({ configured: Boolean(geminiKey()) });
}

export async function POST(request: Request) {
  const parsed = await readKanji(request);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);

  const key = geminiKey();
  if (!key) {
    return json(
      {
        error: "No Gemini API key is set. Add GEMINI_API_KEY to .env.local, then restart the dev server.",
      },
      503,
    );
  }

  const models = kanjiMnemonicGeminiModelChain(
    process.env.GEMINI_MODEL || process.env.KANJI_MNEMONIC_GEMINI_MODEL,
  );
  let lastMessage = "Gemini did not respond. Check the key and try again.";

  for (const modelName of models) {
    for (const structured of [true, false]) {
      const result = await callKanjiMnemonicGenerateContent({
        apiKey: key,
        model: modelName,
        kanji: parsed.kanji,
        structured,
      });

      if (!result.ok) {
        lastMessage = result.error;
        if (result.kind === "auth" || isGeminiAuthError(result.error)) {
          return json(
            {
              error:
                "The Gemini API key was rejected. Check GEMINI_API_KEY in .env.local, then restart the dev server.",
            },
            502,
          );
        }
        if (result.kind === "billing" || isGeminiBillingError(result.error)) {
          return json(
            {
              error: "This Gemini key has no credits left. Add billing in Google AI Studio, then try again.",
            },
            502,
          );
        }
        if (
          result.kind === "timeout" ||
          result.kind === "network" ||
          isNetworkOrTimeoutError(result.error) ||
          shouldTryNextKanjiMnemonicModel(result.error)
        ) {
          break;
        }
        if (structured && (result.kind === "parse" || isStructuredOutputError(result.error))) {
          continue;
        }
        return json(
          { error: `Gemini could not break down this kanji. ${safeMessage(result.error)}` },
          502,
        );
      }

      const payload: KanjiMnemonicResponse = {
        kanji: result.payload.kanji,
        jlptLevel: result.payload.jlptLevel,
        meaningBurmese: result.payload.meaningBurmese,
        kunyomi: result.payload.kunyomi,
        onyomi: result.payload.onyomi,
        compounds: result.payload.compounds,
        radicals: result.payload.radicals,
        noteBurmese: result.payload.noteBurmese,
      };
      return json(payload);
    }
  }

  const timedOut = /abort|timed out|timeout/i.test(lastMessage);
  return json(
    {
      error: timedOut
        ? "Gemini timed out on this kanji. Try again in a moment."
        : isGeminiQuotaError(lastMessage)
          ? "Gemini's free quota is used up for now. Wait a minute, then try again."
          : shouldTryNextKanjiMnemonicModel(lastMessage)
            ? "Gemini is busy right now. Try again in a moment."
            : `Gemini could not break down this kanji. ${safeMessage(lastMessage)}`,
    },
    503,
  );
}
