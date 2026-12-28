import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addKanjiCardToDecks,
  kanjiDeckHasCard,
  kanjiFlashcardGlossMeaning,
  kanjiFlashcardMeaning,
  kanjiFlashcardReading,
  kanjiMnemonicToRow,
} from "./kanji-to-flashcard";
import type { KanjiMnemonicResponse } from "@/src/constants/kanjiMnemonicPrompt";

const sample: KanjiMnemonicResponse = {
  kanji: "男",
  jlptLevel: "N5",
  reading: "おとこ",
  meaningBurmese: "ယောက်ျား",
  radicals: [
    { symbol: "田", meaningBurmese: "လယ်ကွင်း" },
    { symbol: "力", meaningBurmese: "အား" },
  ],
  noteBurmese: "田 က လယ်၊ 力 က အား။ လယ်ထဲမှာ အားသုံးပြီး အလုပ်လုပ်သူက ယောက်ျား။",
};

test("maps a memory card into a flashcard row with meaning only", () => {
  const row = kanjiMnemonicToRow(sample);
  assert.equal(row.kanji, "男");
  assert.equal(row.meaning, "ယောက်ျား");
  assert.equal(row.meaning.includes("田 က လယ်"), false);
  assert.equal(kanjiFlashcardMeaning("ယောက်ျား\n田 က လယ်"), "ယောက်ျား");
  assert.equal(row.reading, "おとこ");
  assert.equal(kanjiFlashcardReading("男"), "おとこ");
  assert.equal(kanjiFlashcardReading("女"), "おんな");
  assert.equal(kanjiFlashcardReading("餌"), "えさ");
  assert.equal(kanjiFlashcardGlossMeaning("餌"), "အစာ");
});

test("adds the first kanji into a Kanji deck and skips duplicates", () => {
  const row = kanjiMnemonicToRow(sample);
  const first = addKanjiCardToDecks([], row, 1);
  assert.equal(first.added, true);
  assert.equal(first.decks[0]?.name, "Kanji");
  assert.equal(first.decks[0]?.source, "kanji");
  assert.equal(first.decks[0]?.cards[0]?.kanji, "男");
  assert.equal(kanjiDeckHasCard(first.decks, "男"), true);

  const second = addKanjiCardToDecks(first.decks, { ...row, id: "card_again" }, 2);
  assert.equal(second.added, false);
  assert.equal(second.decks[0]?.cards.length, 1);
});
