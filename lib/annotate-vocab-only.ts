/**
 * Keep dictionary vocab rows and drop example sentences / usage phrases.
 */

import type { AnnotateVocabItem } from "@/src/constants/annotatePdfPrompt";

const SENTENCE_PUNCT_RE = /[。．！？!?]/;
const PARTICLE_RE = /[をがはへも]/;
const PHRASE_PARTICLE_RE = /[にでとの]/;
const DICTIONARY_NI_VERB_RE = /(?:にする|になる)$/;
const FURIGANA_MARKUP_RE = /《[^》]*》|（[ぁ-んァ-ヶー]+）|\([ぁ-んァ-ヶー]+\)|\[[ぁ-んァ-ヶー]+\]/g;

/** Drop 漢字《よみ》 / 漢字（よみ） so the sheet shows the headword only. */
export function stripAnnotateVocabMarkup(word: string): string {
  return word.replace(FURIGANA_MARKUP_RE, "").replace(/\s+/g, "").trim();
}

export function readingFromAnnotateMarkup(word: string): string {
  const readings: string[] = [];
  const pattern = /《([^》]*)》|（([ぁ-んァ-ヶー]+)）|\(([ぁ-んァ-ヶー]+)\)|\[([ぁ-んァ-ヶー]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(word)) !== null) {
    const reading = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").trim();
    if (reading) readings.push(reading);
  }
  return readings.join("");
}

export function cleanAnnotateVocabItem(item: AnnotateVocabItem): AnnotateVocabItem {
  const word = stripAnnotateVocabMarkup(item.word);
  const reading = item.reading.trim() || readingFromAnnotateMarkup(item.word);
  return { ...item, word, reading };
}

export function isAnnotateVocabOnly(word: string): boolean {
  const text = stripAnnotateVocabMarkup(word);
  if (!text) return false;
  if (SENTENCE_PUNCT_RE.test(text)) return false;
  if (PARTICLE_RE.test(text)) return false;
  if (hasInnerNaPhrase(text)) return false;
  if (DICTIONARY_NI_VERB_RE.test(text)) {
    return !PHRASE_PARTICLE_RE.test(text.replace(DICTIONARY_NI_VERB_RE, ""));
  }
  if (PHRASE_PARTICLE_RE.test(text) && !isDictionaryNaAdjective(text)) return false;
  return true;
}

function isDictionaryNaAdjective(text: string): boolean {
  return text.endsWith("な") && !/[にでとのをがはへも]/.test(text.slice(0, -1));
}

function hasInnerNaPhrase(text: string): boolean {
  const index = text.indexOf("な");
  return index >= 0 && index < text.length - 1;
}
