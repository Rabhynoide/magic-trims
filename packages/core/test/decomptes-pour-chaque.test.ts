import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/index.js";
import { parseCount } from "../src/statics.js";
import { countValue } from "../src/statics-comptage.js";
import { creatureStats } from "../src/combat.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Décomptes « for each … » / « the number of … » des préconstruits (#50) : nouveaux décomptes de `parseCount` (statics-filtres.ts).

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

/** Met une carte sur le champ de bataille de `playerId` (depuis sa main). */
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

/** Met une carte de la main de `playerId` dans son cimetière, avec ces données. */
function toGraveyard(g: GameState, playerId: string, card: CardData): GameState {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
}

const bear = (name: string, power = 2) => fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: "2" });

const FULL = [
  "Aetherflux Reservoir",
  "Altar of the Goyf",
  "Caller of the Claw",
  "Celebrate the Harvest",
  "Deluge of Doom",
  "Fresh Meat",
  "Gadrak, the Crown-Scourge",
  "Gimbal, Gremlin Prodigy",
  "Golden Ratio",
  "Kyler, Sigardian Emissary",
  "Murmuration",
  "Sins of the Father",
  "Volcanic Torrent",
  "Wight of Precinct Six",
  "Wolfcaller's Howl",
];

describe("Décomptes « pour chaque » : lecture", () => {
  for (const name of FULL) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("les nouveaux décomptes", () => {
    expect(parseCount("spell you've cast this turn")).toEqual({ kind: "spellsCastThisTurn" });
    expect(parseCount("card types among cards in all graveyards")).toEqual({ kind: "graveyardTypes", all: true });
    expect(parseCount("card types among cards in your graveyard")).toEqual({ kind: "graveyardTypes" });
    expect(parseCount("different power among creatures you control")).toMatchObject({ kind: "distinctPowers" });
    expect(parseCount("nontoken creature that died this turn")).toEqual({ kind: "diedThisTurn", nontoken: true });
    expect(parseCount("creature put into your graveyard from the battlefield this turn")).toEqual({ kind: "diedThisTurn", owned: true });
    expect(parseCount("player who lost life this turn")).toEqual({ kind: "playersHurt", how: "lostLife" });
    expect(parseCount("opponents that were dealt combat damage this turn")).toEqual({ kind: "playersHurt", how: "combatDamage", opponents: true });
    expect(parseCount("player who has lost the game")).toEqual({ kind: "playersLost" });
    expect(parseCount("creature card in your opponents' graveyards")).toEqual({ kind: "opponentsGraveyards", types: ["creature"] });
    expect(parseCount("your opponents with four or more cards in hand")).toEqual({ kind: "opponentsHandAtLeast", min: 4 });
    expect(parseCount("differently named artifact tokens you control")).toMatchObject({ kind: "namedPermanents" });
    expect(parseCount("counter on this Equipment")).toEqual({ kind: "selfCounters", counter: "*" });
  });

  it("« For each …, create … » : le décompte en facteur ; pas quand le jeton renvoie au joueur compté", () => {
    expect(parseSpellEffects("For each opponent, you create a 2/1 red Klingon Warrior creature token with haste.", "Sins of the Father").effects).toMatchObject([
      { type: "token", count: { q: { count: { kind: "opponents" } } }, token: { keywords: ["Haste"] } },
    ]);
    // Murmuration : le nom du jeton après ses mots-clés.
    expect(parseSpellEffects("For each spell you've cast this turn, create a 1/2 blue Bird creature token with flying named Storm Crow.", "Murmuration").effects).toMatchObject([
      { type: "token", count: { q: { count: { kind: "spellsCastThisTurn" } } }, token: { keywords: ["Flying"], name: "Storm Crow" } },
    ]);
    expect(parseSpellEffects("For each opponent, create two 3/3 blue and red Elemental creature tokens with flying that attack that opponent this turn if able.", "Exemple").unknown).toHaveLength(1);
  });

  it("« with flying for each … » n'est pas un mot-clé du jeton", () => {
    const e = parseSpellEffects("Create a 1/1 white Spirit creature token with flying for each opponent.", "Exemple").effects;
    expect(e).toMatchObject([{ type: "token", count: { q: { count: { kind: "opponents" } } }, token: { keywords: ["Flying"] } }]);
  });
});

describe("Décomptes « pour chaque » : en jeu", () => {
  it("forces distinctes, types de cartes des cimetières, cartes de créature chez les adversaires", () => {
    let g = newTestGame(3, 11);
    let src: string;
    [g, src] = put(g, "p1", bear("Source", 2));
    [g] = put(g, "p1", bear("Ours 2", 2));
    [g] = put(g, "p1", bear("Ours 5", 5));
    const source = g.cards[src]!;
    expect(countValue(g, parseCount("different powers among creatures you control")!, source)).toBe(2);
    g = toGraveyard(g, "p2", bear("Mort"));
    g = toGraveyard(g, "p3", fakeCard("Éclair", { typeLine: "Instant" }));
    g = toGraveyard(g, "p1", fakeCard("Champ", { typeLine: "Land" }));
    expect(countValue(g, { kind: "graveyardTypes", all: true }, g.cards[src]!)).toBe(3);
    expect(countValue(g, { kind: "graveyardTypes" }, g.cards[src]!)).toBe(1);
    expect(countValue(g, parseCount("creature card in your opponents' graveyards")!, g.cards[src]!)).toBe(1);
  });

  it("Wight of Precinct Six grandit avec les cartes de créature des cimetières adverses", () => {
    let g = newTestGame(2, 5);
    let wight: string;
    [g, wight] = put(g, "p1", real("Wight of Precinct Six", { power: "1", toughness: "1" }));
    expect(creatureStats(g, g.cards[wight]!).power).toBe(1);
    g = toGraveyard(g, "p2", bear("Mort"));
    g = toGraveyard(g, "p1", bear("À moi"));
    expect(creatureStats(g, g.cards[wight]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("morts de ce tour : jetons et cimetière du propriétaire", () => {
    let g = newTestGame(2, 3);
    let src: string, ours: string;
    [g, src] = put(g, "p1", bear("Source"));
    [g, ours] = put(g, "p1", bear("Ours"));
    g = structuredClone(g);
    g.deathsThisTurn = { turn: g.turn.number, list: [{ controllerId: "p1", subtypes: [], token: true }, { controllerId: "p1", subtypes: [] }, { controllerId: "p1", ownerId: "p2", subtypes: [] }] };
    const s = g.cards[src]!;
    expect(countValue(g, parseCount("nontoken creature that died this turn")!, s)).toBe(2);
    expect(countValue(g, parseCount("creature put into your graveyard from the battlefield this turn")!, s)).toBe(2);
    expect(countValue(g, parseCount("nontoken creature put into your graveyard from the battlefield this turn")!, s)).toBe(1);
    // Une vraie mort note le jeton et le propriétaire.
    g = act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard", force: true });
    expect(g.deathsThisTurn!.list.at(-1)).toMatchObject({ controllerId: "p1" });
    expect(g.deathsThisTurn!.list.at(-1)!.token).toBeUndefined();
  });

  it("sorts lancés ce tour, joueurs blessés, adversaires avec quatre cartes en main", () => {
    let g = newTestGame(3, 9);
    let src: string;
    [g, src] = put(g, "p1", bear("Source"));
    g = structuredClone(g);
    const t = g.turn.number;
    g.players.p1!.spellsCast = { turn: t, count: 3 };
    g.players.p2!.lifeEvents = { turn: t, gains: 0, losses: 1 };
    g.players.p1!.lifeEvents = { turn: t, gains: 0, losses: 2 };
    g.players.p3!.combatDamagedBy = { turn: t, sources: [{ id: src, subtypes: [] }] };
    const s = g.cards[src]!;
    expect(countValue(g, parseCount("spells you've cast this turn")!, s)).toBe(3);
    expect(countValue(g, parseCount("player who lost life this turn")!, s)).toBe(2);
    expect(countValue(g, parseCount("player who was dealt combat damage this turn")!, s)).toBe(1);
    expect(countValue(g, parseCount("opponents that were dealt combat damage this turn")!, s)).toBe(1);
    const hands = g.turnOrder.filter((id) => id !== "p1" && g.players[id]!.zones.hand.length >= 4).length;
    expect(countValue(g, parseCount("your opponents with four or more cards in hand")!, s)).toBe(hands);
  });

  it("Golden Ratio pioche une carte par force différente", () => {
    let g = newTestGame(2, 7);
    [g] = put(g, "p1", bear("Un", 1));
    [g] = put(g, "p1", bear("Deux", 2));
    [g] = put(g, "p1", bear("Deux bis", 2));
    [g] = put(g, "p1", bear("Trois", 3));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const spell = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[spell]!.cardId] = { ...real("Golden Ratio"), manaCost: "{0}", id: g.cards[spell]!.cardId };
    const before = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.players.p1!.zones.hand.length).toBe(before - 1 + 3);
  });
});
