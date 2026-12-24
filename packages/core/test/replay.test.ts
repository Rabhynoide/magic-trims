import { describe, expect, it } from "vitest";
import { playBotGame, type SimDeck } from "../src/simulation.js";
import { createGame } from "../src/setup.js";
import { GameReplay, replaySource } from "../src/replay.js";
import { ENGINE_VERSION } from "../src/engine-version.js";
import type { GameLogFile } from "../src/history.js";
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

/** Un journal de partie comme celui de l'hôte : état de départ, actions acceptées (et un refus, à ignorer). */
function journal(seed: number, maxActions: number): { log: GameLogFile; final: ReturnType<typeof playBotGame>["state"] } {
  const decks = [DECKS[0]!, DECKS[1]!];
  const game = playBotGame({ decks, seed, maxActions });
  const start = createGame({ id: `sim-${seed}`, seed, players: decks.map((d, i) => ({ id: `p${i + 1}`, name: d.name, deck: d.deck, priorityStops: [], autoMana: true })) });
  const actions = game.replay.map((a, i) => ({ t: i, version: i, actorId: a.actorId, action: a.action }));
  actions.splice(3, 0, { t: 3, version: 3, actorId: "p1", action: { type: "keepHand" }, refused: "refusée" } as never);
  const log = { format: 1, gameId: "x", players: [], summary: {} as never, config: {}, seed, actions, log: [], start: { engine: ENGINE_VERSION, state: start } } as GameLogFile;
  return { log, final: game.state };
}

describe("revoir une partie (replay)", () => {
  it("rejoue le journal jusqu'à l'état final et revient en arrière", { timeout: 120_000 }, () => {
    const { log, final } = journal(7, 160);
    const source = replaySource(log);
    if ("error" in source) throw new Error(source.error);
    expect(source.actions.length).toBe(log.actions.length - 1);
    const replay = new GameReplay(source);
    while (!replay.prepare(1000));
    expect(replay.stopped).toBeNull();
    expect(replay.ready).toBe(replay.total);
    expect(replay.otherEngine).toBe(false);
    expect(JSON.stringify(replay.stateAt(replay.total).players)).toBe(JSON.stringify(final.players));
    // Retour en arrière puis en avant : mêmes états.
    const middle = JSON.stringify(replay.stateAt(97).players);
    expect(replay.stateAt(0).turn.number).toBe(1);
    expect(JSON.stringify(replay.stateAt(97).players)).toBe(middle);
    // Navigation : étapes visibles et tours.
    const next = replay.nextVisible(0);
    expect(next).toBeGreaterThan(0);
    expect(replay.logLengths[next]).toBeGreaterThan(replay.logLengths[next - 1]!);
    expect(replay.previousVisible(next)).toBeLessThan(next);
    const t2 = replay.nextTurn(0);
    expect(replay.turns[t2]).toBeGreaterThan(replay.turns[0]!);
    expect(replay.previousTurn(t2)).toBe(0);
    expect(replay.previousTurn(t2 + 1)).toBe(t2);
  });

  it("s'arrête à la première action que le moteur refuse", () => {
    const { log } = journal(8, 40);
    log.actions.splice(10, 0, { t: 0, version: 0, actorId: "p2", action: { type: "keepHand" } });
    const source = replaySource(log);
    if ("error" in source) throw new Error(source.error);
    const replay = new GameReplay(source);
    while (!replay.prepare(1000));
    expect(replay.stopped?.at).toBe(9);
    expect(replay.ready).toBe(9);
  });

  it("refuse un journal sans état de départ ou aux actions raccourcies", () => {
    const { log } = journal(9, 5);
    const { start: _s, ...sans } = log;
    expect(replaySource(sans as GameLogFile)).toHaveProperty("error");
    expect(replaySource({ ...log, truncated: ["actions (seules les 100 dernières sont gardées)"] })).toHaveProperty("error");
    expect(replaySource({} as GameLogFile)).toHaveProperty("error");
  });
});
