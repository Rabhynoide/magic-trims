import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Cimetière d'un autre joueur, lot 2 : choix à la résolution sans cible (`graveyardPick`), « that player's graveyard » (filtre `event`),
// exil depuis l'exil vers le cimetière, Grafdigger's Cage (cartes qui ne peuvent pas quitter un cimetière).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}

function resolve(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function toMain(g: GameState): GameState {
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  for (const id of g.players.p1!.zones.hand) g = setData(g, id, fakeCard(`Terrain ${id}`, { typeLine: "Land", manaCost: "", manaValue: 0 }));
  return g;
}

const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{2}", manaValue: 2, power: "2", toughness: "2" });
const land = (name: string) => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });

/** Met des cartes dans le cimetière de chaque joueur, puis lance le sort d'essai de p1. */
function lancer(text: string, graveyards: { p1?: CardData[]; p2?: CardData[] }, avant?: (g: GameState) => GameState): { g: GameState; ids: { p1: string[]; p2: string[] } } {
  let g = toMain(newTestGame(2));
  const ids = { p1: [] as string[], p2: [] as string[] };
  for (const p of ["p1", "p2"] as const) {
    const cartes = graveyards[p] ?? [];
    const lib = g.players[p]!.zones.library.slice(0, cartes.length);
    cartes.forEach((c, i) => (g = setData(g, lib[i]!, c)));
    for (const id of lib) g = act(g, p, { type: "moveCard", cardId: id, to: "graveyard" });
    ids[p] = lib;
  }
  if (avant) g = avant(g);
  const spell = g.players.p1!.zones.hand[0]!;
  g = setData(g, spell, fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: text }));
  g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
  g = act(g, "p1", { type: "castSpell", cardId: spell });
  return { g: resolve(g), ids };
}

describe("Cimetière d'un autre joueur, lot 2 : lecture", () => {
  it("« that player's graveyard » vise le joueur de l'événement", () => {
    const r = parseSpellEffects("Exile up to two target cards from that player's graveyard.", "Skullsnatcher");
    expect(r.unknown).toEqual([]);
    expect(r.targets[0]).toMatchObject({ graveyard: { whose: "event" } });
  });

  it("choix sans cible : un cimetière quelconque, ou chacun dans le sien", () => {
    expect(parseSpellEffects("Put a creature card from a graveyard onto the battlefield under your control.", "Breaking").effects).toEqual([
      { type: "graveyardPick", filter: { types: ["creature"], whose: "any" }, own: false, count: 1, to: "battlefield", yourControl: true },
    ]);
    expect(parseSpellEffects("Each player returns two land cards from their graveyard to the battlefield.", "Fall of the Thran").effects).toEqual([
      { type: "graveyardPick", filter: { types: ["land"], whose: "any" }, who: "all", own: true, count: 2, to: "battlefield" },
    ]);
    expect(parseSpellEffects("Exile all cards from all graveyards.", "Decree").effects).toEqual([
      { type: "graveyardPick", filter: { types: [], whose: "any" }, own: false, count: 0, all: true, to: "exile" },
    ]);
  });

  it("l'exil d'un adversaire vers son cimetière, puis « If you do »", () => {
    const r = parseSpellEffects("You may put a card an opponent owns from exile into that player's graveyard. If you do, you gain 5 life.", "Ruin Processor");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([{ type: "exileToGraveyard", count: 1 }, { type: "life", who: "you", amount: 5, ifPaid: true }]);
  });
});

describe("Cimetière d'un autre joueur, lot 2 : exécution", () => {
  it("exiler toutes les cartes de créature de tous les cimetières", () => {
    const { g, ids } = lancer("Exile all creature cards from all graveyards.", { p1: [bear("Ours A"), land("Plaine A")], p2: [bear("Ours B")] });
    expect(g.cards[ids.p1[0]!]!.zone).toBe("exile");
    expect(g.cards[ids.p2[0]!]!.zone).toBe("exile");
    expect(g.cards[ids.p1[1]!]!.zone).toBe("graveyard");
  });

  it("chaque joueur remet une créature de son cimetière sous son contrôle", () => {
    const { g, ids } = lancer("Each player puts a creature card from their graveyard onto the battlefield.", { p1: [bear("Ours A")], p2: [bear("Ours B")] });
    expect(g.cards[ids.p1[0]!]).toMatchObject({ zone: "battlefield", controllerId: "p1" });
    expect(g.cards[ids.p2[0]!]).toMatchObject({ zone: "battlefield", controllerId: "p2" });
  });

  it("une créature du cimetière d'un adversaire revient sous notre contrôle", () => {
    const { g, ids } = lancer("Put a creature card from a graveyard onto the battlefield under your control.", { p2: [bear("Ours B")] });
    expect(g.cards[ids.p2[0]!]).toMatchObject({ zone: "battlefield", controllerId: "p1", ownerId: "p2" });
  });

  it("Grafdigger's Cage : la carte reste dans le cimetière", () => {
    const { g, ids } = lancer("Put a creature card from a graveyard onto the battlefield under your control.", { p2: [bear("Ours B")] }, (g0) => {
      let g = g0;
      const cage = g.players.p2!.zones.library[0]!;
      g = setData(g, cage, fakeCard("Cage d'essai", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, oracleText: "Creature cards in graveyards and libraries can't enter the battlefield.\nPlayers can't cast spells from graveyards or libraries." }));
      return act(g, "p2", { type: "moveCard", cardId: cage, to: "battlefield" });
    });
    expect(g.cards[ids.p2[0]!]!.zone).toBe("graveyard");
  });
});
