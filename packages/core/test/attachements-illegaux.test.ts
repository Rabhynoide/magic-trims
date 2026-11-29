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

describe("Aura attachée à un joueur (704.5m) et protection complète (702.16d)", () => {
  const curse = fakeCard("Curse of Opulence", { typeLine: "Enchantment — Aura Curse", oracleText: "Enchant player\nWhenever enchanted player is attacked, create a Gold token.", colors: ["R"] });
  const bearProtArtifacts = fakeCard("Ward Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "Protection from artifacts" });
  const bearProtAuras = fakeCard("Aura Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "Protection from Auras" });

  it("une Aura attachée à un joueur reste en jeu tant qu'il est dans la partie", () => {
    let g = newTestGame(2);
    let [g1, au] = put(g, "p1", curse, 0);
    g1 = structuredClone(g1);
    g1.cards[au]!.attachedPlayer = "p2";
    g1 = act(g1, "p1", { type: "moveCard", cardId: g1.players.p1!.zones.hand[0]!, to: "hand", force: true });
    expect(g1.cards[au]!.zone).toBe("battlefield");
  });

  it("une Aura attachée à un joueur qui a quitté la partie va au cimetière", () => {
    let g = newTestGame(3);
    let [g1, au] = put(g, "p1", curse, 0);
    g1 = structuredClone(g1);
    g1.cards[au]!.attachedPlayer = "p2";
    g1 = act(g1, "p2", { type: "concede" });
    expect(g1.cards[au]!.zone).toBe("graveyard");
  });

  it("un Équipement attaché à une créature protégée des artefacts se détache", () => {
    let g = newTestGame(2);
    let [g1, host] = put(g, "p1", bearProtArtifacts, 0);
    let [g2, eq] = put(g1, "p1", equipment, 1);
    g2 = structuredClone(g2);
    g2.cards[eq]!.attachedTo = host;
    g2 = act(g2, "p1", { type: "moveCard", cardId: g2.players.p1!.zones.hand[0]!, to: "hand", force: true });
    expect(g2.cards[eq]!.zone).toBe("battlefield");
    expect(g2.cards[eq]!.attachedTo).toBeUndefined();
  });

  it("une Aura attachée à une créature protégée des Auras va au cimetière", () => {
    let g = newTestGame(2);
    let [g1, host] = put(g, "p1", bearProtAuras, 0);
    let [g2, au] = put(g1, "p1", aura, 1);
    g2 = structuredClone(g2);
    g2.cards[au]!.attachedTo = host;
    g2 = act(g2, "p1", { type: "moveCard", cardId: g2.players.p1!.zones.hand[0]!, to: "hand", force: true });
    expect(g2.cards[au]!.zone).toBe("graveyard");
  });
});

describe("Protection complète contre les blessures (702.16e)", () => {
  it("une créature protégée de « everything » ne subit aucune blessure", async () => {
    const { modifyDamage } = await import("../src/statics.js");
    let g = newTestGame(2);
    const [g1, host] = put(g, "p1", fakeCard("Shield Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "Protection from everything" }), 0);
    const [g2, src] = put(g1, "p2", fakeCard("Ogre", { typeLine: "Creature — Ogre", power: "3", toughness: "3" }), 0);
    const n = modifyDamage(g2, { controllerId: "p2", spell: false, combat: true, sourceId: src }, { card: g2.cards[host]! }, 3);
    expect(n).toBe(0);
  });
});
