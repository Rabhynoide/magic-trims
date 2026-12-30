import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import oracle from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

/** Les sept cartes simples du lot « précons à 100 % » : une par mécanisme. */
const CARTES = ["Shelob, Dread Weaver", "Ethereal Forager", "Ion Storm", "Path of the Pyromancer", "Saheeli, the Gifted", "Tegwyll's Scouring", "Varchild, Betrayer of Kjeldor"];

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (oracle as unknown as { cards: Record<string, { o?: string; t: string; c?: string | null }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o ?? "", manaCost: c.c ?? "", ...extra });
}

const bete = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Beast", power: "2", toughness: "2", manaCost: "{1}{G}", ...extra });

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

/** Résout la pile ; « may » accepté, choix de cartes : les premières proposées. */
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max; i++) {
    const q = g.replacementChoice;
    const enCours = g.stack.map((id) => g.cards[id]!);
    const carte = enCours.find((c) => c.cardChoice);
    const decide = enCours.find((c) => c.ability?.awaitingDecision);
    if (q) g = act(g, q.playerId, { type: "chooseReplacement", optionId: q.recommended });
    else if (carte) g = act(g, carte.cardChoice!.playerId ?? carte.controllerId, { type: "chooseCards", cardId: carte.instanceId, cardIds: carte.cardChoice!.options.slice(0, carte.cardChoice!.max) });
    else if (decide) g = act(g, decide.ability!.decider ?? decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: true });
    else if (g.priority && g.stack.length > 0) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const terrains = (g: GameState, playerId: string, color: string, n: number, start = 0): GameState => {
  for (let i = 0; i < n; i++) [g] = put(g, playerId, fakeCard(`T${color}${i}`, { typeLine: "Basic Land — Mountain", oracleText: `{T}: Add {${color}}.` }), start);
  return g;
};

describe("précons : sept cartes simples", () => {
  it("toutes sont gérées", () => {
    for (const n of CARTES) expect([n, cardSupport(real(n)).unknown]).toEqual([n, []]);
  });

  it("Path of the Pyromancer : défausse la main, {R} par carte, puis pioche ce nombre plus une", () => {
    let g = toMain(newTestGame(2));
    g = terrains(g, "p1", "R", 4);
    let sort: string;
    [g, sort] = inHand(g, "p1", real("Path of the Pyromancer", { manaCost: "{3}{R}" }));
    const autres = g.players.p1!.zones.hand.length - 1;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort }));
    expect(g.players.p1!.zones.hand.length).toBe(autres + 1);
    expect(g.players.p1!.manaPool.R).toBe(autres);
  });

  it("Ion Storm : retirer un marqueur +1/+1 ou charge, pas un autre", () => {
    let g = toMain(newTestGame(2));
    g = terrains(g, "p1", "R", 2);
    let storm: string, proie: string;
    [g, storm] = put(g, "p1", real("Ion Storm"));
    [g, proie] = put(g, "p1", bete("Porteur"));
    g.cards[proie]!.counters = { charge: 1, "-1/-1": 1 };
    const activer = (kind: string): GameAction => ({ type: "activateAbility", cardId: storm, index: 0, counters: [{ id: proie, kind }], targets: [{ kind: "player", id: "p2" }] });
    expect(refuse(g, "p1", activer("-1/-1"))).toMatch(/marqueur/);
    g = resolveAll(act(g, "p1", activer("charge")));
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[proie]!.counters.charge ?? 0).toBe(0);
  });

  it("Shelob : la créature adverse morte est exilée, puis renvoyée au cimetière en coût ou reprise sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    g = terrains(g, "p1", "B", 4);
    let shelob: string, victime: string;
    [g, shelob] = put(g, "p1", real("Shelob, Dread Weaver", { power: "3", toughness: "5", manaCost: "{3}{B}{G}" }));
    [g, victime] = put(g, "p2", bete("Victime", { manaValue: 2 }));
    g = resolveAll(act(g, "p2", { type: "moveCard", cardId: victime, to: "graveyard", force: true }));
    expect(g.cards[victime]!.zone).toBe("exile");
    const avant = g;
    // Deuxième capacité : X = 2, la carte revient engagée sous le contrôle de p1.
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: shelob, index: 1, x: 2, targets: [{ kind: "card", id: victime }] }));
    expect([g.cards[victime]!.zone, g.cards[victime]!.controllerId, g.cards[victime]!.tapped]).toEqual(["battlefield", "p1", true]);
    // Première capacité : la carte va au cimetière de son propriétaire (coût).
    g = resolveAll(act(avant, "p1", { type: "activateAbility", cardId: shelob, index: 0, exile: [victime] }));
    expect(g.cards[victime]!.zone).toBe("graveyard");
    expect(g.cards[shelob]!.counters["+1/+1"]).toBe(2);
  });

  it("Ethereal Forager : l'éphémère exilé par la fouille revient en main à l'attaque", () => {
    let g = toMain(newTestGame(2));
    g = terrains(g, "p1", "U", 5);
    let eclair: string, baleine: string;
    [g, eclair] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}" }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: eclair, to: "graveyard", force: true });
    [g, baleine] = inHand(g, "p1", real("Ethereal Forager", { power: "3", toughness: "3", manaCost: "{5}{U}" }));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: baleine, delve: [eclair] }));
    expect([g.cards[eclair]!.zone, g.cards[eclair]!.exiledWith]).toEqual(["exile", baleine]);
    delete g.cards[baleine]!.summoningSick;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: baleine, defender: "p2" }] }));
    expect(g.cards[eclair]!.zone).toBe("hand");
  });

  it("Tegwyll's Scouring : flash seulement en engageant trois créatures volantes", () => {
    let g = newTestGame(2);
    g = terrains(g, "p1", "B", 2);
    const oiseaux: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = put(g, "p1", bete(`Oiseau${i}`, { keywords: ["Flying"], oracleText: "Flying" }));
      g.cards[id]!.summoningSick = true;
      oiseaux.push(id);
    }
    let sort: string;
    [g, sort] = inHand(g, "p1", real("Tegwyll's Scouring", { manaCost: "{B}{B}" }));
    g = endTurn(g, "p1");
        expect(refuse(g, "p1", { type: "castSpell", cardId: sort })).toMatch(/flash/);
    g = act(g, "p1", { type: "castSpell", cardId: sort, flashTap: oiseaux });
    expect(oiseaux.map((id) => g.cards[id]!.tapped)).toEqual([true, true, true]);
    g = resolveAll(g);
    expect(oiseaux.map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(3);
  });

  it("Saheeli, the Gifted : le prochain sort a l'affinité pour les artefacts, lui seul", () => {
    let g = toMain(newTestGame(2));
    g = terrains(g, "p1", "R", 2);
    let saheeli: string, golem: string;
    [g, saheeli] = put(g, "p1", real("Saheeli, the Gifted", { manaCost: "{2}{U}{R}" }));
    g.cards[saheeli]!.counters.loyalty = 4;
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", fakeCard(`Babiole${i}`, { typeLine: "Artifact" }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: saheeli, index: 1 }));
    [g, golem] = inHand(g, "p1", fakeCard("Golem", { typeLine: "Artifact Creature — Golem", manaCost: "{5}", power: "5", toughness: "5" }));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: golem }));
    expect(g.cards[golem]!.zone).toBe("battlefield");
    expect(g.players.p1!.nextSpellGrants).toBeUndefined();
  });

  it("Varchild : les Survivants adverses ne bloquent pas et n'attaquent ni toi ni tes planeswalkers", () => {
    let g = toMain(newTestGame(3));
    let survivant: string;
    [g] = put(g, "p1", real("Varchild, Betrayer of Kjeldor", { power: "3", toughness: "3" }));
    [g, survivant] = put(g, "p2", bete("Survivant", { typeLine: "Creature — Survivor" }));
    g.cards[survivant]!.isToken = true;
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: survivant, defender: "p1" }] })).toMatch(/attaquer/);
    act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: survivant, defender: "p3" }] });
  });

  it("Jester's Scepter : le coût accepte une carte exilée face cachée avec le sceptre", () => {
    let g = toMain(newTestGame(2));
    g = terrains(g, "p1", "R", 2);
    let sceptre: string;
    const c = fakeCard("Jester's Scepter", { typeLine: "Artifact", oracleText: "{2}, {T}, Put a card exiled with this artifact into its owner's graveyard: Counter target spell if it has the same name as that card." });
    [g, sceptre] = put(g, "p1", c);
    let sort: string;
    [g, sort] = inHand(g, "p1", fakeCard("Cri", { typeLine: "Instant", manaCost: "" }));
    const cachee = g.players.p2!.zones.hand[1]!;
    g = act(g, "p2", { type: "moveCard", cardId: cachee, to: "exile", force: true });
    g.cards[cachee]!.faceDown = true;
    g.cards[cachee]!.exiledWith = sceptre;
    g.cardData[g.cards[cachee]!.cardId] = { ...fakeCard("Cri", { typeLine: "Instant" }), id: g.cards[cachee]!.cardId };
    g = act(g, "p1", { type: "castSpell", cardId: sort });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: sceptre, index: 0, exile: [cachee], targets: [{ kind: "card", id: sort }] }));
    expect([g.cards[cachee]!.zone, g.cards[sort]!.zone]).toEqual(["graveyard", "graveyard"]);
  });
});

