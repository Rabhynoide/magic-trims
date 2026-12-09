import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import { chooseBotAction } from "../src/bot.js";
import { timeoutAction } from "../src/clock.js";
import type { GameAction } from "../src/actions.js";
import type { GameState } from "../src/types.js";
import { endTurn, newTestGame } from "./helpers.js";

// 608.2g : « cast it without paying its mana cost » se fait pendant la résolution de la capacité (cascade 702.85, suspension 702.62).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

/** Une partie où p1 a un faux « lancer gratuit » en attente sur une carte exilée (construit comme le fait la suspension). */
function pending(): { g: GameState; id: string } {
  const g = newTestGame(2);
  const id = g.players.p1!.zones.library[0]!;
  const card = g.cards[id]!;
  g.players.p1!.zones.library.shift();
  card.zone = "exile";
  g.players.p1!.zones.exile.push(id);
  card.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: "cascade" };
  g.pendingCast = { cardId: id, playerId: "p1", declined: "bottom" };
  return { g, id };
}

describe("Lancer gratuit pendant la résolution (608.2g)", () => {
  it("bloque les autres actions tant que le joueur n'a ni lancé ni renoncé", () => {
    const { g } = pending();
    expect(refuse(g, "p1", { type: "passPriority" })).toMatch(/lancer gratuit/);
    expect(refuse(g, "p2", { type: "passPriority" })).toMatch(/lancer gratuit/);
  });

  it("seul le joueur concerné peut renoncer ; la carte va dessous (cascade)", () => {
    const { g, id } = pending();
    expect(refuse(g, "p2", { type: "declineCast", cardId: id })).toMatch(/Seul/);
    const after = act(g, "p1", { type: "declineCast", cardId: id });
    expect(after.pendingCast).toBeUndefined();
    expect(after.players.p1!.zones.exile).toHaveLength(0);
  });

  it("le bot lance le sort ; le chrono renonce", () => {
    const { g, id } = pending();
    // Le bot simple lance le sort proposé (il y renonçait toujours, même quand il pouvait le lancer).
    expect(chooseBotAction(g, "p1")).toMatchObject({ type: "castSpell", cardId: id });
    expect(timeoutAction(g, "p1")).toEqual({ type: "declineCast", cardId: id });
    expect(timeoutAction(g, "p2")).toBeNull();
  });

  it("un joueur qui a perdu la carte de vue ne bloque pas la partie : abandon du joueur", () => {
    const { g } = pending();
    const after = act(g, "p1", { type: "concede" });
    expect(after.pendingCast).toBeUndefined();
    void endTurn;
  });
});

describe("Rebond (702.88a)", () => {
  it("renoncer laisse la carte exilée pour toujours", () => {
    let g = newTestGame(2);
    const id = g.players.p1!.zones.library[0]!;
    g.players.p1!.zones.library.shift();
    g.cards[id]!.zone = "exile";
    g.players.p1!.zones.exile.push(id);
    g.cards[id]!.rebound = "p1";
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.pendingCast).toMatchObject({ cardId: id, declined: "stay" });
    g = act(g, "p1", { type: "declineCast", cardId: id });
    expect(g.cards[id]!.zone).toBe("exile");
    expect(g.cards[id]!.castPermission).toBeUndefined();
    expect(g.pendingCast).toBeUndefined();
  });
});
