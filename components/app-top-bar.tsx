"use client";

import { FileText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ClearCacheButton } from "@/components/clear-cache-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { UI } from "@/src/constants/uiCopy";

/**
 * Shared sticky app bar — same shell on Decks + analyzer pages.
 */
export function AppTopBar({
  title,
  subtitle,
  leading,
  actions,
}: {
  title: string;
  subtitle?: string;
  /** Optional mark / avatar to the left of the title (home brand). */
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header
      className="glass glass-bar sticky top-0 z-30 pt-[env(safe-area-inset-top)] transform-gpu"
      style={{ transform: "translate3d(0,0,0)" }}
    >
      <div className="mx-auto flex h-12 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:h-14 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          {leading}
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[15px] font-semibold tracking-tight text-foreground">{title}</p>
            {subtitle ? (
              <p className="hidden truncate text-[11px] text-muted-foreground sm:block">{subtitle}</p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {actions}
          <Link
            href="/pdf-annotator"
            aria-label="PDF Burmese Annotator"
            title="PDF Burmese Annotator"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/70 bg-card/80 px-2.5 text-xs font-medium text-muted-foreground shadow-none transition-all duration-200 hover:border-border hover:bg-muted/70 hover:text-foreground active:scale-[0.98] [&_svg]:size-3.5"
          >
            <FileText aria-hidden />
            <span className="hidden sm:inline">{UI.nav.annotate}</span>
          </Link>
          <ClearCacheButton />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
