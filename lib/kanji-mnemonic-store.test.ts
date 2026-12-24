import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  KANJI_MNEMONIC_STORAGE_KEY,
  clearKanjiMnemonicStore,
  getSavedKanjiMnemonic,
  listSavedKanjiMnemonics,
  saveKanjiMnemonic,
} from "./kanji-mnemonic-store";
import type { KanjiMnemonicResponse } from "@/src/constants/kanjiMnemonicPrompt";

const sample: KanjiMnemonicResponse = {
  kanji: "働",
  jlptLevel: "N4",
  meaningBurmese: "အလုပ်လုပ်သည်",
  kunyomi: ["はたらく"],
  onyomi: ["どう"],
  compounds: [{ word: "働く", reading: "はたらく", meaningBurmese: "အလုပ်လုပ်သည်" }],
  radicals: [
    { symbol: "亻", meaningBurmese: "လူ" },
    { symbol: "動", meaningBurmese: "လှုပ်ရှားသည်" },
  ],
  noteBurmese: "လူက လှုပ်ရှားရင် အလုပ်လုပ်တာပဲ။",
};

function installStorage() {
  const store = new Map<string, string>();
  const localStorageMock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: localStorageMock,
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: globalThis,
  });
}

beforeEach(() => {
  installStorage();
});

test("saved mnemonics can be reopened without another request", () => {
  saveKanjiMnemonic(sample);
  const loaded = getSavedKanjiMnemonic("働");
  assert.deepEqual(loaded, sample);
  assert.equal(listSavedKanjiMnemonics()[0]?.kanji, "働");
  assert.equal(localStorage.getItem(KANJI_MNEMONIC_STORAGE_KEY)?.includes("အလုပ်လုပ်သည်"), true);
});

test("saved compound words can be reopened by the same word", () => {
  const compound: KanjiMnemonicResponse = {
    ...sample,
    kanji: "住所",
    jlptLevel: "N5",
    meaningBurmese: "နေရပ်လိပ်စာ",
    kunyomi: ["じゅうしょ"],
    onyomi: [],
    compounds: [{ word: "住所", reading: "じゅうしょ", meaningBurmese: "နေရပ်လိပ်စာ" }],
    radicals: [
      { symbol: "住", meaningBurmese: "နေထိုင်" },
      { symbol: "所", meaningBurmese: "နေရာ" },
    ],
    noteBurmese: "နေထိုင်တဲ့ နေရာမို့ 住所 ဖြစ်တယ်။",
  };
  saveKanjiMnemonic(compound);
  assert.equal(getSavedKanjiMnemonic("住所")?.meaningBurmese, "နေရပ်လိပ်စာ");
  assert.equal(getSavedKanjiMnemonic("住"), null);
});

test("saving the same kanji replaces the older card and clear removes them", () => {
  saveKanjiMnemonic(sample);
  saveKanjiMnemonic({ ...sample, meaningBurmese: "အလုပ်" });
  assert.equal(listSavedKanjiMnemonics().length, 1);
  assert.equal(getSavedKanjiMnemonic("働")?.meaningBurmese, "အလုပ်");
  assert.equal(clearKanjiMnemonicStore(), 1);
  assert.equal(getSavedKanjiMnemonic("働"), null);
});
