"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DeckLibrary } from "@/components/deck-library";
import { DeskFallback } from "@/components/desk-fallback";
import { ReviewDialog } from "@/components/review-dialog";
import { ScanDialog, type ScanDialogHandle } from "@/components/scan-dialog";
import { SiteHeader } from "@/components/site-header";
import { StudySession } from "@/components/study-session";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDecks } from "@/hooks/use-decks";
import { downloadGoiBackup, readBackupFile } from "@/lib/backup";
import { blankRows, createDeck, mergeDeck, mergeDecks, withIds } from "@/lib/decks";
import { datedDeckName } from "@/lib/format";
import type { Card, DeckSource, OcrSuccess, PersistedState, ScanMode, VocabRow } from "@/lib/types";

type ReviewState = {
  mode: "create" | "edit";
  deckId?: string;
  name: string;
  rows: VocabRow[];
  banner?: string;
  source: DeckSource;
  scanMode?: ScanMode;
};

export function SumiApp() {
  const router = useRouter();
  const search = useSearchParams();
  const deckId = search.get("deck");
  const {
    decks,
    ready,
    corrupt,
    addDeck,
    saveDeck,
    deleteDeck,
    gradeCard,
    restoreCard,
    startFresh,
    replaceDecks,
  } = useDecks();
  const [scanOpen, setScanOpen] = useState(false);
  const scanRef = useRef<ScanDialogHandle>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [pendingImport, setPendingImport] = useState<PersistedState | null>(null);

  const onDesk = !deckId;
  const active = decks?.find((deck) => deck.id === deckId) ?? null;

  function openStudy(id: string) {
    router.push(`/?deck=${encodeURIComponent(id)}`);
  }

  function closeStudy() {
    router.push("/");
  }

  function openScan() {
    scanRef.current?.reset();
    setScanOpen(true);
  }

  function openManual() {
    setReview({
      mode: "create",
      name: datedDeckName("New deck"),
      rows: blankRows(3),
      source: "manual",
      banner: "Type the hiragana and the Myanmar meaning. Add kanji when the word has it. Empty rows are ignored.",
    });
  }

  function openEdit(deckIdToEdit: string) {
    const deck = decks?.find((item) => item.id === deckIdToEdit);
    if (!deck) return;
    setReview({
      mode: "edit",
      deckId: deck.id,
      name: deck.name,
      rows: deck.cards.map((card) => ({
        id: card.id,
        kanji: card.kanji,
        reading: card.reading,
        meaning: card.meaning,
      })),
      source: deck.source,
      scanMode: deck.scanMode,
      banner: "Edits keep the review history for cards you don't replace.",
    });
  }

  function handleScanResult(result: OcrSuccess) {
    setScanOpen(false);
    scanRef.current?.reset();
    const rows = result.rows.length ? withIds(result.rows) : blankRows(1);
    setReview({
      mode: "create",
      name: datedDeckName(result.source === "mock" ? "Practice page" : "Scanned page"),
      rows,
      banner: result.message,
      source: "scan",
      scanMode: result.source,
    });
  }

  function handleSave(action: "study" | "later", name: string, rows: VocabRow[]) {
    if (!review) return;
    if (review.mode === "edit" && review.deckId) {
      const existing = decks?.find((deck) => deck.id === review.deckId);
      if (!existing) return;
      const next = mergeDeck(existing, name, rows);
      saveDeck(next);
      setReview(null);
      toast.success(`Saved ${next.name}`);
      if (action === "study") openStudy(next.id);
      return;
    }
    const deck = createDeck({
      name,
      rows,
      source: review.source,
      scanMode: review.scanMode,
    });
    addDeck(deck);
    setReview(null);
    toast.success(`Saved ${deck.name} · ${deck.cards.length} cards`);
    if (action === "study") openStudy(deck.id);
  }

  function handleMergeDecks(ids: string[]) {
    if (!decks) return;
    const next = mergeDecks(decks, ids);
    replaceDecks(next);
    const kept = decks
      .filter((deck) => ids.includes(deck.id))
      .sort((a, b) => a.createdAt - b.createdAt || a.updatedAt - b.updatedAt)[0];
    const merged = next.find((deck) => deck.id === kept?.id);
    if (merged) toast.success(`Merged into ${merged.name} · ${merged.cards.length} cards`);
  }

  function handleGrade(cardId: string, grade: "easy" | "hard") {
    if (!active) return;
    gradeCard(active.id, cardId, grade);
  }

  function handleRestore(card: Card) {
    if (!active) return;
    restoreCard(active.id, card);
  }

  function exportBackup() {
    try {
      downloadGoiBackup();
      toast.success("Goi backup downloaded");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Couldn't export the backup.");
    }
  }

  async function handleImportFile(file: File) {
    try {
      const state = await readBackupFile(file);
      setPendingImport(state);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Couldn't read that backup.");
    }
  }

  if (!ready || !decks) return <DeskFallback />;

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader
        title={active?.name}
        onBack={deckId ? closeStudy : undefined}
        onExportBackup={onDesk ? exportBackup : undefined}
        onImportBackupFile={onDesk ? handleImportFile : undefined}
      />
      {corrupt ? (
        <div className="mx-auto mt-4 flex w-full max-w-5xl flex-col gap-3 rounded-2xl border border-destructive/30 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-sm">Saved decks could not be read in this browser.</p>
          <Button type="button" size="sm" className="rounded-full" onClick={startFresh}>
            Start fresh
          </Button>
        </div>
      ) : null}

      {deckId && active ? (
        <StudySession key={active.id} deck={active} onGrade={handleGrade} onRestoreCard={handleRestore} />
      ) : deckId && !active ? (
        <div className="mx-auto max-w-lg px-4 py-20 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">That deck is not on this desk.</h1>
          <p className="mt-2 text-sm text-muted-foreground">It may have been deleted in this browser.</p>
          <Button type="button" className="mt-6 rounded-full" onClick={closeStudy}>
            Back to decks
          </Button>
        </div>
      ) : (
        <DeckLibrary
          decks={decks}
          onScan={openScan}
          onType={openManual}
          onFile={(file) => {
            setScanOpen(true);
            scanRef.current?.read(file);
          }}
          onStudy={openStudy}
          onEdit={(deck) => openEdit(deck.id)}
          onDelete={deleteDeck}
          onMerge={handleMergeDecks}
        />
      )}

      <ScanDialog
        ref={scanRef}
        open={scanOpen}
        onOpenChange={setScanOpen}
        onResult={handleScanResult}
      />

      <ReviewDialog
        key={review ? `${review.mode}-${review.deckId ?? review.name}` : "closed"}
        open={Boolean(review)}
        title={review?.mode === "edit" ? "Edit cards" : "Check the cards"}
        description={
          review?.mode === "edit"
            ? "Correct a reading or a meaning before the next session."
            : "Nothing is saved until you keep this list."
        }
        banner={review?.banner}
        initialName={review?.name ?? ""}
        initialRows={review?.rows ?? []}
        editing={review?.mode === "edit"}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
        onSave={handleSave}
      />

      <Dialog open={Boolean(pendingImport)} onOpenChange={(open) => !open && setPendingImport(null)}>
        <DialogContent>
          <DialogHeader className="text-left">
            <DialogTitle>Restore Goi backup?</DialogTitle>
            <DialogDescription>
              This replaces all decks currently saved in this browser with{" "}
              {pendingImport ? pendingImport.decks.length : 0} deck
              {pendingImport?.decks.length === 1 ? "" : "s"} from the JSON file.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => setPendingImport(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              onClick={() => {
                if (!pendingImport) return;
                replaceDecks(pendingImport.decks);
                setPendingImport(null);
                toast.success("Goi backup restored");
              }}
            >
              Replace & restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
