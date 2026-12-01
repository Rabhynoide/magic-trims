import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { blockRestriction } from "../src/combat.js";
import { grantedAbilityTexts, RING_LEVELS } from "../src/layers.js";

describe("Désignations et états de partie (lot 4 argentum)", () => {
  it("Radiation : marqueurs reçus, puis meule et perte de vie à la phase principale précombat (Feral Ghoul)", () => {
    for (const name of ["Feral Ghoul", "Nuka-Cola Vending Machine"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let ghoul: string;
    [g, ghoul] = put(g, "p1", real("Feral Ghoul"));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: ghoul, to: "graveyard", force: true }));
    expect(g.players.p2!.counters.rad).toBe(2);
    // p2 pioche la première carte de sa bibliothèque, puis meule les deux suivantes : un terrain et un sort.
    [g] = inLibrary(g, "p2", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), 1);
    [g] = inLibrary(g, "p2", fakeCard("Sort", { typeLine: "Sorcery", manaValue: 1 }), 2);
    const life = g.players.p2!.life;
    g = endTurn(g, "p1");
    if (g.turn.step !== "main1") g = act(g, "p2", { type: "nextStep", to: "main1" });
    expect(g.players.p2!.life).toBe(life - 1);
    expect(g.players.p2!.counters.rad).toBe(1);
  });
});

describe("L'Anneau te tente (lot 4 argentum)", () => {
  it("Birthday Escape : le porteur choisi devient légendaire, n'est pas bloqué par plus fort, puis gagne les niveaux suivants", () => {
    for (const name of ["Birthday Escape", "Gollum, Patient Plotter"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let hobbit: string, other: string, big: string, escape: string;
    [g, hobbit] = put(g, "p1", creature("Hobbit", 1, 1));
    [g, other] = put(g, "p1", creature("Autre", 2, 2));
    [g, big] = put(g, "p2", creature("Grand", 3, 3));
    [g, escape] = inHand(g, "p1", real("Birthday Escape"));
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: escape }));
    const id = pending(g)!;
    expect(g.cards[id]!.cardChoice!.options).toEqual(expect.arrayContaining([hobbit, other]));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [hobbit] }));
    expect(g.players.p1!.ring).toEqual({ tempted: 1, bearer: hobbit });
    expect(currentTypeLine(g, g.cards[hobbit]!)).toMatch(/^Legendary /);
    expect(blockRestriction(g, g.cards[big]!, g.cards[hobbit]!)).toMatch(/Anneau/);
    expect(blockRestriction(g, g.cards[big]!, g.cards[other]!)).toBeNull();
    // Deuxième tentation : le niveau 2 (« attacks, draw then discard ») s'ajoute au porteur.
    expect(grantedAbilityTexts(g, g.cards[hobbit]!)).toEqual([]);
    g = act(g, "p1", { type: "moveCard", cardId: escape, to: "hand", force: true });
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: escape }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [hobbit] }));
    expect(g.players.p1!.ring!.tempted).toBe(2);
    expect(grantedAbilityTexts(g, g.cards[hobbit]!)).toEqual([RING_LEVELS[0]]);
  });

  it("Gollum : « When Gollum leaves the battlefield, the Ring tempts you » sans créature : tenté quand même", () => {
    let g = toMain(newTestGame(2));
    let gollum: string;
    [g, gollum] = put(g, "p1", real("Gollum, Patient Plotter"));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: gollum, to: "graveyard", force: true }));
    expect(g.players.p1!.ring).toEqual({ tempted: 1 });
  });
});
