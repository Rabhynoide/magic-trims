import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import type { GameAction } from "../src/actions.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("Éphémère pendant le tour adverse avec du mana restant", () => {
  for (const stops of [false, true]) {
    it(`ne plante pas quand la priorité revient au joueur actif (arrêts : ${stops})`, () => {
      let g = newTestGame(2, 42, stops);
      g = act(g, "p1", { type: "nextStep", to: "main1" });
      const p2 = g.players["p2"]!;
      const id = p2.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = fakeCard("Lightning Bolt", { id: cardId, typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Lightning Bolt deals 3 damage to any target." });
      p2.manaPool = { W: 0, U: 0, B: 0, R: 3, G: 0, C: 0 } as never;
      g = act(g, "p2", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p1" }] } as never);
      expect(g.players["p2"]!.manaPool.R).toBe(2);
      g = act(g, "p2", { type: "passPriority" });
      g = act(g, "p1", { type: "passPriority" });
      expect(g.stack.length).toBe(0);
      g = act(g, "p1", { type: "nextStep" });
    });
  }
});
