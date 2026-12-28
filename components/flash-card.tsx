"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cardFace } from "@/lib/decks";
import type { Card } from "@/lib/types";
import { UI } from "@/src/constants/uiCopy";

function kanjiClass(text: string): string {
  const length = Array.from(text).length;
  if (length <= 2) return "text-7xl sm:text-8xl";
  if (length <= 4) return "text-5xl sm:text-7xl";
  if (length <= 6) return "text-4xl sm:text-6xl";
  return "text-3xl sm:text-5xl";
}

const faceClass = "flip-face study-card";

export function FlashCard({
  card,
  deckName,
  flipped,
  tilt = 0,
  onFlip,
}: {
  card: Card;
  deckName: string;
  flipped: boolean;
  tilt?: number;
  onFlip: () => void;
}) {
  const reduce = useReducedMotion();
  const face = cardFace(card);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={flipped}
      aria-label={flipped ? `Hide the answer for ${face}` : `Show the reading and meaning for ${face}`}
      onClick={onFlip}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onFlip();
        }
      }}
      className="flip-scene h-full w-full cursor-pointer rounded-[1.75rem] text-left select-none shadow-[0_24px_50px_-28px_rgba(28,25,23,0.45)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 dark:shadow-[0_34px_70px_-28px_rgba(0,0,0,0.85)]"
    >
      <motion.div
        className="flip-inner"
        animate={{ rotateY: flipped ? 180 : 0, rotateX: reduce ? 0 : tilt }}
        transition={reduce ? { duration: 0.01 } : { type: "spring", stiffness: 170, damping: 22, mass: 0.85 }}
        style={{ transformStyle: "preserve-3d" }}
      >
        <div className={`${faceClass} flip-face-front ${flipped ? "pointer-events-none" : ""}`} aria-hidden={flipped}>
          <div className="flex h-full w-full flex-col px-6 py-6 sm:px-10 sm:py-8">
            <p className="study-card-muted truncate text-center text-xs">{deckName}</p>
            <div className="flex min-h-0 flex-1 items-center justify-center px-2">
              <p lang="ja" className={`text-center font-serif leading-none tracking-tight ${kanjiClass(face)}`}>
                {face}
              </p>
            </div>
            <p className="study-card-muted text-center text-xs">Tap to flip</p>
          </div>
        </div>

        <div className={`${faceClass} flip-face-back ${flipped ? "" : "pointer-events-none"}`} aria-hidden={!flipped}>
          <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center sm:px-10 sm:py-8">
            <p lang="ja" className="study-card-muted text-xs tracking-wide">
              {UI.card.yomikata}
            </p>
            <p lang="ja" className="mt-2 max-w-full font-serif text-3xl leading-tight sm:text-5xl">
              {card.reading || "—"}
            </p>
            <span className="my-4 h-px w-12 bg-current/15 sm:my-5" aria-hidden />
            <p className="study-card-muted text-[10px] tracking-[0.16em] uppercase">Myanmar</p>
            <p lang="my" className="mt-2 max-w-sm font-myanmar text-xl leading-[1.85] text-balance sm:text-2xl">
              {card.meaning || "—"}
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
