import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import type { GameState } from "../src/types.js";
import { endTurn, keepTriggerOrder, newTestGame } from "./helpers.js";
import { act, inHand, mana, named, pending, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Met une carte au cimetière (depuis le champ de bataille, sans déclencheur à résoudre). */
function toGraveyard(g: GameState, card: Parameters<typeof put>[2]): [GameState, string] {
  let id: string;
  [g, id] = put(g, "p1", card);
  g = resolveAll(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));
  return [g, id];
}

describe("Capacités depuis le cimetière et d'épuisement (lot 6 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Dregscape Zombie", "Sacred Cat", "Proven Combatant", "Skystreak Engineer"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Exhumation : revient avec la célérité, puis exilée à l'étape de fin (ou si elle quitte le champ de bataille)", () => {
    let g = toMain(newTestGame(2));
    let zombie: string;
    [g, zombie] = toGraveyard(g, real("Dregscape Zombie"));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: zombie, index: 0 }));
    expect(g.cards[zombie]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[zombie]!, "Haste")).toBe(true);
    // Détruite : exilée à la place.
    const killed = act(structuredClone(g), "p1", { type: "moveCard", cardId: zombie, to: "graveyard", force: true });
    expect(killed.cards[zombie]!.zone).toBe("exile");
    // Sinon, exilée au début de l'étape de fin.
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[zombie]!.zone).toBe("exile");
  });

  it("Embaumement : un jeton blanc Zombie sans coût de mana", () => {
    let g = toMain(newTestGame(2));
    let cat: string;
    [g, cat] = toGraveyard(g, real("Sacred Cat"));
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cat, index: 0 }));
    expect(g.cards[cat]!.zone).toBe("exile");
    const [token] = named(g, "p1", "Sacred Cat");
    const data = g.cardData[g.cards[token!]!.cardId]!;
    expect(data.colors).toEqual(["W"]);
    expect(data.manaCost).toBe("");
    expect(data.typeLine).toMatch(/Zombie/);
  });

  it("Éternisation : un jeton 4/4 noir Zombie", () => {
    let g = toMain(newTestGame(2));
    let combatant: string;
    [g, combatant] = toGraveyard(g, real("Proven Combatant"));
    g = mana(g, "p1", "UUUUUU");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: combatant, index: 0 }));
    const [token] = named(g, "p1", "Proven Combatant");
    const data = g.cardData[g.cards[token!]!.cardId]!;
    expect([data.power, data.toughness, data.colors]).toEqual(["4", "4", ["B"]]);
  });

  it("Épuisement : une seule activation, même aux tours suivants", () => {
    let g = toMain(newTestGame(2));
    let engineer: string;
    [g, engineer] = put(g, "p1", real("Skystreak Engineer"));
    g = mana(g, "p1", "UUUUUUUUUU");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: engineer, index: 0 }));
    expect(g.cards[engineer]!.counters["+1/+1"]).toBe(2);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: engineer, index: 0 })).toMatch(/une seule fois/);
    g = endTurn(endTurn(g, "p1"), "p2");
    g = mana(resolveAll(toMain(g)), "p1", "UUUUU");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: engineer, index: 0 })).toMatch(/une seule fois/);
  });

  it("Rachat : payé, le sort revient en main ; sinon il va au cimetière", () => {
    expect(cardSupport(real("Searing Touch"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let touch: string;
    [g, touch] = inHand(g, "p1", real("Searing Touch"));
    g = mana(g, "p1", "RRRRR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: touch, targets: [{ kind: "player", id: "p2" }], kicked: true }));
    expect(g.players.p2!.life).toBe(39);
    expect(g.cards[touch]!.zone).toBe("hand");
    g = mana(g, "p1", "R");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: touch, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[touch]!.zone).toBe("graveyard");
  });

  it("Fouille : chaque carte exilée du cimetière paie {1} (Treasure Cruise)", () => {
    expect(cardSupport(real("Treasure Cruise"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let cruise: string;
    [g, cruise] = inHand(g, "p1", real("Treasure Cruise"));
    const dead = g.players.p1!.zones.hand.filter((id) => id !== cruise).slice(0, 5);
    for (const id of dead) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "UUU");
    // Une carte qui n'est pas dans le cimetière : refusé.
    expect(refuse(g, "p1", { type: "castSpell", cardId: cruise, delve: [...dead, g.players.p1!.zones.library[0]!] })).toMatch(/Fouille/);
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cruise, delve: dead }));
    for (const id of dead) expect(g.cards[id]!.zone).toBe("exile");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 3);
  });

  it("Folie : la carte défaussée va en exil, puis se lance pour son coût de folie (Fiery Temper)", () => {
    for (const name of ["Fiery Temper", "Arrogant Wurm", "Thrill of Possibility"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let thrill: string, temper: string;
    [g, thrill] = inHand(g, "p1", real("Thrill of Possibility"), 0);
    [g, temper] = inHand(g, "p1", real("Fiery Temper"), 1);
    g = mana(g, "p1", "RRR");
    g = act(g, "p1", { type: "castSpell", cardId: thrill, discardCost: temper });
    expect(g.cards[temper]!.zone).toBe("exile");
    g = untilPendingCast(g);
    expect(g.pendingCast?.cardId).toBe(temper);
    // Le coût de folie {R} remplace {1}{R}{R} : le mana restant suffit.
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: temper, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(37);
    expect(g.cards[temper]!.zone).toBe("graveyard");
    expect(g.cards[thrill]!.zone).toBe("graveyard");
  });

  it("Folie : sans la lancer, la carte va au cimetière (Arrogant Wurm)", () => {
    let g = toMain(newTestGame(2));
    let thrill: string, wurm: string;
    [g, thrill] = inHand(g, "p1", real("Thrill of Possibility"), 0);
    [g, wurm] = inHand(g, "p1", real("Arrogant Wurm"), 1);
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: thrill, discardCost: wurm });
    g = untilPendingCast(g);
    // Pas assez de mana pour {2}{G} : refusé, puis le joueur y renonce.
    refuse(g, "p1", { type: "castSpell", cardId: wurm });
    g = act(g, "p1", { type: "declineCast", cardId: wurm });
    expect(g.cards[wurm]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(g.cards[thrill]!.zone).toBe("graveyard");
  });

  it("Folie au nettoyage : la capacité se déclenche et les joueurs reçoivent la priorité (514.3a)", () => {
    let g = toMain(newTestGame(2));
    const hand = g.players.p1!.zones.hand;
    let temper: string;
    [g, temper] = inHand(g, "p1", real("Fiery Temper"), hand.length - 1);
    // Huit cartes en main : la dernière (Fiery Temper) est défaussée au nettoyage.
    g = act(g, "p1", { type: "moveTopOfLibrary", count: 8 - hand.length, to: "hand" });
    g.players.p1!.zones.hand = [...g.players.p1!.zones.hand.filter((id) => id !== temper), temper];
    g = endTurn(g, "p1");
    expect(g.cards[temper]!.zone).toBe("exile");
    expect(g.turn.activePlayerId).toBe("p1");
    g = untilPendingCast(g);
    expect(g.pendingCast?.cardId).toBe(temper);
    g = act(g, "p1", { type: "declineCast", cardId: temper });
    expect(g.cards[temper]!.zone).toBe("graveyard");
  });

  it("Échappée imprimée : son coût, les autres cartes exilées et le marqueur « escapes with » (Ox of Agonas)", () => {
    expect(cardSupport(real("Ox of Agonas"))).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let ox: string;
    [g, ox] = toGraveyard(g, real("Ox of Agonas"));
    const others = g.players.p1!.zones.library.slice(0, 8);
    for (const id of others) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "RR");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ox, graveyardCast: "escape", escapeExile: others.slice(0, 7) })).toMatch(/8 autres cartes/);
    g = act(g, "p1", { type: "castSpell", cardId: ox, graveyardCast: "escape", escapeExile: others });
    for (const id of others) expect(g.cards[id]!.zone).toBe("exile");
    g = resolveAll(g);
    expect(g.cards[ox]!.zone).toBe("battlefield");
    expect(g.cards[ox]!.counters["+1/+1"]).toBe(1);
  });

  it("Échappée : « sacrifice it unless it escaped » (Uro, Titan of Nature's Wrath)", () => {
    let g = toMain(newTestGame(2));
    let uro: string;
    [g, uro] = inHand(g, "p1", real("Uro, Titan of Nature's Wrath"));
    g = mana(g, "p1", "GUU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: uro }));
    // Lancé depuis la main : sacrifié à son arrivée.
    expect(g.cards[uro]!.zone).toBe("graveyard");
    const others = g.players.p1!.zones.library.slice(0, 5);
    for (const id of others) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "GGUU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: uro, graveyardCast: "escape", escapeExile: others }));
    expect(g.cards[uro]!.zone).toBe("battlefield");
  });
});

/** Uro a deux capacités à l'arrivée : ordre des déclencheurs gardé, puis le choix facultatif du terrain (aucun) est passé. */
function settle(g: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    g = keepTriggerOrder(g);
    const choice = pending(g);
    if (choice) {
      g = act(g, g.cards[choice]!.controllerId, { type: "chooseCards", cardId: choice, cardIds: [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

/** Passe la priorité jusqu'à ce qu'un lancer (folie, suspension) soit proposé. */
function untilPendingCast(g: GameState): GameState {
  for (let i = 0; i < 20 && !g.pendingCast && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
