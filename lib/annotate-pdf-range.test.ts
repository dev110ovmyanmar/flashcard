import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANNOTATE_PDF_BATCH_PAGES,
  chunkAnnotatePages,
  formatAnnotatePageRange,
  parseAnnotatePageRange,
} from "./annotate-pdf-range";

test("defaults to every page of the PDF", () => {
  assert.deepEqual(parseAnnotatePageRange("", 20), {
    ok: true,
    pages: Array.from({ length: 20 }, (_, index) => index + 1),
  });
  assert.deepEqual(parseAnnotatePageRange("", 2), { ok: true, pages: [1, 2] });
  assert.deepEqual(parseAnnotatePageRange("", 90), {
    ok: true,
    pages: Array.from({ length: 90 }, (_, index) => index + 1),
  });
});

test("parses a contiguous range and a single page", () => {
  assert.deepEqual(parseAnnotatePageRange("4-6", 20), { ok: true, pages: [4, 5, 6] });
  assert.deepEqual(parseAnnotatePageRange("1-4", 20), { ok: true, pages: [1, 2, 3, 4] });
  assert.deepEqual(parseAnnotatePageRange("2", 8), { ok: true, pages: [2] });
  assert.equal(formatAnnotatePageRange([4, 5, 6]), "4-6");
});

test("chunks a full textbook into short Gemini batches", () => {
  assert.deepEqual(chunkAnnotatePages([1, 2, 3, 4, 5], ANNOTATE_PDF_BATCH_PAGES), [
    [1, 2, 3],
    [4, 5],
  ]);
});

test("rejects pages past the last page or a PDF over the page cap", () => {
  const past = parseAnnotatePageRange("19-21", 20);
  assert.equal(past.ok, false);
  const tooLong = parseAnnotatePageRange("", 91);
  assert.equal(tooLong.ok, false);
});

test("keeps each Gemini batch within three pages", () => {
  const batch = parseAnnotatePageRange("1-4", 20, ANNOTATE_PDF_BATCH_PAGES);
  assert.equal(batch.ok, false);
  const ok = parseAnnotatePageRange("4,5,6", 20, ANNOTATE_PDF_BATCH_PAGES);
  assert.deepEqual(ok, { ok: true, pages: [4, 5, 6] });
});
