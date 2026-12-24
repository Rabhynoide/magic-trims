import { describe, expect, it } from "vitest";
import { hasKeyword } from "../src/combat.js";
import { isActivePlayer } from "../src/modes.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, pending, put, resolveAll, toMain } from "./argentum-helpers.js";

describe("Écarts multijoueur", () => {
  it("Desecration Demon (608.2d) : deux adversaires sacrifient, le Démon ne reçoit qu'un marqueur", () => {
    const demon = fakeCard("Desecration Demon", {
      typeLine: "Creature — Demon", power: "6", toughness: "6", keywords: ["Flying"],
      oracleText: "Flying\nAt the beginning of each combat, any opponent may sacrifice a creature of their choice. If a player does, tap this creature and put a +1/+1 counter on it.",
    });
    let g = toMain(newTestGame(3));
    let id: string, a: string, b: string;
    [g, id] = put(g, "p1", demon);
    [g, a] = put(g, "p2", creature("A", 1, 1));
    [g, b] = put(g, "p3", creature("B", 1, 1));
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    for (let i = 0; i < 3 && g.replacementChoice; i++) {
      const c = g.replacementChoice;
      g = resolveAll(act(g, c.playerId, { type: "chooseReplacement", optionId: c.playerId === "p2" ? a : b }));
    }
    expect(pending(g)).toBeUndefined();
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[id]!.tapped).toBe(true);
  });

  it("805 : en tour d'équipe partagé, le tour d'un coéquipier est « ton tour »", () => {
    let g = toMain(newTestGame(4));
    g = structuredClone(g);
    g.settings.sharedTurns = true;
    g.teams = [["p1", "p2"], ["p3", "p4"]];
    expect(isActivePlayer(g, "p2")).toBe(true);
    expect(isActivePlayer(g, "p3")).toBe(false);
    // « During your turn » : la statique du coéquipier s'applique pendant le tour de p1.
    let id: string;
    [g, id] = put(g, "p2", fakeCard("Sentinelle", { typeLine: "Creature — Soldier", power: "1", toughness: "1", oracleText: "During your turn, this creature has first strike." }));
    expect(hasKeyword(g, g.cards[id]!, "First strike")).toBe(true);
  });

  it("509.1 Tide of War : deux défenseurs bloquent, la capacité ne se déclenche qu'une fois, avec tous les bloqueurs", () => {
    const tide = fakeCard("Tide of War", { typeLine: "Enchantment", oracleText: "Whenever one or more creatures block, flip a coin. If you win the flip, each blocking creature is sacrificed by its controller. If you lose the flip, each blocked creature is sacrificed by its controller." });
    let g = toMain(newTestGame(3));
    let a: string, b: string, x: string, y: string;
    [g] = put(g, "p1", tide);
    [g, a] = put(g, "p1", creature("A", 2, 2), 1);
    [g, b] = put(g, "p1", creature("B", 2, 2), 1);
    [g, x] = put(g, "p2", creature("X", 3, 3));
    [g, y] = put(g, "p3", creature("Y", 3, 3));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p3" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: x, attackerId: a }] });
    expect(g.stack).toHaveLength(0);
    g = act(g, "p3", { type: "declareBlockers", blocks: [{ cardId: y, attackerId: b }] });
    expect(g.stack).toHaveLength(1);
    g = resolveAll(g);
    const morts = [a, b, x, y].filter((id) => g.cards[id]!.zone === "graveyard");
    expect([morts.join(), [x, y].join()]).toContain(morts.join());
    expect(morts).toHaveLength(2);
  });
});
