import { describe, expect, it } from "vitest";
import { playBotGame, replayGame, type SimDeck } from "../src/simulation.js";
import type { ResolvedDeck } from "../src/deck/resolve.js";
import type { CardData } from "../src/types.js";
import { fakeCard } from "./helpers.js";
import kotori from "./kotori-oracle.json" with { type: "json" };
import elven from "./elven-oracle.json" with { type: "json" };
import ashling from "./ashling-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

const LANDS: [string, string][] = [["Plains", "W"], ["Island", "U"], ["Swamp", "B"], ["Mountain", "R"], ["Forest", "G"]];

/** Un deck de 100 cartes : les cartes réelles du fichier (jusqu'à 60 sorts), complétées par des terrains de base. */
function deckOf(name: string, cards: OracleCard[]): SimDeck {
  const [first, ...rest] = cards;
  const card = (c: OracleCard): CardData =>
    fakeCard(c.name, {
      typeLine: c.typeLine,
      oracleText: c.oracleText ?? "",
      manaCost: c.manaCost ?? "",
      ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
      ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    });
  const spells = rest.filter((c) => !/Land/.test(c.typeLine)).slice(0, 60);
  const lands = 99 - spells.length;
  return {
    name,
    deck: {
      commanders: [card(first!)],
      cards: [
        ...spells.map((c) => ({ card: card(c), quantity: 1 })),
        ...LANDS.map(([n, c], i) => ({
          card: fakeCard(`${n} ${name}`, { typeLine: `Basic Land — ${n}`, oracleText: `({T}: Add {${c}}.)`, manaCost: "", manaValue: 0 }),
          quantity: Math.floor(lands / 5) + (i < lands % 5 ? 1 : 0),
        })),
      ] satisfies ResolvedDeck["cards"],
    },
  };
}

const DECKS = [
  deckOf("Kotori", kotori as OracleCard[]),
  deckOf("Elven", elven as OracleCard[]),
  deckOf("Ashling", ashling as OracleCard[]),
];
// Pas de deck Jodah ici : il fait geler le moteur (évaluation des couches ; voir l'issue sur les gels).

describe("parties bot contre bot", () => {
  it("rejouer les actions enregistrées redonne la même partie", { timeout: 120_000 }, () => {
    const decks = [DECKS[0]!, DECKS[1]!];
    const game = playBotGame({ decks, seed: 11, maxActions: 120 });
    expect(game.result.actions).toBe(game.replay.length);
    const again = replayGame(decks, 11, game.replay);
    expect(again.version).toBe(game.state.version);
    expect(JSON.stringify(again.players)).toBe(JSON.stringify(game.state.players));
  });

  it("une série de 20 parties ne plante pas", { timeout: 240_000 }, () => {
    const crashes: string[] = [];
    let actions = 0;
    for (let i = 0; i < 20; i++) {
      const a = DECKS[i % 3]!;
      const b = DECKS[(i + 1 + (i % 2)) % 3]!;
      const { result } = playBotGame({ decks: [a, b], seed: 1000 + i, maxActions: 150, maxTurns: 40 });
      actions += result.actions;
      if (result.end === "plantage") crashes.push(`graine ${result.seed} : ${result.crash}`);
    }
    expect(crashes).toEqual([]);
    expect(actions).toBeGreaterThan(1000);
  });
});
