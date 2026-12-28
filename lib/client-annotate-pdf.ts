import { fetchGeminiRoute } from "@/lib/client-gemini-fetch";
import type { AnnotatePdfPage } from "@/src/constants/annotatePdfPrompt";

export type AnnotatePdfSuccess = {
  ok: true;
  source: "gemini";
  pages: AnnotatePdfPage[];
  pageRange: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isVocab(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.word === "string" &&
    typeof value.reading === "string" &&
    typeof value.burmeseMeaning === "string"
  );
}

function isKaiwa(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.speaker === "string" &&
    typeof value.japanese === "string" &&
    typeof value.burmese === "string"
  );
}

function isPage(value: unknown): value is AnnotatePdfPage {
  return (
    isRecord(value) &&
    typeof value.pageNumber === "number" &&
    typeof value.originalSummary === "string" &&
    Array.isArray(value.vocabList) &&
    value.vocabList.every(isVocab) &&
    Array.isArray(value.kaiwaLines) &&
    value.kaiwaLines.every(isKaiwa)
  );
}

function isSuccess(value: unknown): value is AnnotatePdfSuccess {
  return (
    isRecord(value) &&
    value.ok === true &&
    value.source === "gemini" &&
    typeof value.pageRange === "string" &&
    Array.isArray(value.pages) &&
    value.pages.every(isPage)
  );
}

export async function requestAnnotatePdf(
  file: File,
  pageRange: string,
  pageCount: number,
  signal?: AbortSignal,
): Promise<AnnotatePdfSuccess> {
  const body = new FormData();
  body.set("file", file);
  if (pageRange.trim()) body.set("pageRange", pageRange.trim());
  if (pageCount > 0) body.set("pageCount", String(pageCount));

  const response = await fetchGeminiRoute("/api/annotate-pdf", {
    method: "POST",
    body,
    signal,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !isSuccess(data)) {
    const message =
      isRecord(data) && typeof data.error === "string" ? data.error : "The PDF couldn't be annotated.";
    throw new Error(message);
  }
  return data;
}
