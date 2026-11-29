// Outils communs aux tests du deck Sheoldred v2 (Oracle exact dans sheoldred-v2-oracle.json).
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard } from "./helpers.js";
import deck from "./sheoldred-v2-oracle.json" with { type: "json" };

export function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
export function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[]; keywords?: string[] };
export function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}
export function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}
export function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
  return [g, id];
}
export function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
export function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
export const waiting = (g: GameState) =>
  g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);
export function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max; i++) {
    const t = g.triggerOrder?.[0];
    if (t) { g = act(g, t.playerId, { type: "orderTriggers", ids: [...t.ids] } as never); continue; }
    if (!(g.priority && g.stack.length > 0 && !waiting(g))) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
export const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
/** Remplace les cartes du dessus de la bibliothèque. */
export function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => setData(g, id, cards[i]!));
  return [g, ids];
}
export const SWAMP = () => fakeCard("Swamp", { typeLine: "Basic Land — Swamp", manaCost: "", manaValue: 0, oracleText: "({T}: Add {B}.)" });
export const BEAR = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", colors: ["G"] });
