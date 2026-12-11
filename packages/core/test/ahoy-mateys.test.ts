import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { advanceUntil, newTestGame } from "./helpers.js";
import { attackWith, put, real, settle, toDamageTrigger, toMain, treasures } from "./ahoy-aide.js";

// Deck Ahoy Mateys : « one or more Pirates you control deal damage… » (filtre par sous-type de créature).

describe("Pirates qui blessent : Malcolm, Francisco, Skeleton Crew", () => {
  it("Malcolm : un Trésor par adversaire blessé par des Pirates, une seule fois pour deux Pirates", () => {
    let g = toMain(newTestGame(2));
    let malcolm: string, a: string, b: string;
    [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator"));
    [g, a] = put(g, "p1", real("Skeleton Crew"), 1);
    [g, b] = put(g, "p1", real("Skeleton Crew", { name: "Autre Pirate" }), 2);
    g = attackWith(g, "p1", [malcolm, a, b], "p2");
    g = settle(toDamageTrigger(g));
    expect(treasures(g)).toBe(1);
  });
  it("Malcolm : une créature qui n'est pas un Pirate ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    let malcolm: string, ours: string;
    [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator", { power: "0", toughness: "3" }));
    [g, ours] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear" }), 1);
    g = attackWith(g, "p1", [ours], "p2");
    g = settle(advanceUntil(g, (s) => s.turn.step === "endCombat"));
    expect(g.players.p2!.life).toBeLessThan(40);
    expect(treasures(g)).toBe(0);
    expect(malcolm).toBeTruthy();
  });
});
