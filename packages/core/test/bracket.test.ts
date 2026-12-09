import { describe, expect, it } from "vitest";
import { deckBracket } from "../src/deck/bracket.js";
import { GAME_CHANGERS } from "../src/deck/game-changers.js";
import { fakeCard } from "./helpers.js";

const deck = (...names: string[]) => ({ commanders: [], cards: names.map((n) => ({ card: fakeCard(n, {}), quantity: 1 })) });

describe("tranche Commander estimée", () => {
  it("la liste compte 53 Game Changers sans doublon", () => {
    expect(GAME_CHANGERS.length).toBe(53);
    expect(new Set(GAME_CHANGERS).size).toBe(53);
  });
  it("aucun Game Changer : tranche 2", () => expect(deckBracket(deck("Sol Ring", "Forest")).bracket).toBe(2));
  it("1 à 3 Game Changers : tranche 3", () => {
    expect(deckBracket(deck("Rhystic Study")).bracket).toBe(3);
    expect(deckBracket(deck("Rhystic Study", "Cyclonic Rift", "The One Ring")).bracket).toBe(3);
  });
  it("4 Game Changers ou plus : tranche 4", () => {
    expect(deckBracket(deck("Rhystic Study", "Cyclonic Rift", "The One Ring", "Mana Vault")).bracket).toBe(4);
  });
  it("destruction massive de terrains (nom ou texte) : tranche 4", () => {
    expect(deckBracket(deck("Armageddon")).bracket).toBe(4);
    const d = { commanders: [], cards: [{ card: fakeCard("Inconnue", { oracleText: "Destroy all lands." }), quantity: 1 }] };
    expect(deckBracket(d).bracket).toBe(4);
  });
  it("trois cartes de tour supplémentaire : tranche 4", () => {
    const e = (n: string) => ({ card: fakeCard(n, { oracleText: "Target player takes an extra turn after this one." }), quantity: 1 });
    expect(deckBracket({ commanders: [], cards: [e("A"), e("B")] }).bracket).toBe(2);
    expect(deckBracket({ commanders: [], cards: [e("A"), e("B"), e("C")] }).bracket).toBe(4);
  });
});
