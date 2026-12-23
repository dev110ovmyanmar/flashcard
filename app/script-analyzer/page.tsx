import type { Metadata } from "next";
import { ScriptAnalyzer } from "@/components/script-analyzer";

export const metadata: Metadata = {
  description:
    "Paste a Japanese listening script, or upload a PDF to download an interlinear Myanmar translation.",
};

export default function ScriptAnalyzerPage() {
  return <ScriptAnalyzer />;
}
