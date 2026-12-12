import type { CardData, ResolvedDeck } from "@magic-trims/core";

export function fakeCard(name: string, extra: Partial<CardData> = {}): CardData {
  return {
    id: `id-${name}`,
    oracleId: `oracle-${name}`,
    name,
    manaCost: "{1}",
    manaValue: 1,
    typeLine: "Artifact",
    oracleText: "",
    colors: [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tst",
    collectorNumber: "1",
    ...extra,
  };
}

export function fakeDeck(prefix: string): ResolvedDeck {
  return {
    commanders: [fakeCard(`${prefix} Commander`, { typeLine: "Legendary Creature — Elf" })],
    cards: Array.from({ length: 99 }, (_, i) => ({ card: fakeCard(`${prefix} Card ${i}`), quantity: 1 })),
  };
}

/** Deck d'un bot : 50 terrains, pour que le bot garde sa main de départ au lieu de faire un mulligan. */
export function fakeBotDeck(prefix: string): ResolvedDeck {
  const deck = fakeDeck(prefix);
  deck.cards = deck.cards.map((c, i) => (i % 2 === 0 ? { ...c, card: { ...c.card, typeLine: "Basic Land — Island", manaCost: "", manaValue: 0 } } : c));
  return deck;
}
