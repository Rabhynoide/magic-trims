import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Cimetière d'un autre joueur, lot 3 : tout vider (champ de bataille, mains, cimetières), Repopulate, exil → cimetière
// (cible face visible, cartes liées à la source), sort lancé depuis un cimetière (Laquatus's Disdain), cimetière le plus rempli
// (Swimmer in Nightmares), propriétaire qui mélange son cimetière (Kozilek), « then returns » après « Each player discards ».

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

/** Met des cartes dans le cimetière de chaque joueur, puis lance le sort d'essai de p1 (avec ses cibles éventuelles). */
function lancer(text: string, graveyards: { p1?: CardData[]; p2?: CardData[] }, targets?: (ids: { p1: string[]; p2: string[] }, g: GameState) => { kind: "player" | "card"; id: string }[], avant?: (g: GameState) => GameState): { g: GameState; ids: { p1: string[]; p2: string[] } } {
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
  g = act(g, "p1", { type: "castSpell", cardId: spell, ...(targets ? { targets: targets(ids, g) } : {}) });
  return { g: resolve(g), ids };
}

describe("Cimetière d'un autre joueur, lot 3 : lecture", () => {
  it("tout vider : champ de bataille + cimetières, mains + cimetières, source + cimetières", () => {
    expect(cardSupport({ name: "Soulquake", typeLine: "Instant", oracleText: "Return all creatures on the battlefield and all creature cards in graveyards to their owners' hands." } as never).level).toBe("full");
    expect(parseSpellEffects("Exile all cards from all hands and graveyards.", "Worldfire").effects.map((e) => e.type)).toEqual(["exileHandAll", "graveyardPick"]);
    expect(parseSpellEffects("Exile all artifacts, creatures, and lands from the battlefield, all cards from all graveyards, and all cards from all hands.", "Decree").effects.map((e) => e.type)).toEqual(["exileAll", "graveyardPick", "exileHandAll"]);
    expect(parseSpellEffects("Exile this artifact and all cards from all graveyards. Draw a card.", "Silent Gravestone").effects.map((e) => e.type)).toEqual(["exileSelfPermanent", "graveyardPick", "draw"]);
  });

  it("Repopulate, exil lié, cible face visible, propriétaire qui mélange", () => {
    expect(parseSpellEffects("Shuffle all creature cards from target player's graveyard into that player's library.", "Repopulate").effects).toMatchObject([{ type: "graveyardPick", to: "library", all: true, from: { target: 0 } }]);
    expect(parseSpellEffects("Put target face-up exiled card into its owner's graveyard.", "Pull from Eternity").effects).toEqual([{ type: "exiledToGraveyard", target: 0 }]);
    expect(parseSpellEffects("return the exiled cards to their owner's graveyard.", "Gravegouger").effects).toEqual([{ type: "returnExiledToGraveyard" }]);
    expect(parseSpellEffects("Its owner shuffles their graveyard into their library.", "Kozilek").effects).toEqual([{ type: "shuffleGraveyard", who: "owner" }]);
  });

  it("un sort lancé depuis un cimetière, le cimetière le plus rempli, « then returns »", () => {
    const c = parseSpellEffects("Counter target spell cast from a graveyard.", "Laquatus's Disdain");
    expect(c.targets[0]).toMatchObject({ spell: { fromGraveyard: true } });
    expect(cardSupport({ name: "Swimmer in Nightmares", typeLine: "Creature — Nightmare", oracleText: "This creature gets +3/+0 as long as there are ten or more cards in a single graveyard." } as never).level).toBe("full");
    expect(parseSpellEffects("Each player discards their hand, then returns up to three cards from their graveyard to their hand.", "Ill-Gotten Gains").effects.map((e) => e.type)).toEqual(["discardHand", "graveyardPick"]);
  });
});

describe("Cimetière d'un autre joueur, lot 3 : exécution", () => {
  it("toutes les cartes de toutes les mains et de tous les cimetières sont exilées", () => {
    const { g, ids } = lancer("Exile all cards from all hands and graveyards.", { p1: [bear("Ours A")], p2: [bear("Ours B")] });
    expect(g.players.p1!.zones.hand).toHaveLength(0);
    expect(g.players.p2!.zones.hand).toHaveLength(0);
    expect(g.cards[ids.p1[0]!]!.zone).toBe("exile");
    expect(g.cards[ids.p2[0]!]!.zone).toBe("exile");
    expect(g.players.p2!.zones.graveyard).toHaveLength(0);
  });

  it("Repopulate : les créatures du joueur visé retournent dans sa bibliothèque, pas celles de l'autre", () => {
    const { g, ids } = lancer("Shuffle all creature cards from target player's graveyard into that player's library.", { p1: [bear("Ours A")], p2: [bear("Ours B"), fakeCard("Éclair B", { typeLine: "Instant", manaCost: "{R}", manaValue: 1 })] }, () => [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.zones.graveyard).toEqual([ids.p2[1]]);
    expect(g.players.p1!.zones.graveyard).toContain(ids.p1[0]);
    expect(g.players.p2!.zones.library.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ours B")).toBe(true);
  });

  it("Pull from Eternity : la carte exilée face visible va au cimetière de son propriétaire", () => {
    let carte = "";
    const { g } = lancer("Put target face-up exiled card into its owner's graveyard.", {}, () => [{ kind: "card", id: carte }], (g0) => {
      carte = g0.players.p2!.zones.library[0]!;
      return act(g0, "p2", { type: "moveCard", cardId: carte, to: "exile" });
    });
    expect(g.cards[carte]).toMatchObject({ zone: "graveyard", ownerId: "p2" });
  });

  it("la carte du dessous du cimetière d'un joueur visé est exilée (Phyrexian Furnace)", () => {
    const { g, ids } = lancer("Exile the bottom card of target player's graveyard.", { p2: [bear("Ours dessous"), bear("Ours dessus")] }, () => [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.zones.graveyard).toEqual([ids.p2[1]]);
  });

  it("la carte du dessus de son cimetière passe au-dessous de sa bibliothèque (Soldevi Digger)", () => {
    const { g, ids } = lancer("Put the top card of your graveyard on the bottom of your library.", { p1: [bear("Ours dessous"), bear("Ours dessus")] });
    expect(g.players.p1!.zones.graveyard).toContain(ids.p1[0]);
    expect(g.players.p1!.zones.graveyard).not.toContain(ids.p1[1]);
    const dernier = g.players.p1!.zones.library.at(-1)!;
    expect(g.cardData[g.cards[dernier]!.cardId]!.name).toBe("Ours dessus");
  });

  it("Guiding Spirit : rien ne bouge si la carte du dessus n'est pas une créature", () => {
    const eclair = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1 });
    const { g, ids } = lancer("If the top card of target player's graveyard is a creature card, put that card on top of that player's library.", { p2: [bear("Ours"), eclair] }, () => [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.zones.graveyard).toHaveLength(2);
    const { g: g2 } = lancer("If the top card of target player's graveyard is a creature card, put that card on top of that player's library.", { p2: [eclair, bear("Ours")] }, () => [{ kind: "player", id: "p2" }]);
    expect(g2.players.p2!.zones.graveyard).toHaveLength(1);
    expect(ids.p2).toHaveLength(2);
  });
});
