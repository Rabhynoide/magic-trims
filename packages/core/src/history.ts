import type { AppVersion } from "./protocol.js";
import type { CentralMember } from "./central.js";
import type { GameModeType, LogEntry } from "./types.js";

/**
 * Historique des parties du groupe d'amis (serveur central). Seules les
 * parties entre vrais joueurs (aucun bot) sont enregistrées, par l'appli de
 * l'hôte, quand la partie a un vainqueur.
 */

export interface GamePlayerSummary {
  name: string;
  /** Commandant(s) du deck joué. */
  commanders: string[];
  winner: boolean;
  /** Raison de l'élimination (« points de vie », « abandon »…), absente pour un joueur encore en vie. */
  eliminated?: string;
}

/** Les statistiques d'une partie terminée. */
export interface GameSummary {
  /** Identifiant de la partie (celui de l'hôte) : un même envoi répété ne crée pas de doublon. */
  id: string;
  mode: GameModeType;
  startedAt: number;
  endedAt: number;
  /** Temps de jeu de l'hôte, en millisecondes (une partie reprise ne compte pas le temps où l'appli était fermée). */
  durationMs: number;
  /** Numéro du dernier tour joué. */
  turns: number;
  players: GamePlayerSummary[];
  /** Noms des vainqueurs (vide : égalité, tout le monde a perdu). */
  winners: string[];
}

/** Une partie de l'historique, telle que le serveur central la renvoie. */
export interface GameHistoryEntry extends GameSummary {
  /** Joueur dont l'appli a hébergé et envoyé la partie. */
  reportedBy: CentralMember;
  /** Taille du journal compressé, en octets (0 : pas de journal). */
  logSize: number;
}

/** Une action reçue par l'hôte, dans l'ordre où il l'a traitée. */
export interface GameActionRecord {
  /** Millisecondes depuis le début de la partie. */
  t: number;
  /** Numéro de version de la partie avant l'action. */
  version: number;
  actorId: string;
  action: unknown;
  /** Absent : action acceptée. */
  refused?: string;
  /** Action jouée par l'hôte à la place d'un joueur (temps de réflexion écoulé). */
  source?: "timer";
}

/** Contenu du journal de partie, attaché à la partie dans l'historique pour analyser les bugs. */
export interface GameLogFile {
  format: 1;
  gameId: string;
  /** Versions de l'appli de l'hôte et des joueurs. */
  hostApp?: AppVersion;
  players: {
    id: string;
    name: string;
    isHost: boolean;
    app?: AppVersion;
    deck: { commanders: string[]; cards: { name: string; quantity: number }[] };
  }[];
  summary: GameSummary;
  /** Réglages du salon et graine des mélanges. */
  config: unknown;
  seed: number;
  /** Les actions, dans l'ordre : avec les decks et la graine, elles permettent de rejouer la partie. */
  actions: GameActionRecord[];
  /** Journal de partie complet (celui que voient les joueurs). */
  log: LogEntry[];
  /** État complet de la partie à la fin (sans les données des cartes, remplacées par leurs noms), s'il tient dans la limite de taille. */
  finalState?: unknown;
  /** Nom de chaque carte de l'état final, par identifiant de données. */
  cardNames?: Record<string, string>;
  /** Éléments retirés pour tenir dans la limite de taille. */
  truncated?: string[];
}

/** Ce que l'hôte envoie au serveur central à la fin d'une partie. */
export interface ReportGameInput {
  summary: GameSummary;
  /** Journal : JSON compressé en gzip, puis en base64. */
  log: string;
}

/** « 1 h 05 », « 42 min », « moins d'une minute ». */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

export interface PlayerStats {
  name: string;
  games: number;
  wins: number;
}

/** Parties jouées et gagnées par joueur (une victoire d'équipe compte pour chacun de ses membres), les plus victorieux d'abord. */
export function playerStats(games: readonly GameSummary[]): PlayerStats[] {
  const stats = new Map<string, PlayerStats>();
  for (const game of games) {
    for (const p of game.players) {
      const s = stats.get(p.name) ?? { name: p.name, games: 0, wins: 0 };
      s.games++;
      if (p.winner) s.wins++;
      stats.set(p.name, s);
    }
  }
  return [...stats.values()].sort((a, b) => b.wins - a.wins || a.games - b.games || a.name.localeCompare(b.name));
}
