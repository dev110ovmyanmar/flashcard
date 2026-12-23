/**
 * Interlinear listening-script sheet: Japanese line, then Burmese under it.
 * Layout helpers stay independent of canvas so tests can pack pages.
 */

import { wrapText } from "@/lib/flashcard-sheet";
import type { ScriptTranslateLine, ScriptTranslatePayload } from "@/src/constants/scriptTranslatePrompt";

const JP_CHAR = /[\u3040-\u30ff\u3400-\u9fff]/u;
const KANA_CHAR = /[\u3040-\u30ff]/u;
const MYANMAR_CHAR = /[\u1000-\u109f\uaa60-\uaa7f]/u;
const TITLE_HEADING =
  /^(?:聴力原文|聴解(?:スクリプト|原文)?|問題\s*[0-9０-９ⅠIＶVＸX]+(?:\s*[課題理解ポイント即時応答概要理解統合理解]{0,8})?|PART\s*[0-9０-９]+|[0-9０-９]+番)$/iu;
const JUNK_TITLE = /小程序|日语轻松考|轻松考|facebook\.com|https?:\/\/|Yuuki|Ngoại Ngữ|Script Nghe|Tôi Yêu/i;

export type ScriptTranslateSheet = {
  title: string;
  sourceName: string;
  lines: ScriptTranslateLine[];
};

export type MeasuredScriptLine = {
  line: ScriptTranslateLine;
  japanese: string[];
  burmese: string[];
  height: number;
};

export function japaneseCharCount(text: string): number {
  let count = 0;
  for (const char of text) {
    if (JP_CHAR.test(char)) count += 1;
  }
  return count;
}

export function kanaCharCount(text: string): number {
  let count = 0;
  for (const char of text) {
    if (KANA_CHAR.test(char)) count += 1;
  }
  return count;
}

export function myanmarCharCount(text: string): number {
  let count = 0;
  for (const char of text) {
    if (MYANMAR_CHAR.test(char)) count += 1;
  }
  return count;
}

export function looksLikeScriptSentence(text: string): boolean {
  const value = text.trim();
  if (!value || TITLE_HEADING.test(value)) return false;
  return value.length > 22 || /[。？?]/.test(value) || /話しています|どうしますか|何をしますか/.test(value);
}

export function originalJapaneseTitle(title: string, fallback = "Listening Script"): string {
  const cleaned = title
    .replace(/[\u1000-\u109f\uaa60-\uaa7f]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || JUNK_TITLE.test(cleaned) || looksLikeScriptSentence(cleaned)) return fallback;
  if (japaneseCharCount(cleaned) === 0 && cleaned !== "Listening Script") return fallback;
  return cleaned;
}

export function isUntranslatedTitleLine(line: ScriptTranslateLine): boolean {
  const japanese = line.japanese.trim();
  if (!japanese) return false;
  if (TITLE_HEADING.test(japanese)) return true;
  if (line.kind !== "header" && line.kind !== "section") return false;
  if (line.speaker.trim()) return false;
  if (japanese.length > 22) return false;
  if (/[。？?]|話しています|どうしますか|何をしますか/.test(japanese)) return false;
  return true;
}

export function burmeseLooksTranslated(burmese: string): boolean {
  const myanmar = myanmarCharCount(burmese);
  if (myanmar < 1) return false;
  return myanmar >= japaneseCharCount(burmese);
}

export function lineNeedsBurmese(line: ScriptTranslateLine): boolean {
  if (!line.japanese.trim()) return false;
  if (isUntranslatedTitleLine(line) || isNonScriptTranslateLine(line)) return false;
  return true;
}

export function pageTranslationNeedsRetry(page: { lines: ScriptTranslateLine[] }): boolean {
  const need = keepScriptTranslateLines(page.lines).filter(lineNeedsBurmese);
  if (need.length === 0) return false;
  return need.some((line) => !burmeseLooksTranslated(line.burmese));
}

export function pageHasScriptText(text: string): boolean {
  return japaneseCharCount(text) >= 24 && kanaCharCount(text) >= 8;
}

const LISTENING_SPEAKER = /^(男|女|店員|アナウンサー|司会|先生)[A-Za-z0-9Ａ-Ｄ]*$/u;
const SPEAKER_CUE = /(?:男|女|店員|アナウンサー|司会|先生)[A-Za-z0-9Ａ-Ｄ]*\s*[：:]/u;
const SCRIPT_CUE = /話しています|聴力原文|質問\s*[0-9０-９]|[0-9０-９]+番/u;

export function textLooksLikeListeningScript(text: string): boolean {
  return SPEAKER_CUE.test(text) || SCRIPT_CUE.test(text);
}

export function extractedTextLooksLikeListeningScript(pages: { text: string }[]): boolean | null {
  const extractable = pages.filter((page) => pageHasScriptText(page.text));
  if (extractable.length === 0) return null;
  return textLooksLikeListeningScript(pages.map((page) => page.text).join("\n"));
}

const ANSWER_LINE =
  /^(正解|聴解の答え|聴解答え|解答)\s*[：:]?\s*[0-9０-９]*\s*$/u;
const ANSWER_HEADER = /^(聴解の答え|聴解答え|正解一覧|解答一覧)\s*$/u;
const NUMBER_GRID = /^(問題\s*[0-9０-９ⅠIＶVＸX]*\s*)?[0-9０-９\s]+$/u;

export function isNonScriptTranslateLine(line: ScriptTranslateLine): boolean {
  if (line.kind === "answer") return true;
  const japanese = line.japanese.trim();
  if (!japanese) return false;
  return ANSWER_LINE.test(japanese) || ANSWER_HEADER.test(japanese) || NUMBER_GRID.test(japanese);
}

export function keepScriptTranslateLines(lines: ScriptTranslateLine[]): ScriptTranslateLine[] {
  return lines
    .filter((line) => {
      if (!line.japanese.trim() && !line.burmese.trim()) return false;
      return !isNonScriptTranslateLine(line);
    })
    .map((line) => (isUntranslatedTitleLine(line) ? { ...line, burmese: "" } : line));
}

function isListeningSpeaker(speaker: string): boolean {
  return LISTENING_SPEAKER.test(speaker.trim());
}

function linesLookLikeListeningScript(lines: ScriptTranslateLine[]): boolean {
  const kept = keepScriptTranslateLines(lines);
  if (kept.length === 0) return false;
  if (kept.some((line) => isListeningSpeaker(line.speaker) || SPEAKER_CUE.test(line.japanese))) return true;
  const text = kept.map((line) => `${line.number} ${line.japanese}`).join("\n");
  if (SCRIPT_CUE.test(text)) return true;
  return kept.some(
    (line) =>
      line.kind === "scene" ||
      line.kind === "narration" ||
      line.kind === "dialogue" ||
      line.kind === "question" ||
      line.kind === "option",
  );
}

function hasListeningCues(lines: ScriptTranslateLine[]): boolean {
  const kept = keepScriptTranslateLines(lines);
  if (
    kept.some(
      (line) =>
        isListeningSpeaker(line.speaker) || SPEAKER_CUE.test(`${line.speaker}：${line.japanese}`),
    )
  ) {
    return true;
  }
  const text = kept.map((line) => `${line.number} ${line.speaker} ${line.japanese}`).join("\n");
  return SCRIPT_CUE.test(text);
}

export function hasListeningScriptContent(lines: ScriptTranslateLine[]): boolean {
  const kept = keepScriptTranslateLines(lines);
  if (!linesLookLikeListeningScript(kept) || !hasListeningCues(kept)) return false;
  const text = kept.map((line) => line.japanese).join("\n");
  return japaneseCharCount(text) >= 8 && kanaCharCount(text) >= 4;
}

export function pageHasListeningScript(page: ScriptTranslatePayload): boolean {
  if (linesLookLikeListeningScript(page.lines)) return true;
  if (page.page_kind === "empty" || page.page_kind === "other") return false;
  return false;
}

export function mergeTranslatePages(
  pages: ScriptTranslatePayload[],
  fallbackTitle = "Listening Script",
): ScriptTranslatePayload {
  const lines: ScriptTranslateLine[] = [];
  let title = "";
  for (const page of pages) {
    if (!pageHasListeningScript(page)) continue;
    const kept = keepScriptTranslateLines(page.lines);
    if (!title) {
      const cleanedTitle = originalJapaneseTitle(page.title, "");
      const fromTitle = japaneseCharCount(cleanedTitle) >= 2 ? cleanedTitle : "";
      const fromHeader = kept.find((line) => isUntranslatedTitleLine(line))?.japanese.trim() || "";
      title = fromTitle || fromHeader || cleanedTitle;
    }
    lines.push(...kept);
  }
  return {
    title: title || originalJapaneseTitle(fallbackTitle),
    lines,
    page_kind: hasListeningScriptContent(lines) ? "script" : "empty",
  };
}

export function buildScriptTranslateSheet(options: {
  title: string;
  sourceName: string;
  lines: ScriptTranslateLine[];
}): ScriptTranslateSheet {
  const sourceName = options.sourceName.replace(/\.pdf$/i, "").trim() || "listening-script";
  return {
    title: originalJapaneseTitle(options.title, sourceName || "Listening Script"),
    sourceName,
    lines: keepScriptTranslateLines(options.lines),
  };
}

export function scriptTranslatePdfFilename(sourceName: string, now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10);
  const safe =
    sourceName
      .replace(/\.pdf$/i, "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "listening-script";
  return `${safe}-myanmar-${stamp}.pdf`;
}

export function formatJapaneseLine(line: ScriptTranslateLine): string {
  const number = line.number.trim();
  const speaker = line.speaker.trim();
  const japanese = line.japanese.trim();
  const prefix = [number, speaker ? `${speaker}：` : ""].filter(Boolean).join(" ");
  if (!prefix) return japanese;
  if (!japanese) return prefix.replace(/：$/, "");
  if (japanese.startsWith(speaker) || (number && japanese.startsWith(number))) return japanese;
  return `${prefix}${speaker ? "" : " "}${japanese}`.replace(/\s+/g, " ").trim();
}

export function measureScriptLines(
  lines: ScriptTranslateLine[],
  measureJp: (text: string) => number,
  measureMy: (text: string) => number,
  width: number,
  metrics: { jpLine: number; myLine: number; gap: number; itemGap: number },
): MeasuredScriptLine[] {
  return lines.map((line, index) => {
    const japanese = wrapText(measureJp, formatJapaneseLine(line), width);
    const burmese = line.burmese.trim() ? wrapText(measureMy, line.burmese, width - 18) : [];
    const startsItem = Boolean(line.number.trim()) && index > 0;
    const height =
      japanese.length * metrics.jpLine +
      (burmese.length ? 4 + burmese.length * metrics.myLine : 0) +
      metrics.gap +
      (startsItem ? metrics.itemGap : 0);
    return { line, japanese, burmese, height };
  });
}

export function packScriptPages(heights: number[], firstCapacity: number, restCapacity: number): number[][] {
  const pages: number[][] = [];
  let index = 0;
  while (index < heights.length) {
    const capacity = pages.length === 0 ? firstCapacity : restCapacity;
    const page: number[] = [];
    let used = 0;
    while (index < heights.length) {
      const need = heights[index] ?? 0;
      if (page.length > 0 && used + need > capacity) break;
      page.push(index);
      used += need;
      index += 1;
    }
    if (page.length === 0) break;
    pages.push(page);
  }
  return pages;
}
