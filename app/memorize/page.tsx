import type { Metadata } from "next";
import { KanjiMemorizer } from "@/components/kanji-memorizer";

export const metadata: Metadata = {
  description: "Enter one kanji to see its radical breakdown and a Burmese mnemonic story.",
};

export default function MemorizePage() {
  return <KanjiMemorizer />;
}
