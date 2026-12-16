/**
 * Printable vocab sheet shaped like a textbook table:
 * a title, then rows of written form / reading / Myanmar meaning,
 * grouped under the kanji that opens each run (■ 含).
 * Example sentences stay with that kanji when they still contain it.
 */

const HAN = /\p{Script=Han}/u;

export type SheetEntry = {
  written: string;
  reading: string;
  meaning: string;
};

export type SheetBlock =
  | { type: "section"; label: string }
  | { type: "entry"; entry: SheetEntry };

export type FlashcardSheet = {
  title: string;
  blocks: SheetBlock[];
};

type CardFace = {
  kanji: string;
  reading: string;
  meaning: string;
};

export function buildFlashcardSheet(deck: { name: string; cards: CardFace[] }): FlashcardSheet {
  const title = deck.name.trim() || "Flashcards";
  const blocks: SheetBlock[] = [];
  let head: string | null = null;
  let sectionAt = -1;
  let sectionRows: SheetEntry[] = [];

  const closeSection = () => {
    if (sectionAt < 0 || !head) return;
    const section = blocks[sectionAt];
    if (section?.type === "section") section.label = sectionLabel(head, sectionRows);
    sectionAt = -1;
    sectionRows = [];
  };

  for (const card of deck.cards) {
    const kanji = card.kanji.trim();
    const reading = card.reading.trim();
    const meaning = card.meaning.trim();
    if (!kanji && !reading && !meaning) continue;

    const entry: SheetEntry = {
      written: kanji,
      reading,
      meaning,
    };

    if (head && kanji.includes(head)) {
      blocks.push({ type: "entry", entry });
      sectionRows.push(entry);
      continue;
    }

    const nextHead = firstHan(kanji);
    if (!nextHead) {
      closeSection();
      head = null;
      blocks.push({ type: "entry", entry });
      continue;
    }

    closeSection();
    head = nextHead;
    sectionAt = blocks.length;
    sectionRows = [entry];
    blocks.push({ type: "section", label: sectionLabel(nextHead, sectionRows) });
    blocks.push({ type: "entry", entry });
  }

  closeSection();
  return { title, blocks };
}

export function flashcardPdfFilename(title: string, now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10);
  const safe =
    title
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "flashcards";
  return `${safe}-${stamp}.pdf`;
}

export function wrapText(measure: (text: string) => number, text: string, maxWidth: number): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [""];
  if (maxWidth <= 0) return [normalized];
  if (measure(normalized) <= maxWidth) return [normalized];
  return layoutLines(measure, wrapSegments(normalized), maxWidth, true);
}

export function ellipsize(measure: (text: string) => number, text: string, maxWidth: number): string {
  const value = text.trim();
  if (!value || measure(value) <= maxWidth) return value;
  const mark = "…";
  const parts = graphemes(value);
  for (let count = parts.length - 1; count >= 0; count -= 1) {
    const next = parts.slice(0, count).join("") + mark;
    if (measure(next) <= maxWidth) return next;
  }
  return mark;
}

export type PackedBlock = {
  kind: "section" | "entry";
  height: number;
};

/** Split sheet blocks across pages. A section header stays with the row under it. */
export function packBlockPages(blocks: PackedBlock[], firstCapacity: number, restCapacity: number): number[][] {
  const pages: number[][] = [];
  let index = 0;

  while (index < blocks.length) {
    const capacity = pages.length === 0 ? firstCapacity : restCapacity;
    const page: number[] = [];
    let used = 0;

    while (index < blocks.length) {
      const current = blocks[index];
      const following = blocks[index + 1];
      const grouped = current?.kind === "section" && following?.kind === "entry";
      const span = grouped ? 2 : 1;
      const need = grouped ? current.height + following.height : (current?.height ?? 0);
      if (page.length > 0 && used + need > capacity) break;
      for (let step = 0; step < span; step += 1) page.push(index + step);
      used += need;
      index += span;
    }

    if (page.length === 0) break;
    pages.push(page);
  }

  return pages;
}

function firstHan(text: string): string | null {
  return text.match(HAN)?.[0] ?? null;
}

function sectionLabel(head: string, rows: SheetEntry[]): string {
  const exact = rows.find((row) => row.written === head && row.reading);
  return exact ? `■ ${head}（${exact.reading}）` : `■ ${head}`;
}

function graphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((part) => part.segment);
  }
  return Array.from(text);
}

/**
 * Units that may start a line.
 * Myanmar syllables stay whole: a grapheme break falls before vowel signs
 * such as ာ and း, which otherwise land on the next line as a half character.
 */
function wrapSegments(text: string): string[] {
  const parts = graphemes(text);
  const units: string[] = [];
  let index = 0;
  while (index < parts.length) {
    if (!isMyanmarSyllableStart(parts, index)) {
      units.push(parts[index] ?? "");
      index += 1;
      continue;
    }
    let syllable = parts[index] ?? "";
    index += 1;
    while (index < parts.length && isMyanmarContinuation(parts, index)) {
      syllable += parts[index] ?? "";
      index += 1;
    }
    units.push(syllable);
  }
  return units;
}

function layoutLines(
  measure: (text: string) => number,
  segments: string[],
  maxWidth: number,
  splitWide: boolean,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const segment of segments) {
    if (segment === " " && !line) continue;
    const candidate = line + segment;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      if (segment === " ") {
        line = "";
        continue;
      }
      if (splitWide && measure(segment) > maxWidth) {
        const broken = layoutLines(measure, graphemes(segment), maxWidth, false);
        lines.push(...broken.slice(0, -1));
        line = broken[broken.length - 1] ?? "";
        continue;
      }
      line = segment;
      continue;
    }
    if (!line && splitWide && segment !== " " && measure(segment) > maxWidth) {
      const broken = layoutLines(measure, graphemes(segment), maxWidth, false);
      lines.push(...broken.slice(0, -1));
      line = broken[broken.length - 1] ?? "";
      continue;
    }
    line = candidate;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function isMyanmarSyllableStart(parts: string[], index: number): boolean {
  const cluster = parts[index] ?? "";
  const head = cluster.codePointAt(0);
  if (head === undefined || !isMyanmarOnset(head)) return false;
  const previous = parts[index - 1] ?? "";
  const previousCode = lastCodePoint(previous);
  if (previousCode === 0x1039) return false;
  const nextCode = secondCodePoint(cluster) ?? (parts[index + 1] ?? "").codePointAt(0);
  return nextCode !== 0x103a;
}

function isMyanmarContinuation(parts: string[], index: number): boolean {
  if (isMyanmarSyllableStart(parts, index)) return false;
  const cluster = parts[index] ?? "";
  if (!cluster) return false;
  for (const char of cluster) {
    const code = char.codePointAt(0) ?? 0;
    if (!isMyanmarCode(code)) return false;
  }
  return true;
}

function isMyanmarOnset(code: number): boolean {
  return (
    (code >= 0x1000 && code <= 0x102a) ||
    code === 0x103f ||
    (code >= 0x105a && code <= 0x105d)
  );
}

function isMyanmarCode(code: number): boolean {
  return (
    (code >= 0x1000 && code <= 0x109f) ||
    (code >= 0xa9e0 && code <= 0xa9ff) ||
    (code >= 0xaa60 && code <= 0xaa7f)
  );
}

function secondCodePoint(text: string): number | undefined {
  const chars = Array.from(text);
  return chars[1]?.codePointAt(0);
}

function lastCodePoint(text: string): number | undefined {
  const chars = Array.from(text);
  return chars[chars.length - 1]?.codePointAt(0);
}
