import type { BotLevel } from "./ia/niveaux.js";
import type { GameAction } from "./actions.js";
import type { ClockState } from "./clock.js";
import type { DeckIssue } from "./deck/validate.js";
import type { ResolvedDeck } from "./deck/resolve.js";
import type { CardData, GameModeType, GameSettings, GameState, PlayerId } from "./types.js";
import type { GameView } from "./view.js";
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

/** Port utilisé par défaut pour héberger une partie. */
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
  /** Nombre de machinations (mode Archenemy). */
  schemeCount: number;
  /** Version de son appli (absente pour un bot ou une appli trop ancienne). */
  app?: AppVersion;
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
}

export interface LobbyState {
  players: LobbyPlayer[];
  config: LobbyConfig;
  /** Nombre de plans dans la pioche de plans (variante Planechase). */
  planeCount: number;
  started: boolean;
  maxPlayers: number;
}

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
    }
  | { type: "setDeck"; deck: ResolvedDeck; schemes?: CardData[] }
  /** Indique qu'on est prêt (impossible sans deck ; changer de deck retire le statut). */
  | { type: "setReady"; ready: boolean }
  /** Hôte seulement. */
  | { type: "configure"; config: LobbyConfig; planarDeck?: CardData[] }
  /** Hôte seulement. */
  | { type: "start" }
  /** Hôte seulement, avant le début de la partie. */
  | { type: "kick"; playerId: PlayerId }
  /** Hôte seulement, avant le début de la partie : ajoute un adversaire joué par l'ordinateur. */
  | { type: "addBot"; deck: ResolvedDeck; level?: BotLevel }
  | { type: "action"; action: GameAction; requestId?: string }
  | { type: "chat"; text: string }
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
  | { type: "welcome"; playerId: PlayerId; token: string; isHost: boolean }
  | { type: "lobby"; lobby: LobbyState }
  /**
   * Vue de la partie pour ce joueur. Pour alléger les envois, `cardData` ne
   * contient que les cartes pas encore envoyées à ce joueur : le client
   * garde les précédentes en cache.
   */
  | { type: "state"; view: GameView }
  /** Chrono de réflexion : `null` quand il est arrêté (pas de chrono, partie finie). */
  | { type: "clock"; clock: ClockState | null }
  | { type: "actionResult"; requestId?: string; ok: boolean; error?: string }
  | { type: "chat"; fromId: PlayerId; fromName: string; text: string; at: number }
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

// ---------------------------------------------------------------------------
// Code de connexion : l'adresse IPv4 et le port de l'hôte, en 10 caractères
// faciles à dicter (alphabet de Crockford, sans I, L, O ni U).

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function encodeJoinCode(ip: string, port: number): string {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    throw new Error(`Adresse IPv4 invalide : ${ip}`);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Port invalide : ${port}`);
  let value = 0n;
  for (const p of [...parts, port >> 8, port & 0xff]) value = (value << 8n) | BigInt(p);
  let code = "";
  for (let i = 0; i < 10; i++) {
    code = ALPHABET[Number(value & 31n)]! + code;
    value >>= 5n;
  }
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/**
 * Retrouve l'adresse de l'hôte à partir d'un code de connexion, ou d'une
 * adresse tapée telle quelle (« 192.168.1.20 », « 82.64.1.2:47474 »).
 */
export function decodeJoinCode(input: string): { host: string; port: number } {
  const text = input.trim();
  const address = /^([\w.-]+)(?::(\d+))?$/.exec(text);
  if (address && (text.includes(".") || text.includes(":") || text === "localhost")) {
    return { host: address[1]!, port: address[2] ? Number(address[2]) : DEFAULT_PORT };
  }
  const clean = text
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
  if (clean.length !== 10 || [...clean].some((c) => !ALPHABET.includes(c))) {
    throw new Error("Code de connexion invalide.");
  }
  let value = 0n;
  for (const c of clean) value = (value << 5n) | BigInt(ALPHABET.indexOf(c));
  const bytes: number[] = [];
  for (let i = 0; i < 6; i++) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }
  const port = (bytes[4]! << 8) | bytes[5]!;
  if (port === 0) throw new Error("Code de connexion invalide.");
  return { host: bytes.slice(0, 4).join("."), port };
}

export function websocketUrl(host: string, port: number): string {
  return `ws://${host}:${port}`;
}
