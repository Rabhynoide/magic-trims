import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { applyColoredReductions } from "../src/statics.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

// 118.7 / 601.2f : réductions de coût d'un mana coloré.
const MOROPHON = fakeCard("Morophon, the Boundless", {
  typeLine: "Legendary Creature — Shapeshifter", manaCost: "{7}", manaValue: 7, power: "6", toughness: "6",
  oracleText: "Changeling (This card is every creature type.)\nAs Morophon enters, choose a creature type.\nSpells of the chosen type you cast cost {W}{U}{B}{R}{G} less to cast. This effect reduces only the amount of colored mana you pay.\nOther creatures you control of the chosen type get +1/+1.",
});
const EDGEWALKER = fakeCard("Edgewalker", {
  typeLine: "Creature — Human Cleric", manaCost: "{1}{W}{B}", manaValue: 3, power: "2", toughness: "2",
  oracleText: "Cleric spells you cast cost {W}{B} less to cast. This effect reduces only the amount of colored mana you pay. (For example, if you cast a Cleric spell with mana cost {1}{W}, it costs {1} to cast.)",
});
// Sans la phrase « reduces only the amount of colored mana » (Aang, Master of Elements, Goblin Influx Array) : 118.7b s'applique.
const GOBLINS = fakeCard("Chef gobelin", {
  typeLine: "Creature — Goblin", manaCost: "{2}{R}", manaValue: 3, power: "2", toughness: "2",
  oracleText: "Goblin spells you cast cost {R} less to cast.",
});
const elf = (cost: string) => fakeCard("Elfe", { typeLine: "Creature — Elf", manaCost: cost, manaValue: 3, power: "1", toughness: "1" });
const cleric = (cost: string) => fakeCard("Clerc", { typeLine: "Creature — Human Cleric", manaCost: cost, manaValue: 2, power: "1", toughness: "1" });
const goblin = (cost: string) => fakeCard("Gobelin", { typeLine: "Creature — Goblin", manaCost: cost, manaValue: 2, power: "1", toughness: "1" });

describe("Réductions de coût colorées (118.7, 601.2f)", () => {
  it("applyColoredReductions : symbole exact, puis hybride ou phyrexian, puis générique si permis", () => {
    const only = (c: string) => ({ color: c, toGeneric: false });
    const gen = (c: string) => ({ color: c, toGeneric: true });
    expect(applyColoredReductions("{4}{R}{W}{W}", ["W", "U", "B", "R", "G"].map(only))).toEqual({ cost: "{4}{W}", generic: 0 });
    // Ruling de Morophon : {2}{W/U}{W/U} peut être payé {2}{W}{U} puis réduit à {2}.
    expect(applyColoredReductions("{2}{W/U}{W/U}", ["W", "U", "B", "R", "G"].map(only))).toEqual({ cost: "{2}", generic: 0 });
    expect(applyColoredReductions("{1}{G/P}", [only("G")])).toEqual({ cost: "{1}", generic: 0 });
    expect(applyColoredReductions("{2}", [only("R")])).toEqual({ cost: "{2}", generic: 0 });
    // 118.7b : le coût n'a pas de {R} ; 118.7c : deux {R} de réduction pour un seul {R}.
    expect(applyColoredReductions("{2}", [gen("R")])).toEqual({ cost: "{2}", generic: 1 });
    expect(applyColoredReductions("{3}{R}", [gen("R"), gen("R")])).toEqual({ cost: "{3}", generic: 1 });
  });

  it("Edgewalker et la réduction colorée sans la phrase restrictive sont lus", () => {
    expect(cardSupport(EDGEWALKER)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(GOBLINS)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(MOROPHON).level).toBe("full");
  });

  it("Morophon réduit aussi les symboles hybrides du sort", () => {
    let g = toMain(newTestGame(2));
    let morophon: string, spell: string;
    [g, morophon] = put(g, "p1", MOROPHON);
    g.cards[morophon]!.chosenType = "Elf";
    [g, spell] = inHand(g, "p1", elf("{1}{G/W}{G/W}"), 1);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("battlefield");
  });

  it("Morophon ne réduit pas le générique (« reduces only the amount of colored mana »)", () => {
    let g = toMain(newTestGame(2));
    let morophon: string, spell: string;
    [g, morophon] = put(g, "p1", MOROPHON);
    g.cards[morophon]!.chosenType = "Elf";
    [g, spell] = inHand(g, "p1", elf("{3}"), 1);
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell })).toBeTruthy();
  });

  it("Edgewalker : un Clerc {1}{W} coûte {1}, un Clerc {2} reste à {2}", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g] = put(g, "p1", EDGEWALKER);
    [g, a] = inHand(g, "p1", cleric("{1}{W}"), 1);
    [g, b] = inHand(g, "p1", cleric("{2}"), 2);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: a }));
    expect(g.cards[a]!.zone).toBe("battlefield");
    g = mana(g, "p1", "C");
    expect(refuse(g, "p1", { type: "castSpell", cardId: b })).toBeTruthy();
  });

  it("118.7b : « cost {R} less » sans la phrase restrictive réduit le générique d'un sort sans {R}", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", GOBLINS);
    [g, spell] = inHand(g, "p1", goblin("{2}"), 1);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("battlefield");
  });

  it("601.2f : la hausse générique s'ajoute avant la réduction colorée qui retombe sur le générique", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", GOBLINS);
    [g] = put(g, "p2", fakeCard("Taxe", { typeLine: "Artifact", oracleText: "Creature spells cost {1} more to cast." }), 1);
    [g, spell] = inHand(g, "p1", goblin("{G}"), 2);
    // {G} + {1} de taxe, puis {R} de réduction sans {R} dans le coût : {1} retiré du générique (118.7b), reste {G}.
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("battlefield");
  });
});
