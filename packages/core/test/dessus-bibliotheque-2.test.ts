import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Dessus de la bibliothèque, lot 2 : suites de « reveal cards … until … », carte du dessus révélée (« If it's a … card », « you may »),
// carte révélée mise en main puis sa valeur de mana, prises parmi les cartes meulées, retour depuis le cimetière après une meule.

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

function addMana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool) g = act(g, playerId, { type: "adjustMana", mana: m as "R", delta: 1 });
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

const sorcery = (oracleText: string) => fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText });
const creature = (name: string, mv: number) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: `{${mv}}`, manaValue: mv, power: "2", toughness: "2" });
const land = (name: string) => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });

/** Lance le sort d'essai (première carte de la main) avec ces cartes au-dessus de la bibliothèque. */
function cast(text: string, top: CardData[]): [GameState, string[]] {
  let g = toMain(newTestGame(2));
  const lib = g.players.p1!.zones.library;
  top.forEach((c, i) => (g = setData(g, lib[i]!, c)));
  const ids = lib.slice(0, top.length);
  const spell = g.players.p1!.zones.hand[0]!;
  g = setData(g, spell, sorcery(text));
  g = addMana(g, "p1", "C");
  g = act(g, "p1", { type: "castSpell", cardId: spell });
  return [resolve(g), ids];
}

describe("Dessus de la bibliothèque, lot 2 : lecture", () => {
  it("suites de « reveal cards … until … »", () => {
    expect(parseSpellEffects("Reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest on the bottom of your library in a random order.", "Clifftop Lookout").effects).toEqual([
      { type: "revealUntil", types: ["land"], to: "battlefield", tapped: true },
    ]);
    expect(parseSpellEffects("Reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and put all other cards revealed this way into your graveyard.", "Gamekeeper").effects).toEqual([
      { type: "revealUntil", types: ["creature"], to: "battlefield", restGraveyard: true },
    ]);
    expect(parseSpellEffects("Reveal cards from the top of your library until you reveal X creature cards. Put all creature cards revealed this way into your graveyard, then put the rest on the bottom of your library in a random order.", "Old Stickfingers").effects).toEqual([
      { type: "revealUntil", types: ["creature"], to: "graveyard", count: "X" },
    ]);
  });

  it("Twilight Prophet : le X de la fin vaut pour les deux verbes", () => {
    expect(parseSpellEffects("Reveal the top card of your library and put it into your hand. Each opponent loses X life and you gain X life, where X is that card's mana value.", "Twilight Prophet").effects).toEqual([
      { type: "revealTopToHand" },
      { type: "life", who: "opponents", amount: { q: { revealedDrawnMv: true }, negative: true } },
      { type: "life", who: "you", amount: { q: { revealedDrawnMv: true } } },
    ]);
  });

  it("carte du dessus révélée : branches facultatives", () => {
    expect(parseSpellEffects("Reveal the top card of your library. If it's a permanent card, you may put it onto the battlefield. Otherwise, you may put it on the bottom of your library.", "Aid from the Cowl").effects).toEqual([
      { type: "revealTopSort", types: ["permanent"], match: "battlefield", otherwise: "libraryBottom", mayMatch: "stay", mayOtherwise: true },
    ]);
    expect(parseSpellEffects("Reveal the top card of your library. You may put that card onto the battlefield if it's a permanent card with mana value 3 or less. Otherwise, put that card into your hand.", "Matter Reshaper").effects).toEqual([
      { type: "revealTopSort", types: ["permanent"], match: "battlefield", otherwise: "hand", mayMatch: "otherwise", maxMv: 3 },
    ]);
  });

  it("meule puis prise ou retour", () => {
    expect(parseSpellEffects("Mill five cards. You may put up to two artifact cards from among them into your hand.", "Transwarp Hub").effects).toEqual([
      { type: "mill", who: "you", count: 5 },
      { type: "takeMilled", types: ["artifact"], max: 2 },
    ]);
    expect(parseSpellEffects("Mill three cards. Then you may return a land card from your graveyard to the battlefield tapped.", "Teval").effects).toEqual([
      { type: "mill", who: "you", count: 3 },
      { type: "returnChoose", kinds: [{ type: "land" }], to: "battlefield", tapped: true, optional: true },
    ]);
  });
});

describe("Dessus de la bibliothèque, lot 2 : jeu", () => {
  it("révéler jusqu'à une créature : en main, le reste au cimetière", () => {
    const [g, [l1, l2, bear]] = cast("Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest into your graveyard.", [land("Plaine A"), land("Plaine B"), creature("Ours", 2)]);
    expect(g.cards[bear!]!.zone).toBe("hand");
    expect(g.cards[l1!]!.zone).toBe("graveyard");
    expect(g.cards[l2!]!.zone).toBe("graveyard");
  });

  it("révéler jusqu'à un terrain : arrive engagé", () => {
    const [g, [, l]] = cast("Reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest on the bottom of your library in a random order.", [creature("Ours", 2), land("Forêt")]);
    expect(g.cards[l!]!.zone).toBe("battlefield");
    expect(g.cards[l!]!.tapped).toBe(true);
  });

  it("carte du dessus : un terrain arrive, sinon en main", () => {
    const text = "Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put that card into your hand.";
    const [g1, [l]] = cast(text, [land("Forêt")]);
    expect(g1.cards[l!]!.zone).toBe("battlefield");
    const [g2, [b]] = cast(text, [creature("Ours", 2)]);
    expect(g2.cards[b!]!.zone).toBe("hand");
  });

  it("carte révélée mise en main : gain égal à sa valeur de mana", () => {
    const [g, [b]] = cast("Reveal the top card of your library and put that card into your hand. You gain life equal to its mana value.", [creature("Ours", 3)]);
    expect(g.cards[b!]!.zone).toBe("hand");
    expect(g.players.p1!.life).toBe(43);
  });
});
