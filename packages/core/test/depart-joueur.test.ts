import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

// 800.4a / 800.4c : ce qui se passe quand un joueur quitte la partie (abandon) avec des objets d'autres joueurs sous son contrôle.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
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
  return [g, id];
}
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const bear = fakeCard("Their Bear", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const pinger = fakeCard("Their Pinger", { typeLine: "Creature — Human Wizard", power: "1", toughness: "1", manaCost: "{R}", manaValue: 1, oracleText: "{T}: This creature deals 1 damage to any target." });
const reanimate = fakeCard("Grave Theft", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Put target creature card from a graveyard onto the battlefield under your control." });
const threaten = fakeCard("Act of Treason", {
  typeLine: "Sorcery",
  manaCost: "{2}{R}",
  manaValue: 3,
  colors: ["R"],
  oracleText: "Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn.",
});
const ward = fakeCard("Brief Ward", { typeLine: "Instant", manaCost: "{W}", manaValue: 1, colors: ["W"], oracleText: "Target creature gains indestructible until your next turn." });
const shock = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Shock deals 2 damage to any target." });

/** p1 réanime la bête du cimetière de `owner` sous son contrôle (sans effet de contrôle : elle arrive sous son contrôle). */
function reanimateFrom(g: GameState, owner: string): [GameState, string] {
  let b: string, spell: string;
  [g, b] = toGraveyard(g, owner, bear);
  [g, spell] = inHand(g, "p1", reanimate, 0);
  g = mana(g, "p1", "B");
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
  g = resolveAll(g);
  return [g, b];
}

describe("800.4 : un joueur quitte la partie", () => {
  it("les cartes de test sont gérées", () => {
    for (const c of [reanimate, threaten, shock, pinger, ward]) expect(cardSupport(c).level).toBe("full");
  });

  it("800.4a : un permanent d'un autre, mis sous son contrôle sans effet de contrôle, est exilé (il ne revient pas à son propriétaire)", () => {
    let g = toMain(newTestGame(3));
    let b: string;
    [g, b] = reanimateFrom(g, "p2");
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[b]!.controllerId).toBe("p1");
    g = act(g, "p1", { type: "concede" });
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.players.p2!.zones.exile).toContain(b);
    expect(g.log.some((l) => /Their Bear est exilé \(800\.4a\)/.test(l.message))).toBe(true);
  });

  it("800.4a : un sort d'un autre propriétaire que contrôle le joueur qui part est exilé de la pile", () => {
    let g = toMain(newTestGame(3));
    let spell: string, target: string;
    [g, target] = put(g, "p3", bear, 1);
    [g, spell] = inHand(g, "p2", shock, 0);
    // p1 lance le Shock de p2 (lancé depuis la main d'un autre : on le pose directement sur la pile sous son contrôle).
    g = structuredClone(g);
    const card = g.cards[spell]!;
    g.players.p2!.zones.hand = g.players.p2!.zones.hand.filter((id) => id !== spell);
    card.zone = "stack";
    card.controllerId = "p1";
    card.targets = [{ kind: "card", id: target }];
    g.stack.push(spell);
    g = act(g, "p1", { type: "concede" });
    expect(g.stack).not.toContain(spell);
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.players.p2!.zones.exile).toContain(spell);
    // Le sort ne s'est pas résolu : la bête de p3 est intacte.
    expect(g.cards[target]!.damage ?? 0).toBe(0);
  });

  it("800.4a : la capacité activée d'un permanent volé cesse d'exister et le permanent revient à son propriétaire", () => {
    let g = toMain(newTestGame(3));
    let pin: string, spell: string;
    [g, pin] = put(g, "p2", pinger);
    [g, spell] = inHand(g, "p1", threaten, 0);
    g = mana(g, "p1", "RCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: pin }] });
    g = resolveAll(g);
    expect(g.cards[pin]!.controllerId).toBe("p1");
    const life = g.players.p3!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: pin, index: 0, targets: [{ kind: "player", id: "p3" }] });
    expect(g.stack).toHaveLength(1);
    const ability = g.stack[0]!;
    g = act(g, "p1", { type: "concede" });
    expect(g.stack).toHaveLength(0);
    expect(g.cards[ability]).toBeUndefined();
    expect(g.cards[pin]!.zone).toBe("battlefield");
    expect(g.cards[pin]!.controllerId).toBe("p2");
    expect(g.players.p3!.life).toBe(life);
    expect(g.log.some((l) => /cesse d'exister \(800\.4a\)/.test(l.message))).toBe(true);
  });

  it("800.4c : un permanent volé dont le contrôleur par défaut est parti est exilé quand l'effet de contrôle prend fin", () => {
    let g = toMain(newTestGame(3));
    let b: string;
    // La bête de p3 est réanimée par p1 : p1 est son contrôleur par défaut.
    [g, b] = reanimateFrom(g, "p3");
    // Au tour de p2, p2 la vole jusqu'à la fin du tour, puis p1 abandonne.
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let spell: string;
    [g, spell] = inHand(g, "p2", threaten, 0);
    g = mana(g, "p2", "RCC");
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[b]!.controllerId).toBe("p2");
    g = act(g, "p1", { type: "concede" });
    // L'effet de p2 dure encore : la bête reste à p2.
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[b]!.controllerId).toBe("p2");
    // Au nettoyage, l'effet prend fin et le contrôleur par défaut (p1) a quitté la partie.
    g = endTurn(g, "p2");
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.players.p3!.zones.exile).toContain(b);
  });

  it("800.4m : un effet « jusqu'à son prochain tour » d'un joueur parti dure jusqu'au moment où son tour aurait commencé", () => {
    let g = toMain(newTestGame(3));
    let b: string, spell: string;
    [g, b] = put(g, "p3", bear);
    [g, spell] = inHand(g, "p2", ward, 0);
    g = mana(g, "p2", "W");
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    const hasIndestructible = () => (g.continuousEffects ?? []).some((e) => e.affected.includes(b) && e.mod.kind === "keywords" && e.mod.keywords.includes("indestructible"));
    expect(hasIndestructible()).toBe(true);
    g = act(g, "p2", { type: "concede" });
    // Ni fin immédiate…
    expect(hasIndestructible()).toBe(true);
    // … ni durée infinie : le tour de p2 aurait commencé juste avant celui de p3.
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p3");
    expect(hasIndestructible()).toBe(false);
    expect(g.log.some((l) => /800\.4m/.test(l.message))).toBe(true);
  });
});
