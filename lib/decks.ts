import { uid } from "@/lib/id";
import { isWeak } from "@/lib/srs";
import type { Card, Deck, DeckSource, ScanMode, VocabRow } from "@/lib/types";

export function cardFace(card: Pick<Card, "kanji" | "reading">): string {
  return card.kanji.trim() || card.reading.trim();
}

function hasFace(row: Pick<VocabRow, "kanji" | "reading">): boolean {
  return Boolean(row.kanji.trim() || row.reading.trim());
}

export function freshCard(row: Pick<VocabRow, "id" | "kanji" | "reading" | "meaning">, now = Date.now()): Card {
  return {
    id: row.id || uid("card"),
    kanji: row.kanji.trim(),
    reading: row.reading.trim(),
    meaning: row.meaning.trim(),
    ease: 2.5,
    intervalDays: 0,
    repetitions: 0,
    dueAt: now,
    lapses: 0,
    reviews: 0,
  };
}

export function createDeck(input: {
  name: string;
  rows: VocabRow[];
  source: DeckSource;
  scanMode?: ScanMode;
  now?: number;
}): Deck {
  const now = input.now ?? Date.now();
  return {
    id: uid("deck"),
    name: input.name.trim(),
    createdAt: now,
    updatedAt: now,
    source: input.source,
    scanMode: input.scanMode,
    cards: input.rows.filter(hasFace).map((row) => freshCard(row, now)),
  };
}

function byAge(a: Deck, b: Deck): number {
  return a.createdAt - b.createdAt || a.updatedAt - b.updatedAt;
}

/**
 * Fold the selected decks into the earliest one.
 * That deck's first card stays first, and the latest deck's last card stays last.
 * Cards keep their own ids and review history. The other selected decks are removed.
 */
export function mergeDecks(decks: Deck[], selectedIds: Iterable<string>, now = Date.now()): Deck[] {
  const selected = new Set(selectedIds);
  const chosen = decks.filter((deck) => selected.has(deck.id)).sort(byAge);
  if (chosen.length < 2) return decks;

  const seen = new Set<string>();
  const cards: Deck["cards"] = [];
  for (const deck of chosen) {
    for (const card of deck.cards) {
      if (seen.has(card.id)) continue;
      seen.add(card.id);
      cards.push(card);
    }
  }

  const merged: Deck = {
    ...chosen[0]!,
    cards,
    updatedAt: now,
  };

  let inserted = false;
  const next: Deck[] = [];
  for (const deck of decks) {
    if (!selected.has(deck.id)) {
      next.push(deck);
      continue;
    }
    if (!inserted) {
      next.push(merged);
      inserted = true;
    }
  }
  return next;
}

export function mergeDeck(deck: Deck, name: string, rows: VocabRow[], now = Date.now()): Deck {
  const cards = rows
    .filter(hasFace)
    .map((row) => {
      const previous = deck.cards.find((card) => card.id === row.id);
      if (!previous) return freshCard(row, now);
      return {
        ...previous,
        kanji: row.kanji.trim(),
        reading: row.reading.trim(),
        meaning: row.meaning.trim(),
      };
    });

  return {
    ...deck,
    name: name.trim(),
    cards,
    updatedAt: now,
  };
}

export function deckStats(deck: Deck) {
  const total = deck.cards.length;
  const weak = deck.cards.filter(isWeak).length;
  const remembered = deck.cards.filter((card) => card.lastGrade === "easy").length;
  return { total, weak, remembered };
}

export function blankRows(count = 3): VocabRow[] {
  return Array.from({ length: count }, () => ({
    id: uid("card"),
    kanji: "",
    reading: "",
    meaning: "",
  }));
}

export function withIds(rows: Array<Pick<VocabRow, "kanji" | "reading" | "meaning">>): VocabRow[] {
  return rows.map((row) => ({
    id: uid("card"),
    kanji: row.kanji,
    reading: row.reading,
    meaning: row.meaning,
  }));
}
