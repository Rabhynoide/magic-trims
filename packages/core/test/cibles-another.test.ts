import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

// 115.3 : « another target » après une première cible désigne un autre objet que celui choisi pour elle.
const bear = (n: string) => fakeCard(n, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2" });
const spell = (text: string) => fakeCard("Sort", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: text });
const card = (id: string) => ({ kind: "card" as const, id });

describe("« Another target » (115.3)", () => {
  it("« Target creature … Another target creature … » : la même créature ne peut pas être choisie deux fois", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, s: string;
    [g, a] = put(g, "p2", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"), 1);
    [g, s] = inHand(g, "p1", spell("Target creature gets +1/+0 until end of turn. Another target creature gets -1/-0 until end of turn."));
    g = mana(g, "p1", "R");
    expect(refuse(g, "p1", { type: "castSpell", cardId: s, targets: [card(a), card(a)] })).toMatch(/Another target/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [card(a), card(b)] }));
    expect(g.cards[s]!.zone).toBe("graveyard");
  });

  it("« Then that creature deals damage equal to its power to another target creature » : pas la créature déjà ciblée", () => {
    let g = toMain(newTestGame(2));
    let ours: string, theirs: string, s: string;
    [g, ours] = put(g, "p1", bear("Ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    [g, s] = inHand(g, "p1", spell("Put a +1/+1 counter on target creature. Then that creature deals damage equal to its power to another target creature."), 1);
    g = mana(g, "p1", "R");
    expect(refuse(g, "p1", { type: "castSpell", cardId: s, targets: [card(ours), card(ours)] })).toMatch(/Another target/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [card(ours), card(theirs)] }));
    expect(g.cards[theirs]!.zone).toBe("graveyard");
  });
});
