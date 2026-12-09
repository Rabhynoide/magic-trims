import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import { creatureStats } from "../src/combat.js";

// Nev, the Practical Dean (préconstruit From Cute to Brute) : Oracle exact.
const nev = () => fakeCard("Nev, the Practical Dean", { typeLine: "Legendary Creature — Merfolk Wizard", manaCost: "{2}{G}{U}", power: "3", toughness: "3", oracleText: "Creatures you control with counters on them have trample.\nWhenever you cast your first spell with {X} in its mana cost each turn, put X +1/+1 counters on Nev." });
const xSpell = (n: string) => fakeCard(n, { typeLine: "Sorcery", manaCost: "{X}{G}", manaValue: 1, oracleText: "You gain 1 life." });

describe("Nev, the Practical Dean : sort à X (#503)", () => {
  it("X = 0 : aucun marqueur, jamais NaN", () => {
    let g = toMain(newTestGame(2));
    let id: string, s1: string;
    [g, id] = put(g, "p1", nev());
    [g, s1] = inHand(g, "p1", xSpell("Rituel X"));
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: s1, x: 0 } as never);
    g = resolveAll(g);
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(Object.values(g.cards[id]!.counters).every((n) => Number.isFinite(n))).toBe(true);
  });
  it("X = 3 au premier sort du tour : 3 marqueurs +1/+1", () => {
    let g = toMain(newTestGame(2));
    let id: string, s1: string;
    [g, id] = put(g, "p1", nev());
    [g, s1] = inHand(g, "p1", xSpell("Rituel X"));
    g = mana(g, "p1", "GCCC");
    g = act(g, "p1", { type: "castSpell", cardId: s1, x: 3 } as never);
    g = resolveAll(g);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(3);
    expect(creatureStats(g, g.cards[id]!).power).toBe(6);
  });
});
