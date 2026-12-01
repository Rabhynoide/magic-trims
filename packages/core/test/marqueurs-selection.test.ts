import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const real = (name: string) => {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o });
};

// Marqueurs : le nombre de cibles (« up to one », « up to two »), « another / other » et les marqueurs de mot-clé se lisent une seule fois.
describe("Pose de marqueurs : sélection des cibles", () => {
  it("« up to one target » : une cible facultative, avec le nombre de marqueurs", () => {
    const r = parseSpellEffects("Put three +1/+1 counters on up to one target creature.", "Carte test");
    expect(r.unknown).toEqual([]);
    expect(r.targets).toEqual([{ label: "créature", permanent: { types: ["creature"], notTypes: [] }, upTo: true }]);
    expect(r.effects).toEqual([{ type: "counterTarget", target: 0, kind: "+1/+1", count: 3 }]);
  });

  it("« up to two target creatures » : deux cibles facultatives", () => {
    const r = parseSpellEffects("Put a +1/+1 counter on up to two target creatures.", "Carte test");
    expect(r.unknown).toEqual([]);
    expect(r.targets).toHaveLength(2);
    expect(r.targets.every((t) => t.upTo)).toBe(true);
    expect(r.effects.map((e) => e.type)).toEqual(["counterTarget", "counterTarget"]);
  });

  it("« another target » exclut la source des cibles légales", () => {
    const r = parseSpellEffects("Put a +1/+1 counter on another target creature.", "Carte test");
    expect(r.unknown).toEqual([]);
    expect(r.targets[0]).toMatchObject({ another: true });
  });

  it("marqueurs de mot-clé : flying, lifelink, double strike…", () => {
    for (const kind of ["flying", "lifelink", "double strike", "indestructible", "menace"]) {
      const r = parseSpellEffects(`Put a ${kind} counter on target creature.`, "Carte test");
      expect(r.unknown, kind).toEqual([]);
      expect(r.effects, kind).toEqual([{ type: "counterTarget", target: 0, kind, count: 1 }]);
    }
  });

  it("« each other creature you control » : toutes sauf la source", () => {
    const r = parseSpellEffects("Put a +1/+1 counter on each other creature you control.", "Carte test");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([{ type: "counterAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, kind: "+1/+1", count: 1, other: true }]);
  });

  it("les lectures déjà existantes ne changent pas", () => {
    expect(parseSpellEffects("Put a +1/+1 counter on each creature you control.", "Carte test").effects).toEqual([
      { type: "counterAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, kind: "+1/+1", count: 1 },
    ]);
    expect(parseSpellEffects("Put a +1/+1 counter on target creature.", "Carte test").effects).toEqual([{ type: "counterTarget", target: 0, kind: "+1/+1", count: 1 }]);
  });

  it("des cartes réelles passent en « full »", () => {
    for (const name of ["Primeval Protector", "Victory's Envoy", "Thalia's Lieutenant"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("Primeval Protector : les autres créatures reçoivent le marqueur, pas la source", () => {
    let g = newTestGame(2, 3);
    g = structuredClone(g);
    const put = (n: number, name: string, extra: Parameters<typeof fakeCard>[1]) => {
      const id = g.players.p1!.zones.hand[n]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
      return id;
    };
    const ally = put(0, "Allié", { typeLine: "Creature — Human", power: "1", toughness: "1", manaCost: "{0}" });
    const protector = put(1, "Protecteur", { typeLine: "Creature — Dinosaur", oracleText: "When this creature enters, put a +1/+1 counter on each other creature you control.", power: "2", toughness: "2", manaCost: "{0}" });
    g = act(g, "p1", { type: "moveCard", cardId: ally, to: "battlefield", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: protector, to: "battlefield", force: true });
    for (let i = 0; i < 20 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[ally]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[protector]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});
