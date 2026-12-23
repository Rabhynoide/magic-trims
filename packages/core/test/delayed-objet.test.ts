import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const attack = (g: GameState, id: string) => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
};

// Textes Oracle exacts (bulk Scryfall).
const BRACKWATER = "When this creature attacks or blocks, sacrifice it at the beginning of the next end step.";
const CLOCKWORK = "This creature enters with four +1/+1 counters on it.\nWhenever this creature attacks or blocks, remove a +1/+1 counter from it at end of combat.";
const SALTSKITTER = "Whenever another creature enters, exile this creature. Return this creature to the battlefield under its owner's control at the beginning of the next end step.";

describe("Capacités retardées sur un objet (603.7) : « sacrifice it at the beginning of the next end step », « at end of combat »", () => {
  it("les phrases sont lues", () => {
    expect(cardSupport(fakeCard("Brackwater Elemental", { typeLine: "Creature — Elemental", oracleText: BRACKWATER })).level).toBe("full");
    expect(cardSupport(fakeCard("Clockwork Dragon", { typeLine: "Artifact Creature — Dragon", oracleText: CLOCKWORK })).level).toBe("full");
    expect(cardSupport(fakeCard("Saltskitter", { typeLine: "Creature — Elemental", oracleText: SALTSKITTER })).level).toBe("full");
  });

  it("Brackwater Elemental : sacrifié à la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", fakeCard("Brackwater Elemental", { typeLine: "Creature — Elemental", oracleText: BRACKWATER, power: "4", toughness: "4" }));
    g = attack(g, id);
    g = resolveAll(g);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.delayedTriggers).toHaveLength(1);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("Clockwork Dragon : perd un marqueur +1/+1 à la fin du combat", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", fakeCard("Clockwork Dragon", { typeLine: "Artifact Creature — Dragon", oracleText: CLOCKWORK, power: "6", toughness: "6" }));
    g.cards[id]!.counters["+1/+1"] = 4;
    g = attack(g, id);
    g = resolveAll(g);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(4);
    g = act(g, "p1", { type: "nextStep", to: "endCombat" });
    g = resolveAll(g);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(3);
  });

  it("Saltskitter : exilé, puis de retour à la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let id: string, other: string;
    [g, id] = put(g, "p1", fakeCard("Saltskitter", { typeLine: "Creature — Elemental", oracleText: SALTSKITTER, power: "3", toughness: "3" }));
    [g, other] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 1);
    expect(other).toBeTruthy();
    g = resolveAll(g);
    // Un autre jeton ou une autre créature arrive : la source est exilée.
    expect(g.cards[id]!.zone).toBe("exile");
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[id]!.zone).toBe("battlefield");
  });
});
