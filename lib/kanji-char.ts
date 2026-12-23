/** One Han character after trim. Extra kana, words, or Latin are rejected. */
export function extractSingleKanji(raw: string): string | null {
  const trimmed = raw.replace(/\u0000/g, "").trim();
  if (!trimmed) return null;
  const chars = [...trimmed];
  if (chars.length !== 1) return null;
  const kanji = chars[0] ?? "";
  return /\p{Script=Han}/u.test(kanji) ? kanji : null;
}
