import type { Metadata } from "next";
import { PdfAnnotator } from "@/components/pdf-annotator";

export const metadata: Metadata = {
  description:
    "Upload a Japanese textbook PDF and read Chapter 4-style Burmese vocabulary sheets, with kaiwa translations.",
};

export default function PdfAnnotatorPage() {
  return <PdfAnnotator />;
}
