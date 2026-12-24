import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/retour-cimetiere-2.json" with { type: "json" };

/** Comportements du lot « retour-cimetiere-2 » : retours depuis le cimetière (#52). */
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const refuse = (g: GameState, actorId: string, action: GameAction): boolean => !applyAction(g, { actorId, action }).ok;

/** Une carte du lot, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((d) => d.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const creature = (name: string, power: number, toughness: number, manaValue = 2) => fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: String(toughness), manaCost: `{${manaValue}}`, manaValue });
const artifact = (name: string, manaValue: number) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${manaValue}}`, manaValue });
const swamp = fakeCard("Swamp", { typeLine: "Basic Land — Swamp", oracleText: "({T}: Add {B}.)" });
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
const main = (g: GameState, p: string) => g.players[p]!.zones.hand.length;

function inHand(g: GameState, p: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  // Une fiche par carte posée : deux cartes de la main peuvent partager la même.
  g.cards[id]!.cardId = `essai-${id}`;
  g.cardData[`essai-${id}`] = { ...card, id: `essai-${id}` };
  return [g, id];
}
function put(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, p, card);
  g = structuredClone(act(g, p, { type: "moveCard", cardId: id, to, force: true }));
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}
const mana = (g: GameState, p: string, pool: Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>): GameState => {
  g = structuredClone(g);
  Object.assign(g.players[p]!.manaPool, pool);
  return g;
};
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const zone = (g: GameState, id: string) => g.cards[id]!.zone;
const swampCard = swamp;

function cimetiere(g: GameState, p: string, ...cards: CardData[]): [GameState, string[]] {
  const ids: string[] = [];
  for (const c of cards) {
    let id: string;
    [g, id] = put(g, p, c, "graveyard");
    ids.push(id);
  }
  return [g, ids];
}
function lancer(g: GameState, card: CardData, pool: Parameters<typeof mana>[2]): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, "p1", card, g.players.p1!.zones.hand.length - 1);
  return [mana(g, "p1", pool), id];
}

describe("Retour depuis le cimetière, lot 2", () => {
  it("Patch Up : la valeur de mana totale des cartes visées est plafonnée à 3", () => {
    let g = toMain(newTestGame(2)), ids: string[], id: string;
    [g, ids] = cimetiere(g, "p1", creature("A", 1, 1, 2), creature("B", 1, 1, 2), creature("C", 1, 1, 1));
    [g, id] = lancer(g, real("Patch Up"), { W: 2, C: 4 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, targets: [carte(ids[0]!), carte(ids[1]!)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(ids[0]!), carte(ids[2]!)] }));
    expect(ids.map((c) => zone(g, c))).toEqual(["battlefield", "graveyard", "battlefield"]);
  });

  it("Return from Extinction : les deux créatures doivent partager un type", () => {
    let g = toMain(newTestGame(2)), ids: string[], id: string;
    const elfe = (n: string) => fakeCard(n, { typeLine: "Creature — Elf", power: "1", toughness: "1" });
    [g, ids] = cimetiere(g, "p1", elfe("Elfe 1"), creature("Ours", 2, 2), elfe("Elfe 2"));
    [g, id] = lancer(g, real("Return from Extinction"), { B: 2, C: 2 });
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, modes: [1], targets: [carte(ids[0]!), carte(ids[1]!)] })).toBe(true);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, modes: [1], targets: [carte(ids[0]!), carte(ids[2]!)] }));
    expect(ids.map((c) => zone(g, c))).toEqual(["hand", "graveyard", "hand"]);
  });

  it("Corpse Dance : la créature du dessus du cimetière (la dernière arrivée)", () => {
    let g = toMain(newTestGame(2)), ids: string[], id: string;
    [g, ids] = cimetiere(g, "p1", creature("Ancienne", 2, 2), creature("Récente", 2, 2), swampCard);
    [g, id] = lancer(g, real("Corpse Dance"), { B: 1, C: 2 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(ids.map((c) => zone(g, c))).toEqual(["graveyard", "battlefield", "graveyard"]);
  });

  it("Roar of Reclamation : chaque joueur reprend ses artefacts sous son contrôle", () => {
    let g = toMain(newTestGame(2)), a: string[], b: string[], id: string;
    [g, a] = cimetiere(g, "p1", artifact("A", 1));
    [g, b] = cimetiere(g, "p2", artifact("B", 1));
    [g, id] = lancer(g, real("Roar of Reclamation"), { W: 2, C: 5 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect([g.cards[a[0]!]!.controllerId, g.cards[b[0]!]!.controllerId]).toEqual(["p1", "p2"]);
    expect([zone(g, a[0]!), zone(g, b[0]!)]).toEqual(["battlefield", "battlefield"]);
  });

  it("Magnetic Snuffler et Gryff's Boon : la carte revient attachée", () => {
    let g = toMain(newTestGame(2)), ids: string[], id: string, host: string;
    const epee = fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equip {1}" });
    [g, ids] = cimetiere(g, "p1", epee);
    [g, id] = lancer(g, real("Magnetic Snuffler"), { C: 5 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    if (g.pendingTriggerTargets) g = resolveAll(act(g, "p1", { type: "chooseTriggerTargets", targets: [carte(ids[0]!)] }));
    expect(g.cards[ids[0]!]!.attachedTo).toBe(id);

    let boon: string;
    [g, boon] = put(g, "p1", real("Gryff's Boon"), "graveyard");
    [g, host] = put(g, "p1", creature("Porteur", 2, 2));
    g = mana(g, "p1", { W: 1, C: 3 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: boon, index: 0, targets: [carte(host)] }));
    expect([zone(g, boon), g.cards[boon]!.attachedTo]).toEqual(["battlefield", host]);
  });

  it("Ashen Ghoul : seulement avec trois cartes de créature au-dessus de lui", () => {
    let g = toMain(newTestGame(2)), ghoul: string;
    [g, ghoul] = put(g, "p1", real("Ashen Ghoul"), "graveyard");
    [g] = cimetiere(g, "p1", creature("A", 1, 1), creature("B", 1, 1));
    const activable = () => {
      const h = structuredClone(mana(g, "p1", { B: 1 }));
      h.turn.step = "upkeep";
      return !refuse(h, "p1", { type: "activateAbility", cardId: ghoul, index: 0 });
    };
    expect(activable()).toBe(false);
    [g] = cimetiere(g, "p1", creature("C", 1, 1));
    expect(activable()).toBe(true);
  });
});
