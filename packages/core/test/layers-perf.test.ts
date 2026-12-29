import { describe, expect, it } from "vitest";
import { characteristics, characteristicsBeforePT, withLayerScope, withReadOnlyLayers } from "../src/layers.js";
import { canBlock, creatureStats, hasKeyword } from "../src/combat.js";
import { viewFor } from "../src/view.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./jodah-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

/** Les permanents du deck Jodah (texte Oracle exact), sans les terrains de base. */
const permanents: CardData[] = (deck as OracleCard[])
  .filter((c) => /Creature|Artifact|Enchantment/.test(c.typeLine))
  .map((c) => fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) }));

/** Partie à 5 avec 12 permanents par joueur (60 au total, dont un sixième du deck Jodah), posés directement sur le champ de bataille. */
function bigGame(): GameState {
  const g = newTestGame(5, 7);
  let n = 0;
  for (const pid of g.turnOrder) {
    const p = g.players[pid]!;
    for (let i = 0; i < 12; i++) {
      const id = p.zones.library.shift()!;
      const card = g.cards[id]!;
      n++;
      // Un sixième des cartes du deck Jodah (créatures, artefacts, enchantements), le reste en terrains et créatures vanille.
      if (i % 6 === 0) g.cardData[card.cardId] = { ...permanents[(n / 6 | 0) % permanents.length]!, id: card.cardId };
      card.zone = "battlefield";
      card.controllerId = pid;
      card.timestamp = n;
      p.zones.battlefield.push(id);
    }
  }
  return g;
}

describe("Couches : coût d'une vue (60 permanents, 5 joueurs)", () => {
  const g = bigGame();
  const ids = Object.keys(g.cards).filter((id) => g.cards[id]!.zone === "battlefield");
  /** Un permanent sur trois : le calcul sans portée partagée est précisément ce qui coûtait cher. */
  const sample = ids.filter((_, i) => i % 3 === 0);

  it("le résultat ne change pas avec ou sans portée partagée", { timeout: 120_000 }, () => {
    expect(ids).toHaveLength(60);
    const plain = sample.map((id) => [characteristics(g, g.cards[id]!), creatureStats(g, g.cards[id]!)]);
    const scoped = withLayerScope(g, () => sample.map((id) => [characteristics(g, g.cards[id]!), creatureStats(g, g.cards[id]!)]));
    expect(scoped).toEqual(plain);
    const viewsShared = withLayerScope(g, () => g.turnOrder.map((p) => viewFor(g, p)));
    expect(viewsShared).toEqual(g.turnOrder.map((p) => viewFor(g, p)));
  });

  it("lecture seule (#469) : mêmes résultats qu'un appel isolé, objet par objet, et la partie n'est pas modifiée", { timeout: 120_000 }, () => {
    const all = (): unknown[] => sample.flatMap((id) => {
      const c = g.cards[id]!;
      return [characteristics(g, c), characteristicsBeforePT(g, c), creatureStats(g, c), hasKeyword(g, c, "Flying"), canBlock(g, c)];
    });
    const before = JSON.stringify(g);
    const plain = all();
    const cached = withReadOnlyLayers(g, () => [all(), all()]);
    expect(cached[0]).toEqual(plain);
    expect(cached[1]).toEqual(plain);
    expect(JSON.stringify(g)).toBe(before);
  });

  it("mesure : les vues des 5 joueurs dans une portée partagée", () => {
    const time = (fn: () => void) => {
      const t = performance.now();
      fn();
      return performance.now() - t;
    };
    // Le plus rapide de plusieurs essais alternés : un seul essai de 30 ms dépend d'un ramasse-miettes ou d'une machine de CI chargée.
    let alone = Infinity;
    let shared = Infinity;
    for (let i = 0; i < 7; i++) {
      alone = Math.min(alone, time(() => g.turnOrder.forEach((p) => viewFor(g, p))));
      shared = Math.min(shared, time(() => withLayerScope(g, () => g.turnOrder.forEach((p) => viewFor(g, p)))));
    }
    console.log(`viewFor ×5 joueurs, 60 permanents : ${alone.toFixed(0)} ms (une portée par vue), ${shared.toFixed(0)} ms (portée partagée)`);
    // Avant l'optimisation, ce cas prenait plus de 40 s ; on garde une marge très large pour ne pas dépendre de la machine.
    expect(shared).toBeLessThan(10_000);
    expect(shared).toBeLessThanOrEqual(alone * 1.5);
  });
});
