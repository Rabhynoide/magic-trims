import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./elven-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}
function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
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
const waiting = (g: GameState) =>
  g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const elf = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Elf Warrior", manaCost: "{G}", colors: ["G"], power: "1", toughness: "1", ...extra });
const bear = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", colors: ["G"], power: "2", toughness: "2", ...extra });
/** p1 déclare ses attaquants contre p2 (sans résoudre les déclencheurs). */
function declare(g: GameState, attackers: string[], defender = "p2"): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender })) });
}
const life = (g: GameState, p: string) => g.players[p]!.life;
const hand = (g: GameState, p: string) => g.players[p]!.zones.hand.length;
const bf = (g: GameState, p: string) => g.players[p]!.zones.battlefield;
void endTurn; void hasKeyword; void creatureStats; void toMain; void bear; void elf; void declare; void life; void hand; void bf; void resolveAll; void mana; void put; void inHand; void cardSupport; void describe; void expect; void it;

describe("Elven Empire : lecture", () => {
  it("état de la lecture (informatif)", () => {
    const rows = (deck as OracleCard[]).map((c) => `${c.name}: ${JSON.stringify(cardSupport(real(c.name)).unknown)}`);
    if (process.env.ELVEN_REPORT) console.log(rows.filter((r) => !r.endsWith("[]")).join("\n"));
  });
});

describe("Quantités « pour chaque » et « égal à »", () => {
  it("Dwynen : gagne 1 PV par Elfe attaquant, pas par Elfe resté au repos", () => {
    let g = newTestGame(2);
    let dwynen: string, a: string;
    [g, dwynen] = put(g, "p1", real("Dwynen, Gilt-Leaf Daen"));
    [g, a] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p1", elf("Elfe au repos"));
    [g] = put(g, "p1", bear("Ours"));
    const before = life(g, "p1");
    g = resolveAll(declare(g, [dwynen, a]));
    expect(life(g, "p1")).toBe(before + 2);
  });

  it("Rhys : gagne 1 PV par Elfe que vous contrôlez", () => {
    let g = newTestGame(2);
    let rhys: string;
    [g, rhys] = put(g, "p1", real("Rhys the Exiled"));
    [g] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p1", bear("Ours"));
    const before = life(g, "p1");
    g = resolveAll(declare(g, [rhys]));
    expect(life(g, "p1")).toBe(before + 2);
  });

  it("Wolverine Riders : un autre Elfe arrive, gagne des PV égaux à son endurance", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Wolverine Riders"));
    const before = life(g, "p1");
    [g] = put(g, "p1", elf("Elfe costaud", { power: "1", toughness: "4" }), 1);
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(before + 4);
    // Un non-Elfe ne déclenche rien.
    [g] = put(g, "p1", bear("Ours", { toughness: "5" }), 2);
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(before + 4);
  });

  it("Voice of Many : une carte par adversaire qui contrôle moins de créatures que vous", () => {
    let g = newTestGame(3);
    [g] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p2", bear("Ours de p2"));
    // p2 : 1 créature, p3 : aucune ; avec Voice of Many, p1 en a 2 : p2 et p3 en ont moins.
    const before = hand(g, "p1");
    [g] = put(g, "p1", real("Voice of Many"), 1);
    g = resolveAll(g);
    expect(hand(g, "p1")).toBe(before - 1 + 2);
    // Si l'adversaire en a autant, il ne compte plus.
    let h = newTestGame(2);
    [h] = put(h, "p2", bear("Ours de p2"));
    const hb = hand(h, "p1");
    [h] = put(h, "p1", real("Voice of Many"));
    h = resolveAll(h);
    expect(hand(h, "p1")).toBe(hb - 1);
  });

  it("Skemfar Shadowsage : X = le plus grand nombre de créatures qui partagent un type", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p1", elf("Elfe B"));
    [g] = put(g, "p1", bear("Ours"));
    let sage: string;
    [g, sage] = put(g, "p1", real("Skemfar Shadowsage"), 1);
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceId === sage)!;
    g = act(g, "p1", { type: "chooseModes", cardId: trigger.instanceId, modes: [0] } as GameAction);
    g = resolveAll(g);
    // Elfes : A, B et Skemfar (Elf Cleric) = 3.
    expect(life(g, "p2")).toBe(40 - 3);
    expect(life(g, "p1")).toBe(40);
  });

  it("Abomination of Llanowar : Elfes sur le champ de bataille + cartes d'Elfe au cimetière", () => {
    let g = newTestGame(2);
    let abo: string, dead: string;
    [g, abo] = put(g, "p1", real("Abomination of Llanowar"));
    expect(creatureStats(g, g.cards[abo]!)).toMatchObject({ power: 1, toughness: 1 });
    [g] = put(g, "p1", elf("Elfe A"), 1);
    [g, dead] = put(g, "p1", elf("Elfe mort"), 2);
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard" });
    expect(creatureStats(g, g.cards[abo]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(hasKeyword(g, g.cards[abo]!, "Vigilance")).toBe(true);
    expect(hasKeyword(g, g.cards[abo]!, "Menace")).toBe(true);
  });

  it("Jagged-Scar Archers : sa force = Elfes ; blesse une créature volante, pas les autres", () => {
    let g = newTestGame(2);
    let archers: string, flyer: string, walker: string;
    [g, archers] = put(g, "p1", real("Jagged-Scar Archers"));
    [g] = put(g, "p1", elf("Elfe A"), 1);
    [g, flyer] = put(g, "p2", bear("Oiseau", { keywords: ["Flying"], oracleText: "Flying", power: "1", toughness: "2" }));
    [g, walker] = put(g, "p2", bear("Ours", { toughness: "2" }), 1);
    expect(creatureStats(g, g.cards[archers]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(() => act(g, "p1", { type: "activateAbility", cardId: archers, index: 0, targets: [{ kind: "card", id: walker }] })).toThrow();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: archers, index: 0, targets: [{ kind: "card", id: flyer }] }));
    expect(g.cards[flyer]!.zone).toBe("graveyard");
  });
});

describe("Capacités de mana spéciales", () => {
  it("Elvish Archdruid : {G} par Elfe que vous contrôlez", () => {
    let g = newTestGame(2);
    let druid: string;
    [g, druid] = put(g, "p1", real("Elvish Archdruid"));
    [g] = put(g, "p1", elf("Elfe A"), 1);
    [g] = put(g, "p1", bear("Ours"), 2);
    g = act(g, "p1", { type: "activateAbility", cardId: druid, index: 0 });
    // Archdruid et Elfe A : 2 Elfes.
    expect(g.players.p1!.manaPool.G).toBe(2);
    expect(g.cards[druid]!.tapped).toBe(true);
  });

  it("Marwyn : autant de {G} que sa force (marqueurs compris)", () => {
    let g = newTestGame(2);
    let marwyn: string;
    [g, marwyn] = put(g, "p1", real("Marwyn, the Nurturer"));
    g = act(g, "p1", { type: "activateAbility", cardId: marwyn, index: 0 });
    expect(g.players.p1!.manaPool.G).toBe(1);
    // Un autre Elfe arrive : un marqueur +1/+1 sur Marwyn.
    let h = newTestGame(2);
    [h, marwyn] = put(h, "p1", real("Marwyn, the Nurturer"));
    [h] = put(h, "p1", elf("Elfe A"), 1);
    h = resolveAll(h);
    h = act(h, "p1", { type: "activateAbility", cardId: marwyn, index: 0 });
    expect(h.players.p1!.manaPool.G).toBe(2);
  });

  it("Wirewood Channeler : X mana d'une couleur, X = Elfes sur le champ de bataille (aussi chez l'adversaire)", () => {
    let g = newTestGame(2);
    let channeler: string;
    [g, channeler] = put(g, "p1", real("Wirewood Channeler"));
    [g] = put(g, "p2", elf("Elfe adverse"));
    [g] = put(g, "p2", bear("Ours"), 1);
    expect(() => act(g, "p1", { type: "activateAbility", cardId: channeler, index: 0 })).toThrow();
    g = act(g, "p1", { type: "activateAbility", cardId: channeler, index: 0, color: "U" });
    // Le Channeler lui-même est un Elfe, l'adversaire en a un autre.
    expect(g.players.p1!.manaPool.U).toBe(2);
  });
});
