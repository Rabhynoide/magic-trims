import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function inHand(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

const deciding = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);

describe("Démonstration (702.144a)", () => {
  it("l'adversaire qui copie aussi est choisi à la résolution, pas à la mise sur la pile", () => {
    let g = newTestGame(3);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    const lecturer = fakeCard("Conférencier", { typeLine: "Creature — Human Cleric", power: "3", toughness: "4", oracleText: "Creature spells you cast have demonstrate. (Whenever you cast a creature spell, you may copy it. If you do, choose an opponent to also copy it.)" });
    expect(cardSupport(lecturer).level).toBe("full");
    let source: string;
    [g, source] = inHand(g, "p1", lecturer);
    g = act(g, "p1", { type: "moveCard", cardId: source, to: "battlefield", force: true });
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{G}", manaValue: 1, power: "2", toughness: "2", oracleText: "" }));
    g = act(g, "p1", { type: "adjustMana", mana: "G", delta: 1 });
    // Aucune cible à choisir au lancer.
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability);
    expect(trigger?.ability?.needsTargets).toBeFalsy();
    expect(trigger?.targets ?? []).toEqual([]);
    for (let i = 0; i < 10 && !deciding(g) && !g.replacementChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: deciding(g)!.instanceId, accept: true });
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual(["p2", "p3"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "p3" });
    for (let i = 0; i < 20 && g.stack.length > 0 && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    const bears = (p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ours").length;
    expect([bears("p1"), bears("p2"), bears("p3")]).toEqual([2, 0, 1]);
  });
});
