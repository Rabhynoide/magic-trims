import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function toMain(g: GameState): GameState {
  return act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", oracleText: "" });
const spell = (name: string, oracleText: string, typeLine = "Sorcery") => fakeCard(name, { typeLine, manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText });

describe("cimetière : filtres composés (types à la fois, « non-X », liste mixte, couleurs « ou »)", () => {
  /** Lance le sort sur la carte `card` (déjà au cimetière de p1) ; vrai si la cible est acceptée. */
  function accepte(oracle: string, card: CardData): boolean {
    let g = toMain(newTestGame(2));
    let id: string, sp: string;
    [g, id] = toGraveyard(g, "p1", card, 0);
    [g, sp] = inHand(g, "p1", spell("Retour", oracle), 0);
    g = mana(g, "p1", "B");
    return applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: sp, targets: [{ kind: "card", id }] } }).ok;
  }
  const artefactCreature = fakeCard("Golem", { typeLine: "Artifact Creature — Golem", manaCost: "{3}", manaValue: 3, power: "2", toughness: "2", oracleText: "" });
  const humain = fakeCard("Humain", { typeLine: "Creature — Human", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], power: "1", toughness: "1", oracleText: "" });
  const terrain = fakeCard("Plaine", { typeLine: "Basic Land — Plains", manaValue: 0, oracleText: "" });

  it("« artifact creature card » exige les deux types", () => {
    const o = "Return target artifact creature card from your graveyard to your hand.";
    expect(cardSupport({ name: "Retour", typeLine: "Sorcery", oracleText: o, manaCost: "{B}" } as never).level).toBe("full");
    expect(accepte(o, artefactCreature)).toBe(true);
    expect(accepte(o, bear("Ours"))).toBe(false);
  });
  it("« non-Human creature card » écarte les Humains", () => {
    const o = "Return target non-Human creature card from your graveyard to your hand.";
    expect(accepte(o, bear("Ours"))).toBe(true);
    expect(accepte(o, humain)).toBe(false);
  });
  it("« Plant, Treefolk, or land card » : un sous-type ou un type", () => {
    const o = "Return target Plant, Treefolk, or land card from your graveyard to your hand.";
    expect(accepte(o, terrain)).toBe(true);
    expect(accepte(o, fakeCard("Ent", { typeLine: "Creature — Treefolk", manaValue: 3, power: "3", toughness: "3", oracleText: "" }))).toBe(true);
    expect(accepte(o, bear("Ours"))).toBe(false);
  });
  it("« blue or red creature card » : l'une ou l'autre couleur", () => {
    const o = "Return target blue or red creature card from your graveyard to your hand.";
    expect(accepte(o, fakeCard("Mage", { typeLine: "Creature — Wizard", colors: ["U"], manaValue: 2, power: "1", toughness: "1", oracleText: "" }))).toBe(true);
    expect(accepte(o, humain)).toBe(false);
  });
});
