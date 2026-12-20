import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// « Pour chaque adversaire / joueur » des préconstruits (#50) : jetons qui attaquent chaque adversaire, cibles par joueur, décompte d'un joueur ciblé.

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

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2" });

describe("Pour chaque adversaire : lecture", () => {
  for (const name of ["Adeline, Resplendent Cathar", "Ainok Strike Leader", "Endless Foot Assault", "Rite of Ascension", "Battle at the Helvault", "Blatant Thievery", "Borrowing 100,000 Arrows", "Jirina Kudro"]) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("jetons attaquant chaque adversaire, ou l'un de ses planeswalkers", () => {
    expect(parseSpellEffects("For each opponent, create a 1/1 white Human creature token that's tapped and attacking that player or a planeswalker they control.", "Adeline").effects).toMatchObject([
      { type: "token", count: 1, tapped: true, attacking: true, attackingEachOpponent: { orPlaneswalker: true } },
    ]);
    expect(parseSpellEffects("For each opponent, create a 1/1 black Ninja creature token that's tapped and attacking that player.", "Endless Foot Assault").effects).toMatchObject([
      { type: "token", attackingEachOpponent: {} },
    ]);
  });

  it("« create a tapped and attacking … token » : l'ordre habituel", () => {
    expect(parseSpellEffects("Create a tapped and attacking 2/1 red Klingon Warrior creature token with haste.", "Exemple").effects).toMatchObject([
      { type: "token", tapped: true, attacking: true, token: { keywords: ["Haste"] } },
    ]);
  });

  it("une cible par joueur (le lanceur compris), une cible obligatoire par adversaire", () => {
    const helvault = parseSpellEffects("For each player, exile up to one target non-Saga, nonland permanent that player controls until this Saga leaves the battlefield.", "Battle at the Helvault");
    expect(helvault.targets[0]).toMatchObject({ perPlayer: true, upTo: true, permanent: { notTypes: ["land"], notSubtype: "Saga" } });
    expect(helvault.effects).toMatchObject([{ type: "exileTargets", untilLeaves: true }]);
    const thievery = parseSpellEffects("For each opponent, gain control of target permanent that player controls.", "Blatant Thievery");
    expect(thievery.targets[0]).toMatchObject({ perOpponent: true, eachRequired: true });
    expect(thievery.effects).toMatchObject([{ type: "takeControl", fromIndex: true, duration: "forever" }]);
  });

  it("décompte chez un joueur ciblé", () => {
    const e = parseSpellEffects("Draw a card for each tapped creature target opponent controls.", "Borrowing 100,000 Arrows");
    expect(e.targets).toMatchObject([{ player: true, opponent: true }]);
    expect(e.effects).toMatchObject([{ type: "draw", count: { perPermanent: { state: "tapped" }, ofPlayer: 0 } }]);
  });
});

describe("Pour chaque adversaire : en jeu", () => {
  it("Endless Foot Assault : un Ninja attaquant chaque adversaire", () => {
    let g = act(newTestGame(3, 4), "p1", { type: "nextStep", to: "main1" });
    let bearId: string;
    [g] = put(g, "p1", real("Endless Foot Assault"));
    [g, bearId] = put(g, "p1", bear("Ours"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bearId, defender: "p2" }] });
    g = resolveAll(g);
    const ninjas = Object.entries(g.combat!.attackers).filter(([id]) => g.cards[id]!.isToken);
    expect(ninjas.map(([, p]) => p).sort()).toEqual(["p2", "p3"]);
    expect(ninjas.every(([id]) => g.cards[id]!.tapped)).toBe(true);
  });

  it("Ainok Strike Leader se déclenche quand il attaque lui-même", () => {
    let g = act(newTestGame(2, 4), "p1", { type: "nextStep", to: "main1" });
    let ainok: string;
    [g, ainok] = put(g, "p1", real("Ainok Strike Leader", { power: "2", toughness: "2" }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ainok, defender: "p2" }] });
    g = resolveAll(g);
    expect(Object.keys(g.combat!.attackers).filter((id) => g.cards[id]!.isToken)).toHaveLength(1);
  });
});
