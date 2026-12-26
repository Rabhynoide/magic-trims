import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { act, creature, inHand, mana, pending, put, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";

const PLOW = fakeCard("Plow Through Reito", { typeLine: "Instant — Arcane", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], oracleText: "Sweep — Return any number of Plains you control to their owner's hand. Target creature gets +1/+1 until end of turn for each Plains returned this way." });
const RABID = fakeCard("Rabid Attack", { typeLine: "Instant", manaCost: "{4}{B}", manaValue: 5, colors: ["B"], oracleText: "Until end of turn, any number of target creatures you control each get +1/+0 and gain \"When this creature dies, draw a card.\"" });
const PLAINS = fakeCard("Plains", { typeLine: "Basic Land — Plains" });

describe("« any number of » : restes", () => {
  it("Plow Through Reito : le joueur choisit combien de Plaines renvoyer, le bonus suit ce nombre", () => {
    expect(cardSupport(PLOW).level).toBe("full");
    let g = toMain(newTestGame(2));
    let spell: string, bear: string, p1: string, p2: string, p3: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, p1] = put(g, "p1", PLAINS);
    [g, p2] = put(g, "p1", PLAINS);
    [g, p3] = put(g, "p1", PLAINS);
    [g, spell] = inHand(g, "p1", PLOW);
    g = mana(g, "p1", "WW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.min).toBe(0);
    expect(choice.max).toBe(3);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [p1, p2] }));
    expect(g.cards[p1]!.zone).toBe("hand");
    expect(g.cards[p2]!.zone).toBe("hand");
    expect(g.cards[p3]!.zone).toBe("battlefield");
    expect(creatureStats(g, g.cards[bear]!).power).toBe(4);
  });

  it("Rabid Attack : chaque créature visée gagne le bonus et la capacité", () => {
    expect(cardSupport(RABID).level).toBe("full");
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2));
    [g, b] = put(g, "p1", creature("Ours B", 3, 3));
    [g, spell] = inHand(g, "p1", RABID);
    g = mana(g, "p1", "BBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[a]!).power).toBe(3);
    expect(creatureStats(g, g.cards[b]!).power).toBe(4);
  });
});
