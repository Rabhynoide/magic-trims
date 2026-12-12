import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { fakeCard, openingTestGame } from "./helpers.js";
import type { GameState } from "../src/types.js";

/** Remplace les 7 cartes de la main de p2 : `lands` terrains puis des sorts (partie Kotori du 2026-12-12 : un seul terrain gardé, rien lancé en 10 tours). */
function handOf(lands: number): GameState {
  const g = openingTestGame(2, 7);
  const hand = g.players.p2!.zones.hand;
  hand.forEach((id, i) => {
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = i < lands
      ? fakeCard(`Terrain ${i}`, { id: cardId, typeLine: "Basic Land — Island", manaCost: "", manaValue: 0 })
      : fakeCard(`Sort ${i}`, { id: cardId, typeLine: "Creature — Bear", manaCost: "{1}{U}", manaValue: 2 });
  });
  return g;
}

describe("bot : main de départ", () => {
  it("fait un mulligan avec un seul terrain", () => expect(chooseBotAction(handOf(1), "p2")).toEqual({ type: "mulligan" }));
  it("fait un mulligan sans terrain ni sort jouable", () => {
    expect(chooseBotAction(handOf(0), "p2")).toEqual({ type: "mulligan" });
    expect(chooseBotAction(handOf(7), "p2")).toEqual({ type: "mulligan" });
  });
  it("garde une main de trois terrains", () => expect(chooseBotAction(handOf(3), "p2")).toEqual({ type: "keepHand" }));
});
