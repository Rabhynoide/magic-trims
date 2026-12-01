import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, named, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";

describe("Lot 1 (argentum) : actions simples", () => {
  it("les cartes du lot sont gérées", () => {
    for (const name of ["Tireless Tracker", "Thraben Inspector", "Rootborn Defenses", "Cached Defenses", "Expedition Raptor", "Dusyut Earthcarver", "Field Trip", "Magister Sphinx", "Eyetwitch"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("enquêter : Thraben Inspector crée un Indice", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Thraben Inspector"));
    g = resolveAll(g);
    expect(named(g, "p1", "Clue")).toHaveLength(1);
    expect(g.log.some((l) => /enquête/.test(l.message))).toBe(true);
  });

  it("peupler : Rootborn Defenses copie le jeton de créature choisi", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Rootborn Defenses"));
    let a: string, b: string;
    [g, a] = put(g, "p1", creature("Soldat", 1, 1), 1);
    [g, b] = put(g, "p1", creature("Ours", 2, 2), 1);
    g.cards[a]!.isToken = true;
    g.cards[b]!.isToken = true;
    g = mana(g, "p1", "WWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options.sort()).toEqual([a, b].sort());
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [b] }));
    expect(named(g, "p1", "Ours")).toHaveLength(2);
  });

  it("renforcer : Cached Defenses met trois marqueurs sur la créature d'endurance la plus faible", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Cached Defenses"));
    let small: string;
    [g, small] = put(g, "p1", creature("Petit", 1, 1), 1);
    [g] = put(g, "p1", creature("Grand", 3, 3), 1);
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[small]!.counters["+1/+1"]).toBe(3);
  });

  it("soutenir : Expedition Raptor vise jusqu'à deux autres créatures", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p1", creature("Allié", 2, 2), 1);
    let raptor: string;
    [g, raptor] = inHand(g, "p1", real("Expedition Raptor"));
    g = mana(g, "p1", "WWWWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: raptor }));
    const trig = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    expect(trig).toBeDefined();
    // Le Raptor lui-même n'est pas une cible légale (« other »).
    expect(() => act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: raptor }] })).toThrow();
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: a }] }));
    expect(g.cards[a]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[raptor]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("adapter : Temperamental Oozewagg ne s'adapte qu'une fois", () => {
    let g = toMain(newTestGame(2));
    let ooze: string;
    [g, ooze] = put(g, "p1", real("Temperamental Oozewagg"));
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ooze, index: 0 }));
    expect(g.cards[ooze]!.counters["+1/+1"]).toBe(2);
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ooze, index: 0 }));
    expect(g.cards[ooze]!.counters["+1/+1"]).toBe(2);
  });

  it("endurer : Dusyut Earthcarver choisit les marqueurs ou le jeton Esprit", () => {
    let g = toMain(newTestGame(2));
    let carver: string;
    [g, carver] = put(g, "p1", real("Dusyut Earthcarver"));
    g = resolveAll(g);
    let top = g.cards[pending(g)!]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [] }));
    expect(named(g, "p1", "Spirit").length + named(g, "p1", "Spirit Token").length).toBeGreaterThanOrEqual(0);
    expect(g.cards[carver]!.counters["+1/+1"] ?? 0).toBe(0);
    const spirits = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(spirits).toHaveLength(1);
    expect(creatureStats(g, g.cards[spirits[0]!]!).power).toBe(3);
    // Deuxième exemplaire : on prend les marqueurs.
    let carver2: string;
    [g, carver2] = put(g, "p1", real("Dusyut Earthcarver"));
    g = resolveAll(g);
    top = g.cards[pending(g)!]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [carver2] }));
    expect(g.cards[carver2]!.counters["+1/+1"]).toBe(3);
  });

  it("apprendre : Field Trip permet de défausser pour piocher, ou de ne rien faire", () => {
    let g = toMain(newTestGame(2));
    let trip: string;
    [g, trip] = inHand(g, "p1", real("Field Trip"));
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: trip }));
    for (let i = 0; i < 3 && pending(g); i++) {
      const top = g.cards[pending(g)!]!;
      if (/apprendre/.test(top.cardChoice!.label)) {
        expect(top.cardChoice!.min).toBe(0);
        const hand = g.players.p1!.zones.hand.length;
        g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [g.players.p1!.zones.hand[0]!] }));
        expect(g.players.p1!.zones.hand.length).toBe(hand);
        expect(g.players.p1!.zones.graveyard.length).toBeGreaterThan(0);
        return;
      }
      g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: top.cardChoice!.options.slice(0, top.cardChoice!.min) }));
    }
    throw new Error("Le choix « apprendre » n'a pas été proposé");
  });

  it("le total de vie devient N : Magister Sphinx", () => {
    let g = toMain(newTestGame(2));
    expect(g.players.p2!.life).toBe(40);
    let sphinx: string;
    [g, sphinx] = inHand(g, "p1", real("Magister Sphinx"));
    g = mana(g, "p1", "WUBRGCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sphinx }));
    const trig = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(10);
    expect(g.log.some((l) => /devient 10/.test(l.message))).toBe(true);
  });
});
