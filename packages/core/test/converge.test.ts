import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";

describe("Converge et « where X is » (lot 1)", () => {
  it("le préfixe « Converge — » est un mot de capacité devant n'importe quel effet", () => {
    const r = parseSpellEffects("Converge — Target player discards X cards, where X is the number of colors of mana spent to cast this spell.", "Arcane Omens");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "discardPlayers", countAmount: { q: { colorsSpent: true } } });
  });

  it("Prismatic Ending : la valeur de mana de la cible est comparée à la résolution", () => {
    const r = parseSpellEffects("Converge — Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.", "Prismatic Ending");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "exile", ifTargetIs: { target: 0, maxStat: { stat: "manaValue", amount: { q: { colorsSpent: true } } } } });
  });

  it("« draw X cards and lose X life, where X is … » : les deux X reçoivent la quantité", () => {
    for (const texte of [
      "Converge — You draw X cards and lose X life, where X is the number of colors of mana spent to cast this spell.",
      "Target player draws X cards and loses X life, where X is the number of artifacts you control.",
    ]) {
      const r = parseSpellEffects(texte, "Test");
      expect(r.unknown).toEqual([]);
      expect(JSON.stringify(r.effects)).not.toMatch(/"(?:count|amount)":"-?X"/);
    }
  });

  it("Snarl Song, Uncle's Musings, Exert Influence, Transcendent Archaic, Bring to Light sont gérées", () => {
    const cartes: [string, string, string][] = [
      ["Snarl Song", "Sorcery", "Converge — Create two 0/0 green and blue Fractal creature tokens. Put X +1/+1 counters on each of them and you gain X life, where X is the number of colors of mana spent to cast this spell."],
      ["Uncle's Musings", "Instant", "Converge — Return up to X permanent cards from your graveyard to your hand, where X is the number of colors of mana spent to cast this spell.\nExile Uncle's Musings."],
      ["Exert Influence", "Sorcery", "Converge — Gain control of target creature if its power is less than or equal to the number of colors of mana spent to cast this spell."],
      ["Transcendent Archaic", "Creature — Archaic", "Vigilance\nConverge — When this creature enters, you may draw X cards, where X is the number of colors of mana spent to cast this spell. If you draw one or more cards this way, discard two cards."],
      ["Bring to Light", "Sorcery", "Converge — Search your library for a creature, instant, or sorcery card with mana value less than or equal to the number of colors of mana spent to cast this spell, exile that card, then shuffle. You may cast that card without paying its mana cost."],
    ];
    for (const [name, typeLine, oracleText] of cartes) expect(cardSupport({ name, typeLine, oracleText } as never).level, name).toBe("full");
  });
});
