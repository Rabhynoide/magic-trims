import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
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

const effectsOf = (text: string) => parseSpellEffects(text, "Carte test");

// « Tap all », « untap all », « tap up to N target » et les marqueurs charge / shield / stun (122.1g pour l'étourdissement).
describe("Engager / dégager en groupe, marqueurs d'étourdissement", () => {
  it.each([
    ["Tap all creatures.", "tapAll", { types: ["creature"], notTypes: [] }],
    ["Tap all creatures your opponents control.", "tapAll", { types: ["creature"], notTypes: [], controller: "opponent" }],
    ["Tap each creature an opponent controls.", "tapAll", { types: ["creature"], notTypes: [], controller: "opponent" }],
    ["Untap all lands you control.", "untapAll", { types: ["land"], notTypes: [], controller: "you" }],
    ["Untap all creatures you control.", "untapAll", { types: ["creature"], notTypes: [], controller: "you" }],
  ])("« %s »", (text, type, filter) => {
    const r = effectsOf(text);
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([{ type, filter }]);
  });

  it("« tap up to two target creatures » : deux cibles facultatives", () => {
    const r = effectsOf("Tap up to two target creatures.");
    expect(r.unknown).toEqual([]);
    expect(r.targets).toHaveLength(2);
    expect(r.targets.every((t) => t.upTo)).toBe(true);
    expect(r.effects).toEqual([{ type: "tap", target: 0 }, { type: "tap", target: 1 }]);
    expect(effectsOf("Untap two target lands.").effects).toEqual([{ type: "untapTarget", target: 0 }, { type: "untapTarget", target: 1 }]);
  });

  it("les lectures existantes ne changent pas", () => {
    expect(effectsOf("Tap target creature.").effects).toEqual([{ type: "tap", target: 0 }]);
    expect(effectsOf("Untap up to one target creature.").effects).toEqual([{ type: "untapTarget", target: 0 }]);
  });

  it.each(["stun", "shield", "charge"])("« put a %s counter on target … » pose le marqueur", (kind) => {
    const r = effectsOf(`Put a ${kind} counter on up to one target creature.`);
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([{ type: "counterTarget", target: 0, kind, count: 1 }]);
  });

  it("« Tap target creature. Put a stun counter on it. » : le marqueur va sur la cible", () => {
    const r = effectsOf("Tap target creature an opponent controls. Put a stun counter on it.");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([{ type: "tap", target: 0 }, { type: "counterTarget", target: 0, kind: "stun", count: 1 }]);
  });

  it("des cartes réelles passent en « full »", () => {
    for (const name of ["Cryptic Command", "Blustersquall", "Village Bell-Ringer", "Coretapper", "Wilderness Reclamation", "Beledros Witherbloom"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  function setup() {
    let g = newTestGame(2, 5);
    g = structuredClone(g);
    const make = (pid: string, n: number, name: string, extra: Parameters<typeof fakeCard>[1]) => {
      const id = g.players[pid]!.zones.hand[n]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
      return id;
    };
    const mine = make("p1", 0, "Mon ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" });
    const theirs = make("p2", 0, "Leur ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" });
    const untapSpell = make("p1", 1, "Dégagement", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Untap all creatures you control." });
    const tapSpell = make("p1", 2, "Engagement", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Tap all creatures your opponents control." });
    g = act(g, "p1", { type: "moveCard", cardId: mine, to: "battlefield", force: true });
    g = act(g, "p2", { type: "moveCard", cardId: theirs, to: "battlefield", force: true });
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    const cast = (id: string) => {
      g = act(g, "p1", { type: "castSpell", cardId: id });
      for (let i = 0; i < 20 && g.cards[id]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    };
    return { get g() { return g; }, set g(v: GameState) { g = v; }, mine, theirs, untapSpell, tapSpell, cast };
  }

  it("« tap all creatures your opponents control » n'engage que les créatures adverses", () => {
    const s = setup();
    s.cast(s.tapSpell);
    expect(s.g.cards[s.theirs]!.tapped).toBe(true);
    expect(s.g.cards[s.mine]!.tapped).toBeFalsy();
  });

  it("122.1g : un permanent étourdi reste engagé et perd un marqueur au lieu de se dégager", () => {
    const s = setup();
    s.g = structuredClone(s.g);
    s.g.cards[s.mine]!.tapped = true;
    s.g.cards[s.mine]!.counters.stun = 2;
    s.cast(s.untapSpell);
    expect(s.g.cards[s.mine]!.tapped).toBe(true);
    expect(s.g.cards[s.mine]!.counters.stun).toBe(1);
  });

  it("sans marqueur d'étourdissement, « untap all » dégage normalement", () => {
    const s = setup();
    s.g = structuredClone(s.g);
    s.g.cards[s.mine]!.tapped = true;
    s.cast(s.untapSpell);
    expect(s.g.cards[s.mine]!.tapped).toBe(false);
  });

  it("l'étape de dégagement retire aussi un marqueur d'étourdissement", () => {
    const s = setup();
    s.g = structuredClone(s.g);
    s.g.cards[s.theirs]!.tapped = true;
    s.g.cards[s.theirs]!.counters.stun = 1;
    const g = endTurn(s.g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[s.theirs]!.tapped).toBe(true);
    expect(g.cards[s.theirs]!.counters.stun).toBeUndefined();
  });
});
