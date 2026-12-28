import assert from "node:assert/strict";
import { test } from "node:test";
import { annotateVocabToRows } from "./annotate-to-goi";

test("turns annotated vocab into flashcard rows", () => {
  const rows = annotateVocabToRows([
    { word: "旅行", reading: "りょこう", burmeseMeaning: "ခရီးသွားခြင်း" },
    { word: "", reading: "", burmeseMeaning: "" },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.kanji, "旅行");
  assert.equal(rows[0]?.reading, "りょこう");
  assert.match(rows[0]?.meaning ?? "", /ခရီး/);
});

test("saves headwords after stripping furigana markup", () => {
  const rows = annotateVocabToRows([
    { word: "健やか《すこやか》", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" },
    { word: "診《み》る", reading: "みる", burmeseMeaning: "လူနာကြည့်သည်" },
  ]);
  assert.deepEqual(
    rows.map((row) => row.kanji),
    ["健やか", "診る"],
  );
  assert.equal(rows[0]?.reading, "すこやか");
});

test("saves vocab rows and drops example sentences", () => {
  const rows = annotateVocabToRows([
    { word: "健やか", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" },
    {
      word: "健やかに育つ",
      reading: "すこやかにそだつ",
      burmeseMeaning: "ကျန်းကျန်းမာမာနှင့်ကြီးပြင်းလာသည်",
    },
    { word: "診る", reading: "みる", burmeseMeaning: "လူနာကြည့်သည်" },
    {
      word: "医者に診てもらう",
      reading: "いしゃにみてもらう",
      burmeseMeaning: "ဆရာဝန်ပြသည်",
    },
  ]);
  assert.deepEqual(
    rows.map((row) => row.kanji),
    ["健やか", "診る"],
  );
});
