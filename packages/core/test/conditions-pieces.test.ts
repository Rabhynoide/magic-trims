import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { parseTriggerCondition } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// Conditions de déclenchement lues en pièces (trigger-pieces.ts) : moment × sujet × verbe, avec le texte Oracle exact.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

function resolveAll(g: GameState, max = 50): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const FOE_LIAGE = fakeCard("Foe-liage", { typeLine: "Creature — Plant Mutant", manaCost: "{3}{G}", power: "3", toughness: "3", oracleText: "Whenever a land enters during your turn, put a +1/+1 counter on this creature." });
const WICKED_VISITOR = fakeCard("Wicked Visitor", { typeLine: "Creature — Nightmare", manaCost: "{1}{B}", power: "2", toughness: "1", oracleText: "Whenever an enchantment you control is put into a graveyard from the battlefield, each opponent loses 1 life." });
const BLIGHT = fakeCard("Blight", { typeLine: "Enchantment — Aura", manaCost: "{B}{B}", oracleText: "Enchant land\nWhen enchanted land becomes tapped, destroy it." });
const GIXIAN = fakeCard("Gixian Infiltrator", { typeLine: "Creature — Phyrexian Human", manaCost: "{1}{B}", power: "2", toughness: "1", oracleText: "Whenever you sacrifice another permanent, put a +1/+1 counter on this creature." });
const ENCHANTMENT = fakeCard("Simple Enchantment", { typeLine: "Enchantment", manaCost: "{1}", oracleText: "" });
const LAND = fakeCard("Simple Land", { typeLine: "Land", oracleText: "{T}: Add {C}." });
const NIGHTSTALKER = fakeCard("Abyssal Nightstalker", { typeLine: "Creature — Nightstalker", manaCost: "{3}{B}", power: "2", toughness: "2", oracleText: "Whenever this creature attacks and isn't blocked, defending player discards a card." });

describe("Conditions en pièces : lecture", () => {
  it("lit le moment, le sujet et le verbe", () => {
    expect(parseTriggerCondition("a land enters during your turn")).toMatchObject({ on: "enters", during: "you", land: true });
    expect(parseTriggerCondition("an enchantment you control is put into a graveyard from the battlefield")).toMatchObject({ on: "dies", filter: { types: ["enchantment"], controller: "you" } });
    expect(parseTriggerCondition("enchanted land becomes tapped")).toMatchObject({ on: "tapped", subject: "attached", filter: { types: ["land"] } });
    expect(parseTriggerCondition("~ or another creature or planeswalker you control dies")).toMatchObject({ on: "dies", orSelf: true, another: true, filter: { types: ["creature", "planeswalker"], controller: "you" } });
    expect(parseTriggerCondition("one or more nontoken Vampires you control attack")).toMatchObject({ on: "attack", filter: { subtype: "Vampire", nontoken: true, controller: "you" } });
    expect(parseTriggerCondition("you attack with three or more creatures")).toMatchObject({ on: "attack", whose: "you", min: 3 });
    expect(parseTriggerCondition("you cast a spell during an opponent's turn")).toMatchObject({ on: "cast", whose: "you", during: "opponent" });
    expect(parseTriggerCondition("a creature you control becomes the target of a spell or ability an opponent controls")).toMatchObject({ on: "targeted", by: "opponent", filter: { controller: "you" } });
  });

  it("refuse une précision qu'on ne lit plus hors du champ de bataille, et l'accord du verbe", () => {
    expect(parseTriggerCondition("a creature you control with flying dies")).toMatchObject({ on: "dies", keyword: { keywords: ["flying"] } });
    expect(parseTriggerCondition("a creature you control with a shiny hat dies")).toBeNull();
    expect(parseTriggerCondition("one or more creatures you control attacks")).toBeNull();
  });

  it("les cartes passent en « full »", () => {
    for (const c of [FOE_LIAGE, WICKED_VISITOR, BLIGHT, GIXIAN, NIGHTSTALKER]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Conditions en pièces : en partie", () => {
  it("Foe-liage : un terrain qui arrive pendant votre tour, pas pendant celui d'un adversaire", () => {
    let g = newTestGame(2);
    let foe: string;
    [g, foe] = put(g, "p1", FOE_LIAGE);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    let land: string;
    [g, land] = put(g, "p1", LAND);
    g = resolveAll(g);
    expect(g.cards[foe]!.counters["+1/+1"]).toBe(1);
    g = endTurn(g, "p1");
    [g, land] = put(g, "p2", LAND);
    g = resolveAll(g);
    expect(g.cards[foe]!.counters["+1/+1"]).toBe(1);
    void land;
  });

  it("Wicked Visitor : un enchantement (pas une créature) mis au cimetière depuis le champ de bataille", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", WICKED_VISITOR);
    let ench: string;
    [g, ench] = put(g, "p1", ENCHANTMENT);
    const life = g.players.p2!.life;
    g = act(g, "p1", { type: "moveCard", cardId: ench, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life - 1);
  });

  it("Blight : le terrain enchanté devient engagé et est détruit ; un autre terrain non", () => {
    let g = newTestGame(2);
    let land: string;
    let other: string;
    let blight: string;
    [g, land] = put(g, "p2", LAND);
    [g, other] = put(g, "p2", LAND);
    [g, blight] = put(g, "p1", BLIGHT);
    g = act(g, "p1", { type: "attach", cardId: blight, targetId: land });
    g = act(g, "p2", { type: "tapForMana", cardId: other });
    g = resolveAll(g);
    expect(g.cards[other]!.zone).toBe("battlefield");
    g = act(g, "p2", { type: "tapForMana", cardId: land });

    g = resolveAll(g);
    expect(g.cards[land]!.zone).toBe("graveyard");
  });

  it("Military Intelligence : attaquer avec deux créatures ou plus fait piocher, avec une seule non", () => {
    const MI = fakeCard("Military Intelligence", { typeLine: "Enchantment", manaCost: "{1}{U}", oracleText: "Whenever you attack with two or more creatures, draw a card." });
    const bear = (n: string) => fakeCard(n, { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    let g = newTestGame(2);
    let a: string;
    let b: string;
    [g] = put(g, "p1", MI);
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Abyssal Nightstalker : attaque sans être bloquée, le joueur défenseur défausse", () => {
    let g = newTestGame(2);
    let a: string;
    [g, a] = put(g, "p1", NIGHTSTALKER);
    // Bruno ne garde qu'une carte en main : la défausse n'a pas de choix.
    for (const id of g.players.p2!.zones.hand.slice(1)) g = act(g, "p2", { type: "moveCard", cardId: id, to: "library", force: true });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const hand = g.players.p2!.zones.hand.length;
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.stack).toHaveLength(1);
    g = resolveAll(g);
    expect(g.players.p2!.zones.hand.length).toBe(hand - 1);
  });
});
