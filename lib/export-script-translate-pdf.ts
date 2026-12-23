import { wrapText } from "@/lib/flashcard-sheet";
import {
  buildScriptTranslateSheet,
  hasListeningScriptContent,
  measureScriptLines,
  packScriptPages,
  scriptTranslatePdfFilename,
  type MeasuredScriptLine,
  type ScriptTranslateSheet,
} from "@/lib/script-translate-sheet";
import type { ScriptTranslateLine } from "@/src/constants/scriptTranslatePrompt";

const PAGE_W = 794;
const PAGE_H = 1123;
const SCALE = 2;
const MARGIN_X = 48;
const MARGIN_TOP = 42;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const CONTENT_BOTTOM = PAGE_H - 42;

const TITLE_SIZE = 18;
const JP_SIZE = 16;
const MY_SIZE = 13;
const JP_LINE = 26;
const MY_LINE = 22;
const GAP = 10;
const ITEM_GAP = 10;

const INK = "#1a1a1a";
const MY_INK = "#333333";
const MUTED = "#555555";
const PAPER = "#ffffff";
const RULE = "#d0d0d0";

const JP_FALLBACK = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP"';
const MY_FALLBACK = '"Myanmar Text", "Noto Sans Myanmar", "Myanmar MN"';

type Fonts = {
  title: string;
  jp: string;
  my: string;
  footer: string;
};

export async function downloadScriptTranslatePdf(options: {
  title: string;
  sourceName: string;
  lines: ScriptTranslateLine[];
}): Promise<void> {
  if (typeof document === "undefined") {
    throw new Error("PDF export runs in the browser.");
  }

  const sheet = buildScriptTranslateSheet(options);
  if (!hasListeningScriptContent(sheet.lines)) {
    throw new Error("That PDF has no listening script content.");
  }

  const families = readFamilies();
  const fonts = makeFonts(families.jp, families.my);
  await loadFaces(families.jp, families.my, fonts, sheet);

  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * SCALE;
  canvas.height = PAGE_H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the PDF.");

  const measured = measureScriptLines(
    sheet.lines,
    (text) => {
      ctx.font = fonts.jp;
      return textWidth(ctx, text);
    },
    (text) => {
      ctx.font = fonts.my;
      return textWidth(ctx, text);
    },
    CONTENT_W,
    { jpLine: JP_LINE, myLine: MY_LINE, gap: GAP, itemGap: ITEM_GAP },
  );

  const titleHeight = 36;
  const pages = packScriptPages(
    measured.map((row) => row.height),
    CONTENT_BOTTOM - (MARGIN_TOP + titleHeight + 16),
    CONTENT_BOTTOM - (MARGIN_TOP + 12),
  );
  if (pages.length === 0) throw new Error("This script has no lines to export.");

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  pdf.setProperties({ title: sheet.title, creator: "Sumi" });

  pages.forEach((indexes, pageIndex) => {
    drawPage(ctx, {
      sheet,
      fonts,
      rows: indexes.map((index) => measured[index]).filter((row): row is MeasuredScriptLine => Boolean(row)),
      page: pageIndex + 1,
      total: pages.length,
      showTitle: pageIndex === 0,
    });
    const image = canvas.toDataURL("image/png");
    if (pageIndex > 0) pdf.addPage();
    pdf.addImage(image, "PNG", 0, 0, 210, 297, undefined, "FAST");
  });

  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = scriptTranslatePdfFilename(sheet.sourceName);
  anchor.click();
  URL.revokeObjectURL(url);
}

function readFamilies(): { jp: string; my: string } {
  const style = getComputedStyle(document.documentElement);
  const clean = (variable: string) => style.getPropertyValue(variable).replace(/['"]/g, "").trim();
  return {
    jp: clean("--font-sans-jp"),
    my: clean("--font-myanmar-face"),
  };
}

function makeFonts(jp: string, my: string): Fonts {
  const jpStack = stack(jp, JP_FALLBACK);
  const myStack = stack(my, MY_FALLBACK, jp, JP_FALLBACK);
  const both = stack(jp, JP_FALLBACK, my, MY_FALLBACK);
  return {
    title: face(700, TITLE_SIZE, both),
    jp: face(400, JP_SIZE, jpStack),
    my: face(400, MY_SIZE, myStack),
    footer: face(400, 12, jpStack),
  };
}

function stack(...parts: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    for (const token of part.split(",")) {
      const name = token.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
  }
  if (!seen.has("sans-serif")) out.push("sans-serif");
  return out.join(", ");
}

function face(weight: 400 | 700, size: number, families: string): string {
  return `${weight} ${size}px ${families}`;
}

async function loadFaces(jp: string, my: string, fonts: Fonts, sheet: ScriptTranslateSheet): Promise<void> {
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:fixed;left:-9999px;top:0;pointer-events:none;";
  const jpEl = document.createElement("div");
  jpEl.style.fontFamily = stack(jp, JP_FALLBACK);
  jpEl.textContent = `${sheet.title}${sheet.lines.map((line) => line.japanese).join("")}`.slice(0, 120) || "聴解";
  const myEl = document.createElement("div");
  myEl.style.fontFamily = stack(my, MY_FALLBACK);
  myEl.textContent = sheet.lines.map((line) => line.burmese).join("").slice(0, 80) || "ဘာသာပြန်";
  probe.append(jpEl, myEl);
  document.body.append(probe);
  try {
    await Promise.all(
      [
        document.fonts.load(fonts.title, jpEl.textContent),
        document.fonts.load(fonts.jp, jpEl.textContent),
        document.fonts.load(fonts.my, myEl.textContent),
        document.fonts.ready,
      ].map((job) => Promise.resolve(job).catch(() => undefined)),
    );
  } finally {
    probe.remove();
  }
}

function textWidth(ctx: CanvasRenderingContext2D, value: string): number {
  const metrics = ctx.measureText(value);
  const right = metrics.actualBoundingBoxRight;
  if (typeof right === "number" && Number.isFinite(right) && right > 0) {
    return Math.max(metrics.width, right);
  }
  return metrics.width;
}

function drawPage(
  ctx: CanvasRenderingContext2D,
  page: {
    sheet: ScriptTranslateSheet;
    fonts: Fonts;
    rows: MeasuredScriptLine[];
    page: number;
    total: number;
    showTitle: boolean;
  },
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  let y = MARGIN_TOP;
  if (page.showTitle) {
    ctx.font = page.fonts.title;
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const titleLines = wrapText((value) => textWidth(ctx, value), page.sheet.title, CONTENT_W);
    titleLines.forEach((line, index) => {
      ctx.fillText(line, PAGE_W / 2, y + 12 + index * 24);
    });
    y += Math.max(36, titleLines.length * 24 + 8);
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, y);
    ctx.lineTo(PAGE_W - MARGIN_X, y);
    ctx.stroke();
    y += 16;
  }

  ctx.textAlign = "left";
  for (const row of page.rows) {
    if (row.line.number.trim() && y > MARGIN_TOP + 8) {
      y += ITEM_GAP;
    }
    ctx.font = page.fonts.jp;
    ctx.fillStyle = INK;
    ctx.textBaseline = "top";
    row.japanese.forEach((line, index) => {
      ctx.fillText(line, MARGIN_X, y + index * JP_LINE);
    });
    y += row.japanese.length * JP_LINE;
    if (row.burmese.length) {
      y += 4;
      ctx.font = page.fonts.my;
      ctx.fillStyle = MY_INK;
      row.burmese.forEach((line, index) => {
        ctx.fillText(line, MARGIN_X + 18, y + index * MY_LINE);
      });
      y += row.burmese.length * MY_LINE;
    }
    y += GAP;
  }

  ctx.font = page.fonts.footer;
  ctx.fillStyle = MUTED;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(page.page), PAGE_W / 2, PAGE_H - 22);
  ctx.textAlign = "left";
}
