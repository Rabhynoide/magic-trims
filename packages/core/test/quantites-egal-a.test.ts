import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { cantBeCountered, grantedFlashbackCost } from "../src/statics.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Quantités « égal à » (#54) : force / endurance définies (604.3), rétrospective donnée aux cartes du cimetière (702.34a),
// « draw cards equal to the difference », blessures égales à la force (créature ciblée ou de l'événement).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function toGraveyard(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library.shift()!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g.players[playerId]!.zones.graveyard.push(id);
  g.cards[id]!.zone = "graveyard";
  return [g, id];
}

describe("Quantités « égal à » : lecture", () => {
  for (const name of [
    "Serra Avatar", "Soul of Eternity", "Lhurgoyf", "Boneyard Mycodrax", "Dodgy Jalopy", "Nighthawk Scavenger", "Lier, Disciple of the Drowned", "Return the Past",
    "Past in Flames", "Backdraft Hellkite", "Damia, Sage of Stone", "Chandra's Ignition", "Recurring Insight", "Wall of Reverence", "Mage Slayer", "Lothlórien Blade",
  ]) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("Chandra's Ignition : la créature ciblée blesse chaque autre créature et chaque adversaire", () => {
    expect(parseSpellEffects(real("Chandra's Ignition").oracleText, "Chandra's Ignition").effects).toEqual([{ type: "biteAll", source: 0, opponents: true }]);
  });

  it("Damia : « draw cards equal to the difference » (sept moins la main)", () => {
    expect(parseSpellEffects("If you have fewer than seven cards in hand, draw cards equal to the difference.", "X").effects).toEqual([{ type: "draw", who: "you", count: { q: { handBelow: 7 } } }]);
  });
});

describe("Force et endurance définies", () => {
  it("Serra Avatar vaut le total de points de vie de son contrôleur", () => {
    let g = newTestGame(2);
    let id: string;
    [g, id] = put(g, "p1", real("Serra Avatar", { power: "*", toughness: "*" }));
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: g.players.p1!.life, toughness: g.players.p1!.life });
    g.players.p1!.life = 13;
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 13, toughness: 13 });
  });

  it("Lhurgoyf : créatures de tous les cimetières, endurance + 1", () => {
    let g = newTestGame(2);
    let id: string;
    [g, id] = put(g, "p1", real("Lhurgoyf", { power: "*", toughness: "1+*" }));
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 0, toughness: 1 });
    [g] = toGraveyard(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear" }));
    [g] = toGraveyard(g, "p2", fakeCard("Loup", { typeLine: "Creature — Wolf" }));
    [g] = toGraveyard(g, "p2", fakeCard("Choc", { typeLine: "Instant" }));
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 2, toughness: 3 });
  });

  it("Nighthawk Scavenger : 1 plus les types de cartes des cimetières adverses", () => {
    let g = newTestGame(2);
    let id: string;
    [g, id] = put(g, "p1", real("Nighthawk Scavenger", { power: "1+*", toughness: "3" }));
    expect(creatureStats(g, g.cards[id]!).power).toBe(1);
    [g] = toGraveyard(g, "p2", fakeCard("Créature-artefact", { typeLine: "Artifact Creature — Golem" }));
    [g] = toGraveyard(g, "p1", fakeCard("Choc", { typeLine: "Instant" }));
    expect(creatureStats(g, g.cards[id]!).power).toBe(3);
  });
});

describe("Rétrospective donnée", () => {
  it("Lier : éphémères et rituels du cimetière de son contrôleur, et les sorts ne peuvent pas être contrecarrés", () => {
    let g = newTestGame(2);
    let choc: string, ours: string, adverse: string;
    [g, choc] = toGraveyard(g, "p1", fakeCard("Choc", { typeLine: "Instant", manaCost: "{R}" }));
    [g, ours] = toGraveyard(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}" }));
    [g, adverse] = toGraveyard(g, "p2", fakeCard("Divination", { typeLine: "Sorcery", manaCost: "{2}{U}" }));
    expect(grantedFlashbackCost(g, g.cards[choc]!)).toBeNull();
    [g] = put(g, "p1", real("Lier, Disciple of the Drowned", { power: "3", toughness: "4" }));
    expect(grantedFlashbackCost(g, g.cards[choc]!)).toBe("{R}");
    expect(grantedFlashbackCost(g, g.cards[ours]!)).toBeNull();
    expect(grantedFlashbackCost(g, g.cards[adverse]!)).toBeNull();
    expect(cantBeCountered(g, g.cards[adverse]!)).toBe(true);
  });

  it("Return the Past : seulement pendant le tour de son contrôleur", () => {
    let g = newTestGame(2);
    let choc: string;
    [g, choc] = toGraveyard(g, "p1", fakeCard("Choc", { typeLine: "Instant", manaCost: "{R}" }));
    [g] = put(g, "p1", real("Return the Past"));
    g.turn.activePlayerId = "p1";
    expect(grantedFlashbackCost(g, g.cards[choc]!)).toBe("{R}");
    g.turn.activePlayerId = "p2";
    expect(grantedFlashbackCost(g, g.cards[choc]!)).toBeNull();
  });
});
