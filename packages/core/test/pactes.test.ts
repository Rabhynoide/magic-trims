import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, resolveAll, toMain } from "./argentum-helpers.js";

// 603.7 : « At the beginning of your next upkeep, pay {…}. If you don't, you lose the game. » (pactes) : capacité retardée,
// au prochain entretien du lanceur ; « If you don't » se lit comme « unless you pay ». Oracle exact.

const PACT = fakeCard("Slaughter Pact", { typeLine: "Sorcery", manaCost: "{0}", manaValue: 0, colors: ["B"], oracleText: "Destroy target nonblack creature.\nAt the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game." });
const DISCARD = fakeCard("Delayed Discard", { typeLine: "Sorcery", manaCost: "{0}", manaValue: 0, oracleText: "Draw three cards.\nAt the beginning of your next upkeep, discard three cards at random." });

describe("Pactes et « your next upkeep » (603.7)", () => {
  it("les cartes sont gérées", () => {
    expect(cardSupport(PACT)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(DISCARD)).toEqual({ level: "full", unknown: [] });
  });

  it("le pacte se déclenche à l'entretien suivant du lanceur, pas à celui de l'adversaire", () => {
    let g = toMain(newTestGame(2));
    let pact: string;
    [g, pact] = inHand(g, "p1", { ...PACT, oracleText: "Draw a card.\nAt the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game." });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: pact }));
    expect(g.delayedTriggers?.length).toBe(1);
    g = resolveAll(endTurn(g, "p1"));
    expect(g.delayedTriggers?.length).toBe(1);
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceId === pact);
    expect(trig).toBeDefined();
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });

  it("sans payer, le lanceur perd la partie", () => {
    let g = toMain(newTestGame(3));
    let pact: string;
    [g, pact] = inHand(g, "p1", { ...PACT, oracleText: "Draw a card.\nAt the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game." });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: pact }));
    g = endTurn(endTurn(endTurn(g, "p1"), "p2"), "p3");
    g = resolveAll(g);
    const trig = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: false });
    expect(g.players.p1!.hasConceded).toBe(true);
  });

  it("en payant, la partie continue", () => {
    let g = toMain(newTestGame(3));
    let pact: string;
    [g, pact] = inHand(g, "p1", { ...PACT, oracleText: "Draw a card.\nAt the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game." });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: pact }));
    g = endTurn(endTurn(endTurn(g, "p1"), "p2"), "p3");
    g = mana(g, "p1", "BBB");
    g = resolveAll(g);
    const trig = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: trig, accept: true }));
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.hasConceded).toBe(false);
  });
});
