import {
  callScriptTranslateGenerateContent,
  isGeminiAuthError,
  isGeminiBillingError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  normalizeTranslatePageText,
  scriptTranslateModelChain,
  isGeminiQuotaError,
  shouldTryNextTranslateModel,
} from "@/lib/gemini-script-translate";
import { cleanImageBase64, normalizeImageMimeType } from "@/lib/gemini-jlpt";
import { pageTranslationNeedsRetry } from "@/lib/script-translate-sheet";
import type { ScriptTranslateLine } from "@/src/constants/scriptTranslatePrompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_PAGE_CHARS = 12_000;
const MAX_BASE64_CHARS = 1_800_000;

export type ScriptTranslateSuccess = {
  ok: true;
  source: "gemini";
  title: string;
  lines: ScriptTranslateLine[];
  page_kind?: "script" | "empty" | "other";
};

export type ScriptTranslateFailure = {
  ok: false;
  error: string;
};

type TranslateInput =
  | { kind: "text"; pageText: string }
  | { kind: "image"; imageBase64: string; mimeType: string };

function geminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const trimmed = key?.trim();
  return trimmed ? trimmed : null;
}

function json(body: ScriptTranslateSuccess | ScriptTranslateFailure | { configured: boolean }, status = 200) {
  return Response.json(body, { status });
}

function translatedLineCount(payload: { lines: ScriptTranslateLine[] }): number {
  return payload.lines.filter((line) => line.burmese.trim()).length;
}

function safeMessage(message: string): string {
  return message.replace(/key=[^&\s]+/gi, "key=…").slice(0, 400);
}

function validateImage(imageBase64: string, mimeTypeRaw: string): TranslateInput | { error: string; status: number } {
  const mimeType = normalizeImageMimeType(mimeTypeRaw || "image/jpeg");
  if (!mimeType.startsWith("image/")) {
    return { error: "That file isn't an image.", status: 415 };
  }
  const cleaned = cleanImageBase64(imageBase64);
  if (!/^[A-Za-z0-9+/]+=*$/.test(cleaned)) {
    return { error: "The page image was unreadable.", status: 400 };
  }
  if (cleaned.length > MAX_BASE64_CHARS) {
    return { error: "That page image is too large.", status: 413 };
  }
  return { kind: "image", imageBase64: cleaned, mimeType };
}

async function readInput(
  request: Request,
): Promise<{ ok: true; input: TranslateInput } | { ok: false; error: string; status: number }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, error: "Send the script page as JSON.", status: 400 };
  }
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Send the script page as JSON.", status: 400 };
  }
  const record = body as {
    pageText?: unknown;
    text?: unknown;
    imageBase64?: unknown;
    mimeType?: unknown;
  };

  if (typeof record.imageBase64 === "string" && record.imageBase64.trim()) {
    const checked = validateImage(
      record.imageBase64,
      typeof record.mimeType === "string" ? record.mimeType : "image/jpeg",
    );
    if ("error" in checked) return { ok: false, error: checked.error, status: checked.status };
    return { ok: true, input: checked };
  }

  const raw =
    typeof record.pageText === "string" ? record.pageText : typeof record.text === "string" ? record.text : "";
  const pageText = normalizeTranslatePageText(raw);
  if (!pageText) {
    return { ok: false, error: "This PDF page has no readable script.", status: 400 };
  }
  if (pageText.length > MAX_PAGE_CHARS) {
    return { ok: false, error: "That script page is too long.", status: 413 };
  }
  return { ok: true, input: { kind: "text", pageText } };
}

export async function GET() {
  return json({ configured: Boolean(geminiKey()) });
}

export async function POST(request: Request) {
  const parsed = await readInput(request);
  if (!parsed.ok) {
    return json({ ok: false, error: parsed.error }, parsed.status);
  }

  const key = geminiKey();
  if (!key) {
    return json(
      {
        ok: false,
        error: "No Gemini API key is set. Add GEMINI_API_KEY to .env.local, then restart the dev server.",
      },
      503,
    );
  }

  const models = scriptTranslateModelChain(process.env.GEMINI_MODEL || process.env.SCRIPT_GEMINI_MODEL);
  let lastMessage = "Gemini did not respond. Check the key and try again.";
  let best: ScriptTranslateSuccess | null = null;

  for (const modelName of models) {
    for (const structured of [true, false]) {
      const result = await callScriptTranslateGenerateContent({
        apiKey: key,
        model: modelName,
        structured,
        ...(parsed.input.kind === "text"
          ? { pageText: parsed.input.pageText }
          : { imageBase64: parsed.input.imageBase64, mimeType: parsed.input.mimeType }),
      });

      if (!result.ok) {
        lastMessage = result.error;
        if (result.kind === "auth" || isGeminiAuthError(result.error)) {
          return json(
            {
              ok: false,
              error:
                "The Gemini API key was rejected. Check GEMINI_API_KEY in .env.local, then restart the dev server.",
            },
            502,
          );
        }
        if (result.kind === "billing" || isGeminiBillingError(result.error)) {
          return json(
            {
              ok: false,
              error: "This Gemini key has no credits left. Add billing in Google AI Studio, then try again.",
            },
            502,
          );
        }
        if (result.kind === "timeout" || result.kind === "network" || isNetworkOrTimeoutError(result.error)) {
          break;
        }
        if (result.kind === "parse" || isStructuredOutputError(result.error)) {
          if (structured) continue;
          break;
        }
        if (shouldTryNextTranslateModel(result.error)) {
          break;
        }
        return json(
          { ok: false, error: `Gemini could not translate the script. ${safeMessage(result.error)}` },
          502,
        );
      }

      if (result.payload.lines.length === 0 && result.payload.page_kind === "script") {
        lastMessage = "Gemini returned no script lines for this page.";
        continue;
      }

      const success: ScriptTranslateSuccess = {
        ok: true,
        source: "gemini",
        title: result.payload.title,
        lines: result.payload.lines,
        ...(result.payload.page_kind ? { page_kind: result.payload.page_kind } : {}),
      };
      if (pageTranslationNeedsRetry(result.payload)) {
        lastMessage = "Gemini returned Japanese instead of Burmese for this page.";
        if (!best || translatedLineCount(success) > translatedLineCount(best)) best = success;
        continue;
      }
      return json(success);
    }
  }

  if (best) return json(best);

  const networkish = isNetworkOrTimeoutError(lastMessage);
  return json(
    {
      ok: false,
      error: networkish
        ? safeMessage(lastMessage)
        : isGeminiQuotaError(lastMessage)
          ? "Gemini's free quota is used up for now. Wait a minute, then try again."
          : shouldTryNextTranslateModel(lastMessage)
            ? "Gemini is busy right now. Try again in a moment."
            : `Gemini could not translate the script. ${safeMessage(lastMessage)}`,
    },
    503,
  );
}
