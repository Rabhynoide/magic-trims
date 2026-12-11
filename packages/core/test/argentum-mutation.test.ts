import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, pending, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const bear = () => fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2", oracleText: "Vigilance", keywords: ["Vigilance"] });
const human = () => fakeCard("Village Guard", { typeLine: "Creature — Human Soldier", manaCost: "{1}{W}", power: "2", toughness: "2" });

/** Lance Dreamtail Heron en mutant sur la cible, puis répond au choix dessus / dessous. */
function mutate(g: GameState, target: string, where: "Au-dessus" | "Au-dessous"): [GameState, string] {
  let heron: string;
  [g, heron] = inHand(g, "p1", real("Dreamtail Heron"));
  g = mana(g, "p1", "UUUU");
  g = resolveAll(act(g, "p1", { type: "castSpell", cardId: heron, castAlt: "mutate", targets: [{ kind: "card", id: target }] }));
  expect(pending(g)).toBe(heron);
  g = act(g, "p1", { type: "chooseCards", cardId: heron, cardIds: [`choix:${where}`] });
  return [resolveAll(g), heron];
}

describe("Mutation (lot 8 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Dreamtail Heron", "Gemrazer"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("au-dessus : le permanent prend la carte du dessus et garde les capacités du dessous ; « whenever this creature mutates »", () => {
    let g = toMain(newTestGame(2));
    let host: string;
    [g, host] = put(g, "p1", bear());
    const hand = g.players.p1!.zones.hand.length;
    let heron: string;
    [g, heron] = mutate(g, host, "Au-dessus");
    expect(g.cards[heron]).toBeUndefined();
    const merged = g.cards[host]!;
    expect(merged.zone).toBe("battlefield");
    expect(g.cardData[merged.cardId]!.name).toBe("Dreamtail Heron");
    expect(creatureStats(g, merged)).toEqual({ power: 3, toughness: 4 });
    expect(hasKeyword(g, merged, "Flying")).toBe(true);
    expect(hasKeyword(g, merged, "Vigilance")).toBe(true);
    // Même objet : pas de mal d'invocation, pas d'arrivée.
    expect(merged.summoningSick).toBeFalsy();
    // La carte du sort a quitté la main, puis « draw a card ».
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });

  it("au-dessous : le permanent reste l'Ours, avec le vol en plus ; il quitte le champ de bataille avec ses deux cartes", () => {
    let g = toMain(newTestGame(2));
    let host: string;
    [g, host] = put(g, "p1", bear());
    [g] = mutate(g, host, "Au-dessous");
    const merged = g.cards[host]!;
    expect(g.cardData[merged.cardId]!.name).toBe("Grizzly Bears");
    expect(creatureStats(g, merged)).toEqual({ power: 2, toughness: 2 });
    expect(hasKeyword(g, merged, "Flying")).toBe(true);
    const graveyard = g.players.p1!.zones.graveyard.length;
    g = act(g, "p1", { type: "moveCard", cardId: host, to: "graveyard", force: true });
    const names = g.players.p1!.zones.graveyard.slice(0, graveyard + 2).map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(g.players.p1!.zones.graveyard.length).toBe(graveyard + 2);
    expect(names).toEqual(expect.arrayContaining(["Grizzly Bears", "Dreamtail Heron"]));
  });

  it("903.9b : un commandant sous la pile mutée qui irait en main peut aller en zone de commandement", () => {
    let g = toMain(newTestGame(2));
    let host: string, heron: string, bounce: string;
    [g, host] = put(g, "p1", bear());
    [g, heron] = inHand(g, "p1", real("Dreamtail Heron"));
    g = structuredClone(g);
    g.cards[heron]!.isCommander = true;
    g = mana(g, "p1", "UUUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: heron, castAlt: "mutate", targets: [{ kind: "card", id: host }] }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: heron, cardIds: ["choix:Au-dessous"] }));
    expect(g.cards[host]!.merged?.length).toBe(2);
    [g, bounce] = inHand(g, "p1", fakeCard("Unsummon", { typeLine: "Instant", manaCost: "{U}", colors: ["U"], oracleText: "Return target creature to its owner's hand." }));
    g = act(mana(g, "p1", "U"), "p1", { type: "castSpell", cardId: bounce, targets: [{ kind: "card", id: host }] });
    g = resolveAll(g);
    expect(g.replacementChoice?.what).toMatch(/Dreamtail Heron/);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "command" }));
    const command = g.players.p1!.zones.command.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(command).toContain("Dreamtail Heron");
    expect(g.players.p1!.zones.hand.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toContain("Grizzly Bears");
  });

  it("la cible : une créature non-Humain qu'on possède ; sans cible légale à la résolution, la créature arrive seule", () => {
    let g = toMain(newTestGame(2));
    let guard: string, theirs: string, host: string, heron: string;
    [g, guard] = put(g, "p1", human());
    [g, theirs] = put(g, "p2", bear());
    [g, host] = put(g, "p1", bear());
    [g, heron] = inHand(g, "p1", real("Dreamtail Heron"));
    g = mana(g, "p1", "UUUU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: heron, castAlt: "mutate", targets: [{ kind: "card", id: guard }] })).toMatch(/muter/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: heron, castAlt: "mutate", targets: [{ kind: "card", id: theirs }] })).toMatch(/muter/);
    g = act(g, "p1", { type: "castSpell", cardId: heron, castAlt: "mutate", targets: [{ kind: "card", id: host }] });
    g = act(g, "p1", { type: "moveCard", cardId: host, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[heron]!.zone).toBe("battlefield");
    expect(g.cards[heron]!.merged).toBeUndefined();
  });
});

describe("Fusion (lot 8 argentum)", () => {
  it("701.42 / 603.4 : sans Midnight Scavengers, la capacité de Graf Rats ne se déclenche pas (condition d'intervention)", () => {
    let g = toMain(newTestGame(2));
    let rats: string;
    [g, rats] = put(g, "p1", real("Graf Rats"));
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    expect(g.stack.filter((id) => g.cards[id]!.ability?.sourceId === rats).length).toBe(0);
  });

  it("Graf Rats et Midnight Scavengers fusionnent en Chittering Host, qui part avec ses deux cartes", () => {
    for (const name of ["Graf Rats", "Midnight Scavengers"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let rats: string, scavengers: string;
    [g, rats] = put(g, "p1", real("Graf Rats"));
    [g, scavengers] = put(g, "p1", real("Midnight Scavengers"));
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    const host = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]!.name === "Chittering Host")!;
    expect(host).toBeDefined();
    expect(host.instanceId).toBe(rats);
    expect(g.cards[scavengers]).toBeUndefined();
    expect(creatureStats(g, host)).toEqual({ power: 5, toughness: 6 });
    expect(hasKeyword(g, host, "Menace")).toBe(true);
    const graveyard = g.players.p1!.zones.graveyard.length;
    g = act(g, "p1", { type: "moveCard", cardId: host.instanceId, to: "graveyard", force: true });
    const names = g.players.p1!.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
    expect(g.players.p1!.zones.graveyard.length).toBe(graveyard + 2);
    expect(names).toEqual(expect.arrayContaining(["Graf Rats", "Midnight Scavengers"]));
  });
});
