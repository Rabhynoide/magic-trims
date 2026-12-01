import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, real, resolveAll, toMain } from "./argentum-helpers.js";

const divination = () => fakeCard("Divination", { typeLine: "Sorcery", manaCost: "{U}", oracleText: "Draw two cards." });

describe("Pioches remplacées (lot 5 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Laboratory Maniac", "Notion Thief"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Laboratory Maniac : piocher dans une bibliothèque vide fait gagner la partie", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g] = put(g, "p1", real("Laboratory Maniac"));
    [g, spell] = inHand(g, "p1", divination());
    for (const id of [...g.players.p1!.zones.library]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile", force: true });
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.players.p2!.hasConceded).toBe(true);
    expect(g.players.p3!.hasConceded).toBe(true);
    expect(g.players.p1!.hasConceded).toBeFalsy();
  });

  it("Notion Thief : les pioches d'un adversaire hors de son étape de pioche vont à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p2", real("Notion Thief"));
    [g, spell] = inHand(g, "p1", divination());
    g = mana(g, "p1", "U");
    const hands = { p1: g.players.p1!.zones.hand.length, p2: g.players.p2!.zones.hand.length };
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.players.p1!.zones.hand.length).toBe(hands.p1 - 1);
    expect(g.players.p2!.zones.hand.length).toBe(hands.p2 + 2);
  });
});
