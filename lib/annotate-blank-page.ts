/**
 * Blank-page checks for the PDF annotator.
 * A page is blank when it has no study text and almost no ink.
 */

import { cleanAnnotateVocabItem, isAnnotateVocabOnly } from "@/lib/annotate-vocab-only";
import type { AnnotatePdfPage } from "@/src/constants/annotatePdfPrompt";

const CONTENT_TEXT = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Myanmar}A-Za-z]/u;

export function pageTextHasContent(text: string): boolean {
  return CONTENT_TEXT.test(text);
}

export function pixelsLookBlank(data: ArrayLike<number>, step = 16): boolean {
  let sampled = 0;
  let ink = 0;
  for (let i = 0; i + 2 < data.length; i += step * 4) {
    sampled += 1;
    if (data[i]! < 245 || data[i + 1]! < 245 || data[i + 2]! < 245) {
      ink += 1;
    }
  }
  if (sampled === 0) return true;
  return ink / sampled < 0.002;
}

export function canvasLooksBlank(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return false;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return pixelsLookBlank(data);
}

export function annotateResultHasContent(page: AnnotatePdfPage): boolean {
  return page.vocabList.length > 0 || page.kaiwaLines.length > 0;
}

export function keepAnnotateResults(pages: AnnotatePdfPage[]): AnnotatePdfPage[] {
  return pages
    .map((page) => ({
      ...page,
      vocabList: page.vocabList
        .map(cleanAnnotateVocabItem)
        .filter((item) => item.word && isAnnotateVocabOnly(item.word)),
    }))
    .filter(annotateResultHasContent);
}