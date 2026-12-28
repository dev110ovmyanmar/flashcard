/**
 * Browser PDF helpers for the annotator: page count and canvas rendering.
 */

import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { canvasLooksBlank, pageTextHasContent } from "@/lib/annotate-blank-page";
import { ANNOTATE_PDF_MAX_BYTES, ANNOTATE_PDF_MAX_PAGES } from "@/lib/annotate-pdf-range";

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

export async function openAnnotatePdf(file: File): Promise<PDFDocumentProxy> {
  if (!isPdfFile(file)) {
    throw new Error("Choose a Japanese textbook PDF.");
  }
  if (file.size > ANNOTATE_PDF_MAX_BYTES) {
    throw new Error("That PDF is over 20 MB. Try a smaller file.");
  }

  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loading = pdfjs.getDocument({
    data,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
  });
  const pdf = await loading.promise;
  if (pdf.numPages < 1) {
    throw new Error("That PDF has no pages.");
  }
  if (pdf.numPages > ANNOTATE_PDF_MAX_PAGES) {
    throw new Error(
      `That PDF has ${pdf.numPages} pages. Use a textbook of ${ANNOTATE_PDF_MAX_PAGES} pages or fewer.`,
    );
  }
  return pdf;
}

export async function previewAnnotatePdfPage(pdf: PDFDocumentProxy, pageNumber = 1): Promise<string> {
  const canvas = document.createElement("canvas");
  await renderAnnotatePdfPage(pdf, pageNumber, canvas, 720);
  return canvas.toDataURL("image/jpeg", 0.72);
}

export async function findAnnotateContentPages(pdf: PDFDocumentProxy): Promise<number[]> {
  const pages: number[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    if (await annotatePageHasContent(pdf, pageNumber)) pages.push(pageNumber);
  }
  return pages;
}

async function annotatePageHasContent(pdf: PDFDocumentProxy, pageNumber: number): Promise<boolean> {
  const page = await pdf.getPage(pageNumber);
  const text = await extractAnnotatePageText(page);
  if (pageTextHasContent(text)) return true;
  const canvas = document.createElement("canvas");
  await renderAnnotatePdfPage(pdf, pageNumber, canvas, 360);
  return !canvasLooksBlank(canvas);
}

async function extractAnnotatePageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  const chunks: string[] = [];
  for (const item of content.items) {
    if (!("str" in item) || typeof item.str !== "string" || !item.str) continue;
    chunks.push(item.str);
  }
  return chunks.join("").trim();
}

export async function closeAnnotatePdf(pdf: PDFDocumentProxy | null | undefined): Promise<void> {
  if (!pdf) return;
  await pdf.cleanup();
}

let renderChain: Promise<void> = Promise.resolve();

export async function renderAnnotatePdfPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  maxWidth: number,
): Promise<void> {
  const run = renderChain.then(async () => {
    const page = await pdf.getPage(pageNumber);
    await paintPage(page, canvas, maxWidth);
  });
  renderChain = run.then(
    () => undefined,
    () => undefined,
  );
  await run;
}

async function paintPage(page: PDFPageProxy, canvas: HTMLCanvasElement, maxWidth: number): Promise<void> {
  const base = page.getViewport({ scale: 1 });
  const cssWidth = Math.max(240, maxWidth);
  const scale = Math.min(2.2, cssWidth / Math.max(base.width, 1));
  const viewport = page.getViewport({ scale });
  const outputScale = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(viewport.width * outputScale));
  canvas.height = Math.max(1, Math.round(viewport.height * outputScale));
  canvas.style.width = `${Math.round(viewport.width)}px`;
  canvas.style.height = `${Math.round(viewport.height)}px`;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Couldn't render that PDF page.");
  context.setTransform(outputScale, 0, 0, outputScale, 0, 0);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, viewport.width, viewport.height);
  await page.render({ canvas, canvasContext: context, viewport }).promise;
}
