import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { hasCreatureType } from "../src/statics-couts.js";
import type { GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Force et endurance de base (613.4b, couche 7b) : textes Oracle exacts du bulk Scryfall.

const BROKERS = fakeCard("Brokers Initiate", { typeLine: "Creature — Human Advisor", oracleText: "{4}{G/U}: This creature has base power and toughness 5/5 until end of turn.", power: "1", toughness: "1" });
const TURN_TO_FROG = fakeCard("Turn to Frog", { typeLine: "Instant", oracleText: "Until end of turn, target creature loses all abilities and becomes a blue Frog with base power and toughness 1/1.", manaCost: "{1}{U}", manaValue: 2 });
const STASIS = fakeCard("Stasis Field", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature has base power and toughness 0/2, has defender, and loses all other abilities.", manaCost: "{1}{W}", manaValue: 2 });
const GIGANTIFORM = fakeCard("Gigantiform", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature has base power and toughness 8/8 and has trample.", manaCost: "{4}{G}", manaValue: 5 });
const OOZE = fakeCard("March of the World Ooze", { typeLine: "Enchantment", oracleText: "Creatures you control have base power and toughness 6/6 and are Oozes in addition to their other types.", manaCost: "{3}{G}", manaValue: 4 });
const GREENSLEEVES = fakeCard("Greensleeves, Maro-Sorcerer", { typeLine: "Legendary Planeswalker", oracleText: "Until end of turn, creatures you control have base power and toughness 8/8 and gain trample.", manaCost: "{3}{G}", manaValue: 4 });

describe("Force et endurance de base", () => {
  it("les cartes sont gérées", () => {
    for (const c of [BROKERS, TURN_TO_FROG, STASIS, GIGANTIFORM, OOZE]) expect(cardSupport(c).level).toBe("full");
  });

  it("« This creature has base power and toughness 5/5 until end of turn » : 7b, puis les marqueurs s'ajoutent (7c)", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = put(g, "p1", BROKERS);
    g = structuredClone(g);
    g.cards[c]!.counters = { "+1/+1": 1 };
    expect(creatureStats(g, g.cards[c]!)).toMatchObject({ power: 2, toughness: 2 });
    g = mana(g, "p1", "GGGGG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: c, index: 0 } as GameAction));
    expect(creatureStats(g, g.cards[c]!)).toMatchObject({ power: 6, toughness: 6 });
  });

  it("Turn to Frog : perd ses capacités, devient une Grenouille bleue 1/1", () => {
    let g = toMain(newTestGame(2));
    let bear: string, spell: string;
    [g, bear] = put(g, "p1", creature("Ours volant", 4, 4, { typeLine: "Creature — Bear", oracleText: "Flying" }));
    [g, spell] = inHand(g, "p1", TURN_TO_FROG);
    expect(hasKeyword(g, g.cards[bear]!, "Flying")).toBe(true);
    g = mana(g, "p1", "UU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] } as GameAction));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(hasKeyword(g, g.cards[bear]!, "Flying")).toBe(false);
    expect(hasCreatureType(g, g.cards[bear]!, "Frog")).toBe(true);
    expect(hasCreatureType(g, g.cards[bear]!, "Bear")).toBe(false);
  });

  it("Aura « has base power and toughness 8/8 and has trample » : 7b et mot-clé de l'hôte", () => {
    let g = toMain(newTestGame(2));
    let bear: string, aura: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g, aura] = put(g, "p1", GIGANTIFORM);
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = bear;
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 8, toughness: 8 });
    expect(hasKeyword(g, g.cards[bear]!, "Trample")).toBe(true);
  });

  it("Stasis Field : 0/2, défenseur, perd ses autres capacités", () => {
    let g = toMain(newTestGame(2));
    let bear: string, aura: string;
    [g, bear] = put(g, "p1", creature("Ours rapide", 3, 3, { typeLine: "Creature — Bear", oracleText: "Haste" }));
    [g, aura] = put(g, "p1", STASIS);
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = bear;
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 0, toughness: 2 });
    expect(hasKeyword(g, g.cards[bear]!, "Defender")).toBe(true);
    expect(hasKeyword(g, g.cards[bear]!, "Haste")).toBe(false);
  });

  it("groupe permanent « Creatures you control have base power and toughness 6/6 and are Oozes »", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g] = put(g, "p1", OOZE);
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 6, toughness: 6 });
    expect(hasCreatureType(g, g.cards[bear]!, "Ooze")).toBe(true);
    expect(hasCreatureType(g, g.cards[bear]!, "Bear")).toBe(true);
  });

  it("sort de groupe jusqu'à la fin du tour : « creatures you control have base power and toughness 8/8 and gain trample »", () => {
    let g = toMain(newTestGame(2));
    let bear: string, theirs: string, spell: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g, theirs] = put(g, "p2", creature("Loup", 3, 3, { typeLine: "Creature — Wolf" }));
    [g, spell] = inHand(g, "p1", { ...GREENSLEEVES, typeLine: "Sorcery" });
    g = mana(g, "p1", "GGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell } as GameAction));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 8, toughness: 8 });
    expect(hasKeyword(g, g.cards[bear]!, "Trample")).toBe(true);
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 3, toughness: 3 });
  });
});
