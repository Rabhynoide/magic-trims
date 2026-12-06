import { describe, expect, it } from "vitest";
import { copyDataWith } from "../src/reducer.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 707.9d : une copie qui fixe une caractéristique ne copie pas la capacité caractéristique qui la définit.

function withData(name: string, data: Parameters<typeof fakeCard>[1]) {
  const g = newTestGame(2);
  const card = fakeCard(name, data);
  g.cardData[card.id] = card;
  return { g, id: card.id };
}

describe("Copies avec exceptions (707.9d)", () => {
  it("« except it's white » : Devoid n'est pas copié", () => {
    const { g, id } = withData("Spawn Test", { typeLine: "Creature — Eldrazi", colors: [], manaCost: "{3}{B}", keywords: ["Devoid"], oracleText: "Devoid (This card has no color.)\nFlying", power: "3", toughness: "3" });
    const copy = g.cardData[copyDataWith(g, id, 0, { setColors: ["W"] })]!;
    expect(copy.colors).toEqual(["W"]);
    expect(copy.oracleText).not.toMatch(/Devoid/);
    expect(copy.keywords).not.toContain("Devoid");
    expect(copy.oracleText).toMatch(/Flying/);
  });

  it("« it's a legendary Alien » : Changeling n'est pas copié ; « in addition to » le garde", () => {
    const { g, id } = withData("Shapeshifter Test", { typeLine: "Creature — Shapeshifter", colors: ["U"], manaCost: "{1}{U}", keywords: ["Changeling"], oracleText: "Changeling (This card is every creature type.)", power: "1", toughness: "1" });
    const set = g.cardData[copyDataWith(g, id, 0, { setSubtypes: ["Alien"] })]!;
    expect(set.oracleText).not.toMatch(/Changeling/);
    expect(set.typeLine).toBe("Creature — Alien");
    const added = g.cardData[copyDataWith(g, id, 0, { subtypes: ["Zombie"] })]!;
    expect(added.oracleText).toMatch(/Changeling/);
  });
});
