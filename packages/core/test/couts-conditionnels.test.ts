import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, printedAdditionalCost } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { costReductions, parseStaticLine, selfCostReduction } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function toGraveyard(g: GameState, playerId: string, card: CardData): GameState {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library.shift()!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g.players[playerId]!.zones.graveyard.push(id);
  g.cards[id]!.zone = "graveyard";
  return g;
}

describe("Réduction de coût du sort lui-même", () => {
  it("lit les formes conditionnelles et les nombres variés", () => {
    expect(parseStaticLine("~ costs {1} less to cast if you control a Desert.")).toMatchObject({ kind: "selfCost", amount: 1, when: { kind: "count", min: 1 } });
    expect(parseStaticLine("If an opponent has no cards in hand, ~ costs {6} less to cast.")).toMatchObject({ kind: "selfCost", amount: 6, when: { kind: "player", stat: "hand", max: 0 } });
    expect(parseStaticLine("~ costs {1} less to cast for each instant and sorcery card in your graveyard.")).toMatchObject({ kind: "selfCost", per: { kind: "graveyard", anyOf: true } });
    expect(parseStaticLine("~ costs {1} less to cast for each basic land type among lands you control.")).toMatchObject({ kind: "selfCost", per: { kind: "domain" } });
    expect(parseStaticLine("~ costs {1} less to cast for each opponent you have.")).toMatchObject({ kind: "selfCost", per: { kind: "opponents" } });
    expect(parseStaticLine("~ costs {X} less to cast, where X is the greatest toughness among creatures you control.")).toMatchObject({ kind: "selfCost", x: { kind: "power", toughness: true } });
    expect(parseStaticLine("~ costs {1} less to cast for each creature you control with a +1/+1 counter on it.")).toMatchObject({ kind: "selfCost", per: { kind: "permanents", filter: { withCounter: "+1/+1" } } });
  });

  it("Cactarantula : {1} de moins seulement avec un Désert", () => {
    let g = newTestGame(2);
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Cactarantula", { typeLine: "Creature — Spider", manaCost: "{4}{G}", oracleText: "This spell costs {1} less to cast if you control a Desert.\nReach", power: "5", toughness: "5" }));
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(0);
    [g] = put(g, "p1", fakeCard("Desert", { typeLine: "Land — Desert", manaCost: "" }), 1);
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(1);
  });

  it("Bedlam Reveler : un par éphémère et rituel du cimetière", () => {
    let g = newTestGame(2);
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Bedlam Reveler", { typeLine: "Creature — Devil Wizard", manaCost: "{6}{R}{R}", oracleText: "This spell costs {1} less to cast for each instant and sorcery card in your graveyard.", power: "3", toughness: "4" }));
    g = toGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant" }));
    g = toGraveyard(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery" }));
    g = toGraveyard(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(2);
  });

  it("Ghalta the Immovable : X est la plus grande endurance", () => {
    let g = newTestGame(2);
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Ghalta the Immovable", { typeLine: "Legendary Creature — Elemental Dinosaur", manaCost: "{10}{G}{G}", oracleText: "This spell costs {X} less to cast, where X is the greatest toughness among creatures you control.", power: "12", toughness: "12" }));
    [g] = put(g, "p1", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "7" }), 1);
    [g] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "5", toughness: "2" }), 1);
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(7);
  });
});

describe("Dualcast : le deuxième sort de chaque tour", () => {
  it("lit la ligne et ne s'applique qu'au deuxième sort", () => {
    expect(parseStaticLine("The second spell you cast each turn costs {2} less to cast.")).toMatchObject({ kind: "costReduction", amount: 2, nthEachTurn: 2 });
    let g = newTestGame(2);
    [g] = put(g, "p1", fakeCard("Source de Dualcast", { typeLine: "Enchantment", oracleText: "The second spell you cast each turn costs {2} less to cast." }));
    const spell = { typeLine: "Sorcery", colors: [] as string[] };
    expect(costReductions(g, "p1", spell).generic).toBe(0);
    g = structuredClone(g);
    g.players.p1!.castHistory = { turn: g.turn.number, spells: [{ cardId: "x", typeLine: "Instant", colors: [], manaValue: 1, fromHand: true, hasX: false }] };
    expect(costReductions(g, "p1", spell).generic).toBe(2);
    g.players.p1!.castHistory.spells.push({ cardId: "y", typeLine: "Instant", colors: [], manaValue: 1, fromHand: true, hasX: false });
    expect(costReductions(g, "p1", spell).generic).toBe(0);
  });
});

describe("Coût supplémentaire imprimé d'un permanent", () => {
  const outrider = (): CardData =>
    fakeCard("Mardu Outrider", { typeLine: "Creature — Orc Warrior", manaCost: "", oracleText: "As an additional cost to cast this spell, discard a card.", power: "3", toughness: "2" });

  it("Mardu Outrider est gérée (défausser une carte)", () => {
    expect(cardSupport({ name: "Mardu Outrider", typeLine: "Creature — Orc Warrior", oracleText: "As an additional cost to cast this spell, discard a card." }).level).toBe("full");
  });

  it("refuse de lancer sans défausser, puis défausse la carte choisie", () => {
    let g = newTestGame(2);
    let creature: string;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, creature] = inHand(g, "p1", outrider());
    const other = g.players.p1!.zones.hand.find((id) => id !== creature)!;
    expect(refuse(g, "p1", { type: "castSpell", cardId: creature })).toMatch(/défausser/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: creature, discardCost: creature })).toMatch(/défausser/);
    g = act(g, "p1", { type: "castSpell", cardId: creature, discardCost: other });
    expect(g.cards[other]!.zone).toBe("graveyard");
    expect(g.stack).toContain(creature);
  });

  it("sacrifier une créature : refus sans sacrifice, puis la créature part au cimetière", () => {
    let g = newTestGame(2);
    let creature: string, fodder: string;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, fodder] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    [g, creature] = inHand(g, "p1", fakeCard("Test Sacrifice", { typeLine: "Creature — Horror", manaCost: "", oracleText: "As an additional cost to cast this spell, sacrifice a creature.", power: "4", toughness: "4" }));
    expect(refuse(g, "p1", { type: "castSpell", cardId: creature })).toMatch(/sacrifier/);
    g = act(g, "p1", { type: "castSpell", cardId: creature, sacrifice: fodder });
    expect(g.cards[fodder]!.zone).toBe("graveyard");
  });
  it("Deadly Dispute : « sacrifice an artifact or creature » ne demande qu'un seul sacrifice (#569)", () => {
    let g = newTestGame(2);
    let spell: string, fodder: string, other: string;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, fodder] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    [g, other] = put(g, "p1", fakeCard("Sceptre", { typeLine: "Artifact" }), 0);
    const oracle = "As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw two cards and create a Treasure token.";
    expect(printedAdditionalCost(oracle)?.additional).toBeUndefined();
    // Merciless Resolve : même forme, « creature or land ».
    expect(printedAdditionalCost("As an additional cost to cast this spell, sacrifice a creature or land.\nDraw two cards.")).toMatchObject({ sacrifice: { types: ["creature", "land"] } });
    [g, spell] = inHand(g, "p1", fakeCard("Test Dispute", { typeLine: "Instant", manaCost: "", oracleText: oracle }));
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell })).toMatch(/permanent|sacrifier/);
    g = act(g, "p1", { type: "castSpell", cardId: spell, sacrifice: fodder });
    expect(g.cards[fodder]!.zone).toBe("graveyard");
    expect(g.cards[other]!.zone).toBe("battlefield");
    expect(g.stack).toContain(spell);
  });
});
