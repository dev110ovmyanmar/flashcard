import type { Metadata } from "next";
import { KanjiMemorizer } from "@/components/kanji-memorizer";

export const metadata: Metadata = {
  description: "Learn a kanji from its picture radical, visible parts, and a short Burmese memory note.",
};

export default function MemorizePage() {
  return <KanjiMemorizer />;
}
