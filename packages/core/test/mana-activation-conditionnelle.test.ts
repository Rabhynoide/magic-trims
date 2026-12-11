import { describe, expect, it } from "vitest";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, toMain } from "./argentum-helpers.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";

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

// 702.179f : « Max speed — {T}: Add {C}{C}. » : capacité de mana seulement à la vitesse 4.
const racer = () => fakeCard("Speed Racer Test", { typeLine: "Artifact", manaCost: "{2}", oracleText: "Start your engines! (If you have no speed, it starts at 1. It increases once on each of your turns when an opponent loses life. Max speed is 4.)\nMax speed — {T}: Add {C}{C}." });

describe("capacité de mana à la vitesse maximale (702.179f)", () => {
  it("la carte est gérée (full)", () => {
    expect(cardSupport(racer()).level).toBe("full");
  });

  it("vitesse 1 : pas de mana ; vitesse 4 : {C}{C}", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", racer());
    expect(applyAction(g, { actorId: "p1", action: { type: "tapForMana", cardId: id } }).ok).toBe(false);
    g = structuredClone(g);
    g.players.p1!.speed = 4;
    g = act(g, "p1", { type: "tapForMana", cardId: id });
    expect(g.players["p1"]!.manaPool.C).toBe(2);
  });
});

