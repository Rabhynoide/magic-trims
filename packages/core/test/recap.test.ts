import { describe, expect, it } from "vitest";
import { buildRecap } from "../src/recap.js";
import { dealDamage } from "../src/reducer-degats.js";
import { newTestGame } from "./helpers.js";

const source = (controllerId: string) => ({ controllerId, spell: true, combat: false, colors: [] });

describe("récapitulatif de fin de partie", () => {
  it("compte les blessures par joueur, par carte et le plus gros tour", () => {
    const g = newTestGame(3);
    const [a, b, c] = g.turnOrder as [string, string, string];
    dealDamage(g, "Lightning Bolt", { kind: "player", id: b }, 3, source(a));
    dealDamage(g, "Fireball", { kind: "player", id: c }, 5, source(a));
    dealDamage(g, "Shock", { kind: "player", id: a }, 2, source(b));
    expect(g.recap?.damage).toEqual({ [a]: 8, [b]: 2 });
    expect(g.recap?.best).toEqual({ playerId: a, turn: g.turn.number, amount: 8 });
    g.players[c]!.life = 0;
    const recap = buildRecap(g, { [c]: "points de vie", [b]: "abandon" })!;
    expect(recap.mvp).toEqual({ card: "Fireball", player: g.players[a]!.name, amount: 5 });
    expect(recap.damage[0]).toEqual({ player: g.players[a]!.name, amount: 8 });
    expect(recap.biggestTurn?.amount).toBe(8);
    const killed = recap.eliminations.find((e) => e.player === g.players[c]!.name)!;
    expect(killed).toMatchObject({ by: g.players[a]!.name, source: "Fireball" });
    // Un abandon n'a pas d'auteur.
    expect(recap.eliminations.find((e) => e.player === g.players[b]!.name)!.by).toBeUndefined();
  });

  it("repart de zéro à chaque tour pour le plus gros tour", () => {
    const g = newTestGame(2);
    const [a, b] = g.turnOrder as [string, string];
    dealDamage(g, "Bolt", { kind: "player", id: b }, 3, source(a));
    g.turn.number += 1;
    dealDamage(g, "Bolt", { kind: "player", id: b }, 2, source(a));
    expect(g.recap?.best).toEqual({ playerId: a, turn: 1 === g.turn.number ? 1 : g.turn.number - 1, amount: 3 });
    expect(g.recap?.damage[a]).toBe(5);
  });

  it("ne dit rien d'une partie sans blessure ni élimination", () => {
    expect(buildRecap(newTestGame(2), {})).toBeNull();
  });
});
