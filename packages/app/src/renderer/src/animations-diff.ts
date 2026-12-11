/**
 * Animations de la table : comparaison de deux vues successives (logique pure, sans React ni DOM).
 *
 * Seule la vue filtrée du joueur est utilisée : une animation ne montre jamais plus que ce que la
 * table affiche déjà (une carte piochée par un adversaire = un dos, jamais son identité).
 */
import type { CardView, GameView } from "@magic-trims/core";

/** Ce qu'on retient d'une vue pour la comparer à la suivante. */
export interface AnimSnapshot {
  gameId: string;
  viewerId: string;
  life: Record<string, number>;
  hand: Record<string, number>;
  library: Record<string, number>;
  /** Cartes dont on connaît l'identifiant : zone, propriétaire et dégâts marqués. */
  cards: Map<string, { zone: string; owner: string; damage: number }>;
  stack: string[];
  winners: string[] | null;
}

export type AnimEvent =
  | { kind: "draw"; playerId: string; count: number }
  | { kind: "enter"; cardId: string }
  | { kind: "leave"; cardId: string; to: string; owner: string }
  | { kind: "resolve"; cardId: string; to: string }
  | { kind: "damage"; target: { player: string } | { card: string }; amount: number; heal: boolean; big: boolean }
  | { kind: "end"; result: "victory" | "defeat" | "draw" };

/** Un coup d'au moins ce nombre de points déclenche la secousse. */
export const BIG_HIT = 5;
/** Au plus ce nombre d'animations par changement de vue (une Fureur divine ne doit pas figer l'écran). */
export const MAX_EVENTS = 24;
/** Cartes piochées animées au plus (mains de départ, Prosper…). */
export const MAX_DRAW = 3;

export function snapshot(view: GameView): AnimSnapshot {
  const life: Record<string, number> = {};
  const hand: Record<string, number> = {};
  const library: Record<string, number> = {};
  const cards = new Map<string, { zone: string; owner: string; damage: number }>();
  const add = (c: CardView, zone: string) => {
    if (c.instanceId) cards.set(c.instanceId, { zone, owner: c.ownerId, damage: c.damage ?? 0 });
  };
  for (const [id, p] of Object.entries(view.players)) {
    life[id] = p.life;
    hand[id] = p.zones.hand.length;
    library[id] = p.zones.library.length;
    for (const zone of ["battlefield", "graveyard", "exile", "command", "hand"] as const) {
      for (const c of p.zones[zone] ?? []) add(c, zone);
    }
  }
  for (const c of view.stack) add(c, "stack");
  return {
    gameId: view.id,
    viewerId: view.viewerId,
    life,
    hand,
    library,
    cards,
    stack: view.stack.flatMap((c) => (c.instanceId ? [c.instanceId] : [])),
    winners: view.outcome.winners,
  };
}

export function diffSnapshots(prev: AnimSnapshot | null, next: AnimSnapshot): AnimEvent[] {
  // Premier affichage, autre partie ou autre point de vue : rien à animer.
  if (!prev || prev.gameId !== next.gameId || prev.viewerId !== next.viewerId) return [];
  const events: AnimEvent[] = [];

  for (const id of Object.keys(next.life)) {
    const drawn = Math.min(
      (prev.library[id] ?? 0) - (next.library[id] ?? 0),
      (next.hand[id] ?? 0) - (prev.hand[id] ?? 0),
    );
    if (drawn > 0) events.push({ kind: "draw", playerId: id, count: Math.min(drawn, MAX_DRAW) });
    const delta = (next.life[id] ?? 0) - (prev.life[id] ?? 0);
    if (delta !== 0 && id in prev.life) {
      events.push({ kind: "damage", target: { player: id }, amount: Math.abs(delta), heal: delta > 0, big: delta <= -BIG_HIT });
    }
  }

  for (const [id, now] of next.cards) {
    const before = prev.cards.get(id);
    if (now.zone === "battlefield" && before && before.zone !== "battlefield") events.push({ kind: "enter", cardId: id });
    if (now.zone === "battlefield" && before?.zone === "battlefield" && now.damage > before.damage) {
      const amount = now.damage - before.damage;
      events.push({ kind: "damage", target: { card: id }, amount, heal: false, big: amount >= BIG_HIT });
    }
  }
  for (const [id, before] of prev.cards) {
    if (before.zone === "battlefield") {
      const now = next.cards.get(id);
      if (!now || now.zone !== "battlefield") events.push({ kind: "leave", cardId: id, to: now?.zone ?? "gone", owner: before.owner });
    }
  }
  const stillOnStack = new Set(next.stack);
  for (const id of prev.stack) if (!stillOnStack.has(id)) events.push({ kind: "resolve", cardId: id, to: next.cards.get(id)?.zone ?? "gone" });

  if (!prev.winners && next.winners) {
    const mine = next.winners.includes(next.viewerId);
    events.push({ kind: "end", result: next.winners.length === 0 ? "draw" : mine ? "victory" : "defeat" });
  }
  return events.slice(0, MAX_EVENTS);
}
