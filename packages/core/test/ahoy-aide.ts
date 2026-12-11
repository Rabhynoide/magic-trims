import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard } from "./helpers.js";
import deck from "./ahoy-oracle.json" with { type: "json" };

// Aides communes des tests du deck Ahoy Mateys (Admiral Brass, Unsinkable) : Oracle exact du deck dans `ahoy-oracle.json`.

export function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string };

/** La carte du deck, avec une force et une endurance par défaut (3/3) pour les créatures. */
export function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: "", manaValue: 0, ...(/\bCreature\b/.test(c.typeLine) ? { power: "3", toughness: "3" } : {}), ...extra });
}
export function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
export function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Fait avancer la partie : ordre des déclencheurs, cibles vides, priorité, jusqu'à pile vide ou choix demandé. */
export function settle(g: GameState, max = 60): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: [...g.triggerOrder[0]!.ids] });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
export const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
export function attackWith(g: GameState, playerId: string, ids: string[], defender: string): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
}
/** Jusqu'au déclencheur des blessures de combat (aucun bloqueur). */
export const toDamageTrigger = (g: GameState) => advanceUntil(g, (s) => s.stack.some((id) => s.cards[id]!.ability));
export const treasures = (g: GameState, p = "p1") => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Treasure/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
