import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Type } from "@google/genai";
import { KANJI_MNEMONIC_SYSTEM_PROMPT } from "@/src/constants/kanjiMnemonicPrompt";
import {
  KANJI_MNEMONIC_DEFAULT_GEMINI_MODEL,
  KANJI_MNEMONIC_RESPONSE_SCHEMA,
  extractSingleKanji,
  kanjiMnemonicFromGemini,
  kanjiMnemonicGeminiModelChain,
  kanjiMnemonicGeminiModelName,
  kanjiMnemonicUserPrompt,
  stripMnemonicMeta,
} from "./gemini-kanji-mnemonic";

describe("extractSingleKanji", () => {
  it("accepts one Han character and rejects words, kana, and Latin", () => {
    assert.equal(extractSingleKanji("  働  "), "働");
    assert.equal(extractSingleKanji("働く"), null);
    assert.equal(extractSingleKanji("はたらく"), null);
    assert.equal(extractSingleKanji("work"), null);
    assert.equal(extractSingleKanji(""), null);
  });
});

describe("kanjiMnemonicGeminiModelName", () => {
  it("defaults to flash-lite and strips models/", () => {
    assert.equal(kanjiMnemonicGeminiModelName(undefined), KANJI_MNEMONIC_DEFAULT_GEMINI_MODEL);
    assert.equal(kanjiMnemonicGeminiModelName("models/gemini-3.5-flash"), "gemini-3.5-flash");
  });
});

describe("kanjiMnemonicGeminiModelChain", () => {
  it("puts the preferred model first without duplicates", () => {
    const chain = kanjiMnemonicGeminiModelChain("gemini-3.5-flash");
    assert.equal(chain[0], "gemini-3.5-flash");
    assert.equal(chain.filter((model) => model === "gemini-3.5-flash").length, 1);
  });
});

describe("KANJI_MNEMONIC_SYSTEM_PROMPT", () => {
  it("asks for a Burmese story and bans explanation-style endings", () => {
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("物語"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("ဤပုံစံဖြင့်"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("သစ်ပင်အောက်"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("တစ်နေ့မှာ"), true);
  });
});

describe("kanjiMnemonicUserPrompt", () => {
  it("lists pinned component meanings for the story", () => {
    const prompt = kanjiMnemonicUserPrompt("働");
    assert.equal(prompt.includes("亻 = လူ"), true);
    assert.equal(prompt.includes("動 = လှုပ်ရှား"), true);
    assert.equal(prompt.includes("物語"), true);
  });
});

describe("stripMnemonicMeta", () => {
  it("drops explanation endings and keeps the scene", () => {
    assert.equal(
      stripMnemonicMeta(
        "လူတစ်ဦးသည် ကိုယ်လက်လှုပ်ရှားကာ အလုပ်လုပ်နေသည်။ ဤပုံစံဖြင့် အလုပ်လုပ်သည်ဟူသော အဓိပ္ပာယ်ကို မှတ်သားနိုင်သည်။",
      ),
      "လူတစ်ဦးသည် ကိုယ်လက်လှုပ်ရှားကာ အလုပ်လုပ်နေသည်။",
    );
  });
});

describe("KANJI_MNEMONIC_RESPONSE_SCHEMA", () => {
  it("requires only the radical mnemonic fields", () => {
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.type, Type.OBJECT);
    assert.deepEqual(KANJI_MNEMONIC_RESPONSE_SCHEMA.required, [
      "kanji",
      "jlptLevel",
      "meaningBurmese",
      "radicals",
      "storyBurmese",
    ]);
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.properties?.strokeCount, undefined);
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.properties?.onyomi, undefined);
  });
});

describe("kanjiMnemonicFromGemini", () => {
  it("keeps radicals and Burmese story, and drops readings, strokes, and English", () => {
    const parsed = kanjiMnemonicFromGemini(
      {
        kanji: "働",
        jlptLevel: "N4",
        meaningBurmese: "အလုပ်လုပ်သည် (to work)",
        strokeCount: 13,
        onyomi: "ドウ",
        kunyomi: "はたらく",
        vocabulary: ["働く"],
        meaningEnglish: "to work",
        radicals: [
          { symbol: "亻", meaningBurmese: "လူ" },
          { symbol: "動", meaningBurmese: "လှုပ်ရှားသည်" },
        ],
        storyBurmese:
          "လူတစ်ယောက် လှုပ်ရှားနေလျှင် အလုပ်လုပ်နေခြင်း ဖြစ်သည်။ ဤပုံစံဖြင့် အလုပ်လုပ်သည်ဟူသော အဓိပ္ပာယ်ကို မှတ်သားနိုင်သည်။ Work means moving.",
      },
      "働",
    );

    assert.ok(parsed.payload);
    assert.equal(parsed.payload?.kanji, "働");
    assert.equal(parsed.payload?.jlptLevel, "N4");
    assert.equal(parsed.payload?.meaningBurmese.includes("အလုပ်"), true);
    assert.equal(parsed.payload?.meaningBurmese.includes("work"), false);
    assert.equal(parsed.payload?.storyBurmese.includes("Work"), false);
    assert.equal(parsed.payload?.storyBurmese.includes("ဤပုံစံဖြင့်"), false);
    assert.equal(parsed.payload?.storyBurmese.includes("လူတစ်ယောက်"), true);
    assert.deepEqual(parsed.payload?.radicals, [
      { symbol: "亻", meaningBurmese: "လူ" },
      { symbol: "動", meaningBurmese: "လှုပ်ရှား" },
    ]);
    assert.equal("strokeCount" in (parsed.payload ?? {}), false);
    assert.equal("onyomi" in (parsed.payload ?? {}), false);
  });

  it("parses fenced JSON and snake_case aliases", () => {
    const parsed = kanjiMnemonicFromGemini(
      '```json\n{"kanji":"賃","jlpt_level":"n3","meaning_burmese":"လုပ်ခ","radicals":[{"symbol":"任","meaning_burmese":"တာဝန်"},{"symbol":"貝","meaning_burmese":"ငွေ"}],"story_burmese":"တာဝန်ယူပြီး ငွေပေးရသည်။"}\n```',
      "賃",
    );
    assert.equal(parsed.payload?.jlptLevel, "N3");
    assert.equal(parsed.payload?.meaningBurmese, "လုပ်ခ");
    assert.equal(parsed.payload?.radicals.length, 2);
  });

  it("replaces an inaccurate Gemini split with the visible components", () => {
    const parsed = kanjiMnemonicFromGemini(
      {
        kanji: "割",
        jlptLevel: "N3",
        meaningBurmese: "ခွဲသည်",
        radicals: [
          { symbol: "𣎵", meaningBurmese: "သစ်ပင်" },
          { symbol: "刂", meaningBurmese: "ဓား" },
        ],
        storyBurmese: "ဓားဖြင့် ခွဲသည်။",
      },
      "割",
    );
    assert.deepEqual(
      parsed.payload?.radicals.map((radical) => radical.symbol),
      ["害", "刂"],
    );
  });

  it("rejects a payload for a different kanji or with no radicals", () => {
    const wrong = kanjiMnemonicFromGemini(
      {
        kanji: "優",
        jlptLevel: "N3",
        meaningBurmese: "သာလွန်သည်",
        radicals: [{ symbol: "人", meaningBurmese: "လူ" }],
        storyBurmese: "လူက သာလွန်သည်။",
      },
      "働",
    );
    assert.equal(wrong.payload, null);

    const empty = kanjiMnemonicFromGemini(
      {
        kanji: "働",
        jlptLevel: "N4",
        meaningBurmese: "အလုပ်လုပ်သည်",
        radicals: [],
        storyBurmese: "ပုံပြင်",
      },
      "働",
    );
    assert.deepEqual(
      empty.payload?.radicals.map((radical) => radical.symbol),
      ["亻", "動"],
    );
  });
});
