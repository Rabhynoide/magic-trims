import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, endTurn, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { GameState } from "../src/types.js";

// « At the beginning of your next upkeep, return that card … If you do, discard cards equal to that creature's toughness. » (603.7, Oracle exact).
// Rulings de Vanish into Memory : la force juste avant l'exil, l'endurance une fois revenue (sans ses marqueurs).

const VANISH = fakeCard("Vanish into Memory", { typeLine: "Instant", manaCost: "{2}{W}{U}", colors: ["W", "U"], oracleText: "Exile target creature. You draw cards equal to that creature's power. At the beginning of your next upkeep, return that card to the battlefield under its owner's control. If you do, discard cards equal to that creature's toughness." });
const OGRE = fakeCard("Hill Ogre", { typeLine: "Creature — Ogre", manaCost: "{3}{R}", power: "3", toughness: "2", colors: ["R"], oracleText: "" });

/** Résout la pile en répondant aux questions de défausse par `pick`. */
function answer(g: GameState, pick: (g: GameState) => string): GameState {
  for (let i = 0; i < 10; i++) {
    g = resolveAll(g);
    if (!g.replacementChoice) break;
    g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: pick(g) });
  }
  return g;
}

describe("Ton prochain entretien : retour différé d'un objet", () => {
  it("Vanish into Memory est gérée", () => {
    expect(cardSupport(VANISH)).toEqual({ level: "full", unknown: [] });
  });

  it("Vanish into Memory : pioche selon la force, retour au prochain entretien du lanceur, défausse selon l'endurance", () => {
    let g = toMain(newTestGame(2));
    let ogre: string, spell: string;
    [g, ogre] = put(g, "p2", OGRE);
    g.cards[ogre]!.counters["+1/+1"] = 1;
    [g, spell] = inHand(g, "p1", VANISH);
    g = mana(g, "p1", "WUWU");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: ogre }] }));
    // 4/3 avec son marqueur : 4 cartes.
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 4);
    expect(g.cards[ogre]!.zone).toBe("exile");
    const kept = g.players.p1!.zones.hand[0]!;
    g = endTurn(resolveAll(endTurn(g, "p1")), "p2");
    expect(g.turn.step).toBe("upkeep");
    const before = g.players.p1!.zones.hand.length;
    g = answer(g, (g) => g.replacementChoice!.options.find((o) => o.id !== kept)!.id);
    expect(g.turn.activePlayerId).toBe("p1");
    const back = g.players.p2!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Hill Ogre");
    expect(back).toBeDefined();
    expect(g.cards[back!]!.counters["+1/+1"] ?? 0).toBe(0);
    // Endurance une fois revenue : 2 (sans le marqueur), et la carte gardée est toujours en main.
    expect(g.players.p1!.zones.hand.length).toBe(before - 2);
    expect(g.players.p1!.zones.hand).toContain(kept);
  });
});
