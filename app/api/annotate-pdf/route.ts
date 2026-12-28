import {
  ANNOTATE_PDF_BATCH_PAGES,
  ANNOTATE_PDF_MAX_BYTES,
  ANNOTATE_PDF_MAX_PAGES,
  ANNOTATE_PDF_MAX_SLICE_BYTES,
  isPdfBytes,
  parseAnnotatePageRange,
} from "@/lib/annotate-pdf-range";
import {
  callAnnotatePdfGenerateContent,
  isGeminiAuthError,
  isGeminiBillingError,
  isGeminiQuotaError,
  isNetworkOrTimeoutError,
  isStructuredOutputError,
  annotatePdfModelChain,
  shouldTryNextAnnotateModel,
} from "@/lib/gemini-annotate-pdf";
import type { AnnotatePdfPage } from "@/src/constants/annotatePdfPrompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export type AnnotatePdfSuccess = {
  ok: true;
  source: "gemini";
  pages: AnnotatePdfPage[];
  pageRange: string;
};

export type AnnotatePdfFailure = {
  ok: false;
  error: string;
};

function geminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const trimmed = key?.trim();
  return trimmed ? trimmed : null;
}

function json(body: AnnotatePdfSuccess | AnnotatePdfFailure | { configured: boolean }, status = 200) {
  return Response.json(body, { status });
}

function safeMessage(message: string): string {
  return message.replace(/key=[^&\s]+/gi, "key=…").slice(0, 400);
}

export async function GET() {
  return json({ configured: Boolean(geminiKey()) });
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "Send the textbook PDF as form data." }, 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return json({ ok: false, error: "Choose a Japanese textbook PDF." }, 400);
  }
  if (file.size <= 0) {
    return json({ ok: false, error: "That PDF is empty." }, 400);
  }
  if (file.size > ANNOTATE_PDF_MAX_BYTES) {
    return json({ ok: false, error: "That PDF is over 20 MB. Try a smaller file." }, 413);
  }

  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  if (type && type !== "application/pdf" && !name.endsWith(".pdf")) {
    return json({ ok: false, error: "That file isn't a PDF." }, 415);
  }

  const originalBytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdfBytes(originalBytes)) {
    return json({ ok: false, error: "That file isn't a PDF." }, 415);
  }

  const pageCountRaw = form.get("pageCount");
  const declaredPageCount =
    typeof pageCountRaw === "string" && /^\d+$/.test(pageCountRaw.trim())
      ? Number(pageCountRaw.trim())
      : 0;
  const sourcePageCount = declaredPageCount > 0 ? declaredPageCount : ANNOTATE_PDF_MAX_PAGES;

  const pageRangeRaw = form.get("pageRange");
  const parsedRange = parseAnnotatePageRange(
    typeof pageRangeRaw === "string" ? pageRangeRaw : "",
    sourcePageCount,
    ANNOTATE_PDF_BATCH_PAGES,
  );
  if (!parsedRange.ok) {
    return json({ ok: false, error: parsedRange.error }, 400);
  }

  if (originalBytes.byteLength > ANNOTATE_PDF_MAX_SLICE_BYTES) {
    return json({ ok: false, error: "Those pages are too large. Try a smaller range." }, 413);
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

  const pdfBase64 = Buffer.from(originalBytes).toString("base64");
  const models = annotatePdfModelChain(process.env.GEMINI_MODEL || process.env.ANNOTATE_GEMINI_MODEL);
  let lastMessage = "Gemini did not respond. Check the key and try again.";

  for (const modelName of models) {
    for (const structured of [true, false]) {
      const result = await callAnnotatePdfGenerateContent({
        apiKey: key,
        model: modelName,
        pdfBase64,
        pageNumbers: parsedRange.pages,
        structured,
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
        if (shouldTryNextAnnotateModel(result.error)) {
          break;
        }
        return json(
          { ok: false, error: `Gemini could not annotate the PDF. ${safeMessage(result.error)}` },
          502,
        );
      }

      if (result.payload.pages.length === 0) {
        lastMessage = "Gemini returned no page notes for this PDF.";
        continue;
      }

      return json({
        ok: true,
        source: "gemini",
        pages: result.payload.pages,
        pageRange: parsedRange.pages.join(","),
      });
    }
  }

  const networkish = isNetworkOrTimeoutError(lastMessage);
  return json(
    {
      ok: false,
      error: networkish
        ? safeMessage(lastMessage)
        : isGeminiQuotaError(lastMessage)
          ? "Gemini's free quota is used up for now. Wait a minute, then try again."
          : shouldTryNextAnnotateModel(lastMessage)
            ? "Gemini is busy right now. Try again in a moment."
            : `Gemini could not annotate the PDF. ${safeMessage(lastMessage)}`,
    },
    503,
  );
}
