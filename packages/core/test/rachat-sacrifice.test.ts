import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

// Rachat (702.27a) dont le coût n'est pas du mana : Constant Mists, « Buyback—Sacrifice a land. » (Oracle exact).

const MISTS = fakeCard("Constant Mists", { typeLine: "Instant", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], oracleText: "Buyback—Sacrifice a land. (You may sacrifice a land in addition to any other costs as you cast this spell. If you do, put this card into your hand as it resolves.)\nPrevent all combat damage that would be dealt this turn." });
const FOREST = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });

describe("Rachat : sacrifier un terrain (702.27a)", () => {
  it("la carte est gérée", () => {
    expect(cardSupport(MISTS)).toEqual({ level: "full", unknown: [] });
  });

  it("rachat payé : un terrain sacrifié, la carte revient en main", () => {
    let g = toMain(newTestGame(2));
    let land: string, mists: string;
    [g, land] = put(g, "p1", FOREST);
    [g, mists] = inHand(g, "p1", MISTS);
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: mists, kicked: true })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mists, kicked: true, sacrifice: land }));
    expect(g.cards[land]!.zone).toBe("graveyard");
    expect(g.cards[mists]!.zone).toBe("hand");
  });

  it("sans rachat : la carte va au cimetière", () => {
    let g = toMain(newTestGame(2));
    let mists: string;
    [g] = put(g, "p1", FOREST);
    [g, mists] = inHand(g, "p1", MISTS);
    g = resolveAll(act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: mists }));
    expect(g.cards[mists]!.zone).toBe("graveyard");
  });
});
