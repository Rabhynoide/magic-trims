// Restrictions de combat lues dans le texte Oracle (508.1c, 509.1b) : évasion générale, « can block only », « can't attack alone », auras, effets du tour.
import { describe, expect, it } from "vitest";
import { applyAction } from "../src/reducer.js";
import type { GameAction } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mk = (name: string, oracle: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: oracle, keywords: oracle.split(", ").filter((k) => !k.includes(" ") || /strike/.test(k)), ...extra });

/** Attaquant de p1 contre p2 ; le bloqueur de p2 essaie de bloquer. Renvoie l'erreur, ou null si le blocage passe. */
function tryBlock(attacker: CardData, blocker: CardData, setup?: (g: GameState) => GameState): string | null {
  let g = newTestGame(2);
  let a: string, b: string;
  [g, a] = put(g, "p1", attacker);
  [g, b] = put(g, "p2", blocker);
  if (setup) g = setup(g);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  const r = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] } });
  return r.ok ? null : r.error;
}

const base = (name: string, oracle: string, extra: Partial<CardData> = {}) => mk(name, oracle, { keywords: [], ...extra });

describe("Restrictions de combat (508.1c, 509.1b)", () => {
  it("« can't be blocked by artifact creatures » / « except by black creatures »", () => {
    const a = base("Tueur", "This creature can't be blocked by artifact creatures.");
    expect(tryBlock(a, base("Golem", "", { typeLine: "Artifact Creature — Golem" }))).not.toBeNull();
    expect(tryBlock(a, base("Ours", ""))).toBeNull();
    const b = base("Ombre", "This creature can't be blocked except by black creatures.");
    expect(tryBlock(b, base("Vert", "", { colors: ["G"] }))).not.toBeNull();
    expect(tryBlock(b, base("Noir", "", { colors: ["B"] }))).toBeNull();
  });

  it("« except by creatures with flying or reach »", () => {
    const a = base("Rapide", "This creature can't be blocked except by creatures with flying or reach.");
    expect(tryBlock(a, base("Ours", ""))).not.toBeNull();
    expect(tryBlock(a, base("Oiseau", "Flying", { keywords: ["Flying"] }))).toBeNull();
    expect(tryBlock(a, base("Araignée", "Reach", { keywords: ["Reach"] }))).toBeNull();
  });

  it("« Creatures with power less than this creature's power can't block it »", () => {
    const a = base("Brute", "Creatures with power less than this creature's power can't block it.", { power: "3" });
    expect(tryBlock(a, base("Petit", ""))).not.toBeNull();
    expect(tryBlock(a, base("Gros", "", { power: "3" }))).toBeNull();
  });

  it("« can block only creatures with flying »", () => {
    const wall = base("Mur", "This creature can block only creatures with flying.", { keywords: ["Reach"] });
    expect(tryBlock(base("Marcheur", ""), wall)).not.toBeNull();
    expect(tryBlock(base("Oiseau", "Flying", { keywords: ["Flying"] }), wall)).toBeNull();
  });

  it("« can't be blocked by more than one creature »", () => {
    let g = newTestGame(2);
    let a: string, b1: string, b2: string;
    [g, a] = put(g, "p1", base("Solo", "This creature can't be blocked by more than one creature."));
    [g, b1] = put(g, "p2", base("Un", ""));
    g = structuredClone(g);
    const id = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...base("Deux", ""), id: g.cards[id]!.cardId };
    g = act(g, "p2", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    b2 = id;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: a }, { cardId: b2, attackerId: a }] });
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: a }] });
  });

  it("« can't attack alone »", () => {
    let g = newTestGame(2);
    let a: string;
    [g, a] = put(g, "p1", base("Timide", "This creature can't attack alone."));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] })).toMatch(/seule/);
  });

  it("« can't attack unless defending player controls an Island »", () => {
    const run = (withIsland: boolean) => {
      let g = newTestGame(2);
      let a: string;
      [g, a] = put(g, "p1", base("Kraken", "This creature can't attack unless defending player controls an Island."));
      if (withIsland) [g] = put(g, "p2", fakeCard("Island", { typeLine: "Basic Land — Island" }));
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      return applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] } });
    };
    expect(run(false).ok).toBe(false);
    expect(run(true).ok).toBe(true);
  });

  it("Pacifisme : « Enchanted creature can't attack or block » est lu comme un statique", () => {
    expect(cardSupport(fakeCard("Pacifism", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature can't attack or block." })).level).toBe("full");
  });

  it("effets du tour : « Target creature can't block this turn »", () => {
    const r = parseSpellEffects("Target creature can't block this turn.", "Test");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "pumpTarget", keywords: ["can't block"] });
    const w = parseSpellEffects("Creatures without flying can't block this turn.", "Test");
    expect(w.effects[0]).toMatchObject({ type: "grantAll", keywords: ["can't block"] });
    const f = parseSpellEffects("Target creature attacks this turn if able.", "Test");
    expect(f.effects[0]).toMatchObject({ keywords: ["attacks each combat if able"] });
  });
});
