import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, resolveAll, toMain } from "./argentum-helpers.js";

// Oracle exact (Scryfall, décembre 2026).
const DURESS = fakeCard("Duress", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Target opponent reveals their hand. You choose a noncreature, nonland card from it. That player discards that card." });
const INQUISITION = fakeCard("Inquisition of Kozilek", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Target player reveals their hand. You choose a nonland card from it with mana value 3 or less. That player discards that card." });
const VENGEFUL = fakeCard("Vengeful Possession", { typeLine: "Sorcery", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], oracleText: "You may discard a card. If you do, draw two cards." });
const HANABI = fakeCard("Hanabi Blast", { typeLine: "Instant", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], oracleText: "Hanabi Blast deals 2 damage to any target.\nDiscard a card at random." });

describe("Défausse et main, lot 2", () => {
  it("les cartes sont lues entières", () => {
    for (const c of [DURESS, INQUISITION, VENGEFUL]) expect(cardSupport(c as never), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Duress : seules les cartes non-créature et non-terrain sont proposées", () => {
    let g = toMain(newTestGame(2));
    let duress: string, bear: string, land: string, bolt: string;
    [g, duress] = inHand(g, "p1", DURESS, 0);
    [g, bear] = inHand(g, "p2", creature("Ours", 2, 2), 0);
    [g, land] = inHand(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaValue: 0, manaCost: "" }), 1);
    [g, bolt] = inHand(g, "p2", fakeCard("Bolt", { typeLine: "Instant", manaValue: 1, colors: ["R"] }), 2);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: duress, targets: [{ kind: "player", id: "p2" }] }));
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.options).toContain(bolt);
    expect(choice.options).not.toContain(bear);
    expect(choice.options).not.toContain(land);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [bolt] }));
    expect(g.cards[bolt]!.zone).toBe("graveyard");
    expect(g.cards[bear]!.zone).toBe("hand");
  });

  it("Inquisition of Kozilek : valeur de mana 3 ou moins", () => {
    let g = toMain(newTestGame(2));
    let inq: string, cheap: string, dear: string;
    [g, inq] = inHand(g, "p1", INQUISITION, 0);
    [g, cheap] = inHand(g, "p2", creature("Ours", 2, 2, { manaValue: 2 }), 0);
    [g, dear] = inHand(g, "p2", creature("Dragon", 5, 5, { manaValue: 6 }), 1);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: inq, targets: [{ kind: "player", id: "p2" }] }));
    const options = g.cards[pending(g)!]!.cardChoice!.options;
    expect(options).toContain(cheap);
    expect(options).not.toContain(dear);
  });

  it("Vengeful Possession : on pioche deux cartes seulement si on a défaussé", () => {
    let g = toMain(newTestGame(2));
    let sorcery: string;
    [g, sorcery] = inHand(g, "p1", VENGEFUL, 0);
    g = mana(g, "p1", "RRR");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sorcery }));
    const id = pending(g)!;
    const first = g.cards[id]!.cardChoice!.options[0]!;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [first] }));
    expect(g.cards[first]!.zone).toBe("graveyard");
    // La carte lancée sort de la main (−1), une défaussée (−1), deux piochées (+2).
    expect(g.players.p1!.zones.hand.length).toBe(hand - 2 + 2);

    let g2 = toMain(newTestGame(2));
    [g2, sorcery] = inHand(g2, "p1", VENGEFUL, 0);
    g2 = mana(g2, "p1", "RRR");
    g2 = resolveAll(act(g2, "p1", { type: "castSpell", cardId: sorcery }));
    g2 = resolveAll(act(g2, "p1", { type: "chooseCards", cardId: pending(g2)!, cardIds: [] }));
    expect(g2.players.p1!.zones.hand.length).toBe(hand - 1);
  });

  it("Hanabi Blast : blessures puis défausse au hasard", () => {
    let g = toMain(newTestGame(2));
    let blast: string;
    [g, blast] = inHand(g, "p1", HANABI, 0);
    g = mana(g, "p1", "RRR");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: blast, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 2);
  });
});
