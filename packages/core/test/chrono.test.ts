import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import { isValidTurnTimer, playersOnClock, timeoutAction } from "../src/clock.js";
import type { GameAction } from "../src/actions.js";
import type { GameState } from "../src/types.js";
import { newTestGame, openingTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const human = () => false;

describe("Chrono de réflexion", () => {
  it("accepte 0 (désactivé) ou 10 à 600 secondes", () => {
    for (const ok of [0, 10, 30, 600]) expect(isValidTurnTimer(ok)).toBe(true);
    for (const bad of [-1, 5, 601, 12.5, "30", null, undefined]) expect(isValidTurnTimer(bad)).toBe(false);
  });

  it("attend tous ceux qui n'ont pas gardé leur main, et la fait garder", () => {
    const g = openingTestGame(3);
    expect(playersOnClock(g, human)).toEqual(g.turnOrder);
    expect(timeoutAction(g, g.turnOrder[0]!)).toEqual({ type: "keepHand" });
    const kept = act(g, g.turnOrder[0]!, { type: "keepHand" });
    expect(timeoutAction(kept, g.turnOrder[0]!)).toBeNull();
  });

  it("ne compte pas les bots", () => {
    const g = openingTestGame(3);
    expect(playersOnClock(g, (id) => id === g.turnOrder[1])).toEqual([g.turnOrder[0], g.turnOrder[2]]);
  });

  it("n'attend que le joueur actif quand la pile est vide", () => {
    const g = newTestGame(3);
    expect(playersOnClock(g, human)).toEqual([g.turn.activePlayerId]);
    expect(timeoutAction(g, g.turn.activePlayerId)).toEqual({ type: "passTurn" });
  });

  it("fait passer la priorité à celui qui la tient", () => {
    let g = newTestGame(3, 42, true);
    const active = g.turn.activePlayerId;
    g = act(g, active, { type: "passTurn" });
    expect(g.priority).not.toBeNull();
    const holder = g.priority!.playerId;
    expect(playersOnClock(g, human)).toEqual([holder]);
    expect(timeoutAction(g, holder)).toEqual({ type: "passPriority" });
    // Les autres n'ont rien à faire : on ne devine pas leur main.
    expect(timeoutAction(g, active)).toBeNull();
  });

  it("n'attend plus un joueur qui a abandonné", () => {
    let g = newTestGame(3);
    const active = g.turn.activePlayerId;
    g = structuredClone(g);
    g.players[active]!.hasConceded = true;
    expect(timeoutAction(g, active)).toBeNull();
  });
});
