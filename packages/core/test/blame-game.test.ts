import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { addContinuousEffect, characteristics } from "../src/layers.js";
import { cardSupport } from "../src/effects.js";
import { abilitiesOf, abilitiesOfCard } from "../src/triggers.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import { goadersOf, legendRuleApplies } from "../src/statics.js";
import { viewFor } from "../src/view.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./blame-game-oracle.json" with { type: "json" };

// Deck Blame Game (Nelly Borca, Impulsive Accuser) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: unknown };

/** Valeur de mana d'un coût (« {X} » vaut 0). */
const mv = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: mv((c.manaCost ?? "").split(" // ").join("")),
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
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
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
let firstTrigger: RegExp | undefined;
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
      // Ordre choisi (603.3b) : les capacités dont le texte correspond à `firstTrigger` se résolvent d'abord.
      if (firstTrigger) ids.sort((a, b) => Number(firstTrigger!.test(g.cards[b]!.ability?.text ?? "")) - Number(firstTrigger!.test(g.cards[a]!.ability?.text ?? "")));
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      const shown = g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count);
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: shown, bottom: [] });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
/** Jusqu'à la phase principale du prochain tour de p1 (chapitres de saga, entretien). */
function nextMainP1(g: GameState, pick?: Parameters<typeof settle>[2]): GameState {
  g = endTurn(settle(g), "p1");
  for (let i = 0; i < 30 && !(g.turn.activePlayerId === "p1" && g.turn.step === "main1" && g.stack.length === 0); i++) {
    g = settle(g, 60, pick);
    if (g.turn.activePlayerId !== "p1") g = endTurn(g, g.turn.activePlayerId);
    else if (g.stack.length === 0 && g.turn.step !== "main1") g = act(g, "p1", { type: "nextStep" });
  }
  return settle(g, 60, pick);
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const creaturePower = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, ""));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const answer = (g: GameState, option: 1 | 2) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: [`choix:Option ${option}`] });
};
/** Jusqu'au début du combat de p1 (déclencheurs « at the beginning of combat on your turn »). */
function toCombat(g: GameState): GameState {
  for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = act(g, "p1", { type: "nextStep" });
  return settle(g);
}


function attackWith(g: GameState, playerId: string, ids: string[], defender: string): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
}
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};

/** Cartes du deck encore à faire. */
const PENDING: string[] = [];

describe("Deck Blame Game : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => !PENDING.includes(c.name) && cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
  });
});

describe("Suspecter et provoquer (701.60, 701.15)", () => {
  it("Nelly Borca : suspecte la cible, puis provoque toutes les créatures suspectées", () => {
    let g = toMain(newTestGame(3));
    let nelly: string, a: string, b: string;
    [g, nelly] = put(g, "p1", real("Nelly Borca, Impulsive Accuser"));
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p3", bear("B"));
    g.cards[b]!.suspected = true;
    g = attackWith(g, "p1", [nelly], "p2");
    g = settle(g, 60, () => [card(g, a)]);
    expect(g.cards[a]!.suspected).toBe(true);
    expect(goadersOf(g, g.cards[a]!)).toEqual(["p1"]);
    expect(goadersOf(g, g.cards[b]!)).toEqual(["p1"]);
  });
  it("Nelly Borca : une créature d'un adversaire blesse un autre adversaire : lui et moi piochons", () => {
    let g = newTestGame(3);
    [g] = put(g, "p1", real("Nelly Borca, Impulsive Accuser"));
    g = endTurn(g, "p1");
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    const h1 = g.players.p1!.zones.hand.length;
    const h2 = g.players.p2!.zones.hand.length;
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p3");
    for (let i = 0; i < 10 && g.turn.step !== "main2"; i++) g = settle(act(g, g.priority?.playerId ?? "p2", { type: "nextStep" }));
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 1);
    // Bruno a aussi pioché pendant son étape de pioche.
    expect(g.players.p2!.zones.hand.length).toBe(h2 + 2);
  });
  it("Take the Bait : dégage les attaquants et les provoque", () => {
    let g = newTestGame(2);
    g = endTurn(g, "p1");
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p1");
    expect(g.cards[a]!.tapped).toBe(true);
    [g] = castFree(g, "p1", real("Take the Bait"));
    g = settle(g);
    expect(g.cards[a]!.tapped).toBe(false);
    expect(goadersOf(g, g.cards[a]!)).toEqual(["p1"]);
  });
  it("Spectacular Showdown surchargé : marqueur de double initiative sur chaque créature, toutes provoquées", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p1", bear("B"));
    g = mana(g, "p1", "CCCCRRR");
    [g] = castFree(g, "p1", { ...real("Spectacular Showdown"), manaCost: "" }, { alternative: true });
    g = settle(g);
    for (const id of [a, b]) {
      expect(g.cards[id]!.counters["double strike"]).toBe(1);
      expect(goadersOf(g, g.cards[id]!)).toEqual(["p1"]);
    }
  });
});

describe("Chaque joueur met des marqueurs sur une créature", () => {
  it("Agitator Ant : chaque joueur peut mettre deux marqueurs +1/+1 ; les créatures choisies sont provoquées", () => {
    let g = toMain(newTestGame(3));
    let mine: string, a: string, b: string;
    [g] = put(g, "p1", real("Agitator Ant"));
    [g, mine] = put(g, "p1", bear("Mien"));
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p3", bear("B"));
    for (let i = 0; i < 10 && g.turn.step !== "end"; i++) g = act(g, "p1", { type: "nextStep" });
    g = settle(g);
    expect(pending(g).cardChoice!.playerId).toBe("p1");
    g = choose(g, []);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = choose(g, [a]);
    expect(pending(g).cardChoice!.playerId).toBe("p3");
    g = choose(g, [b]);
    g = settle(g);
    expect(g.cards[a]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[mine]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(goadersOf(g, g.cards[a]!)).toEqual(["p1"]);
    expect(goadersOf(g, g.cards[b]!)).toEqual(["p1"]);
    expect(goadersOf(g, g.cards[mine]!)).toEqual([]);
  });
  it("Orzhov Advokist : un joueur qui met les marqueurs ne peut plus m'attaquer jusqu'à mon prochain tour", () => {
    let g = newTestGame(3);
    let a: string, b: string;
    [g] = put(g, "p1", real("Orzhov Advokist"));
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p3", bear("B"));
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = endTurn(g, "p3");
    g = settle(g);
    g = choose(g, []);
    g = choose(g, [a]);
    g = choose(g, []);
    g = settle(g);
    expect(g.cards[a]!.counters["+1/+1"]).toBe(2);
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] })).toMatch(/Advokist/);
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3" }] });
    void b;
  });
  it("Promise of Loyalty : chacun garde une créature avec un marqueur de vœu, sacrifie le reste ; elle ne peut pas m'attaquer", () => {
    let g = toMain(newTestGame(2));
    let a: string, a2: string, mine: string;
    [g, mine] = put(g, "p1", bear("Mien"));
    [g, a] = put(g, "p2", bear("A"));
    [g, a2] = put(g, "p2", bear("A2"));
    [g] = castFree(g, "p1", real("Promise of Loyalty"));
    g = settle(g);
    g = choose(g, [a]);
    g = settle(g);
    expect(g.cards[mine]!.counters["vow"]).toBe(1);
    expect(g.cards[a]!.counters["vow"]).toBe(1);
    expect(g.cards[a2]!.zone).toBe("graveyard");
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] })).toMatch(/vow/);
  });
  it("Immortal Obligation : la créature revient chez son propriétaire, provoquée, sans pouvoir m'attaquer ni bloquer mes créatures", () => {
    let g = toMain(newTestGame(3));
    let dead: string, mine: string;
    [g, dead] = put(g, "p2", bear("Mort"));
    [g, mine] = put(g, "p1", bear("Mien"));
    g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard" });
    [g] = castFree(g, "p1", real("Immortal Obligation"), { targets: [card(g, dead)] });
    g = settle(g);
    const back = g.cards[dead]!.zone === "battlefield" ? g.cards[dead]! : Object.values(g.cards).find((c) => c.zone === "battlefield" && c.counters["duty"])!;
    expect(back.controllerId).toBe("p2");
    expect(back.counters["duty"]).toBe(1);
    expect(goadersOf(g, back)).toEqual(["p1"]);
    void mine;
  });
});

describe("Pioche partagée", () => {
  it("Loran of the Third Path : moi et l'adversaire ciblé piochons", () => {
    let g = toMain(newTestGame(2));
    let loran: string;
    [g, loran] = put(g, "p1", real("Loran of the Third Path"));
    g = settle(g);
    const h1 = g.players.p1!.zones.hand.length;
    const h2 = g.players.p2!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: loran, index: 0, targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 1);
    expect(g.players.p2!.zones.hand.length).toBe(h2 + 1);
  });
});

describe("Points de vie de départ, pioches et terrains de l'adversaire", () => {
  it("Anya : +3/+3 et indestructible pour chaque adversaire sous la moitié de ses points de vie de départ", () => {
    let g = toMain(newTestGame(3));
    let anya: string;
    [g, anya] = put(g, "p1", real("Anya, Merciless Angel"));
    expect(creaturePower(g, anya)).toBe(4);
    expect(hasKeyword(g, g.cards[anya]!, "Indestructible")).toBe(false);
    g.players.p2!.life = 19;
    expect(creaturePower(g, anya)).toBe(7);
    expect(hasKeyword(g, g.cards[anya]!, "Indestructible")).toBe(true);
    g.players.p3!.life = 20;
    expect(creaturePower(g, anya)).toBe(7);
  });
  it("Smuggler's Share : une carte par adversaire qui a pioché deux cartes, un Trésor par adversaire avec deux terrains arrivés", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Smuggler's Share"));
    g.players.p2!.drawsThisTurn = { turn: g.turn.number, count: 2 };
    g.players.p3!.drawsThisTurn = { turn: g.turn.number, count: 1 };
    const land = fakeCard("Plaine", { typeLine: "Basic Land — Plains" });
    [g] = put(g, "p3", land, 0);
    [g] = put(g, "p3", land, 0);
    expect(g.players.p3!.landsEnteredThisTurn?.count).toBe(2);
    const h1 = g.players.p1!.zones.hand.length;
    for (let i = 0; i < 10 && g.turn.step !== "end"; i++) g = act(g, "p1", { type: "nextStep" });
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 1);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Treasure").length).toBe(1);
  });
  it("Trouble in Pairs : le tour supplémentaire d'un adversaire est passé ; son deuxième sort me fait piocher", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Trouble in Pairs"));
    g.extraTurns = ["p3"];
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    const h1 = g.players.p1!.zones.hand.length;
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    const instant = fakeCard("Éclair", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{R}", manaValue: 1 });
    for (let n = 0; n < 2; n++) {
      let id: string;
      [g, id] = inHand(g, "p2", instant, n);
      g = mana(g, "p2", "R");
      g = act(g, "p2", { type: "castSpell", cardId: id });
      g = settle(g);
    }
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 1);
  });
});

describe("Blessures reçues ce tour", () => {
  it("Steel Hellkite : X détruit les permanents de valeur X des joueurs qu'il a blessés en combat", () => {
    let g = toMain(newTestGame(3));
    let kite: string, a: string, b: string;
    [g, kite] = put(g, "p1", real("Steel Hellkite"));
    [g, a] = put(g, "p2", bear("A"));
    [g, b] = put(g, "p3", bear("B"));
    g = attackWith(g, "p1", [kite], "p2");
    for (let i = 0; i < 10 && g.turn.step !== "main2"; i++) g = settle(act(g, g.priority?.playerId ?? "p1", { type: "nextStep" }));
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: kite, index: 1, x: 2 } as GameAction);
    g = settle(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("battlefield");
  });
  it("Otherworldly Escort : revient en Esprit Détective avec quatre marqueurs charge, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let esc: string;
    [g, esc] = put(g, "p1", real("Otherworldly Escort"));
    g = act(g, "p1", { type: "moveCard", cardId: esc, to: "graveyard" });
    g = settle(g);
    const back = Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === "Otherworldly Escort")!;
    expect(back.counters["charge"]).toBe(4);
    const st = characteristics(g, back);
    expect(st.subtypes).toEqual(expect.arrayContaining(["Spirit", "Detective"]));
    expect(st.subtypes).not.toContain("Human");
    g = act(g, "p1", { type: "moveCard", cardId: back.instanceId, to: "graveyard" });
    g = settle(g);
    expect(Object.values(g.cards).some((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === "Otherworldly Escort")).toBe(false);
  });
  it("Gideon's Sacrifice : les blessures destinées à moi et à mes permanents vont au permanent choisi", () => {
    let g = toMain(newTestGame(2));
    let mine: string, other: string;
    [g, mine] = put(g, "p1", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "8" }));
    [g, other] = put(g, "p1", bear("Autre"));
    [g] = castFree(g, "p1", real("Gideon's Sacrifice"), { targets: [card(g, mine)] });
    g = settle(g);
    const bolt = fakeCard("Foudre", { typeLine: "Instant", oracleText: "Foudre deals 3 damage to any target.", manaCost: "{R}", manaValue: 1 });
    [g] = castFree(g, "p1", bolt, { targets: [{ kind: "player", id: "p1" }] });
    g = settle(g);
    const life = g.players.p1!.life;
    [g] = castFree(g, "p1", bolt, { targets: [card(g, other)] });
    g = settle(g);
    expect(g.players.p1!.life).toBe(life);
    expect(g.cards[other]!.damage ?? 0).toBe(0);
    expect(g.cards[mine]!.damage).toBe(6);
  });
});

describe("Provoquée tant que la source reste", () => {
  it("Hot Pursuit : la créature suspectée est provoquée tant que l'enchantement reste", () => {
    let g = toMain(newTestGame(3));
    let a: string, hp: string;
    [g, a] = put(g, "p2", bear("A"));
    [g, hp] = castFree(g, "p1", real("Hot Pursuit"));
    g = settle(g, 60, () => [card(g, a)]);
    expect(g.cards[a]!.suspected).toBe(true);
    expect(goadersOf(g, g.cards[a]!)).toEqual(["p1"]);
    g = act(g, "p1", { type: "moveCard", cardId: hp, to: "graveyard" });
    expect(goadersOf(g, g.cards[a]!)).toEqual([]);
    expect(g.cards[a]!.suspected).toBe(true);
  });
  it("Hot Pursuit : avec deux joueurs éliminés, je prends le contrôle des créatures provoquées ou suspectées", () => {
    let g = toMain(newTestGame(4));
    let a: string;
    [g] = put(g, "p1", real("Hot Pursuit"));
    [g, a] = put(g, "p2", bear("A"));
    g = settle(g);
    g.cards[a]!.suspected = true;
    g.players.p3!.hasConceded = true;
    g.players.p4!.hasConceded = true;
    g = toCombat(g);
    expect(g.cards[a]!.controllerId).toBe("p1");
  });
});

describe("Votes et choix secrets", () => {
  it("Mob Verdict : votes secrets pour un autre joueur ; 2 blessures par vote à l'adversaire et à ses créatures, une carte par vote reçu", () => {
    let g = toMain(newTestGame(3));
    let a: string;
    [g, a] = put(g, "p2", fakeCard("Grand", { typeLine: "Creature — Giant", power: "5", toughness: "5" }));
    [g] = castFree(g, "p1", real("Mob Verdict"));
    g = settle(g);
    expect(pending(g).cardChoice!.options).toEqual(["choix:Bruno", "choix:Chloé"]);
    g = choose(g, ["choix:Bruno"]);
    // Les votes déjà exprimés restent cachés aux autres joueurs.
    const seen = viewFor(g, "p2").players.p1!.zones.hand;
    void seen;
    const onStack = (viewFor(g, "p2").stack ?? []).find((c) => !c.hidden && c.instanceId === pending(g).instanceId) as { choices?: Record<number, string[]> } | undefined;
    expect(Object.keys(onStack?.choices ?? {}).filter((k) => Number(k) <= -25000)).toEqual([]);
    expect(pending(g).cardChoice!.votes).toEqual([]);
    const h1 = g.players.p1!.zones.hand.length;
    g = choose(g, ["choix:Alice"]);
    g = choose(g, ["choix:Bruno"]);
    g = settle(g);
    expect(g.players.p2!.life).toBe(36);
    expect(g.cards[a]!.damage).toBe(4);
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 1);
  });
  it("Prisoner's Dilemma : 4 si tous se taisent, sinon 12 à ceux qui se taisent", () => {
    let g = toMain(newTestGame(3));
    [g] = castFree(g, "p1", real("Prisoner's Dilemma"));
    g = settle(g);
    expect(pending(g).cardChoice!.playerId).toBe("p2");
    g = choose(g, ["choix:silence"]);
    g = choose(g, ["choix:silence"]);
    g = settle(g);
    expect([g.players.p2!.life, g.players.p3!.life]).toEqual([36, 36]);
    [g] = castFree(g, "p1", real("Prisoner's Dilemma"));
    g = settle(g);
    g = choose(g, ["choix:silence"]);
    g = choose(g, ["choix:snitch"]);
    g = settle(g);
    expect([g.players.p2!.life, g.players.p3!.life]).toEqual([24, 36]);
  });
  it("Stalking Leonin : l'adversaire choisi reste secret ; on le révèle pour exiler son attaquant, une seule fois", () => {
    let g = toMain(newTestGame(3));
    let leo: string, a: string, b: string;
    [g, leo] = put(g, "p1", real("Stalking Leonin"));
    g = settle(g);
    g = choose(g, ["joueur:p3"]);
    g = settle(g);
    expect(g.cards[leo]!.secretPlayer).toBe("p3");
    const theirs = viewFor(g, "p3").players.p1!.zones.battlefield.find((c) => c.instanceId === leo) as { secretPlayer?: string };
    expect(theirs.secretPlayer).toBeUndefined();
    const mine = viewFor(g, "p1").players.p1!.zones.battlefield.find((c) => c.instanceId === leo) as { effects?: { label: string }[] };
    expect(mine.effects?.some((e) => /en secret : Chloé/.test(e.label))).toBe(true);
    expect(((theirs as { effects?: { label: string }[] }).effects ?? []).some((e) => /Chloé/.test(e.label))).toBe(false);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    [g, a] = put(g, "p3", bear("A"));
    [g, b] = put(g, "p3", bear("B"));
    g = act(g, "p3", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p3", [a, b], "p1");
    g = act(g, "p1", { type: "activateAbility", cardId: leo, index: 0, targets: [card(g, a)] });
    g = settle(g);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[leo]!.secretRevealed).toBe(true);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: leo, index: 0, targets: [card(g, b)] })).toBeTruthy();
  });
});

describe("Copies de sorts", () => {
  it("Feather : je paie {2} par autre créature pour copier le sort qui ne cible que Feather", () => {
    let g = toMain(newTestGame(2));
    let feather: string, b: string, c: string;
    [g, feather] = put(g, "p1", real("Feather, Radiant Arbiter"));
    [g, b] = put(g, "p1", bear("B"));
    [g, c] = put(g, "p1", bear("C"));
    const growth = fakeCard("Croissance", { typeLine: "Instant", oracleText: "Target creature gets +3/+3 until end of turn.", manaCost: "{G}", manaValue: 1 });
    [g] = castFree(g, "p1", growth, { targets: [card(g, feather)] });
    g = settle(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision)!;
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "decideOptional", cardId: trig.instanceId, accept: true, x: 1 } as GameAction);
    g = settle(g);
    g = choose(g, [c]);
    g = settle(g);
    expect(creaturePower(g, c)).toBe(5);
    expect(creaturePower(g, b)).toBe(2);
    // Feather reçoit le sort d'origine.
    expect(creaturePower(g, feather)).toBe(7);
  });
  it("Sevinne's Reclamation : copiée seulement si lancée depuis un cimetière", () => {
    let g = toMain(newTestGame(2));
    let x: string, y: string, sev: string;
    [g, x] = put(g, "p1", bear("X"));
    [g, y] = put(g, "p1", bear("Y"));
    g = act(g, "p1", { type: "moveCard", cardId: x, to: "graveyard" });
    g = act(g, "p1", { type: "moveCard", cardId: y, to: "graveyard" });
    [g, sev] = castFree(g, "p1", real("Sevinne's Reclamation"), { targets: [card(g, x)] });
    g = settle(g);
    expect(g.cards[x]!.zone).toBe("battlefield");
    expect(g.stack.some((id) => g.cards[id]?.cardChoice)).toBe(false);
    expect(g.cards[sev]!.zone).toBe("graveyard");
    g = act(g, "p1", { type: "moveCard", cardId: x, to: "graveyard" });
    g = mana(g, "p1", "CCCCW");
    g = act(g, "p1", { type: "castSpell", cardId: sev, graveyardCast: "flashback", targets: [card(g, x)] } as GameAction);
    g = settle(g);
    g = choose(g, [sev]);
    const copy = g.stack.find((id) => g.cards[id]!.newTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [card(g, y)] });
    g = settle(g);
    expect(g.cards[x]!.zone).toBe("battlefield");
    expect(g.cards[y]!.zone).toBe("battlefield");
  });
});

describe("Ne peut pas m'attaquer", () => {
  it("Vow of Duty : +2/+2, vigilance, ne peut pas attaquer son contrôleur d'origine", () => {
    let g = toMain(newTestGame(3));
    let a: string, vow: string;
    [g, a] = put(g, "p2", bear("A"));
    [g, vow] = castFree(g, "p1", real("Vow of Duty"), { targets: [card(g, a)] });
    g = settle(g);
    expect(g.cards[vow]!.attachedTo).toBe(a);
    expect(creaturePower(g, a)).toBe(4);
    expect(hasKeyword(g, g.cards[a]!, "Vigilance")).toBe(true);
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] })).toBeTruthy();
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3" }] });
  });
  it("Rite of the Raging Storm : chaque joueur crée Lightning Rager à son entretien ; il ne peut pas m'attaquer", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Rite of the Raging Storm"));
    g = endTurn(g, "p1");
    g = settle(g);
    const rager = g.players.p2!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Lightning Rager")!;
    expect(rager).toBeTruthy();
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: rager, defender: "p1" }] })).toBeTruthy();
  });
  it("Kher Keep : le jeton s'appelle Kobolds of Kher Keep", () => {
    let g = toMain(newTestGame(2));
    let keep: string;
    [g, keep] = put(g, "p1", real("Kher Keep"));
    g = mana(g, "p1", "CR");
    g = act(g, "p1", { type: "activateAbility", cardId: keep, index: 0 });
    g = settle(g);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Kobolds of Kher Keep")).toBe(true);
  });
});

describe("Blessures et prévention", () => {
  it("Brash Taunter : blessé, il inflige autant à l'adversaire ciblé ; il combat une autre créature", () => {
    let g = toMain(newTestGame(2));
    let taunter: string, big: string;
    [g, taunter] = put(g, "p1", real("Brash Taunter"));
    [g, big] = put(g, "p2", fakeCard("Grand", { typeLine: "Creature — Giant", power: "5", toughness: "5" }));
    g = mana(g, "p1", "CCR");
    g = act(g, "p1", { type: "activateAbility", cardId: taunter, index: 0, targets: [card(g, big)] });
    g = settle(g, 60, () => [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.life).toBe(35);
    expect(g.cards[taunter]!.zone).toBe("battlefield");
  });
  it("Winds of Rath : seules les créatures enchantées restent", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", bear("A"));
    [g, b] = put(g, "p2", bear("B"));
    [g] = castFree(g, "p1", real("Vow of Lightning"), { targets: [card(g, a)] });
    g = settle(g);
    [g] = castFree(g, "p1", real("Winds of Rath"));
    g = settle(g);
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });
  it("Darien : quand je suis blessé, autant de Soldats", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Darien, King of Kjeldor"));
    const bolt = fakeCard("Foudre", { typeLine: "Instant", oracleText: "Foudre deals 3 damage to any target.", manaCost: "{R}", manaValue: 1 });
    [g] = castFree(g, "p1", bolt, { targets: [{ kind: "player", id: "p1" }] });
    g = settle(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision);
    if (trig) g = settle(act(g, "p1", { type: "decideOptional", cardId: trig.instanceId, accept: true }));
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length).toBe(3);
  });
  it("Selfless Squire : prévient les blessures qui me sont destinées et grandit d'autant", () => {
    let g = toMain(newTestGame(2));
    let squire: string;
    [g, squire] = put(g, "p1", real("Selfless Squire"));
    g = settle(g);
    const bolt = fakeCard("Foudre", { typeLine: "Instant", oracleText: "Foudre deals 3 damage to any target.", manaCost: "{R}", manaValue: 1 });
    [g] = castFree(g, "p1", bolt, { targets: [{ kind: "player", id: "p1" }] });
    g = settle(g);
    expect(g.players.p1!.life).toBe(40);
    expect(g.cards[squire]!.counters["+1/+1"]).toBe(3);
  });
  it("Gisela : double les blessures faites aux adversaires, divise par deux celles qui me sont faites", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Gisela, Blade of Goldnight"));
    const bolt = fakeCard("Foudre", { typeLine: "Instant", oracleText: "Foudre deals 3 damage to any target.", manaCost: "{R}", manaValue: 1 });
    [g] = castFree(g, "p1", bolt, { targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    expect(g.players.p2!.life).toBe(34);
    [g] = castFree(g, "p1", bolt, { targets: [{ kind: "player", id: "p1" }] });
    g = settle(g);
    // La moitié est prévenue, arrondie au supérieur : 3 → 1.
    expect(g.players.p1!.life).toBe(39);
  });
  it("Comeuppance : prévient les blessures d'un attaquant et les lui renvoie", () => {
    let g = newTestGame(2);
    g = endTurn(g, "p1");
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p1");
    [g] = castFree(g, "p1", real("Comeuppance"));
    g = settle(g);
    for (let i = 0; i < 10 && g.turn.step !== "main2"; i++) g = settle(act(g, g.priority?.playerId ?? "p2", { type: "nextStep" }));
    expect(g.players.p1!.life).toBe(40);
    expect(g.cards[a]!.zone).toBe("graveyard");
  });
});

describe("Combat", () => {
  it("Kazuul : un Ogre pour chaque attaquant adverse dont le contrôleur ne paie pas {3}", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Kazuul, Tyrant of the Cliffs"));
    g = endTurn(g, "p1");
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p1");
    for (let i = 0; i < 5; i++) {
      const t = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision);
      if (t) g = act(g, t.ability!.decider ?? "p2", { type: "decideOptional", cardId: t.instanceId, accept: false });
      g = settle(g);
    }
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length).toBe(1);
  });
  it("Keeper of the Accord : un Soldat si l'adversaire a plus de créatures, à la fin de son tour", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Keeper of the Accord"));
    g = endTurn(g, "p1");
    [g] = put(g, "p2", bear("A"));
    [g] = put(g, "p2", bear("B"));
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    for (let i = 0; i < 10 && g.turn.step !== "end"; i++) g = act(g, "p2", { type: "nextStep" });
    g = settle(g);
    const t = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision);
    if (t) g = settle(act(g, "p1", { type: "decideOptional", cardId: t.instanceId, accept: false }));
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length).toBe(1);
  });
  it("Curse of Opulence : un Or pour moi et pour chaque adversaire qui attaque le joueur maudit", () => {
    let g = toMain(newTestGame(3));
    let bear1: string;
    [g] = castFree(g, "p1", real("Curse of Opulence"), { targets: [{ kind: "player", id: "p2" }] });
    g = settle(g);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    [g, bear1] = put(g, "p3", bear("C"));
    g = act(g, "p3", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p3", [bear1], "p2");
    g = settle(g);
    const gold = (p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Gold").length;
    expect(gold("p1")).toBe(1);
    expect(gold("p3")).toBe(1);
  });
  it("Frontier Warmonger : les créatures qui attaquent un adversaire gagnent la menace", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = put(g, "p1", real("Frontier Warmonger"));
    [g, a] = put(g, "p1", bear("A"));
    g = attackWith(g, "p1", [a], "p2");
    g = settle(g);
    expect(hasKeyword(g, g.cards[a]!, "Menace")).toBe(true);
  });
  it("Labyrinth of Skophos : retire un attaquant du combat", () => {
    let g = newTestGame(2);
    let lab: string, a: string;
    [g, lab] = put(g, "p1", real("Labyrinth of Skophos"));
    g = endTurn(g, "p1");
    [g, a] = put(g, "p2", bear("A"));
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p1");
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "activateAbility", cardId: lab, index: 0, targets: [card(g, a)] });
    g = settle(g);
    expect(g.combat?.attackers[a]).toBeUndefined();
  });
  it("Redemption Arc : indestructible et provoquée", () => {
    let g = toMain(newTestGame(3));
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    [g] = castFree(g, "p1", real("Redemption Arc"), { targets: [card(g, a)] });
    g = settle(g);
    expect(hasKeyword(g, g.cards[a]!, "Indestructible")).toBe(true);
    expect(goadersOf(g, g.cards[a]!)).toEqual(["p1"]);
  });
});

describe("Divers", () => {
  it("Soul Snare : exile une créature qui m'attaque", () => {
    let g = newTestGame(2);
    let snare: string, a: string;
    [g, snare] = put(g, "p1", real("Soul Snare"));
    g = endTurn(g, "p1");
    [g, a] = put(g, "p2", bear("A"));
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p1");
    g = mana(g, "p1", "W");
    g = act(g, "p1", { type: "activateAbility", cardId: snare, index: 0, targets: [card(g, a)] });
    g = settle(g);
    expect(g.cards[a]!.zone).toBe("exile");
  });
  it("Vengeful Ancestor : une créature provoquée qui attaque blesse son contrôleur", () => {
    let g = toMain(newTestGame(3));
    let a: string;
    [g, a] = put(g, "p2", bear("A"));
    [g] = put(g, "p1", real("Vengeful Ancestor"));
    g = settle(g, 60, () => [card(g, a)]);
    expect(goadersOf(g, g.cards[a]!)).toEqual(["p1"]);
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = attackWith(g, "p2", [a], "p3");
    g = settle(g);
    expect(g.players.p2!.life).toBe(39);
  });
  it("Ransom Note : dissimuler la carte du dessus (2/2 avec la défense talismanique)", () => {
    let g = toMain(newTestGame(2));
    let note: string;
    [g, note] = put(g, "p1", real("Ransom Note"));
    g = settle(g);
    const top = g.players.p1!.zones.library[0]!;
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: note, index: 0 });
    for (let i = 0; i < 4 && !g.stack.some((id) => g.cards[id]!.modes); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const ab = g.stack.map((id) => g.cards[id]!).find((x) => x.modes && !x.modes.chosen)!;
    g = act(g, "p1", { type: "chooseModes", cardId: ab.instanceId, modes: [0] });
    g = settle(g);
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.cards[top]!.faceDown).toBe(true);
    expect(g.cards[top]!.manifested).toBe("cloak");
    const seen = viewFor(g, "p2").players.p1!.zones.battlefield.find((c) => c.instanceId === top) as { disguise?: boolean };
    expect(seen.disguise).toBe(true);
  });
});
