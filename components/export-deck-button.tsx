"use client";

import { FileDown, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadFlashcardPdf } from "@/lib/export-flashcard-pdf";
import type { Deck } from "@/lib/types";

export function ExportDeckButton({
  deck,
  label,
  hideLabelOnMobile = false,
  variant = "outline",
  className,
}: {
  deck: Deck;
  label?: string;
  hideLabelOnMobile?: boolean;
  variant?: "outline" | "ghost";
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const empty = deck.cards.length === 0;

  async function exportPdf() {
    if (busy || empty) return;
    setBusy(true);
    try {
      await downloadFlashcardPdf(deck);
      toast.success(`Exported ${deck.name}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't export the PDF.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      className={className}
      disabled={busy || empty}
      aria-busy={busy}
      aria-label={`Export ${deck.name} as PDF`}
      onClick={() => void exportPdf()}
    >
      {busy ? <Loader2 className="animate-spin" /> : <FileDown />}
      {label ? <span className={hideLabelOnMobile ? "hidden sm:inline" : undefined}>{label}</span> : null}
    </Button>
  );
}
