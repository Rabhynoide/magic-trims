import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte avec son texte Oracle exact (fichier des préconstruits). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const toEnd = (g: GameState) => act(g, "p1", { type: "nextStep", to: "end" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2" });

describe("Actions retardées à la prochaine étape de fin (603.7)", () => {
  it("les cartes à « at the beginning of the next end step » lues sont entièrement gérées", () => {
    for (const name of ["Flickerwisp", "Galepowder Mage", "Mistmeadow Witch", "Roon of the Hidden Realm", "Mystifying Maze"]) {
      const unknown = cardSupport(real(name)).unknown;
      expect(unknown.filter((u) => /next end step/i.test(u)), name).toEqual([]);
    }
  });

  it("Mistmeadow Witch : la créature exilée revient sous le contrôle de son propriétaire à la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let witch: string, victim: string;
    [g, witch] = put(g, "p1", real("Mistmeadow Witch", { power: "2", toughness: "2" }));
    [g, victim] = put(g, "p2", bear("Cible"), 1);
    g = mana(g, "p1", "WWUU");
    g = act(g, "p1", { type: "activateAbility", cardId: witch, index: 0, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("exile");
    g = toEnd(g);
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(g.cards[victim]!.controllerId).toBe("p2");
  });

  it("une capacité retardée créée pendant l'étape de fin attend l'étape de fin suivante (603.7b)", () => {
    let g = toMain(newTestGame(2));
    let witch: string, victim: string;
    [g, witch] = put(g, "p1", real("Mistmeadow Witch", { power: "2", toughness: "2" }));
    [g, victim] = put(g, "p2", bear("Cible"), 1);
    g = toEnd(g);
    g = mana(g, "p1", "WWUU");
    g = act(g, "p1", { type: "activateAbility", cardId: witch, index: 0, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("exile");
    expect(g.delayedTriggers).toHaveLength(1);
  });

  it("une capacité dont le contrôleur a quitté la partie disparaît (800.4a)", () => {
    let g = toMain(newTestGame(3));
    let witch: string, victim: string;
    [g, witch] = put(g, "p1", real("Mistmeadow Witch", { power: "2", toughness: "2" }));
    [g, victim] = put(g, "p2", bear("Cible"), 1);
    g = mana(g, "p1", "WWUU");
    g = act(g, "p1", { type: "activateAbility", cardId: witch, index: 0, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "concede" });
    expect(g.players.p1!.hasConceded).toBe(true);
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });

  it("Chandra, Flamecaller +1 : les deux Élémentaux sont exilés à la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let chandra: string;
    [g, chandra] = put(g, "p1", real("Chandra, Flamecaller", { loyalty: "4" }));
    g = act(g, "p1", { type: "activateAbility", cardId: chandra, index: 0 });
    g = resolveAll(g);
    const elementals = () => g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
    expect(elementals()).toHaveLength(2);
    g = toEnd(g);
    // 603.7 : une vraie capacité déclenchée (une seule pour les deux jetons), pas un effet appliqué sans pile.
    expect(g.stack).toHaveLength(1);
    expect(elementals()).toHaveLength(2);
    g = resolveAll(g);
    expect(elementals()).toHaveLength(0);
    expect(g.delayedTriggers).toBeUndefined();
  });

  it("Flickerwisp : le permanent exilé revient à la prochaine étape de fin, sous le contrôle de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let wisp: string, victim: string;
    [g, victim] = put(g, "p2", bear("Cible"), 1);
    [g, wisp] = inHand(g, "p1", real("Flickerwisp", { manaCost: "{1}{W}{W}", manaValue: 3, power: "3", toughness: "1", colors: ["W"] }));
    g = mana(g, "p1", "CWW");
    g = act(g, "p1", { type: "castSpell", cardId: wisp });
    for (let i = 0; i < 10 && g.cards[wisp]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    // Une seule cible légale : la capacité la choisit seule.
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("exile");
    g = toEnd(g);
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(g.cards[victim]!.controllerId).toBe("p2");
  });

});
