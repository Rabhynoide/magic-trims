import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { parseStaticCondition } from "../src/statics.js";

describe("Filtres à seuil variable", () => {
  it("Ghastly Demise : « if its toughness is less than or equal to … » compare l'endurance de la cible à la résolution", () => {
    const r = parseSpellEffects("Destroy target nonblack creature if its toughness is less than or equal to the number of cards in your graveyard.", "Ghastly Demise");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "destroy", ifTargetIs: { target: 0, maxStat: { stat: "toughness" } } });
  });

  it("Dispersal Shield : un sort contré seulement si sa valeur de mana ne dépasse pas la quantité", () => {
    const r = parseSpellEffects("Counter target spell if its mana value is less than or equal to the greatest mana value among permanents you control.", "Dispersal Shield");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "counter", ifTargetIs: { maxStat: { stat: "manaValue" } } });
  });

  it("une comparaison stricte garde son sens (cmp)", () => {
    const r = parseSpellEffects("Destroy target creature if its power is greater than the number of lands you control.", "Test");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ ifTargetIs: { maxStat: { stat: "power", cmp: "gt" } } });
  });

  it("Engulf the Shore : « Return to their owners' hands all creatures with toughness … »", () => {
    const r = parseSpellEffects("Return to their owners' hands all creatures with toughness less than or equal to the number of Islands you control.", "Engulf the Shore");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "bounceAll", filter: { threshold: { stat: "toughness", cmp: "le" } } });
  });

  it("Squirming Emergence : « Return to the battlefield target … card in your graveyard with mana value … »", () => {
    const r = parseSpellEffects("Return to the battlefield target nonland permanent card in your graveyard with mana value less than or equal to the number of permanent cards in your graveyard.", "Squirming Emergence");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "fromGraveyard", to: "battlefield" });
  });

  it("points de vie par rapport au total de départ (Bhaal, Path of Bravery)", () => {
    expect(parseStaticCondition("your life total is less than or equal to half your starting life total")).toMatchObject({ stat: "atMostHalfStartingLife" });
    expect(parseStaticCondition("your life total is greater than or equal to your starting life total")).toMatchObject({ stat: "lifeAboveStart", min: 0 });
    expect(parseStaticCondition("your life total is less than your starting life total")).toMatchObject({ stat: "lifeAboveStart", max: -1 });
  });

  it("Bhaal, Path of Bravery, Ghastly Demise sont gérées", () => {
    const cartes: [string, string, string][] = [
      ["Bhaal, Lord of Murder", "Legendary Creature — God", "As long as your life total is less than or equal to half your starting life total, Bhaal has indestructible."],
      ["Path of Bravery", "Enchantment", "As long as your life total is greater than or equal to your starting life total, creatures you control get +1/+1."],
      ["Ghastly Demise", "Instant", "Destroy target nonblack creature if its toughness is less than or equal to the number of cards in your graveyard."],
    ];
    for (const [name, typeLine, oracleText] of cartes) expect(cardSupport({ name, typeLine, oracleText } as never).level, name).toBe("full");
  });
});
