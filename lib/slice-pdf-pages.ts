import type { PDFDocumentProxy } from "pdfjs-dist";
import { jsPDF } from "jspdf";
import { renderAnnotatePdfPage } from "@/lib/read-annotate-pdf";

/**
 * Build a short image-PDF of the selected pages so Gemini only sees that excerpt.
 * Reuses the already opened pdf.js document so the on-screen preview stays intact.
 */
export async function slicePdfPages(
  pdf: PDFDocumentProxy,
  fileName: string,
  pages: number[],
): Promise<File> {
  if (pages.length === 0) {
    throw new Error("Choose at least one page.");
  }

  let doc: jsPDF | null = null;

  for (const pageNumber of pages) {
    const canvas = document.createElement("canvas");
    await renderAnnotatePdfPage(pdf, pageNumber, canvas, 1400);
    const width = Math.max(1, canvas.width);
    const height = Math.max(1, canvas.height);
    const image = canvas.toDataURL("image/jpeg", 0.84);
    const orientation = width > height ? "landscape" : "portrait";

    if (!doc) {
      doc = new jsPDF({
        unit: "px",
        format: [width, height],
        orientation,
        compress: true,
        hotfixes: ["px_scaling"],
      });
    } else {
      doc.addPage([width, height], orientation);
    }
    doc.addImage(image, "JPEG", 0, 0, width, height, undefined, "FAST");
  }

  if (!doc) throw new Error("Couldn't cut those PDF pages.");
  const blob = doc.output("blob");
  const base = fileName.replace(/\.pdf$/i, "") || "textbook";
  return new File([blob], `${base}-excerpt.pdf`, { type: "application/pdf" });
}
