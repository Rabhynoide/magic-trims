import { describe, expect, it } from "vitest";
import { deckStats, formatDuration, playerStats, winRate, type GameSummary } from "../src/history.js";

const game = (winner: string, players: string[]): GameSummary => ({
  id: winner + players.join(),
  mode: "freeForAll",
  startedAt: 0,
  endedAt: 1,
  durationMs: 1,
  turns: 1,
  players: players.map((name) => ({ name, commanders: [], winner: name === winner })),
  winners: [winner],
});

describe("historique des parties", () => {
  it("écrit la durée d'une partie", () => {
    expect(formatDuration(10_000)).toBe("moins d'une minute");
    expect(formatDuration(42 * 60_000)).toBe("42 min");
    expect(formatDuration(65 * 60_000)).toBe("1 h 05");
  });

  it("compte parties et victoires par joueur", () => {
    const stats = playerStats([game("Rémi", ["Rémi", "Léa"]), game("Léa", ["Rémi", "Léa", "Zoé"]), game("Léa", ["Léa", "Zoé"])]);
    expect(stats).toEqual([
      { name: "Léa", games: 3, wins: 2, kills: 0, damage: 0 },
      { name: "Rémi", games: 2, wins: 1, kills: 0, damage: 0 },
      { name: "Zoé", games: 2, wins: 0, kills: 0, damage: 0 },
    ]);
  });

  it("ajoute éliminations et blessures du récapitulatif, et les stats par deck", () => {
    const a = game("Rémi", ["Rémi", "Léa"]);
    a.recap = { eliminations: [{ player: "Léa", by: "Rémi", source: "Lightning Bolt", reason: "points de vie" }], damage: [{ player: "Rémi", amount: 12 }] };
    a.players[0]!.commanders = ["Atraxa"];
    a.players[1]!.commanders = ["Korvold"];
    const b = game("Léa", ["Rémi", "Léa"]);
    b.players[0]!.commanders = ["Atraxa"];
    b.players[1]!.commanders = ["Korvold"];
    const stats = playerStats([a, b]);
    expect(stats.find((s) => s.name === "Rémi")).toMatchObject({ kills: 1, damage: 12, wins: 1 });
    expect(deckStats([a, b]).map((d) => [d.deck, d.games, d.wins])).toEqual([["Atraxa", 2, 1], ["Korvold", 2, 1]]);
    expect(winRate(1, 3)).toBe(33);
    expect(winRate(0, 0)).toBe(0);
  });
});
