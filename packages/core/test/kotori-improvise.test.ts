import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, fails, place, real, resolveAll, toMain } from "./kotori-oracle-helpers.js";

const ROCK = fakeCard("Rock", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, colors: [], oracleText: "" });

describe("Improvise", () => {
  it("Universal Surveillance, Organic Extinction, Kappa Cannoneer : le mot-clé est lu", () => {
    for (const n of ["Universal Surveillance", "Organic Extinction"]) expect(cardSupport(real(n)).unknown, n).toEqual([]);
    expect(cardSupport(real("Kappa Cannoneer")).unknown.join("\n")).not.toMatch(/Improvise/);
  });

  it("des artefacts engagés paient le mana générique (X compris)", () => {
    let g = toMain(newTestGame(2));
    let r1: string, r2: string, spell: string;
    [g, r1] = place(g, ROCK, "battlefield");
    [g, r2] = place(g, ROCK, "battlefield");
    [g, spell] = place(g, real("Universal Surveillance"), "hand");
    const handBefore = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 3 });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 2, improvise: [r1, r2] }));
    expect(g.cards[r1]!.tapped).toBe(true);
    expect(g.cards[r2]!.tapped).toBe(true);
    // Deux cartes piochées pour X = 2 (la carte lancée a quitté la main).
    expect(g.players.p1!.zones.hand.length).toBe(handBefore - 1 + 2);
  });

  it("refuse un artefact engagé, d'un autre joueur, ou un sort sans Improvise", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string, plain: string;
    [g, mine] = place(g, ROCK, "battlefield");
    [g, theirs] = place(g, ROCK, "battlefield", "p2");
    [g, spell] = place(g, real("Universal Surveillance"), "hand");
    [g, plain] = place(g, fakeCard("Bolt", { typeLine: "Instant", manaCost: "{1}", manaValue: 1, oracleText: "" }), "hand", "p1", 1);
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 3 });
    expect(fails(g, "p1", { type: "castSpell", cardId: spell, x: 1, improvise: [theirs] })).toMatch(/que tu contrôles/);
    expect(fails(g, "p1", { type: "castSpell", cardId: plain, improvise: [mine] })).toMatch(/Improvise/);
    const tapped = structuredClone(g);
    tapped.cards[mine]!.tapped = true;
    expect(fails(tapped, "p1", { type: "castSpell", cardId: spell, x: 1, improvise: [mine] })).toMatch(/engagé/);
  });
});
