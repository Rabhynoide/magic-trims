import { describe, expect, it } from "vitest";
import { parseSpellEffects } from "../src/effects.js";
import { cardSupport } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";

const level = (name: string, typeLine: string, oracleText: string) => cardSupport({ name, typeLine, oracleText } as never).level;

describe("Terrains, tours et phases de combat supplémentaires (lot 2)", () => {
  it("lit plusieurs tours supplémentaires et plusieurs terrains", () => {
    expect(parseSpellEffects("Target player takes two extra turns after this one.", "Time Stretch").effects[0]).toMatchObject({ type: "extraTurn", count: 2 });
    expect(parseSpellEffects("You may play up to three additional lands this turn.", "Summer Bloom").effects[0]).toEqual({ type: "extraLand", count: 3 });
    expect(parseSpellEffects("After this main phase, there are two additional combat phases.", "Full Throttle").effects[0]).toMatchObject({ type: "extraPhases", phases: ["combat", "combat"] });
  });

  it("lit la phase de combat supplémentaire conditionnée à la première phase de combat", () => {
    const r = parseSpellEffects("If it's the first combat phase of your turn, there is an additional combat phase after this phase.", "Tifa");
    expect(r.effects[0]).toMatchObject({ type: "extraPhases", onlyIf: "firstCombatYourTurn" });
    expect(parseSpellEffects("If it's your main phase, there is an additional combat phase after this phase, followed by an additional main phase.", "Overpowering Attack").effects[0]).toMatchObject({ phases: ["combat", "main"], onlyIf: "yourMainPhase" });
  });

  it("lit « attacks for the first time each turn », « untap it » et « They gain … » après un dégagement", () => {
    const aurelia = parsePermanentAbilities("Whenever Aurelia attacks for the first time each turn, untap all creatures you control. After this phase, there is an additional combat phase.", "Aurelia", "Creature");
    expect(aurelia.unknown).toEqual([]);
    expect(aurelia.triggers[0]!.condition).toMatchObject({ on: "combat", attacks: true, first: true });
    expect(level("Bloodthirster", "Creature", "Whenever this creature deals combat damage to a player, untap it. After this phase, there is an additional combat phase.")).toBe("full");
    expect(level("Karlach", "Creature", "Whenever you attack, if it's the first combat phase of the turn, untap all attacking creatures. They gain first strike until end of turn. After this phase, there is an additional combat phase.")).toBe("full");
    expect(level("Genji Glove", "Artifact — Equipment", "Whenever equipped creature attacks, if it's the first combat phase of the turn, untap it. After this phase, there is an additional combat phase.")).toBe("full");
  });

  it("lit les statiques de terrain et de tour supplémentaire", () => {
    expect(level("Storm Cauldron", "Artifact", "Each player may play an additional land during each of their turns.")).toBe("full");
    expect(level("Gerrard's Hourglass Pendant", "Artifact", "If a player would begin an extra turn, that player skips that turn instead.")).toBe("full");
  });
});
