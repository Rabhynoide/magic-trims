import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { chooseBotAction } from "../src/bot.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
}

function onBattlefield(g: GameState): [GameState, string] {
  const cmd = g.players.p1!.zones.command[0]!;
  return [act(g, "p1", { type: "moveCard", cardId: cmd, to: "battlefield", force: true }), cmd];
}

describe("Commandant : règles 903.8, 903.9, 903.10a", () => {
  it("903.9a : le propriétaire peut laisser son commandant au cimetière, sans qu'on le redemande", () => {
    let [g, cmd] = onBattlefield(newTestGame(2));
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "graveyard" });
    expect(refuse(g, "p1", { type: "passTurn" })).toMatch(/commandant/);
    g = act(g, "p1", { type: "commanderZone", cardId: cmd, accept: false });
    expect(g.cards[cmd]!.zone).toBe("graveyard");
    expect(g.commanderChoices).toBeUndefined();
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -1 });
    expect(g.commanderChoices).toBeUndefined();
  });

  it("903.9a : seul le propriétaire répond", () => {
    let [g, cmd] = onBattlefield(newTestGame(2));
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "exile" });
    expect(g.commanderChoices).toHaveLength(1);
    expect(refuse(g, "p2", { type: "commanderZone", cardId: cmd, accept: true })).toMatch(/propriétaire/);
  });

  it("903.9b : un commandant qui va en main peut aller en zone de commandement à la place", () => {
    let [g, cmd] = onBattlefield(newTestGame(2));
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "hand" });
    expect(g.commanderChoices).toHaveLength(1);
    const id = g.commanderChoices![0]!.cardId;
    g = act(g, "p1", { type: "commanderZone", cardId: id, accept: true });
    expect(g.cards[id]!.zone).toBe("command");
    expect(g.players.p1!.zones.hand).not.toContain(id);
  });

  it("903.9b : il peut aussi le laisser en bibliothèque", () => {
    let [g, cmd] = onBattlefield(newTestGame(2));
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "library" });
    const id = g.commanderChoices![0]!.cardId;
    g = act(g, "p1", { type: "commanderZone", cardId: id, accept: false });
    expect(g.cards[id]!.zone).toBe("library");
    expect(g.players.p1!.zones.library).toContain(id);
  });

  it("le bot remet toujours son commandant dans la zone de commandement", () => {
    let [g, cmd] = onBattlefield(newTestGame(2));
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "graveyard" });
    expect(chooseBotAction(g, "p1")).toEqual({ type: "commanderZone", cardId: cmd, accept: true });
  });

  it("903.8 : la taxe ne compte que les lancements, pas une arrivée directe sur le champ de bataille", () => {
    let [g, cmd] = onBattlefield(newTestGame(2));
    expect(g.players.p1!.commanderCasts[cmd] ?? 0).toBe(0);
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "graveyard" });
    g = act(g, "p1", { type: "commanderZone", cardId: cmd, accept: true });
    g = act(g, "p1", { type: "moveCard", cardId: cmd, to: "stack", force: true });
    expect(g.players.p1!.commanderCasts[cmd]).toBe(1);
  });
});
