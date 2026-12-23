/**
 * Build lib/kanji-components.json from BabelStone IDS.TXT.
 * Usage: node scripts/build-kanji-components.mjs /path/to/IDS.TXT
 *
 * IDS sequences are facts (BabelStone IDS.TXT note 2) and may be reused freely.
 * The output keeps first-level visible parts a Japanese learner can recognize.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/build-kanji-components.mjs /path/to/IDS.TXT");
  process.exit(1);
}

const BINARY = new Set(["⿰", "⿱", "⿴", "⿵", "⿶", "⿷", "⿸", "⿹", "⿺", "⿻", "㇯"]);
const TERNARY = new Set(["⿲", "⿳"]);
const UNARY = new Set(["⿾", "⿿"]);
const OPS = new Set([...BINARY, ...TERNARY, ...UNARY]);
const MAX_PARTS = 6;

const RADICALS = new Set(
  [..."亻刂氵氺扌忄⺗犭礻衤⺼⺝艹䒑訁飠釒糹灬辶⻌阝冖宀儿士乚罒⺆⺊亠冂凵勹匸卩厶夂夊尢尸屮巛工己巾干幺广廴廾弋弓彐彡彳⺍丷丬爿气耂癶ヨ⺕⺈𠆢⻏⻖"],
);

const KANGXI = new Set(
  [..."一丨丶丿乙亅二亠人儿入八冂冖冫几凵刀力勹匕匚匸十卜卩厂厶又口囗土士夂夊夕大女子宀寸小尢尸屮山巛工己巾干幺广廴廾弋弓彐彡彳心戈戶户手支攴文斗斤方无日曰月木欠止歹殳毋比毛氏气水火爪父爻爿片牙牛犬玄玉瓜瓦甘生用田疋疒癶白皮皿目矛矢石示禸禾穴立竹米糸缶网羊羽老而耒耳聿肉臣自至臼舌舛舟艮色艸虍虫血行衣襾見角言谷豆豕豸貝赤走足身車辛辰辵邑酉釆里金長門阜隶隹雨青非面革韋韭音頁風飛食首香馬骨高髟鬥鬯鬲鬼魚鳥鹵鹿麥麻黃黍黑黹黽鼎鼓鼠鼻齊齒龍龜龠川"],
);

const SIMPLE = new Set([
  ...[...KANGXI].filter((ch) => !"見食青音香高".includes(ch)),
  "五",
  "年",
]);
const EXPAND_ALWAYS = new Set([..."亲娄圣翟㐄"]);
const KEEP_RARE = new Set([..."𠂒𠂉𠂇㑒𠃊𠫔⺌⺶"]);

const VARIANT = {
  "𤣩": "王",
  "𥫗": "竹",
  "⺮": "竹",
  "⺝": "月",
  "⺼": "月",
  "朩": "木",
  "每": "毎",
  "靑": "青",
  "⻌": "辶",
  "⻍": "辶",
  "𭕄": "⺍",
  "䒑": "丷",
  "𢆉": "丷",
  "䖝": "虫",
  "㐅": "乂",
  "𰀁": "十",
  "⺕": "ヨ",
  "𫜹": "ヨ",
  "𦘒": "聿",
  "肀": "聿",
};

const NUMBERED_FALLBACK = { 45: "丬" };

const here = dirname(fileURLToPath(import.meta.url));
const JOUYOU = new Set([...readFileSync(resolve(here, "jouyou-kanji.txt"), "utf8").replace(/\s+/g, "")]);

const text = readFileSync(source, "utf8").replace(/^\uFEFF/, "");
const numbered = new Map();
for (const line of text.split(/\r?\n/)) {
  const match = line.match(/^# \{(\d+)\}.*? (？|[⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻㇯⿾⿿].*|[^\s？]+)\s*$/u);
  if (!match) continue;
  const fragment = match[2]?.trim();
  if (fragment) numbered.set(match[1], fragment);
}

function tokenize(ids) {
  const chars = [...ids.replace(/^〾/, "")];
  const tokens = [];
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] === "{") {
      let raw = "";
      i += 1;
      while (i < chars.length && chars[i] !== "}") {
        raw += chars[i];
        i += 1;
      }
      tokens.push(`{${raw}}`);
      continue;
    }
    tokens.push(chars[i]);
  }
  return tokens;
}

function parseIds(tokens, index = 0) {
  const token = tokens[index];
  if (!token) return [null, index];
  if (OPS.has(token)) {
    const arity = TERNARY.has(token) ? 3 : UNARY.has(token) ? 1 : 2;
    const kids = [];
    let next = index + 1;
    for (let n = 0; n < arity; n += 1) {
      const [kid, after] = parseIds(tokens, next);
      if (!kid) return [null, after];
      kids.push(kid);
      next = after;
    }
    return [{ kind: "op", op: token, kids }, next];
  }
  if (token.startsWith("{")) {
    const key = token.slice(1, -1);
    const fragment = numbered.get(key);
    if ((!fragment || fragment === "？") && NUMBERED_FALLBACK[key]) {
      return [{ kind: "char", value: NUMBERED_FALLBACK[key] }, index + 1];
    }
    if (!fragment || fragment === "？") return [{ kind: "char", value: "" }, index + 1];
    const [node] = parseIds(tokenize(fragment), 0);
    return [node ?? { kind: "char", value: "" }, index + 1];
  }
  return [{ kind: "char", value: token }, index + 1];
}

function serialize(node) {
  if (!node) return "";
  if (node.kind === "char") return node.value ?? "";
  return `${node.op}${node.kids.map(serialize).join("")}`;
}

function isStroke(ch) {
  if (!ch) return true;
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x31c0 && code <= 0x31ef) ||
    (code >= 0x2ff0 && code <= 0x2fff) ||
    ch === "？" ||
    ch === "〾"
  );
}

function isBmpKanji(ch) {
  const code = ch.codePointAt(0) ?? 0;
  return code >= 0x4e00 && code <= 0x9fff;
}

function normalize(ch) {
  return VARIANT[ch] ?? ch;
}

function isLearnerPart(ch) {
  if (!ch || EXPAND_ALWAYS.has(ch) || isStroke(ch)) return false;
  return JOUYOU.has(ch) || RADICALS.has(ch) || KANGXI.has(ch) || isBmpKanji(ch);
}

function rankChar(ch, tags) {
  let score = 0;
  if (isLearnerPart(ch)) score += 50;
  if (isBmpKanji(ch)) score += 20;
  const code = ch.codePointAt(0) ?? 0;
  if (code >= 0x3400 && code <= 0x4dbf) score += 5;
  if (tags.includes("J")) score += 3;
  if (RADICALS.has(ch) || KANGXI.has(ch)) score += 8;
  return score;
}

const entries = new Map();
for (const line of text.split(/\r?\n/)) {
  if (!line.startsWith("U+")) continue;
  const kanji = line.split(/\s+/)[1];
  if (!kanji || [...kanji].length !== 1) continue;
  const seqs = [...line.matchAll(/\^([^$]+)\$\(([^)]*)\)/g)];
  const parsed = [];
  for (const match of seqs) {
    const [tree] = parseIds(tokenize(match[1]), 0);
    if (tree) parsed.push({ ids: match[1], tags: match[2], tree });
  }
  if (parsed.length > 0) entries.set(kanji, parsed);
}

const reverse = new Map();
for (const [kanji, seqs] of entries) {
  for (const seq of seqs) {
    const key = serialize(seq.tree);
    if (!key || key === kanji) continue;
    const score = rankChar(kanji, seq.tags);
    const prev = reverse.get(key);
    if (!prev || score > prev.score) reverse.set(key, { score, kanji });
  }
}

function lookupNode(node, kanji) {
  const hit = reverse.get(serialize(node));
  if (!hit || hit.kanji === kanji) return null;
  if (isBmpKanji(hit.kanji) || RADICALS.has(hit.kanji) || KANGXI.has(hit.kanji)) return hit.kanji;
  return null;
}

function nodeToParts(node, kanji, depth = 0) {
  if (!node) return [];
  if (node.kind === "char") return node.value ? [node.value] : [];
  if (depth > 0) {
    const found = lookupNode(node, kanji);
    if (found) return [found];
  }
  const parts = [];
  for (const kid of node.kids) {
    if (kid.kind === "char") {
      if (kid.value) parts.push(kid.value);
      continue;
    }
    const found = lookupNode(kid, kanji);
    if (found) parts.push(found);
    else parts.push(...nodeToParts(kid, kanji, depth + 1));
  }
  return parts;
}

function scoreParts(parts, tags, kanji) {
  if (parts.length === 0) return -999;
  if (parts.length === 1 && parts[0] === kanji) return -50;
  const n = parts.length;
  let score = tags.includes("J") ? 1 : 0;
  if (n === 2) score += 40;
  else if (n === 3) score += 22;
  else if (n === 4) score += 2;
  else if (n === 1) score -= 10;
  else score -= 20;
  score -= Math.max(0, n - 2) * 10;
  for (const part of parts) {
    if (part === kanji) score -= 25;
    else if (isStroke(part)) score -= 30;
    else if (JOUYOU.has(part) || RADICALS.has(part) || KANGXI.has(part)) score += 18;
    else if (isBmpKanji(part)) score += 5;
    else score -= 16;
  }
  if (!parts.some((part) => JOUYOU.has(part) || KANGXI.has(part) || RADICALS.has(part))) {
    score -= 30;
  }
  return score;
}

function bestRawParts(kanji) {
  const seqs = entries.get(kanji);
  if (!seqs) return [kanji];
  let best = null;
  let bestScore = -1e9;
  for (const seq of seqs) {
    const parts = nodeToParts(seq.tree, kanji, 0).map(normalize).filter(Boolean);
    let score = scoreParts(parts, seq.tags, kanji);
    if (seq.tags === "X") score -= 20;
    if (score > bestScore) {
      bestScore = score;
      best = parts;
    }
  }
  return best ?? [kanji];
}

function expandParts(kanji, parts, depth = 0) {
  if (depth > 3) return parts;
  const out = [];
  for (const raw of parts) {
    const part = normalize(raw);
    if (!part || part === kanji || isStroke(part)) continue;
    if ((isLearnerPart(part) || KEEP_RARE.has(part)) && !EXPAND_ALWAYS.has(part)) {
      out.push(part);
      continue;
    }
    const sub = bestRawParts(part)
      .map(normalize)
      .filter((item) => item && item !== part);
    const usable = sub.filter((item) => !isStroke(item));
    const clean =
      usable.length >= 2 &&
      usable.length <= 3 &&
      usable.length === sub.length &&
      usable.every((item) => isLearnerPart(item)) &&
      !usable.includes("一");
    if (clean) {
      out.push(...expandParts(kanji, usable, depth + 1));
    } else if (usable.length === 1 && isLearnerPart(usable[0]) && usable[0] !== "一") {
      out.push(usable[0]);
    } else {
      out.push(part);
    }
  }
  return out.slice(0, MAX_PARTS);
}

function componentsOf(kanji) {
  if (SIMPLE.has(kanji)) return [kanji];
  let parts = expandParts(kanji, bestRawParts(kanji)).filter(
    (part) => part && part !== kanji && !isStroke(part),
  );
  if (parts.includes("冫") && parts.includes("丶")) {
    parts = parts.filter((part) => part !== "丶");
  }
  if (parts.length === 0) return [kanji];
  if (parts.length === 1 && parts[0] === kanji) return [kanji];
  return parts;
}

const out = {};
for (const kanji of entries.keys()) {
  const code = kanji.codePointAt(0) ?? 0;
  const inBmp = code >= 0x4e00 && code <= 0x9fff;
  const inExtA = code >= 0x3400 && code <= 0x4dbf;
  if (!inBmp && !inExtA) continue;
  const parts = componentsOf(kanji);
  if (parts.length === 0) continue;
  if (parts.length === 1 && parts[0] === kanji) continue;
  out[kanji] = parts;
}

const dest = resolve("lib/kanji-components.json");
writeFileSync(dest, `${JSON.stringify(out)}\n`);
console.log(`wrote ${Object.keys(out).length} kanji to ${dest}`);
for (const kanji of [
  "働", "賃", "割", "増", "優", "語", "休", "明", "新", "売", "電", "駅", "食", "飲", "見",
  "習", "数", "学", "車", "北", "日", "楽", "帰", "理", "答", "空", "強", "曜", "時", "校",
]) {
  console.log(kanji, (out[kanji] ?? ["(self)"]).join(" + "));
}
