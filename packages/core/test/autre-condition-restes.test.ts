import { describe, expect, it } from "vitest";
import { cardSupport, parsePermanentAbilities } from "../src/index.js";
import { fakeCard } from "./helpers.js";

// Conditions de déclenchement restantes (issue #75) : lecture exacte de l'Oracle et forme de la condition.
const CARTES: Record<string, { typeLine: string; oracleText: string; condition: Record<string, unknown> }> = {
  "Avalanche of Sector 7": {
    typeLine: "Creature — Elemental",
    oracleText: "Whenever an opponent activates an ability of an artifact they control, ~ deals 1 damage to that player.",
    condition: { on: "activated", whose: "opponent", artifact: true },
  },
  "Wizened Mentor": {
    typeLine: "Creature — Human Wizard",
    oracleText: "Whenever an opponent activates an ability of a permanent that isn't a mana ability, you create a 1/1 white Zombie creature token. This ability triggers only once each turn.",
    condition: { on: "activated", whose: "opponent" },
  },
  "Growing Dread": {
    typeLine: "Enchantment",
    oracleText: "Whenever you turn a permanent face up, put a +1/+1 counter on it.",
    condition: { on: "turnedFaceUp", whose: "you" },
  },
  "Experiment Twelve": {
    typeLine: "Creature — Human Scientist",
    oracleText: "Whenever this creature or another creature you control is turned face up, put +1/+1 counters on that creature equal to its power.",
    condition: { on: "turnedFaceUp", whose: "you", another: true, orSelf: true, creature: true },
  },
  "Salt Road Ambushers": {
    typeLine: "Creature — Human Ranger",
    oracleText: "Whenever another permanent you control is turned face up, if it's a creature, put two +1/+1 counters on it.",
    condition: { on: "turnedFaceUp", whose: "you", another: true, creature: true },
  },
};

describe("Autre condition de déclenchement (préconstruits)", () => {
  for (const [name, c] of Object.entries(CARTES)) {
    it(`${name} : entièrement gérée, condition lue`, () => {
      const card = fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText });
      expect(cardSupport(card)).toEqual({ level: "full", unknown: [] });
      const t = parsePermanentAbilities(c.oracleText.replace(/~/g, name), name, c.typeLine).triggers[0]!;
      expect(t.condition).toMatchObject(c.condition);
    });
  }

  it("Wizened Mentor : une seule fois par tour", () => {
    const t = parsePermanentAbilities(CARTES["Wizened Mentor"]!.oracleText, "Wizened Mentor", "Creature — Human Wizard").triggers[0]!;
    expect(t.oncePerTurn).toBe(true);
  });
});
