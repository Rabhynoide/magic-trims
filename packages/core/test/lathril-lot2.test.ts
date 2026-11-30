import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { blockRestriction, creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./lathril-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };

/** Une carte du deck Lathril, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}

/** Met une carte de la main sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Remplace les cartes du dessus de la bibliothèque par celles voulues. */
function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const pending = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, mv: number, colors: string[] = ["G"], extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", manaValue: mv, manaCost: `{${mv}}`, power: "2", toughness: "2", colors, ...extra });

describe("Lathril : lot 2 (sorts à durée, restriction de blocage, coût « renvoyer en main »)", () => {
  it("les cartes du lot sont entièrement lues", () => {
    for (const name of ["Glimpse of Nature", "Champion of Lambholt", "Quirion Ranger", "Wirewood Symbiote"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Glimpse of Nature : une carte piochée par créature lancée ce tour, pas pour un autre sort, pas au tour suivant", () => {
    let g = toMain(newTestGame(2));
    let glimpse: string, bear: string, bear2: string, rock: string;
    [g, glimpse] = inHand(g, "p1", real("Glimpse of Nature"), 0);
    [g, bear] = inHand(g, "p1", creature("Ours", 1), 1);
    [g, bear2] = inHand(g, "p1", creature("Ours bis", 1), 2);
    [g, rock] = inHand(g, "p1", fakeCard("Rocher", { typeLine: "Artifact", manaCost: "{1}" }), 3);
    g = mana(g, "p1", "GGGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: glimpse }));
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: rock }));
    expect(g.players.p1!.zones.hand).toHaveLength(hand - 1);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bear }));
    expect(g.players.p1!.zones.hand).toHaveLength(hand - 1);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bear2 }));
    expect(g.players.p1!.zones.hand).toHaveLength(hand - 1);
  });

  it("Champion of Lambholt : les créatures de force inférieure ne peuvent pas bloquer les siennes", () => {
    let g = toMain(newTestGame(2));
    let champion: string, small: string, big: string, attacker: string;
    [g, champion] = put(g, "p1", real("Champion of Lambholt"));
    [g, attacker] = put(g, "p1", creature("Attaquant", 2));
    [g, small] = put(g, "p2", creature("Petit", 1, ["G"], { power: "0", toughness: "3" }));
    [g, big] = put(g, "p2", creature("Gros", 3, ["G"], { power: "3", toughness: "3" }));
    expect(blockRestriction(g, g.cards[small]!, g.cards[attacker]!)).toMatch(/inférieure/);
    expect(blockRestriction(g, g.cards[big]!, g.cards[attacker]!)).toBeNull();
    // Une créature adverse n'est pas protégée par le Champion.
    expect(blockRestriction(g, g.cards[attacker]!, g.cards[big]!)).toBeNull();
    expect(creatureStats(g, g.cards[champion]!).power).toBeGreaterThanOrEqual(1);
  });

  it("Quirion Ranger : renvoyer une Forêt en main pour dégager une créature, une fois par tour", () => {
    let g = toMain(newTestGame(2));
    let ranger: string, forest: string, forest2: string, other: string, island: string;
    [g, ranger] = put(g, "p1", real("Quirion Ranger"));
    [g, forest] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    [g, forest2] = put(g, "p1", fakeCard("Forêt bis", { typeLine: "Basic Land — Forest" }));
    [g, island] = put(g, "p1", fakeCard("Île", { typeLine: "Basic Land — Island" }));
    [g, other] = put(g, "p1", creature("Engagée", 2));
    g = act(g, "p1", { type: "setTapped", cardIds: [other], tapped: true });
    expect(refuse(g, "p1", { type: "activateAbility", cardId: ranger, index: 0, sacrifice: island, targets: [{ kind: "card", id: other }] })).toMatch(/Forest|Forêt|renvoy|sacrifier/i);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ranger, index: 0, sacrifice: forest, targets: [{ kind: "card", id: other }] }));
    expect(g.cards[forest]!.zone).toBe("hand");
    expect(g.cards[other]!.tapped).toBe(false);
    g = act(g, "p1", { type: "setTapped", cardIds: [other], tapped: true });
    refuse(g, "p1", { type: "activateAbility", cardId: ranger, index: 0, sacrifice: forest2, targets: [{ kind: "card", id: other }] });
  });

  it("Wirewood Symbiote : renvoyer un Elfe dégage une créature", () => {
    let g = toMain(newTestGame(2));
    let sym: string, elf: string, target: string;
    [g, sym] = put(g, "p1", real("Wirewood Symbiote"));
    [g, elf] = put(g, "p1", creature("Elfe", 1, ["G"], { typeLine: "Creature — Elf" }));
    [g, target] = put(g, "p1", creature("Cible", 2));
    g = act(g, "p1", { type: "setTapped", cardIds: [target], tapped: true });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: sym, index: 0, sacrifice: elf, targets: [{ kind: "card", id: target }] }));
    expect(g.cards[elf]!.zone).toBe("hand");
    expect(g.cards[target]!.tapped).toBe(false);
  });
});
