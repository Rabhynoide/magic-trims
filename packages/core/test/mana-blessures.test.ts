import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import { manaOptionsDetailed } from "../src/mana.js";
import { parsePermanentAbilities } from "../src/triggers.js";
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

describe("Capacités de mana : sans la pile (605.1a, 605.3b)", () => {
  // Oracle exact (Scryfall).
  const realTomb = fakeCard("Ancient Tomb", { typeLine: "Land", oracleText: "{T}: Add {C}{C}. This land deals 2 damage to you.", manaCost: "" });
  const talisman = fakeCard("Talisman of Conviction", { typeLine: "Artifact", oracleText: "{T}: Add {C}.\n{T}: Add {R} or {W}. This artifact deals 1 damage to you.", manaCost: "{2}" });
  const sphere = fakeCard("Chromatic Sphere", {
    typeLine: "Artifact",
    oracleText: "{1}, {T}, Sacrifice this artifact: Add one mana of any color. Draw a card. (Activate only as an instant.)",
    manaCost: "{1}",
  });
  const chandra = fakeCard("Chandra, Torch of Defiance", {
    typeLine: "Legendary Planeswalker — Chandra",
    manaCost: "{2}{R}{R}",
    oracleText:
      "+1: Exile the top card of your library. You may cast that card. If you don't, Chandra deals 2 damage to each opponent.\n+1: Add {R}{R}.\n−3: Chandra deals 4 damage to target creature.\n−7: You get an emblem with \"Whenever you cast a spell, this emblem deals 5 damage to any target.\"",
  });

  it("Ancient Tomb et les Talismans n'ont pas de capacité activée à mettre sur la pile : on les engage pour du mana", () => {
    expect(parsePermanentAbilities(realTomb.oracleText, realTomb.name, realTomb.typeLine).activated).toEqual([]);
    expect(parsePermanentAbilities(talisman.oracleText, talisman.name, talisman.typeLine).activated).toEqual([]);
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = put(g, "p1", talisman, "battlefield");
    g = act(g, "p1", { type: "tapForMana", cardId: id, choice: 2 });
    expect(g.players.p1!.manaPool.W).toBe(1);
    expect(g.players.p1!.life).toBe(39);
    expect(g.stack).toEqual([]);
  });

  it("Chromatic Sphere : le mana et la pioche arrivent tout de suite, sans passer par la pile", () => {
    const ability = parsePermanentAbilities(sphere.oracleText, sphere.name, sphere.typeLine).activated[0]!;
    expect(ability.mana).toBe(true);
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = put(g, "p1", sphere, "battlefield");
    g = structuredClone(g);
    g.players.p1!.manaPool.C = 1;
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0, color: "U" });
    expect(g.stack).toEqual([]);
    expect(g.players.p1!.manaPool.U).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("une capacité de loyauté qui ajoute du mana n'est pas une capacité de mana : pile et vitesse de rituel", () => {
    const plus = parsePermanentAbilities(chandra.oracleText, chandra.name, chandra.typeLine).activated.find((a) => a.text === "+1: Add {R}{R}.")!;
    expect(plus.mana).toBe(false);
    expect(plus.sorcery).toBe(true);
  });
});

describe("« add … instead » conditionnel (Raucous Audience)", () => {
  const audience = fakeCard("Raucous Audience", {
    typeLine: "Creature — Elf Citizen",
    oracleText: "{T}: Add {G}. If you control a creature with power 4 or greater, add {G}{G} instead.",
    manaCost: "{2}{G}", power: "1", toughness: "3",
  });
  const brute = fakeCard("Brute", { typeLine: "Creature — Ogre", manaCost: "{3}", power: "4", toughness: "4" });

  it("lit la condition", () => {
    expect(manaOptionsDetailed("Creature", audience.oracleText)).toEqual([{ mana: ["G"], insteadIfPower: { minPower: 4, mana: ["G", "G"] } }]);
  });

  it("produit {G} seul, puis {G}{G} avec une créature de force 4", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let a: string, b: string;
    [g, a] = put(g, "p1", audience, "battlefield");
    g = structuredClone(g);
    g.cards[a]!.summoningSick = false as never;
    g = act(g, "p1", { type: "tapForMana", cardId: a, force: true } as never);
    expect(g.players.p1!.manaPool.G).toBe(1);
    g = structuredClone(g);
    g.cards[a]!.tapped = false;
    [g, b] = put(g, "p1", brute, "battlefield");
    g = act(g, "p1", { type: "tapForMana", cardId: a, force: true } as never);
    expect(g.players.p1!.manaPool.G).toBe(3);
  });
});
