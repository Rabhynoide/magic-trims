import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { parseStaticCondition, parseStaticLine } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { typeLine: string; oracleText: string; power?: string; toughness?: string };

/** Texte Oracle exact (Scryfall, 2026-11-30). La force et l'endurance sont celles de la carte. */
const CARDS: Record<string, OracleCard> = {
  "Krosan Beast": { typeLine: "Creature — Beast", oracleText: "Threshold — This creature gets +7/+7 as long as there are seven or more cards in your graveyard.", power: "1", toughness: "1" },
  "Mire Kavu": { typeLine: "Creature — Kavu", oracleText: "This creature gets +1/+1 as long as you control a Swamp.", power: "2", toughness: "2" },
  "Vedalken Infiltrator": { typeLine: "Creature — Vedalken Rogue", oracleText: "Metalcraft — This creature gets +1/+0 as long as you control three or more artifacts.", power: "1", toughness: "1" },
  "Kor Scythemaster": { typeLine: "Creature — Kor Soldier", oracleText: "This creature has first strike as long as it's attacking.", power: "3", toughness: "1" },
  "Gathan Raiders": { typeLine: "Creature — Human Warrior", oracleText: "Hellbent — This creature gets +2/+2 as long as you have no cards in hand.", power: "3", toughness: "3" },
  "Baloth Pup": { typeLine: "Creature — Beast", oracleText: "This creature has trample as long as it has a +1/+1 counter on it.", power: "2", toughness: "2" },
  "Guul Draz Specter": { typeLine: "Creature — Specter", oracleText: "This creature gets +3/+3 as long as an opponent has no cards in hand.", power: "2", toughness: "2" },
  "Knight of Malice": { typeLine: "Creature — Human Knight", oracleText: "This creature gets +1/+0 as long as any player controls a white permanent.", power: "2", toughness: "2" },
};

const real = (name: string): CardData => {
  const c = CARDS[name]!;
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, power: c.power, toughness: c.toughness });
};

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);

/** Met `n` cartes de la main dans le cimetière. */
function fillGraveyard(g: GameState, playerId: string, n: number): GameState {
  g = structuredClone(g);
  for (let i = 0; i < n; i++) {
    const id = g.players[playerId]!.zones.library.shift()!;
    g.players[playerId]!.zones.graveyard.push(id);
    g.cards[id]!.zone = "graveyard";
  }
  return g;
}

describe("Bonus statiques conditionnels : support", () => {
  for (const [name, c] of Object.entries(CARDS)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport({ name, typeLine: c.typeLine, oracleText: c.oracleText }).level).toBe("full");
    });
  }
});

describe("« as long as » : conditions lues", () => {
  it("lit les conditions les plus courantes", () => {
    expect(parseStaticCondition("there are seven or more cards in your graveyard")).toMatchObject({ kind: "count", min: 7 });
    expect(parseStaticCondition("there are four or more card types among cards in your graveyard")).toMatchObject({ kind: "count", count: { kind: "graveyardTypes" }, min: 4 });
    expect(parseStaticCondition("you control a Swamp")).toMatchObject({ kind: "count", min: 1 });
    expect(parseStaticCondition("you control no untapped lands")).toMatchObject({ kind: "count", max: 0 });
    expect(parseStaticCondition("you have 30 or more life")).toEqual({ kind: "player", whose: "you", stat: "life", min: 30 });
    expect(parseStaticCondition("an opponent has 10 or less life")).toEqual({ kind: "player", whose: "opponent", stat: "life", max: 10 });
    expect(parseStaticCondition("you have one or fewer cards in hand")).toEqual({ kind: "player", whose: "you", stat: "hand", max: 1 });
    expect(parseStaticCondition("it has three or more oil counters on it")).toEqual({ kind: "selfCounters", counter: "oil", min: 3 });
    expect(parseStaticCondition("it's attacking")).toEqual({ kind: "self", state: "attacking" });
    expect(parseStaticCondition("the moon is full")).toBeNull();
  });
  it("un seigneur conditionnel garde sa condition", () => {
    expect(parseStaticLine("Other creatures you control get +1/+1 as long as you have 30 or more life.")).toMatchObject({ kind: "anthem", when: { kind: "player", stat: "life", min: 30 } });
  });
});

describe("Seuil (Krosan Beast)", () => {
  it("+7/+7 seulement à partir de sept cartes dans le cimetière, et plus après", () => {
    let g = newTestGame(2);
    let beast: string;
    [g, beast] = put(g, "p1", real("Krosan Beast"));
    g = fillGraveyard(g, "p1", 6);
    expect(stats(g, beast)).toEqual({ power: 1, toughness: 1 });
    g = fillGraveyard(g, "p1", 1);
    expect(stats(g, beast)).toEqual({ power: 8, toughness: 8 });
    // Les cimetières des autres joueurs ne comptent pas.
    let h = newTestGame(2);
    [h, beast] = put(h, "p1", real("Krosan Beast"));
    h = fillGraveyard(h, "p2", 7);
    expect(stats(h, beast)).toEqual({ power: 1, toughness: 1 });
  });
});

describe("Permanents contrôlés (Mire Kavu, Vedalken Infiltrator)", () => {
  it("Mire Kavu gagne +1/+1 avec un Marais", () => {
    let g = newTestGame(2);
    let kavu: string, swamp: string;
    [g, kavu] = put(g, "p1", real("Mire Kavu"));
    expect(stats(g, kavu)).toEqual({ power: 2, toughness: 2 });
    [g, swamp] = put(g, "p1", fakeCard("Swamp", { typeLine: "Basic Land — Swamp", manaCost: "" }), 0);
    expect(stats(g, kavu)).toEqual({ power: 3, toughness: 3 });
    g = act(g, "p1", { type: "moveCard", cardId: swamp, to: "graveyard", force: true });
    expect(stats(g, kavu)).toEqual({ power: 2, toughness: 2 });
  });
  it("Vedalken Infiltrator : métalcraft (trois artefacts)", () => {
    let g = newTestGame(2);
    let v: string;
    [g, v] = put(g, "p1", real("Vedalken Infiltrator"));
    for (let i = 0; i < 2; i++) [g] = put(g, "p1", fakeCard(`Artefact ${i}`, { typeLine: "Artifact" }), 0);
    expect(stats(g, v)).toEqual({ power: 1, toughness: 1 });
    [g] = put(g, "p1", fakeCard("Artefact 3", { typeLine: "Artifact" }), 0);
    expect(stats(g, v)).toEqual({ power: 2, toughness: 1 });
  });
  it("Knight of Malice : un permanent blanc de n'importe quel joueur", () => {
    let g = newTestGame(2);
    let k: string;
    [g, k] = put(g, "p1", real("Knight of Malice"));
    expect(stats(g, k).power).toBe(2);
    [g] = put(g, "p2", fakeCard("Test Blanc", { typeLine: "Creature — Soldier", colors: ["W"], power: "1", toughness: "1" }), 0);
    expect(stats(g, k).power).toBe(3);
  });
});

describe("Main, vie, marqueurs, état", () => {
  it("Gathan Raiders (Hellbent) : +2/+2 sans carte en main", () => {
    let g = newTestGame(2);
    let r: string;
    [g, r] = put(g, "p1", real("Gathan Raiders"));
    expect(stats(g, r)).toEqual({ power: 3, toughness: 3 });
    g = structuredClone(g);
    g.players.p1!.zones.hand = [];
    expect(stats(g, r)).toEqual({ power: 5, toughness: 5 });
  });
  it("Guul Draz Specter : seulement si un adversaire n'a plus de carte en main", () => {
    let g = newTestGame(3);
    let s: string;
    [g, s] = put(g, "p1", real("Guul Draz Specter"));
    expect(stats(g, s).power).toBe(2);
    g = structuredClone(g);
    g.players.p3!.zones.hand = [];
    expect(stats(g, s).power).toBe(5);
  });
  it("Baloth Pup : le piétinement dépend d'un marqueur +1/+1", () => {
    let g = newTestGame(2);
    let p: string;
    [g, p] = put(g, "p1", real("Baloth Pup"));
    expect(hasKeyword(g, g.cards[p]!, "Trample")).toBe(false);
    g = structuredClone(g);
    g.cards[p]!.counters["+1/+1"] = 1;
    expect(hasKeyword(g, g.cards[p]!, "Trample")).toBe(true);
  });
  it("Kor Scythemaster : l'initiative seulement en attaquant", () => {
    let g = newTestGame(2);
    let k: string;
    [g, k] = put(g, "p1", real("Kor Scythemaster"));
    expect(hasKeyword(g, g.cards[k]!, "First strike")).toBe(false);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: k, defender: "p2" }] });
    expect(hasKeyword(g, g.cards[k]!, "First strike")).toBe(true);
  });
});
