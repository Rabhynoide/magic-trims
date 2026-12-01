import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inLibrary, put, real, resolveAll, toMain } from "./argentum-helpers.js";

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
