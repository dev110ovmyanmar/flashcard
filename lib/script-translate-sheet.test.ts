import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildScriptTranslateSheet,
  formatJapaneseLine,
  japaneseCharCount,
  kanaCharCount,
  hasListeningScriptContent,
  keepScriptTranslateLines,
  isUntranslatedTitleLine,
  mergeTranslatePages,
  originalJapaneseTitle,
  packScriptPages,
  extractedTextLooksLikeListeningScript,
  pageHasListeningScript,
  pageHasScriptText,
  pageTranslationNeedsRetry,
  textLooksLikeListeningScript,
  scriptTranslatePdfFilename,
} from "./script-translate-sheet";

test("counts Japanese characters and detects script pages", () => {
  assert.equal(japaneseCharCount("男：こんにちは"), 6);
  assert.equal(kanaCharCount("男：こんにちは"), 5);
  assert.equal(pageHasScriptText("watermark only"), false);
  assert.equal(pageHasScriptText("小程序：日语轻松考"), false);
  assert.equal(pageHasScriptText("日本語能力試験聴解原文問題理解正解番号一覧表紙注意事項"), false);
  assert.equal(
    pageHasScriptText("ガーデニングの店で男の人と店員が話しています。男の人はまず植物をどうしますか。"),
    true,
  );
});

test("merges translated pages and keeps the first title", () => {
  const merged = mergeTranslatePages([
    {
      title: "音の変化 | PART 1",
      lines: [
        {
          kind: "dialogue",
          number: "1",
          speaker: "女A",
          japanese: "どうぞお座りください。",
          burmese: "ထိုင်ပါ။",
        },
      ],
    },
    {
      title: "ignored later title",
      lines: [
        {
          kind: "question",
          number: "",
          speaker: "",
          japanese: "女の人は何をしますか。",
          burmese: "မိန်းမက ဘာလုပ်မလဲ။",
        },
      ],
    },
  ]);
  assert.equal(merged.title, "音の変化 | PART 1");
  assert.equal(merged.lines.length, 2);
  assert.equal(merged.page_kind, "script");
});

test("skips answer-key pages and does not treat them as script", () => {
  const answerPage = {
    title: "聴解答え",
    page_kind: "other" as const,
    lines: [
      { kind: "answer" as const, number: "", speaker: "", japanese: "正解：4", burmese: "အဖြေ ၄" },
      { kind: "note" as const, number: "", speaker: "", japanese: "聴解答え", burmese: "နားထောင် အဖြေ" },
    ],
  };
  assert.equal(pageHasListeningScript(answerPage), false);
  assert.equal(keepScriptTranslateLines(answerPage.lines).length, 0);

  const merged = mergeTranslatePages([
    answerPage,
    {
      title: "聴力原文",
      page_kind: "script",
      lines: [
        {
          kind: "scene",
          number: "1",
          speaker: "",
          japanese: "会社で女の人と男の人が話しています。",
          burmese: "ကုမ္ပဏီမှာ အမျိုးသမီးနဲ့ အမျိုးသား စကားပြောနေသည်။",
        },
        {
          kind: "dialogue",
          number: "",
          speaker: "女",
          japanese: "この棚、整理しておいてください。",
          burmese: "ဒီစင်ကို စီပေးထားပါ။",
        },
        { kind: "answer", number: "", speaker: "", japanese: "正解：4", burmese: "အဖြေ ၄" },
      ],
    },
  ]);
  assert.equal(merged.title, "聴力原文");
  assert.equal(merged.lines.length, 2);
  assert.equal(merged.lines.some((line) => line.japanese.includes("正解")), false);
  assert.equal(hasListeningScriptContent(merged.lines), true);
});

test("detects extractable answer sheets as non-script", () => {
  const answerText =
    "言語知識 問題１ ２３１４２ 昨日から腕が痛くて困っている。青木さんは善良な人です。丸山さんは意外に幼いところがある。";
  assert.equal(pageHasScriptText(answerText), true);
  assert.equal(textLooksLikeListeningScript(answerText), false);
  assert.equal(extractedTextLooksLikeListeningScript([{ text: answerText }]), false);
  assert.equal(
    textLooksLikeListeningScript("会社で女の人と男の人が話しています。女：この棚、整理してください。"),
    true,
  );
  assert.equal(extractedTextLooksLikeListeningScript([{ text: "小程序：日语轻松考" }]), null);
});

test("does not treat vocabulary answer sentences as a listening script", () => {
  const lines = [
    {
      kind: "note" as const,
      number: "1",
      speaker: "",
      japanese: "昨日から腕が痛くて困っている。",
      burmese: "မနေ့ကတည်းက လက်မောင်းနာလို့ ဒုက္ခရောက်နေသည်။",
    },
    {
      kind: "note" as const,
      number: "2",
      speaker: "",
      japanese: "青木さんは善良な人です。",
      burmese: "အဲဒီလူက စိတ်ကောင်းသူဖြစ်သည်။",
    },
  ];
  assert.equal(hasListeningScriptContent(lines), false);
  const merged = mergeTranslatePages([{ title: "言語知識", page_kind: "script", lines }]);
  assert.equal(hasListeningScriptContent(merged.lines), false);
  assert.equal(
    hasListeningScriptContent([
      {
        kind: "dialogue",
        number: "41",
        speaker: "秘書",
        japanese: "では、私が取ってまいります。",
        burmese: "ကျွန်မ ယူလာပါမယ်။",
      },
    ]),
    false,
  );
});

test("returns empty when the PDF has no listening script", () => {
  const merged = mergeTranslatePages([
    {
      title: "聴解答え",
      page_kind: "other",
      lines: [
        { kind: "answer", number: "", speaker: "", japanese: "正解：1", burmese: "အဖြေ ၁" },
        { kind: "note", number: "", speaker: "", japanese: "1 2 3 4 5", burmese: "" },
      ],
    },
  ]);
  assert.equal(merged.lines.length, 0);
  assert.equal(merged.page_kind, "empty");
  assert.equal(hasListeningScriptContent(merged.lines), false);
});

test("formats numbered speaker lines like the sample sheet", () => {
  assert.equal(
    formatJapaneseLine({
      kind: "dialogue",
      number: "1",
      speaker: "女A",
      japanese: "どうぞお座りください。",
      burmese: "ထိုင်ပါ။",
    }),
    "1 女A：どうぞお座りください。",
  );
});

test("packs script lines onto pages", () => {
  assert.deepEqual(packScriptPages([40, 40, 40], 90, 90), [[0, 1], [2]]);
});

test("builds a dated myanmar pdf filename", () => {
  const name = scriptTranslatePdfFilename("N2 12-2023(Script).pdf", new Date("2026-12-21T00:00:00Z"));
  assert.equal(name, "N2 12-2023(Script)-myanmar-2026-12-21.pdf");
});

test("keeps titles in Japanese and drops their Myanmar lines", () => {
  assert.equal(originalJapaneseTitle("聴力原文"), "聴力原文");
  assert.equal(originalJapaneseTitle("နားထောင်စာ မူရင်း"), "Listening Script");
  assert.equal(originalJapaneseTitle("聴力原文 နားထောင်စာ"), "聴力原文");
  assert.equal(originalJapaneseTitle("小程序：日语轻松考"), "Listening Script");
  assert.equal(originalJapaneseTitle("Script Nghe de N2 T12-2023"), "Listening Script");
  assert.equal(originalJapaneseTitle("Listening Script"), "Listening Script");
  assert.equal(originalJapaneseTitle("5番：テレビで女の人が話しています。"), "Listening Script");
  assert.equal(
    isUntranslatedTitleLine({
      kind: "header",
      number: "",
      speaker: "",
      japanese: "聴力原文",
      burmese: "နားထောင်စာ မူရင်း",
    }),
    true,
  );
  assert.equal(
    isUntranslatedTitleLine({
      kind: "section",
      number: "",
      speaker: "",
      japanese: "問題1 課題理解",
      burmese: "ပြဿနာ ၁",
    }),
    true,
  );
  assert.equal(
    isUntranslatedTitleLine({
      kind: "question",
      number: "",
      speaker: "",
      japanese: "男の人はこの後まず何をしますか。",
      burmese: "ယောက်ျားက ဒီနောက် ဘာလုပ်မလဲ။",
    }),
    false,
  );
  assert.equal(
    isUntranslatedTitleLine({
      kind: "header",
      number: "1",
      speaker: "",
      japanese: "男の人と女の人が話しています。男の人はこのあと何をしますか。",
      burmese: "ယောက်ျားနဲ့ မိန်းမ ပြောနေကြသည်။",
    }),
    false,
  );

  const merged = mergeTranslatePages([
    {
      title: "နားထောင်စာ မူရင်း",
      page_kind: "script",
      lines: [
        {
          kind: "header",
          number: "",
          speaker: "",
          japanese: "聴力原文",
          burmese: "နားထောင်စာ မူရင်း",
        },
        {
          kind: "section",
          number: "",
          speaker: "",
          japanese: "問題1 課題理解",
          burmese: "ပြဿနာ ၁",
        },
        {
          kind: "dialogue",
          number: "1",
          speaker: "女",
          japanese: "この棚、整理しておいてください。",
          burmese: "ဒီစင်ကို စီပေးထားပါ။",
        },
      ],
    },
  ]);
  assert.equal(merged.title, "聴力原文");
  assert.equal(
    mergeTranslatePages([
      {
        title: "Script Nghe đề N2 T12-2023",
        page_kind: "script",
        lines: merged.lines,
      },
    ]).title,
    "聴力原文",
  );
  assert.equal(merged.lines[0]?.japanese, "聴力原文");
  assert.equal(merged.lines[0]?.burmese, "");
  assert.equal(merged.lines[1]?.burmese, "");
  assert.equal(merged.lines[2]?.burmese.includes("ဒီစင်"), true);

  const sheet = buildScriptTranslateSheet({
    title: "聴力原文",
    sourceName: "script.pdf",
    lines: merged.lines,
  });
  assert.equal(sheet.title, "聴力原文");
  assert.equal(sheet.lines[0]?.burmese, "");
});

test("retries a page whose Burmese lines are still Japanese", () => {
  assert.equal(
    pageTranslationNeedsRetry({
      lines: [
        {
          kind: "dialogue",
          number: "",
          speaker: "女",
          japanese: "この棚、整理しておいてください。",
          burmese: "この棚、整理しておいてください。",
        },
        {
          kind: "question",
          number: "",
          speaker: "",
          japanese: "女の人は何をしますか。",
          burmese: "",
        },
      ],
    }),
    true,
  );
  assert.equal(
    pageTranslationNeedsRetry({
      lines: [
        {
          kind: "dialogue",
          number: "",
          speaker: "女",
          japanese: "この棚、整理しておいてください。",
          burmese: "ဒီစင်ကို စီပေးထားပါ။",
        },
      ],
    }),
    false,
  );
  assert.equal(
    pageTranslationNeedsRetry({
      lines: [
        {
          kind: "scene",
          number: "5",
          speaker: "",
          japanese: "5番：テレビで女の人が話しています。",
          burmese: "",
        },
        {
          kind: "dialogue",
          number: "",
          speaker: "女",
          japanese: "この棚、整理しておいてください。",
          burmese: "ဒီစင်ကို စီပေးထားပါ။",
        },
      ],
    }),
    true,
  );
});

test("keeps a continuation page even if the model marks it empty", () => {
  assert.equal(
    pageHasListeningScript({
      title: "Listening Script",
      page_kind: "empty",
      lines: [
        {
          kind: "dialogue",
          number: "",
          speaker: "男",
          japanese: "はい、わかりました。",
          burmese: "ဟုတ်ကဲ့၊ နားလည်ပါပြီ။",
        },
      ],
    }),
    true,
  );
});

test("drops empty translated lines from the sheet", () => {
  const sheet = buildScriptTranslateSheet({
    title: "Listening Script",
    sourceName: "script.pdf",
    lines: [
      { kind: "note", number: "", speaker: "", japanese: "", burmese: "" },
      { kind: "dialogue", number: "", speaker: "男", japanese: "はい。", burmese: "ဟုတ်ကဲ့။" },
    ],
  });
  assert.equal(sheet.lines.length, 1);
  assert.equal(sheet.sourceName, "script");
});
