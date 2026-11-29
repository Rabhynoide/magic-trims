import { describe, expect, it } from "vitest";
import { formatDuration, playerStats, type GameSummary } from "../src/history.js";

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
      { name: "Léa", games: 3, wins: 2 },
      { name: "Rémi", games: 2, wins: 1 },
      { name: "Zoé", games: 2, wins: 0 },
    ]);
  });
});
