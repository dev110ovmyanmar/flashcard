import assert from "node:assert/strict";
import { test } from "node:test";
import {
  annotateResultHasContent,
  keepAnnotateResults,
  pageTextHasContent,
  pixelsLookBlank,
} from "./annotate-blank-page";

test("treats empty or number-only page text as blank", () => {
  assert.equal(pageTextHasContent(""), false);
  assert.equal(pageTextHasContent("   \n  12  "), false);
  assert.equal(pageTextHasContent("健やか"), true);
  assert.equal(pageTextHasContent("おはようございます。"), true);
  assert.equal(pageTextHasContent("မင်္ဂလာပါ"), true);
});

test("treats nearly white pixels as a blank page", () => {
  const white = new Uint8ClampedArray(64 * 4).fill(255);
  assert.equal(pixelsLookBlank(white, 1), true);

  const inked = new Uint8ClampedArray(64 * 4).fill(255);
  for (let i = 0; i < 8; i += 1) {
    inked[i * 4] = 20;
    inked[i * 4 + 1] = 20;
    inked[i * 4 + 2] = 20;
  }
  assert.equal(pixelsLookBlank(inked, 1), false);
});

test("drops annotate results with no vocab or kaiwa", () => {
  const kept = keepAnnotateResults([
    { pageNumber: 1, originalSummary: "Chapter 4", vocabList: [{ word: "健やか", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" }], kaiwaLines: [] },
    { pageNumber: 2, originalSummary: "", vocabList: [], kaiwaLines: [] },
    {
      pageNumber: 3,
      originalSummary: "会話",
      vocabList: [],
      kaiwaLines: [{ speaker: "ミラー", japanese: "おはよう。", burmese: "မင်္ဂလာပါ။" }],
    },
  ]);
  assert.deepEqual(
    kept.map((page) => page.pageNumber),
    [1, 3],
  );
  assert.equal(annotateResultHasContent(kept[0]!), true);
});

test("strips furigana markup from kept annotate results", () => {
  const kept = keepAnnotateResults([
    {
      pageNumber: 1,
      originalSummary: "Chapter 4",
      vocabList: [
        { word: "健やか《すこやか》", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" },
        { word: "診《み》る", reading: "みる", burmeseMeaning: "လူနာကြည့်သည်" },
      ],
      kaiwaLines: [],
    },
  ]);
  assert.deepEqual(
    kept[0]?.vocabList.map((item) => item.word),
    ["健やか", "診る"],
  );
});

test("drops example sentences from kept annotate results", () => {
  const kept = keepAnnotateResults([
    {
      pageNumber: 1,
      originalSummary: "Chapter 4",
      vocabList: [
        { word: "健やか", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" },
        { word: "健やかに育つ", reading: "すこやかにそだつ", burmeseMeaning: "ကျန်းကျန်းမာမာနှင့်ကြီးပြင်းလာသည်" },
        { word: "診る", reading: "みる", burmeseMeaning: "လူနာကြည့်သည်" },
      ],
      kaiwaLines: [],
    },
  ]);
  assert.deepEqual(
    kept[0]?.vocabList.map((item) => item.word),
    ["健やか", "診る"],
  );
});
