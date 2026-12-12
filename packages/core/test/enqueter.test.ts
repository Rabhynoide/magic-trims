import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { parseTriggerCondition } from "../src/triggers.js";

/** Enquêter (701.16, issue #90) : formes lues en plus, Oracle exact des cartes. */
const full = (name: string, typeLine: string, oracleText: string) => cardSupport({ name, typeLine, oracleText } as never).level;

describe("Enquêter : formes lues", () => {
  it("déclencheur « Whenever a A, B, or C you control enters » (April O'Neil)", () => {
    expect(full("April O'Neil, Live on the Scene", "Legendary Creature — Human", "Whenever a Mutant, Ninja, or Turtle you control enters, investigate.")).toBe("full");
    expect(full("Foo", "Creature", "Whenever a Goblin, Elf, or Orc you control attacks, draw a card.")).toBe("full");
  });

  it("« this Case enters, investigate » (Case of the Filched Falcon)", () => {
    expect(full("Case of the Filched Falcon", "Enchantment — Case", "When this Case enters, investigate.")).toBe("full");
  });

  it("« Target player investigates » (Panther Pounce) et « Investigate X times, where X is … »", () => {
    expect(parseSpellEffects("Target player investigates.", "Panther Pounce").effects[0]).toMatchObject({ type: "investigate", count: 1, who: { target: 0 } });
    expect(full("Foo", "Sorcery", "Investigate X times, where X is the number of creatures you control.")).toBe("full");
  });

  it("« is dealt N or more damage » (Innocent Bystander) : seuil lu", () => {
    expect(parseTriggerCondition("~ is dealt 3 or more damage")).toEqual({ on: "damaged", minAmount: 3 });
    expect(full("Innocent Bystander", "Creature — Human Citizen", "Whenever this creature is dealt 3 or more damage, investigate.")).toBe("full");
  });
});
