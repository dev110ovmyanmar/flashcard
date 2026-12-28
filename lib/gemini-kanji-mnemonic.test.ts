import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Type } from "@google/genai";
import { KANJI_MNEMONIC_SYSTEM_PROMPT } from "@/src/constants/kanjiMnemonicPrompt";
import {
  KANJI_MNEMONIC_DEFAULT_GEMINI_MODEL,
  KANJI_MNEMONIC_RESPONSE_SCHEMA,
  extractKanjiWord,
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

describe("extractKanjiWord", () => {
  it("accepts one kanji and short words that contain kanji", () => {
    assert.equal(extractKanjiWord("  働  "), "働");
    assert.equal(extractKanjiWord("働く"), "働く");
    assert.equal(extractKanjiWord("住所"), "住所");
    assert.equal(extractKanjiWord("好き"), "好き");
    assert.equal(extractKanjiWord("住 所"), "住所");
    assert.equal(extractKanjiWord("はたらく"), null);
    assert.equal(extractKanjiWord("work"), null);
    assert.equal(extractKanjiWord("住所ですよこれは長い"), null);
    assert.equal(extractKanjiWord(""), null);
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
  it("asks for a notebook-style Burmese note with one reading and no related words", () => {
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("kunyomi"), false);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("onyomi"), false);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("compounds"), false);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("noteBurmese"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("reading"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("えさ"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("住所"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("ဤပုံစံဖြင့်"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("N5"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("田 က လယ်"), true);
    assert.equal(KANJI_MNEMONIC_SYSTEM_PROMPT.includes("訓読み"), true);
  });
});

describe("kanjiMnemonicUserPrompt", () => {
  it("lists pinned component meanings and skips readings", () => {
    const prompt = kanjiMnemonicUserPrompt("働");
    assert.equal(prompt.includes("亻 = လူ"), true);
    assert.equal(prompt.includes("動 = လှုပ်ရှား"), true);
    assert.equal(prompt.includes("kunyomi"), false);
    assert.equal(prompt.includes("参考読み"), false);
    assert.equal(prompt.includes("N5ノート"), true);

    const man = kanjiMnemonicUserPrompt("男");
    assert.equal(man.includes("田 = လယ်ကွင်း"), true);
    assert.equal(man.includes("力 = အား"), true);
  });

  it("lists each kanji in a compound and keeps okurigana words on the kanji parts", () => {
    const compound = kanjiMnemonicUserPrompt("住所");
    assert.equal(compound.includes("言葉: 住所"), true);
    assert.equal(compound.includes("- 住"), true);
    assert.equal(compound.includes("- 所"), true);

    const okurigana = kanjiMnemonicUserPrompt("好き");
    assert.equal(okurigana.includes("言葉: 好き"), true);
    assert.equal(okurigana.includes("女 = မိန်းမ"), true);
    assert.equal(okurigana.includes("子 = ကလေး"), true);
    assert.equal(okurigana.includes("言葉「好き」"), true);
  });
});

describe("stripMnemonicMeta", () => {
  it("drops explanation endings and keeps the note", () => {
    assert.equal(
      stripMnemonicMeta(
        "လူတစ်ဦးသည် ကိုယ်လက်လှုပ်ရှားကာ အလုပ်လုပ်နေသည်။ ဤပုံစံဖြင့် အလုပ်လုပ်သည်ဟူသော အဓိပ္ပာယ်ကို မှတ်သားနိုင်သည်။",
      ),
      "လူတစ်ဦးသည် ကိုယ်လက်လှုပ်ရှားကာ အလုပ်လုပ်နေသည်။",
    );
  });
});

describe("KANJI_MNEMONIC_RESPONSE_SCHEMA", () => {
  it("requires notebook fields and still omits stroke count, reading lists, and compounds", () => {
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.type, Type.OBJECT);
    assert.deepEqual(KANJI_MNEMONIC_RESPONSE_SCHEMA.required, [
      "kanji",
      "jlptLevel",
      "reading",
      "meaningBurmese",
      "radicals",
      "noteBurmese",
    ]);
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.properties?.strokeCount, undefined);
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.properties?.kunyomi, undefined);
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.properties?.onyomi, undefined);
    assert.equal(KANJI_MNEMONIC_RESPONSE_SCHEMA.properties?.compounds, undefined);
  });
});

describe("kanjiMnemonicFromGemini", () => {
  it("keeps radicals and a Burmese note, and drops English, readings, and compounds", () => {
    const parsed = kanjiMnemonicFromGemini(
      {
        kanji: "働",
        jlptLevel: "N4",
        meaningBurmese: "အလုပ်လုပ်သည် (to work)",
        strokeCount: 13,
        kunyomi: ["はたらく"],
        onyomi: ["ドウ"],
        compounds: [
          { word: "働く", reading: "はたらく", meaningBurmese: "အလုပ်လုပ်သည် (work)" },
          { word: "労働", reading: "ろうどう", meaningBurmese: "လုပ်အား تازهક" },
        ],
        meaningEnglish: "to work",
        radicals: [
          { symbol: "亻", meaningBurmese: "လူ" },
          { symbol: "動", meaningBurmese: "လှုပ်ရှားသည်" },
        ],
        noteBurmese:
          "လူက လှုပ်ရှားရင် အလုပ်လုပ်တာပဲ။ ဤပုံစံဖြင့် အလုပ်လုပ်သည်ဟူသော အဓိပ္ပာယ်ကို မှတ်သားနိုင်သည်။ Work means moving.",
      },
      "働",
    );

    assert.ok(parsed.payload);
    assert.equal(parsed.payload?.kanji, "働");
    assert.equal(parsed.payload?.jlptLevel, "N4");
    assert.equal(parsed.payload?.reading, "はたらく");
    assert.equal(parsed.payload?.meaningBurmese.includes("အလုပ်"), true);
    assert.equal(parsed.payload?.meaningBurmese.includes("work"), false);
    assert.equal("kunyomi" in (parsed.payload ?? {}), false);
    assert.equal("onyomi" in (parsed.payload ?? {}), false);
    assert.equal("compounds" in (parsed.payload ?? {}), false);
    assert.equal(parsed.payload?.noteBurmese.includes("Work"), false);
    assert.equal(parsed.payload?.noteBurmese.includes("ဤပုံစံဖြင့်"), false);
    assert.equal(parsed.payload?.noteBurmese.includes("လူက"), true);
    assert.deepEqual(parsed.payload?.radicals, [
      { symbol: "亻", meaningBurmese: "လူ" },
      { symbol: "動", meaningBurmese: "လှုပ်ရှား" },
    ]);
    assert.equal("strokeCount" in (parsed.payload ?? {}), false);
  });

  it("parses fenced JSON and snake_case aliases", () => {
    const parsed = kanjiMnemonicFromGemini(
      '```json\n{"kanji":"賃","jlpt_level":"n3","meaning_burmese":"လုပ်ခ","kunyomi":[],"onyomi":["ちん"],"compounds":[{"word":"家賃","reading":"やちん","meaning_burmese":"အိမ်ငှားခ"}],"radicals":[{"symbol":"任","meaning_burmese":"တာဝန်"},{"symbol":"貝","meaning_burmese":"ငွေ"}],"note_burmese":"တာဝန်ယူပြီး ငွေပေးရသည်။"}\n```',
      "賃",
    );
    assert.equal(parsed.payload?.jlptLevel, "N3");
    assert.equal(parsed.payload?.reading, "ちん");
    assert.equal(parsed.payload?.meaningBurmese, "လုပ်ခ");
    assert.equal(parsed.payload?.radicals.length, 2);
  });

  it("replaces an inaccurate Gemini split with the visible components", () => {
    const parsed = kanjiMnemonicFromGemini(
      {
        kanji: "割",
        jlptLevel: "N3",
        reading: "わり",
        meaningBurmese: "ခွဲသည်",
        radicals: [
          { symbol: "𣎵", meaningBurmese: "သစ်ပင်" },
          { symbol: "刂", meaningBurmese: "ဓား" },
        ],
        noteBurmese: "ဓားဖြင့် ခွဲသည်။",
      },
      "割",
    );
    assert.deepEqual(
      parsed.payload?.radicals.map((radical) => radical.symbol),
      ["害", "刂"],
    );
  });

  it("rejects a payload for a different kanji and fills pinned radicals when Gemini omits them", () => {
    const wrong = kanjiMnemonicFromGemini(
      {
        kanji: "優",
        jlptLevel: "N3",
        meaningBurmese: "သာလွန်သည်",
        radicals: [{ symbol: "人", meaningBurmese: "လူ" }],
        noteBurmese: "လူက သာလွန်သည်။",
      },
      "働",
    );
    assert.equal(wrong.payload, null);

    const empty = kanjiMnemonicFromGemini(
      {
        kanji: "働",
        jlptLevel: "N4",
        reading: "はたらく",
        meaningBurmese: "အလုပ်လုပ်သည်",
        radicals: [],
        noteBurmese: "လူက လှုပ်ရှားသည်။",
      },
      "働",
    );
    assert.deepEqual(
      empty.payload?.radicals.map((radical) => radical.symbol),
      ["亻", "動"],
    );
  });

  it("keeps a compound word and pins each kanji in that word", () => {
    const parsed = kanjiMnemonicFromGemini(
      {
        kanji: "住所",
        jlptLevel: "N5",
        reading: "じゅうしょ",
        meaningBurmese: "နေရပ်လိပ်စာ",
        radicals: [
          { symbol: "住", meaningBurmese: "နေထိုင်" },
          { symbol: "所", meaningBurmese: "နေရာ" },
        ],
        noteBurmese: "住 က နေထိုင်၊ 所 က နေရာ။ နေထိုင်တဲ့ နေရာမို့ 住所 ဖြစ်တယ်။",
      },
      "住所",
    );
    assert.equal(parsed.payload?.kanji, "住所");
    assert.equal(parsed.payload?.meaningBurmese, "နေရပ်လိပ်စာ");
    assert.deepEqual(parsed.payload?.radicals, [
      { symbol: "住", meaningBurmese: "နေထိုင်" },
      { symbol: "所", meaningBurmese: "နေရာ" },
    ]);
  });

  it("keeps okurigana on the word and still pins the kanji parts", () => {
    const parsed = kanjiMnemonicFromGemini(
      {
        kanji: "好き",
        jlptLevel: "N5",
        reading: "すき",
        meaningBurmese: "ကြိုက်သည်",
        radicals: [
          { symbol: "女", meaningBurmese: "မိန်းမ" },
          { symbol: "子", meaningBurmese: "ကလေး" },
        ],
        noteBurmese: "မိန်းမနဲ့ ကလေး ပေါင်းထားလို့ 好き ဖြစ်တယ်။",
      },
      "好き",
    );
    assert.equal(parsed.payload?.kanji, "好き");
    assert.deepEqual(
      parsed.payload?.radicals.map((radical) => radical.symbol),
      ["女", "子"],
    );
  });
});
