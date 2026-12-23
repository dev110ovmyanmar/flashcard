/**
 * Saved kanji radical mnemonics.
 * Survives reloads so a generated card can be reopened without another Gemini call.
 */

import type { KanjiMnemonicResponse, KanjiRadical } from "@/src/constants/kanjiMnemonicPrompt";
import { extractSingleKanji } from "@/lib/kanji-char";

export const KANJI_MNEMONIC_STORAGE_KEY = "sumi.kanji-mnemonic.v4";
const LEGACY_STORAGE_KEYS = [
  "sumi.kanji-mnemonic.v1",
  "sumi.kanji-mnemonic.v2",
  "sumi.kanji-mnemonic.v3",
] as const;
const MAX_ITEMS = 40;
const EMPTY_LIST: KanjiMnemonicResponse[] = [];
const listeners = new Set<() => void>();
let snapshot: KanjiMnemonicResponse[] = EMPTY_LIST;
let snapshotRaw = "";

type StoredItem = KanjiMnemonicResponse & { savedAt: number };

type StoreEnvelope = {
  v: 1;
  items: StoredItem[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asRadical(value: unknown): KanjiRadical | null {
  if (!isRecord(value)) return null;
  if (typeof value.symbol !== "string" || typeof value.meaningBurmese !== "string") return null;
  const symbol = value.symbol.trim();
  const meaningBurmese = value.meaningBurmese.trim();
  if (!symbol || !meaningBurmese) return null;
  return { symbol, meaningBurmese };
}

export function isKanjiMnemonicResponse(value: unknown): value is KanjiMnemonicResponse {
  if (!isRecord(value)) return false;
  if (typeof value.kanji !== "string" || !extractSingleKanji(value.kanji)) return false;
  if (typeof value.jlptLevel !== "string") return false;
  if (typeof value.meaningBurmese !== "string" || !value.meaningBurmese.trim()) return false;
  if (typeof value.storyBurmese !== "string" || !value.storyBurmese.trim()) return false;
  if (!Array.isArray(value.radicals) || value.radicals.length === 0) return false;
  return value.radicals.every((item) => asRadical(item) !== null);
}

function sanitizeItem(value: unknown): StoredItem | null {
  if (!isRecord(value)) return null;
  const savedAt = typeof value.savedAt === "number" ? value.savedAt : Date.now();
  if (!isKanjiMnemonicResponse(value)) return null;
  return {
    kanji: value.kanji,
    jlptLevel: value.jlptLevel,
    meaningBurmese: value.meaningBurmese,
    radicals: value.radicals.map((item) => asRadical(item)!),
    storyBurmese: value.storyBurmese,
    savedAt,
  };
}

function dropLegacyStore() {
  try {
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function readStore(): StoreEnvelope {
  if (typeof window === "undefined") return { v: 1, items: [] };
  try {
    dropLegacyStore();
    const raw = localStorage.getItem(KANJI_MNEMONIC_STORAGE_KEY);
    if (!raw) return { v: 1, items: [] };
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || parsed.v !== 1 || !Array.isArray(parsed.items)) return { v: 1, items: [] };
    const items = parsed.items
      .map((item) => sanitizeItem(item))
      .filter((item): item is StoredItem => item !== null)
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_ITEMS);
    return { v: 1, items };
  } catch {
    return { v: 1, items: [] };
  }
}

function writeStore(items: StoredItem[]) {
  if (typeof window === "undefined") return;
  const envelope: StoreEnvelope = { v: 1, items: items.slice(0, MAX_ITEMS) };
  localStorage.setItem(KANJI_MNEMONIC_STORAGE_KEY, JSON.stringify(envelope));
  snapshotRaw = "";
  emit();
}

function emit() {
  for (const listener of listeners) listener();
}

export function subscribeKanjiMnemonicStore(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getKanjiMnemonicSnapshot(): KanjiMnemonicResponse[] {
  if (typeof window === "undefined") return EMPTY_LIST;
  try {
    const raw = localStorage.getItem(KANJI_MNEMONIC_STORAGE_KEY) ?? "";
    if (raw === snapshotRaw) return snapshot;
    snapshotRaw = raw;
    snapshot = listSavedKanjiMnemonics();
    return snapshot;
  } catch {
    return EMPTY_LIST;
  }
}

export function getKanjiMnemonicServerSnapshot(): KanjiMnemonicResponse[] {
  return EMPTY_LIST;
}

export function getSavedKanjiMnemonic(kanji: string): KanjiMnemonicResponse | null {
  const key = extractSingleKanji(kanji);
  if (!key) return null;
  const found = readStore().items.find((item) => item.kanji === key);
  if (!found) return null;
  return {
    kanji: found.kanji,
    jlptLevel: found.jlptLevel,
    meaningBurmese: found.meaningBurmese,
    radicals: found.radicals,
    storyBurmese: found.storyBurmese,
  };
}

export function listSavedKanjiMnemonics(): KanjiMnemonicResponse[] {
  return readStore().items.map((item) => ({
    kanji: item.kanji,
    jlptLevel: item.jlptLevel,
    meaningBurmese: item.meaningBurmese,
    radicals: item.radicals,
    storyBurmese: item.storyBurmese,
  }));
}

export function saveKanjiMnemonic(payload: KanjiMnemonicResponse): void {
  if (typeof window === "undefined") return;
  if (!isKanjiMnemonicResponse(payload)) return;
  try {
    const now = Date.now();
    const next: StoredItem = { ...payload, savedAt: now };
    const rest = readStore().items.filter((item) => item.kanji !== payload.kanji);
    writeStore([next, ...rest]);
  } catch {
    /* storage unavailable */
  }
}

export function clearKanjiMnemonicStore(): number {
  if (typeof window === "undefined") return 0;
  try {
    dropLegacyStore();
    const count = readStore().items.length;
    localStorage.removeItem(KANJI_MNEMONIC_STORAGE_KEY);
    snapshot = EMPTY_LIST;
    snapshotRaw = "";
    emit();
    return count;
  } catch {
    return 0;
  }
}
