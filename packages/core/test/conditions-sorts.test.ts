import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { parseTriggerCondition, parseTriggerConditions } from "../src/triggers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, named, put, resolveAll, toMain } from "./argentum-helpers.js";

// Conditions « you cast … spell » : précisions sur le sort lancé (kicker, zone d'origine, cibles, mots-clés, aventure, alternatives), texte Oracle exact.

const ROOST = fakeCard("Roost of Drakes", { typeLine: "Enchantment", manaCost: "{U}", colors: ["U"], oracleText: "Kicker {2}{U} (You may pay an additional {2}{U} as you cast this spell.)\nWhen this enchantment enters, if it was kicked, create a 2/2 blue Drake creature token with flying.\nWhenever you cast a kicked spell, create a 2/2 blue Drake creature token with flying." });
const KAVU = fakeCard("Untamed Kavu", { typeLine: "Creature — Kavu", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "Kicker {3} (You may pay an additional {3} as you cast this spell.)\nVigilance, trample\nIf this creature was kicked, it enters with three +1/+1 counters on it." });
const SHOCK = fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "Shock deals 2 damage to any target." });
const DANITHA = fakeCard("Danitha, Spear of Agony", { typeLine: "Legendary Creature — Human Knight", manaCost: "{2}{B}", manaValue: 3, colors: ["B"], power: "2", toughness: "2", oracleText: "First strike\nWhenever you cast a spell that targets an opponent or a creature an opponent controls, put a +1/+1 counter on Danitha." });
const WHELP = fakeCard("Firespitter Whelp", { typeLine: "Creature — Dragon", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], power: "2", toughness: "2", oracleText: "Flying\nWhenever you cast a noncreature or Dragon spell, this creature deals 1 damage to each opponent." });
const PATROL = fakeCard("Dwarven Patrol", { typeLine: "Creature — Dwarf", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], power: "4", toughness: "2", oracleText: "This creature doesn't untap during your untap step.\nWhenever you cast a nonred spell, untap this creature." });
const BIBLIOPHILE = fakeCard("Voracious Bibliophile", { typeLine: "Creature — Dragon", manaCost: "{3}{U}", manaValue: 4, colors: ["U"], power: "3", toughness: "3", oracleText: "Flying, vigilance\nWhenever you cast a spell with one or more targets, draw that many cards." });
const STAFF = fakeCard("Staff of the Mind Magus", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, oracleText: "Whenever you cast a blue spell or an Island you control enters, you gain 1 life." });
const TUSKER = fakeCard("Warped Tusker", { typeLine: "Creature — Eldrazi Boar Beast", manaCost: "{7}", manaValue: 7, power: "6", toughness: "8", oracleText: 'Reach\nWhen you cast or cycle Warped Tusker, create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."\nCycling {2}{G} ({2}{G}, Discard this card: Draw a card.)' });
const SHRINE = fakeCard("Shrine of Boundless Growth", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, oracleText: "At the beginning of your upkeep and whenever you cast a green spell, put a charge counter on this artifact.\n{T}, Sacrifice this artifact: Add {C} for each charge counter on this artifact." });
const SECRETS = fakeCard("Secrets of the Dead", { typeLine: "Enchantment", manaCost: "{2}{U}", manaValue: 3, colors: ["U"], oracleText: "Whenever you cast a spell from your graveyard, draw a card." });
const MAGE_HUNTER = fakeCard("Mage Hunter", { typeLine: "Creature — Horror", manaCost: "{3}{B}", manaValue: 4, colors: ["B"], power: "3", toughness: "4", oracleText: "Whenever an opponent casts or copies an instant or sorcery spell, they lose 1 life." });
const SQUIRE = fakeCard("Garenbrig Squire", { typeLine: "Creature — Human Soldier", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "Whenever you cast a creature spell that has an Adventure, this creature gets +1/+1 until end of turn. (It doesn't need to have gone on the adventure first.)" });

describe("Sorts lancés : lecture", () => {
  it("lit les précisions du sort", () => {
    expect(parseTriggerCondition("you cast a kicked spell")).toMatchObject({ on: "cast", whose: "you", kicked: true });
    expect(parseTriggerCondition("you cast a spell from your graveyard")).toMatchObject({ on: "cast", zone: "graveyard" });
    expect(parseTriggerCondition("a player casts a spell from a graveyard")).toMatchObject({ on: "cast", whose: "any", zone: "graveyard" });
    expect(parseTriggerCondition("you cast a spell from exile")).toMatchObject({ on: "cast", zone: "exile" });
    expect(parseTriggerCondition("an opponent casts a spell from anywhere other than their hand")).toMatchObject({ on: "cast", whose: "opponent", from: "notHand" });
    expect(parseTriggerCondition("you cast a spell with cascade")).toMatchObject({ keyword: "cascade" });
    expect(parseTriggerCondition("you cast another spell that has convoke")).toMatchObject({ keyword: "convoke" });
    expect(parseTriggerCondition("you cast a creature spell that has an Adventure")).toMatchObject({ types: ["creature"], adventure: true });
    expect(parseTriggerCondition("you cast a spell that targets a creature you control")).toMatchObject({ targets: { filter: { types: ["creature"], controller: "you" } } });
    expect(parseTriggerCondition("you cast a spell that targets an opponent or a creature an opponent controls")).toMatchObject({ targets: { player: "opponent", filter: { types: ["creature"] } } });
    expect(parseTriggerCondition("you cast a spell with one or more targets")).toMatchObject({ targets: { any: true } });
    expect(parseTriggerCondition("you cast a nonred spell")).toMatchObject({ notColors: ["R"] });
    expect(parseTriggerCondition("you cast an outlaw spell")).toMatchObject({ subtypes: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] });
    expect(parseTriggerCondition("you cast an instant, sorcery, or Wizard spell")).toMatchObject({ anyOf: [{ types: ["instant"] }, { types: ["sorcery"] }, { subtypes: ["Wizard"] }] });
    expect(parseTriggerCondition("an opponent casts or copies an instant or sorcery spell")).toMatchObject({ on: "cast", whose: "opponent", orCopy: true });
  });

  it("lit deux conditions au même effet", () => {
    expect(parseTriggerConditions("you cast or cycle ~")).toMatchObject([{ on: "cast", self: true }, { on: "cycled", self: true }]);
    expect(parseTriggerConditions("you cast a blue spell or an Island you control enters")).toMatchObject([{ on: "cast", colors: ["U"] }, { on: "enters" }]);
    expect(parseTriggerConditions("the beginning of your upkeep and whenever you cast a green spell")).toMatchObject([{ on: "step", step: "upkeep" }, { on: "cast", colors: ["G"] }]);
  });

  it("les cartes passent en « full »", () => {
    for (const c of [ROOST, DANITHA, WHELP, PATROL, BIBLIOPHILE, STAFF, TUSKER, SHRINE, SECRETS, MAGE_HUNTER, SQUIRE]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Sorts lancés : en partie", () => {
  it("Roost of Drakes : un Drake par sort lancé avec kicker, rien sans", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", ROOST);
    let kavu: string;
    [g, kavu] = inHand(g, "p1", KAVU, 0);
    g = resolveAll(act(mana(g, "p1", "GGGGG"), "p1", { type: "castSpell", cardId: kavu, kicked: true }));
    expect(named(g, "p1", "Drake")).toHaveLength(1);
    [g, kavu] = inHand(g, "p1", KAVU, 0);
    g = resolveAll(act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: kavu }));
    expect(named(g, "p1", "Drake")).toHaveLength(1);
  });

  it("Danitha : un marqueur si le sort vise un adversaire, pas s'il vise sa propre créature", () => {
    let g = toMain(newTestGame(2));
    let danitha: string;
    [g, danitha] = put(g, "p1", DANITHA);
    let shock: string;
    [g, shock] = inHand(g, "p1", SHOCK, 0);
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[danitha]!.counters["+1/+1"]).toBe(1);
    [g, shock] = inHand(g, "p1", SHOCK, 0);
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.cards[danitha]!.counters["+1/+1"]).toBe(1);
  });

  it("Voracious Bibliophile : pioche autant de cartes que le sort a de cibles", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", BIBLIOPHILE);
    let shock: string;
    [g, shock] = inHand(g, "p1", SHOCK, 0);
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 1);
  });

  it("Firespitter Whelp : un sort non-créature blesse chaque adversaire, une créature non-Dragon non", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", WHELP);
    let shock: string;
    [g, shock] = inHand(g, "p1", SHOCK, 0);
    const life = g.players.p2!.life;
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p2!.life).toBe(life - 1);
    let kavu: string;
    [g, kavu] = inHand(g, "p1", KAVU, 0);
    g = resolveAll(act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: kavu }));
    expect(g.players.p2!.life).toBe(life - 1);
  });

  it("Dwarven Patrol : se dégage pour un sort non rouge, pas pour un sort rouge", () => {
    let g = toMain(newTestGame(2));
    let patrol: string;
    [g, patrol] = put(g, "p1", PATROL);
    g.cards[patrol]!.tapped = true;
    let shock: string;
    [g, shock] = inHand(g, "p1", SHOCK, 0);
    g = resolveAll(act(mana(g, "p1", "R"), "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[patrol]!.tapped).toBe(true);
    let kavu: string;
    [g, kavu] = inHand(g, "p1", KAVU, 0);
    g = resolveAll(act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: kavu }));
    expect(g.cards[patrol]!.tapped).toBe(false);
  });
});
