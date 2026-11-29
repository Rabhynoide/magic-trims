import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { addContinuousEffect, effectiveControllers } from "../src/layers.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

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
  return [g, id];
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const bear = fakeCard("Their Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });
const controlMagic = fakeCard("Control Magic", { typeLine: "Enchantment — Aura", manaCost: "{2}{U}{U}", colors: ["U"], oracleText: "Enchant creature\nYou control enchanted creature." });
const threaten = fakeCard("Act of Treason", {
  typeLine: "Sorcery",
  manaCost: "{2}{R}",
  colors: ["R"],
  oracleText: "Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn.",
});

/** p1 lance Control Magic sur la bête de p2. */
function stealWithAura(g: GameState, bearId: string): [GameState, string] {
  let spell: string;
  [g, spell] = inHand(g, "p1", controlMagic, 0);
  g = mana(g, "p1", "UUCC");
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bearId }] });
  return [resolveAll(g), spell];
}

describe("Couche 2 : contrôle (613.1b) sur le moteur de couches", () => {
  it("Control Magic est entièrement géré et donne le contrôle tant que l'Aura est attachée", () => {
    expect(cardSupport(controlMagic).level).toBe("full");
    let g = toMain(newTestGame(2));
    let b: string, aura: string;
    [g, b] = put(g, "p2", bear);
    [g, aura] = stealWithAura(g, b);
    expect(g.cards[aura]!.attachedTo).toBe(b);
    expect(g.cards[b]!.controllerId).toBe("p1");
    expect(g.players.p1!.zones.battlefield).toContain(b);
    expect(g.players.p2!.zones.battlefield).not.toContain(b);
    // L'Aura quitte le champ de bataille : l'effet prend fin, la bête revient à son contrôleur d'origine.
    g = act(g, "p1", { type: "moveCard", cardId: aura, to: "graveyard", force: true });
    expect(g.cards[b]!.controllerId).toBe("p2");
    expect(g.players.p2!.zones.battlefield).toContain(b);
    expect(g.players.p1!.zones.battlefield).not.toContain(b);
  });

  it("613.7 : à couche égale, l'effet de contrôle le plus récent l'emporte ; en retirant l'effet récent, le plus ancien reprend", () => {
    let g = toMain(newTestGame(3));
    let b: string;
    [g, b] = put(g, "p2", bear);
    g = structuredClone(g);
    const old = addContinuousEffect(g, { layer: 2, duration: { type: "forever" }, affected: [b], mod: { kind: "control", playerId: "p1" } });
    const recent = addContinuousEffect(g, { layer: 2, duration: { type: "endOfTurn" }, affected: [b], mod: { kind: "control", playerId: "p3" } });
    expect(effectiveControllers(g).get(b)).toBe("p3");
    g.continuousEffects = g.continuousEffects!.filter((e) => e.id !== recent.id);
    expect(effectiveControllers(g).get(b)).toBe("p1");
    g.continuousEffects = g.continuousEffects!.filter((e) => e.id !== old.id);
    expect(effectiveControllers(g).get(b)).toBe("p2");
  });

  it("Act of Treason sur une créature déjà volée par une Aura : au nettoyage elle reste à celui qui l'Aura contrôle", () => {
    let g = toMain(newTestGame(3));
    let b: string, spell: string;
    [g, b] = put(g, "p2", bear);
    [g] = stealWithAura(g, b);
    [g, spell] = inHand(g, "p1", threaten, 1);
    g = mana(g, "p1", "RCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[b]!.controllerId).toBe("p1");
    g = endTurn(g, "p1");
    // L'effet « jusqu'à la fin du tour » a pris fin, mais l'Aura (plus ancienne) donne toujours le contrôle à p1.
    expect(g.cards[b]!.controllerId).toBe("p1");
  });

  it("un joueur qui quitte la partie rend les permanents volés (800.4a)", () => {
    let g = toMain(newTestGame(3));
    let b: string;
    [g, b] = put(g, "p2", bear);
    [g] = stealWithAura(g, b);
    expect(g.cards[b]!.controllerId).toBe("p1");
    g = act(g, "p1", { type: "concede" });
    expect(g.cards[b]!.controllerId).toBe("p2");
  });
});

describe("Couche 2 : jusqu'à la fin du tour", () => {
  it("Act of Treason sur la bête d'un autre : retour au nettoyage", () => {
    let g = toMain(newTestGame(2));
    let b: string, spell: string;
    [g, b] = put(g, "p2", bear);
    [g, spell] = inHand(g, "p1", threaten, 0);
    g = mana(g, "p1", "RCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[b]!.controllerId).toBe("p1");
    g = endTurn(g, "p1");
    expect(g.cards[b]!.controllerId).toBe("p2");
  });
});
