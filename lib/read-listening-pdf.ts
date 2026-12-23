/**
 * Browser PDF reader for listening scripts.
 * Text pages go to Gemini as text. Scanned pages are rendered to JPEG.
 */

import type { PDFPageProxy } from "pdfjs-dist";
import { pageHasScriptText } from "@/lib/script-translate-sheet";

export const MAX_LISTENING_PDF_PAGES = 24;
export const MAX_LISTENING_PDF_BYTES = 20 * 1024 * 1024;

export type ListeningPdfPage = {
  pageNumber: number;
  text: string;
  imageBase64?: string;
  mimeType?: "image/jpeg";
};

export type ListeningPdfDocument = {
  name: string;
  pageCount: number;
  previewUrl: string;
  pages: ListeningPdfPage[];
};

type PdfjsModule = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfjsModule> | null = null;

async function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

export async function readListeningPdf(file: File): Promise<ListeningPdfDocument> {
  if (!isPdfFile(file)) {
    throw new Error("Choose a listening script PDF.");
  }
  if (file.size > MAX_LISTENING_PDF_BYTES) {
    throw new Error("That PDF is over 20 MB. Try a smaller file.");
  }

  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loading = pdfjs.getDocument({
    data,
    disableFontFace: true,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
  });
  const pdf = await loading.promise;
  if (pdf.numPages < 1) {
    throw new Error("That PDF has no pages.");
  }
  if (pdf.numPages > MAX_LISTENING_PDF_PAGES) {
    throw new Error(`That PDF has ${pdf.numPages} pages. Use a script of ${MAX_LISTENING_PDF_PAGES} pages or fewer.`);
  }

  const pages: ListeningPdfPage[] = [];
  let previewUrl = "";

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const text = await extractPageText(page);
    const rendered = await renderPageJpeg(page, true);
    if (pageNumber === 1) previewUrl = rendered.previewUrl;
    if (!pageHasScriptText(text) && !rendered.hasInk) {
      throw new Error("This PDF page image couldn't be read. Try exporting the script again.");
    }
    pages.push({
      pageNumber,
      text,
      imageBase64: rendered.base64,
      mimeType: "image/jpeg" as const,
    });
  }

  await loading.destroy();

  if (!previewUrl) {
    throw new Error("Couldn't preview that PDF.");
  }

  return {
    name: file.name,
    pageCount: pages.length,
    previewUrl,
    pages,
  };
}

async function extractPageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  const chunks: string[] = [];
  for (const item of content.items) {
    if (!("str" in item) || typeof item.str !== "string" || !item.str) continue;
    chunks.push(item.str);
    chunks.push(item.hasEOL ? "\n" : "");
  }
  return chunks.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function canvasHasInk(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return false;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let dark = 0;
  for (let i = 0; i < data.length; i += 32) {
    if (data[i] < 248 || data[i + 1] < 248 || data[i + 2] < 248) {
      dark += 1;
      if (dark >= 12) return true;
    }
  }
  return false;
}

async function paintPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  viewport: ReturnType<PDFPageProxy["getViewport"]>,
): Promise<void> {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: context, viewport, intent: "print" }).promise;
}

async function renderPageJpeg(
  page: PDFPageProxy,
  needed: boolean,
): Promise<{ previewUrl: string; base64: string; hasInk: boolean }> {
  const base = page.getViewport({ scale: 1 });
  const maxEdge = needed ? 1800 : 720;
  const scale = Math.min(2.4, maxEdge / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Couldn't render that PDF page.");
  await paintPage(page, canvas, context, viewport);
  let hasInk = canvasHasInk(canvas);
  if (needed && !hasInk) {
    await new Promise((resolve) => setTimeout(resolve, 180));
    await paintPage(page, canvas, context, viewport);
    hasInk = canvasHasInk(canvas);
  }
  let quality = needed ? 0.82 : 0.55;
  let previewUrl = canvas.toDataURL("image/jpeg", quality);
  let base64 = previewUrl.split(",")[1] ?? "";
  while (needed && base64.length > 900_000 && quality > 0.42) {
    quality = Math.max(0.42, quality - 0.08);
    previewUrl = canvas.toDataURL("image/jpeg", quality);
    base64 = previewUrl.split(",")[1] ?? "";
  }
  return { previewUrl, base64, hasInk };
}
