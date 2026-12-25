import { describe, expect, it } from "vitest";
import { parseSpellEffects } from "../src/effects.js";
import { manaSpentCondHolds } from "../src/statics.js";
import { symbolesDepenses } from "../src/mana.js";
import { conditionManaDepense } from "../src/lecteurs/mana-depense.js";

describe("mana dépensé pour lancer le sort (601.2h)", () => {
  it("Adamant : au moins trois mana de la couleur", () => {
    const c = conditionManaDepense("at least three red mana was spent to cast ~")!;
    expect(manaSpentCondHolds("RRRW", "", c)).toBe(true);
    expect(manaSpentCondHolds("RRWW", "", c)).toBe(false);
  });
  it("Adamant : trois mana de la même couleur", () => {
    const c = conditionManaDepense("at least three mana of the same color was spent to cast this spell")!;
    expect(manaSpentCondHolds("UUUR", "", c)).toBe(true);
    expect(manaSpentCondHolds("URGW", "", c)).toBe(false);
  });
  it("Opus : cinq mana ou plus pour le sort lancé", () => {
    const c = conditionManaDepense("five or more mana was spent to cast that spell")!;
    expect(c.of).toBe("event");
    expect(manaSpentCondHolds("12345".replace(/\d/g, "C"), "", c)).toBe(true);
    expect(manaSpentCondHolds("CCCC", "", c)).toBe(false);
  });
  it("{W}{U} dépensés, « unless » nie la condition", () => {
    const c = conditionManaDepense("{W}{U} was spent to cast ~")!;
    expect(manaSpentCondHolds("WU1".replace("1", "C"), "", c)).toBe(true);
    expect(manaSpentCondHolds("WC", "", c)).toBe(false);
    expect(manaSpentCondHolds("WC", "", { ...c, not: true })).toBe(true);
  });
  it("Slaying Fire : la blessure de base n'a lieu que sans adamant, l'autre seulement avec", () => {
    const r = parseSpellEffects("~ deals 3 damage to any target.\nAdamant — If at least three red mana was spent to cast ~, it deals 4 damage instead.", "Slaying Fire");
    const d = r.effects.filter((e) => e.type === "damage");
    expect(d).toHaveLength(2);
    expect(d[0]!.ifManaSpent).toMatchObject({ color: "R", min: 3, not: true });
    expect(d[1]!.ifManaSpent).toMatchObject({ color: "R", min: 3 });
    expect(r.targets).toHaveLength(1);
  });
  it("Steel Exemplar : deux couleurs ou plus (le mana incolore ne compte pas), condition niée", () => {
    const c = conditionManaDepense("two or more colors of mana were spent to cast ~")!;
    expect(manaSpentCondHolds("WUC", "", c)).toBe(true);
    expect(manaSpentCondHolds("WWC", "", c)).toBe(false);
    expect(manaSpentCondHolds("WWC", "", { ...c, not: true })).toBe(true);
  });
  it("Wumpus Aberration : {C} n'a pas été dépensé", () => {
    const c = conditionManaDepense("{C} wasn't spent to cast ~")!;
    expect(manaSpentCondHolds("WUB", "", c)).toBe(true);
    expect(manaSpentCondHolds("WC", "", c)).toBe(false);
  });
  it("« for each {G}{G} spent » : chaque paire de mana vert compte une fois", () => {
    expect(symbolesDepenses("GGGGG", "GG")).toBe(2);
    expect(symbolesDepenses("GGWW", "GG")).toBe(1);
    expect(symbolesDepenses("GWUB", "GG")).toBe(0);
    expect(symbolesDepenses(undefined, "UU")).toBe(0);
  });
});
