import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { hasKeyword } from "../src/combat.js";
import type { GameState } from "../src/types.js";
import { blockRestriction } from "../src/combat.js";
import { grantedAbilityTexts } from "../src/layers.js";
import { RING_LEVELS } from "../src/anneau.js";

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
    // La radiation est une capacité déclenchée : elle attend sur la pile, puis se résout.
    expect(g.stack.length).toBe(1);
    expect(g.players.p2!.life).toBe(life);
    g = resolveAll(g);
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
    // L'emblème (701.54c) porte les capacités, pas le porteur ; la deuxième tentation lui ajoute « attacks, draw then discard ».
    const embleme = () => g.players.p1!.zones.command.map((id) => g.cardData[g.cards[id]!.cardId]!).filter((d) => d.typeLine === "Emblem");
    expect(embleme().map((d) => d.oracleText)).toEqual([RING_LEVELS[0]]);
    g = act(g, "p1", { type: "moveCard", cardId: escape, to: "hand", force: true });
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: escape }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [hobbit] }));
    expect(g.players.p1!.ring!.tempted).toBe(2);
    expect(grantedAbilityTexts(g, g.cards[hobbit]!)).toEqual([]);
    expect(embleme().map((d) => d.oracleText)).toEqual([RING_LEVELS.slice(0, 2).join("\n")]);
  });

  it("Gollum : « When Gollum leaves the battlefield, the Ring tempts you » sans créature : tenté quand même", () => {
    let g = toMain(newTestGame(2));
    let gollum: string;
    [g, gollum] = put(g, "p1", real("Gollum, Patient Plotter"));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: gollum, to: "graveyard", force: true }));
    expect(g.players.p1!.ring).toEqual({ tempted: 1 });
  });
});

describe("Donjons et initiative (lot 4 argentum)", () => {
  const venture = fakeCard("S'aventurer", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Venture into the dungeon." });
  /** Lance la carte « Venture into the dungeon » (remise en main) et répond au choix éventuel. */
  function ventureOnce(g: GameState, id: string, choice?: string): GameState {
    if (g.cards[id]!.zone !== "hand") g = act(g, "p1", { type: "moveCard", cardId: id, to: "hand", force: true });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    const p = pending(g);
    if (p && choice) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: p, cardIds: [`choix:${choice}`] }));
    return g;
  }

  it("Tomb of Annihilation : chaque salle se déclenche, puis le donjon est terminé (Gloom Stalker gagne la double initiative)", () => {
    for (const name of ["Nadaar, Selfless Paladin", "Gloom Stalker", "Undermountain Adventurer"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let stalker: string, spell: string;
    [g, stalker] = put(g, "p1", real("Gloom Stalker"));
    [g, spell] = inHand(g, "p1", venture);
    g = ventureOnce(g, spell, "Tomb of Annihilation");
    expect(g.players.p1!.dungeon).toMatchObject({ name: "Tomb of Annihilation", room: "Trapped Entry" });
    expect(g.players.p1!.life).toBe(39);
    expect(g.players.p2!.life).toBe(39);
    // Une autre créature à sacrifier : Oubliette fait défausser et sacrifier (309.4).
    let fodder: string;
    [g, fodder] = put(g, "p1", creature("Sacrifiée", 1, 1));
    g = ventureOnce(g, spell, "Oubliette");
    expect(g.players.p1!.dungeon!.room).toBe("Oubliette");
    while (g.replacementChoice) {
      const { options } = g.replacementChoice;
      g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: options.some((o) => o.id === fodder) ? fodder : options[0]!.id }));
    }
    expect(g.cards[fodder]!.zone).toBe("graveyard");
    expect(hasKeyword(g, g.cards[stalker]!, "Double strike")).toBe(false);
    g = ventureOnce(g, spell);
    // Cradle of the Death God : The Atropal, puis le donjon est terminé.
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "The Atropal")).toBe(true);
    expect(g.players.p1!.dungeon).toBeUndefined();
    expect(g.players.p1!.completedDungeons).toEqual(["Tomb of Annihilation"]);
    expect(hasKeyword(g, g.cards[stalker]!, "Double strike")).toBe(true);
  });

  it("Initiative : Undermountain Adventurer entre dans Undercity ; un adversaire qui blesse au combat la prend", () => {
    let g = toMain(newTestGame(2));
    let adventurer: string, attacker: string;
    [g, attacker] = put(g, "p2", creature("Attaquant", 2, 2));
    [g, adventurer] = inHand(g, "p1", real("Undermountain Adventurer"));
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: adventurer }));
    expect(g.initiative).toBe("p1");
    expect(g.players.p1!.dungeon).toMatchObject({ name: "Undercity", room: "Secret Entrance" });
    // Secret Entrance : chercher un terrain de base (le choix est proposé, on n'en prend aucun ici).
    g = endTurn(resolveAll(g), "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p1" }] });
    g = act(g, "p2", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "declareBlockers", blocks: [] });
    g = act(g, "p2", { type: "nextStep", to: "combatDamage" });
    // 725.2 : c'est une capacité déclenchée, l'initiative change de main à sa résolution.
    expect(g.initiative).toBe("p1");
    expect(g.stack.length).toBe(1);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(38);
    expect(g.initiative).toBe("p2");
    expect(g.players.p2!.dungeon).toMatchObject({ name: "Undercity", room: "Secret Entrance" });
  });
});
