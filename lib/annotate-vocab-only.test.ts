import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanAnnotateVocabItem,
  isAnnotateVocabOnly,
  stripAnnotateVocabMarkup,
} from "./annotate-vocab-only";

test("keeps dictionary vocab and compounds", () => {
  for (const word of ["健やか", "保健室", "健康的な", "診る", "心配する", "乗車券", "医療保険制度", "送り届ける", "異にする"]) {
    assert.equal(isAnnotateVocabOnly(word), true, word);
  }
});

test("keeps dictionary vocab even with furigana markup", () => {
  assert.equal(isAnnotateVocabOnly("健やか《すこやか》"), true);
  assert.equal(isAnnotateVocabOnly("健康的《けんこうてき》な"), true);
  assert.equal(isAnnotateVocabOnly("診《み》る"), true);
  assert.equal(stripAnnotateVocabMarkup("健康的《けんこうてき》な"), "健康的な");
  assert.deepEqual(
    cleanAnnotateVocabItem({
      word: "診《み》る",
      reading: "みる",
      burmeseMeaning: "လူနာကြည့်သည်",
    }),
    { word: "診る", reading: "みる", burmeseMeaning: "လူနာကြည့်သည်" },
  );
});

test("drops example sentences and usage phrases", () => {
  for (const word of [
    "健やかに育つ",
    "健全な考え",
    "健闘をたたえる",
    "生活を送る",
    "医者に診てもらう",
    "問題用紙を配る",
    "兄は私を含めて4人だ",
    "体の異常",
    "入場券で駅の構内に入る",
    "おはようございます。",
  ]) {
    assert.equal(isAnnotateVocabOnly(word), false, word);
  }
});
