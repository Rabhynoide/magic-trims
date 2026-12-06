import type { CardData } from "../src/types.js";
import type { ResolvedDeck } from "../src/deck/resolve.js";
import { applyAction, handSizeDiscards } from "../src/reducer.js";
import { createGame, type NewGamePlayer } from "../src/setup.js";
import type { GameState } from "../src/types.js";

export function fakeCard(name: string, extra: Partial<CardData> = {}): CardData {
  return {
    id: `id-${name}`,
    oracleId: `oracle-${name}`,
    name,
    manaCost: "{1}",
    manaValue: 1,
    typeLine: "Artifact",
    oracleText: "",
    colors: [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tst",
    collectorNumber: "1",
    ...extra,
  };
}

/** Un deck de 100 cartes : un commandant et 99 cartes toutes différentes. */
export function fakeDeck(prefix: string): ResolvedDeck {
  const commander = fakeCard(`${prefix} Commander`, { typeLine: "Legendary Creature — Elf" });
  const cards = Array.from({ length: 99 }, (_, i) => ({ card: fakeCard(`${prefix} Card ${i}`), quantity: 1 }));
  return { commanders: [commander], cards };
}

/**
 * Partie de test. Les joueurs ne s'arrêtent pas pendant le tour des autres
 * (`stops: true` pour garder les arrêts par défaut).
 */
export function newTestGame(playerCount = 4, seed = 42, stops = false): GameState {
  return keepAllHands(openingTestGame(playerCount, seed, stops));
}

/** Partie de test au moment des mains de départ (personne n'a encore gardé). */
export function openingTestGame(playerCount = 4, seed = 42, stops = false): GameState {
  const names = ["Alice", "Bruno", "Chloé", "David", "Emma", "Farid"];
  const players: NewGamePlayer[] = Array.from({ length: playerCount }, (_, i) => ({
    id: `p${i + 1}`,
    name: names[i]!,
    deck: fakeDeck(names[i]!),
    ...(stops ? {} : { priorityStops: [] }),
  }));
  return createGame({ id: "test", players, seed, randomTurnOrder: false });
}

/** Tous les joueurs gardent leur main de départ : la partie peut commencer. */
export function keepAllHands(g: GameState): GameState {
  for (const p of Object.values(g.players)) p.handKept = true;
  return g;
}

/**
 * Passe le tour du joueur ; s'il a trop de cartes en main au nettoyage, il
 * défausse les dernières cartes de sa main, comme il le choisirait.
 */
export function endTurn(g: GameState, actorId: string): GameState {
  const run = (state: GameState, id: string, action: Parameters<typeof applyAction>[1]["action"]): GameState => {
    const r = applyAction(state, { actorId: id, action });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };
  g = run(g, actorId, { type: "passTurn" });
  return discardDownToHandSize(g, run);
}

function discardDownToHandSize(
  g: GameState,
  run: (state: GameState, id: string, action: Parameters<typeof applyAction>[1]["action"]) => GameState,
): GameState {
  for (const id of g.turnOrder) {
    const count = handSizeDiscards(g, id);
    if (count > 0) g = run(g, id, { type: "discardToHandSize", cardIds: g.players[id]!.zones.hand.slice(-count) });
  }
  return g;
}

/** Les joueurs gardent l'ordre proposé de leurs capacités déclenchées simultanées (règle 603.3b). */
export function keepTriggerOrder(g: GameState): GameState {
  while (g.triggerOrder?.length) {
    const { playerId, ids } = g.triggerOrder[0]!;
    const r = applyAction(g, { actorId: playerId, action: { type: "orderTriggers", ids: [...ids] } });
    if (!r.ok) throw new Error(r.error);
    g = r.state;
  }
  return g;
}

/**
 * Passe à l'étape suivante (joueur qui a la priorité, sinon joueur actif). Si l'étape attend des bloqueurs,
 * chaque joueur attaqué qui doit encore les déclarer annonce « aucun bloqueur » (509.1).
 */
export function nextStepNoBlocks(g: GameState): GameState {
  const r = applyAction(g, { actorId: g.priority?.playerId ?? g.turn.activePlayerId, action: { type: "nextStep" } });
  if (r.ok) return r.state;
  if (!/bloqueurs/.test(r.error) || !g.combat) throw new Error(r.error);
  for (const defender of new Set(Object.values(g.combat.attackers))) {
    const d = applyAction(g, { actorId: defender, action: { type: "declareBlockers", blocks: [] } });
    if (d.ok) g = d.state;
  }
  return g;
}

/**
 * Fait avancer la partie jusqu'à `done` (ordre des déclencheurs gardé, aucun bloqueur) : la pile se résout
 * (priorité passée) avant de passer à l'étape suivante. Par exemple jusqu'au déclencheur des blessures de combat
 * ou au choix demandé à l'étape de fin.
 */
export function advanceUntil(g: GameState, done: (g: GameState) => boolean, max = 20): GameState {
  for (let i = 0; i < max && !done(g); i++) {
    g = keepTriggerOrder(g);
    if (done(g)) break;
    if (g.stack.length > 0 && g.priority) {
      const r = applyAction(g, { actorId: g.priority.playerId, action: { type: "passPriority" } });
      if (!r.ok) throw new Error(r.error);
      g = r.state;
    } else g = nextStepNoBlocks(g);
  }
  if (!done(g)) throw new Error(`Condition non atteinte après ${max} étapes (étape ${g.turn.step}, tour de ${g.turn.activePlayerId}).`);
  return g;
}
