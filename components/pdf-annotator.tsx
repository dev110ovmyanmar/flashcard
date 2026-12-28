"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  BookmarkPlus,
  FileDown,
  FileText,
  Library,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AnalysisSkeleton } from "@/components/analysis-skeleton";
import { AnalyzerPageHeader } from "@/components/analyzer-page-header";
import { GoiDrawer } from "@/components/goi-drawer";
import { Button } from "@/components/ui/button";
import { useDecks } from "@/hooks/use-decks";
import { GeminiKeyNotice, useGeminiStatus } from "@/hooks/use-gemini-status";
import { chunkAnnotatePages, formatAnnotatePageRange } from "@/lib/annotate-pdf-range";
import { keepAnnotateResults } from "@/lib/annotate-blank-page";
import { isAnnotateBusyError } from "@/lib/annotate-busy";
import { annotateBookPdfTitle, annotateSheetTitle, groupAnnotateChapterPdfs } from "@/lib/annotate-chapter-pdf";
import { requestAnnotatePdf } from "@/lib/client-annotate-pdf";
import { downloadFlashcardPdf } from "@/lib/export-flashcard-pdf";
import { createDeck } from "@/lib/decks";
import { datedDeckName } from "@/lib/format";
import {
  closeAnnotatePdf,
  findAnnotateContentPages,
  isPdfFile,
  openAnnotatePdf,
  previewAnnotatePdfPage,
} from "@/lib/read-annotate-pdf";
import { slicePdfPages } from "@/lib/slice-pdf-pages";
import type { AnnotateKaiwaLine, AnnotatePdfPage, AnnotateVocabItem } from "@/src/constants/annotatePdfPrompt";
import type { VocabRow } from "@/lib/types";
import { UI } from "@/src/constants/uiCopy";

const PAGE_TITLE = UI.page.annotate;

const surface =
  "rounded-xl border border-border/60 bg-card/90 shadow-xs ring-1 ring-black/[0.02] backdrop-blur-sm dark:border-border/50 dark:ring-white/[0.03]";

const btnAnalyze =
  [
    "inline-flex h-11 min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5",
    "border border-primary/30 bg-primary text-sm font-semibold tracking-tight text-primary-foreground",
    "shadow-[0_1px_2px_color-mix(in_oklab,var(--foreground)_12%,transparent),0_6px_16px_-8px_color-mix(in_oklab,var(--primary)_55%,transparent)]",
    "transition-all duration-200",
    "hover:bg-primary/92",
    "active:translate-y-px active:scale-[0.985] active:shadow-none",
    "disabled:pointer-events-none disabled:opacity-40 disabled:shadow-none",
    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45",
    "sm:w-auto sm:min-w-[8.5rem]",
    "[&_svg:not([class*='size-'])]:size-4",
  ].join(" ");

const btnQuiet =
  "h-9 gap-1.5 rounded-lg border border-border/60 bg-background/80 px-3.5 text-xs font-medium text-foreground shadow-none transition-all duration-200 hover:bg-muted/60 active:scale-[0.98] [&_svg:not([class*='size-'])]:size-3.5";

const btnSaveIcon =
  [
    "inline-flex size-10 shrink-0 items-center justify-center rounded-xl",
    "border border-border/70 bg-card text-foreground shadow-xs",
    "transition-all duration-200",
    "hover:bg-muted/70 hover:text-foreground",
    "active:scale-[0.96]",
    "disabled:pointer-events-none disabled:opacity-40",
    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45",
    "[&_svg:not([class*='size-'])]:size-4",
  ].join(" ");

const btnViewGoi =
  [
    "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3",
    "border border-border/70 bg-card text-xs font-medium text-foreground shadow-xs",
    "transition-all duration-200",
    "hover:bg-muted/70 active:scale-[0.98]",
    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45",
    "[&_svg:not([class*='size-'])]:size-3.5",
  ].join(" ");

const tabBtn =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45";

type PreparedAnnotatePdf = {
  name: string;
  pageCount: number;
  previewUrl: string;
};

export function PdfAnnotator() {
  const { addDeck, decks, ready } = useDecks();
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);

  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [prepared, setPrepared] = useState<PreparedAnnotatePdf | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<AnnotatePdfPage[]>([]);
  const [selectedPage, setSelectedPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [goiOpen, setGoiOpen] = useState(false);
  const geminiReady = useGeminiStatus();

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      void closeAnnotatePdf(pdfRef.current);
    };
  }, []);

  async function takeFile(next: File | undefined) {
    if (!next) return;
    if (!isPdfFile(next)) {
      setError("Choose a Japanese textbook PDF.");
      return;
    }
    setError(null);
    setPages([]);
    try {
      await closeAnnotatePdf(pdfRef.current);
      const opened = await openAnnotatePdf(next);
      const previewUrl = await previewAnnotatePdfPage(opened, 1);
      pdfRef.current = opened;
      setPdf(opened);
      setFile(next);
      setPrepared({ name: next.name, pageCount: opened.numPages, previewUrl });
    } catch (caught) {
      pdfRef.current = null;
      setPdf(null);
      setFile(null);
      setPrepared(null);
      setError(caught instanceof Error ? caught.message : "This PDF couldn't be opened.");
    }
  }

  function clearFile() {
    abortRef.current?.abort();
    void closeAnnotatePdf(pdfRef.current);
    pdfRef.current = null;
    setPdf(null);
    setFile(null);
    setPrepared(null);
    setPages([]);
    setSelectedPage(1);
    setError(null);
    setProgress("");
    setAnalyzing(false);
  }

  function startNewAnalysis() {
    clearFile();
  }

  async function annotate() {
    if (!file || !pdf || !prepared || analyzing) return;
    const currentFile = file;
    const currentPdf = pdf;
    const currentPrepared = prepared;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAnalyzing(true);
    setError(null);
    setPages([]);
    try {
      setProgress("Checking pages…");
      const pageNumbers = await findAnnotateContentPages(currentPdf);
      if (controller.signal.aborted) return;
      if (pageNumbers.length === 0) {
        throw new Error("This PDF has only blank pages.");
      }
      const batches = chunkAnnotatePages(pageNumbers);
      const collected: AnnotatePdfPage[] = [];
      const skipped: number[][] = [];

      async function annotateBatch(batch: number[]) {
        const label = formatAnnotatePageRange(batch);
        setProgress(`Annotating pages ${label} of ${currentPrepared.pageCount}…`);
        const upload = await slicePdfPages(currentPdf, currentFile.name, batch);
        const result = await requestAnnotatePdf(
          upload,
          batch.join(","),
          currentPrepared.pageCount,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const hadResults = collected.length > 0;
        collected.push(...keepAnnotateResults(result.pages));
        const ordered = [...collected].sort((a, b) => a.pageNumber - b.pageNumber);
        setPages(ordered);
        if (!hadResults && ordered.length > 0) {
          setSelectedPage(ordered[0]?.pageNumber ?? 1);
        }
      }

      for (const batch of batches) {
        try {
          await annotateBatch(batch);
        } catch (caught) {
          if (controller.signal.aborted || (caught instanceof DOMException && caught.name === "AbortError")) return;
          if (!isAnnotateBusyError(caught)) throw caught;
          skipped.push(batch);
          setProgress(`Skipping busy pages ${formatAnnotatePageRange(batch)}, continuing…`);
        }
      }

      for (const batch of skipped) {
        try {
          await annotateBatch(batch);
        } catch (caught) {
          if (controller.signal.aborted || (caught instanceof DOMException && caught.name === "AbortError")) return;
          if (!isAnnotateBusyError(caught)) throw caught;
        }
      }

      if (collected.length === 0 && skipped.length === 0) {
        throw new Error("No vocabulary or kaiwa was found in this PDF.");
      }
    } catch (caught) {
      if (controller.signal.aborted || (caught instanceof DOMException && caught.name === "AbortError")) return;
      if (isAnnotateBusyError(caught)) return;
      setError(caught instanceof Error ? caught.message : "The PDF couldn't be annotated.");
    } finally {
      if (!controller.signal.aborted) {
        setAnalyzing(false);
        setProgress("");
      }
    }
  }

  function saveRows(rows: VocabRow[], prefix: string) {
    if (!ready || rows.length === 0) {
      toast.error("No rows could be saved from these results.");
      return false;
    }
    const deck = createDeck({
      name: datedDeckName(prefix),
      rows,
      source: "annotate",
    });
    addDeck(deck);
    return true;
  }

  function saveCurrentVocab() {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const books = groupAnnotateChapterPdfs(pages, prepared?.name);
      const book = books[0];
      if (!book || book.rows.length === 0) {
        toast.error("No rows could be saved from these results.");
        return;
      }
      if (!saveRows(book.rows, book.title)) {
        toast.error("No rows could be saved from these results.");
        return;
      }
      toast.success(`Saved ${book.rows.length} flashcard${book.rows.length === 1 ? "" : "s"}`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Couldn't save flashcards.");
    } finally {
      setSaving(false);
    }
  }

  async function exportChapterPdfs() {
    if (exporting) return;
    const books = groupAnnotateChapterPdfs(pages, prepared?.name);
    const book = books[0];
    if (!book || book.rows.length === 0) {
      toast.error("No vocabulary to export.");
      return;
    }
    setExporting(true);
    try {
      const bookTitle = annotateBookPdfTitle(prepared?.name);
      await downloadFlashcardPdf({
        name: bookTitle,
        cards: book.rows,
      });
      toast.success(`Exported ${bookTitle}`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Couldn't export the PDF.");
    } finally {
      setExporting(false);
    }
  }

  const hasResults = pages.length > 0;
  const showInput = !hasResults;
  const currentPage = pages.find((page) => page.pageNumber === selectedPage) ?? pages[0] ?? null;
  const vocabCount = currentPage?.vocabList.length ?? 0;
  const kaiwaCount = currentPage?.kaiwaLines.length ?? 0;
  const resultLabel =
    kaiwaCount > 0 && vocabCount === 0
      ? `${kaiwaCount} kaiwa line${kaiwaCount === 1 ? "" : "s"}`
      : `${vocabCount} word${vocabCount === 1 ? "" : "s"}`;
  const startNo = useMemo(() => vocabStartNumber(pages, currentPage?.pageNumber ?? 1), [pages, currentPage]);
  const title = annotateSheetTitle(pages, currentPage, prepared?.name);

  return (
    <div className="annotate-shell flex min-h-full flex-col">
      <div className="annotate-chrome">
        <AnalyzerPageHeader title={PAGE_TITLE} />
      </div>

      <main className="mx-auto w-full max-w-4xl space-y-4 px-4 pt-5 pb-6 sm:space-y-5 sm:px-6 sm:pt-7 sm:pb-8">
        <div className="annotate-chrome">
          <GeminiKeyNotice />
        </div>

        {showInput && prepared ? (
          <section className={[surface, "annotate-chrome overflow-hidden"].join(" ")}>
            <div className="relative bg-muted/20 px-4 py-5 sm:px-5 sm:py-6">
              {/* First-page preview of the uploaded textbook PDF. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={prepared.previewUrl}
                alt={UI.hints.annotatePdfAlt}
                className="mx-auto max-h-52 w-full rounded-lg border border-border/50 object-contain sm:max-h-64"
              />
              <div className="absolute top-2 right-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 gap-1.5 rounded-lg bg-background/90 px-3 text-xs font-medium shadow-xs backdrop-blur-sm"
                  disabled={analyzing}
                  onClick={clearFile}
                >
                  <X />
                  {UI.input.clear}
                </Button>
              </div>
              <div className="mt-3 flex items-center gap-2 text-sm text-foreground">
                <FileText className="size-4 text-primary" aria-hidden />
                <span className="min-w-0 truncate font-medium">{prepared.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {prepared.pageCount} page{prepared.pageCount === 1 ? "" : "s"}
                </span>
              </div>
              {analyzing && progress ? (
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{progress}</p>
              ) : null}
            </div>
            <div className="flex justify-end border-t border-border/50 px-3 py-3.5 sm:px-4">
              <button
                type="button"
                className={btnAnalyze}
                disabled={analyzing || geminiReady !== true}
                onClick={() => void annotate()}
              >
                {analyzing ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
                <span>{analyzing ? UI.input.annotating : UI.input.annotatePdf}</span>
              </button>
            </div>
          </section>
        ) : null}

        {showInput && !prepared ? (
          <section
            className={[
              surface,
              "annotate-chrome overflow-hidden transition-all duration-200",
              dragging ? "border-primary/40 bg-primary/[0.06] shadow-sm" : "",
            ].join(" ")}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void takeFile(event.dataTransfer.files[0]);
            }}
          >
            <div className="px-4 py-5 sm:px-5 sm:py-6">
              <div className="flex flex-col items-center rounded-xl border border-dashed border-border/60 bg-muted/10 px-4 py-8 text-center sm:py-10">
                <div className="grid size-11 place-items-center rounded-xl border border-border/60 bg-background text-primary">
                  <Upload className="size-5" />
                </div>
                <p className="mt-3 text-sm font-medium tracking-tight text-foreground">{UI.input.dropAnnotatePdf}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{UI.hints.annotatePdf}</p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className={btnQuiet}
                    disabled={analyzing}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload />
                    {UI.input.upload}
                  </Button>
                </div>
              </div>
            </div>
            <div className="flex justify-end border-t border-border/50 px-3 py-3.5 sm:px-4">
              <button type="button" className={btnAnalyze} disabled>
                <Sparkles aria-hidden />
                <span>{UI.input.annotatePdf}</span>
              </button>
            </div>
          </section>
        ) : null}

        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(event) => {
            void takeFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />

        {error ? <p className="annotate-chrome text-sm leading-6 text-destructive">{error}</p> : null}

        {analyzing && !hasResults ? (
          <AnalysisSkeleton label={progress || UI.hints.annotateLoading} cards={3} variant="vocab-grid" />
        ) : null}

        {hasResults && currentPage ? (
          <>
            <section className="annotate-screen-view space-y-3 sm:space-y-4">
              <div className="annotate-chrome flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                    {UI.results.results}
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold tracking-tight text-foreground">
                    {resultLabel}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
                    onClick={startNewAnalysis}
                  >
                    <Plus className="size-3.5" aria-hidden />
                    {UI.results.new}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
                    disabled={exporting}
                    onClick={() => void exportChapterPdfs()}
                  >
                    {exporting ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <FileDown className="size-3.5" aria-hidden />}
                    PDF
                  </Button>
                  <button
                    type="button"
                    className={btnViewGoi}
                    onClick={() => setGoiOpen(true)}
                    aria-label="View saved Goi flashcards"
                    title="View saved Goi"
                  >
                    <Library aria-hidden />
                    <span>View Goi</span>
                  </button>
                  <button
                    type="button"
                    className={btnSaveIcon}
                    disabled={!ready || saving}
                    onClick={saveCurrentVocab}
                    aria-label={saving ? "Saving flashcards" : "Save vocabulary to flashcards"}
                    title="Save vocabulary to flashcards"
                  >
                    {saving ? <Loader2 className="animate-spin" aria-hidden /> : <BookmarkPlus aria-hidden />}
                  </button>
                </div>
              </div>

              {analyzing && progress ? (
                <p className="annotate-chrome text-xs leading-5 text-muted-foreground">{progress}</p>
              ) : (
                <p className="annotate-chrome text-xs leading-5 text-muted-foreground">
                  {prepared?.name || "Textbook"} · {pages.length}
                  {prepared && pages.length < prepared.pageCount ? ` of ${prepared.pageCount}` : ""} page
                  {pages.length === 1 ? "" : "s"}
                </p>
              )}

              <div className="annotate-chrome flex max-h-32 flex-wrap gap-1 overflow-y-auto rounded-xl border border-border/60 bg-muted/25 p-1 dark:bg-muted/15">
                {pages.map((page) => (
                  <button
                    key={`page-${page.pageNumber}`}
                    type="button"
                    aria-label={`Page ${page.pageNumber}`}
                    className={[
                      tabBtn,
                      "min-w-9 px-2",
                      currentPage.pageNumber === page.pageNumber
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                    onClick={() => setSelectedPage(page.pageNumber)}
                  >
                    {page.pageNumber}
                  </button>
                ))}
              </div>

              <Chapter4Sheet
                title={title}
                vocab={currentPage.vocabList}
                kaiwa={currentPage.kaiwaLines}
                startNo={startNo}
              />
            </section>

          </>
        ) : null}
      </main>

      <GoiDrawer open={goiOpen} onOpenChange={setGoiOpen} decks={decks} />
    </div>
  );
}

function Chapter4Sheet({
  title,
  vocab,
  kaiwa,
  startNo,
}: {
  title: string;
  vocab: AnnotateVocabItem[];
  kaiwa: AnnotateKaiwaLine[];
  startNo: number;
}) {
  return (
    <article className="annotate-chapter4 overflow-hidden border border-[#1a1a1a] bg-white text-[#111] shadow-sm">
      <div className="annotate-print-title bg-[#2e76ba] px-4 py-3 text-center text-[22px] leading-8 font-semibold tracking-tight text-white sm:text-[26px]">
        {title}
      </div>

      {kaiwa.length > 0 ? (
        <div className="space-y-3 border-b border-[#1a1a1a] px-4 py-4 sm:px-5">
          {kaiwa.map((line, index) => (
            <div key={`kaiwa-${index}`} className="space-y-1">
              <p lang="ja" className="font-sans text-[15px] leading-7 text-[#111] sm:text-base">
                {line.speaker ? <span className="mr-2 font-semibold">{line.speaker}</span> : null}
                {line.japanese}
              </p>
              <p lang="my" className="pl-4 font-myanmar text-[14px] leading-[1.95] text-[#111] sm:pl-6">
                {line.burmese}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {vocab.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="annotate-print-header bg-[#9bc1e6] text-[#111]">
                <th className="w-[12%] border border-[#1a1a1a] px-2 py-2.5 text-center text-[15px] font-semibold sm:text-[18px]">
                  No
                </th>
                <th className="w-[28%] border border-[#1a1a1a] px-2 py-2.5 text-center text-[15px] font-semibold sm:text-[18px]">
                  ひらがな
                </th>
                <th className="w-[24%] border border-[#1a1a1a] px-2 py-2.5 text-center text-[15px] font-semibold sm:text-[18px]">
                  漢字
                </th>
                <th className="border border-[#1a1a1a] px-2 py-2.5 text-center text-[15px] font-semibold sm:text-[18px]">
                  ミャンマー語
                </th>
              </tr>
            </thead>
            <tbody>
              {vocab.map((item, index) => (
                <tr key={`row-${startNo + index}`}>
                  <td className="border border-[#1a1a1a] px-2 py-2.5 text-center align-middle text-[16px] tabular-nums sm:text-[20px]">
                    {startNo + index}
                  </td>
                  <td lang="ja" className="border border-[#1a1a1a] px-2 py-2.5 align-middle text-[16px] leading-7 break-words sm:text-[20px]">
                    {item.reading || "—"}
                  </td>
                  <td lang="ja" className="border border-[#1a1a1a] px-2 py-2.5 align-middle text-[16px] leading-7 break-words sm:text-[20px]">
                    {item.word || "—"}
                  </td>
                  <td lang="my" className="border border-[#1a1a1a] px-2 py-2.5 align-middle font-myanmar text-[14px] leading-[1.85] break-words sm:text-[16px]">
                    {item.burmeseMeaning}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : kaiwa.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-[#444]">No vocabulary or kaiwa was found on this page.</p>
      ) : null}
    </article>
  );
}

function vocabStartNumber(pages: AnnotatePdfPage[], pageNumber: number): number {
  let start = 1;
  for (const page of pages) {
    if (page.pageNumber >= pageNumber) break;
    start += page.vocabList.length;
  }
  return start;
}
