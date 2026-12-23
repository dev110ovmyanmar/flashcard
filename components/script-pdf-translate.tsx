"use client";

import { FileDown, FileText, Loader2, Plus, Sparkles, X } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { formatJapaneseLine, hasListeningScriptContent } from "@/lib/script-translate-sheet";
import type { ScriptTranslateLine } from "@/src/constants/scriptTranslatePrompt";
import { UI } from "@/src/constants/uiCopy";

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

export type PreparedListeningPdf = {
  name: string;
  pageCount: number;
  previewUrl: string;
};

export function ScriptPdfDropHint() {
  return (
    <>
      <p className="mt-3 text-sm font-medium tracking-tight text-foreground">{UI.input.dropPdf}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{UI.hints.scriptPdf}</p>
    </>
  );
}

export function ScriptPdfReadyPanel({
  pdf,
  translating,
  progress,
  geminiReady,
  onClear,
  onTranslate,
}: {
  pdf: PreparedListeningPdf;
  translating: boolean;
  progress: string;
  geminiReady: boolean;
  onClear: () => void;
  onTranslate: () => void;
}) {
  return (
    <section className={[surface, "overflow-hidden"].join(" ")}>
      <div className="relative bg-muted/20 px-4 py-5 sm:px-5 sm:py-6">
        {/* First-page preview of the uploaded listening script PDF. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={pdf.previewUrl}
          alt={UI.hints.scriptPdfAlt}
          className="mx-auto max-h-52 w-full rounded-lg border border-border/50 object-contain sm:max-h-64"
        />
        <div className="absolute top-2 right-2">
          <Button
            type="button"
            variant="ghost"
            className="h-9 gap-1.5 rounded-lg bg-background/90 px-3 text-xs font-medium shadow-xs backdrop-blur-sm"
            disabled={translating}
            onClick={onClear}
          >
            <X />
            {UI.input.clear}
          </Button>
        </div>
        <div className="mt-3 flex items-center gap-2 text-sm text-foreground">
          <FileText className="size-4 text-primary" aria-hidden />
          <span className="min-w-0 truncate font-medium">{pdf.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {pdf.pageCount} page{pdf.pageCount === 1 ? "" : "s"}
          </span>
        </div>
        {translating && progress ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{progress}</p>
        ) : null}
      </div>
      <div className="flex justify-end border-t border-border/50 px-3 py-3.5 sm:px-4">
        <button
          type="button"
          className={btnAnalyze}
          disabled={translating || geminiReady !== true}
          onClick={onTranslate}
        >
          {translating ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          <span>{translating ? UI.input.translating : UI.input.translatePdf}</span>
        </button>
      </div>
    </section>
  );
}

export function ScriptTranslateResult({
  title,
  lines,
  exporting,
  onNew,
  onDownload,
}: {
  title: string;
  lines: ScriptTranslateLine[];
  exporting: boolean;
  onNew: () => void;
  onDownload: () => void;
}) {
  const preview = useMemo(() => lines.slice(0, 80), [lines]);

  return (
    <section className="space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
            {UI.results.results}
          </p>
          <h2 className="mt-0.5 truncate text-base font-semibold tracking-tight text-foreground">{title}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
            onClick={onNew}
          >
            <Plus className="size-3.5" aria-hidden />
            {UI.results.new}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
            disabled={exporting || !hasListeningScriptContent(lines)}
            onClick={onDownload}
          >
            {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />}
            {UI.results.downloadPdf}
          </Button>
        </div>
      </div>

      <article
        className={[
          "rounded-2xl border border-border/55 bg-paper px-4 py-5 sm:px-7 sm:py-6",
          "shadow-[0_1px_2px_color-mix(in_oklab,var(--foreground)_06%,transparent),0_12px_28px_-18px_color-mix(in_oklab,var(--foreground)_18%,transparent)]",
          "dark:border-white/[0.08] dark:bg-card",
        ].join(" ")}
      >
        <p className="text-center font-serif text-base font-semibold tracking-tight text-foreground">{title}</p>
        <div className="mt-4 space-y-3">
          {preview.map((line, index) => (
            <div key={`${index}-${line.japanese.slice(0, 24)}`} className={line.number.trim() ? "pt-2" : ""}>
              <p lang="ja" className="font-serif text-[0.98rem] leading-7 text-foreground/95">
                {formatJapaneseLine(line)}
              </p>
              {line.burmese.trim() ? (
                <p lang="my" className="mt-0.5 pl-4 font-myanmar text-[13.5px] leading-6 text-muted-foreground">
                  {line.burmese}
                </p>
              ) : null}
            </div>
          ))}
        </div>
        {lines.length > preview.length ? (
          <p className="mt-4 text-xs text-muted-foreground">
            Showing the first {preview.length} lines. Download the PDF for the full script.
          </p>
        ) : null}
      </article>
    </section>
  );
}
