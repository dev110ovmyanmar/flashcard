import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getKanjiComponents, pinKanjiRadicals, pinMnemonicRadicals } from "./kanji-components";

describe("getKanjiComponents", () => {
  it("uses the visible Japanese split, not a guessed lookalike", () => {
    assert.deepEqual(getKanjiComponents("働"), ["亻", "動"]);
    assert.deepEqual(getKanjiComponents("賃"), ["任", "貝"]);
    assert.deepEqual(getKanjiComponents("割"), ["害", "刂"]);
    assert.deepEqual(getKanjiComponents("増"), ["土", "曽"]);
    assert.deepEqual(getKanjiComponents("優"), ["亻", "憂"]);
    assert.deepEqual(getKanjiComponents("語"), ["訁", "吾"]);
    assert.deepEqual(getKanjiComponents("休"), ["亻", "木"]);
    assert.deepEqual(getKanjiComponents("新"), ["立", "木", "斤"]);
    assert.deepEqual(getKanjiComponents("習"), ["羽", "白"]);
    assert.deepEqual(getKanjiComponents("空"), ["穴", "工"]);
    assert.deepEqual(getKanjiComponents("理"), ["王", "里"]);
    assert.deepEqual(getKanjiComponents("答"), ["竹", "合"]);
    assert.deepEqual(getKanjiComponents("学"), ["⺍", "冖", "子"]);
    assert.deepEqual(getKanjiComponents("曜"), ["日", "羽", "隹"]);
    assert.deepEqual(getKanjiComponents("北"), ["丬", "匕"]);
    assert.deepEqual(getKanjiComponents("日"), ["日"]);
    assert.deepEqual(getKanjiComponents("楽"), ["冫", "白", "木"]);
  });
});

describe("pinKanjiRadicals", () => {
  it("replaces a wrong Gemini split and keeps the matching Burmese gloss", () => {
    const pinned = pinKanjiRadicals("割", [
      { symbol: "𣎵", meaningBurmese: "သစ်ပင်" },
      { symbol: "刂", meaningBurmese: "ဓား" },
    ]);
    assert.deepEqual(pinned, [
      { symbol: "害", meaningBurmese: "အန္တရာယ်" },
      { symbol: "刂", meaningBurmese: "ဓား" },
    ]);
    assert.equal(pinKanjiRadicals("習", [])[0]?.meaningBurmese, "တောင်ပံ");
  });

  it("does not copy a lookalike meaning onto the real component", () => {
    const pinned = pinKanjiRadicals("優", [
      { symbol: "亻", meaningBurmese: "လူ" },
      { symbol: "受", meaningBurmese: "ခံယူသည်" },
    ]);
    assert.equal(pinned[0]?.meaningBurmese, "လူ");
    assert.equal(pinned[1]?.symbol, "憂");
    assert.notEqual(pinned[1]?.meaningBurmese, "ခံယူသည်");
  });
});

describe("pinMnemonicRadicals", () => {
  it("keeps IDS parts for one kanji and each character for a compound", () => {
    assert.deepEqual(
      pinMnemonicRadicals("好き", [
        { symbol: "女", meaningBurmese: "မိန်းမ" },
        { symbol: "子", meaningBurmese: "ကလေး" },
      ]).map((radical) => radical.symbol),
      ["女", "子"],
    );
    assert.deepEqual(
      pinMnemonicRadicals("住所", [
        { symbol: "住", meaningBurmese: "နေထိုင်" },
        { symbol: "所", meaningBurmese: "နေရာ" },
      ]),
      [
        { symbol: "住", meaningBurmese: "နေထိုင်" },
        { symbol: "所", meaningBurmese: "နေရာ" },
      ],
    );
  });
});
