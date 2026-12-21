import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { evaluateLayers, type LayerEffect } from "../src/layer-engine.js";
import { characteristics, withLayerScope, withReadOnlyLayers } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

/** It That Heralds the End (texte Oracle exact) : seigneur incolore « Other colorless creatures you control get +1/+1 ». */
const herald: CardData = fakeCard("It That Heralds the End", {
  manaCost: "{1}{C}",
  manaValue: 2,
  typeLine: "Creature — Eldrazi Drone",
  oracleText: "Colorless spells you cast with mana value 7 or greater cost {1} less to cast.\nOther colorless creatures you control get +1/+1.",
  power: "2",
  toughness: "2",
});
/** Un jeton Eldrazi Rejeton incolore 0/1. */
const spawn: CardData = fakeCard("Eldrazi Spawn", { manaCost: "", manaValue: 0, typeLine: "Token Creature — Eldrazi Spawn", power: "0", toughness: "1" });

/** Un joueur avec `lords` seigneurs et `tokens` jetons, posés directement sur le champ de bataille. */
function boardWith(lords: number, tokens: number): GameState {
  const g = newTestGame(2, 7);
  const pid = g.turnOrder[0]!;
  const p = g.players[pid]!;
  let n = 0;
  const template = g.cards[p.zones.library[0]!]!;
  g.cardData[herald.id] = herald;
  g.cardData[spawn.id] = spawn;
  const put = (data: CardData) => {
    const id = `seigneurs-${++n}`;
    g.cards[id] = { ...template, instanceId: id, cardId: data.id, zone: "battlefield", controllerId: pid, ownerId: pid, timestamp: n, isToken: data === spawn, counters: {} };
    p.zones.battlefield.push(id);
  };
  for (let i = 0; i < lords; i++) put(herald);
  for (let i = 0; i < tokens; i++) put(spawn);
  return g;
}

describe("Couches : seigneurs incolores et cent jetons (#848)", () => {
  it("chaque jeton reçoit +1/+1 de chaque seigneur, chaque seigneur celui des autres, et vite", { timeout: 60_000 }, () => {
    const g = boardWith(15, 100);
    const field = g.players[g.turnOrder[0]!]!.zones.battlefield.map((id) => g.cards[id]!);
    const t = performance.now();
    const stats = withReadOnlyLayers(g, () => field.map((c) => creatureStats(g, c)));
    const ms = performance.now() - t;
    expect(stats.slice(0, 15).every((s) => s.power === 16 && s.toughness === 16)).toBe(true);
    expect(stats.slice(15).every((s) => s.power === 15 && s.toughness === 16)).toBe(true);
    // Mêmes résultats dans une portée partagée qu'en lecture seule.
    expect(withLayerScope(g, () => field.map((c) => creatureStats(g, c)))).toEqual(stats);
    expect(characteristics(g, field[20]!).power).toBe(15);
    console.log(`115 créatures, 15 seigneurs : ${ms.toFixed(0)} ms`);
    // Avant #848, plusieurs secondes ; marge large pour ne pas dépendre de la machine.
    expect(ms).toBeLessThan(5_000);
  });

  it("moteur générique : l'objet suivi seul (couche 7 sans lecture de la force) donne le même résultat que le monde entier", () => {
    interface O { colorless: boolean; power: number; toughness: number }
    const w = new Map<string, O>([
      ["a", { colorless: true, power: 0, toughness: 1 }],
      ["b", { colorless: true, power: 2, toughness: 2 }],
      ["c", { colorless: false, power: 3, toughness: 3 }],
    ]);
    const lord = (id: string, ts: number): LayerEffect<O> => ({
      id, layer: "7c", timestamp: ts,
      affects: (m) => [...m].filter(([k, o]) => k !== id && o.colorless).map(([k]) => k),
      affectsOne: (m, k) => k !== id && !!m.get(k)?.colorless,
      apply: (o) => ({ ...o, power: o.power + 1, toughness: o.toughness + 1 }),
    });
    const set = (ts: number): LayerEffect<O> => ({ id: `set${ts}`, layer: "7b", timestamp: ts, affects: () => ["a"], apply: (o) => ({ ...o, power: 4, toughness: 4 }) });
    const swap: LayerEffect<O> = { id: "swap", layer: "7d", timestamp: 1, affects: () => ["a", "c"], apply: (o) => ({ ...o, power: o.toughness, toughness: o.power }) };
    const effects = [lord("b", 5), set(9), lord("c", 2), swap, { ...lord("x", 7), layer: "7c" as const }];
    const full = evaluateLayers(w, effects);
    for (const id of ["a", "b", "c"]) expect(evaluateLayers(w, effects, { id, ptOnly: () => true }).get(id)).toEqual(full.get(id));
  });
});
