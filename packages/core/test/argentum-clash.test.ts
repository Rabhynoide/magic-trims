import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, pending, put, real, resolveAll, toMain } from "./argentum-helpers.js";

const big = fakeCard("Gros", { typeLine: "Sorcery", manaCost: "{5}", manaValue: 5 });
const small = fakeCard("Petit", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1 });

/** Répond à la question en attente (le joueur désigné, ou le contrôleur). */
function answer(g: GameState, ids: string[]): GameState {
  const id = pending(g)!;
  const c = g.cards[id]!;
  return act(g, c.cardChoice!.playerId ?? c.controllerId, { type: "chooseCards", cardId: id, cardIds: ids });
}

/** Research the Deep : p1 pioche, puis affronte p2 avec `mine` contre `theirs` sur le dessus. */
function research(mine: typeof big, theirs: typeof big): [GameState, string] {
  let g = toMain(newTestGame(2));
  let spell: string;
  [g, spell] = inHand(g, "p1", real("Research the Deep"));
  [g] = inLibrary(g, "p1", mine, 1); // la première carte est piochée par le sort
  [g] = inLibrary(g, "p2", theirs, 0);
  g = mana(g, "p1", "UU");
  return [resolveAll(act(g, "p1", { type: "castSpell", cardId: spell })), spell];
}

describe("Affrontement (lot 3 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Research the Deep", "Titan's Revenge", "Oaken Brawler", "Sylvan Echoes", "Ringskipper", "Springjack Knight", "Weed Strangle"])
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("gagné : chacun choisit dessus ou dessous, puis le sort revient en main (Research the Deep)", () => {
    let [g, spell] = research(big, small);
    expect(g.log.some((l) => /Alice gagne l'affrontement/.test(l.message))).toBe(true);
    // Le joueur actif répond d'abord : il garde sa carte dessus.
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p1");
    const myTop = g.players.p1!.zones.library[0]!;
    g = answer(g, []);
    // L'adversaire met la sienne dessous.
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p2");
    const theirTop = g.players.p2!.zones.library[0]!;
    g = answer(g, [theirTop]);
    g = resolveAll(g);
    expect(g.players.p1!.zones.library[0]).toBe(myTop);
    expect(g.players.p2!.zones.library.at(-1)).toBe(theirTop);
    expect(g.cards[spell]!.zone).toBe("hand");
  });

  it("perdu (ou égalité) : le sort va au cimetière", () => {
    let [g, spell] = research(small, small);
    expect(g.log.some((l) => /ne gagne pas l'affrontement/.test(l.message))).toBe(true);
    g = resolveAll(answer(answer(g, []), []));
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("à plusieurs, on choisit l'adversaire ; « whenever you clash and win » se déclenche (Oaken Brawler, Sylvan Echoes)", () => {
    let g = toMain(newTestGame(3));
    let brawler: string;
    [g] = put(g, "p1", real("Sylvan Echoes"));
    [g, brawler] = inHand(g, "p1", real("Oaken Brawler"));
    [g] = inLibrary(g, "p1", big, 0);
    [g] = inLibrary(g, "p3", small, 0);
    g = mana(g, "p1", "WWWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: brawler }));
    // La capacité d'arrivée : choisir l'adversaire.
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.options).toEqual(["joueur:p2", "joueur:p3"]);
    g = answer(g, ["joueur:p3"]);
    g = answer(answer(g, []), []);
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(g);
    // Sylvan Echoes : « you may draw a card ».
    const echoes = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    expect(echoes).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: echoes, accept: true }));
    expect(g.cards[brawler]!.counters?.["+1/+1"]).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});
