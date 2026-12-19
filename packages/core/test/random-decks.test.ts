import { describe, expect, it } from "vitest";
import { drawRandomDecks, isValidRandomDecks } from "../src/deck/random-decks.js";

describe("table « deck aléatoire pour tous »", () => {
  it("tire des decks tous différents tant que la réserve suffit", () => {
    let n = 0;
    const random = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 20; i++) {
      const drawn = drawRandomDecks(["a", "b", "c", "d", "e"], 4, random);
      expect(new Set(drawn).size).toBe(4);
    }
    // Réserve trop petite : on la reprend, chaque deck sort au plus deux fois pour 4 joueurs.
    const drawn = drawRandomDecks(["a", "b"], 4, random);
    expect(drawn).toHaveLength(4);
    expect(drawn.filter((d) => d === "a")).toHaveLength(2);
    expect(drawRandomDecks([], 3)).toEqual([]);
  });

  it("valide la réserve et la tranche", () => {
    expect(isValidRandomDecks({ pool: "precons", bracket: 3 })).toBe(true);
    expect(isValidRandomDecks({ pool: "preconsCommunity", bracket: 4 })).toBe(true);
    expect(isValidRandomDecks({ pool: "precons", bracket: 5 })).toBe(false);
    expect(isValidRandomDecks({ pool: "autre", bracket: 2 })).toBe(false);
    expect(isValidRandomDecks(null)).toBe(false);
  });
});
