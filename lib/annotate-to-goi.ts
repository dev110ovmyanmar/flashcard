import { cleanAnnotateVocabItem, isAnnotateVocabOnly } from "@/lib/annotate-vocab-only";
import { uid } from "@/lib/id";
import { hasKanji } from "@/lib/furigana";
import type { AnnotateVocabItem } from "@/src/constants/annotatePdfPrompt";
import type { VocabRow } from "@/lib/types";

/** Japanese letters (kanji / kana / common connectors). */
const JP_CHAR_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆ヵヶー〜～]/;
/** Valid furigana/reading: kana only. */
const KANA_READING_RE = /^[\u3040-\u309f\u30a0-\u30ffー゛゜・\s]+$/;
/** Myanmar (Burmese) letters. */
const MYANMAR_RE = /[\u1000-\u109f\ua9e0-\ua9ff\uaa60-\uaa7f]/;
const PLACEHOLDER_RE = /_{2,}|\uFF3F+|_____|…{2,}|\.{3,}/;
const HEADWORD_MAX = 80;
const READING_MAX = 120;
const MEANING_MAX = 160;

export function annotateVocabToRows(items: AnnotateVocabItem[]): VocabRow[] {
  const rows: VocabRow[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const cleaned = cleanAnnotateVocabItem(item);
    const kanji = cleanAnnotateHeadword(cleaned.word);
    const reading = cleanAnnotateReading(cleaned.reading, kanji);
    const meaning = cleanAnnotateMeaning(item.burmeseMeaning);
    if (!isAnnotateVocabOnly(kanji)) continue;
    if (!isAnnotateVocabEntry(kanji, reading, meaning)) continue;
    pushRow(rows, seen, { kanji, reading, meaning });
  }

  return rows;
}

function cleanAnnotateHeadword(raw: string): string {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return "";
  if (PLACEHOLDER_RE.test(text)) return "";
  if (!JP_CHAR_RE.test(text)) return "";
  const jpChars = Array.from(text).filter((ch) => JP_CHAR_RE.test(ch));
  if (jpChars.length === 0) return "";
  if (jpChars.length / Array.from(text).length < 0.45) return "";
  return Array.from(text).slice(0, HEADWORD_MAX).join("").trim();
}

function cleanAnnotateReading(raw: string, headword: string): string {
  let text = raw.trim().replace(/\s+/g, "");
  if (!text) {
    if (headword && !hasKanji(headword) && KANA_READING_RE.test(headword)) return headword;
    return "";
  }
  text = text.replace(/[《》\[\]（）()。、．，,]/g, "").trim();
  if (!KANA_READING_RE.test(text)) return "";
  return Array.from(text).slice(0, READING_MAX).join("");
}

function cleanAnnotateMeaning(raw: string): string {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text || !MYANMAR_RE.test(text)) return "";
  const myanmarChars = Array.from(text).filter((ch) => MYANMAR_RE.test(ch)).length;
  if (myanmarChars < 2) return "";
  return Array.from(text).slice(0, MEANING_MAX).join("").trim();
}

function isAnnotateVocabEntry(kanji: string, reading: string, meaning: string): boolean {
  if (!kanji || !meaning) return false;
  if (PLACEHOLDER_RE.test(kanji)) return false;
  if (!JP_CHAR_RE.test(kanji)) return false;
  if (hasKanji(kanji) && (!reading || !KANA_READING_RE.test(reading))) return false;
  if (reading && !KANA_READING_RE.test(reading)) return false;
  return MYANMAR_RE.test(meaning);
}

function pushRow(
  rows: VocabRow[],
  seen: Set<string>,
  parts: { kanji: string; reading: string; meaning: string },
) {
  const key = `${parts.kanji}::${parts.reading}`.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  rows.push({
    id: uid("card"),
    kanji: parts.kanji,
    reading: parts.reading,
    meaning: parts.meaning,
  });
}
