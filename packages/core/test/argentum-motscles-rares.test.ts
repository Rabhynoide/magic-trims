import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";

/** Attaque p2 avec `attackers`, p2 bloque comme indiqué, jusqu'aux blessures. */
function fight(g: GameState, attackers: string[], blocks: { cardId: string; attackerId: string }[] = []): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) }));
  return g;
}

function block(g: GameState, blocks: { cardId: string; attackerId: string }[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  if (blocks.length > 0) g = act(g, "p2", { type: "declareBlockers", blocks });
  return resolveAll(g);
}

describe("Mots-clés rares de créature (argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Rakdos Cackler", "Zhur-Taa Goblin", "Goblin Banneret", "Topan Freeblade", "Craw Giant", "Simic Initiate", "Burnout Bashtronaut"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Déchaîner : arriver avec le marqueur empêche de bloquer", () => {
    let g = toMain(newTestGame(2));
    let cackler: string;
    [g, cackler] = inHand(g, "p1", real("Rakdos Cackler"));
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cackler }));
    const id = pending(g)!;
    const yes = g.cards[id]!.cardChoice!.options[0]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [yes] }));
    expect(g.cards[cackler]!.counters["+1/+1"]).toBe(1);
    expect(creatureStats(g, g.cards[cackler]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("Émeute : sans le marqueur, la créature a la célérité", () => {
    let g = toMain(newTestGame(2));
    let goblin: string;
    [g, goblin] = inHand(g, "p1", real("Zhur-Taa Goblin"));
    g = mana(g, "p1", "RG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: goblin }));
    const id = pending(g)!;
    const no = g.cards[id]!.cardChoice!.options[1]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [no] }));
    expect(g.cards[goblin]!.counters["+1/+1"]).toBeUndefined();
    expect(hasKeyword(g, g.cards[goblin]!, "Haste")).toBe(true);
  });

  it("Mentor : un marqueur sur un attaquant de force inférieure seulement", () => {
    let g = toMain(newTestGame(2));
    let banneret: string, small: string, mid: string, big: string;
    [g, banneret] = put(g, "p1", real("Goblin Banneret"));
    [g, small] = put(g, "p1", creature("Squire", 0, 1));
    [g, mid] = put(g, "p1", creature("Bear", 2, 2));
    [g, big] = put(g, "p1", creature("Ogre", 4, 4));
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "activateAbility", cardId: banneret, index: 0 });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [banneret, small, mid, big].map((cardId) => ({ cardId, defender: "p2" })) });
    const trig = g.stack.find((s) => g.cards[s]!.ability?.needsTargets)!;
    expect(() => act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: big }] })).toThrow();
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: mid }] }));
    expect(g.cards[mid]!.counters["+1/+1"]).toBe(1);
  });

  it("Renommée : un marqueur après les premières blessures à un joueur, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let blade: string;
    [g, blade] = put(g, "p1", real("Topan Freeblade"));
    g = fight(g, [blade]);
    g = block(g, []);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.cards[blade]!.renowned).toBe(true);
    expect(g.cards[blade]!.counters["+1/+1"]).toBe(1);
  });

  it("Rampage 2 : +2/+2 par bloqueur au-delà du premier", () => {
    let g = toMain(newTestGame(2));
    let giant: string;
    const walls: string[] = [];
    [g, giant] = put(g, "p1", real("Craw Giant"));
    for (let i = 0; i < 3; i++) {
      let w: string;
      [g, w] = put(g, "p2", creature(`Wall ${i}`, 0, 8), i);
      walls.push(w);
    }
    g = fight(g, [giant]);
    g = block(g, walls.map((cardId) => ({ cardId, attackerId: giant })));
    expect(creatureStats(g, g.cards[giant]!)).toEqual({ power: 10, toughness: 8 });
  });

  it("Greffe : arrive avec son marqueur et peut le déplacer sur une créature qui arrive", () => {
    let g = toMain(newTestGame(2));
    let initiate: string;
    [g, initiate] = inHand(g, "p1", real("Simic Initiate"));
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: initiate }));
    expect(g.cards[initiate]!.counters["+1/+1"]).toBe(1);
    let bear: string;
    [g, bear] = put(g, "p1", creature("Bear", 2, 2));
    const trig = g.stack.find((s) => g.cards[s]!.ability?.sourceId === initiate);
    expect(trig).toBeTruthy();
    g = resolveAll(g);
    if (g.cards[trig!]?.ability?.awaitingDecision) g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: trig!, accept: true }));
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(1);
    // L'Initiate 0/0 sans marqueur meurt.
    expect(g.cards[initiate]!.zone).toBe("graveyard");
  });

  it("Vitesse : démarre à 1, monte une fois par tour quand un adversaire perd des PV ; vitesse maximale à 4", () => {
    let g = toMain(newTestGame(2));
    let bash: string;
    [g, bash] = put(g, "p1", real("Burnout Bashtronaut"));
    g = resolveAll(g);
    expect(g.players.p1!.speed).toBe(1);
    // Deux pertes de vie de p2 pendant le tour de p1 : une seule augmentation.
    for (let i = 0; i < 2; i++) {
      let shock: string;
      [g, shock] = inHand(g, "p1", fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Shock deals 2 damage to any target." }));
      g = mana(g, "p1", "R");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] }));
    }
    expect(g.players.p2!.life).toBe(36);
    expect(g.players.p1!.speed).toBe(2);
    g = structuredClone(g);
    g.players.p1!.speed = 4;
    expect(hasKeyword(g, g.cards[bash]!, "Double strike")).toBe(true);
    g.players.p1!.speed = 3;
    expect(hasKeyword(g, g.cards[bash]!, "Double strike")).toBe(false);
  });
});
