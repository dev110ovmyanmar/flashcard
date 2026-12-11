import {
  buildFlashcardSheet,
  ellipsize,
  flashcardPdfFilename,
  packBlockPages,
  wrapText,
  type FlashcardSheet,
  type SheetEntry,
} from "@/lib/flashcard-sheet";

const PAGE_W = 794;
const PAGE_H = 1123;
const SCALE = 2;
const MARGIN_X = 40;
const TABLE_W = PAGE_W - MARGIN_X * 2;
const CONTENT_BOTTOM = PAGE_H - 64;
const BODY = 13;
const LINE = 20;
const PAD_X = 8;
const PAD_Y = 5;
const INK = "#1a1a1a";

const JP_FALLBACK = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", sans-serif';
const MY_FALLBACK = '"Myanmar Text", "Noto Sans Myanmar", "Myanmar MN", sans-serif';

type MeasuredBlock =
  | { kind: "section"; height: number; lines: string[] }
  | { kind: "entry"; height: number; written: string[]; reading: string[]; meaning: string[] };

type Fonts = {
  title: string;
  running: string;
  bold: string;
  body: string;
  meaning: string;
  footer: string;
};

export async function downloadFlashcardPdf(deck: {
  name: string;
  cards: Array<{ kanji: string; reading: string; meaning: string }>;
}): Promise<void> {
  if (typeof document === "undefined") {
    throw new Error("PDF export runs in the browser.");
  }

  const sheet = buildFlashcardSheet(deck);
  if (sheet.blocks.length === 0) {
    throw new Error("This deck has no cards to export.");
  }

  const families = readFamilies();
  const fonts = makeFonts(families.jp, families.my);
  await loadFaces(families.jp, families.my, fonts, sheet);

  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * SCALE;
  canvas.height = PAGE_H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the PDF.");

  const cols = columnWidths();
  const measured = measureBlocks(ctx, sheet, fonts, cols);
  const firstTop = tableTop(ctx, sheet.title, false, fonts);
  const restTop = tableTop(ctx, sheet.title, true, fonts);
  const pages = packBlockPages(
    measured.map((block) => ({ kind: block.kind, height: block.height })),
    CONTENT_BOTTOM - firstTop,
    CONTENT_BOTTOM - restTop,
  );
  if (pages.length === 0) throw new Error("This deck has no cards to export.");

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  pdf.setProperties({ title: sheet.title, creator: "Sumi" });

  pages.forEach((indexes, pageIndex) => {
    drawPage(ctx, {
      title: sheet.title,
      fonts,
      cols,
      compact: pageIndex > 0,
      blocks: indexes.map((index) => measured[index]).filter((block): block is MeasuredBlock => Boolean(block)),
      page: pageIndex + 1,
      total: pages.length,
    });
    const image = canvas.toDataURL("image/png");
    if (pageIndex > 0) pdf.addPage();
    pdf.addImage(image, "PNG", 0, 0, 210, 297, undefined, "FAST");
  });

  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = flashcardPdfFilename(sheet.title);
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
  return {
    title: face(700, 24, jp, JP_FALLBACK),
    running: face(700, 15, jp, JP_FALLBACK),
    bold: face(700, BODY, jp, JP_FALLBACK),
    body: face(400, BODY, jp, JP_FALLBACK),
    meaning: face(400, BODY, my, MY_FALLBACK),
    footer: face(400, 11, jp, JP_FALLBACK),
  };
}

function familyList(family: string, fallback: string): string {
  return `${family ? `${family}, ` : ""}${fallback}`;
}

function face(weight: 400 | 700, size: number, family: string, fallback: string): string {
  return `${weight} ${size}px ${familyList(family, fallback)}`;
}

async function loadFaces(
  jp: string,
  my: string,
  fonts: Fonts,
  sheet: FlashcardSheet,
): Promise<void> {
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:fixed;left:-9999px;top:0;pointer-events:none;";
  const jpEl = document.createElement("div");
  jpEl.style.fontFamily = familyList(jp, JP_FALLBACK);
  jpEl.style.fontWeight = "700";
  jpEl.textContent = `漢字${sheet.title}含む生活`;
  const myEl = document.createElement("div");
  myEl.style.fontFamily = familyList(my, MY_FALLBACK);
  myEl.textContent = sheet.blocks
    .filter((block): block is { type: "entry"; entry: SheetEntry } => block.type === "entry")
    .map((block) => block.entry.meaning)
    .join("")
    .slice(0, 80) || "အတွေ့အကြုံ";
  probe.append(jpEl, myEl);
  document.body.append(probe);
  try {
    await Promise.all(
      [
        document.fonts.load(fonts.title, jpEl.textContent),
        document.fonts.load(fonts.bold, jpEl.textContent),
        document.fonts.load(fonts.body, jpEl.textContent),
        document.fonts.load(fonts.meaning, myEl.textContent),
        document.fonts.ready,
      ].map(
        (job) => Promise.resolve(job).catch(() => undefined),
      ),
    );
  } finally {
    probe.remove();
  }
}

function columnWidths(): [number, number, number] {
  const written = Math.round(TABLE_W * 0.36);
  const reading = Math.round(TABLE_W * 0.36);
  return [written, reading, TABLE_W - written - reading];
}

function measureBlocks(
  ctx: CanvasRenderingContext2D,
  sheet: FlashcardSheet,
  fonts: Fonts,
  cols: [number, number, number],
): MeasuredBlock[] {
  return sheet.blocks.map((block) => {
    if (block.type === "section") {
      const lines = wrapped(ctx, fonts.bold, block.label, TABLE_W - PAD_X * 2);
      return { kind: "section", height: rowHeight(lines.length), lines };
    }
    const written = wrapped(ctx, fonts.body, block.entry.written, cols[0] - PAD_X * 2);
    const reading = wrapped(ctx, fonts.body, block.entry.reading, cols[1] - PAD_X * 2);
    const meaning = wrapped(ctx, fonts.meaning, block.entry.meaning, cols[2] - PAD_X * 2);
    const lines = Math.max(written.length, reading.length, meaning.length, 1);
    return { kind: "entry", height: rowHeight(lines), written, reading, meaning };
  });
}

function wrapped(ctx: CanvasRenderingContext2D, font: string, text: string, width: number): string[] {
  ctx.font = font;
  return wrapText((value) => ctx.measureText(value).width, text, width);
}

function rowHeight(lines: number): number {
  return PAD_Y * 2 + Math.max(1, lines) * LINE;
}

function tableTop(ctx: CanvasRenderingContext2D, title: string, compact: boolean, fonts: Fonts): number {
  return chrome(ctx, title, compact, fonts).tableTop;
}

function chrome(ctx: CanvasRenderingContext2D, title: string, compact: boolean, fonts: Fonts) {
  const font = compact ? fonts.running : fonts.title;
  const lineH = compact ? 20 : 32;
  const start = compact ? 36 : 42;
  ctx.font = font;
  const measure = (value: string) => ctx.measureText(value).width;
  const titleLines = compact ? [ellipsize(measure, title, TABLE_W)] : wrapText(measure, title, TABLE_W);
  const rule = compact ? 2 : 4;
  const textBottom = start + titleLines.length * lineH;
  return {
    textY: start,
    lineH,
    font,
    titleLines,
    ruleY: textBottom + 8,
    rule,
    tableTop: textBottom + 8 + rule + 12,
  };
}

function drawPage(
  ctx: CanvasRenderingContext2D,
  page: {
    title: string;
    fonts: Fonts;
    cols: [number, number, number];
    compact: boolean;
    blocks: MeasuredBlock[];
    page: number;
    total: number;
  },
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const header = chrome(ctx, page.title, page.compact, page.fonts);
  const footerLabel = footerText(ctx, page.fonts.footer, page.title, page.page, page.total);

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.fillStyle = INK;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.font = header.font;
  ctx.fillStyle = INK;
  header.titleLines.forEach((line, index) => {
    ctx.fillText(line, MARGIN_X, header.textY + index * header.lineH);
  });
  ctx.fillStyle = "#111111";
  ctx.fillRect(MARGIN_X, header.ruleY, TABLE_W, header.rule);

  const rows: Array<{ kind: "section" | "entry"; y: number; h: number }> = [];
  let y = header.tableTop;
  for (const block of page.blocks) {
    rows.push({ kind: block.kind, y, h: block.height });
    const textY = y + PAD_Y;
    if (block.kind === "section") {
      drawLines(ctx, page.fonts.bold, block.lines, MARGIN_X + PAD_X, textY);
    } else {
      drawLines(ctx, page.fonts.body, block.written, MARGIN_X + PAD_X, textY);
      drawLines(ctx, page.fonts.body, block.reading, MARGIN_X + page.cols[0] + PAD_X, textY);
      drawLines(ctx, page.fonts.meaning, block.meaning, MARGIN_X + page.cols[0] + page.cols[1] + PAD_X, textY);
    }
    y += block.height;
  }

  strokeTable(ctx, header.tableTop, page.cols, rows);
  drawFooter(ctx, page.fonts.footer, footerLabel);
}

function drawLines(ctx: CanvasRenderingContext2D, font: string, lines: string[], x: number, y: number) {
  ctx.font = font;
  ctx.fillStyle = INK;
  lines.forEach((line, index) => {
    if (!line) return;
    ctx.fillText(line, x, y + index * LINE);
  });
}

function strokeTable(
  ctx: CanvasRenderingContext2D,
  top: number,
  cols: [number, number, number],
  rows: Array<{ kind: "section" | "entry"; y: number; h: number }>,
) {
  if (rows.length === 0) return;
  const bottom = rows[rows.length - 1]!.y + rows[rows.length - 1]!.h;
  const left = MARGIN_X;
  const right = MARGIN_X + TABLE_W;
  const x1 = left + cols[0];
  const x2 = x1 + cols[1];

  ctx.beginPath();
  ctx.strokeStyle = "#222222";
  ctx.lineWidth = 1;
  ctx.moveTo(left, top);
  ctx.lineTo(right, top);
  for (const row of rows) {
    const edge = row.y + row.h;
    ctx.moveTo(left, edge);
    ctx.lineTo(right, edge);
  }
  ctx.moveTo(left, top);
  ctx.lineTo(left, bottom);
  ctx.moveTo(right, top);
  ctx.lineTo(right, bottom);
  for (const row of rows) {
    if (row.kind !== "entry") continue;
    ctx.moveTo(x1, row.y);
    ctx.lineTo(x1, row.y + row.h);
    ctx.moveTo(x2, row.y);
    ctx.lineTo(x2, row.y + row.h);
  }
  ctx.stroke();

  ctx.beginPath();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#111111";
  for (const row of rows) {
    if (row.kind !== "section") continue;
    ctx.moveTo(left, row.y);
    ctx.lineTo(right, row.y);
  }
  ctx.stroke();
}

function footerText(ctx: CanvasRenderingContext2D, font: string, title: string, page: number, total: number): string {
  const suffix = total > 1 ? `  ·  ${page} / ${total}` : "";
  ctx.font = font;
  const measure = (value: string) => ctx.measureText(value).width;
  return `${ellipsize(measure, title, Math.max(40, TABLE_W - measure(suffix)))}${suffix}`;
}

function drawFooter(ctx: CanvasRenderingContext2D, font: string, label: string) {
  const ruleY = PAGE_H - 46;
  ctx.beginPath();
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 1;
  ctx.moveTo(MARGIN_X, ruleY);
  ctx.lineTo(MARGIN_X + TABLE_W, ruleY);
  ctx.stroke();
  ctx.font = font;
  ctx.fillStyle = "#222222";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(label, PAGE_W / 2, ruleY + 8);
  ctx.textAlign = "left";
}
