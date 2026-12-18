import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const waiting = (g: GameState) =>
  g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(keepTriggerOrder(g), g.priority!.playerId, { type: "passPriority" });
  return g;
}

/** Résout tout, en acceptant les choix « may ». */
function settle(g: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    g = resolveAll(g);
    const t = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (!t) return g;
    g = act(g, t.controllerId, { type: "decideOptional", cardId: t.instanceId, accept: true });
  }
  return g;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const bear = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

const ORACLE: Record<string, { typeLine: string; oracleText: string; power?: string; toughness?: string }> = {
  "Yuma, Proud Protector": { typeLine: "Legendary Creature — Human Druid", power: "3", toughness: "3", oracleText: "Whenever a Desert card is put into your graveyard from anywhere, create a 4/2 green Plant Warrior creature token with reach." },
  "God-Eternal Oketra": { typeLine: "Legendary Creature — Zombie God", power: "3", toughness: "6", oracleText: "Double strike\nWhenever you cast a creature spell, create a 4/4 black Zombie Warrior creature token with vigilance.\nWhen God-Eternal Oketra dies or is put into exile from the battlefield, you may put it into its owner's library third from the top." },
  "Psychomancer": { typeLine: "Creature — Human Wizard", power: "2", toughness: "2", oracleText: "Harbinger of Despair — Whenever this creature or another nontoken artifact you control is put into a graveyard from the battlefield or is put into exile from the battlefield, target opponent loses 1 life." },
  "Shard of the Void Dragon": { typeLine: "Artifact Creature — Dragon", power: "4", toughness: "4", oracleText: "Matter Absorption — Whenever an artifact is put into a graveyard from the battlefield or is put into exile from the battlefield, put two +1/+1 counters on this creature." },
  "Kothophed, Soul Hoarder": { typeLine: "Legendary Creature — Demon", power: "6", toughness: "6", oracleText: "Flying\nWhenever a permanent owned by another player is put into a graveyard from the battlefield, you draw a card and you lose 1 life." },
  "Centaur Vinecrasher": { typeLine: "Creature — Plant Elemental Centaur", power: "3", toughness: "3", oracleText: "Trample\nThis creature enters with a number of +1/+1 counters on it equal to the number of land cards in all graveyards.\nWhenever a land card is put into a graveyard from anywhere, you may pay {G}{G}. If you do, return this card from your graveyard to your hand." },
  "Boneyard Scourge": { typeLine: "Creature — Zombie Dragon", power: "4", toughness: "3", oracleText: "Flying\nWhenever a Dragon you control dies while this card is in your graveyard, you may pay {1}{B}. If you do, return this card from your graveyard to the battlefield." },
};
const carte = (name: string) => fakeCard(name, ORACLE[name]!);

describe("Mort et départ du champ de bataille : conditions restantes des préconstruits", () => {
  it("les déclencheurs sont lus", () => {
    for (const name of ["Yuma, Proud Protector", "God-Eternal Oketra", "Psychomancer", "Shard of the Void Dragon", "Kothophed, Soul Hoarder", "Boneyard Scourge"]) {
      expect(cardSupport(carte(name)).unknown.filter((u) => /dies|put into|graveyard/i.test(u)), name).toEqual([]);
    }
    expect(cardSupport(carte("Centaur Vinecrasher")).unknown.filter((u) => /Whenever a land card/.test(u))).toEqual([]);
  });

  it("Kothophed : pioche quand un permanent d'un autre joueur va au cimetière, pas un des siens", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Kothophed, Soul Hoarder"));
    let mine: string;
    let theirs: string;
    [g, mine] = put(g, "p1", bear("Mon ours"), 0);
    [g, theirs] = put(g, "p2", bear("Ours adverse"), 0);
    const hand0 = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: mine, to: "graveyard", force: true });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand0);
    g = act(g, "p1", { type: "moveCard", cardId: theirs, to: "graveyard", force: true });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand0 + 1);
    expect(g.players.p1!.life).toBe(39);
  });

  it("Yuma : un jeton quand une carte Désert va dans votre cimetière", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Yuma, Proud Protector"));
    let desert: string;
    [g, desert] = put(g, "p1", fakeCard("Sandstone", { typeLine: "Land — Desert", oracleText: "" }), 0);
    let forest: string;
    [g, forest] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "" }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: forest, to: "graveyard", force: true });
    g = settle(g);
    expect(Object.values(g.cards).filter((c) => c.isToken && c.zone === "battlefield")).toHaveLength(0);
    g = act(g, "p1", { type: "moveCard", cardId: desert, to: "graveyard", force: true });
    g = settle(g);
    expect(Object.values(g.cards).filter((c) => c.isToken && c.zone === "battlefield")).toHaveLength(1);
  });

  it("Psychomancer : l'adversaire perd 1 point de vie quand un artefact non-jeton est mis au cimetière ou exilé", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Psychomancer"));
    let a: string;
    let b: string;
    [g, a] = put(g, "p1", fakeCard("Bijou", { typeLine: "Artifact", oracleText: "" }), 0);
    [g, b] = put(g, "p1", fakeCard("Anneau", { typeLine: "Artifact", oracleText: "" }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    g = settle(g);
    expect(g.players.p2!.life).toBe(39);
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "exile", force: true });
    g = settle(g);
    expect(g.players.p2!.life).toBe(38);
  });

  it("God-Eternal Oketra : revient en troisième position de la bibliothèque, qu'elle meure ou soit exilée", () => {
    for (const to of ["graveyard", "exile"] as const) {
      let g = newTestGame(2);
      let id: string;
      [g, id] = put(g, "p1", carte("God-Eternal Oketra"));
      g = act(g, "p1", { type: "moveCard", cardId: id, to, force: true });
      g = settle(g);
      const lib = g.players.p1!.zones.library;
      const dans = lib.findIndex((x) => g.cardData[g.cards[x]!.cardId]?.name === "God-Eternal Oketra");
      expect(dans, to).toBe(2);
    }
  });

  it("Boneyard Scourge : ne se déclenche pas sur sa propre mort", () => {
    let g = newTestGame(2);
    let id: string;
    [g, id] = put(g, "p1", carte("Boneyard Scourge"));
    g = structuredClone(g);
    g = act(g, "p1", { type: "adjustMana", mana: "B", delta: 1 });
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = settle(g);
    expect(g.cards[id]!.zone).toBe("graveyard");
  });
});
