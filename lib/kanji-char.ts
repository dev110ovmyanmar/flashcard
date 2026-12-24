const JAPANESE_WORD_CHAR = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;
const MAX_KANJI_WORD = 8;

function compactJapanese(raw: string): string {
  return raw.replace(/\u0000/g, "").replace(/\s+/g, "").trim();
}

/** One Han character after trim. Extra kana, words, or Latin are rejected. */
export function extractSingleKanji(raw: string): string | null {
  const trimmed = compactJapanese(raw);
  if (!trimmed) return null;
  const chars = [...trimmed];
  if (chars.length !== 1) return null;
  const kanji = chars[0] ?? "";
  return /\p{Script=Han}/u.test(kanji) ? kanji : null;
}

/**
 * One kanji or a short Japanese word that contains at least one kanji.
 * Accepts 住, 住所, 好き, 働く. Rejects pure kana, Latin, and longer strings.
 */
export function extractKanjiWord(raw: string): string | null {
  const trimmed = compactJapanese(raw);
  if (!trimmed) return null;
  const chars = [...trimmed];
  if (chars.length < 1 || chars.length > MAX_KANJI_WORD) return null;
  if (!chars.every((char) => JAPANESE_WORD_CHAR.test(char))) return null;
  if (!chars.some((char) => /\p{Script=Han}/u.test(char))) return null;
  return trimmed;
}

export function hanCharactersInWord(word: string): string[] {
  return [...word].filter((char) => /\p{Script=Han}/u.test(char));
}

export function isCompoundKanjiWord(word: string): boolean {
  return hanCharactersInWord(word).length >= 2;
}
