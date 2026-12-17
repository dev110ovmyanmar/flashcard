import assert from "node:assert/strict";
import { test } from "node:test";
import { hoverSegments, KANJI_GLOSS } from "./kanji-gloss";

test("hover covers every known kanji and lets a longer word win", () => {
  const segments = hoverSegments("多くの企業が在宅勤務を導入している。", [
    { surface: "在宅勤務", reading: "ざいたくきんむ", meaning: "အိမ်မှအလုပ်လုပ်ခြင်း" },
    { surface: "導入", reading: "どうにゅう", meaning: "စတင်အသုံးပြုခြင်း" },
    { surface: "企業", reading: "きぎょう", meaning: "ကုမ္ပဏီ" },
  ]);
  const ta = segments.find((segment) => segment.surface === "多");
  const company = segments.find((segment) => segment.surface === "企業");
  const remote = segments.find((segment) => segment.surface === "在宅勤務");
  const adopt = segments.find((segment) => segment.surface === "導入");

  assert.equal(ta?.reading, KANJI_GLOSS["多"]?.reading);
  assert.equal(ta?.meaning, KANJI_GLOSS["多"]?.meaning);
  assert.ok(ta?.reading);
  assert.ok(ta?.meaning);
  assert.equal(company?.reading, "きぎょう");
  assert.equal(company?.meaning, "ကုမ္ပဏီ");
  assert.equal(remote?.reading, "ざいたくきんむ");
  assert.equal(remote?.meaning, "အိမ်မှအလုပ်လုပ်ခြင်း");
  assert.equal(adopt?.reading, "どうにゅう");
  assert.equal(segments.some((segment) => segment.surface === "企"), false);
  assert.equal(segments.some((segment) => segment.surface === "業"), false);
});
