import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const ANGEL = fakeCard("Ange", {
  typeLine: "Creature — Angel",
  power: "4",
  toughness: "4",
  oracleText:
    "Flying\nAt the beginning of combat on your turn, you may pay {E}{E}. When you do, choose one —\n• This creature gains vigilance and lifelink until end of turn.\n• Other creatures you control get +1/+1 until end of turn.",
});

describe("700.2b : modes d'une capacité déclenchée choisis en la mettant sur la pile", () => {
  it("capacité réflexe modale (Voltstorm Angel, 603.12) : les modes avant toute priorité", () => {
    expect(cardSupport(ANGEL).level).toBe("full");
    let g = newTestGame(2);
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...ANGEL, id: g.cards[id]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g.players.p1!.counters.energy = 2;
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    const paying = () => g.stack.map((s) => g.cards[s]!).find((c) => c.cardChoice?.confirm);
    for (let i = 0; i < 5 && !paying(); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const pay = paying()!;
    g = act(g, "p1", { type: "chooseCards", cardId: pay.instanceId, cardIds: pay.cardChoice!.options });
    const reflex = g.stack.map((s) => g.cards[s]!).find((c) => c.ability?.reflexive);
    expect(reflex).toBeDefined();
    expect(reflex!.modes).toEqual({ atStack: true });
    expect(g.players.p1!.counters.energy ?? 0).toBe(0);
    // Personne ne reçoit la priorité avant le choix des modes.
    expect(applyAction(g, { actorId: "p1", action: { type: "passPriority" } }).ok).toBe(false);
    g = act(g, "p1", { type: "chooseModes", cardId: reflex!.instanceId, modes: [0] });
    expect(g.cards[reflex!.instanceId]!.zone).toBe("stack");
    for (let i = 0; i < 10 && g.stack.length > 0 && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(hasKeyword(g, g.cards[id]!, "lifelink")).toBe(true);
  });
});
