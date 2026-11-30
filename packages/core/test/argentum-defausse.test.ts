import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, pending, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Répond au choix en attente avec les premières cartes proposées. */
function answer(g: GameState): { g: GameState; playerId: string; chosen: string[] } {
  const id = pending(g)!;
  const choice = g.cards[id]!.cardChoice!;
  const chosen = choice.options.slice(0, choice.min);
  const playerId = choice.playerId ?? g.cards[id]!.controllerId;
  return { g: act(g, playerId, { type: "chooseCards", cardId: id, cardIds: chosen }), playerId, chosen };
}

describe("Défausse imposée, retracer et saut (lot 6 argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Mind Rot", "Hypnotic Specter", "Burglar Rat", "Raven's Crime", "Radical Idea"]) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Mind Rot : le joueur ciblé choisit les deux cartes qu'il défausse", () => {
    let g = toMain(newTestGame(2));
    let rot: string;
    [g, rot] = inHand(g, "p1", real("Mind Rot"));
    g = mana(g, "p1", "BBB");
    const hand = g.players.p2!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: rot, targets: [{ kind: "player", id: "p2" }] }));
    const r = answer(g);
    expect(r.playerId).toBe("p2");
    g = resolveAll(r.g);
    expect(g.players.p2!.zones.hand.length).toBe(hand - 2);
    for (const id of r.chosen) expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("Burglar Rat : chaque adversaire choisit, dans l'ordre des tours", () => {
    let g = toMain(newTestGame(3));
    let rat: string;
    [g, rat] = inHand(g, "p1", real("Burglar Rat"));
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: rat }));
    const first = answer(g);
    expect(first.playerId).toBe("p2");
    const second = answer(first.g);
    expect(second.playerId).toBe("p3");
    g = resolveAll(second.g);
    expect(g.cards[first.chosen[0]!]!.zone).toBe("graveyard");
    expect(g.cards[second.chosen[0]!]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.graveyard.length).toBe(0);
  });

  it("Retracer : relancé depuis le cimetière en défaussant une carte de terrain (Raven's Crime)", () => {
    let g = toMain(newTestGame(2));
    let crime: string;
    [g, crime] = inHand(g, "p1", real("Raven's Crime"));
    g = act(g, "p1", { type: "moveCard", cardId: crime, to: "graveyard", force: true });
    let land: string;
    [g, land] = inHand(g, "p1", fakeCard("Swamp", { typeLine: "Basic Land — Swamp" }), 1);
    const other = g.players.p1!.zones.hand.find((id) => !/\bLand\b/.test(g.cardData[g.cards[id]!.cardId]!.typeLine));
    g = mana(g, "p1", "B");
    if (other) expect(refuse(g, "p1", { type: "castSpell", cardId: crime, graveyardCast: "discard", discardCost: other, targets: [{ kind: "player", id: "p2" }] })).toMatch(/terrain/);
    g = act(g, "p1", { type: "castSpell", cardId: crime, graveyardCast: "discard", discardCost: land, targets: [{ kind: "player", id: "p2" }] });
    expect(g.cards[land]!.zone).toBe("graveyard");
    g = resolveAll(answer(resolveAll(g)).g);
    // Retracer n'exile pas : la carte retourne au cimetière.
    expect(g.cards[crime]!.zone).toBe("graveyard");
  });

  it("Saut : relancé depuis le cimetière en défaussant une carte, puis exilé (Radical Idea)", () => {
    let g = toMain(newTestGame(2));
    let idea: string;
    [g, idea] = inHand(g, "p1", real("Radical Idea"));
    g = act(g, "p1", { type: "moveCard", cardId: idea, to: "graveyard", force: true });
    const discard = g.players.p1!.zones.hand[0]!;
    g = mana(g, "p1", "UU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: idea, graveyardCast: "discard", discardCost: discard }));
    expect(g.cards[discard]!.zone).toBe("graveyard");
    expect(g.cards[idea]!.zone).toBe("exile");
  });
});
