import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { newTestGame } from "./helpers.js";
import { act, inHand, mana, pending, real, resolveAll, toMain } from "./argentum-helpers.js";

/** Chaque votant répond à son tour ; `ballots` dans l'ordre (en partant du lanceur). */
function vote(g: GameState, ballots: string[]): GameState {
  for (const b of ballots) {
    const id = pending(g)!;
    const choice = g.cards[id]!.cardChoice!;
    g = act(g, choice.playerId!, { type: "chooseCards", cardId: id, cardIds: [`choix:${b}`] });
  }
  return resolveAll(g);
}

describe("Vote (lot 3 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Orchard Elemental", "Tyrant's Choice", "Plea for Power"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("dilemme du conseil : chaque vote compte (Orchard Elemental)", () => {
    let g = toMain(newTestGame(3));
    let orchard: string;
    [g, orchard] = inHand(g, "p1", real("Orchard Elemental"));
    g = mana(g, "p1", "GGGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: orchard }));
    // Les votants, en partant du contrôleur.
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p1");
    expect(g.cards[pending(g)!]!.cardChoice!.kind).toBe("vote");
    expect(g.cards[pending(g)!]!.cardChoice!.votes).toEqual([]);
    // Le deuxième votant voit déjà le vote du premier (les votes sont publics).
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:sprout"] });
    expect(g.cards[pending(g)!]!.cardChoice!.votes).toEqual([{ name: g.players.p1!.name, option: "sprout" }]);
    g = vote(g, ["harvest", "sprout"]);
    expect(g.cards[orchard]!.counters["+1/+1"]).toBe(4);
    expect(g.players.p1!.life).toBe(43);
    expect(g.log.some((l) => /Résultat du vote : sprout 2, harvest 1/.test(l.message))).toBe(true);
  });

  it("volonté du conseil : l'égalité donne l'option « or the vote is tied » (Tyrant's Choice)", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Tyrant's Choice"));
    g = mana(g, "p1", "BB");
    g = vote(resolveAll(act(g, "p1", { type: "castSpell", cardId: spell })), ["death", "torture"]);
    expect(g.players.p2!.life).toBe(36);
  });

  it("volonté du conseil : la majorité l'emporte (Plea for Power)", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Plea for Power"));
    g = mana(g, "p1", "UUUU");
    const hand = g.players.p1!.zones.hand.length;
    g = vote(resolveAll(act(g, "p1", { type: "castSpell", cardId: spell })), ["time", "knowledge", "knowledge"]);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 3);
  });
});
