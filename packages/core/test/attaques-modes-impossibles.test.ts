// Obligations d'attaque contradictoires (508.1d) et capacités modales sans assez de modes (603.3c), vues au benchmark (#1240).
import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, action: GameAction, actorId = "p1"): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function poser(g: GameState, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  g = structuredClone(g);
  g.cards[id]!.summoningSick = false;
  return [g, id];
}

const creature = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Creature — Demon", manaCost: "{2}", power: "2", toughness: "2", oracleText });

describe("Obligation d'attaquer et « ne peut attaquer que seule » (508.1d)", () => {
  it("accepte l'une ou l'autre, refuse de ne rien déclarer", () => {
    let g = newTestGame(2);
    let seule: string;
    let autre: string;
    [g, seule] = poser(g, creature("Solitaire", "Solitaire can only attack alone.\nSolitaire attacks each combat if able."));
    [g, autre] = poser(g, creature("Brute", "Brute attacks each combat if able."));
    g = act(g, { type: "nextStep", to: "declareAttackers" });
    for (const id of [seule, autre]) {
      expect(applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] } }).ok).toBe(true);
    }
    expect(applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: [] } }).ok).toBe(false);
  });
});

describe("« Each mode must target a different player » sans assez de joueurs (603.3c)", () => {
  const trois = creature("Orateur", "At the beginning of combat on your turn, you may choose three. Each mode must target a different player.\n• Target player draws a card.\n• Target player gains 1 life.\n• Target player loses 1 life.");

  it.each([
    [2, 0],
    [3, 1],
  ])("à %i joueurs : %i capacité sur la pile", (joueurs, attendu) => {
    let g = newTestGame(joueurs);
    [g] = poser(g, trois);
    g = act(g, { type: "nextStep", to: "beginCombat" });
    expect(g.stack).toHaveLength(attendu);
  });
});
