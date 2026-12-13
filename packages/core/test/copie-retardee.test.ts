import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./aminatou-oracle.json" with { type: "json" };

// 603.7 / 707.10a : une capacité retardée créée par une copie de sort existe sans sa source ; elle se déclenche
// même si la copie a cessé d'exister en quittant la pile.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", manaValue: 2 });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast; i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else if (g.stack.some((id) => g.cards[id]?.newTargets)) {
      const copy = g.stack.find((id) => g.cards[id]?.newTargets)!;
      g = act(g, g.cards[copy]!.controllerId, { type: "chooseTargets", cardId: copy, targets: g.cards[copy]!.targets ?? [] });
    } else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = () => fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const twincast = () => fakeCard("Twincast", { typeLine: "Instant", oracleText: "Copy target instant or sorcery spell. You may choose new targets for the copy.", manaCost: "{U}{U}", manaValue: 2 });

describe("Capacités retardées d'une copie de sort (603.7, 707.10a)", () => {
  it("une copie d'Arcane Denial qui contre un sort : les pioches arrivent à l'entretien suivant", () => {
    let g = toMain(newTestGame(2));
    let spell: string, denial: string, twin: string;
    [g, spell] = inHand(g, "p1", bear());
    [g, denial] = inHand(g, "p2", real("Arcane Denial"));
    [g, twin] = inHand(g, "p2", twincast(), 1);
    g = mana(g, "p1", "GG");
    g = mana(g, "p2", "UUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: denial, targets: [{ kind: "card", id: spell }] });
    g = act(g, "p2", { type: "castSpell", cardId: twin, targets: [{ kind: "card", id: denial }] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    // La copie a contré l'Ours ; l'original n'a plus de cible légale (608.2b) : seules les deux capacités de la copie existent.
    expect(g.delayedTriggers).toHaveLength(2);
    expect(Object.values(g.cards).some((c) => c.spellCopy)).toBe(false);
    const h1 = g.players.p1!.zones.hand.length;
    const h2 = g.players.p2!.zones.hand.length;
    g = endTurn(g, "p1");
    for (let i = 0; i < 20 && !g.replacementChoice && (g.stack.length > 0 || g.turn.step !== "draw"); i++) {
      if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      else if (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
      else g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "2" });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(h1 + 2);
    expect(g.players.p2!.zones.hand.length).toBeGreaterThanOrEqual(h2 + 1);
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });
});

describe("Destruction retardée d'une copie de sort", () => {
  it("une copie de Berserk détruit sa créature à l'étape de fin, comme l'original", () => {
    const berserk = fakeCard("Berserk", { typeLine: "Instant", oracleText: "Cast this spell only before the combat damage step.\nTarget creature gains trample and gets +X/+0 until end of turn, where X is its power. At the beginning of the next end step, destroy that creature if it attacked this turn.", manaCost: "{G}", manaValue: 1 });
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string, twin: string;
    [g, a] = inHand(g, "p1", bear());
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "battlefield", force: true });
    [g, b] = inHand(g, "p1", bear());
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "battlefield", force: true });
    delete g.cards[a]!.summoningSick;
    delete g.cards[b]!.summoningSick;
    [g, spell] = inHand(g, "p1", berserk);
    [g, twin] = inHand(g, "p1", twincast(), 1);
    g = mana(g, "p1", "GUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }] });
    g = act(g, "p1", { type: "castSpell", cardId: twin, targets: [{ kind: "card", id: spell }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const copy = g.stack.find((id) => g.cards[id]?.newTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.delayedTriggers).toHaveLength(2);
    expect(Object.values(g.cards).some((c) => c.spellCopy)).toBe(false);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p2" }] });
    for (let i = 0; i < 40 && !(g.turn.step === "end" && g.stack.length === 0 && !g.triggerOrder?.length); i++) {
      if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      else if (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
      else g = act(g, g.turn.activePlayerId, { type: "nextStep" });
    }
    expect(g.turn.step).toBe("end");
    // Les deux créatures ont attaqué : l'original et la copie (disparue, 707.10a) détruisent chacun la leur.
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.delayedTriggers ?? []).toHaveLength(0);
  });
});
