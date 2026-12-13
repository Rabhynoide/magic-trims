import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./tyranid-swarm-oracle.json" with { type: "json" };

// Deck Tyranid Swarm (commandant The Swarmlord) : cartes « simples » du Prompt moteur, avec leur texte Oracle exact.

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
type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; power?: string | null; toughness?: string | null };
const manaValueOf = (cost: string): number => (cost.match(/\{[^}]+\}/g) ?? []).reduce((n, s) => n + (/^\{(\d+)\}$/.test(s) ? parseInt(s.slice(1), 10) : /X/.test(s) ? 0 : 1), 0);
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: manaValueOf(c.manaCost), ...(c.power ? { power: c.power, toughness: c.toughness! } : {}) });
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
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.newTargets || g.cards[id]?.ability?.needsTargets); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
function abilityIndex(g: GameState, cardId: string, part: string): number {
  const i = abilitiesOf(g.cardData[g.cards[cardId]!.cardId], g.cards[cardId]!.faceIndex).activated.findIndex((a) => a.text.includes(part));
  if (i < 0) throw new Error(`Capacité introuvable : ${part}`);
  return i;
}

const name = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;


describe("Tyranid Swarm : cartes simples", () => {
  it("les cartes sont entièrement gérées", () => {
    const SKIP = new Set(["Mawloc", "Magus Lucea Kane"]); // fil Opus
    for (const c of deck as OracleCard[]) if (!SKIP.has(c.name)) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Ravenous (Aberrant, Tyrant Guard…)", () => {
  function cast(name: string, x: number): { g: GameState; id: string; hand: number } {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real(name));
    g = mana(g, "p1", "G".repeat(x + 3));
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x }));
    return { g, id, hand };
  }
  it("arrive avec X marqueurs +1/+1 et ne pioche pas si X < 5", () => {
    const { g, id, hand } = cast("Tyrant Guard", 3);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(3);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);
  });
  it("pioche une carte à l'arrivée si X vaut 5 ou plus", () => {
    const { g, id, hand } = cast("Aberrant", 5);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(5);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });
});

/** La capacité déclenchée en attente de cibles reçoit les cibles données, puis la pile se résout. */
function aim(g: GameState, targets: { kind: "player" | "card"; id: string }[], actor = "p1"): GameState {
  const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
  if (!waiting) throw new Error("Aucune capacité n'attend de cible");
  return resolveAll(act(g, actor, { type: "chooseTargets", cardId: waiting.instanceId, targets }));
}
const counters = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
const creatureCard = (n: string) => fakeCard(n, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });

describe("Tyranid Invasion", () => {
  it("crée autant de Tyranid Warrior 3/3 piétinement que d'adversaires", () => {
    let g = toMain(newTestGame(3));
    let id: string;
    [g, id] = inHand(g, "p1", real("Tyranid Invasion"));
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    const tokens = g.players.p1!.zones.battlefield.filter((c) => g.cardData[g.cards[c]!.cardId]!.name === "Tyranid Warrior");
    expect(tokens).toHaveLength(2);
    expect(hasKeyword(g, g.cards[tokens[0]!]!, "Trample")).toBe(true);
    expect(creatureStats(g, g.cards[tokens[0]!]!)).toMatchObject({ power: 3, toughness: 3 });
  });
});

describe("Malanthrope", () => {
  it("exile le cimetière du joueur ciblé et gagne un marqueur par carte de créature exilée", () => {
    let g = toMain(newTestGame(2));
    for (const n of ["A", "B"]) {
      let c: string;
      [g, c] = inHand(g, "p2", creatureCard(`Ours ${n}`));
      g = act(g, "p2", { type: "moveCard", cardId: c, to: "graveyard" });
    }
    let land: string;
    [g, land] = inHand(g, "p2", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "{T}: Add {G}." }));
    g = act(g, "p2", { type: "moveCard", cardId: land, to: "graveyard" });
    let m: string;
    [g, m] = put(g, "p1", real("Malanthrope"));
    g = aim(g, [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.zones.graveyard).toHaveLength(0);
    expect(counters(g, m)).toBe(2);
  });
});

describe("Haruspex", () => {
  it("{T}, retirer X marqueurs : ajoute X mana d'une même couleur", () => {
    let g = toMain(newTestGame(2));
    let h: string;
    [g, h] = put(g, "p1", real("Haruspex"));
    g = act(g, "p1", { type: "adjustCardCounter", cardId: h, kind: "+1/+1", delta: 3 });
    g = act(g, "p1", { type: "activateAbility", cardId: h, index: abilityIndex(g, h, "Devouring Monster"), x: 2, color: "G" });
    g = resolveAll(g);
    expect(counters(g, h)).toBe(1);
    expect(g.players.p1!.manaPool.G).toBe(2);
    expect(g.cards[h]!.tapped).toBe(true);
  });
});

describe("Hierophant Bio-Titan", () => {
  it("retirer des marqueurs +1/+1 de ses créatures réduit le coût de {2} chacun", () => {
    let g = toMain(newTestGame(2));
    let b: string, h: string;
    [g, b] = put(g, "p1", bear());
    g = act(g, "p1", { type: "adjustCardCounter", cardId: b, kind: "+1/+1", delta: 3 });
    [g, h] = inHand(g, "p1", real("Hierophant Bio-Titan"));
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: h })).not.toBe("");
    expect(refuse(g, "p1", { type: "castSpell", cardId: h, counterCost: [{ cardId: b, n: 4 }] })).not.toBe("");
    g = mana(g, "p1", "GGGG");
    g = act(g, "p1", { type: "castSpell", cardId: h, counterCost: [{ cardId: b, n: 3 }] });
    expect(counters(g, b)).toBe(0);
    g = resolveAll(g);
    expect(g.cards[h]!.zone).toBe("battlefield");
  });
});
