import type { GameState, PlayerId } from "./types.js";

/**
 * Compteurs tenus pendant la partie pour le récapitulatif de fin de partie (blessures infligées aux joueurs,
 * dernier joueur à avoir blessé chacun, plus gros tour, carte la plus meurtrière). Ils ne changent aucune règle.
 */
export interface RecapCounters {
  /** Blessures infligées aux joueurs, par contrôleur de la source. */
  damage: Record<PlayerId, number>;
  /** Blessures infligées aux joueurs, par carte source. */
  byCard: Record<string, { controllerId: PlayerId; amount: number }>;
  /** Dernière source qui a blessé chaque joueur : l'auteur de son élimination par blessures. */
  lastHurtBy: Record<PlayerId, { controllerId: PlayerId; source: string }>;
  /** Blessures du tour en cours, par contrôleur. */
  turn: { number: number; byPlayer: Record<PlayerId, number> };
  /** Plus gros tour : le plus de blessures infligées aux joueurs par un même joueur en un tour. */
  best?: { playerId: PlayerId; turn: number; amount: number };
}

/** Appelé à chaque blessure ou marqueur poison infligé à un joueur par une source (hors perte de points de vie directe). */
export function noteDamageStat(g: GameState, source: string, controllerId: PlayerId, victimId: PlayerId, amount: number): void {
  if (amount <= 0 || !g.players[controllerId] || controllerId === victimId) return;
  const r = (g.recap ??= { damage: {}, byCard: {}, lastHurtBy: {}, turn: { number: g.turn.number, byPlayer: {} } });
  r.damage[controllerId] = (r.damage[controllerId] ?? 0) + amount;
  const card = (r.byCard[source] ??= { controllerId, amount: 0 });
  card.amount += amount;
  r.lastHurtBy[victimId] = { controllerId, source };
  if (r.turn.number !== g.turn.number) r.turn = { number: g.turn.number, byPlayer: {} };
  const inTurn = (r.turn.byPlayer[controllerId] = (r.turn.byPlayer[controllerId] ?? 0) + amount);
  if (!r.best || inTurn > r.best.amount) r.best = { playerId: controllerId, turn: g.turn.number, amount: inTurn };
}

/** Récapitulatif d'une partie terminée, rangé dans le résumé de l'historique. */
export interface GameRecap {
  /** Joueurs éliminés : qui les a sortis (dernier joueur à les avoir blessés, pour une défaite aux points de vie, au poison ou aux commandants). */
  eliminations: { player: string; by?: string; source?: string; reason: string; turn?: number }[];
  /** Blessures infligées aux autres joueurs, par joueur (nom), les plus meurtriers d'abord. */
  damage: { player: string; amount: number }[];
  /** Plus gros tour de la partie. */
  biggestTurn?: { player: string; turn: number; amount: number };
  /** Carte qui a infligé le plus de blessures aux joueurs. */
  mvp?: { card: string; player: string; amount: number };
}

const DAMAGE_REASONS = new Set(["points de vie", "poison", "blessures de commandant"]);

/** Construit le récapitulatif à partir des compteurs de la partie ; `null` quand rien n'est à raconter. */
export function buildRecap(g: GameState, eliminated: Record<PlayerId, string>): GameRecap | null {
  const r = g.recap;
  const name = (id: PlayerId) => g.players[id]?.name ?? id;
  const eliminations: GameRecap["eliminations"] = Object.entries(eliminated).map(([id, reason]) => {
    const hurt = DAMAGE_REASONS.has(reason) ? r?.lastHurtBy[id] : undefined;
    return { player: name(id), reason, ...(hurt ? { by: name(hurt.controllerId), source: hurt.source } : {}) };
  });
  const damage = Object.entries(r?.damage ?? {})
    .map(([id, amount]) => ({ player: name(id), amount }))
    .sort((a, b) => b.amount - a.amount || a.player.localeCompare(b.player));
  const top = Object.entries(r?.byCard ?? {}).sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]))[0];
  const recap: GameRecap = {
    eliminations,
    damage,
    ...(r?.best ? { biggestTurn: { player: name(r.best.playerId), turn: r.best.turn, amount: r.best.amount } } : {}),
    ...(top ? { mvp: { card: top[0], player: name(top[1].controllerId), amount: top[1].amount } } : {}),
  };
  return eliminations.length === 0 && damage.length === 0 ? null : recap;
}
