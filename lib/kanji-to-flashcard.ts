/**
 * Turn a kanji memory card into a flashcard row and keep those cards in one Kanji deck.
 */

import { createDeck, freshCard } from "@/lib/decks";
import { uid } from "@/lib/id";
import { hanCharactersInWord, isCompoundKanjiWord } from "@/lib/kanji-char";
import { KANJI_GLOSS } from "@/lib/kanji-gloss";
import type { Deck, VocabRow } from "@/lib/types";
import type { KanjiMnemonicResponse } from "@/src/constants/kanjiMnemonicPrompt";

export const KANJI_DECK_NAME = "Kanji";

function readingParts(raw: string | undefined): string[] {
  return (raw ?? "")
    .split("・")
    .map((part) => part.trim())
    .filter(Boolean);
}

function firstReading(raw: string | undefined): string {
  return readingParts(raw)[0] ?? "";
}

function standaloneReading(raw: string | undefined): string {
  const parts = readingParts(raw);
  return parts[parts.length - 1] ?? "";
}

function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

export function cleanKanjiReading(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const first = katakanaToHiragana(raw.trim()).split(/[・、,\/\s]+/)[0] ?? "";
  return first.replace(/[^\u3041-\u3096ー]/g, "");
}

export function kanjiFlashcardReading(word: string, preferred?: string): string {
  const fromCard = cleanKanjiReading(preferred);
  if (fromCard) return fromCard;
  if (!isCompoundKanjiWord(word)) {
    const hans = hanCharactersInWord(word);
    return standaloneReading(KANJI_GLOSS[hans[0] ?? word]?.reading);
  }
  const parts = hanCharactersInWord(word).map((kanji) => firstReading(KANJI_GLOSS[kanji]?.reading));
  return parts.every(Boolean) ? parts.join("") : "";
}

export function kanjiFlashcardGlossMeaning(word: string): string {
  if (isCompoundKanjiWord(word)) return "";
  const hans = hanCharactersInWord(word);
  return KANJI_GLOSS[hans[0] ?? word]?.meaning.split("/")[0]?.trim() ?? "";
}

export function kanjiFlashcardMeaning(raw: string): string {
  return raw.split(/\r?\n/)[0]?.trim() ?? "";
}

export function kanjiMnemonicToRow(card: KanjiMnemonicResponse): VocabRow {
  return {
    id: uid("card"),
    kanji: card.kanji.trim(),
    reading: kanjiFlashcardReading(card.kanji, card.reading),
    meaning: kanjiFlashcardMeaning(card.meaningBurmese) || kanjiFlashcardGlossMeaning(card.kanji),
  };
}

export function findKanjiDeck(decks: Deck[]): Deck | undefined {
  return decks.find((deck) => deck.source === "kanji" || deck.name === KANJI_DECK_NAME);
}

export function kanjiDeckHasCard(decks: Deck[], kanji: string): boolean {
  const deck = findKanjiDeck(decks);
  return Boolean(deck?.cards.some((card) => card.kanji === kanji));
}

export function addKanjiCardToDecks(
  decks: Deck[],
  row: VocabRow,
  now = Date.now(),
): { decks: Deck[]; added: boolean } {
  const kanji = row.kanji.trim();
  if (!kanji) return { decks, added: false };

  const existing = findKanjiDeck(decks);
  if (existing?.cards.some((card) => card.kanji === kanji)) {
    return { decks, added: false };
  }

  if (!existing) {
    return {
      decks: [
        createDeck({
          name: KANJI_DECK_NAME,
          rows: [row],
          source: "kanji",
          now,
        }),
        ...decks,
      ],
      added: true,
    };
  }

  return {
    decks: decks.map((deck) =>
      deck.id === existing.id
        ? {
            ...deck,
            source: "kanji",
            updatedAt: now,
            cards: [...deck.cards, freshCard(row, now)],
          }
        : deck,
    ),
    added: true,
  };
}
