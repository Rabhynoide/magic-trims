import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, resolveAll, toMain } from "./argentum-helpers.js";

describe("Déclencheurs, lot 4 : incuber (701.53)", () => {
  it("« Incubate 3 » crée un Incubateur à 3 marqueurs, qui se transforme en Phyrexian 3/3", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", fakeCard("Merciless Repurposing", { typeLine: "Sorcery", oracleText: "Incubate 3.", manaCost: "{1}{B}", manaValue: 2 }));
    g = mana(g, "p1", "CB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    const token = g.players.p1!.zones.battlefield.find((c) => g.cards[c]!.isToken && g.cardData[g.cards[c]!.cardId]!.name === "Incubator")!;
    expect(token).toBeTruthy();
    expect(g.cards[token]!.counters?.["+1/+1"]).toBe(3);
    expect(g.cards[token]!.faceIndex).toBe(0);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: token, index: 0 }));
    expect(g.cards[token]!.faceIndex).toBe(1);
    expect(creatureStats(g, g.cards[token]!)).toMatchObject({ power: 3, toughness: 3 });
  });

  it("« Incubate X twice, where X is the number of lands you control » est lu", () => {
    expect(cardSupport(fakeCard("Glistening Dawn", { typeLine: "Sorcery", oracleText: "Incubate X twice, where X is the number of lands you control." })).level).toBe("full");
  });
});

describe("Déclencheurs, lot 4 : lectures", () => {
  const full = (typeLine: string, text: string) => cardSupport(fakeCard("Test", { typeLine, oracleText: text })).level;
  it("« tap that creature » (le permanent de l'événement)", () => {
    expect(full("Creature — Bird", "Whenever this creature deals combat damage to a creature, tap that creature. That creature doesn't untap during its controller's next untap step.")).toBe("full");
  });
  it("Laccolith : « you may … If you do, this creature assigns no combat damage this turn »", () => {
    expect(full("Creature — Beast", "Whenever this creature becomes blocked, you may have it deal damage equal to its power to target creature. If you do, this creature assigns no combat damage this turn.")).toBe("full");
  });
  it("main révélée : « reveals their hand and you choose a nonland card from it. Exile that card until … leaves »", () => {
    expect(full("Creature — Human", "When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card until this creature leaves the battlefield.")).toBe("full");
    expect(full("Creature — Human", "When this creature enters, target opponent reveals their hand. You may choose a nonland card from it. If you do, exile that card.")).toBe("full");
  });
  it("« sacrifice this enchantment and counter that spell »", () => {
    expect(full("Enchantment", "When an opponent casts a spell, sacrifice this enchantment and counter that spell.")).toBe("full");
  });
});
