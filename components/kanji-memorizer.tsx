"use client";

import { BookmarkPlus, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { toast } from "sonner";
import { AnalyzerPageHeader } from "@/components/analyzer-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GeminiKeyNotice, useGeminiStatus } from "@/hooks/use-gemini-status";
import { useDecks } from "@/hooks/use-decks";
import { requestKanjiMnemonic } from "@/lib/client-kanji-mnemonic";
import { extractKanjiWord, isCompoundKanjiWord } from "@/lib/kanji-char";
import {
  getKanjiMnemonicServerSnapshot,
  getKanjiMnemonicSnapshot,
  subscribeKanjiMnemonicStore,
} from "@/lib/kanji-mnemonic-store";
import {
  addKanjiCardToDecks,
  kanjiDeckHasCard,
  kanjiFlashcardReading,
  kanjiMnemonicToRow,
} from "@/lib/kanji-to-flashcard";
import type { KanjiMnemonicResponse } from "@/src/constants/kanjiMnemonicPrompt";
import { UI } from "@/src/constants/uiCopy";

const RADICAL_TONES = [
  "border-primary/30 bg-primary/10 text-foreground",
  "border-moss/35 bg-moss/12 text-foreground",
  "border-chart-3/40 bg-chart-3/15 text-foreground",
  "border-chart-4/35 bg-chart-4/12 text-foreground",
  "border-chart-5/35 bg-chart-5/12 text-foreground",
  "border-secondary bg-secondary/70 text-secondary-foreground",
] as const;

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="font-myanmar text-[12px] font-semibold tracking-wide text-muted-foreground">
      {children}
    </p>
  );
}

export function KanjiMemorizer() {
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const geminiReady = useGeminiStatus();
  const { decks, ready, replaceDecks } = useDecks();

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KanjiMnemonicResponse | null>(null);
  const recent = useSyncExternalStore(
    subscribeKanjiMnemonicStore,
    getKanjiMnemonicSnapshot,
    getKanjiMnemonicServerSnapshot,
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function generate(raw: string) {
    const kanji = extractKanjiWord(raw);
    if (!kanji) {
      setError("ကန်ဂျီ သို့မဟုတ် ကန်ဂျီပါသော စကားလုံး ရိုက်ထည့်ပါ။");
      return;
    }
    if (loading) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setInput(kanji);
    setError(null);
    setLoading(true);
    try {
      const next = await requestKanjiMnemonic(kanji, controller.signal);
      if (controller.signal.aborted) return;
      setResult({
        kanji: next.kanji,
        jlptLevel: next.jlptLevel,
        reading: next.reading,
        meaningBurmese: next.meaningBurmese,
        radicals: next.radicals,
        noteBurmese: next.noteBurmese,
      });
      if (next.source === "cache") toast.message(UI.memorize.cacheLoaded);
    } catch (caught) {
      if (controller.signal.aborted || (caught instanceof DOMException && caught.name === "AbortError")) {
        return;
      }
      setResult(null);
      setError(caught instanceof Error ? caught.message : "ဤကန်ဂျီကို ခွဲခြမ်း၍ မရပါ။");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void generate(input);
  }

  function clearInput() {
    setInput("");
    setError(null);
    inputRef.current?.focus();
  }

  function addToFlashcard() {
    if (!result || !ready || !decks) return;
    if (kanjiDeckHasCard(decks, result.kanji)) {
      toast.message(UI.memorize.alreadyFlashcard);
      return;
    }
    const next = addKanjiCardToDecks(decks, kanjiMnemonicToRow(result));
    if (!next.added) {
      toast.message(UI.memorize.alreadyFlashcard);
      return;
    }
    replaceDecks(next.decks);
    toast.success(UI.memorize.savedFlashcard);
  }

  const typedKanji = extractKanjiWord(input);
  const canUseGemini = geminiReady !== false;
  const canSubmit = Boolean(typedKanji) && !loading && canUseGemini;
  const alreadySaved = Boolean(result && decks && kanjiDeckHasCard(decks, result.kanji));
  const reading = result ? kanjiFlashcardReading(result.kanji, result.reading) : "";
  const wordLength = result ? [...result.kanji].length : 0;
  const wordSizeClass =
    wordLength <= 1
      ? "text-7xl sm:text-8xl"
      : wordLength <= 3
        ? "text-6xl sm:text-7xl"
        : "text-4xl sm:text-5xl";
  const breakdownLabel =
    result && isCompoundKanjiWord(result.kanji) ? UI.memorize.wordKanji : UI.memorize.radicals;
  const showParts = Boolean(
    result && (result.radicals.length > 1 || result.radicals[0]?.symbol !== result.kanji),
  );

  return (
    <div className="flex min-h-full flex-col">
      <AnalyzerPageHeader title={UI.page.memorize} />

      <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pt-5 pb-6 sm:space-y-5 sm:px-6 sm:pt-7 sm:pb-8">
        <GeminiKeyNotice />

        <form
          onSubmit={onSubmit}
          className="glass space-y-3 rounded-2xl px-4 py-4 sm:px-5 sm:py-5"
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Input
                ref={inputRef}
                id="kanji-memorize-input"
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  setError(null);
                }}
                placeholder={UI.memorize.placeholder}
                aria-label={UI.memorize.placeholder}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                maxLength={8}
                lang="ja"
                className="h-12 rounded-xl border-border/70 bg-card/80 px-4 pr-11 font-serif text-2xl tracking-wide"
              />
              {input ? (
                <button
                  type="button"
                  onClick={clearInput}
                  aria-label={UI.input.clear}
                  title={UI.input.clear}
                  className="absolute top-1/2 right-2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              ) : null}
            </div>
            <Button
              type="submit"
              disabled={!canSubmit}
              className="h-12 rounded-xl px-5 font-myanmar text-sm"
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  {UI.memorize.loading}
                </>
              ) : (
                UI.memorize.submit
              )}
            </Button>
          </div>
        </form>

        {recent.length > 0 ? (
          <section className="space-y-2">
            <SectionLabel>{UI.memorize.recent}</SectionLabel>
            <div className="flex flex-wrap gap-1.5">
              {recent.map((item) => (
                <button
                  key={item.kanji}
                  type="button"
                  onClick={() => void generate(item.kanji)}
                  className={[
                    "inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2.5",
                    "font-serif text-base",
                    result?.kanji === item.kanji
                      ? "border-primary/40 bg-primary/10 text-foreground"
                      : "border-border/70 bg-card/80 text-foreground hover:bg-muted/70",
                  ].join(" ")}
                >
                  {item.kanji}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {error ? (
          <p className="font-myanmar text-sm leading-6 text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {loading && !result ? (
          <section
            className="rounded-2xl border border-border/55 bg-paper px-5 py-8 text-center dark:bg-card"
            aria-busy="true"
            aria-live="polite"
          >
            <Loader2 className="mx-auto size-5 animate-spin text-primary" aria-hidden />
            <p className="mt-3 font-myanmar text-sm text-muted-foreground">{UI.memorize.loading}</p>
          </section>
        ) : null}

        {result ? (
          <article
            className={[
              "relative overflow-hidden rounded-2xl",
              "border border-border/55 bg-paper",
              "shadow-[0_1px_2px_color-mix(in_oklab,var(--foreground)_06%,transparent),0_12px_28px_-18px_color-mix(in_oklab,var(--foreground)_18%,transparent)]",
              "ring-1 ring-black/[0.02]",
              "dark:border-white/[0.08] dark:bg-card dark:ring-white/[0.03]",
            ].join(" ")}
          >
            <div className="relative border-b border-border/40 px-12 pt-6 pb-6 text-center sm:px-14 sm:pt-8 sm:pb-8 dark:border-white/[0.06]">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="absolute top-3 right-3 rounded-lg border-border/70 bg-card/80 text-muted-foreground shadow-none hover:text-foreground"
                disabled={!ready || alreadySaved}
                onClick={addToFlashcard}
                aria-label={alreadySaved ? UI.memorize.addedFlashcard : UI.memorize.addFlashcard}
                title={alreadySaved ? UI.memorize.addedFlashcard : UI.memorize.addFlashcard}
              >
                <BookmarkPlus className="size-4" aria-hidden />
              </Button>
              <p
                lang="my"
                className="font-myanmar text-lg leading-8 text-foreground sm:text-xl"
              >
                {result.meaningBurmese}
              </p>
              <p lang="ja" className={`mt-3 font-serif leading-none tracking-tight text-foreground ${wordSizeClass}`}>
                {result.kanji}
              </p>
              {reading ? (
                <div className="mt-3">
                  <p lang="ja" className="text-xs font-medium tracking-wide text-muted-foreground">
                    {UI.memorize.yomikata}
                  </p>
                  <p lang="ja" className="mt-1 font-serif text-lg leading-8 text-foreground sm:text-xl">
                    {reading}
                  </p>
                </div>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <span className="rounded-full border border-border/70 bg-card/80 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {result.jlptLevel}
                </span>
              </div>
            </div>

            {showParts ? (
              <div className="space-y-3 px-4 py-5 sm:px-6">
                <SectionLabel>{breakdownLabel}</SectionLabel>
                <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  {result.radicals.map((radical, index) => (
                    <div key={`${radical.symbol}-${index}`} className="flex items-center gap-2">
                      {index > 0 ? (
                        <span className="text-lg font-medium text-muted-foreground" aria-hidden>
                          +
                        </span>
                      ) : null}
                      {extractKanjiWord(radical.symbol) ? (
                        <button
                          type="button"
                          onClick={() => void generate(radical.symbol)}
                          className={[
                            "flex min-w-[4.75rem] flex-col items-center rounded-xl border px-3 py-2.5",
                            RADICAL_TONES[index % RADICAL_TONES.length],
                          ].join(" ")}
                        >
                          <span lang="ja" className="font-serif text-2xl leading-none">
                            {radical.symbol}
                          </span>
                          <span
                            lang="my"
                            className="mt-1.5 max-w-[6.5rem] text-center font-myanmar text-[12px] leading-5"
                          >
                            {radical.meaningBurmese}
                          </span>
                        </button>
                      ) : (
                        <div
                          className={[
                            "flex min-w-[4.75rem] flex-col items-center rounded-xl border px-3 py-2.5",
                            RADICAL_TONES[index % RADICAL_TONES.length],
                          ].join(" ")}
                        >
                          <span lang="ja" className="font-serif text-2xl leading-none">
                            {radical.symbol}
                          </span>
                          <span
                            lang="my"
                            className="mt-1.5 max-w-[6.5rem] text-center font-myanmar text-[12px] leading-5"
                          >
                            {radical.meaningBurmese}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="border-t border-border/40 px-4 py-5 sm:px-6 dark:border-white/[0.06]">
              <div className="rounded-xl border border-primary/20 bg-primary/10 px-4 py-4 dark:border-primary/25 dark:bg-primary/10">
                <SectionLabel>{UI.memorize.story}</SectionLabel>
                <p
                  lang="my"
                  className="mt-2 font-myanmar text-[15px] leading-[1.95] break-words whitespace-pre-wrap text-foreground/90"
                >
                  {result.noteBurmese}
                </p>
              </div>
            </div>
          </article>
        ) : null}
      </main>
    </div>
  );
}
