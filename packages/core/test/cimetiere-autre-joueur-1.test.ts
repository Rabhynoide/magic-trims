import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Cimetière d'un autre joueur ou de tous, lot 1 : « target player exiles/returns a card from their graveyard » (le joueur visé choisit, 608.2d),
// « exile all X cards from target player's graveyard », « exile each opponent's graveyard », « defending player's graveyard »,
// retours « under their owners' control » et « on top of its owner's library ».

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

/** Met ces cartes de la bibliothèque de p2 dans son cimetière, puis lance le sort d'essai de p1 en visant p2. */
function castOnP2(text: string, graveyard: CardData[]): [GameState, string[]] {
  let g = toMain(newTestGame(2));
  const lib = g.players.p2!.zones.library;
  const ids = lib.slice(0, graveyard.length);
  graveyard.forEach((c, i) => (g = setData(g, ids[i]!, c)));
  for (const id of ids) g = act(g, "p2", { type: "moveCard", cardId: id, to: "graveyard" });
  const spell = g.players.p1!.zones.hand[0]!;
  g = setData(g, spell, fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: text }));
  g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
  return [resolve(g), ids];
}

describe("Cimetière d'un autre joueur, lot 1 : lecture", () => {
  it("le joueur visé exile ou reprend une carte de son cimetière", () => {
    expect(parseSpellEffects("Target player exiles a card from their graveyard.", "Relic of Progenitus").effects).toEqual([
      { type: "playerGraveyardChoose", who: { target: 0 }, types: [], to: "exile" },
    ]);
    expect(parseSpellEffects("Target player returns a creature card from their graveyard to their hand.", "Obscura Confluence").effects).toEqual([
      { type: "playerGraveyardChoose", who: { target: 0 }, types: ["creature"], to: "hand" },
    ]);
  });

  it("cimetières des adversaires, du joueur défenseur, de tous", () => {
    expect(parseSpellEffects("Exile each opponent's graveyard.", "Soul-Guide Lantern").effects).toEqual([{ type: "exileGraveyard", who: "opponents" }]);
    const debaser = parseSpellEffects("Put target creature card from defending player's graveyard onto the battlefield under your control.", "Rakshasa Debaser");
    expect(debaser.effects).toEqual([{ type: "fromGraveyard", target: 0, to: "battlefield", yourControl: true }]);
    expect(debaser.targets[0]).toMatchObject({ graveyard: { types: ["creature"], whose: "defending" } });
    expect(parseSpellEffects("Put target card from a graveyard on top of its owner's library.", "Noxious Revival").effects).toEqual([{ type: "fromGraveyard", target: 0, to: "libraryTop" }]);
    expect(parseSpellEffects("Return all artifact and enchantment cards from all graveyards to the battlefield under their owners' control.", "Open the Vaults").effects).toEqual([
      { type: "graveyardAll", filter: { types: ["artifact", "enchantment"], whose: "any" }, to: "battlefield" },
    ]);
  });
});

describe("Cimetière d'un autre joueur, lot 1 : résolution", () => {
  it("Crypt Incursion : exile les créatures du cimetière visé et compte les cartes exilées", () => {
    const [g, [a, b, c]] = castOnP2("Exile all creature cards from target player's graveyard. You gain 3 life for each card exiled this way.", [bear("Ours A"), bear("Ours B"), land("Plaine")]);
    expect(g.cards[a!]!.zone).toBe("exile");
    expect(g.cards[b!]!.zone).toBe("exile");
    expect(g.cards[c!]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(40 + 6);
  });

  it("le joueur visé choisit la carte de son cimetière", () => {
    let [g, [a, b]] = castOnP2("Target player exiles a card from their graveyard.", [bear("Ours A"), land("Plaine")]);
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: b! });
    expect(g.cards[b!]!.zone).toBe("exile");
    expect(g.cards[a!]!.zone).toBe("graveyard");
  });

  it("une seule carte du bon type : pas de question, elle revient en main", () => {
    const [g, [a, b]] = castOnP2("Target player returns a creature card from their graveyard to their hand.", [bear("Ours A"), land("Plaine")]);
    expect(g.replacementChoice).toBeFalsy();
    expect(g.cards[a!]!.zone).toBe("hand");
    expect(g.cards[b!]!.zone).toBe("graveyard");
  });
});
