import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { parseTriggerCondition } from "../src/triggers.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Conditions : recycler ou défausser, défausser une carte d'un type, « for the first time each turn » (vie),
// marqueurs mis sur la source ou par vous, « becomes monstrous », entretien du contrôleur du permanent enchanté. Texte Oracle exact.

const CURATOR = fakeCard("Curator of Mysteries", { typeLine: "Creature — Sphinx", manaCost: "{2}{U}{U}", manaValue: 4, colors: ["U"], power: "4", toughness: "4", oracleText: "Flying\nWhenever you cycle or discard another card, scry 1.\nCycling {U} ({U}, Discard this card: Draw a card.)" });
const HEALER = fakeCard("Drannith Healer", { typeLine: "Creature — Human Cleric", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], power: "2", toughness: "2", oracleText: "Whenever you cycle another card, you gain 1 life.\nCycling {1} ({1}, Discard this card: Draw a card.)" });
const WASTE_NOT = fakeCard("Waste Not", { typeLine: "Enchantment", manaCost: "{1}{B}", manaValue: 2, colors: ["B"], oracleText: "Whenever an opponent discards a creature card, create a 2/2 black Zombie creature token.\nWhenever an opponent discards a land card, add {B}{B}.\nWhenever an opponent discards a noncreature, nonland card, draw a card." });
const SERAPH = fakeCard("Vanguard Seraph", { typeLine: "Creature — Angel Warrior", manaCost: "{3}{W}", manaValue: 4, colors: ["W"], power: "3", toughness: "3", oracleText: "Flying\nWhenever you gain life for the first time each turn, surveil 1. (Look at the top card of your library. You may put it into your graveyard.)" });
const SWALLOWER = fakeCard("Ember Swallower", { typeLine: "Creature — Elemental", manaCost: "{2}{R}{R}", manaValue: 4, colors: ["R"], power: "4", toughness: "5", oracleText: "{5}{R}{R}: Monstrosity 3. (If this creature isn't monstrous, put three +1/+1 counters on it and it becomes monstrous.)\nWhen this creature becomes monstrous, each player sacrifices three lands of their choice." });
const WITNESS = fakeCard("Evolution Witness", { typeLine: "Creature — Elf Shaman Mutant", manaCost: "{2}{G}", manaValue: 3, colors: ["G"], power: "2", toughness: "1", oracleText: "{1}{G}: Adapt 2. (If this creature has no +1/+1 counters on it, put two +1/+1 counters on it.)\nWhenever one or more +1/+1 counters are put on this creature, return target permanent card from your graveyard to your hand." });
const SCARABS = fakeCard("Nest of Scarabs", { typeLine: "Enchantment", manaCost: "{2}{B}", manaValue: 3, colors: ["B"], oracleText: "Whenever you put one or more -1/-1 counters on a creature, create that many 1/1 black Insect creature tokens." });
const MUTATION = fakeCard("Unstable Mutation", { typeLine: "Enchantment — Aura", manaCost: "{U}", manaValue: 1, colors: ["U"], oracleText: "Enchant creature\nEnchanted creature gets +3/+3.\nAt the beginning of the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature." });
const CURSED_LAND = fakeCard("Cursed Land", { typeLine: "Enchantment — Aura", manaCost: "{2}{B}{B}", manaValue: 4, colors: ["B"], oracleText: "Enchant land\nAt the beginning of the upkeep of enchanted land's controller, this Aura deals 1 damage to that player." });
// Sort d'appoint pour gagner des PV (pas une carte testée).
const GAIN = fakeCard("Gain Two", { typeLine: "Instant", manaCost: "{W}", colors: ["W"], oracleText: "You gain 2 life." });
const BEAR = fakeCard("Bear", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "" });

const triggersOf = (g: ReturnType<typeof newTestGame>, sourceId: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceId === sourceId).length;

describe("Défausse, vie, marqueurs, monstrueux : lecture", () => {
  it("lit les conditions", () => {
    expect(parseTriggerCondition("you cycle or discard a card")).toMatchObject({ on: "discarded", whose: "you" });
    expect(parseTriggerCondition("you cycle or discard another card")).toMatchObject({ on: "discarded", notSelf: true });
    expect(parseTriggerCondition("you cycle another card")).toMatchObject({ on: "cycled", notSelf: true });
    expect(parseTriggerCondition("an opponent discards a noncreature, nonland card")).toMatchObject({ on: "discarded", whose: "opponent", cardType: "noncreature, nonland" });
    expect(parseTriggerCondition("you gain life for the first time each turn")).toMatchObject({ on: "lifeGain", nth: 1 });
    expect(parseTriggerCondition("you lose life for the first time each turn")).toMatchObject({ on: "lifeLoss", nth: 1 });
    expect(parseTriggerCondition("one or more +1/+1 counters are put on ~")).toMatchObject({ on: "countersPut", kind: "+1/+1" });
    expect(parseTriggerCondition("you put one or more -1/-1 counters on a creature")).toMatchObject({ on: "countersPut", kind: "-1/-1", byYouOnAny: true });
    expect(parseTriggerCondition("~ becomes monstrous")).toMatchObject({ on: "monstrous" });
    expect(parseTriggerCondition("the beginning of the upkeep of enchanted creature's controller")).toMatchObject({ on: "step", step: "upkeep", attachedController: true });
  });

  it("les cartes passent en « full »", () => {
    for (const c of [CURATOR, HEALER, WASTE_NOT, SERAPH, SWALLOWER, WITNESS, SCARABS, MUTATION, CURSED_LAND]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Défausse, vie, marqueurs, monstrueux : en partie", () => {
  it("Curator of Mysteries : recycler une autre carte déclenche une seule fois (recycler, c'est défausser)", () => {
    let g = toMain(newTestGame(2));
    let curator: string;
    [g, curator] = put(g, "p1", CURATOR);
    let cycler: string;
    [g, cycler] = inHand(g, "p1", HEALER, 0);
    g = act(mana(g, "p1", "C"), "p1", { type: "activateAbility", cardId: cycler, index: 0 });
    expect(triggersOf(g, curator)).toBe(1);
  });

  it("Drannith Healer : 1 PV quand vous recyclez une autre carte, rien pour elle-même", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", HEALER);
    let cycler: string;
    [g, cycler] = inHand(g, "p1", HEALER, 0);
    const life = g.players.p1!.life;
    g = resolveAll(act(mana(g, "p1", "C"), "p1", { type: "activateAbility", cardId: cycler, index: 0 }));
    expect(g.players.p1!.life).toBe(life + 1);
  });

  it("Vanguard Seraph : seulement le premier gain de vie du tour", () => {
    let g = toMain(newTestGame(2));
    let seraph: string;
    [g, seraph] = put(g, "p1", SERAPH);
    let gain: string;
    [g, gain] = inHand(g, "p1", GAIN, 0);
    g = act(mana(g, "p1", "W"), "p1", { type: "castSpell", cardId: gain });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(triggersOf(g, seraph)).toBe(1);
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "scry", cardId: g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done)!.instanceId, top: [g.players.p1!.zones.library[0]!], bottom: [] });
    g = resolveAll(g);
    [g, gain] = inHand(g, "p1", GAIN, 0);
    g = act(mana(g, "p1", "W"), "p1", { type: "castSpell", cardId: gain });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(triggersOf(g, seraph)).toBe(0);
  });

  it("Unstable Mutation : un marqueur -1/-1 à l'entretien du contrôleur de la créature enchantée", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    let aura: string;
    [g, bear] = put(g, "p2", BEAR);
    [g, aura] = put(g, "p1", MUTATION);
    g.cards[aura]!.attachedTo = bear;
    g = resolveAll(endTurn(g, "p1"));
    g = resolveAll(g);
    expect(g.cards[bear]!.counters["-1/-1"]).toBe(1);
  });

  it("Ember Swallower : devenir monstrueux déclenche la capacité, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let swallower: string;
    [g, swallower] = put(g, "p1", SWALLOWER);
    g = act(mana(g, "p1", "RRRRRRR"), "p1", { type: "activateAbility", cardId: swallower, index: 0 });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.cards[swallower]!.monstrous).toBe(true);
    expect(triggersOf(g, swallower)).toBe(1);
  });
});
