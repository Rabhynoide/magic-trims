import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// Prévention « until your next turn » (611.2a, 615) : Dovin, Hand of Control (deck Commodore Guff), texte Oracle exact.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function resolveAll(g: GameState, max = 50): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const DOVIN = fakeCard("Dovin, Hand of Control", {
  typeLine: "Legendary Planeswalker — Dovin",
  manaCost: "{2}{W/U}",
  manaValue: 3,
  loyalty: "5",
  oracleText:
    "Artifact, instant, and sorcery spells your opponents cast cost {1} more to cast.\n−1: Until your next turn, prevent all damage that would be dealt to and dealt by target permanent an opponent controls.",
});
const creature = (name: string, p: number, t: number) => fakeCard(name, { typeLine: "Creature — Ogre", power: String(p), toughness: String(t) });

describe("Prévention jusqu'au prochain tour (611.2a, 615)", () => {
  it("Dovin, Hand of Control est entièrement géré", () => {
    expect(cardSupport(DOVIN)).toMatchObject({ level: "full", unknown: [] });
  });

  it("Dovin −1 : la cible n'inflige ni ne reçoit de blessures pendant le tour adverse, puis la prévention cesse au début du tour de Dovin", () => {
    let g = newTestGame(2);
    let dovin: string, brute: string, bear: string;
    [g, dovin] = put(g, "p1", DOVIN);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 1);
    [g, brute] = put(g, "p2", creature("Brute", 3, 3));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "activateAbility", cardId: dovin, index: 0, targets: [{ kind: "card", id: brute }] });
    g = resolveAll(g);
    expect(g.cards[dovin]!.counters?.loyalty).toBe(4);
    expect(g.damagePreventions).toHaveLength(2);
    expect(g.damagePreventions!.every((p) => p.untilTurnOf === "p1")).toBe(true);

    // Le nettoyage du tour de Dovin ne met pas fin à la prévention (514.2 : seulement « this turn »).
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.damagePreventions).toHaveLength(2);

    // Tour adverse : la Brute attaque, l'Ours bloque ; aucune blessure dans un sens ni dans l'autre.
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: brute, defender: "p1" }] });
    g = act(g, "p2", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "declareBlockers", blocks: [{ cardId: bear, attackerId: brute }] });
    g = act(g, "p2", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(g.cards[bear]!.damage ?? 0).toBe(0);
    expect(g.cards[brute]!.damage ?? 0).toBe(0);

    // Début du prochain tour du contrôleur de Dovin : la prévention prend fin.
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.damagePreventions).toBeUndefined();
  });

  it("une prévention « this turn » reste lue comme avant (fin au nettoyage)", () => {
    const maze = fakeCard("Labyrinthe", { typeLine: "Land", oracleText: "{T}: Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn." });
    expect(cardSupport(maze).level).toBe("full");
  });
});
