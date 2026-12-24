/**
 * Visible kanji components from Japanese IDS splits.
 * Gemini may name the parts in Burmese, but it does not choose the split.
 */

import components from "@/lib/kanji-components.json";
import { hanCharactersInWord } from "@/lib/kanji-char";
import { KANJI_GLOSS } from "@/lib/kanji-gloss";
import type { KanjiRadical } from "@/src/constants/kanjiMnemonicPrompt";

const COMPONENT_MAP = components as Record<string, string[]>;

const VARIANT_GROUPS = [
  ["人", "亻", "𠆢"],
  ["刀", "刂"],
  ["水", "氵", "氺"],
  ["手", "扌"],
  ["心", "忄", "⺗"],
  ["犬", "犭"],
  ["示", "礻"],
  ["衣", "衤"],
  ["肉", "⺼"],
  ["艸", "艹", "䒑"],
  ["言", "訁"],
  ["食", "飠", "𩙿"],
  ["金", "釒"],
  ["糸", "糹"],
  ["火", "灬"],
  ["辵", "辶", "⻌"],
  ["邑", "阝"],
  ["阜", "阝"],
] as const;

const RADICAL_MEANINGS: Record<string, string> = {
  "亻": "လူ",
  "人": "လူ",
  "𠆢": "လူ",
  "刂": "ဓား",
  "刀": "ဓား",
  "氵": "ရေ",
  "水": "ရေ",
  "扌": "လက်",
  "手": "လက်",
  "忄": "စိတ်",
  "心": "နှလုံး / စိတ်",
  "犭": "ခွေး",
  "礻": "ဘုရား / ယဇ်",
  "衤": "အဝတ်",
  "艹": "မြက်",
  "訁": "စကား",
  "言": "စကား",
  "飠": "အစားအသောက်",
  "釒": "သတ္တု",
  "糹": "ချည်",
  "灬": "မီး",
  "⻌": "လမ်းလျှောက်",
  "辶": "လမ်းလျှောက်",
  "阝": "တောင် / မြို့",
  "日": "နေ",
  "月": "လ",
  "木": "သစ်ပင်",
  "火": "မီး",
  "土": "မြေ",
  "金": "ရွှေ / သတ္တု",
  "目": "မျက်လုံး",
  "耳": "နား",
  "口": "ပါးစပ်",
  "貝": "ငွေကြေး",
  "門": "တံခါး",
  "雨": "မိုး",
  "馬": "မြင်း",
  "力": "အား",
  "斤": "ပုဆိန်",
  "罒": "ပိုက်ကွန်",
  "冖": "အဖုံး",
  "宀": "အိမ်ခေါင်မိုး",
  "儿": "ခြေထောက်",
  "士": "ပညာရှိ",
  "乚": "ကွေးသောမျဉ်း",
  "害": "အန္တရာယ်",
  "憂": "စိုးရိမ်",
  "動": "လှုပ်ရှား",
  "任": "တာဝန်",
  "曽": "အရင်",
  "吾": "ငါ",
  "亲": "မိဘ",
  "羽": "တောင်ပံ",
  "白": "အဖြူ",
  "竹": "ဝါး",
  "穴": "တွင်း",
  "工": "အလုပ်",
  "立": "ရပ်",
  "米": "ဆန်",
  "女": "မိန်းမ",
  "攵": "ရိုက်",
  "弓": "လေး",
  "厶": "ကိုယ်ပိုင်",
  "虫": "ပိုး",
  "⺍": "သေးငယ်သောအမှတ်",
  "子": "ကလေး",
  "丬": "ဘယ်ဘက်ခြမ်း",
  "匕": "ဇွန်း",
  "电": "လျှပ်စစ်",
  "云": "တိမ်",
  "隹": "ငှက်",
  "寺": "ဘုရားကျောင်း",
  "交": "ဆုံတွေ့",
  "舌": "လျှာ",
  "良": "ကောင်း",
  "欠": "လိုအပ်",
  "尺": "အတိုင်းအတာ",
  "重": "လေး",
};

function variantsOf(symbol: string): Set<string> {
  const group = VARIANT_GROUPS.find((items) => (items as readonly string[]).includes(symbol));
  return new Set(group ?? [symbol]);
}

export function getKanjiComponents(kanji: string): string[] {
  const parts = COMPONENT_MAP[kanji];
  if (!parts || parts.length === 0) return [kanji];
  return parts;
}

export function pinnedRadicalMeaning(symbol: string): string | null {
  return RADICAL_MEANINGS[symbol] ?? null;
}

export function fallbackRadicalMeaning(symbol: string): string {
  if (RADICAL_MEANINGS[symbol]) return RADICAL_MEANINGS[symbol];
  const gloss = KANJI_GLOSS[symbol]?.meaning?.split("/")[0]?.trim();
  return gloss || "အစိတ်အပိုင်း";
}

/** Keep the IDS symbols. Borrow a Burmese gloss only from the matching part. */
export function pinKanjiRadicals(kanji: string, radicals: KanjiRadical[]): KanjiRadical[] {
  const symbols = getKanjiComponents(kanji);
  return symbols.map((symbol) => {
    const aliases = variantsOf(symbol);
    const matched = radicals.find((radical) => aliases.has(radical.symbol));
    return {
      symbol,
      meaningBurmese:
        RADICAL_MEANINGS[symbol] || matched?.meaningBurmese?.trim() || fallbackRadicalMeaning(symbol),
    };
  });
}

/** One kanji keeps its visible parts. A compound keeps each kanji in the word. */
export function pinMnemonicRadicals(word: string, radicals: KanjiRadical[]): KanjiRadical[] {
  const hans = hanCharactersInWord(word);
  if (hans.length <= 1) return pinKanjiRadicals(hans[0] ?? word, radicals);
  return hans.map((symbol) => {
    const matched = radicals.find((radical) => radical.symbol === symbol);
    return {
      symbol,
      meaningBurmese: matched?.meaningBurmese?.trim() || fallbackRadicalMeaning(symbol),
    };
  });
}
