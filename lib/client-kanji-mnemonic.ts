import {
  getSavedKanjiMnemonic,
  isKanjiMnemonicResponse,
  saveKanjiMnemonic,
} from "@/lib/kanji-mnemonic-store";
import { extractKanjiWord } from "@/lib/kanji-char";
import type { KanjiMnemonicResponse } from "@/src/constants/kanjiMnemonicPrompt";

export type KanjiMnemonicClientResult = KanjiMnemonicResponse & {
  source: "gemini" | "cache";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function requestKanjiMnemonic(
  rawKanji: string,
  signal?: AbortSignal,
): Promise<KanjiMnemonicClientResult> {
  const kanji = extractKanjiWord(rawKanji);
  if (!kanji) throw new Error("ကန်ဂျီ သို့မဟုတ် ကန်ဂျီပါသော စကားလုံး ရိုက်ထည့်ပါ။");

  const cached = getSavedKanjiMnemonic(kanji);
  if (cached) return { ...cached, source: "cache" };

  let response: Response;
  try {
    response = await fetch("/api/kanji-mnemonic", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kanji }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    const fallback = getSavedKanjiMnemonic(kanji);
    if (fallback) return { ...fallback, source: "cache" };
    throw new Error("ကွန်ရက် မရပါ။ သိမ်းထားသော ကန်ဂျီကို ပြန်ဖွင့်နိုင်သည်။");
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || !isKanjiMnemonicResponse(data)) {
    const message =
      isRecord(data) && typeof data.error === "string"
        ? data.error
        : "ဤကန်ဂျီကို ခွဲခြမ်း၍ မရပါ။";
    throw new Error(message);
  }

  saveKanjiMnemonic(data);
  return { ...data, source: "gemini" };
}

export async function fetchKanjiMnemonicStatus(signal?: AbortSignal): Promise<boolean> {
  const response = await fetch("/api/kanji-mnemonic", { signal });
  const data: unknown = await response.json();
  return isRecord(data) && data.configured === true;
}
