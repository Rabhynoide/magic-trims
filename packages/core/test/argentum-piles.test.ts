import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { newTestGame } from "./helpers.js";
import { act, inHand, mana, pending, real, resolveAll, toMain } from "./argentum-helpers.js";

function answer(g: GameState, ids: string[]): GameState {
  const id = pending(g)!;
  const c = g.cards[id]!;
  return act(g, c.cardChoice!.playerId ?? c.controllerId, { type: "chooseCards", cardId: id, cardIds: ids });
}

describe("Deux tas (lot 3 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Fact or Fiction", "Steam Augury", "Sphinx of Uthuun", "Unesh, Criosphinx Sovereign"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Fact or Fiction : l'adversaire choisi sépare, le lanceur prend un tas, l'autre va au cimetière", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Fact or Fiction"));
    g = mana(g, "p1", "UUUU");
    const top = g.players.p1!.zones.library.slice(0, 5);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    // Le lanceur désigne l'adversaire.
    expect(g.cards[pending(g)!]!.cardChoice!.options).toEqual(["joueur:p2", "joueur:p3"]);
    g = answer(g, ["joueur:p3"]);
    // p3 sépare : deux cartes dans le premier tas.
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p3");
    // L'interface sépare les cartes en deux colonnes.
    expect(g.cards[pending(g)!]!.cardChoice!.kind).toBe("pilesSplit");
    g = answer(g, top.slice(0, 2));
    // Le lanceur prend le second tas (trois cartes) ; les deux tas sont visibles en colonnes.
    const pick = g.cards[pending(g)!]!.cardChoice!;
    expect(pick.playerId).toBe("p1");
    expect(pick.kind).toBe("pilesPick");
    expect(pick.piles).toEqual([top.slice(0, 2), top.slice(2)]);
    g = resolveAll(answer(g, [pick.options[1]!]));
    for (const id of top.slice(2)) expect(g.cards[id]!.zone).toBe("hand");
    for (const id of top.slice(0, 2)) expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("Steam Augury : le lanceur sépare, l'adversaire choisit le tas qu'il met en main", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Steam Augury"));
    g = mana(g, "p1", "UURR");
    const top = g.players.p1!.zones.library.slice(0, 5);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p1");
    g = answer(g, top.slice(0, 1));
    const pick = g.cards[pending(g)!]!.cardChoice!;
    expect(pick.playerId).toBe("p2");
    g = resolveAll(answer(g, [pick.options[0]!]));
    expect(g.cards[top[0]!]!.zone).toBe("hand");
    for (const id of top.slice(1)) expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("401.4 : « the other on the bottom of your library in any order » : le lanceur range l'autre tas", () => {
    const card = { ...real("Fact or Fiction"), name: "Tas dessous", oracleText: "Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other on the bottom of your library in any order." };
    expect(cardSupport(card).level).toBe("full");
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", card);
    g = mana(g, "p1", "UUUU");
    const top = g.players.p1!.zones.library.slice(0, 5);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = answer(g, top.slice(0, 2));
    const pick = g.cards[pending(g)!]!.cardChoice!;
    g = answer(g, [pick.options[0]!]);
    // Les trois cartes du second tas : le lanceur choisit leur ordre (la dernière tout en dessous).
    const order = g.cards[pending(g)!]!.cardChoice!;
    expect(order).toMatchObject({ kind: "order", playerId: "p1", options: top.slice(2) });
    g = resolveAll(answer(g, [top[4]!, top[2]!, top[3]!]));
    for (const id of top.slice(0, 2)) expect(g.cards[id]!.zone).toBe("hand");
    expect(g.players.p1!.zones.library.slice(-3)).toEqual([top[4], top[2], top[3]]);
  });
});
