import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./aminatou-oracle.json" with { type: "json" };

// Deck Aminatou, Veil Piercer : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: unknown };

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

describe("Regarder et ranger le dessus de la bibliothèque", () => {
  it("Diabolic Vision : une carte en main, les quatre autres sur la bibliothèque dans l'ordre choisi", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Diabolic Vision"));
    g = mana(g, "p1", "UB");
    const top = g.players.p1!.zones.library.slice(0, 5);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = resolveAll(g);
    const cid = (id: string) => g.cards[id]!.cardId;
    const ids = top.map(cid);
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [top[2]!] });
    const order = [top[4]!, top[0]!, top[3]!, top[1]!];
    g = act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: order });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.map(cid)).toContain(ids[2]);
    expect(g.players.p1!.zones.library.slice(0, 4).map(cid)).toEqual([ids[4], ids[0], ids[3], ids[1]]);
  });

  it("Terminus : toutes les créatures au-dessous de la bibliothèque de leur propriétaire", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p2", bear("Ours B"));
    [g, spell] = inHand(g, "p1", real("Terminus"));
    g = mana(g, "p1", "WWCCCC");
    const idA = g.cards[a]!.cardId;
    const idB = g.cards[b]!.cardId;
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).not.toContain(a);
    expect(g.cards[g.players.p1!.zones.library.at(-1)!]!.cardId).toBe(idA);
    expect(g.cards[g.players.p2!.zones.library.at(-1)!]!.cardId).toBe(idB);
  });

  it("Sensei's Divining Top : piocher, puis la Toupie retourne sur la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let top: string;
    [g, top] = put(g, "p1", real("Sensei's Divining Top"));
    const first = g.players.p1!.zones.library[0]!;
    const topId = g.cards[top]!.cardId;
    g = act(g, "p1", { type: "activateAbility", cardId: top, index: abilityIndex(g, top, "{T}") });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(first);
    expect(g.cards[g.players.p1!.zones.library[0]!]!.cardId).toBe(topId);
  });
});

describe("Arcane Denial : pioches retardées à l'entretien du tour suivant", () => {
  it("le contrôleur du sort contré pioche jusqu'à deux cartes, le lanceur une", () => {
    let g = toMain(newTestGame(2));
    let denial: string, spell: string;
    [g, spell] = inHand(g, "p1", bear());
    [g, denial] = inHand(g, "p2", real("Arcane Denial"));
    g = mana(g, "p1", "GG");
    g = mana(g, "p2", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: denial, targets: [card(g, spell)] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.delayedTriggers).toHaveLength(2);
    const h1 = g.players.p1!.zones.hand.length;
    const h2 = g.players.p2!.zones.hand.length;
    g = endTurn(g, "p1");
    // Tour de p2 : à son entretien, les deux capacités retardées se déclenchent.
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
