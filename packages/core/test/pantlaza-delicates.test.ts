import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { playerHasHexproof } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Deck Pantlaza, Sun-Favored : les quatre cartes « délicates » (prévention 615, copie 707, flash accordé), avec leur texte Oracle exact.
const ORACLE: { name: string; typeLine: string; oracleText: string; manaCost: string; power?: string; toughness?: string; colors: string[] }[] = [
  { name: "Progenitor's Icon", typeLine: "Artifact", manaCost: "{3}", colors: [], oracleText: "As this artifact enters, choose a creature type.\n{T}: Add one mana of any color.\n{T}: The next spell of the chosen type you cast this turn can be cast as though it had flash." },
  { name: "Sunfrill Imitator", typeLine: "Creature — Dinosaur", manaCost: "{2}{G}", power: "3", toughness: "3", colors: ["G"], oracleText: "Whenever this creature attacks, you may have it become a copy of another target Dinosaur you control, except its name is Sunfrill Imitator and it has this ability." },
  { name: "Temple Altisaur", typeLine: "Creature — Dinosaur", manaCost: "{4}{W}", power: "3", toughness: "4", colors: ["W"], oracleText: "If a source would deal damage to another Dinosaur you control, prevent all but 1 of that damage." },
  { name: "Surge of Salvation", typeLine: "Instant", manaCost: "{W}", colors: ["W"], oracleText: "You and permanents you control gain hexproof until end of turn. Prevent all damage that black and/or red sources would deal to creatures you control this turn." },
];

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refused(g: GameState, actorId: string, action: GameAction): boolean {
  return !applyAction(g, { actorId, action }).ok;
}
const mvOf = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : 1), 0);
function real(name: string): CardData {
  const c = ORACLE.find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: mvOf(c.manaCost), colors: c.colors, ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
}
const dino = (name: string, p = 5, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Dinosaur", power: String(p), toughness: String(p), manaCost: "{1}{G}", manaValue: 2, colors: ["G"], ...extra });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });
const burn = (n: number, color: "R" | "G") => fakeCard(`Brûlure ${color}${n}`, { typeLine: "Instant", oracleText: `~ deals ${n} damage to target creature.`, manaCost: `{${color}}`, manaValue: 1, colors: [color] });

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
  g = structuredClone(g);
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
function settle(g: GameState, pick?: () => { kind: "card" | "player"; id: string }[], yes = true): GameState {
  for (let i = 0; i < 60; i++) {
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.() ?? [] });
      continue;
    }
    const decide = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (decide) {
      g = act(g, decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: yes });
      continue;
    }
    const p = pending(g);
    if (p) {
      g = act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: yes ? [p.instanceId] : [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
function cast(g: GameState, data: CardData, targets: { kind: "card" | "player"; id: string }[] = []): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", data);
  g = mana(g, "p1", data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))));
  g = act(g, "p1", { type: "castSpell", cardId: id, targets } as GameAction);
  return settle(g);
}
const damage = (g: GameState, id: string) => g.cards[id]!.damage ?? 0;

describe("Pantlaza (cartes délicates) : support", () => {
  for (const c of ORACLE) {
    it(`${c.name} est entièrement gérée`, () => {
      expect(cardSupport(real(c.name)).level).toBe("full");
    });
  }
});

describe("Temple Altisaur (615 : prévenir tout sauf 1)", () => {
  it("un autre Dinosaure ne subit qu'une blessure ; l'Altisaur et les non-Dinosaures subissent tout", () => {
    let g = toMain(newTestGame(2));
    let altisaur: string, rex: string, ours: string;
    [g, altisaur] = put(g, "p1", real("Temple Altisaur"));
    [g, rex] = put(g, "p1", dino("Rex", 6));
    [g, ours] = put(g, "p1", bear());
    g = cast(g, burn(5, "R"), [card(rex)]);
    expect(damage(g, rex)).toBe(1);
    g = cast(g, burn(1, "R"), [card(ours)]);
    expect(damage(g, ours)).toBe(1);
    g = cast(g, burn(3, "R"), [card(altisaur)]);
    expect(damage(g, altisaur)).toBe(3);
  });
});

describe("Surge of Salvation", () => {
  it("défense talismanique pour le joueur et ses permanents, prévention des sources noires et/ou rouges vers ses créatures", () => {
    let g = toMain(newTestGame(2));
    let ours: string, rex: string;
    [g, ours] = put(g, "p1", bear());
    [g, rex] = put(g, "p1", dino("Rex", 6));
    g = cast(g, real("Surge of Salvation"));
    expect(playerHasHexproof(g, "p1")).toBe(true);
    expect(playerHasHexproof(g, "p2")).toBe(false);
    expect(hasKeyword(g, g.cards[ours]!, "Hexproof")).toBe(true);
    g = cast(g, burn(3, "R"), [card(ours)]);
    expect(damage(g, ours)).toBe(0);
    g = cast(g, burn(3, "G"), [card(rex)]);
    expect(damage(g, rex)).toBe(3);
  });
});

describe("Progenitor's Icon", () => {
  it("le prochain sort du type choisi se lance comme s'il avait le flash, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let icon: string;
    [g, icon] = put(g, "p1", real("Progenitor's Icon"));
    g = structuredClone(g);
    g.cards[icon]!.chosenType = "Dinosaur";
    g = act(g, "p1", { type: "activateAbility", cardId: icon, index: 0 });
    g = settle(g);
    g = act(g, "p1", { type: "nextStep" });
    expect(g.turn.step).not.toBe("main1");
    let b: string, d1: string, d2: string;
    [g, b] = inHand(g, "p1", bear(), 0);
    g = mana(g, "p1", "CG");
    expect(refused(g, "p1", { type: "castSpell", cardId: b })).toBe(true);
    [g, d1] = inHand(g, "p1", dino("Raptor", 3), 1);
    g = act(g, "p1", { type: "castSpell", cardId: d1 });
    g = settle(g);
    expect(g.cards[d1]!.zone).toBe("battlefield");
    [g, d2] = inHand(g, "p1", dino("Raptor 2", 3), 2);
    g = mana(g, "p1", "CG");
    expect(refused(g, "p1", { type: "castSpell", cardId: d2 })).toBe(true);
  });
});

describe("Sunfrill Imitator (707.9 : copie sauf le nom, avec cette capacité)", () => {
  it("en attaquant, devient une copie d'un autre Dinosaure, garde son nom et sa capacité", () => {
    let g = toMain(newTestGame(2));
    let imitator: string, rex: string;
    [g, imitator] = put(g, "p1", real("Sunfrill Imitator"));
    [g, rex] = put(g, "p1", dino("Rex", 7, { oracleText: "Trample" }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: imitator, defender: "p2" }] });
    g = settle(g, () => [card(rex)]);
    const data = g.cardData[g.cards[imitator]!.cardId]!;
    expect(data.name).toBe("Sunfrill Imitator");
    expect(creatureStats(g, g.cards[imitator]!).power).toBe(7);
    expect(hasKeyword(g, g.cards[imitator]!, "Trample")).toBe(true);
    expect(data.oracleText).toMatch(/become a copy of another target Dinosaur/);
    expect(g.combat?.attackers[imitator]).toBe("p2");
  });
  it("refuser : rien ne change", () => {
    let g = toMain(newTestGame(2));
    let imitator: string, rex: string;
    [g, imitator] = put(g, "p1", real("Sunfrill Imitator"));
    [g, rex] = put(g, "p1", dino("Rex", 7));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: imitator, defender: "p2" }] });
    g = settle(g, () => [card(rex)], false);
    expect(creatureStats(g, g.cards[imitator]!).power).toBe(3);
  });
});
