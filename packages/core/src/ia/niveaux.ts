/**
 * Niveaux de difficulté des bots : un niveau = un bot et un temps de réflexion par décision (docs/etudes/bots.md).
 * L'appli fait réfléchir les bots hors du fil principal (threads), le niveau « difficile » et au-delà sur plusieurs threads.
 */
import type { GameAction } from "../actions.js";
import { chooseBotAction } from "../bot.js";
import type { GameState, PlayerId } from "../types.js";
import { chooseEvaluatedAction } from "./bot-evalue.js";
import { JUGEMENTS } from "./evaluation.js";
import { chooseSearchAction } from "./recherche.js";

export type BotLevel = "facile" | "moyen" | "difficile" | "expert";

interface BotLevelInfo {
  label: string;
  /** Le bot : règles fixes, recherche à un coup, ou manches jouées quelques tours plus loin. */
  kind: "simple" | "evalue" | "recherche";
  /** Temps de réflexion au plus par décision, en millisecondes. */
  timeMs: number;
  description: string;
}

export const BOT_LEVELS: Record<BotLevel, BotLevelInfo> = {
  facile: { label: "Facile", kind: "simple", timeMs: 0, description: "Règles simples, joue tout de suite." },
  moyen: { label: "Moyen", kind: "evalue", timeMs: 1000, description: "Essaie chaque coup et garde le meilleur (1 s au plus)." },
  difficile: { label: "Difficile", kind: "recherche", timeMs: 2500, description: "Anticipe les réponses des adversaires jusqu'à son tour suivant (2,5 s au plus)." },
  expert: { label: "Expert", kind: "recherche", timeMs: 6000, description: "Comme Difficile, avec plus de temps (6 s au plus)." },
};

/**
 * Le jugement des positions du niveau moyen : celui des capacités, meilleur que l'ancien en duel (54,7 %, 51,1 à 58,2 %, 182 paires).
 * Difficile et Expert gardent `DEFAULT_WEIGHTS` tant que le duel du bot « recherche » n'a pas conclu.
 */
export const JUGEMENT_MOYEN = JUGEMENTS.complet!;

/** Le niveau par défaut d'un bot ajouté sans niveau (et des sauvegardes d'avant les niveaux). */
export const DEFAULT_BOT_LEVEL: BotLevel = "moyen";

export function isBotLevel(v: unknown): v is BotLevel {
  return typeof v === "string" && Object.hasOwn(BOT_LEVELS, v);
}

/** Le coup d'un bot de ce niveau, calculé sur ce thread (un seul thread pour la recherche). */
export function chooseLevelAction(g: GameState, botId: PlayerId, level: BotLevel): GameAction | null {
  const info = BOT_LEVELS[level];
  // Le passage automatique d'un autre joueur est privé : la recherche du bot n'en tient pas compte.
  if (info.kind !== "simple" && Object.values(g.players).some((p) => p.id !== botId && p.autoPass)) {
    const players = Object.fromEntries(Object.entries(g.players).map(([id, p]) => [id, id === botId || !p.autoPass ? p : (({ autoPass: _a, ...rest }) => rest)(p)]));
    g = { ...g, players };
  }
  if (info.kind === "evalue") return chooseEvaluatedAction(g, botId, { timeMs: info.timeMs, weights: JUGEMENT_MOYEN });
  if (info.kind === "recherche") return chooseSearchAction(g, botId, { timeMs: info.timeMs });
  return chooseBotAction(g, botId);
}
