import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { act, inHand, inLibrary, mana, pending, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";

const SLAUGHTER = fakeCard("Slaughter Games", { typeLine: "Sorcery", manaCost: "{2}{B}{B}", manaValue: 4, colors: ["B"], oracleText: "This spell can't be countered.\nChoose a nonland card name. Search target opponent's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles." });
const LOST_LEGACY = fakeCard("Lost Legacy", { typeLine: "Sorcery", manaCost: "{1}{B}{B}", manaValue: 3, colors: ["B"], oracleText: "Choose a nonartifact, nonland card name. Search target player's graveyard, hand, and library for any number of cards with that name and exile them. That player shuffles, then draws a card for each card exiled from their hand this way." });
const named = (g: GameState, p: string, zone: "hand" | "exile" | "graveyard" | "library", name: string) => g.players[p]!.zones[zone].filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Recherche par nom (701.23) : Slaughter Games, Lost Legacy", () => {
  it("les deux cartes sont lues entièrement", () => {
    expect(cardSupport(SLAUGHTER).level).toBe("full");
    expect(cardSupport(LOST_LEGACY).level).toBe("full");
  });

  it("Slaughter Games exile toutes les copies du nom choisi (cimetière, main, bibliothèque) de l'adversaire", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", SLAUGHTER);
    const bolt = fakeCard("Éclair test", { typeLine: "Instant" });
    let inLib: string, inH: string, inGy: string;
    [g, inLib] = inLibrary(g, "p2", bolt, 5);
    [g, inH] = inHand(g, "p2", bolt);
    [g, inGy] = inHand(g, "p2", bolt);
    g = act(g, "p2", { type: "moveCard", cardId: inGy, to: "graveyard", force: true });
    g = mana(g, "p1", "BBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.cards[pending(g)!]!.cardChoice!.options).toContain("choix:Éclair test");
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Éclair test"] }));
    for (const id of [inLib, inH, inGy]) expect(g.cards[id]!.zone).toBe("exile");
  });

  it("Lost Legacy : le joueur pioche une carte par carte exilée de sa main", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", LOST_LEGACY);
    const bolt = fakeCard("Éclair test", { typeLine: "Instant" });
    [g] = inHand(g, "p2", bolt);
    [g] = inHand(g, "p2", bolt);
    const before = g.players.p2!.zones.hand.length;
    g = mana(g, "p1", "BBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Éclair test"] }));
    expect(named(g, "p2", "hand", "Éclair test").length).toBe(0);
    expect(g.players.p2!.zones.hand.length).toBe(before - 2 + 2);
  });
});
