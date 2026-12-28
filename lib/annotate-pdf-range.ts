/** Parse textbook page ranges for the PDF annotator. */

export const ANNOTATE_PDF_BATCH_PAGES = 3;
export const ANNOTATE_PDF_MAX_PAGES = 90;
export const ANNOTATE_PDF_MAX_BYTES = 20 * 1024 * 1024;
export const ANNOTATE_PDF_MAX_SLICE_BYTES = 12 * 1024 * 1024;

export function isPdfBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

export type PageRangeParse =
  | { ok: true; pages: number[] }
  | { ok: false; error: string };

/**
 * Accepts "", "2", "1-3", "1–3", "1,2,3".
 * Empty input means every page of the document.
 */
export function parseAnnotatePageRange(
  raw: string | null | undefined,
  pageCount: number,
  maxPages = ANNOTATE_PDF_MAX_PAGES,
): PageRangeParse {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    return { ok: false, error: "That PDF has no pages." };
  }
  if (pageCount > ANNOTATE_PDF_MAX_PAGES) {
    return {
      ok: false,
      error: `That PDF has ${pageCount} pages. Use a textbook of ${ANNOTATE_PDF_MAX_PAGES} pages or fewer.`,
    };
  }

  const text = (raw ?? "").trim().replace(/[–—]/g, "-");
  const pages: PageRangeParse = text
    ? expandRange(text, pageCount)
    : { ok: true, pages: allPages(pageCount) };
  if (!pages.ok) return pages;

  if (pages.pages.length === 0) {
    return { ok: false, error: "Choose at least one page." };
  }
  if (pages.pages.length > maxPages) {
    return {
      ok: false,
      error: `Analyze ${maxPages} pages at a time so the request can finish.`,
    };
  }
  return pages;
}

export function allAnnotatePages(pageCount: number): number[] {
  return allPages(pageCount);
}

export function chunkAnnotatePages(pages: number[], size = ANNOTATE_PDF_BATCH_PAGES): number[][] {
  const chunks: number[][] = [];
  for (let index = 0; index < pages.length; index += size) {
    chunks.push(pages.slice(index, index + size));
  }
  return chunks;
}

export function formatAnnotatePageRange(pages: number[]): string {
  if (pages.length === 0) return "";
  const sorted = [...pages].sort((a, b) => a - b);
  const contiguous = sorted.every((page, index) => index === 0 || page === sorted[index - 1]! + 1);
  if (contiguous && sorted.length > 1) return `${sorted[0]}-${sorted[sorted.length - 1]}`;
  return sorted.join(",");
}

function allPages(pageCount: number): number[] {
  return Array.from({ length: pageCount }, (_, index) => index + 1);
}

function expandRange(text: string, pageCount: number): PageRangeParse {
  const pages: number[] = [];
  const seen = new Set<number>();

  for (const part of text.split(",")) {
    const token = part.trim();
    if (!token) continue;
    const span = token.match(/^(\d+)\s*-\s*(\d+)$/);
    if (span) {
      const start = Number(span[1]);
      const end = Number(span[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1) {
        return { ok: false, error: "Use a page range like 1-3." };
      }
      if (start > end) {
        return { ok: false, error: "The first page must come before the last page." };
      }
      if (end > pageCount) {
        return { ok: false, error: `This PDF has ${pageCount} pages.` };
      }
      for (let page = start; page <= end; page += 1) pushPage(pages, seen, page);
      continue;
    }

    if (!/^\d+$/.test(token)) {
      return { ok: false, error: "Use a page range like 1-3." };
    }
    const page = Number(token);
    if (page < 1 || page > pageCount) {
      return { ok: false, error: `This PDF has ${pageCount} pages.` };
    }
    pushPage(pages, seen, page);
  }

  return { ok: true, pages };
}

function pushPage(pages: number[], seen: Set<number>, page: number) {
  if (seen.has(page)) return;
  seen.add(page);
  pages.push(page);
}
