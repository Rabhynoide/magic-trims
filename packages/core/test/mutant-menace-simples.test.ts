import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./mutant-menace-simples-oracle.json" with { type: "json" };

// Deck Mutant Menace (commandant The Wise Mothman) : cartes « simples » du Prompt moteur, avec leur texte Oracle exact.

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
type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; power?: string | null; toughness?: string | null };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, ...(c.power ? { power: c.power, toughness: c.toughness! } : {}) });
}
const shock = () => fakeCard("Shock", { typeLine: "Instant", oracleText: "Shock deals 2 damage to any target.", manaCost: "{R}", manaValue: 1 });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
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
function resolveAll(g: GameState, max = 100, pick?: (c: GameState["cards"][string]) => { kind: "player" | "card"; id: string }[]): GameState {
  for (let i = 0; i < max; i++) {
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [{ kind: "player", id: "p2" }] });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.replacementChoice || g.pendingCast) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function abilityIndex(g: GameState, cardId: string, part: string): number {
  const i = abilitiesOf(g.cardData[g.cards[cardId]!.cardId], g.cards[cardId]!.faceIndex).activated.findIndex((a) => a.text.includes(part));
  if (i < 0) throw new Error(`Capacité introuvable : ${part}`);
  return i;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const name = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;


describe("Mutant Menace : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

/** Remplit le dessus de la bibliothèque de `playerId` avec des cartes de types connus (la première est meulée en premier). */
function stack(g: GameState, playerId: string, types: string[]): GameState {
  g = structuredClone(g);
  const lib = g.players[playerId]!.zones.library;
  types.forEach((t, i) => {
    const cardId = g.cards[lib[i]!]!.cardId;
    g.cardData[cardId] = { ...fakeCard(`Carte ${i}`, { typeLine: t, manaValue: 0 }), id: cardId };
  });
  return g;
}
const millSpell = () => fakeCard("Mill", { typeLine: "Sorcery", oracleText: "Target player mills three cards.", manaCost: "{U}", manaValue: 1 });
function castMill(g: GameState, target = "p2"): GameState {
  let spell: string;
  g = resolveAll(g);
  [g, spell] = inHand(g, "p1", millSpell(), 1);
  g = mana(g, "p1", "U");
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: target }] });
  return resolveAll(g);
}

describe("Cartes meulées (événement « milled »)", () => {
  it("Glowing One : 1 PV par carte non-terrain meulée, par n'importe quel joueur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Glowing One"));
    g = stack(g, "p2", ["Creature — Bear", "Land", "Instant"]);
    const before = g.players.p1!.life;
    g = castMill(g);
    expect(g.players.p1!.life).toBe(before + 2);
    expect(g.players.p2!.milledThisTurn!.ids).toHaveLength(3);
  });

  it("Mirelurk Queen : pioche et marqueur, une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    let q: string;
    [g, q] = put(g, "p1", real("Mirelurk Queen"));
    g = stack(g, "p2", ["Creature — Bear", "Creature — Bear", "Land"]);
    const hand = g.players.p1!.zones.hand.length;
    g = castMill(g);
    expect(g.cards[q]!.counters["+1/+1"]).toBe(1);
    // Le sort quitte la main (−1) puis une carte est piochée (+1).
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    g = stack(g, "p2", ["Creature — Bear", "Creature — Bear", "Land"]);
    g = castMill(g);
    expect(g.cards[q]!.counters["+1/+1"]).toBe(1);
  });

  it("Mirelurk Queen : un mill de terrains seulement ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    let q: string;
    [g, q] = put(g, "p1", real("Mirelurk Queen"));
    g = stack(g, "p2", ["Land", "Land", "Land"]);
    g = castMill(g);
    expect(g.cards[q]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});
