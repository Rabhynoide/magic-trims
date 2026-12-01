import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const oracle = (name: string, typeLine: string, oracleText: string) => fakeCard(name, { typeLine, oracleText, manaCost: "{0}" });

// Cartes réelles (texte Oracle exact).
const CARTES: [string, string, string][] = [
  ["Diabolic Edict", "Instant", "Target player sacrifices a creature of their choice."],
  ["Cruel Edict", "Sorcery", "Target opponent sacrifices a creature of their choice."],
  ["Geth's Verdict", "Instant", "Target player sacrifices a creature of their choice and loses 1 life."],
  ["Sheoldred's Edict", "Instant", "Choose one —\n• Each opponent sacrifices a nontoken creature of their choice.\n• Each opponent sacrifices a creature token of their choice.\n• Each opponent sacrifices a planeswalker of their choice."],
  ["Epicenter", "Sorcery", "Target player sacrifices a land of their choice."],
  ["Villainous Wrath", "Sorcery", "Target opponent loses life equal to the number of creatures they control."],
  ["Stronghold Discipline", "Sorcery", "Each player loses 1 life for each creature they control."],
  ["Nature's Resurgence", "Sorcery", "Each player draws a card for each creature card in their graveyard."],
  ["Burden of Greed", "Sorcery", "Target player loses 1 life for each tapped artifact they control."],
  ["Laquatus's Creativity", "Sorcery", "Target player draws cards equal to the number of cards in their hand."],
];

describe("Sacrifice par un joueur ciblé et quantités propres à chaque joueur", () => {
  it.each(CARTES)("« %s » passe en full", (name, typeLine, text) => {
    expect(cardSupport({ name, typeLine, oracleText: text } as never)).toMatchObject({ level: "full", unknown: [] });
  });

  it("« nontoken creature » et « creature token » sont des filtres lus", () => {
    const r = parseSpellEffects("Each opponent sacrifices a nontoken creature of their choice.", "x");
    expect(r.effects).toMatchObject([{ type: "sacrificeMany", who: "opponents", filter: { types: ["creature"], nontoken: true } }]);
    expect(parseSpellEffects("Each opponent sacrifices a creature token of their choice.", "x").effects).toMatchObject([{ filter: { types: ["creature"], token: true } }]);
  });

  it("« target player sacrifices » : la cible lit l'effet, pas un autre joueur", () => {
    const r = parseSpellEffects("Target player sacrifices a creature of their choice and loses 1 life.", "x");
    expect(r.targets).toHaveLength(1);
    expect(r.effects).toMatchObject([{ type: "sacrificeMany", who: { target: 0 }, count: 1 }, { type: "life", who: { target: 0 }, amount: -1 }]);
  });

  function table() {
    let g = structuredClone(newTestGame(3, 7));
    const put = (pid: string, name: string, typeLine = "Creature — Bear") => {
      const id = g.players[pid]!.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, { typeLine, power: "2", toughness: "2", manaCost: "{0}" }), id: cardId };
      g = act(g, pid, { type: "moveCard", cardId: id, to: "battlefield", force: true });
      return id;
    };
    const cast = (text: string, targets: { kind: "player"; id: string }[] = []) => {
      const spell = g.players.p1!.zones.hand[0]!;
      const sid = g.cards[spell]!.cardId;
      g.cardData[sid] = { ...oracle("Sort test", "Sorcery", text), id: sid };
      g = act(g, "p1", { type: "nextStep", to: "main1" });
      g = act(g, "p1", { type: "castSpell", cardId: spell, targets });
      for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack" && !g.cards[spell]!.cardChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
      return spell;
    };
    return { get g() { return g; }, set g(v: GameState) { g = v; }, put, cast };
  }

  it("Diabolic Edict : le joueur ciblé choisit sa créature, les autres joueurs ne sacrifient rien", () => {
    const t = table();
    const a = t.put("p2", "Ours A");
    const b = t.put("p2", "Ours B");
    const c = t.put("p3", "Ours C");
    const mine = t.put("p1", "Ours D");
    const spell = t.cast("Target player sacrifices a creature of their choice.", [{ kind: "player", id: "p2" }]);
    // Deux créatures possibles : p2 (et non le lanceur) décide.
    expect(t.g.cards[spell]!.cardChoice).toMatchObject({ playerId: "p2" });
    t.g = act(t.g, "p2", { type: "chooseCards", cardId: spell, cardIds: [b] });
    for (let i = 0; i < 20 && t.g.cards[spell]!.zone === "stack"; i++) t.g = act(t.g, t.g.priority!.playerId, { type: "passPriority" });
    expect(t.g.cards[b]!.zone).toBe("graveyard");
    expect(t.g.cards[a]!.zone).toBe("battlefield");
    expect(t.g.cards[c]!.zone).toBe("battlefield");
    expect(t.g.cards[mine]!.zone).toBe("battlefield");
  });

  it("Stronghold Discipline : chaque joueur perd autant de PV que de créatures qu'il contrôle", () => {
    const t = table();
    t.put("p1", "Ours A");
    t.put("p2", "Ours B");
    t.put("p2", "Ours C");
    t.put("p2", "Ours D");
    const before = Object.fromEntries(Object.entries(t.g.players).map(([id, p]) => [id, p.life]));
    t.cast("Each player loses 1 life for each creature they control.");
    expect(t.g.players.p1!.life).toBe(before.p1! - 1);
    expect(t.g.players.p2!.life).toBe(before.p2! - 3);
    expect(t.g.players.p3!.life).toBe(before.p3!);
  });

  it("Villainous Wrath : la perte de PV de la cible dépend de ses créatures, pas de celles du lanceur", () => {
    const t = table();
    t.put("p1", "Ours A");
    t.put("p1", "Ours B");
    t.put("p2", "Ours C");
    const before = t.g.players.p2!.life;
    t.cast("Target opponent loses life equal to the number of creatures they control.", [{ kind: "player", id: "p2" }]);
    expect(t.g.players.p2!.life).toBe(before - 1);
  });

  it("Nature's Resurgence : chacun pioche selon les cartes de créature de son propre cimetière", () => {
    const t = table();
    const gy = (pid: string, name: string, typeLine: string) => {
      const id = t.g.players[pid]!.zones.hand[0]!;
      const cardId = t.g.cards[id]!.cardId;
      t.g.cardData[cardId] = { ...fakeCard(name, { typeLine, manaCost: "{0}" }), id: cardId };
      t.g = act(t.g, pid, { type: "moveCard", cardId: id, to: "graveyard", force: true });
    };
    gy("p2", "Ours A", "Creature — Bear");
    gy("p2", "Ours B", "Creature — Bear");
    gy("p2", "Éclair", "Instant");
    gy("p3", "Ours C", "Creature — Bear");
    const hand = (pid: string) => t.g.players[pid]!.zones.hand.length;
    const before = { p1: hand("p1"), p2: hand("p2"), p3: hand("p3") };
    t.cast("Each player draws a card for each creature card in their graveyard.");
    // p1 n'a aucune créature au cimetière : il pioche à son tour (+1) et lance le sort (−1), sans rien piocher de plus.
    expect(hand("p1")).toBe(before.p1);
    expect(hand("p2")).toBe(before.p2 + 2);
    expect(hand("p3")).toBe(before.p3 + 1);
  });
});
