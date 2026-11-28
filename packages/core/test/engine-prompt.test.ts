import { describe, expect, it } from "vitest";
import { classifyGap, enginePrompt } from "../src/index.js";

describe("prompt moteur", () => {
  it("classe les phrases par famille et issue", () => {
    expect(classifyGap("Ward {2}").issue).toBe(106);
    expect(classifyGap("Whenever you cast a spell, draw a card.").slug).toBe("pioche-pv-variantes");
    expect(classifyGap("Whenever a creature dies, scry 1.").slug).toBe("declencheur-meurt");
    expect(classifyGap("Spells you cast cost {1} less to cast.").issue).toBe(53);
    // Gix : « jouer sans payer » après un exil n'est pas une réduction de coût.
    expect(classifyGap("{4}{B}{B}{B}, Discard X cards: Exile the top X cards of target opponent's library. You may play lands and cast spells from among cards exiled this way without paying their mana costs.").issue).toBe(61);
    expect(classifyGap("You may cast target card without paying its mana cost.").issue).toBe(53);
  });

  it("ne liste que les cartes non gérées", () => {
    const text = enginePrompt({
      name: "Test",
      commanders: "Mon Chef",
      entries: [
        { card: { name: "Grizzly Bears", typeLine: "Creature — Bear", oracleText: "" }, quantity: 1 },
        { card: { name: "Weird Thing", typeLine: "Creature — Wizard", oracleText: "Whenever you vote, monstrosity 2." }, quantity: 1 },
      ],
    });
    expect(text).toContain("Weird Thing");
    expect(text).not.toContain("Grizzly Bears");
    expect(text).toContain("Refs #N");
  });
});
