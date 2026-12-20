import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { costReductions, parseStaticCondition, parseStaticLine, staticConditionHolds } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Réductions de coût et lancement gratuit (#53) : « cost {N} less for each … » sur les sorts d'un type, sorts qui ciblent la créature,
// conditions (moitié des points de vie de départ, créature qui t'attaque), réduction variable d'une capacité activée, sort gratuit d'un type.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte des préconstruits, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

describe("Réductions de coût : lecture", () => {
  for (const name of [
    "Hamza, Guardian of Arashin", "Ezzaroot Channeler", "Eris, Roar of the Storm", "Cavern-Hoard Dragon", "Sentry Bot", "Avatar of Woe", "Exploding Barrel",
    "Pteramander", "Tamiyo's Logbook", "Pursued Whale", "Elderwood Scion", "Syr Elenora, the Discerning", "Game Over", "Maelstrom Archangel", "Surtland Elementalist",
  ]) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("« cost {N} less to cast for each … » sur un type de sorts", () => {
    expect(parseStaticLine("Creature spells you cast cost {1} less to cast for each creature you control with a +1/+1 counter on it.")).toMatchObject({
      kind: "costReduction", amount: 1, types: ["creature"], per: { kind: "permanents", filter: { withCounter: "+1/+1" } },
    });
  });

  it("les nouvelles conditions", () => {
    expect(parseStaticCondition("a player's life total is less than or equal to half their starting life total")).toMatchObject({ kind: "any" });
    expect(parseStaticCondition("a creature is attacking you")).toMatchObject({ kind: "count", count: { kind: "attackingYou" }, min: 1 });
  });
});

describe("Réductions de coût : en partie", () => {
  it("Hamza : les sorts de créature coûtent {1} de moins par créature avec un marqueur +1/+1", () => {
    let g = newTestGame(2);
    let a: string, b: string;
    [g, a] = put(g, "p1", real("Hamza, Guardian of Arashin", { power: "5", toughness: "5" }));
    [g, b] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    const creature = { typeLine: "Creature — Elf", colors: ["G"] };
    expect(costReductions(g, "p1", creature).generic).toBe(0);
    g.cards[a]!.counters = { "+1/+1": 1 };
    g.cards[b]!.counters = { "+1/+1": 2 };
    expect(costReductions(g, "p1", creature).generic).toBe(2);
    expect(costReductions(g, "p1", { typeLine: "Instant", colors: ["G"] }).generic).toBe(0);
    expect(costReductions(g, "p2", creature).generic).toBe(0);
  });

  it("Elderwood Scion : {2} de moins seulement pour un sort qui le cible", () => {
    let g = newTestGame(2);
    let s: string;
    [g, s] = put(g, "p1", real("Elderwood Scion", { power: "4", toughness: "4" }));
    const aura = { typeLine: "Enchantment — Aura", colors: ["W"] };
    expect(costReductions(g, "p1", aura).generic).toBe(0);
    expect(costReductions(g, "p1", { ...aura, targets: [{ kind: "card", id: s }] }).generic).toBe(2);
  });

  it("Game Over : la condition tient dès qu'un joueur est à la moitié de sa vie de départ ou moins", () => {
    let g = newTestGame(2);
    let s: string;
    [g, s] = put(g, "p1", fakeCard("Source", { typeLine: "Artifact" }));
    const cond = parseStaticCondition("a player's life total is less than or equal to half their starting life total")!;
    expect(staticConditionHolds(g, cond, g.cards[s]!)).toBe(false);
    g.players.p2!.life = Math.floor(g.players.p2!.life / 2);
    expect(staticConditionHolds(g, cond, g.cards[s]!)).toBe(true);
  });
});
