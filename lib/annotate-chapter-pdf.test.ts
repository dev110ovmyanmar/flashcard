import assert from "node:assert/strict";
import { test } from "node:test";
import {
  annotateBookPdfTitle,
  annotateBookTitleFromFile,
  annotateSheetTitle,
  groupAnnotateChapterPdfs,
} from "./annotate-chapter-pdf";
import type { AnnotatePdfPage } from "@/src/constants/annotatePdfPrompt";

function page(
  pageNumber: number,
  originalSummary: string,
  words: Array<[string, string, string]>,
): AnnotatePdfPage {
  return {
    pageNumber,
    originalSummary,
    vocabList: words.map(([word, reading, burmeseMeaning]) => ({ word, reading, burmeseMeaning })),
    kaiwaLines: [],
  };
}

test("renames the N1 2800 book title", () => {
  assert.equal(
    annotateBookTitleFromFile("pdfcoffee.com_n1-advanced-2800-pdf-free-7-90.pdf"),
    "n1 standard 2800",
  );
  assert.equal(
    annotateBookPdfTitle("pdfcoffee.com_n1-advanced-2800-pdf-free-7-90.pdf"),
    "n1 standard 2800",
  );
});

test("puts every N1 unit into one full vocab PDF", () => {
  const groups = groupAnnotateChapterPdfs(
    [
      page(1, "PART 1", []),
      page(2, "UNIT 1 時間・時", [["未明", "みめい", "မိုးမလင်းသေးခင်"]]),
      page(3, "時間・時", [["連休", "れんきゅう", "ရုံးပိတ်ရက်ရှည်"]]),
      page(5, "UNIT 2 適宜", [["常時", "じょうじ", "အမြဲ"]]),
      page(16, "UNIT 3 食", [["香辛料", "こうしんりょう", "ဟင်းခတ်အမွှေးအကြိုင်"]]),
    ],
    "pdfcoffee.com_n1-advanced-2800-pdf-free-7-90.pdf",
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.title, "n1 standard 2800");
  assert.deepEqual(
    groups[0]?.rows.map((row) => row.kanji),
    ["未明", "連休", "常時", "香辛料"],
  );
});

test("keeps one continuous vocab list across chapters", () => {
  const groups = groupAnnotateChapterPdfs(
    [
      page(1, "1章 生活(1)", [["配る", "くばる", "ဖြန့်ဝေသည်"]]),
      page(2, "1章 生活(2)", [["届く", "とどく", "ရောက်ရှိသည်"]]),
      page(3, "2章 旅行", [["渡る", "わたる", "ဖြတ်သန်းသွားသည်"]]),
    ],
    "1章 & 2 章.pdf",
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.title, "1章 & 2 章");
  assert.deepEqual(
    groups[0]?.rows.map((row) => row.kanji),
    ["配る", "届く", "渡る"],
  );
});

test("shows the book title on every annotator page", () => {
  const pages = [
    page(1, "UNIT 1 時間・時", [["未明", "みめい", "မိုးမလင်းသေးခင်"]]),
    page(2, "UNIT 2 適宜", [["常時", "じょうじ", "အမြဲ"]]),
  ];
  const fileName = "pdfcoffee.com_n1-advanced-2800-pdf-free-7-90.pdf";
  assert.equal(annotateSheetTitle(pages, pages[0], fileName), "n1 standard 2800");
  assert.equal(annotateSheetTitle(pages, pages[1], fileName), "n1 standard 2800");
});
