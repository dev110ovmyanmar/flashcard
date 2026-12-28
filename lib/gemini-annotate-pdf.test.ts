import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANNOTATE_PDF_DEFAULT_MODEL,
  annotatePdfModelChain,
  payloadFromAnnotatePdf,
} from "./gemini-annotate-pdf";

test("defaults annotate model chain to flash-lite", () => {
  assert.equal(ANNOTATE_PDF_DEFAULT_MODEL, "gemini-3.5-flash-lite");
  assert.equal(annotatePdfModelChain(undefined)[0], "gemini-3.5-flash-lite");
  assert.equal(annotatePdfModelChain(undefined).includes("gemini-2.5-flash"), false);
});

test("parses structured annotate JSON", () => {
  const parsed = payloadFromAnnotatePdf(
    JSON.stringify({
      pages: [
        {
          pageNumber: 4,
          originalSummary: "Chapter 4",
          vocabList: [{ word: "旅行", reading: "りょこう", burmeseMeaning: "ခရီးသွားခြင်း" }],
          kaiwaLines: [],
        },
      ],
    }),
    [4],
  );
  assert.equal(parsed.pages[0]?.pageNumber, 4);
  assert.equal(parsed.pages[0]?.originalSummary, "Chapter 4");
  assert.equal(parsed.pages[0]?.vocabList[0]?.word, "旅行");
  assert.equal(parsed.pages[0]?.kaiwaLines.length, 0);
});

test("parses kaiwa lines with Burmese translations", () => {
  const parsed = payloadFromAnnotatePdf(
    JSON.stringify({
      pages: [
        {
          pageNumber: 2,
          originalSummary: "会話",
          vocabList: [],
          kaiwaLines: [
            {
              speaker: "ミラー",
              japanese: "おはようございます。",
              burmese: "မင်္ဂလာပါ။",
            },
          ],
        },
      ],
    }),
    [2],
  );
  assert.equal(parsed.pages[0]?.kaiwaLines[0]?.speaker, "ミラー");
  assert.equal(parsed.pages[0]?.kaiwaLines[0]?.japanese, "おはようございます。");
  assert.match(parsed.pages[0]?.kaiwaLines[0]?.burmese ?? "", /မင်္ဂလာပါ/);
});

test("keeps Chapter 4 vocab rows and drops example sentences", () => {
  const parsed = payloadFromAnnotatePdf(
    JSON.stringify({
      pages: [
        {
          pageNumber: 1,
          originalSummary: "Chapter 4",
          vocabList: [
            { word: "健やか", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" },
            {
              word: "健やかに育つ",
              reading: "すこやかにそだつ",
              burmeseMeaning: "ကျန်းကျန်းမာမာနှင့်ကြီးပြင်းလာသည်",
            },
            { word: "保健室", reading: "ほけんしつ", burmeseMeaning: "ဆေးပေးခန်း" },
            { word: "健康的な", reading: "けんこうてきな", burmeseMeaning: "ကျန်းကျန်းမာမာဖြင့်" },
            { word: "診る", reading: "みる", burmeseMeaning: "လူနာကြည့်သည်" },
            {
              word: "医者に診てもらう",
              reading: "いしゃにみてもらう",
              burmeseMeaning: "ဆရာဝန်ပြသည်",
            },
          ],
          kaiwaLines: [],
        },
      ],
    }),
    [1],
  );
  assert.deepEqual(
    parsed.pages[0]?.vocabList.map((item) => item.word),
    ["健やか", "保健室", "健康的な", "診る"],
  );
});

test("strips furigana markup from vocab words", () => {
  const parsed = payloadFromAnnotatePdf(
    JSON.stringify({
      pages: [
        {
          pageNumber: 1,
          originalSummary: "Chapter 4",
          vocabList: [
            { word: "健やか《すこやか》", reading: "すこやか", burmeseMeaning: "ကျန်းမာခြင်း" },
            { word: "健康的《けんこうてき》な", reading: "けんこうてきな", burmeseMeaning: "ကျန်းကျန်းမာမာဖြင့်" },
            { word: "診《み》る", reading: "", burmeseMeaning: "လူနာကြည့်သည်" },
            {
              word: "健やかに育つ《すこやかにそだつ》",
              reading: "すこやかにそだつ",
              burmeseMeaning: "ကျန်းကျန်းမာမာနှင့်ကြီးပြင်းလာသည်",
            },
          ],
          kaiwaLines: [],
        },
      ],
    }),
    [1],
  );
  assert.deepEqual(
    parsed.pages[0]?.vocabList.map((item) => item.word),
    ["健やか", "健康的な", "診る"],
  );
  assert.equal(parsed.pages[0]?.vocabList[2]?.reading, "み");
});

test("drops example sentence rows even when a page has many of them", () => {
  const vocabList = [
    { word: "配る", reading: "くばる", burmeseMeaning: "ဖြန့်ဝေသည်" },
    ...Array.from({ length: 30 }, (_, index) => ({
      word: `例文${index + 1}を読む`,
      reading: `れいぶん${index + 1}をよむ`,
      burmeseMeaning: "ဥပမာစာကြောင်းကို ဖတ်သည်",
    })),
  ];
  const parsed = payloadFromAnnotatePdf(
    {
      pages: [
        {
          pageNumber: 2,
          originalSummary: "Chapter 4",
          vocabList,
          kaiwaLines: [],
        },
      ],
    },
    [2],
  );
  assert.equal(parsed.pages[0]?.vocabList.length, 1);
  assert.equal(parsed.pages[0]?.vocabList[0]?.word, "配る");
});

test("remaps sliced page numbers back to the textbook pages", () => {
  const parsed = payloadFromAnnotatePdf(
    {
      pages: [
        {
          pageNumber: 1,
          originalSummary: "会話",
          vocabList: [],
          kaiwaLines: [],
        },
      ],
    },
    [7],
  );
  assert.equal(parsed.pages[0]?.pageNumber, 7);
});
