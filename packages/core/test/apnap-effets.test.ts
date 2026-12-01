// 101.4 : un effet « chaque joueur » s'applique dans l'ordre APNAP (joueur actif d'abord, puis sens du tour).
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("Ordre APNAP des effets « chaque joueur »", () => {
  it("Each player loses 1 life : le joueur actif d'abord", () => {
    let g = newTestGame(3);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const id = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = fakeCard("Sablier", { id: g.cards[id]!.cardId, typeLine: "Sorcery", oracleText: "Each player loses 1 life.", manaCost: "" });
    g = act(g, "p2", { type: "castSpell", cardId: id, targets: [] });
    for (let i = 0; i < 10 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const lines = g.log.map((l) => l.message).filter((t) => /perd 1 point|1 PV|perd/.test(t));
    const order = ["p2", "p3", "p1"].map((p) => lines.findIndex((t) => t.includes(g.players[p]!.name)));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
