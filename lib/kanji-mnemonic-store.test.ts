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
  radicals: [
    { symbol: "亻", meaningBurmese: "လူ" },
    { symbol: "動", meaningBurmese: "လှုပ်ရှားသည်" },
  ],
  storyBurmese: "လူတစ်ယောက် လှုပ်ရှားနေလျှင် အလုပ်လုပ်နေခြင်း ဖြစ်သည်။",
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

test("saving the same kanji replaces the older card and clear removes them", () => {
  saveKanjiMnemonic(sample);
  saveKanjiMnemonic({ ...sample, meaningBurmese: "အလုပ်" });
  assert.equal(listSavedKanjiMnemonics().length, 1);
  assert.equal(getSavedKanjiMnemonic("働")?.meaningBurmese, "အလုပ်");
  assert.equal(clearKanjiMnemonicStore(), 1);
  assert.equal(getSavedKanjiMnemonic("働"), null);
});
