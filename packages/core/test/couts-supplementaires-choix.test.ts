import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { creatureStats } from "../src/combat.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Une carte de la fin de la main (`put` prend la première). */
const enMain = (g: GameState, pid: string, card: CardData) => inHand(g, pid, card, 6);
const sort = (name: string, oracleText: string, manaCost: string, colors: string[] = ["B"]): CardData => fakeCard(name, { typeLine: "Sorcery", oracleText, manaCost, manaValue: 2, colors });

describe("Coûts supplémentaires au choix, behold, blight, exil, n'importe combien (601.2b)", () => {
  it("Bone Shards : sacrifier une créature OU défausser une carte", () => {
    let g = toMain(newTestGame(2));
    let s: string, a: string, cible: string;
    [g, s] = enMain(g, "p1", sort("Bone Shards", "As an additional cost to cast this spell, sacrifice a creature or discard a card.\nDestroy target creature or planeswalker.", "{B}"));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    [g, cible] = put(g, "p2", creature("Cible", 2, 2));
    g = mana(g, "p1", "B");
    refuse(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }] });
    const g1 = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ option: 0, cards: [a] }] }));
    expect(g1.cards[a]!.zone).toBe("graveyard");
    expect(g1.cards[cible]!.zone).toBe("graveyard");
    const carte = g.players.p1!.zones.hand.find((id) => id !== s)!;
    const g2 = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ option: 1, cards: [carte] }] }));
    expect(g2.cards[carte]!.zone).toBe("graveyard");
    expect(g2.cards[a]!.zone).toBe("battlefield");
  });

  it("Lethal Sting : un marqueur -1/-1 sur une de ses créatures (blight)", () => {
    let g = toMain(newTestGame(2));
    let s: string, a: string, cible: string;
    [g, s] = enMain(g, "p1", sort("Lethal Sting", "As an additional cost to cast this spell, put a -1/-1 counter on a creature you control.\nDestroy target creature.", "{2}{B}"));
    [g, a] = put(g, "p1", creature("Ours", 3, 3));
    [g, cible] = put(g, "p2", creature("Cible", 2, 2));
    g = mana(g, "p1", "BBB");
    refuse(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }] });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ cards: [a] }] }));
    expect(g.cards[a]!.counters["-1/-1"]).toBe(1);
    expect(g.cards[cible]!.zone).toBe("graveyard");
  });

  it("Caustic Exhale : behold un Dragon (de la main) ou payer {1}", () => {
    let g = toMain(newTestGame(2));
    let s: string, dragon: string, cible: string;
    [g, s] = enMain(g, "p1", sort("Caustic Exhale", "As an additional cost to cast this spell, behold a Dragon or pay {1}.\nTarget creature gets -3/-3 until end of turn.", "{B}"));
    [g, dragon] = inHand(g, "p1", fakeCard("Dragon", { typeLine: "Creature — Dragon", oracleText: "", manaCost: "{4}{R}", manaValue: 5, colors: ["R"] }), 5);
    [g, cible] = put(g, "p2", creature("Cible", 2, 2));
    g = mana(g, "p1", "B");
    refuse(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }] });
    const g1 = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ cards: [dragon] }] }));
    expect(g1.cards[dragon]!.zone).toBe("hand"); // révélé, pas défaussé ni exilé
    expect(g1.cards[cible]!.zone).toBe("graveyard");
    const g2 = resolveAll(act(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ mana: true }] }));
    expect(g2.cards[cible]!.zone).toBe("graveyard");
  });

  it("Corpse Cobble : sacrifier n'importe combien de créatures, le jeton a la force totale", () => {
    let g = toMain(newTestGame(2));
    let s: string, a: string, b: string;
    [g, s] = enMain(g, "p1", sort("Corpse Cobble", "As an additional cost to cast this spell, sacrifice any number of creatures.\nCreate an X/X blue and black Zombie creature token with menace, where X is the total power of the sacrificed creatures.", "{U}{B}", ["U", "B"]));
    [g, a] = put(g, "p1", creature("Ours", 3, 3));
    [g, b] = put(g, "p1", creature("Loup", 2, 2));
    g = mana(g, "p1", "UB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, extraCosts: [{ cards: [a, b] }] }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    const jeton = Object.values(g.cards).find((c) => c.controllerId === "p1" && c.zone === "battlefield" && /Zombie/.test(g.cardData[c.cardId]?.typeLine ?? ""));
    expect(jeton).toBeTruthy();
    expect(creatureStats(g, jeton!).power).toBe(5);
  });

  it("Necrotic Fumes : exiler une créature qu'on contrôle", () => {
    let g = toMain(newTestGame(2));
    let s: string, a: string, cible: string;
    [g, s] = enMain(g, "p1", sort("Necrotic Fumes", "As an additional cost to cast this spell, exile a creature you control.\nExile target creature or planeswalker.", "{1}{B}{B}"));
    [g, a] = put(g, "p1", creature("Ours", 3, 3));
    [g, cible] = put(g, "p2", creature("Cible", 2, 2));
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ cards: [a] }] }));
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[cible]!.zone).toBe("exile");
  });

  it("Shared Discovery : engager quatre créatures", () => {
    let g = toMain(newTestGame(2));
    let s: string;
    [g, s] = enMain(g, "p1", sort("Shared Discovery", "As an additional cost to cast this spell, tap four untapped creatures you control.\nDraw three cards.", "{U}", ["U"]));
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) { let id: string; [g, id] = put(g, "p1", creature(`C${i}`, 1, 1)); ids.push(id); }
    g = mana(g, "p1", "U");
    refuse(g, "p1", { type: "castSpell", cardId: s, extraCosts: [{ cards: ids.slice(0, 3) }] });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, extraCosts: [{ cards: ids }] }));
    expect(ids.every((id) => g.cards[id]!.tapped)).toBe(true);
  });

  it("Vicious Betrayal : +2/+2 pour chaque créature sacrifiée", () => {
    let g = toMain(newTestGame(2));
    let s: string, a: string, b: string, cible: string;
    [g, s] = enMain(g, "p1", sort("Vicious Betrayal", "As an additional cost to cast this spell, sacrifice any number of creatures.\nTarget creature gets +2/+2 until end of turn for each creature sacrificed this way.", "{3}{B}{B}"));
    [g, a] = put(g, "p1", creature("Ours", 3, 3));
    [g, b] = put(g, "p1", creature("Loup", 2, 2));
    [g, cible] = put(g, "p1", creature("Chat", 1, 1));
    g = mana(g, "p1", "BBBBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: cible }], extraCosts: [{ cards: [a, b] }] }));
    expect(creatureStats(g, g.cards[cible]!)).toMatchObject({ power: 5, toughness: 5 });
  });
});
