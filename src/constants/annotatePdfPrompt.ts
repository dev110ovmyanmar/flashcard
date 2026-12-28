/**
 * Prompt + types for the PDF Burmese Annotator.
 * Gemini reads a Japanese textbook excerpt and returns Chapter 4-style vocab
 * rows, plus kaiwa lines with Burmese translations.
 */

import { LANGUAGE_LOCK_JA } from "@/src/constants/uiCopy";

export type AnnotateVocabItem = {
  word: string;
  reading: string;
  burmeseMeaning: string;
};

export type AnnotateKaiwaLine = {
  speaker: string;
  japanese: string;
  burmese: string;
};

export type AnnotatePdfPage = {
  pageNumber: number;
  originalSummary: string;
  vocabList: AnnotateVocabItem[];
  kaiwaLines: AnnotateKaiwaLine[];
};

export type AnnotatePdfPayload = {
  pages: AnnotatePdfPage[];
};

export const ANNOTATE_PDF_SYSTEM_PROMPT = `あなたは日本語教材をビルマ語で教える家庭教師です。添付PDFは日本語の教科書・単語帳の抜粋です。指定されたページだけを読み、学習プリント用のJSONを返してください。文法解説は返さないでください。

${LANGUAGE_LOCK_JA}

# 出力
- JSONのみ。説明文やMarkdownは付けない
- ルートは { "pages": [ ... ] }
- 各ページオブジェクト:
  - pageNumber: 元の教科書のページ番号（整数）。指定リストの番号を使う
  - originalSummary: そのページの課番号と日本語の見出し。短い。例: chapter 1 大学、UNIT 1 時間・時、1章 生活
    - 課・章・UNIT・Chapter の番号と、大学・生活・時間・時 のような日本語の題を両方入れる
    - ページ上部の UNIT / 章 / 課 / Chapter 見出しだけを使う。例: UNIT 2 適宜 → chapter 2 適宜
    - CD番号の ⑪ や単語番号の 17 を課番号にしない。状態・副詞 のような分類名も見出しにしない
    - 小見出しの ① や (1) は付けない。例: chapter 1 生活
    - 同じ課の続きページでも同じ見出しを返す。会話ページでもその課の見出しを返す
  - vocabList: そのページの見出し語・熟語だけ。最大48件。{ word, reading, burmeseMeaning }
    - word は辞書の見出し語。漢字が無ければひらがな。《》や（よみ）は付けない
    - reading はひらがな。読みはここにだけ書く
    - このタスクでは 漢字《ひらがな》規則より、見出し語は素の表記を優先する
    - burmeseMeaning は短いビルマ語の語義。文全体の訳ではない
    - 例文・用例・フレーズ・文は返さない
    - 健やか は返す。健やかに育つ、健全な考え、医者に診てもらう は返さない
    - 配る、新聞配達、心配する は返す。問題用紙を配る、気を配る、手紙が届く は返さない
    - PDFがすでに No / ひらがな / 漢字 / ミャンマー語 の表でも、見出し語の行だけ写す
  - kaiwaLines: 会話・対話の行。会話が無いページは空配列。最大24件。{ speaker, japanese, burmese }
    - 会話・会話文・Dialogue・会話練習のページだけ入れる
    - speaker は ミラー、課長、A などの話者。無ければ空文字
    - japanese は原文の日本語。要約しない
    - burmese はその行の自然なビルマ語訳
- 指定ページ以外は返さない
- 白紙・空白ページは返さない。pages に入れない
- ページに日本語がほとんど無い場合でも、白紙でなければ pages にその pageNumber を残し、vocabList と kaiwaLines は空でよい
- 英語の語義・英語の解説は禁止
- ビルマ語フィールドはミャンマー文字のみ。日本語をコピーしない
- grammarPoints や文法説明は出さない`;

export function annotatePdfUserPrompt(pageNumbers: number[]): string {
  const list = pageNumbers.join(", ");
  return `次のPDFは日本語教材です。注釈する元ページ番号は ${list} です。
このPDFの1ページ目は元の ${pageNumbers[0] ?? 1} ページです。pageNumber には元のページ番号を入れてください。
各指定ページについて originalSummary, vocabList, kaiwaLines を JSON で返してください。
originalSummary には課番号と日本語の見出しを入れてください。例: chapter 1 大学、chapter 2 適宜。ページ上部の UNIT 見出しを使い、CD番号や単語番号は使わないでください。同じ課の続きでも同じ見出しを返してください。
文法は返さないでください。会話ページでは各日本語行の下にビルマ語訳を書いてください。
単語表ページでは見出し語だけを返してください。例文・用例・フレーズ・文は読まないでください。
word に《ひらがな》を付けず、読みは reading に書いてください。
白紙ページはスキップしてください。`;
}
