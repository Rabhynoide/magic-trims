import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Journal de partie du 04/12 (#389) : ordre des lignes d'un terrain révélé, fin de partie.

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

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });
const gameTrail = fakeCard("Game Trail", {
  typeLine: "Land",
  oracleText: "As Game Trail enters, you may reveal a Mountain or Forest card from your hand. If you don't, Game Trail enters tapped.\n{T}: Add {R} or {G}.",
});

describe("Journal du 04/12 (#389)", () => {
  it("Game Trail : « joue Game Trail » précède « révèle Forest : Game Trail arrive dégagé »", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", gameTrail);
    [g] = inHand(g, "p1", forest, 1);
    const before = g.log.length;
    g = act(g, "p1", { type: "playLand", cardId: id, untap: true });
    expect(g.log.slice(before).map((e) => e.message)).toEqual(["Alice joue Game Trail.", "Alice révèle Forest : Game Trail arrive dégagé."]);
    expect(g.cards[id]!.tapped).toBe(false);
  });

  it("après « gagne la partie », plus rien n'est écrit dans le journal", () => {
    let g = toMain(newTestGame(2));
    g = act(g, "p2", { type: "concede" });
    expect(g.log.at(-1)!.message).toBe("Alice gagne la partie.");
    const seq = g.log.at(-1)!.seq;
    // 104.1 : la partie est finie, le moteur refuse toute action et le journal ne bouge plus.
    const r = applyAction(g, { actorId: "p1", action: { type: "nextStep" } });
    expect(r).toEqual({ ok: false, error: "La partie est terminée." });
    expect(g.log.at(-1)!.seq).toBe(seq);
  });
});
