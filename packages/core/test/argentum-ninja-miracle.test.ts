import { describe, expect, it } from "vitest";
import { creatureStats, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { endTurn, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

describe("Miracle, ninjutsu et grâce (argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Temporal Mastery", "Ninja of the Deep Hours", "Boon Satyr"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Miracle : la première carte piochée se révèle et se lance pour son coût de miracle", () => {
    let g = newTestGame(2);
    let mastery: string;
    [g, mastery] = inLibrary(g, "p2", real("Temporal Mastery"));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "draw" });
    expect(g.cards[mastery]!.zone).toBe("hand");
    expect(g.players.p2!.miracleOffer?.cardId).toBe(mastery);
    g = act(g, "p2", { type: "revealMiracle", cardId: mastery });
    expect(g.stack.length).toBe(1);
    // Le déclencheur se résout : lancer (ou non) pendant sa résolution.
    g = mana(g, "p2", "UU");
    g = resolveAll(g);
    g = act(g, "p2", { type: "decideOptional", cardId: g.stack[0]!, accept: true });
    expect(g.pendingCast?.cardId).toBe(mastery);
    g = act(g, "p2", { type: "castSpell", cardId: mastery });
    expect(g.cards[mastery]!.zone).toBe("stack");
    expect(g.players.p2!.manaPool.U).toBe(0);
  });

  it("Miracle : une autre action y renonce, et la vue adverse ne montre rien", () => {
    let g = newTestGame(2);
    let mastery: string;
    [g, mastery] = inLibrary(g, "p2", real("Temporal Mastery"));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "draw" });
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    expect(refuse(g, "p2", { type: "revealMiracle", cardId: mastery })).toMatch(/Miracle/);
  });

  it("Ninjutsu : renvoie un attaquant non bloqué, le Ninja arrive engagé et attaquant", () => {
    let g = toMain(newTestGame(2));
    let bear: string, ninja: string;
    [g, bear] = put(g, "p1", creature("Bear", 2, 2));
    [g, ninja] = inHand(g, "p1", real("Ninja of the Deep Hours"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    g = mana(g, "p1", "UU");
    // Avant les bloqueurs, l'attaquant n'est pas encore « non bloqué ».
    expect(refuse(g, "p1", { type: "activateAbility", cardId: ninja, index: 0, sacrifice: bear })).toMatch(/non bloqué/);
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = mana(g, "p1", "UU");
    g = act(g, "p1", { type: "activateAbility", cardId: ninja, index: 0, sacrifice: bear });
    expect(g.cards[bear]!.zone).toBe("hand");
    g = resolveAll(g);
    expect(g.cards[ninja]!.zone).toBe("battlefield");
    expect(g.cards[ninja]!.tapped).toBe(true);
    expect(g.combat?.attackers[ninja]).toBe("p2");
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.players.p2!.life).toBe(38);
  });

  it("Grâce : Aura sur une créature, puis redevient une créature quand l'hôte part", () => {
    let g = toMain(newTestGame(2));
    let bear: string, satyr: string;
    [g, bear] = put(g, "p1", creature("Bear", 2, 2));
    [g, satyr] = inHand(g, "p1", real("Boon Satyr"));
    g = mana(g, "p1", "GGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: satyr, castAlt: "bestow", targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[satyr]!.attachedTo).toBe(bear);
    expect(isCreature(g, g.cards[satyr]!)).toBe(false);
    expect(creatureStats(g, g.cards[bear]!)).toEqual({ power: 6, toughness: 4 });
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[satyr]!.zone).toBe("battlefield");
    expect(isCreature(g, g.cards[satyr]!)).toBe(true);
    expect(creatureStats(g, g.cards[satyr]!)).toEqual({ power: 4, toughness: 2 });
  });

  it("Grâce : cible devenue illégale, le sort arrive comme une créature", () => {
    let g = toMain(newTestGame(2));
    let bear: string, satyr: string;
    [g, bear] = put(g, "p1", creature("Bear", 2, 2));
    [g, satyr] = inHand(g, "p1", real("Boon Satyr"));
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: satyr, castAlt: "bestow", targets: [{ kind: "card", id: bear }] });
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[satyr]!.zone).toBe("battlefield");
    expect(isCreature(g, g.cards[satyr]!)).toBe(true);
    expect(g.cards[satyr]!.attachedTo).toBeUndefined();
  });
});
