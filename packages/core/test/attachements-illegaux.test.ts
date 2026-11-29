import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

const aura = fakeCard("Pacifism", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature can't attack or block.", colors: ["W"] });
const equipment = fakeCard("Bonesplitter", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +2/+0.\nEquip {1}" });
const bear = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
const land = fakeCard("Forest", { typeLine: "Basic Land — Forest" });

describe("Auras et Équipements illégaux (704.5m, 704.5n)", () => {
  it("une Aura « Enchant creature » dont l'hôte n'est plus une créature va au cimetière", () => {
    let g = newTestGame(2);
    let [g1, host] = put(g, "p1", land, 0);
    let [g2, au] = put(g1, "p1", aura, 1);
    g2 = structuredClone(g2);
    g2.cards[au]!.attachedTo = host;
    g2 = act(g2, "p1", { type: "moveCard", cardId: g2.players.p1!.zones.hand[0]!, to: "hand", force: true });
    expect(g2.cards[au]!.zone).toBe("graveyard");
  });

  it("une Aura bien attachée reste en jeu", () => {
    let g = newTestGame(2);
    let [g1, host] = put(g, "p1", bear, 0);
    let [g2, au] = put(g1, "p1", aura, 1);
    g2 = structuredClone(g2);
    g2.cards[au]!.attachedTo = host;
    g2 = act(g2, "p1", { type: "moveCard", cardId: g2.players.p1!.zones.hand[0]!, to: "hand", force: true });
    expect(g2.cards[au]!.zone).toBe("battlefield");
  });

  it("un Équipement attaché à un non-créature se détache mais reste en jeu", () => {
    let g = newTestGame(2);
    let [g1, host] = put(g, "p1", land, 0);
    let [g2, eq] = put(g1, "p1", equipment, 1);
    g2 = structuredClone(g2);
    g2.cards[eq]!.attachedTo = host;
    g2 = act(g2, "p1", { type: "moveCard", cardId: g2.players.p1!.zones.hand[0]!, to: "hand", force: true });
    expect(g2.cards[eq]!.zone).toBe("battlefield");
    expect(g2.cards[eq]!.attachedTo).toBeUndefined();
  });
});
