/**
 * Collect annotator vocab into one full PDF.
 * The sheet title is the book name, not a chapter heading.
 */

import { annotateVocabToRows } from "@/lib/annotate-to-goi";
import type { AnnotatePdfPage } from "@/src/constants/annotatePdfPrompt";
import type { VocabRow } from "@/lib/types";

export type AnnotateChapterPdf = {
  title: string;
  rows: VocabRow[];
};

export const N1_STANDARD_2800_TITLE = "n1 standard 2800";

export function annotateBookTitleFromFile(fileName?: string): string {
  const name = fileName ?? "";
  if (/n1/i.test(name) && /2800/.test(name)) return N1_STANDARD_2800_TITLE;
  return "";
}

export function annotateBookPdfTitle(fileName?: string): string {
  return annotateBookTitleFromFile(fileName) || fileTitle(fileName) || "Textbook";
}

export function groupAnnotateChapterPdfs(
  pages: AnnotatePdfPage[],
  fileName?: string,
): AnnotateChapterPdf[] {
  const rows: VocabRow[] = [];
  for (const page of pages) {
    rows.push(...dedupeRows(rows, annotateVocabToRows(page.vocabList)));
  }
  return rows.length > 0 ? [{ title: annotateBookPdfTitle(fileName), rows }] : [];
}

export function annotateSheetTitle(
  _pages: AnnotatePdfPage[],
  _page: AnnotatePdfPage | null | undefined,
  fileName?: string,
): string {
  return annotateBookPdfTitle(fileName);
}

function fileTitle(fileName?: string): string {
  return fileName?.replace(/\.pdf$/i, "").replace(/-\d{4}-\d{2}-\d{2}$/, "").trim() ?? "";
}

function dedupeRows(existing: VocabRow[], next: VocabRow[]): VocabRow[] {
  const seen = new Set(existing.map((row) => `${row.kanji}::${row.reading}`.toLowerCase()));
  return next.filter((row) => {
    const key = `${row.kanji}::${row.reading}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
