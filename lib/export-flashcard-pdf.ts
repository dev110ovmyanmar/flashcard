import {
  buildFlashcardSheet,
  flashcardPdfFilename,
  packBlockPages,
  wrapText,
  type SheetEntry,
} from "@/lib/flashcard-sheet";

const PAGE_W = 794;
const PAGE_H = 1123;
const SCALE = 2;
const MARGIN_X = 32;
const MARGIN_TOP = 28;
const TABLE_W = PAGE_W - MARGIN_X * 2;
const CONTENT_BOTTOM = PAGE_H - 36;

const TITLE_SIZE = 26;
const HEADER_SIZE = 22;
const BODY = 24;
const LINE = 42;
const TITLE_LINE = 36;
const PAD_X = 10;
const PAD_Y = 10;
const HEADER_H = 52;

const TITLE_BLUE = "#2e76ba";
const HEADER_BLUE = "#9bc1e6";
const INK = "#111111";
const GRID = "#1a1a1a";
const PAPER = "#ffffff";

const JP_FALLBACK = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP"';
const MY_FALLBACK = '"Myanmar Text", "Noto Sans Myanmar", "Myanmar MN"';

const HEADERS = ["No", "ひらがな", "漢字", "ミャンマー語"] as const;

type MeasuredRow = {
  height: number;
  no: string;
  reading: string[];
  written: string[];
  meaning: string[];
};

type Fonts = {
  title: string;
  header: string;
  body: string;
  meaning: string;
  footer: string;
};

type Columns = [number, number, number, number];

export type FlashcardPdfCard = {
  kanji: string;
  reading: string;
  meaning: string;
};

export type FlashcardPdfSection = {
  title: string;
  cards: FlashcardPdfCard[];
};

export async function downloadFlashcardPdf(deck: {
  name: string;
  cards: FlashcardPdfCard[];
}): Promise<void> {
  await downloadFlashcardSectionsPdf({
    name: deck.name,
    sections: [{ title: deck.name, cards: deck.cards }],
  });
}

export async function downloadFlashcardSectionsPdf(book: {
  name: string;
  sections: FlashcardPdfSection[];
}): Promise<void> {
  if (typeof document === "undefined") {
    throw new Error("PDF export runs in the browser.");
  }

  const sections = book.sections
    .map((section) => {
      const sheet = buildFlashcardSheet({ name: section.title, cards: section.cards });
      const entries = sheet.blocks.filter((block): block is { type: "entry"; entry: SheetEntry } => block.type === "entry");
      return { title: sheet.title, entries };
    })
    .filter((section) => section.entries.length > 0);
  if (sections.length === 0) {
    throw new Error("This deck has no cards to export.");
  }

  const families = readFamilies();
  const fonts = makeFonts(families.jp, families.my);
  await loadFaces(
    families.jp,
    families.my,
    fonts,
    sections.map((section) => section.title),
    sections.flatMap((section) => section.entries.map((block) => block.entry.meaning)),
  );

  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * SCALE;
  canvas.height = PAGE_H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the PDF.");

  const rowCount = Math.max(...sections.map((section) => section.entries.length), 1);
  const cols = columnWidths(ctx, fonts, rowCount);
  const drawn: Array<{ title: string; rows: MeasuredRow[] }> = [];

  for (const section of sections) {
    const measured = measureRows(ctx, fonts, cols, section.entries);
    const top = tableTop(ctx, section.title, fonts);
    const pages = packBlockPages(
      measured.map((row) => ({ kind: "entry" as const, height: row.height })),
      CONTENT_BOTTOM - top,
      CONTENT_BOTTOM - top,
    );
    for (const indexes of pages) {
      drawn.push({
        title: section.title,
        rows: indexes.map((index) => measured[index]).filter((row): row is MeasuredRow => Boolean(row)),
      });
    }
  }
  if (drawn.length === 0) throw new Error("This deck has no cards to export.");

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const bookTitle = book.name.trim() || sections[0]?.title || "Flashcards";
  pdf.setProperties({ title: bookTitle, creator: "Sumi" });

  drawn.forEach((page, pageIndex) => {
    drawPage(ctx, {
      title: page.title,
      fonts,
      cols,
      rows: page.rows,
      page: pageIndex + 1,
      total: drawn.length,
    });
    const image = canvas.toDataURL("image/png");
    if (pageIndex > 0) pdf.addPage();
    pdf.addImage(image, "PNG", 0, 0, 210, 297, undefined, "FAST");
  });

  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = flashcardPdfFilename(bookTitle);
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
    header: face(700, HEADER_SIZE, both),
    body: face(400, BODY, jpStack),
    meaning: face(400, BODY, myStack),
    footer: face(400, 13, jpStack),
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

async function loadFaces(
  jp: string,
  my: string,
  fonts: Fonts,
  titles: string[],
  meanings: string[],
): Promise<void> {
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:fixed;left:-9999px;top:0;pointer-events:none;";
  const jpEl = document.createElement("div");
  jpEl.style.fontFamily = stack(jp, JP_FALLBACK);
  jpEl.style.fontWeight = "700";
  jpEl.textContent = `漢字ひらがな${titles.join("")}含む生活`;
  const myEl = document.createElement("div");
  myEl.style.fontFamily = stack(my, MY_FALLBACK);
  myEl.textContent = meanings.join("").slice(0, 80) || "အတွေ့အကြုံ";
  probe.append(jpEl, myEl);
  document.body.append(probe);
  try {
    await Promise.all(
      [
        document.fonts.load(fonts.title, jpEl.textContent),
        document.fonts.load(fonts.header, `${jpEl.textContent}ミャンマー語`),
        document.fonts.load(fonts.body, jpEl.textContent),
        document.fonts.load(fonts.meaning, myEl.textContent),
        document.fonts.ready,
      ].map((job) => Promise.resolve(job).catch(() => undefined)),
    );
  } finally {
    probe.remove();
  }
}

function columnWidths(ctx: CanvasRenderingContext2D, fonts: Fonts, rowCount: number): Columns {
  ctx.font = fonts.header;
  const headerNo = ctx.measureText("No").width;
  ctx.font = fonts.body;
  const widestNo = ctx.measureText(String(Math.max(rowCount, 1))).width;
  const no = Math.ceil(Math.max(headerNo, widestNo) + PAD_X * 2 + 6);
  const rest = TABLE_W - no;
  const reading = Math.round(rest * 0.33);
  const written = Math.round(rest * 0.24);
  return [no, reading, written, rest - reading - written];
}

function measureRows(
  ctx: CanvasRenderingContext2D,
  fonts: Fonts,
  cols: Columns,
  entries: Array<{ type: "entry"; entry: SheetEntry }>,
): MeasuredRow[] {
  return entries.map((block, index) => {
    const reading = wrapped(ctx, fonts.body, block.entry.reading, cols[1] - PAD_X * 2);
    const written = wrapped(ctx, fonts.body, block.entry.written, cols[2] - PAD_X * 2);
    const meaning = wrapped(ctx, fonts.meaning, block.entry.meaning, cols[3] - PAD_X * 2);
    const lines = Math.max(reading.length, written.length, meaning.length, 1);
    return {
      height: PAD_Y * 2 + lines * LINE,
      no: String(index + 1),
      reading,
      written,
      meaning,
    };
  });
}

function wrapTitle(measure: (text: string) => number, text: string, maxWidth: number): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [""];
  if (measure(normalized) <= maxWidth) return [normalized];

  const lines: string[] = [];
  let line = "";
  for (const word of normalized.split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      if (measure(word) > maxWidth) {
        const broken = wrapText(measure, word, maxWidth);
        lines.push(...broken.slice(0, -1));
        line = broken[broken.length - 1] ?? "";
      } else {
        line = word;
      }
      continue;
    }
    line = candidate;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function wrapped(ctx: CanvasRenderingContext2D, font: string, text: string, width: number): string[] {
  ctx.font = font;
  return wrapText((value) => textWidth(ctx, value), text, width);
}

function textWidth(ctx: CanvasRenderingContext2D, value: string): number {
  const metrics = ctx.measureText(value);
  const right = metrics.actualBoundingBoxRight;
  if (typeof right === "number" && Number.isFinite(right) && right > 0) {
    return Math.max(metrics.width, right);
  }
  return metrics.width;
}

function tableTop(ctx: CanvasRenderingContext2D, title: string, fonts: Fonts): number {
  return layoutFor(ctx, title, fonts).rowsY;
}

function layoutFor(ctx: CanvasRenderingContext2D, title: string, fonts: Fonts) {
  ctx.font = fonts.title;
  const measure = (value: string) => ctx.measureText(value).width;
  const titleLines = wrapTitle(measure, title, TABLE_W - PAD_X * 2);
  const titleH = Math.max(56, titleLines.length * TITLE_LINE + 20);
  const titleY = MARGIN_TOP;
  const headerY = titleY + titleH;
  return {
    titleY,
    titleH,
    titleLines,
    headerY,
    rowsY: headerY + HEADER_H,
  };
}

function drawPage(
  ctx: CanvasRenderingContext2D,
  page: {
    title: string;
    fonts: Fonts;
    cols: Columns;
    rows: MeasuredRow[];
    page: number;
    total: number;
  },
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const layout = layoutFor(ctx, page.title, page.fonts);

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  ctx.fillStyle = TITLE_BLUE;
  ctx.fillRect(MARGIN_X, layout.titleY, TABLE_W, layout.titleH);
  ctx.fillStyle = PAPER;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = page.fonts.title;
  const titleMid = layout.titleY + layout.titleH / 2;
  const titleShift = ((layout.titleLines.length - 1) * TITLE_LINE) / 2;
  layout.titleLines.forEach((line, index) => {
    ctx.fillText(line, PAGE_W / 2, titleMid - titleShift + index * TITLE_LINE);
  });

  ctx.fillStyle = HEADER_BLUE;
  ctx.fillRect(MARGIN_X, layout.headerY, TABLE_W, HEADER_H);
  ctx.font = page.fonts.header;
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  HEADERS.forEach((label, index) => {
    const x = columnX(page.cols, index);
    clipText(ctx, x, layout.headerY, page.cols[index], HEADER_H, () => {
      ctx.fillText(label, x + PAD_X, layout.headerY + HEADER_H / 2);
    });
  });

  let y = layout.rowsY;
  for (const row of page.rows) {
    clipText(ctx, columnX(page.cols, 0), y, page.cols[0], row.height, () => {
      drawLines(ctx, page.fonts.body, [row.no], columnX(page.cols, 0) + PAD_X, rowTextY(y, row.height, 1));
    });
    clipText(ctx, columnX(page.cols, 1), y, page.cols[1], row.height, () => {
      drawLines(ctx, page.fonts.body, row.reading, columnX(page.cols, 1) + PAD_X, rowTextY(y, row.height, row.reading.length));
    });
    clipText(ctx, columnX(page.cols, 2), y, page.cols[2], row.height, () => {
      drawLines(ctx, page.fonts.body, row.written, columnX(page.cols, 2) + PAD_X, rowTextY(y, row.height, row.written.length));
    });
    clipText(ctx, columnX(page.cols, 3), y, page.cols[3], row.height, () => {
      drawLines(ctx, page.fonts.meaning, row.meaning, columnX(page.cols, 3) + PAD_X, rowTextY(y, row.height, row.meaning.length));
    });
    y += row.height;
  }

  strokeTable(ctx, layout.titleY, layout.headerY, layout.rowsY, page.cols, page.rows);
  if (page.total > 1) drawFooter(ctx, page.fonts.footer, `${page.page} / ${page.total}`);
}

function columnX(cols: Columns, index: number): number {
  let x = MARGIN_X;
  for (let i = 0; i < index; i += 1) x += cols[i];
  return x;
}

function rowTextY(rowY: number, rowH: number, lines: number): number {
  const count = Math.max(1, lines);
  const block = count * LINE;
  const top = rowY + Math.max(PAD_Y, (rowH - block) / 2);
  return top + LINE / 2;
}

function clipText(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  draw: () => void,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 2, y + 1, Math.max(0, w - 4), Math.max(0, h - 2));
  ctx.clip();
  draw();
  ctx.restore();
}

function drawLines(ctx: CanvasRenderingContext2D, font: string, lines: string[], x: number, y: number) {
  ctx.font = font;
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  lines.forEach((line, index) => {
    if (!line) return;
    ctx.fillText(line, x, y + index * LINE);
  });
}

function strokeTable(
  ctx: CanvasRenderingContext2D,
  titleY: number,
  headerY: number,
  rowsY: number,
  cols: Columns,
  rows: MeasuredRow[],
) {
  const bottom = rows.reduce((y, row) => y + row.height, rowsY);
  const left = MARGIN_X;
  const right = MARGIN_X + TABLE_W;

  ctx.beginPath();
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 1.25;
  ctx.moveTo(left, titleY);
  ctx.lineTo(right, titleY);
  ctx.moveTo(left, headerY);
  ctx.lineTo(right, headerY);
  ctx.moveTo(left, rowsY);
  ctx.lineTo(right, rowsY);
  let y = rowsY;
  for (const row of rows) {
    y += row.height;
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.moveTo(left, titleY);
  ctx.lineTo(left, bottom);
  ctx.moveTo(right, titleY);
  ctx.lineTo(right, bottom);
  let x = left;
  for (let index = 0; index < cols.length - 1; index += 1) {
    x += cols[index];
    ctx.moveTo(x, headerY);
    ctx.lineTo(x, bottom);
  }
  ctx.stroke();
}

function drawFooter(ctx: CanvasRenderingContext2D, font: string, label: string) {
  ctx.font = font;
  ctx.fillStyle = "#444444";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, PAGE_W / 2, PAGE_H - 18);
  ctx.textAlign = "left";
}
