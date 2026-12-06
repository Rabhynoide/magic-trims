/** Outils communs aux tests des effets repris d'argentum-engine (cartes à l'Oracle exact dans `argentum-oracle.json`). */
import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard } from "./helpers.js";
import deck from "./argentum-oracle.json" with { type: "json" };

export function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

export function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[]; faces?: CardData["faces"] };

/** Une carte avec son texte Oracle exact. */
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
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
    ...(c.faces ? { faces: c.faces } : {}),
  });
}

/** Met une carte de la main sur le champ de bataille (sans mal d'invocation). */
export function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
export function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

export function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

export function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.replacementChoice) break;
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen))) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

export const pending = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice);
export const toMain = (g: GameState) => act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });
export const creature = (name: string, power: number, toughness: number, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", manaValue: 2, manaCost: "{2}", power: String(power), toughness: String(toughness), colors: ["G"], ...extra });
export const named = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);
/** Donne à la carte de rang `n` de la bibliothèque les données voulues (elle reste à sa place). */
export function inLibrary(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
