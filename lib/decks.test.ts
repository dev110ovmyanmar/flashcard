import assert from "node:assert/strict";
import { test } from "node:test";
import { cardFace, createDeck, mergeDeck, mergeDecks } from "./decks";
import type { Deck } from "./types";

test("keeps a hiragana word and shows it on the card front", () => {
  const deck = createDeck({
    name: "Kana",
    source: "manual",
    now: 1,
    rows: [
      { id: "card_kana", kanji: "", reading: "きれい", meaning: "လှပသည်" },
      { id: "card_blank", kanji: "  ", reading: " ", meaning: "အလွတ်" },
    ],
  });

  assert.equal(deck.cards.length, 1);
  assert.equal(deck.cards[0]?.reading, "きれい");
  assert.equal(cardFace(deck.cards[0]!), "きれい");
  assert.equal(cardFace({ kanji: "経験", reading: "けいけん" }), "経験");
});

test("keeps a hiragana card when a deck is edited", () => {
  const existing: Deck = {
    id: "deck_1",
    name: "Kana",
    createdAt: 1,
    updatedAt: 1,
    source: "manual",
    cards: [
      {
        id: "card_kana",
        kanji: "",
        reading: "きれい",
        meaning: "လှပသည်",
        ease: 2.5,
        intervalDays: 0,
        repetitions: 0,
        dueAt: 1,
        lapses: 0,
        reviews: 2,
      },
    ],
  };

  const next = mergeDeck(
    existing,
    "Kana",
    [{ id: "card_kana", kanji: "", reading: "きれい", meaning: "လှပသည်" }],
    2,
  );
  assert.equal(next.cards.length, 1);
  assert.equal(next.cards[0]?.reviews, 2);
  assert.equal(cardFace(next.cards[0]!), "きれい");
});

function storedCard(id: string, kanji: string, reviews: number): Deck["cards"][number] {
  return {
    id,
    kanji,
    reading: kanji,
    meaning: "အဓိပ္ပာယ်",
    ease: 2.5,
    intervalDays: reviews,
    repetitions: reviews,
    dueAt: 1,
    lapses: 0,
    reviews,
  };
}

function storedDeck(id: string, name: string, updatedAt: number, cards: Deck["cards"]): Deck {
  return {
    id,
    name,
    createdAt: 1,
    updatedAt,
    source: "scan",
    cards,
  };
}

test("merges selected decks into the earliest one and keeps the first card first", () => {
  const older = storedDeck("older", "Scanned page A", 10, [
    storedCard("a1", "経験", 4),
    storedCard("a2", "経済", 2),
  ]);
  older.createdAt = 10;
  const newer = storedDeck("newer", "Scanned page B", 20, [
    storedCard("b1", "水", 1),
    storedCard("b2", "火", 1),
  ]);
  newer.createdAt = 20;
  const keep = storedDeck("keep", "Typed", 5, [storedCard("c", "木", 0)]);
  const decks = [newer, older, keep];

  const next = mergeDecks(decks, ["newer", "older"], 30);
  assert.equal(next.length, 2);
  assert.equal(next.find((deck) => deck.id === "older")?.name, "Scanned page A");
  assert.equal(next.find((deck) => deck.id === "older")?.updatedAt, 30);
  assert.deepEqual(
    next.find((deck) => deck.id === "older")?.cards.map((card) => card.id),
    ["a1", "a2", "b1", "b2"],
  );
  assert.equal(next.some((deck) => deck.id === "newer"), false);
  assert.equal(next.some((deck) => deck.id === "keep"), true);
});

test("leaves the desk alone when fewer than two decks are selected", () => {
  const decks = [storedDeck("only", "Scanned page", 1, [storedCard("a", "水", 0)])];
  assert.equal(mergeDecks(decks, ["only"]), decks);
  assert.equal(mergeDecks(decks, ["missing", "also-missing"]), decks);
});

test("drops a repeated card id when decks are merged", () => {
  const shared = storedCard("same", "経験", 3);
  const decks = [
    storedDeck("a", "A", 2, [shared]),
    storedDeck("b", "B", 1, [{ ...shared, reviews: 9 }, storedCard("extra", "経済", 1)]),
  ];
  const next = mergeDecks(decks, ["a", "b"], 4);
  assert.equal(next.length, 1);
  assert.deepEqual(
    next[0]?.cards.map((card) => [card.id, card.reviews]),
    [
      ["same", 9],
      ["extra", 1],
    ],
  );
});
