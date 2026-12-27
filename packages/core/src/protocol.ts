import type { BotLevel } from "./ia/niveaux.js";
import type { GameAction } from "./actions.js";
import type { ClockState } from "./clock.js";
import type { DeckIssue } from "./deck/validate.js";
import type { ResolvedDeck } from "./deck/resolve.js";
import type { RandomDecksConfig } from "./deck/random-decks.js";
import type { CardData, CardInstanceId, GameModeType, GameSettings, GameState, PlayerId } from "./types.js";
import type { GameView } from "./view.js";
import type { VariationElo } from "./progression/compte.js";
import type { SharedTranslations } from "./translations.js";

/**
 * Messages échangés entre l'appli de chaque joueur et l'hôte de la partie,
 * en JSON sur une connexion WebSocket.
 */
/**
 * 2 : partage des traductions de cartes entre joueurs (messages `translations`).
 * 3 : bots des tables en ligne pilotés par l'appli d'un joueur (messages `botTurn` et `botAction`).
 */
export const PROTOCOL_VERSION = 3;

/** Port du serveur local de la partie solo (appli). */
export const DEFAULT_PORT = 47474;

/** Version de l'appli d'un joueur (affichée dans le salon). */
export interface AppVersion {
  /** Numéro de version, ex. `0.1.212`. */
  version: string;
  /** Commit du code, quand il est connu (identifie exactement le code joué). */
  commit?: string;
  /** Version du moteur de règles (`ENGINE_VERSION`) ; absente d'une appli ancienne. */
  engine?: number;
}

/**
 * Deux joueurs peuvent-ils jouer ensemble ? On compare la version du moteur de règles quand les
 * deux la connaissent (deux applis différentes avec le même moteur sont compatibles). Sinon, appli
 * ancienne : on compare le commit quand les deux le connaissent (une appli lancée avec
 * `npm run app` garde le numéro de version du dépôt), sinon le numéro de version.
 */
export function sameAppVersion(a: AppVersion, b: AppVersion): boolean {
  if (a.engine !== undefined && b.engine !== undefined) return a.engine === b.engine;
  if (a.commit && b.commit) return a.commit === b.commit;
  return a.version === b.version;
}

/** Texte court d'une version, ex. `0.1.212 (3fa9c2e)`. */
export function formatAppVersion(v: AppVersion): string {
  const base = v.commit ? `${v.version} (${v.commit.slice(0, 7)})` : v.version;
  return v.engine !== undefined ? `${base}, moteur ${v.engine}` : base;
}

export interface LobbyPlayer {
  id: PlayerId;
  name: string;
  isHost: boolean;
  connected: boolean;
  /** Joueur tenu par l'ordinateur. */
  isBot?: boolean;
  /** Niveau du bot (absent d'un hôte d'avant les niveaux). */
  botLevel?: BotLevel;
  /** Résumé du deck choisi, ou `null` s'il n'a pas encore été envoyé. */
  deck: {
    commanders: string[];
    cardCount: number;
    /** Problèmes de construction pour le mode choisi. */
    issues: DeckIssue[];
    legal: boolean;
    /** Tranche officielle de Commander estimée (2 à 4), absente d'un hôte plus ancien. */
    bracket?: number;
  } | null;
  /** Le joueur a indiqué qu'il est prêt (deck choisi). Toujours vrai pour l'hôte et les bots. */
  ready?: boolean;
  /** Nombre de machinations de sa pioche (modes Archenemy et Supervillain Rumble). */
  schemeCount: number;
  /** Version de son appli (absente pour un bot ou une appli trop ancienne). */
  app?: AppVersion;
  /** Dos de carte qu'il aura en partie (choisi, sinon celui de l'identité de son commandant) ; absent sans deck. */
  sleeve?: string;
  /** Table « deck aléatoire pour tous » : nom du deck tiré pour ce joueur (absent : pas encore tiré). */
  drawnDeck?: string;
  /** Bot d'une table en ligne : le joueur dont l'appli le fait jouer en ce moment (absent : personne de connecté). */
  pilotId?: PlayerId;
}

/** Réglages de la partie choisis par l'hôte dans le salon. */
export interface LobbyConfig {
  mode: GameModeType;
  teams?: PlayerId[][];
  archenemyId?: PlayerId;
  settings?: Partial<GameSettings>;
  /** Accepter les decks non légaux pour le mode (vrai par défaut, entre amis). */
  allowIllegalDecks?: boolean;
  /**
   * Chrono de réflexion : secondes accordées pour chaque décision (priorité,
   * choix…). Absent ou 0 : pas de chrono. Voir `isValidTurnTimer`.
   */
  turnTimerSeconds?: number;
  /**
   * Tranche Commander maximale de la table (1 à 5, voir `deckBracket`) : un deck estimé plus haut est refusé.
   * Absent : aucune limite.
   */
  maxBracket?: number;
  /**
   * Table « deck aléatoire pour tous » (`deck/random-decks.ts`) : réserve et tranche choisies avant le tirage. Les
   * joueurs ne choisissent plus leur deck : l'hôte tire celui de chacun (`assignDecks`).
   */
  randomDecks?: RandomDecksConfig;
  /**
   * Partie Campagne (tables du serveur en ligne seulement) : fixé à l'ouverture de la table, jamais par un client
   * (`configure` le conserve). Les decks doivent venir de la collection du joueur (vérifié par le serveur central),
   * les decks non légaux sont refusés, et le résultat est déclaré au serveur pour verser les pièces.
   */
  campagne?: true;
}

/** Issue d'un joueur humain dans une partie Campagne (voir docs/progression-parties.md). */
export type IssueCampagne = "victoire" | "defaite" | "abandon";

/** Gains d'un joueur à la fin d'une partie Campagne, tels que le serveur les a versés. */
export interface GainCampagne {
  playerId: PlayerId;
  issue: IssueCampagne;
  /** Pièces versées (0 : abandon, ou déjà versées, ou pas de compte). */
  pieces: number;
  /** Variation d'Elo (absente : pas de compte Campagne, ou partie sans adversaire classé). */
  elo?: VariationElo;
}

/** Identifiant du spectateur dans `GameView.viewerId` : ce n'est le nom d'aucun joueur, il ne voit donc que ce que tout le monde voit. */
export const SPECTATOR_ID = "spectateur";

export interface LobbyState {
  players: LobbyPlayer[];
  config: LobbyConfig;
  /** Nombre de plans dans la pioche de plans (variante Planechase). */
  planeCount: number;
  started: boolean;
  maxPlayers: number;
  /** Partie finie : joueurs qui ont demandé la revanche (même table, mêmes joueurs, mêmes decks). */
  rematch?: PlayerId[];
}

/** Ce que montre un signalement (clic molette) : une carte publique ou un joueur. */
export type SignalTarget = { kind: "card"; id: CardInstanceId } | { kind: "player"; id: PlayerId };

/** Durée d'affichage d'un signalement. */
export const SIGNAL_DURATION_MS = 3000;

export type ClientMessage =
  | {
      type: "hello";
      protocol: number;
      name: string;
      /** Jeton reçu lors d'une connexion précédente, pour reprendre sa place. */
      token?: string;
      /** Clé secrète connue seulement de l'appli qui héberge. */
      hostKey?: string;
      /** Version de l'appli du joueur, pour signaler les différences dans le salon. */
      app?: AppVersion;
      /**
       * Tables du serveur en ligne : jeton d'appareil du serveur central (connexion Discord). Le serveur le
       * vérifie avant de transmettre le message à la table ; l'hôte de l'appli l'ignore.
       */
      auth?: string;
      /** Regarder la partie sans y jouer (voir `SPECTATOR_ID`) : jamais de main ni de bibliothèque, aucune action. */
      spectator?: boolean;
    }
  | { type: "setDeck"; deck: ResolvedDeck; schemes?: CardData[] }
  /** Indique qu'on est prêt (impossible sans deck ; changer de deck retire le statut). */
  | { type: "setReady"; ready: boolean }
  /** Dos de carte (sleeve) du joueur, vu des autres (`cleanSleeve`) ; `null` : dos par défaut. */
  | { type: "setSleeve"; sleeve: string | null }
  /** Hôte seulement. */
  | { type: "configure"; config: LobbyConfig; planarDeck?: CardData[] }
  /** Hôte seulement. */
  | { type: "start" }
  /** Hôte seulement, avant le début de la partie. */
  | { type: "kick"; playerId: PlayerId }
  /**
   * Hôte seulement, avant le début de la partie, table « deck aléatoire pour tous » : le deck tiré pour chaque joueur
   * (bots compris), de la tranche choisie et géré à 100 %. `name` : nom du deck, affiché dans le salon.
   */
  | { type: "assignDecks"; decks: { playerId: PlayerId; name: string; deck: ResolvedDeck }[] }
  /** Hôte seulement, avant le début de la partie : ajoute un adversaire joué par l'ordinateur. */
  | { type: "addBot"; deck: ResolvedDeck; level?: BotLevel }
  /** Avant le début de la partie : sa propre pioche de machinations (Archenemy, Supervillain Rumble), à part du deck. */
  | { type: "setSchemes"; schemes: CardData[] }
  /** Hôte seulement, avant le début de la partie : la pioche de machinations d'un bot (Archenemy, 904.13d). */
  | { type: "setBotSchemes"; botId: PlayerId; schemes: CardData[] }
  | { type: "action"; action: GameAction; requestId?: string }
  | { type: "chat"; text: string }
  /** Montre une carte (zone publique) ou un joueur aux autres pendant quelques secondes. */
  | { type: "signal"; target: SignalTarget }
  /** Partie finie : demande la revanche ; elle démarre quand tous les joueurs humains l'ont demandée. */
  | { type: "rematch" }
  /** Traductions trouvées par ce joueur (au plus `TRANSLATIONS_PER_MESSAGE` cartes), transmises aux autres par l'hôte. */
  | { type: "translations"; lang: string; cards: SharedTranslations }
  /** Vote ouvert quand un joueur est déconnecté (tables du serveur en ligne). */
  | { type: "vote"; choice: DisconnectChoice }
  /**
   * Tables en ligne : le coup choisi par l'appli qui pilote ce bot, en réponse à `botTurn` (même `version`).
   * `null` : le bot n'a rien à faire (le serveur applique alors l'action par défaut, comme à la fin du chrono).
   */
  | { type: "botAction"; botId: PlayerId; version: number; action: GameAction | null }
  | { type: "ping" };

export type ServerMessage =
  | { type: "welcome"; playerId: PlayerId; token: string; isHost: boolean; spectator?: boolean }
  | { type: "lobby"; lobby: LobbyState }
  /**
   * Vue de la partie pour ce joueur. Pour alléger les envois, `cardData` ne
   * contient que les cartes pas encore envoyées à ce joueur : le client
   * garde les précédentes en cache.
   */
  | { type: "state"; view: GameView }
  /** Chrono de réflexion : `null` quand il est arrêté (pas de chrono, partie finie). */
  | { type: "clock"; clock: ClockState | null }
  /** Sans chrono : joueurs (bots compris) que la partie attend ; vide quand elle est finie. Déduit de l'état public seulement. */
  | { type: "waiting"; waiting: PlayerId[] }
  | { type: "actionResult"; requestId?: string; ok: boolean; error?: string }
  | { type: "chat"; fromId: PlayerId; fromName: string; text: string; at: number }
  /** Signalement d'un joueur : à afficher environ `SIGNAL_DURATION_MS`. */
  | { type: "signal"; fromId: PlayerId; fromName: string; target: SignalTarget; at: number }
  /** `fatal` : la connexion va être fermée (refus, exclusion…). */
  | { type: "error"; message: string; fatal?: boolean }
  /** Traductions partagées par les autres joueurs (toutes à l'arrivée, puis les nouvelles). */
  | { type: "translations"; lang: string; cards: SharedTranslations }
  /**
   * Vote « attendre / mettre fin » quand un joueur est déconnecté (tables du serveur en ligne) : `vote`
   * nul quand il n'y en a pas (ou plus). `decided` : décision qui vient de clore le vote.
   */
  | { type: "vote"; vote: DisconnectVote | null; decided?: DisconnectChoice }
  /**
   * Tables en ligne : c'est au bot `botId` de jouer, et l'appli qui reçoit ce message le pilote. `state` : la partie
   * telle que le bot la voit (`botStateFor` : cartes cachées sans données, bibliothèques renommées, graine neuve),
   * jamais l'état complet. Réponse attendue : `botAction` avec la même `version`.
   */
  | { type: "botTurn"; botId: PlayerId; level: BotLevel; version: number; state: GameState }
  /** Partie Campagne finie : pièces gagnées par chaque joueur (écran de fin). Renvoyé à une reconnexion. */
  | { type: "campaignGains"; gameId: string; gains: GainCampagne[] }
  | { type: "pong" };

/** Réponse au vote d'un joueur déconnecté. */
export type DisconnectChoice = "attendre" | "terminer";

/** Vote en cours sur une table du serveur en ligne : un ou plusieurs joueurs sont partis. */
export interface DisconnectVote {
  /** Joueurs déconnectés attendus (nom affiché). */
  absent: { id: PlayerId; name: string }[];
  /** Joueurs connectés qui votent. */
  voters: PlayerId[];
  /** Votes déjà exprimés. */
  votes: Partial<Record<PlayerId, DisconnectChoice>>;
  /** Heure (serveur) d'ouverture du vote. */
  openedAt: number;
}

export function websocketUrl(host: string, port: number): string {
  return `ws://${host}:${port}`;
}
