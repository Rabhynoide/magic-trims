import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { CardData } from "../src/types.js";
import { fakeCard } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Regarder / révéler le dessus de la bibliothèque (#51) : prises par sous-type (« a Dragon creature card », « a Klingon or Warrior creature card »),
// « with power N or greater », « a colorless card », « tapped and attacking », « up to three … and the rest of the revealed cards into your graveyard ».

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o });
}

const dig = (text: string) => parseSpellEffects(text, "X").effects[0];

describe("Dessus de la bibliothèque : prises", () => {
  for (const name of ["Ureni of the Unwritten", "Mayael the Anima", "The Sword of Kahless", "Kruphix's Insight", "Ancient Stirrings"]) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("sous-types, force minimale, incolore, attaquante", () => {
    expect(dig("Look at the top eight cards of your library. You may put a Dragon creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.")).toMatchObject({ type: "digPicks", count: 8, picks: [{ types: ["creature"], subtype: "Dragon", to: "battlefield" }], rest: "bottom", randomOrder: true });
    expect(dig("Look at the top five cards of your library. You may put a Klingon or Warrior creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.")).toMatchObject({ picks: [{ types: ["creature"], subtypes: ["Klingon", "Warrior"] }] });
    expect(dig("Look at the top five cards of your library. You may put a creature card with power 5 or greater from among them onto the battlefield. Put the rest on the bottom of your library in any order.")).toMatchObject({ picks: [{ types: ["creature"], minPower: 5 }], rest: "bottom" });
    expect(dig("Look at the top five cards of your library. You may reveal a colorless card from among them and put it into your hand. Then put the rest on the bottom of your library in any order.")).toMatchObject({ picks: [{ types: [], colorless: true, to: "hand" }] });
    expect(dig("Look at the top six cards of your library. You may put a creature card from among them onto the battlefield tapped and attacking. Put the rest on the bottom of your library in a random order.")).toMatchObject({ picks: [{ tapped: true, attacking: true }] });
    // « a nonland permanent card » reste un type, pas un sous-type.
    expect(dig("Look at the top six cards of your library. You may put a nonland permanent card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.")).toMatchObject({ picks: [{ types: ["nonland permanent"] }] });
  });

  it("Kruphix's Insight : jusqu'à trois prises, le reste au cimetière dans la même phrase", () => {
    expect(dig(real("Kruphix's Insight").oracleText)).toMatchObject({ type: "digPicks", count: 6, reveal: true, picks: [{ types: ["enchantment"] }, { types: ["enchantment"] }, { types: ["enchantment"] }], rest: "graveyard" });
  });
});
