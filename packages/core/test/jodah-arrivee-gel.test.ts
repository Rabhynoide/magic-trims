import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats } from "../src/combat.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./jodah-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const jodahCard = (deck as { name: string; typeLine: string; oracleText: string; manaCost: string }[]).find((c) => c.name === "Jodah, the Unifier")!;

describe("Jodah arrive sur un plateau chargé", () => {
  // Régression : l'évaluation des couches de « +X/+X où X est le nombre de créatures légendaires » réévaluait tous
  // les permanents à chaque niveau (coût factoriel) : le jeu se figeait quand l'adversaire passait la priorité.
  it("se résout sans figer le jeu, avec 24 permanents dont 12 créatures légendaires", () => {
    let g = newTestGame(2, 3, false);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    for (let i = 0; i < 24; i++) {
      const id = (g.players["p1"]!.zones.hand[0] ?? g.players["p1"]!.zones.library[0])!;
      const cardId = g.cards[id]!.cardId;
      const legend = i < 12;
      g.cardData[cardId] = fakeCard(`Permanent ${i}`, { id: cardId, typeLine: legend ? "Legendary Creature — Elf" : "Artifact", power: legend ? "1" : undefined, toughness: legend ? "1" : undefined });
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    }
    const jodah = g.players["p1"]!.zones.command[0]!;
    const jodahCardId = g.cards[jodah]!.cardId;
    g.cardData[jodahCardId] = fakeCard(jodahCard.name, {
      id: jodahCardId,
      typeLine: jodahCard.typeLine,
      oracleText: jodahCard.oracleText,
      manaCost: jodahCard.manaCost,
      manaValue: 5,
      power: "2",
      toughness: "2",
    });
    g.players["p1"]!.manaPool = { W: 1, U: 1, B: 1, R: 1, G: 1, C: 1 };
    g = act(g, "p1", { type: "castSpell", cardId: jodah });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.cards[jodah]!.zone).toBe("battlefield");
    // 13 créatures légendaires : chacune reçoit +13/+13.
    expect(creatureStats(g, g.cards[jodah]!)).toEqual({ power: 15, toughness: 15 });
    const first = g.players["p1"]!.zones.battlefield.find((id) => g.cards[id]!.cardId !== jodahCardId && g.cardData[g.cards[id]!.cardId]!.typeLine.startsWith("Legendary"))!;
    expect(creatureStats(g, g.cards[first]!)).toEqual({ power: 14, toughness: 14 });
  }, 5000);
});
