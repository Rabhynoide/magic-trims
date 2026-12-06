import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 608.2h / 113.7a : la source d'une capacité qui a quitté le champ de bataille est jugée sur sa dernière information connue.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const life = (g: GameState, p = "p2") => g.players[p]!.life;

const UNREST = fakeCard("Unrest Test", { typeLine: "Enchantment", manaCost: "{1}{R}", colors: ["R"], oracleText: "If a creature you control with a +1/+1 counter on it would deal damage to a permanent or player, it deals double that damage to that permanent or player instead." });
const SAPPER = fakeCard("Sapper Test", { typeLine: "Creature — Goblin", manaCost: "{R}", colors: ["R"], power: "1", toughness: "1", oracleText: "Sacrifice this creature: It deals 2 damage to each opponent." });
const MARTYR = fakeCard("Martyr Test", { typeLine: "Creature — Goblin", manaCost: "{R}", colors: ["R"], power: "1", toughness: "1", oracleText: "When this creature dies, it deals 1 damage to each opponent." });

const THREATEN = fakeCard("Threaten Test", { typeLine: "Sorcery", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Gain control of target creature until end of turn." });
const SCHOLAR = fakeCard("Scholar Test", { typeLine: "Creature — Human", manaCost: "{U}", colors: ["U"], power: "1", toughness: "1", oracleText: "When this creature dies, if there are seven or more cards in your graveyard, draw a card." });

describe("Dernière information connue de la source (608.2h)", () => {
  it("les cartes de test sont lues", () => {
    for (const c of [UNREST, SAPPER, MARTYR]) expect(cardSupport(c), c.name).toMatchObject({ level: "full", unknown: [] });
  });

  it("source sacrifiée pour le coût : ses marqueurs comptent encore pour une modification de blessures", () => {
    let g = newTestGame();
    [g] = put(g, "p1", UNREST, 0);
    let sapper: string;
    [g, sapper] = put(g, "p1", SAPPER, 0);
    g.cards[sapper]!.counters = { "+1/+1": 1 };
    const before = life(g);
    g = act(g, "p1", { type: "activateAbility", cardId: sapper, index: 0 });
    expect(g.cards[sapper]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(before - life(g)).toBe(4);
  });

  it("capacité de mort : la source morte avec un marqueur double encore ses blessures", () => {
    let g = newTestGame();
    [g] = put(g, "p1", UNREST, 0);
    let martyr: string;
    [g, martyr] = put(g, "p1", MARTYR, 0);
    g.cards[martyr]!.counters = { "+1/+1": 1 };
    const before = life(g);
    g = act(g, "p1", { type: "moveCard", cardId: martyr, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(before - life(g)).toBe(2);
  });

  it("sans marqueur au moment du départ, rien n'est doublé", () => {
    let g = newTestGame();
    [g] = put(g, "p1", UNREST, 0);
    let sapper: string;
    [g, sapper] = put(g, "p1", SAPPER, 0);
    const before = life(g);
    g = act(g, "p1", { type: "activateAbility", cardId: sapper, index: 0 });
    g = resolveAll(g);
    expect(before - life(g)).toBe(2);
  });

  it("603.4 : le « si » intervenant d'une créature volée qui meurt est lu pour son dernier contrôleur, aussi à la résolution", () => {
    let g = newTestGame();
    let scholar: string;
    [g, scholar] = put(g, "p2", SCHOLAR, 0);
    // p1 vole la créature de p2 ; p1 a sept cartes au cimetière, p2 aucune.
    let steal: string;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, steal] = inHand(g, "p1", THREATEN, 0);
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: steal, targets: [{ kind: "card", id: scholar }] });
    g = resolveAll(g);
    expect(g.cards[scholar]!.controllerId).toBe("p1");
    for (let i = 0; i < 7; i++) g = act(g, "p1", { type: "moveCard", cardId: g.players.p1!.zones.library[0]!, to: "graveyard", force: true });
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: scholar, to: "graveyard", force: true });
    expect(g.cards[scholar]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});
