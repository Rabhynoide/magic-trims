// Exotic Orchard, Command Tower : couleurs de l'identité du commandant (903.4) et ce qu'un terrain adverse pourrait produire (106.7). Issue #214.
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction, cardManaOptions } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
/** Donne une identité de couleur aux commandants d'un joueur. */
function identity(g: GameState, playerId: string, colors: string[]): GameState {
  g = structuredClone(g);
  for (const c of Object.values(g.cards)) {
    if (c.isCommander && c.ownerId === playerId) g.cardData[c.cardId] = { ...g.cardData[c.cardId]!, colorIdentity: colors };
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

// Oracle exact (Scryfall).
const ORCHARD = fakeCard("Exotic Orchard", { typeLine: "Land", oracleText: "{T}: Add one mana of any color that a land an opponent controls could produce." });
const TOWER = fakeCard("Command Tower", { typeLine: "Land", oracleText: "{T}: Add one mana of any color in your commander's color identity." });
const FOREST = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });

describe("Exotic Orchard et Command Tower (#214)", () => {
  it("Command Tower : seulement les couleurs de l'identité de son commandant (903.4)", () => {
    expect(cardSupport(TOWER).level).toBe("full");
    let g = identity(identity(toMain(newTestGame(2)), "p1", ["U", "R"]), "p2", ["G"]);
    let tower: string;
    [g, tower] = put(g, "p1", TOWER);
    expect(cardManaOptions(g, g.cards[tower]!)).toEqual([["U"], ["R"]]);
    // Sans couleur dans l'identité : aucun mana (903.4f).
    g = identity(g, "p1", []);
    expect(cardManaOptions(g, g.cards[tower]!)).toEqual([]);
  });

  it("Exotic Orchard : la Command Tower adverse ne donne que l'identité de son contrôleur", () => {
    expect(cardSupport(ORCHARD).level).toBe("full");
    let g = identity(identity(toMain(newTestGame(2)), "p1", ["U", "R"]), "p2", ["B", "G"]);
    let orchard: string;
    [g, orchard] = put(g, "p1", ORCHARD);
    // Aucun terrain adverse : rien.
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([]);
    [g] = put(g, "p2", TOWER);
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["B"], ["G"]]);
    [g] = put(g, "p2", FOREST);
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["B"], ["G"]]);
    // Ses propres terrains ne comptent pas.
    [g] = put(g, "p1", fakeCard("Plains", { typeLine: "Basic Land — Plains", oracleText: "({T}: Add {W}.)" }));
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["B"], ["G"]]);
    g = act(g, "p1", { type: "tapForMana", cardId: orchard, choice: 0 });
    expect(g.players.p1!.manaPool.B).toBe(1);
  });

  it("Exotic Orchard : un Trésor adverse ne compte pas, une capacité de mana à coût d'un terrain si", () => {
    let g = identity(toMain(newTestGame(2)), "p2", ["G"]);
    let orchard: string;
    [g, orchard] = put(g, "p1", ORCHARD);
    [g] = put(g, "p2", fakeCard("Shimmering Grotto", { typeLine: "Land", oracleText: "{T}: Add {C}.\n{1}, {T}: Add one mana of any color." }));
    expect(cardManaOptions(g, g.cards[orchard]!)).toEqual([["W"], ["U"], ["B"], ["R"], ["G"]]);
  });
});
