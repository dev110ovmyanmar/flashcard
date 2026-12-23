import assert from "node:assert/strict";
import { test } from "node:test";
import {
  payloadFromScriptTranslate,
  sanitizeTranslateBurmese,
  scriptTranslateModelChain,
  SCRIPT_TRANSLATE_DEFAULT_MODEL,
} from "./gemini-script-translate";

test("defaults translate model chain", () => {
  assert.equal(SCRIPT_TRANSLATE_DEFAULT_MODEL, "gemini-3.5-flash-lite");
  assert.equal(scriptTranslateModelChain(undefined)[0], "gemini-3.5-flash-lite");
  assert.deepEqual(scriptTranslateModelChain(undefined).slice(0, 3), [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
  ]);
});

test("parses structured translate JSON", () => {
  const parsed = payloadFromScriptTranslate(
    JSON.stringify({
      title: "音の変化 | PART 1",
      page_kind: "script",
      lines: [
        {
          kind: "dialogue",
          number: "1",
          speaker: "女A",
          japanese: "どうぞお座りください。",
          burmese: "ထိုင်ပါ။",
        },
      ],
    }),
  );
  assert.equal(parsed.title, "音の変化 | PART 1");
  assert.equal(parsed.lines[0]?.speaker, "女A");
  assert.equal(parsed.lines[0]?.burmese.includes("ထိုင်"), true);
  assert.equal(parsed.page_kind, "script");
});

test("parses fenced JSON and alternate field names", () => {
  const parsed = payloadFromScriptTranslate(`\`\`\`json
{"title":"問題Ⅰ","lines":[{"speaker":"男","jp":"はい。","myanmar":"ဟုတ်ကဲ့။"}]}
\`\`\``);
  assert.equal(parsed.lines[0]?.japanese, "はい。");
  assert.equal(parsed.lines[0]?.burmese.includes("ဟုတ်"), true);
});

test("keeps a Japanese title and clears header translations", () => {
  const parsed = payloadFromScriptTranslate({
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
        kind: "dialogue",
        number: "",
        speaker: "女",
        japanese: "はい。",
        burmese: "はい。",
      },
    ],
  });
  assert.equal(parsed.title, "聴力原文");
  assert.equal(parsed.lines[0]?.japanese, "聴力原文");
  assert.equal(parsed.lines[0]?.burmese, "");
  assert.equal(parsed.lines[1]?.burmese, "");
});

test("drops Japanese copied into the Burmese field", () => {
  assert.equal(sanitizeTranslateBurmese("はい。"), "");
  assert.equal(sanitizeTranslateBurmese("はず ဖွင့်ခဲ့မှာပါ။").includes("はず"), false);
  assert.match(sanitizeTranslateBurmese("はず ဖွင့်ခဲ့မှာပါ။"), /ဖွင့်ခဲ့မှာပါ/);
});

test("drops Burmese fields that still contain another script", () => {
  assert.equal(sanitizeTranslateBurmese("དེ་လိုမှန်း မထင်ရဘဲ။"), "");
  assert.equal(sanitizeTranslateBurmese("ယာမამოဆန်း၊ သဘက်ခါ"), "");
  assert.match(sanitizeTranslateBurmese("ဒီရာမင်က အတော်စပ်တယ်နော်။"), /ဒီရာမင်/);
});

test("moves a scene sentence out of the title so it can be translated", () => {
  const parsed = payloadFromScriptTranslate({
    title: "5番：テレビで女の人が話しています。",
    page_kind: "script",
    lines: [
      {
        kind: "header",
        number: "",
        speaker: "",
        japanese: "問題4",
        burmese: "ပြဿနာ ၄",
      },
      {
        kind: "dialogue",
        number: "",
        speaker: "女",
        japanese: "最近は野菜ジュースがよく売れています。",
        burmese: "ဟင်းသီးဟင်းရွက်ဖျော်ရည် အရောင်းသွက်သည်။",
      },
    ],
  });
  assert.equal(parsed.title, "問題4");
  assert.equal(parsed.lines[0]?.japanese, "5番：テレビで女の人が話しています。");
  assert.equal(parsed.lines[0]?.burmese, "");
  assert.equal(parsed.lines[1]?.burmese, "");
});

test("uses a Japanese heading when the model title is not Japanese", () => {
  const parsed = payloadFromScriptTranslate({
    title: "Listening Script",
    page_kind: "script",
    lines: [
      {
        kind: "section",
        number: "",
        speaker: "",
        japanese: "問題Ⅰ",
        burmese: "ပြဿနာ ၁",
      },
      {
        kind: "dialogue",
        number: "",
        speaker: "女",
        japanese: "はい。",
        burmese: "ဟုတ်ကဲ့။",
      },
    ],
  });
  assert.equal(parsed.title, "問題Ⅰ");
  assert.equal(parsed.lines[0]?.burmese, "");
});

test("returns empty lines for blank model output", () => {
  const parsed = payloadFromScriptTranslate({ title: "Listening Script", page_kind: "empty", lines: [] });
  assert.equal(parsed.lines.length, 0);
  assert.equal(parsed.page_kind, "empty");
});
