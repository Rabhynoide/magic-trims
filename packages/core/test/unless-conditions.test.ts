import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { parseStaticLine } from "../src/statics.js";
import { parseStaticCondition } from "../src/statics-conditions.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

const rivendell = fakeCard("Rivendell", { typeLine: "Land", oracleText: "This land enters tapped unless you control a legendary creature.\n{T}: Add {U}." });
const hero = fakeCard("Hero", { typeLine: "Legendary Creature — Human", oracleText: "", manaCost: "{1}{G}", power: "2", toughness: "2" });

describe("Conditions d'« unless » (PR 922)", () => {
  it("lit les nouvelles conditions", () => {
    expect(parseStaticCondition("you've cast a creature spell this turn")).toEqual({ kind: "count", count: { kind: "spellsCast", whose: "you", types: ["creature"] }, min: 1 });
    expect(parseStaticCondition("you control a Knight or a Soldier")).toMatchObject({ kind: "count", min: 1, count: { filter: { subtype: "Knight", orSubtype: "Soldier" } } });
    expect(parseStaticCondition("there is a Mountain on the battlefield")).toMatchObject({ kind: "count", min: 1, count: { filter: { subtype: "Mountain", whose: "all" } } });
    expect(parseStaticCondition("a player has no cards in hand")).toEqual({ kind: "player", whose: "someone", stat: "hand", max: 0 });
    expect(parseStaticCondition("you control another Ally")).toMatchObject({ count: { filter: { subtype: "Ally", others: true } } });
  });

  it("lit l'état du joueur défenseur", () => {
    expect(parseStaticLine("~ can't attack unless defending player is poisoned.")).toEqual({ kind: "attackDefenderState", state: "poisoned" });
    expect(parseStaticLine("~ can't attack unless defending player is the monarch.")).toEqual({ kind: "attackDefenderState", state: "monarch" });
    expect(parseStaticLine("~ can't attack unless defending player has seven or more cards in their graveyard.")).toEqual({ kind: "attackDefenderState", state: "graveyard", min: 7 });
  });

  it("« sacrifice it unless you sacrifice two Mountains » est gérée", () => {
    const c = fakeCard("Rathi Dragon", { typeLine: "Creature — Dragon", oracleText: "Flying\nWhen this creature enters, sacrifice it unless you sacrifice two Mountains.", manaCost: "{3}{R}{R}", power: "4", toughness: "4" });
    expect(cardSupport(c)).toEqual({ level: "full", unknown: [] });
  });

  it("Rivendell arrive engagé sans créature légendaire, dégagé avec", () => {
    for (const [legend, tapped] of [[false, true], [true, false]] as const) {
      let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
      let id: string;
      if (legend) {
        [g, id] = inHand(g, "p1", hero);
        g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      }
      [g, id] = inHand(g, "p1", rivendell, legend ? 1 : 0);
      g = act(g, "p1", { type: "playLand", cardId: id });
      expect(g.cards[g.players.p1!.zones.battlefield.at(-1)!]!.tapped, legend ? "avec" : "sans").toBe(tapped);
    }
  });
});
