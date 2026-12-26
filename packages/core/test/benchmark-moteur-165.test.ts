import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { cardSupport } from "../src/effects.js";
import { copyDataWith } from "../src/reducer-marqueurs.js";
import { phaseIn, phaseOut } from "../src/reducer-permanents.js";
import { checkStateBasedActions } from "../src/reducer-joueurs.js";
import { withLayerScope } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { applyAction, type GameAction } from "./preparation.js";
import deck from "./jodah-oracle.json" with { type: "json" };

// Bugs trouvés par le benchmark de bots du 2026-12-20 (moteur 165) : #874, #875, #876, #877.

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
  return [g, id];
}

const bear = fakeCard("Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });
const coat = fakeCard("Coat", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature has indestructible.\nEquip {3}", manaCost: "{3}" });

describe("benchmark moteur 165", () => {
  it("#874 : le jeton d'un joueur qui perd n'est plus relu par l'annulation des marqueurs +1/+1 et -1/-1 (704.5q, 800.4a)", () => {
    let g = newTestGame(3);
    let primo: string;
    [g, primo] = put(g, "p2", fakeCard("Primo", { typeLine: "Creature — Fractal", power: "1", toughness: "1" }));
    g.cards[primo]!.isToken = true;
    g.cards[primo]!.counters = { "+1/+1": 7, "-1/-1": 5 };
    g.players.p2!.poison = 10;
    checkStateBasedActions(g);
    expect(g.players.p2!.lostReason).toBeDefined();
    expect(g.cards[primo]).toBeUndefined();
  });

  it("#875 : un commandant sacrifié pendant un lancer gratuit attend la fin de la résolution pour le choix de zone (903.9a, 704.3)", () => {
    let g = newTestGame(2);
    const commander = g.players.p1!.zones.hand[1]!;
    g = act(g, "p1", { type: "moveCard", cardId: commander, to: "graveyard", force: true });
    const cardId = g.players.p1!.zones.hand[0]!;
    g.pendingCast = { stackBefore: [], cardId, playerId: "p1", declined: "hand" } as never;
    g.commanderChoices = [{ cardId: commander, zone: "graveyard", ownerId: "p1" }];
    // Le bot répond d'abord au lancer ; le choix de zone n'est pas montré pendant le lancer.
    expect(chooseBotAction(g, "p1")?.type).not.toBe("commanderZone");
    expect(viewFor(g, "p1").commanderChoices).toBeUndefined();
    expect(applyAction(g, { actorId: "p1", action: { type: "commanderZone", cardId: commander, accept: true } }).ok).toBe(false);
    g = act(g, "p1", { type: "declineCast", cardId });
    expect(g.pendingCast).toBeUndefined();
    // Puis le choix de zone de commandement.
    expect(chooseBotAction(g, "p1")).toEqual({ type: "commanderZone", cardId: commander, accept: true });
    g = act(g, "p1", { type: "commanderZone", cardId: commander, accept: true });
    expect(g.cards[commander]!.zone).toBe("command");
  });

  for (const order of ["créature d'abord", "équipement d'abord"]) {
    it(`#876 : une créature et son équipement mis hors phase ensemble (${order}) : l'équipement ne passe hors phase qu'indirectement (702.26h)`, () => {
      let g = newTestGame(2);
      let creature: string, equipment: string;
      [g, creature] = put(g, "p1", bear, 0);
      [g, equipment] = put(g, "p1", coat, 0);
      g.cards[equipment]!.attachedTo = creature;
      const list = [g.cards[creature]!, g.cards[equipment]!];
      withLayerScope(g, () => phaseOut(g, order === "créature d'abord" ? list : list.reverse()));
      expect(g.players.p1!.zones.phasedOut.filter((id) => id === equipment)).toHaveLength(1);
      expect(g.cards[equipment]!.phasedOutIndirectly).toBe(true);
      expect(g.cards[creature]!.phasedOutIndirectly).toBeUndefined();
      expect(g.log.at(-1)!.message).toBe("Bear (et 1 carte attachée) passent hors phase.");
      withLayerScope(g, () => phaseIn(g, [g.players.p1!]));
      expect(g.cards[equipment]!.zone).toBe("battlefield");
      expect(g.cards[equipment]!.attachedTo).toBe(creature);
    });
  }

  it("#877 : une copie de Sisay, Weatherlight Captain nommée Prisoner Zero parle d'elle-même sous son nouveau nom (201.5)", () => {
    const g = newTestGame(2);
    const sisay = (deck as CardData[]).find((c) => c.name === "Sisay, Weatherlight Captain")!;
    g.cardData[sisay.id] = sisay;
    const id = copyDataWith(g, sisay.id, 0, { legendary: true, setSubtypes: ["Alien"], name: "Prisoner Zero" });
    const copy = g.cardData[id]!;
    expect(copy.oracleText).not.toMatch(/Sisay/);
    expect(copy.oracleText).toMatch(/^Prisoner Zero gets \+1\/\+1/);
    expect(copy.oracleText).toMatch(/less than Prisoner Zero's power/);
    expect(cardSupport(copy).level).toBe("full");
  });
});
