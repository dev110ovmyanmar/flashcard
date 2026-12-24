import type { Metadata } from "next";
import { KanjiMemorizer } from "@/components/kanji-memorizer";

export const metadata: Metadata = {
  description: "Enter a kanji or compound word to see readings, a breakdown, and a Burmese memory note.",
};

export default function MemorizePage() {
  return <KanjiMemorizer />;
}
