import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { stateOf } from "../src/statics.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./fynn-v2-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };

/** Une carte du deck Fynn v2, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}

/** Met une carte de la main sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Remplace les cartes du dessus de la bibliothèque par celles voulues. */
function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  // S'arrête aussi sur une capacité qui attend ses cibles.
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen))) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const creature = (name: string, power: number, colors: string[] = ["G"], extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", manaValue: 2, manaCost: "{2}", power: String(power), toughness: "2", colors, ...extra });
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const toAttackers = (g: GameState) => act(g, "p1", { type: "nextStep", to: "declareAttackers" });

const waitingModes = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen);
const waitingTargets = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);

describe("Fynn v2 : animer, Aura, Équipement, terrains", () => {
  it("les six cartes sont entièrement lues", () => {
    for (const name of ["Scale Up", "Inkmoth Nexus", "Rancor", "Grafted Exoskeleton", "Bow of Nylea", "Boseiju, Who Endures"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Scale Up : une créature devient un Wurm vert 6/4 de base (bonus en plus), puis redevient elle-même", () => {
    let g = toMain(newTestGame(2));
    let elf: string, scale: string;
    [g, elf] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf Druid", power: "1", toughness: "1", colors: ["B"] }));
    g = structuredClone(g);
    g.cards[elf]!.counters["+1/+1"] = 1;
    [g, scale] = inHand(g, "p1", real("Scale Up"));
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: scale, targets: [{ kind: "card", id: elf }] }));
    expect(creatureStats(g, g.cards[elf]!)).toMatchObject({ power: 7, toughness: 5 });
    const st = stateOf(g, g.cards[elf]!);
    expect(st.subtypes).toEqual(["Wurm"]);
    expect(st.colors).toEqual(["G"]);
    g = endTurn(g, "p1");
    expect(creatureStats(g, g.cards[elf]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(stateOf(g, g.cards[elf]!).subtypes).toContain("Elf");
  });

  it("Scale Up avec surcharge : chaque créature que l'on contrôle", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, theirs: string, scale: string;
    [g, a] = put(g, "p1", creature("A", 1));
    [g, b] = put(g, "p1", creature("B", 3));
    [g, theirs] = put(g, "p2", creature("C", 1));
    [g, scale] = inHand(g, "p1", real("Scale Up"));
    g = mana(g, "p1", "GGGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: scale, alternative: true }));
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 6, toughness: 4 });
    expect(creatureStats(g, g.cards[b]!)).toMatchObject({ power: 6, toughness: 4 });
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 1, toughness: 2 });
  });

  it("Inkmoth Nexus : devient une créature-artefact 1/1 Phyrexian Blinkmoth avec vol et infection, reste un terrain", () => {
    let g = toMain(newTestGame(2));
    let nexus: string;
    [g, nexus] = put(g, "p1", real("Inkmoth Nexus"));
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: nexus, index: 0 }));
    const st = stateOf(g, g.cards[nexus]!);
    expect(st.types).toEqual(expect.arrayContaining(["Land", "Artifact", "Creature"]));
    expect(st.subtypes).toEqual(expect.arrayContaining(["Phyrexian", "Blinkmoth"]));
    expect(creatureStats(g, g.cards[nexus]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(hasKeyword(g, g.cards[nexus]!, "Flying")).toBe(true);
    expect(hasKeyword(g, g.cards[nexus]!, "Infect")).toBe(true);
    g = endTurn(g, "p1");
    expect(stateOf(g, g.cards[nexus]!).types).not.toContain("Creature");
  });

  it("Rancor : retourne dans la main de son propriétaire quand il va au cimetière depuis le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let bear: string, rancor: string;
    [g, bear] = put(g, "p1", creature("Ours", 2));
    [g, rancor] = inHand(g, "p1", real("Rancor"));
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: rancor, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[rancor]!.attachedTo).toBe(bear);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(4);
    expect(hasKeyword(g, g.cards[bear]!, "Trample")).toBe(true);
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[rancor]!.zone).toBe("hand");
  });

  it("Grafted Exoskeleton : +2/+2 et infection ; déplacé, il fait sacrifier la créature quittée", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, exo: string;
    [g, a] = put(g, "p1", creature("Premier", 2));
    [g, b] = put(g, "p1", creature("Second", 2));
    [g, exo] = put(g, "p1", real("Grafted Exoskeleton"));
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: exo, index: 0, targets: [{ kind: "card", id: a }] }));
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[a]!, "Infect")).toBe(true);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: exo, index: 0, targets: [{ kind: "card", id: b }] }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("battlefield");
    // L'Équipement détruit : la créature équipée est sacrifiée aussi (603.10a).
    g = act(g, "p1", { type: "moveCard", cardId: exo, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("graveyard");
  });

  it("Bow of Nylea : les attaquants ont le contact mortel ; mode 4, jusqu'à quatre cartes du cimetière au-dessous de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let bow: string, bear: string;
    [g, bow] = put(g, "p1", real("Bow of Nylea"));
    [g, bear] = put(g, "p1", creature("Ours", 2));
    const dead: string[] = [];
    for (let i = 0; i < 2; i++) {
      let id: string;
      [g, id] = put(g, "p1", creature(`Mort ${i}`, 1));
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
      dead.push(id);
    }
    const deadData = dead.map((id) => g.cards[id]!.cardId);
    g = mana(g, "p1", "GG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: bow, index: 0 }));
    g = act(g, "p1", { type: "chooseModes", cardId: waitingModes(g)!.instanceId, modes: [3] });
    const w = waitingTargets(g);
    if (w) g = act(g, "p1", { type: "chooseTargets", cardId: w.instanceId, targets: dead.map((id) => ({ kind: "card" as const, id })) });
    g = resolveAll(g);
    // 401.4 « in any order » : le propriétaire range les cartes ; ici, la seconde visée au-dessus de la première.
    const order = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(order.cardChoice).toMatchObject({ kind: "order", playerId: "p1" });
    expect([...order.cardChoice!.options].sort()).toEqual([...dead].sort());
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: order.instanceId, cardIds: [dead[1]!, dead[0]!] }));
    const lib = g.players.p1!.zones.library.map((id) => g.cards[id]!.cardId);
    expect(lib.slice(-2)).toEqual([deadData[1], deadData[0]]);
    expect(g.players.p1!.zones.graveyard).toEqual([]);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    expect(hasKeyword(g, g.cards[bear]!, "Deathtouch")).toBe(true);
  });

  it("Boseiju : canalisation moins chère par créature légendaire ; l'adversaire peut chercher un terrain avec un type de terrain de base", () => {
    let g = toMain(newTestGame(2));
    let land: string, boseiju: string;
    [g] = put(g, "p1", creature("Légende", 2, ["G"], { typeLine: "Legendary Creature — Elf" }));
    [g, land] = put(g, "p2", fakeCard("Terrain spécial", { typeLine: "Land" }));
    [g, boseiju] = inHand(g, "p1", real("Boseiju, Who Endures"));
    let ids: string[];
    [g, ids] = library(g, "p2", [fakeCard("Bayou", { typeLine: "Land — Swamp Forest" }), fakeCard("Désert", { typeLine: "Land — Desert" })]);
    // {1}{G} moins {1} : {G} suffit.
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: boseiju, index: 0, targets: [{ kind: "card", id: land }] }));
    expect(g.cards[boseiju]!.zone).toBe("graveyard");
    const top = g.cards[g.stack.find((id) => g.cards[id]!.cardChoice)!]!;
    expect(top.cardChoice?.playerId).toBe("p2");
    expect(top.cardChoice?.options).toEqual([ids[0]]);
    g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: top.instanceId, cardIds: [ids[0]!] }));
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.cards[ids[0]!]!.controllerId).toBe("p2");
    expect(g.cards[land]!.zone).toBe("graveyard");
  });
});
