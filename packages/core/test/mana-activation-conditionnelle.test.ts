import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, toMain } from "./argentum-helpers.js";
import { cardSupport } from "../src/effects.js";

// #389 : « Activate only if you control a Swamp » (602.5b) sur une capacité de mana, lue par motif Oracle.
const TAINTED = "{T}: Add {C}.\n{T}: Add {U} or {B}. Activate only if you control a Swamp.";
const tainted = () => fakeCard("Tainted Isle", { typeLine: "Land", oracleText: TAINTED });

describe("capacité de mana conditionnelle (famille Tainted, #389)", () => {
  it("sans Marais : seul {C} est possible, {U} / {B} refusés", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", tainted());
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    expect(g.players["p1"]!.manaPool.C).toBe(1);
    expect((g.players["p1"]!.manaPool.U ?? 0) + (g.players["p1"]!.manaPool.B ?? 0)).toBe(0);
  });

  it("avec un Marais : {U} ou {B} possibles", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", tainted());
    [g] = put(g, "p1", fakeCard("Swamp", { typeLine: "Basic Land — Swamp", oracleText: "({T}: Add {B}.)" }), 1);
    g = act(g, "p1", { type: "tapForMana", cardId: id, choice: 1 });
    expect((g.players["p1"]!.manaPool.U ?? 0) + (g.players["p1"]!.manaPool.B ?? 0)).toBe(1);
  });

  it("la carte reste gérée (full)", () => {
    expect(cardSupport(tainted()).level).toBe("full");
  });
});
