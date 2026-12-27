import type { AppVersion } from "./protocol.js";
import type { CentralMember } from "./central.js";
import type { GameRecap } from "./recap.js";
import type { GameModeType, LogEntry } from "./types.js";

/**
 * Historique des parties du groupe d'amis (serveur central), enregistrées par
 * les tables du serveur maison quand la partie a un vainqueur : en Partie libre
 * les parties entre vrais joueurs (aucun bot), en Campagne toutes les parties,
 * bots compris.
 */

interface GamePlayerSummary {
  name: string;
  /** Commandant(s) du deck joué. */
  commanders: string[];
  winner: boolean;
  /** Raison de l'élimination (« points de vie », « abandon »…), absente pour un joueur encore en vie. */
  eliminated?: string;
  /** Joueur tenu par l'ordinateur. */
  bot?: boolean;
  /** Identifiant du membre sur le serveur (parties de Campagne : retrouver ses propres decks). */
  member?: string;
}

/** Les statistiques d'une partie terminée. */
export interface GameSummary {
  /** Identifiant de la partie (celui de l'hôte) : un même envoi répété ne crée pas de doublon. */
  id: string;
  mode: GameModeType;
  /** Partie de Campagne. */
  campagne?: boolean;
  /** Au moins un bot à la table (jamais dans la liste de la Partie libre du serveur). */
  bots?: boolean;
  startedAt: number;
  endedAt: number;
  /** Temps de jeu de l'hôte, en millisecondes (une partie reprise ne compte pas le temps où l'appli était fermée). */
  durationMs: number;
  /** Numéro du dernier tour joué. */
  turns: number;
  players: GamePlayerSummary[];
  /** Noms des vainqueurs (vide : égalité, tout le monde a perdu). */
  winners: string[];
  /** Récapitulatif de fin de partie (éliminations, blessures, plus gros tour, carte MVP) ; absent des parties plus anciennes. */
  recap?: GameRecap;
}

/** Une partie de l'historique, telle que le serveur central la renvoie. */
export interface GameHistoryEntry extends GameSummary {
  /** Joueur dont l'appli a hébergé et envoyé la partie. */
  reportedBy: CentralMember;
  /** Taille du journal compressé, en octets (0 : pas de journal). */
  logSize: number;
  /** Historique de Campagne : pièces versées pour cette partie au joueur qui le demande (absent : il n'y jouait pas). */
  gain?: number;
}

/** Une action reçue par l'hôte, dans l'ordre où il l'a traitée. */
export interface GameActionRecord {
  /** Millisecondes depuis le début de la partie. */
  t: number;
  /** Numéro de version de la partie avant l'action. */
  version: number;
  actorId: string;
  action: unknown;
  /** Tour et étape où l'action a été reçue (lisible sans rejouer la partie). */
  turn?: number;
  step?: string;
  /** Noms des cartes citées par l'action (`cardId`, `cardIds`, `payWith`, `attackers`…), dans l'ordre. */
  cards?: string[];
  /** Absent : action acceptée. */
  refused?: string;
  /** Action jouée par l'hôte à la place d'un joueur (temps de réflexion écoulé). */
  source?: "timer";
}

/** Photo de la table au début de chaque tour : de quoi suivre le déroulement sans rejouer toute la partie. */
export interface TurnSnapshot {
  /** Millisecondes depuis le début de la partie. */
  t: number;
  turn: number;
  activePlayerId: string;
  step: string;
  /** Numéro de version de la partie. */
  version: number;
  players: {
    id: string;
    life: number;
    poison: number;
    hand: number;
    library: number;
    graveyard: number;
    battlefield: number;
    /** Noms des cartes en main et sur le champ de bataille, pour les joueurs tenus par un bot (pourquoi n'a-t-il rien joué ?). */
    handNames?: string[];
    battlefieldNames?: string[];
    /** Hors jeu (raison de la défaite). */
    lost?: string;
  }[];
}

/** Niveau de support d'une carte jouée : ce que le moteur n'a pas reconnu explique souvent un comportement étrange. */
export interface CardSupportNote {
  name: string;
  level: "full" | "partial" | "manual";
  /** Phrases Oracle non reconnues (vide pour une carte entièrement gérée). */
  unknown: string[];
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
    /** Joueur tenu par l'ordinateur : ses actions sont celles de `chooseBotAction`. */
    isBot?: boolean;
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
  /** Texte Oracle des cartes des decks (type, coût, texte), par nom : de quoi relire la partie hors de l'appli. */
  oracle?: Record<string, { typeLine: string; manaCost?: string; oracleText?: string }>;
  /** Partie jouée contre au moins un bot (journal gardé en local, jamais dans l'historique du groupe). */
  vsBots?: boolean;
  /** Faux : la partie n'a pas de vainqueur (journal écrit à la fermeture de l'hôte). */
  finished?: boolean;
  /** Support des cartes des decks qui ne sont pas à 100 % reconnues : phrases ignorées ou à jouer à la main. */
  unsupportedCards?: CardSupportNote[];
  /** Un instantané par tour. */
  timeline?: TurnSnapshot[];
  /**
   * Départ de la partie, pour la revoir (`replay.ts`) : l'état complet juste après la mise en place (données des cartes
   * comprises) et la version du moteur qui l'a jouée. Absent des parties d'avant le replay.
   */
  start?: { engine: number; state: unknown };
  /** Éléments retirés pour tenir dans la limite de taille. */
  truncated?: string[];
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
  /** Joueurs éliminés par ce joueur (récapitulatif des parties qui en ont un). */
  kills: number;
  /** Blessures infligées aux autres joueurs (récapitulatif). */
  damage: number;
}

/** Statistiques d'un deck, identifié par son ou ses commandants. */
export interface DeckStats {
  deck: string;
  games: number;
  wins: number;
  /** Joueurs qui l'ont joué. */
  players: string[];
}

/** Part de victoires, en pourcentage entier. */
export function winRate(wins: number, games: number): number {
  return games > 0 ? Math.round((wins / games) * 100) : 0;
}

/** Parties jouées et gagnées par joueur (une victoire d'équipe compte pour chacun de ses membres), les plus victorieux d'abord. */
export function playerStats(games: readonly GameSummary[]): PlayerStats[] {
  const stats = new Map<string, PlayerStats>();
  const of = (name: string) => {
    let s = stats.get(name);
    if (!s) stats.set(name, (s = { name, games: 0, wins: 0, kills: 0, damage: 0 }));
    return s;
  };
  for (const game of games) {
    for (const p of game.players) {
      const s = of(p.name);
      s.games++;
      if (p.winner) s.wins++;
    }
    for (const e of game.recap?.eliminations ?? []) if (e.by) of(e.by).kills++;
    for (const d of game.recap?.damage ?? []) of(d.player).damage += d.amount;
  }
  return [...stats.values()].sort((a, b) => b.wins - a.wins || a.games - b.games || a.name.localeCompare(b.name));
}

/** Parties jouées et gagnées par deck (nom des commandants), les plus gagnants d'abord. */
export function deckStats(games: readonly GameSummary[]): DeckStats[] {
  const stats = new Map<string, DeckStats>();
  for (const game of games) {
    for (const p of game.players) {
      const deck = p.commanders.join(" / ") || "Deck sans commandant";
      const s = stats.get(deck) ?? { deck, games: 0, wins: 0, players: [] };
      s.games++;
      if (p.winner) s.wins++;
      if (!s.players.includes(p.name)) s.players.push(p.name);
      stats.set(deck, s);
    }
  }
  return [...stats.values()].sort((a, b) => winRate(b.wins, b.games) - winRate(a.wins, a.games) || b.games - a.games || a.deck.localeCompare(b.deck));
}
