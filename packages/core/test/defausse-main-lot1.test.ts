import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { maxHandSizeOf, hasNoMaxHandSize } from "../src/statics.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

// Cartes à l'Oracle exact (Scryfall, décembre 2026).
const TERRAIN_GENERATOR = fakeCard("Terrain Generator", { typeLine: "Land", oracleText: "{T}: Add {C}.\n{2}, {T}: You may put a basic land card from your hand onto the battlefield tapped.", manaCost: "", manaValue: 0 });
const OGRE_SHAMAN = fakeCard("Ogre Shaman", { typeLine: "Creature — Ogre Shaman", oracleText: "{2}, Discard a card at random: This creature deals 2 damage to any target.", manaCost: "{2}{R}", manaValue: 3, power: "2", toughness: "2", colors: ["R"] });
const KROVIKAN_SORCERER = fakeCard("Krovikan Sorcerer", { typeLine: "Creature — Human Wizard", oracleText: "{T}, Discard a nonblack card: Draw a card.\n{T}, Discard a black card: Draw two cards, then discard one of them.", manaCost: "{2}{U}", manaValue: 3, power: "1", toughness: "1", colors: ["U"] });
const THOUGHT_NIBBLER = fakeCard("Thought Nibbler", { typeLine: "Creature — Elemental", oracleText: "Your maximum hand size is reduced by two.", manaCost: "{1}{B}", manaValue: 2, power: "2", toughness: "2", colors: ["B"] });
const LOCUST_MISER = fakeCard("Locust Miser", { typeLine: "Creature — Human Wizard", oracleText: "Each opponent's maximum hand size is reduced by two.", manaCost: "{2}{U}", manaValue: 3, power: "2", toughness: "2", colors: ["U"] });
const NULL_PROFUSION = fakeCard("Null Profusion", { typeLine: "Enchantment", oracleText: "Your maximum hand size is two.", manaCost: "{3}{U}{U}", manaValue: 5, colors: ["U"] });
const PRAETORS_COUNSEL = fakeCard("Praetor's Counsel", { typeLine: "Sorcery", oracleText: "Exile all cards from your graveyard. Return a card from your graveyard...", manaCost: "{5}{G}{G}", manaValue: 7, colors: ["G"] });

describe("Défausse et main, lot 1", () => {
  it("les cartes sont lues entières", () => {
    const lines: Record<string, string> = {
      "Elvish Pioneer": "When this creature enters, you may put a basic land card from your hand onto the battlefield tapped.",
      "Goblin Lackey": "Whenever this creature deals damage to a player, you may put a Goblin permanent card from your hand onto the battlefield.",
      "Curzon Dax, Bound by Blood": "When Curzon Dax dies, you may put a creature card with mana value 3 or less from your hand onto the battlefield.",
      "H.E.R.B.I.E. Scout Unit": "When this creature enters, draw a card, then you may put a land card from your hand onto the battlefield tapped.",
      "Meek Attack": "{1}{R}: You may put a creature card with total power and toughness 5 or less from your hand onto the battlefield. That creature gains haste. At the beginning of the next end step, sacrifice that creature.",
      "Arms Race": "{3}{R}: You may put an artifact card from your hand onto the battlefield. That artifact gains haste. Sacrifice it at the beginning of the next end step.",
      "Gaea's Touch": "{0}: You may put a basic Forest card from your hand onto the battlefield. Activate only as a sorcery and only once each turn.",
      "Pyromania": "{1}{R}, Discard a card at random: This enchantment deals 1 damage to any target.",
      "Meteor Storm": "{2}{R}{G}, Discard two cards at random: This enchantment deals 4 damage to any target.",
      "Null Brooch": "{2}, {T}, Discard your hand: Counter target noncreature spell.",
      "Sanctum Spirit": "Discard a historic card: This creature gains indestructible until end of turn.",
      "Minotaur Explorer": "When this creature enters, sacrifice it unless you discard a card at random.",
      "Fallow Wurm": "When this creature enters, sacrifice it unless you discard a land card.",
      "Cursed Monstrosity": "Whenever this creature becomes the target of a spell or ability, sacrifice it unless you discard a land card.",
      "Locust Miser": "Each opponent's maximum hand size is reduced by two.",
      "Cecily, Haunted Mage": "Your maximum hand size is eleven.",
      "Wisdom of Ages": "You have no maximum hand size for the rest of the game.",
    };
    for (const [name, text] of Object.entries(lines)) {
      const type = name === "Wisdom of Ages" ? "Sorcery" : "Creature — Test";
      expect(cardSupport(fakeCard(name, { typeLine: type, oracleText: text }) as never).unknown, name).toEqual([]);
    }
  });

  it("Terrain Generator : un terrain de base de la main arrive engagé ; une carte autre est refusée", () => {
    let g = toMain(newTestGame(2));
    let gen: string, land: string, spell: string;
    [g, gen] = put(g, "p1", TERRAIN_GENERATOR);
    [g, land] = inHand(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaValue: 0, manaCost: "" }), 0);
    [g, spell] = inHand(g, "p1", creature("Ours", 2, 2), 1);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: gen, index: 0 });
    g = resolveAll(g);
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.options).toContain(land);
    expect(choice.options).not.toContain(spell);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [land] }));
    expect(g.cards[land]!.zone).toBe("battlefield");
    expect(g.cards[land]!.tapped).toBe(true);
    expect(g.cards[spell]!.zone).toBe("hand");
  });

  it("Ogre Shaman : la carte défaussée est tirée au hasard, sans choix", () => {
    let g = toMain(newTestGame(2));
    let ogre: string;
    [g, ogre] = put(g, "p1", OGRE_SHAMAN);
    g = mana(g, "p1", "RR");
    const hand = g.players.p1!.zones.hand.length;
    const life = g.players.p2!.life;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ogre, index: 0, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);
    expect(g.players.p1!.zones.graveyard.length).toBe(1);
    expect(g.players.p2!.life).toBe(life - 2);
  });

  it("Krovikan Sorcerer : on ne peut pas défausser une carte noire pour « nonblack »", () => {
    let g = toMain(newTestGame(2));
    let sorc: string, black: string;
    [g, sorc] = put(g, "p1", KROVIKAN_SORCERER);
    [g, black] = inHand(g, "p1", fakeCard("Ténèbres", { typeLine: "Sorcery", colors: ["B"], manaValue: 1 }), 0);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: sorc, index: 0, discard: [black] })).toMatch(/défausser/);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: sorc, index: 1, discard: [black] }));
    expect(g.cards[black]!.zone).toBe("graveyard");
  });

  it("taille maximale de main : Thought Nibbler, Locust Miser, Null Profusion, Praetor's Counsel", () => {
    let g = toMain(newTestGame(2));
    expect(maxHandSizeOf(g, "p1")).toBe(7);
    [g] = put(g, "p1", THOUGHT_NIBBLER);
    expect(maxHandSizeOf(g, "p1")).toBe(5);
    expect(maxHandSizeOf(g, "p2")).toBe(7);
    [g] = put(g, "p2", LOCUST_MISER);
    // Locust Miser réduit la main de ses adversaires (p1), pas celle de son contrôleur.
    expect(maxHandSizeOf(g, "p1")).toBe(3);
    expect(maxHandSizeOf(g, "p2")).toBe(7);
    [g] = put(g, "p1", NULL_PROFUSION);
    // 613.11 : Null Profusion, la plus récente, fixe la taille à deux après les réductions.
    expect(maxHandSizeOf(g, "p1")).toBe(2);
    let counsel: string;
    [g, counsel] = inHand(g, "p1", { ...PRAETORS_COUNSEL, manaCost: "{G}", manaValue: 1, oracleText: "You have no maximum hand size for the rest of the game." }, 0);
    g = mana(g, "p1", "G");
    expect(hasNoMaxHandSize(g, "p1")).toBe(false);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: counsel }));
    expect(hasNoMaxHandSize(g, "p1")).toBe(true);
    expect(hasNoMaxHandSize(g, "p2")).toBe(false);
  });

  it("taille maximale de main : les effets s'appliquent dans l'ordre des horodatages (613.11)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", NULL_PROFUSION);
    expect(maxHandSizeOf(g, "p1")).toBe(2);
    // Thought Nibbler arrive après : la réduction s'applique à la taille fixée par Null Profusion.
    [g] = put(g, "p1", THOUGHT_NIBBLER);
    expect(maxHandSizeOf(g, "p1")).toBe(0);
    const later = fakeCard("Grande main", { typeLine: "Enchantment", oracleText: "Your maximum hand size is eleven." });
    [g] = put(g, "p1", later);
    expect(maxHandSizeOf(g, "p1")).toBe(11);
  });

  it("Minotaur Explorer : « sacrifice it unless you discard a card at random » (sans choix) ; Fallow Wurm : un terrain exigé", () => {
    let g = toMain(newTestGame(2));
    let mino: string;
    [g, mino] = inHand(g, "p1", fakeCard("Minotaur Explorer", { typeLine: "Creature — Minotaur Scout", oracleText: "When this creature enters, sacrifice it unless you discard a card at random.", manaCost: "{1}{R}", manaValue: 2, power: "3", toughness: "3", colors: ["R"] }), 0);
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: mino });
    g = resolveAll(g);
    const trigger = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true }));
    expect(g.cards[mino]!.zone).toBe("battlefield");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);

    let wurm: string, nonland: string, land: string;
    [g, wurm] = inHand(g, "p1", fakeCard("Fallow Wurm", { typeLine: "Creature — Wurm", oracleText: "When this creature enters, sacrifice it unless you discard a land card.", manaCost: "{2}{G}", manaValue: 3, power: "3", toughness: "3", colors: ["G"] }), 0);
    [g, nonland] = inHand(g, "p1", creature("Ours", 2, 2), 1);
    [g, land] = inHand(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaValue: 0, manaCost: "" }), 2);
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: wurm }));
    const t2 = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    expect(refuse(g, "p1", { type: "decideOptional", cardId: t2, accept: true, choice: nonland })).toMatch(/type land/);
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: t2, accept: true, choice: land }));
    expect(g.cards[wurm]!.zone).toBe("battlefield");
    expect(g.cards[land]!.zone).toBe("graveyard");
  });
});
