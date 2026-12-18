import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const waiting = (g: GameState) =>
  g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(keepTriggerOrder(g), g.priority!.playerId, { type: "passPriority" });
  return g;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Met une carte de la main dans le cimetière du joueur. */
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

const bear = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

const ORACLE: Record<string, { typeLine: string; oracleText: string; power?: string; toughness?: string }> = {
  "Linvala, the Preserver": { typeLine: "Legendary Creature — Angel", power: "5", toughness: "5", oracleText: "Flying\nWhen Linvala enters, if an opponent has more life than you, you gain 5 life.\nWhen Linvala enters, if an opponent controls more creatures than you, create a 3/3 white Angel creature token with flying." },
  "Triarch Praetorian": { typeLine: "Creature — Necron", power: "3", toughness: "3", oracleText: "Dynastic Codes — When this creature enters from a graveyard, you draw two cards and you lose 2 life." },
  "River Kelpie": { typeLine: "Creature — Beast", power: "3", toughness: "3", oracleText: "Whenever this creature or another permanent enters from a graveyard, draw a card." },
  "Bladewing the Risen": { typeLine: "Legendary Creature — Zombie Dragon", power: "4", toughness: "4", oracleText: "Flying\nWhen Bladewing enters, you may return target Dragon permanent card from your graveyard to the battlefield." },
  "Garna, the Bloodflame": { typeLine: "Legendary Creature — Human Warrior", power: "3", toughness: "3", oracleText: "Flash\nWhen Garna enters, return to your hand all creature cards in your graveyard that were put there from anywhere this turn." },
  "Alharu, Solemn Ritualist": { typeLine: "Legendary Creature — Human Cleric", power: "2", toughness: "2", oracleText: "When Alharu enters, put a +1/+1 counter on each of up to two other target creatures." },
};
const carte = (name: string) => fakeCard(name, ORACLE[name]!);

describe("Arrivée : conditions et phrases restantes des préconstruits", () => {
  it("les cartes sont entièrement lues", () => {
    for (const name of Object.keys(ORACLE)) {
      const unknown = cardSupport(carte(name)).unknown;
      expect(unknown.filter((u) => /enters|graveyard/i.test(u)), name).toEqual([]);
    }
  });

  it("Linvala : 5 points de vie et un Ange si un adversaire a plus de vie et de créatures", () => {
    let g = newTestGame(2);
    g = structuredClone(g);
    g.players.p1!.life = 10;
    [g] = put(g, "p2", bear("Ours A"));
    [g] = put(g, "p2", bear("Ours B"));
    [g] = put(g, "p1", carte("Linvala, the Preserver"), 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(15);
    const anges = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.controllerId === "p1" && c.isToken);
    expect(anges).toHaveLength(1);
  });

  it("Linvala : rien si aucun adversaire n'a plus de vie ni plus de créatures", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("Linvala, the Preserver"), 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(40);
    expect(Object.values(g.cards).some((c) => c.isToken && c.zone === "battlefield")).toBe(false);
  });

  it("Triarch Praetorian : pioche deux cartes seulement en arrivant depuis un cimetière", () => {
    let g = newTestGame(2);
    const hand0 = g.players.p1!.zones.hand.length;
    [g] = put(g, "p1", carte("Triarch Praetorian"), 0);
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand0 - 1);
    expect(g.players.p1!.life).toBe(40);
    let id: string;
    [g, id] = toGraveyard(g, "p1", carte("Triarch Praetorian"), 0);
    const hand1 = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand1 + 2);
    expect(g.players.p1!.life).toBe(38);
  });

  it("River Kelpie : pioche quand un permanent arrive depuis un cimetière, pas depuis la main", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", carte("River Kelpie"), 0);
    g = resolveAll(g);
    const hand0 = g.players.p1!.zones.hand.length;
    let id: string;
    [g, id] = put(g, "p1", bear(), 0);
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand0 - 1);
    [g, id] = toGraveyard(g, "p1", bear("Ours mort"), 0);
    const hand1 = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand1 + 1);
  });

  it("Garna : ne reprend que les créatures arrivées au cimetière ce tour-ci", () => {
    let g = newTestGame(2);
    let vieux: string;
    let recent: string;
    [g, vieux] = toGraveyard(g, "p1", bear("Vieil ours"), 0);
    g = structuredClone(g);
    g.cards[vieux]!.graveyardTurn = g.turn.number - 1;
    [g, recent] = toGraveyard(g, "p1", bear("Ours récent"), 0);
    [g] = put(g, "p1", carte("Garna, the Bloodflame"), 0);
    g = resolveAll(g);
    expect(g.cards[recent]!.zone).toBe("hand");
    expect(g.cards[vieux]!.zone).toBe("graveyard");
  });
});
