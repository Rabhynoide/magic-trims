import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { parseTriggerCondition } from "../src/triggers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// « Whenever one or more (creature) cards leave your graveyard » : un nouvel événement, une seule fois pour les cartes
// qui partent ensemble ; « a card leaves your graveyard » : une fois par carte. Texte Oracle exact.

const TOMB = fakeCard("Desecrated Tomb", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, colors: [], oracleText: "Whenever one or more creature cards leave your graveyard, create a 1/1 black Bat creature token with flying." });
const QUINTORIUS = fakeCard("Quintorius, Field Historian", { typeLine: "Legendary Creature — Elephant Cleric", manaCost: "{3}{R}{W}", manaValue: 5, colors: ["R", "W"], power: "2", toughness: "4", oracleText: "Spirits you control get +1/+0.\nWhenever one or more cards leave your graveyard, create a 3/2 red and white Spirit creature token." });
const VIGIL = fakeCard("Thran Vigil", { typeLine: "Enchantment", manaCost: "{1}{B}", manaValue: 2, colors: ["B"], oracleText: "Whenever one or more artifact and/or creature cards leave your graveyard during your turn, put a +1/+1 counter on target creature you control." });
const GROVEDANCER = fakeCard("Skola Grovedancer", { typeLine: "Enchantment Creature — Satyr Druid", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", oracleText: "Whenever a land card is put into your graveyard from anywhere, you gain 1 life.\n{2}{G}: Mill a card. (Put the top card of your library into your graveyard.)" });
// Sorts d'appoint (pas des cartes testées).
const BOG = fakeCard("Grave Sweep", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Exile target player's graveyard." });
const RAISE = fakeCard("Raise", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Return target creature card from your graveyard to your hand." });
const LAND = fakeCard("Terrain", { typeLine: "Land", oracleText: "" });

const triggersOf = (g: ReturnType<typeof newTestGame>, sourceId: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceId === sourceId).length;

/** Met la carte de main de rang `n` au cimetière avec ces données. */
function inGraveyard(g: ReturnType<typeof newTestGame>, playerId: string, card: Parameters<typeof inHand>[2], n = 0): [ReturnType<typeof newTestGame>, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

describe("Cartes qui quittent le cimetière : lecture", () => {
  it("lit les conditions", () => {
    expect(parseTriggerCondition("one or more cards leave your graveyard")).toEqual({ on: "leftGraveyard", batched: true });
    expect(parseTriggerCondition("one or more creature cards leave your graveyard")).toEqual({ on: "leftGraveyard", batched: true, types: ["creature"] });
    expect(parseTriggerCondition("an instant or sorcery card leaves your graveyard")).toEqual({ on: "leftGraveyard", batched: false, types: ["instant", "sorcery"] });
    expect(parseTriggerCondition("one or more artifact and/or creature cards leave your graveyard during your turn")).toEqual({ on: "leftGraveyard", batched: true, types: ["artifact", "creature"], during: "you" });
    expect(parseTriggerCondition("a card leaves your graveyard")).toEqual({ on: "leftGraveyard", batched: false });
    // Skola Grovedancer, Measure of Wickedness : mises au cimetière d'un type, ou d'une autre carte.
    expect(parseTriggerCondition("a land card is put into your graveyard from anywhere")).toEqual({ on: "toGraveyard", whose: "you", cardType: "land" });
    expect(parseTriggerCondition("another card is put into your graveyard from anywhere")).toEqual({ on: "toGraveyard", whose: "you", notSelf: true });
    expect(parseTriggerCondition("a card is put into an opponent's graveyard from anywhere")).toEqual({ on: "toGraveyard", whose: "opponent" });
  });

  it("les cartes passent en « full »", () => {
    for (const c of [TOMB, QUINTORIUS, VIGIL, GROVEDANCER]) expect(cardSupport(c).level, c.name).toBe("full");
  });
});

describe("Cartes qui quittent le cimetière : en partie", () => {
  it("Desecrated Tomb et Quintorius : un cimetière exilé d'un coup déclenche une seule fois (603.2c)", () => {
    let g = toMain(newTestGame(2));
    let tomb: string, quintorius: string;
    [g, tomb] = put(g, "p1", TOMB);
    [g, quintorius] = put(g, "p1", QUINTORIUS);
    [g] = inGraveyard(g, "p1", creature("Ours", 2, 2));
    [g] = inGraveyard(g, "p1", creature("Ours", 2, 2));
    [g] = inGraveyard(g, "p1", LAND);
    let bog: string;
    [g, bog] = inHand(g, "p1", BOG);
    g = act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: bog, targets: [{ kind: "player", id: "p1" }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.players.p1!.zones.graveyard).toEqual([bog]);
    expect(triggersOf(g, tomb)).toBe(1);
    expect(triggersOf(g, quintorius)).toBe(1);
    const before = g.players.p1!.zones.battlefield.length;
    if (g.triggerOrder?.length) g = act(g, "p1", { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield.length).toBe(before + 2);
  });

  it("Skola Grovedancer : seulement une carte de terrain mise dans votre cimetière", () => {
    let g = toMain(newTestGame(2));
    let dancer: string;
    [g, dancer] = put(g, "p1", GROVEDANCER);
    [g] = inGraveyard(g, "p1", creature("Ours", 2, 2));
    expect(triggersOf(g, dancer)).toBe(0);
    [g] = inGraveyard(g, "p1", LAND);
    expect(triggersOf(g, dancer)).toBe(1);
  });

  it("Desecrated Tomb : une carte de créature rendue en main ; rien pour le cimetière d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    let tomb: string, bear: string;
    [g, tomb] = put(g, "p1", TOMB);
    [g, bear] = inGraveyard(g, "p1", creature("Ours", 2, 2));
    [g] = inGraveyard(g, "p2", creature("Ours", 2, 2));
    let bog: string;
    [g, bog] = inHand(g, "p1", BOG);
    g = act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: bog, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(triggersOf(g, tomb)).toBe(0);
    let raise: string;
    [g, raise] = inHand(g, "p1", RAISE);
    g = act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: raise, targets: [{ kind: "card", id: bear }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(triggersOf(g, tomb)).toBe(1);
  });
});
