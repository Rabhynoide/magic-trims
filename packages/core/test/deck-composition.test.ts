import { describe, expect, it } from "vitest";
import { deckComposition, drawOpeningHand, keptHandSize, producedColors } from "../src/index.js";
import { fakeCard } from "./helpers.js";

const terrain = (name: string, oracleText: string, typeLine = "Land") => fakeCard(name, { typeLine, oracleText, manaCost: "", manaValue: 0 });

describe("composition de deck", () => {
  it("courbe, symboles, sources et moyenne", () => {
    const stats = deckComposition([
      { card: terrain("Forest", "({T}: Add {G}.)", "Basic Land — Forest"), quantity: 3 },
      { card: terrain("Exotic Orchard", "{T}: Add one mana of any color that a land an opponent controls could produce."), quantity: 1 },
      { card: fakeCard("Llanowar", { typeLine: "Creature — Elf", manaCost: "{G}", manaValue: 1, oracleText: "{T}: Add {G}." }), quantity: 1 },
      { card: fakeCard("Hybrid", { typeLine: "Instant", manaCost: "{2}{W/U}{W/U}", manaValue: 4 }), quantity: 2 },
      { card: fakeCard("Gros", { typeLine: "Creature", manaCost: "{8}{R}", manaValue: 9 }), quantity: 1 },
    ]);
    expect(stats.total).toBe(8);
    expect(stats.lands).toBe(4);
    expect(stats.spells).toBe(4);
    expect(stats.curve).toEqual([0, 1, 0, 0, 2, 0, 0, 1]);
    expect(stats.averageManaValue).toBeCloseTo((1 + 8 + 9) / 4);
    expect(stats.pips).toEqual({ W: 4, U: 4, B: 0, R: 1, G: 1 });
    expect(stats.sources).toEqual({ W: 1, U: 1, B: 1, R: 1, G: 5 });
  });

  it("couleurs produites", () => {
    expect(producedColors({ typeLine: "Land — Island Swamp", oracleText: "" })).toEqual(["U", "B"]);
    expect(producedColors({ typeLine: "Artifact", oracleText: "{T}: Add {C}." })).toEqual([]);
    expect(producedColors({ typeLine: "Artifact", oracleText: "{T}: Add {W} or {B}." })).toEqual(["W", "B"]);
  });

  it("main d'essai : 7 cartes distinctes, déterministe, sans modifier la bibliothèque", () => {
    const lib = Array.from({ length: 99 }, (_, i) => i);
    const a = drawOpeningHand(lib, 1);
    expect(a.hand).toHaveLength(7);
    expect(new Set(a.hand).size).toBe(7);
    expect(lib[0]).toBe(0);
    expect(drawOpeningHand(lib, 1).hand).toEqual(a.hand);
    expect(drawOpeningHand(lib, a.seed).hand).not.toEqual(a.hand);
  });

  it("taille de main gardée : un mulligan gratuit, puis une carte de moins", () => {
    expect([0, 1, 2, 3, 7, 9].map(keptHandSize)).toEqual([7, 7, 6, 5, 1, 0]);
  });
});
