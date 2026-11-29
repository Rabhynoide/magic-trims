import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import { manaOptionsDetailed } from "../src/mana.js";
import type { GameAction } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, to: "hand" | "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to === "battlefield") g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

const tomb = fakeCard("Ancient Tomb", { typeLine: "Land", oracleText: "{T}: Add {C}{C}. Ancient Tomb deals 2 damage to you.", manaCost: "" });
const pain = fakeCard("Sulfurous Springs", {
  typeLine: "Land",
  oracleText: "{T}: Add {C}.\n{T}: Add {B} or {R}. Sulfurous Springs deals 1 damage to you.",
  manaCost: "",
});
const horizon = fakeCard("Horizon Canopy", { typeLine: "Land", oracleText: "{T}, Pay 1 life: Add {G} or {W}.\n{1}, {T}, Sacrifice Horizon Canopy: Draw a card.", manaCost: "" });
const golem = fakeCard("Golem", { typeLine: "Artifact Creature — Golem", manaCost: "{2}", power: "2", toughness: "2" });

describe("Capacités de mana avec effet supplémentaire (605.3)", () => {
  it("lit les blessures et les points de vie de la capacité", () => {
    expect(manaOptionsDetailed("Land", tomb.oracleText)).toEqual([{ mana: ["C", "C"], damage: 2 }]);
    expect(manaOptionsDetailed("Land", pain.oracleText)).toEqual([{ mana: ["C"] }, { mana: ["B"], damage: 1 }, { mana: ["R"], damage: 1 }]);
    expect(manaOptionsDetailed("Land", horizon.oracleText).map((o) => o.life)).toEqual([1, 1]);
  });

  it("Ancient Tomb inflige 2 blessures quand on l'engage seule", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = put(g, "p1", tomb, "battlefield");
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p1!.manaPool.C).toBe(2);
  });

  it("Ancient Tomb inflige 2 blessures quand elle paie un sort (choix des sources ou automatique)", () => {
    for (const manual of [true, false]) {
      let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
      let tombId: string, golemId: string;
      [g, tombId] = put(g, "p1", tomb, "battlefield");
      [g, golemId] = put(g, "p1", golem, "hand");
      g = act(g, "p1", { type: "castSpell", cardId: golemId, ...(manual ? { payWith: [{ cardId: tombId }] } : {}) });
      expect(g.cards[tombId]!.tapped).toBe(true);
      expect(g.players.p1!.life).toBe(38);
    }
  });

  it("un terrain de douleur n'inflige de blessure que pour la couleur, pas pour l'incolore ; l'Horizon fait payer 1 PV", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let a: string, b: string, c: string;
    [g, a] = put(g, "p1", pain, "battlefield");
    g = act(g, "p1", { type: "tapForMana", cardId: a, choice: 0 });
    expect(g.players.p1!.life).toBe(40);
    [g, b] = put(g, "p1", pain, "battlefield");
    g = act(g, "p1", { type: "tapForMana", cardId: b, choice: 1 });
    expect(g.players.p1!.life).toBe(39);
    [g, c] = put(g, "p1", horizon, "battlefield");
    g = act(g, "p1", { type: "tapForMana", cardId: c, choice: 0 });
    expect(g.players.p1!.life).toBe(38);
  });
});
