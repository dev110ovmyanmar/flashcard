import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildFlashcardSheet,
  ellipsize,
  flashcardPdfFilename,
  packBlockPages,
  wrapText,
} from "./flashcard-sheet";

function card(kanji: string, reading: string, meaning: string) {
  return { kanji, reading, meaning };
}

test("groups workbook rows under the kanji they still contain", () => {
  const sheet = buildFlashcardSheet({
    name: "1章 生活①",
    cards: [
      card("含む", "ふくむ", "ပါဝင်သည်"),
      card("含める", "ふくめる", "ပါဝင်စေသည်"),
      card("口に水を含む", "くちにみずをふくむ", "ပါးစပ်ထဲ ရေပါသည်"),
      card("混じる", "まじる", "ရောနှောသည်"),
      card("米の中に麦が混じっている", "こめのなかにむぎがまじっている", "ဆန်ထဲ ဂျုံရောနေသည်"),
    ],
  });

  assert.equal(sheet.title, "1章 生活①");
  assert.deepEqual(
    sheet.blocks.map((block) => (block.type === "section" ? block.label : block.entry.written)),
    ["■ 含", "含む", "含める", "口に水を含む", "■ 混", "混じる", "米の中に麦が混じっている"],
  );
});

test("puts a single-character reading on the section label", () => {
  const sheet = buildFlashcardSheet({
    name: "料理",
    cards: [
      card("含", "ガン", "ပါဝင်သည်"),
      card("含む", "ふくむ", "ပါဝင်သည်"),
    ],
  });

  assert.equal(sheet.blocks[0]?.type === "section" ? sheet.blocks[0].label : "", "■ 含（ガン）");
});

test("keeps kana-only cards as rows and skips blanks", () => {
  const sheet = buildFlashcardSheet({
    name: "  ",
    cards: [
      card("", "", "   "),
      card("", "ほんと", "တကယ်"),
      card("経験", "けいけん", "အတွေ့အကြုံ"),
    ],
  });

  assert.equal(sheet.title, "Flashcards");
  assert.equal(sheet.blocks[0]?.type, "entry");
  assert.equal(sheet.blocks[1]?.type, "section");
  assert.equal(sheet.blocks.length, 3);
});

test("merges compounds that share the opening kanji and starts a new section when it changes", () => {
  const sheet = buildFlashcardSheet({
    name: "N2 core",
    cards: [
      card("経験", "けいけん", "အတွေ့အကြုံ"),
      card("経済", "けいざい", "စီးပွားရေး"),
      card("政治", "せいじ", "နိုင်ငံရေး"),
    ],
  });

  assert.deepEqual(
    sheet.blocks.map((block) => (block.type === "section" ? block.label : block.entry.written)),
    ["■ 経", "経験", "経済", "■ 政", "政治"],
  );
});

test("wraps by grapheme and keeps a short line intact", () => {
  const widthOf = (text: string) => text.length;
  assert.deepEqual(wrapText(widthOf, "含む", 10), ["含む"]);
  assert.deepEqual(wrapText(widthOf, "abcdef", 3), ["abc", "def"]);
  assert.deepEqual(wrapText(widthOf, "", 10), [""]);
});

test("moves a whole Myanmar syllable to the next line instead of splitting it", () => {
  const widthOf = (text: string) => [...text].length;
  assert.deepEqual(wrapText(widthOf, "ပါဝင်သည်", 20), ["ပါဝင်သည်"]);
  assert.deepEqual(wrapText(widthOf, "ကန်ကန်", 4), ["ကန်", "ကန်"]);
  assert.deepEqual(wrapText(widthOf, "မြန်မာ", 5), ["မြန်", "မာ"]);
  assert.deepEqual(wrapText(widthOf, "ပါးစပ်ထဲ", 4), ["ပါး", "စပ်", "ထဲ"]);
  assert.deepEqual(wrapText(widthOf, "ကျောင်းသား", 8), ["ကျောင်း", "သား"]);
  assert.deepEqual(wrapText(widthOf, "လျှောက်ထားသည်", 7), ["လျှောက်", "ထားသည်"]);
  assert.deepEqual(wrapText(widthOf, "ဂျုံရောနေသည်", 5), ["ဂျုံ", "ရောနေ", "သည်"]);
  assert.deepEqual(wrapText(widthOf, "ရေပါသည်", 3), ["ရေ", "ပါ", "သည်"]);
  assert.deepEqual(wrapText(widthOf, "ရေ ပါ", 2), ["ရေ", "ပါ"]);
});

test("splits a Myanmar syllable only when that syllable is wider than the line", () => {
  const widthOf = (text: string) => [...text].length;
  assert.deepEqual(wrapText(widthOf, "မြန်", 2), ["မြ", "န်"]);
});

test("ellipsizes text that does not fit", () => {
  const widthOf = (text: string) => text.length;
  assert.equal(ellipsize(widthOf, "生活", 10), "生活");
  assert.equal(ellipsize(widthOf, "abcdef", 4), "abc…");
});

test("keeps a section header with its first row when packing pages", () => {
  const blocks = [
    { kind: "section" as const, height: 20 },
    { kind: "entry" as const, height: 30 },
    { kind: "entry" as const, height: 30 },
    { kind: "section" as const, height: 20 },
    { kind: "entry" as const, height: 30 },
  ];

  assert.deepEqual(packBlockPages(blocks, 80, 80), [
    [0, 1, 2],
    [3, 4],
  ]);
  assert.deepEqual(packBlockPages(blocks, 50, 50), [
    [0, 1],
    [2],
    [3, 4],
  ]);
});

test("builds a dated pdf filename", () => {
  const name = flashcardPdfFilename("1章 生活/料理", new Date("2026-04-02T00:00:00.000Z"));
  assert.equal(name, "1章 生活 料理-2026-04-02.pdf");
});
