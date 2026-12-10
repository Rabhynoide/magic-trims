import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { stackDecision } from "../src/bot.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée à tort");
  return r.error;
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

// Oracle exact de Puca's Mischief.
const puca = fakeCard("Puca's Mischief", {
  typeLine: "Enchantment",
  manaCost: "{3}{U}", manaValue: 4,
  colors: ["U"],
  oracleText:
    "At the beginning of your upkeep, you may exchange control of target nonland permanent you control and target nonland permanent an opponent controls with equal or lesser mana value.",
});
const mine = fakeCard("Mon Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{2}{G}", manaValue: 3 });
const theirs = fakeCard("Son Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const theirsBig = fakeCard("Son Géant", { typeLine: "Creature — Giant", power: "5", toughness: "5", manaCost: "{4}{G}", manaValue: 5 });

function setup(opp: CardData): { g: GameState; pucaId: string; mineId: string; theirId: string } {
  let g = newTestGame(2, 1);
  let pucaId: string, mineId: string, theirId: string;
  [g, pucaId] = put(g, "p1", puca, 0);
  [g, mineId] = put(g, "p1", mine, 0);
  [g, theirId] = put(g, "p2", opp, 0);
  return { g, pucaId, mineId, theirId };
}
/** Joue jusqu'au prochain entretien de p1. */
function toUpkeep(g: GameState): GameState {
  g = endTurn(g, "p1");
  return endTurn(g, "p2");
}
const controller = (g: GameState, id: string) => g.cards[id]!.controllerId;

describe("Puca's Mischief : « you may » d'un déclencheur à cibles", () => {
  it("est entièrement gérée", () => {
    expect(cardSupport(puca).level).toBe("full");
  });

  it("proposer le choix : refuser ne change rien (603.5)", () => {
    const { g: g0, pucaId, mineId, theirId } = setup(theirs);
    let g = toUpkeep(g0);
    const ab = g.stack.find((id) => g.cards[id]!.ability?.sourceId === pucaId)!;
    expect(ab).toBeDefined();
    if (g.cards[ab]!.ability!.needsTargets) {
      g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: mineId }, { kind: "card", id: theirId }] });
    }
    while (!g.cards[ab]?.ability?.awaitingDecision && g.stack.includes(ab)) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[ab]!.ability!.awaitingDecision).toBe(true);
    g = act(g, "p1", { type: "decideOptional", cardId: ab, accept: false });
    expect(controller(g, mineId)).toBe("p1");
    expect(controller(g, theirId)).toBe("p2");
  });

  it("accepter échange les deux permanents", () => {
    const { g: g0, pucaId, mineId, theirId } = setup(theirs);
    let g = toUpkeep(g0);
    const ab = g.stack.find((id) => g.cards[id]!.ability?.sourceId === pucaId)!;
    if (g.cards[ab]!.ability!.needsTargets) {
      g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: mineId }, { kind: "card", id: theirId }] });
    }
    while (!g.cards[ab]?.ability?.awaitingDecision && g.stack.includes(ab)) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: ab, accept: true });
    expect(controller(g, mineId)).toBe("p2");
    expect(controller(g, theirId)).toBe("p1");
  });

  it("603.3d : sans cible adverse de valeur de mana inférieure ou égale, la capacité ne va pas sur la pile", () => {
    const { g: g0, pucaId } = setup(theirsBig);
    const g = toUpkeep(g0);
    expect(g.stack.some((id) => g.cards[id]!.ability?.sourceId === pucaId)).toBe(false);
  });

  it("refuse un couple de cibles qui ne respecte pas la valeur de mana", () => {
    const { g: g0, pucaId, mineId, theirId } = setup(theirs);
    // Deuxième permanent adverse trop cher : la capacité peut viser deux paires, dont une illégale.
    let g = structuredClone(g0);
    let bigId: string;
    [g, bigId] = put(g, "p2", theirsBig, 0);
    g = toUpkeep(g);
    const ab = g.stack.find((id) => g.cards[id]!.ability?.sourceId === pucaId)!;
    expect(g.cards[ab]!.ability!.needsTargets).toBe(true);
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: mineId }, { kind: "card", id: bigId }] })).toMatch(/échange/);
    g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: mineId }, { kind: "card", id: theirId }] });
    expect(g.cards[ab]!.targets).toHaveLength(2);
  });

  it("le bot choisit une paire légale même si le premier permanent adverse est trop cher", () => {
    let g = newTestGame(2, 1);
    let pucaId: string, mineId: string, bigId: string, theirId: string;
    [g, pucaId] = put(g, "p1", puca, 0);
    [g, mineId] = put(g, "p1", mine, 0);
    [g, bigId] = put(g, "p2", theirsBig, 0);
    [g, theirId] = put(g, "p2", theirs, 0);
    g = toUpkeep(g);
    const ab = g.stack.find((id) => g.cards[id]!.ability?.sourceId === pucaId)!;
    const d = stackDecision(g, "p1");
    expect(d).toMatchObject({ type: "chooseTargets", cardId: ab });
    expect(mineId).toBeDefined();
    expect(bigId).not.toBe(theirId);
    act(g, "p1", d!);
  });
});
