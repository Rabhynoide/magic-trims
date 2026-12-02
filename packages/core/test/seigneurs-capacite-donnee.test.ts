import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard } from "./helpers.js";

const level = (name: string, oracleText: string, typeLine = "Creature — Human") => cardSupport(fakeCard(name, { typeLine, oracleText })).level;

describe("seigneurs qui donnent une capacité entre guillemets non lue", () => {
  it("ne sont plus comptés « full » (Kira, Tabernacle, Mesmeric Sliver)", () => {
    expect(level("Kira, Great Glass-Spinner", 'Creatures you control have "Whenever this creature becomes the target of a spell or ability for the first time each turn, counter that spell or ability."')).not.toBe("full");
    expect(level("The Tabernacle at Pendrell Vale", 'All creatures have "At the beginning of your upkeep, destroy this creature unless you pay {1}."', "Legendary Land")).not.toBe("full");
    expect(level("Mesmeric Sliver", 'All Slivers have "When this permanent enters, you may fateseal 1."', "Creature — Sliver")).not.toBe("full");
  });

  it("une capacité donnée lue reste « full » (Danny Pink)", () => {
    expect(level("Danny Pink", 'Creatures you control have "Whenever one or more +1/+1 counters are put on this creature for the first time each turn, draw a card."')).toBe("full");
  });
});
