import { randomBytes, randomUUID } from "node:crypto";
import {
  bracketLimitProblem,
  deckBracket,
  isValidMaxBracket,
  isValidRandomDecks,
  deckFullySupported,
  cardSupport,
  applyAction,
  BOT_LEVELS,
  botStateFor,
  restoreBotAction,
  chooseBotAction,
  chooseLevelAction,
  DEFAULT_BOT_LEVEL,
  isBotLevel,
  type BotLevel,
  type GameAction,
  isValidTurnTimer,
  playersOnClock,
  timeoutAction,
  type ClockState,
  createGame,
  buildRecap,
  evaluateOutcome,
  formatForMode,
  GAME_MODES,
  isDeckLegal,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  SPECTATOR_ID,
  upgradeGame,
  validateCommanderDeck,
  schemeDeckProblem,
  viewFor,
  withLayerScope,
  type AppVersion,
  randomSeed,
  type CardData,
  type IssueCampagne,
  type CardVerifier,
  type ClientMessage,
  type GameActionRecord,
  type GameLogFile,
  type GameState,
  ENGINE_VERSION,
  type GameSummary,
  type CardSupportNote,
  type TurnSnapshot,
  type LobbyConfig,
  type LobbyState,
  type DisconnectChoice,
  type DisconnectVote,
  type PlayerId,
  type ResolvedDeck,
  type ServerMessage,
  chunkTranslations,
  cleanSleeve,
  defaultSleeve,
  cleanTranslations,
  TranslationPool,
  type SignalTarget,
} from "@magic-trims/core";
import { resultatCampagne, type OptionsCampagne, type ResultatCampagne } from "./campagne.js";

/** Nombre d'entrées du journal envoyées à chaque mise à jour (tout le journal au premier envoi d'une connexion). */
const LOG_WINDOW = 150;
/** Spectateurs au plus par table. */
const MAX_SPECTATORS = 8;
const MAX_NAME_LENGTH = 24;
const MAX_CHAT_LENGTH = 500;
const MAX_DECK_ENTRIES = 300;
/** Journal de partie : au plus ce nombre d'actions acceptées, et de refus (les refus sont rares et précieux pour un bug). */
const MAX_RECORDED_ACTIONS = 60_000;
const MAX_RECORDED_REFUSALS = 500;
const MAX_TIMELINE = 2_000;

/**
 * Ce que l'hôte note pendant la partie pour le journal envoyé au serveur
 * central : graine des mélanges, actions reçues, temps de jeu.
 */
export interface GameRecord {
  seed: number;
  actions: GameActionRecord[];
  /** Temps de jeu de l'hôte avant la dernière reprise de la partie. */
  elapsedMs: number;
  /** Le résultat a déjà été remis à `onGameOver` (ou à `onBotGame`). */
  reported?: boolean;
  /** Partie Campagne : résultat déclaré au serveur (`paiements` : ce qu'il a versé ; absent tant que ce n'est pas fait). */
  /** Table Campagne : joueurs qui ont choisi de conceder (le moteur marque aussi « parti » tout joueur éliminé, ce qui n'est pas un abandon). */
  conceders?: PlayerId[];
  campagne?: { resultat: ResultatCampagne; gains?: { playerId: PlayerId; issue: IssueCampagne; pieces: number }[] };
  /** Un instantané au début de chaque tour (analyse des parties). */
  timeline?: TurnSnapshot[];
  /** État juste après la mise en place et version du moteur : de quoi revoir la partie (`GameLogFile.start`). */
  start?: { engine: number; state: GameState };
}

/** Une partie terminée entre vrais joueurs : de quoi remplir l'historique du groupe. */
export interface GameReport {
  summary: GameSummary;
  log: GameLogFile;
}

interface HostedPlayer {
  id: PlayerId;
  name: string;
  /** Secret qui permet de reprendre sa place après une déconnexion. */
  token: string;
  isHost: boolean;
  deck: ResolvedDeck | null;
  /** Prêt à jouer (deck choisi) ; retiré quand le deck change. */
  ready?: boolean;
  /** Table « deck aléatoire pour tous » : nom du deck tiré pour ce joueur (absent : pas encore tiré). */
  drawnDeck?: string;
  /** Dos de carte choisi (validé par `cleanSleeve`). */
  sleeve?: string;
  schemes: CardData[];
  connId: string | null;
  /** Joueur tenu par l'ordinateur (pas de connexion). */
  isBot?: boolean;
  /** Niveau du bot (absent : `DEFAULT_BOT_LEVEL`, sauvegardes d'avant les niveaux). */
  botLevel?: BotLevel;
  /** Version de l'appli, reçue à chaque connexion. */
  app?: AppVersion;
  /**
   * Tables du serveur en ligne : membre du groupe (serveur central) assis à cette place. Il la reprend à
   * chaque connexion vérifiée, quel que soit l'appareil ; personne d'autre ne peut la prendre.
   */
  account?: string;
}

/** Identité vérifiée d'une connexion (tables du serveur en ligne : membre du groupe Discord). */
export interface ConnectionIdentity {
  /** Identifiant du membre dans le serveur central. */
  account: string;
  /** Nom du membre dans le groupe : c'est celui affiché à la table. */
  name: string;
}

/** Ce qu'une liste de tables montre d'une table (sans rien de secret). */
export interface HostSummary {
  mode: LobbyConfig["mode"];
  maxPlayers: number;
  /** Tranche Commander maximale de la table (absente : aucune limite). */
  maxBracket?: number;
  players: { name: string; connected: boolean; account?: string; isHost: boolean }[];
  /** Spectateurs connectés (ils ne prennent aucune place). */
  spectators: number;
}

/** Tout ce qu'il faut pour reprendre une partie (sauvegarde sur disque). */
export interface HostSnapshot {
  format: 1;
  gameId: string;
  /** Clé de l'hôte, pour que l'appli qui héberge reprenne sa place. */
  hostKey: string;
  players: Omit<HostedPlayer, "connId">[];
  config: LobbyConfig;
  planarDeck: CardData[];
  game: GameState | null;
  /** Journal en cours (absent des anciennes sauvegardes). */
  record?: GameRecord;
  savedAt: number;
}

export interface GameHostOptions {
  /** Clé que seule l'appli qui héberge connaît. */
  hostKey: string;
  gameId?: string;
  /** Graine des mélanges (tests). */
  seed?: number;
  /** Appelé après chaque changement à sauvegarder. */
  onChange?: (snapshot: HostSnapshot) => void;
  /** Délai entre deux actions d'un bot, en millisecondes (800 par défaut ; `null` : pas de bots automatiques, pour les tests). */
  botDelayMs?: number | null;
  /** Version de l'appli de l'hôte, pour le journal de partie. */
  app?: AppVersion;
  /**
   * Appelé une seule fois, quand la partie a un vainqueur (ou une égalité).
   * Jamais appelé si un bot est à la table : l'historique ne garde que les parties entre vrais joueurs.
   */
  onGameOver?: (report: GameReport) => void;
  /**
   * Parties contre des bots : journal complet pour l'analyse, à garder en local
   * (jamais dans l'historique du groupe). Appelé une seule fois, à la fin de la
   * partie, ou à la fermeture de l'hôte (`log.finished === false`).
   */
  onBotGame?: (report: GameReport) => void;
  /**
   * Fait réfléchir un bot hors du fil principal (threads de l'appli) : rend son coup, ou `null`. Absent : le bot
   * réfléchit sur ce thread (tests, serveur en ligne de commande), une seule décision à la fois.
   */
  botThinker?: BotThinker;
  /**
   * Vérifie que les cartes envoyées par un autre joueur ont bien le texte de Scryfall. Absent : pas de
   * vérification (tests, serveur en ligne de commande). Jamais appliqué au deck de l'hôte ni à ses bots.
   */
  cardVerifier?: CardVerifier;
  /**
   * Table Campagne du serveur en ligne : vérification des decks contre la collection et déclaration du résultat
   * (`campagne.ts`). La table est alors créée avec `config.campagne`.
   */
  campaign?: OptionsCampagne;
  /** Tables du serveur en ligne : le deck de l'hôte de la table est vérifié comme les autres (personne n'y est l'arbitre). */
  verifyHostDeck?: boolean;
  /** Délai avant de réessayer de verser les gains Campagne (30 s par défaut ; tests). */
  campaignRetryMs?: number;
  /**
   * Tables du serveur en ligne : le serveur ne fait pas réfléchir les bots (décision du user, trop de CPU). Chaque
   * fois que la partie attend un bot, il envoie à l'appli d'un joueur connecté (le pilote : le créateur de la table
   * s'il est là, sinon le premier joueur connecté) la partie telle que le bot la voit (`botStateFor`, jamais l'état
   * complet), et applique le coup qu'elle renvoie. Coup refusé, absent ou trop tardif : l'action par défaut du
   * chrono (`timeoutAction`). Voir docs/serveur-maison.md. Absent : l'hôte fait réfléchir ses bots.
   */
  remoteBots?: {
    /** Délai de réponse du pilote avant l'action par défaut (45 s par défaut ; le niveau Expert réfléchit 6 s). */
    replyMs?: number;
  };
  /**
   * Tables du serveur en ligne : le membre qui a ouvert la table en est l'hôte, depuis n'importe quel
   * appareil (en plus de la clé d'hôte).
   */
  hostAccount?: string;
  /**
   * Tables du serveur en ligne : quand un joueur est déconnecté pendant la partie, les autres votent pour
   * l'attendre ou mettre fin à la partie (décision du user, docs/serveur-maison.md). Absent : pas de
   * vote (hôte de l'appli : on attend toujours).
   */
  disconnectVote?: {
    /** Délai avant d'ouvrir le vote (30 s par défaut : une reconnexion rapide n'en déclenche pas). */
    graceMs?: number;
    /** Après « attendre », délai avant de revoter si le joueur n'est toujours pas revenu (5 min par défaut). */
    retryMs?: number;
    /** Les joueurs ont voté pour mettre fin à la partie : la table doit être fermée. */
    onEnd: (absentNames: string[]) => void;
  };
}

/**
 * Coup demandé au pilote d'un bot (`remoteBots`). `aliases` : vrais identifiants des cartes renommées dans l'état
 * envoyé (gardés ici, jamais envoyés). `stuck` : même l'action par défaut a été refusée à cette version, on ne
 * redemande plus tant que la partie ne change pas.
 */
interface BotRequest {
  version: number;
  pilotConnId: string;
  aliases: Record<string, string>;
  timer: ReturnType<typeof setTimeout> | null;
  stuck?: boolean;
}

/** Réflexion d'un bot ailleurs que sur le fil principal (voir `GameHostOptions.botThinker`). */
export type BotThinker = (game: GameState, botId: PlayerId, level: BotLevel) => Promise<GameAction | null>;

type Send = (msg: ServerMessage) => void;

/**
 * L'arbitre de la partie : il tient le salon puis l'état de la partie,
 * valide les actions et envoie à chaque joueur ce qu'il a le droit de voir.
 *
 * Il ne connaît rien du réseau : le serveur lui passe des connexions
 * (un identifiant et une fonction d'envoi) et les messages reçus.
 */
export class GameHost {
  readonly hostKey: string;
  private currentGameId: string;
  private players: HostedPlayer[] = [];
  private config: LobbyConfig = { mode: "freeForAll" };
  private planarDeck: CardData[] = [];
  private game: GameState | null = null;
  private readonly connections = new Map<string, { send: Send; playerId: PlayerId | null; identity?: ConnectionIdentity; spectator?: boolean; spectatorName?: string }>();
  /** Cartes dont les données ont déjà été envoyées, par joueur. */
  private readonly sentCards = new Map<PlayerId, Set<string>>();
  /** Traductions de cartes partagées par les joueurs (en mémoire, pour toute la session). */
  private readonly translations = new TranslationPool();
  /** Numéro de la dernière vérification de deck lancée, par joueur. */
  private readonly deckTickets = new Map<PlayerId, number>();
  /** Même principe pour les pioches de machinations. */
  private readonly schemeTickets = new Map<PlayerId, number>();
  private botTimer: ReturnType<typeof setTimeout> | null = null;
  /** Un bot réfléchit dans un thread (`botThinker`) : pas d'autre réflexion lancée en même temps. */
  private botThinking = false;
  /** Incrémenté à l'arrêt des bots : une réflexion en cours à ce moment est oubliée. */
  private botEpoch = 0;
  /** Bots pilotés à distance (`remoteBots`) : la demande en cours pour chaque bot. */
  private readonly botRequests = new Map<PlayerId, BotRequest>();
  /** Chrono de réflexion : échéance (heure de l'hôte) et joueurs attendus. */
  private clockTimer: ReturnType<typeof setTimeout> | null = null;
  private deadline: number | null = null;
  private waiting: PlayerId[] = [];
  private record: GameRecord | null = null;
  /** Vote en cours sur un joueur déconnecté (`disconnectVote`). */
  private vote: { absent: PlayerId[]; votes: Map<PlayerId, DisconnectChoice>; openedAt: number } | null = null;
  /** Heure à laquelle ouvrir le vote si quelqu'un est toujours absent. */
  private voteDue: number | null = null;
  private voteTimer: ReturnType<typeof setTimeout> | null = null;
  /** Partie arrêtée par vote : plus rien n'est accepté. */
  private endedByVote = false;
  private campaignTimer: ReturnType<typeof setTimeout> | null = null;
  /** Fin de partie : joueurs qui ont demandé la revanche. */
  private readonly rematchVotes = new Set<PlayerId>();
  /** Membres retirés du salon par l'hôte (tables en ligne) : ils ne peuvent pas revenir. */
  private readonly kickedAccounts = new Set<string>();
  /** Début de la session de jeu de l'hôte en cours (pour le temps de jeu). */
  private sessionStart = Date.now();

  constructor(private readonly options: GameHostOptions) {
    this.hostKey = options.hostKey;
    this.currentGameId = options.gameId ?? randomUUID();
    if (options.campaign) this.config = { mode: "freeForAll", campagne: true, allowIllegalDecks: false };
  }

  /** Identifiant de la partie en cours (une revanche en ouvre une nouvelle). */
  get gameId(): string {
    return this.currentGameId;
  }

  /** Reprend une partie sauvegardée. Tous les joueurs sont déconnectés. */
  static restore(snapshot: HostSnapshot, options: GameHostOptions): GameHost {
    const host = new GameHost({ ...options, gameId: snapshot.gameId });
    host.players = snapshot.players.map((p) => ({ ...p, connId: null }));
    host.config = snapshot.config;
    host.planarDeck = snapshot.planarDeck;
    host.game = snapshot.game ? upgradeGame(snapshot.game) : snapshot.game;
    if (host.game) {
      // Une sauvegarde d'avant le journal : on repart d'un journal vide, sans graine connue.
      host.record = snapshot.record ? structuredClone(snapshot.record) : { seed: host.game.rngState, actions: [], elapsedMs: 0, reported: false };
      host.record.elapsedMs = snapshot.record?.elapsedMs ?? 0;
    }
    host.scheduleBots();
    host.updateClock(null);
    host.reviewAbsences();
    host.retryCampaign();
    return host;
  }

  get started(): boolean {
    return this.game !== null;
  }

  /** État complet de la partie (pour les tests et l'outillage de l'hôte). */
  get state(): GameState | null {
    return this.game;
  }

  snapshot(): HostSnapshot {
    return {
      format: 1,
      gameId: this.gameId,
      hostKey: this.hostKey,
      players: this.players.map(({ connId: _connId, ...p }) => structuredClone(p)),
      config: structuredClone(this.config),
      planarDeck: this.planarDeck,
      game: this.game,
      ...(this.record ? { record: { ...this.record, elapsedMs: this.elapsedMs() } } : {}),
      savedAt: Date.now(),
    };
  }

  /** Nouvelle connexion. `identity` : membre vérifié par le serveur en ligne (absent sur l'hôte de l'appli). */
  connect(connId: string, send: Send, identity?: ConnectionIdentity): void {
    this.connections.set(connId, { send, playerId: null, ...(identity ? { identity } : {}) });
  }

  /** Mode, places et connexions, pour la liste des tables du serveur en ligne. */
  summary(): HostSummary {
    return {
      mode: this.config.mode,
      maxPlayers: MAX_PLAYERS,
      ...(this.config.maxBracket !== undefined ? { maxBracket: this.config.maxBracket } : {}),
      players: this.players.map((p) => ({
        name: p.name,
        connected: p.isBot === true || p.connId !== null,
        isHost: p.isHost,
        ...(p.account ? { account: p.account } : {}),
      })),
      spectators: this.spectatorIds().length,
    };
  }

  disconnect(connId: string): void {
    const conn = this.connections.get(connId);
    this.connections.delete(connId);
    this.sentCards.delete(SPECTATOR_ID + connId);
    const player = conn?.playerId ? this.player(conn.playerId) : undefined;
    if (player && player.connId === connId) {
      player.connId = null;
      this.broadcastLobby();
      this.reviewAbsences();
      // Bots pilotés à distance : ses demandes en cours passent au joueur suivant.
      if (this.options.remoteBots) this.scheduleBots();
    }
  }

  /** Traite un message reçu d'une connexion. */
  receive(connId: string, raw: unknown): void {
    const conn = this.connections.get(connId);
    if (!conn) return;
    try {
      const msg = parseMessage(raw);
      if (msg.type === "hello") return this.hello(connId, msg);
      if (msg.type === "ping") return conn.send({ type: "pong" });
      // Un spectateur regarde seulement : aucune autre commande, quelle qu'elle soit.
      if (conn.spectator) {
        // Seule la discussion leur est ouverte (ils écrivent aux joueurs et aux autres spectateurs).
        if (msg.type === "chat") return this.spectatorChat(conn, msg.text);
        // Envoyées d'office par les applis réglées en français, sans geste du joueur : ignorées, sans message d'erreur.
        if (msg.type === "translations") return;
        throw new HostError("Un spectateur ne peut rien faire dans la partie.");
      }
      if (this.endedByVote) throw new HostError("La partie a été arrêtée par vote.");
      const player = conn.playerId ? this.player(conn.playerId) : undefined;
      if (!player || player.connId !== connId) {
        throw new HostError("Présente-toi d'abord.");
      }
      switch (msg.type) {
        case "setDeck":
          return this.setDeck(player, msg.deck, msg.schemes);
        case "setSleeve": {
          const sleeve = cleanSleeve(msg.sleeve);
          if (sleeve) player.sleeve = sleeve;
          else delete player.sleeve;
          // Au salon, les autres voient tout de suite le dos choisi ; en partie, il vaudra pour la suivante.
          if (!this.started) this.broadcastLobby();
          return this.changed();
        }
        case "setReady":
          return this.setReady(player, msg.ready);
        case "configure":
          return this.configure(player, msg.config, msg.planarDeck);
        case "start":
          return this.start(player);
        case "kick":
          return this.kick(player, msg.playerId);
        case "addBot":
          return this.addBot(player, msg.deck, msg.level);
        case "setSchemes":
          return this.setSchemes(player, msg.schemes);
        case "setBotSchemes":
          return this.setBotSchemes(player, msg.botId, msg.schemes);
        case "assignDecks":
          return this.assignDecks(player, msg.decks);
        case "chat":
          return this.chat(player, msg.text);
        case "signal":
          return this.signal(player, msg.target);
        case "rematch":
          return this.askRematch(player);
        case "action":
          return this.action(player, msg.action, msg.requestId);
        case "translations":
          return this.shareTranslations(player, msg.lang, msg.cards);
        case "vote":
          return this.castVote(player, msg.choice);
        case "botAction":
          return this.remoteBotAction(player, msg.botId, msg.version, msg.action);
      }
    } catch (err) {
      const message = err instanceof HostError ? err.message : "Message invalide.";
      conn.send({ type: "error", message });
    }
  }

  // -------------------------------------------------------------------------

  private hello(connId: string, msg: Extract<ClientMessage, { type: "hello" }>): void {
    const conn = this.connections.get(connId)!;
    if (msg.protocol !== PROTOCOL_VERSION) {
      return conn.send({
        type: "error",
        fatal: true,
        message: "Ta version de l'appli n'est pas la même que celle de l'hôte. Mettez-vous tous à jour.",
      });
    }

    if (msg.spectator === true) return this.helloSpectator(connId, msg, conn);
    // Une même connexion ne change pas de rôle en cours de route.
    if (conn.spectator) return conn.send({ type: "error", fatal: true, message: "Tu regardes déjà cette partie." });
    const identity = conn.identity;
    let player: HostedPlayer | undefined;
    let wantsHost: boolean;
    if (identity) {
      // Table en ligne : la place suit le membre vérifié, pas le jeton ni la clé de l'appareil.
      if (this.kickedAccounts.has(identity.account)) {
        return conn.send({ type: "error", fatal: true, message: "L'hôte t'a retiré de cette table." });
      }
      player = this.players.find((p) => p.account === identity.account);
      wantsHost = identity.account === this.options.hostAccount && !this.players.some((p) => p.isHost && p !== player);
    } else {
      player = msg.token ? this.players.find((p) => p.token === msg.token) : undefined;
      wantsHost = msg.hostKey !== undefined && msg.hostKey === this.hostKey;
      if (!player && wantsHost) player = this.players.find((p) => p.isHost);
    }

    if (!player) {
      if (this.started) {
        return conn.send({ type: "error", fatal: true, message: "La partie a déjà commencé." });
      }
      if (this.players.length >= MAX_PLAYERS) {
        return conn.send({ type: "error", fatal: true, message: `La table est pleine (${MAX_PLAYERS} joueurs).` });
      }
      player = {
        id: `p${randomBytes(4).toString("hex")}`,
        name: this.uniqueName(cleanName(identity ? identity.name : msg.name)),
        token: randomBytes(16).toString("hex"),
        isHost: wantsHost,
        deck: null,
        schemes: [],
        connId: null,
        ...(identity ? { account: identity.account } : {}),
      };
      // L'hôte est toujours affiché en premier.
      if (wantsHost) this.players.unshift(player);
      else this.players.push(player);
    }

    // Une seule connexion par joueur : la plus récente remplace l'ancienne.
    if (player.connId && player.connId !== connId) {
      const old = this.connections.get(player.connId);
      old?.send({ type: "error", fatal: true, message: "Tu t'es connecté depuis un autre endroit." });
      if (old) old.playerId = null;
    }
    player.connId = connId;
    conn.playerId = player.id;
    const app = cleanAppVersion(msg.app);
    if (app) player.app = app;
    else delete player.app;
    this.sentCards.delete(player.id);

    conn.send({ type: "welcome", playerId: player.id, token: player.token, isHost: player.isHost });
    this.broadcastLobby();
    if (this.game) this.sendState(player);
    const gains = this.record?.campagne?.gains;
    if (gains) this.sendTo(player, { type: "campaignGains", gameId: this.record!.campagne!.resultat.id, gains });
    if (this.deadline !== null) this.sendTo(player, { type: "clock", clock: this.clockState() });
    else if (this.waiting.length > 0) this.sendTo(player, { type: "waiting", waiting: this.waiting });
    for (const [lang, cards] of this.translations.byLang()) {
      for (const chunk of chunkTranslations(cards)) this.sendTo(player, { type: "translations", lang, cards: chunk });
    }
    this.changed();
    // Un vote en cours est renvoyé à tous (le nouvel arrivant compris, et la liste des votants change).
    this.reviewAbsences();
    // Bots pilotés à distance : le pilote a peut-être changé (le créateur revient), ou il n'y en avait pas.
    if (this.options.remoteBots) this.scheduleBots();
  }

  /**
   * Un spectateur regarde une partie commencée : il reçoit la vue d'un « joueur » qui n'existe pas (`SPECTATOR_ID`),
   * donc seulement ce que tout le monde voit (jamais une main, une bibliothèque, ni une carte face cachée), calculée
   * ici, côté serveur. Il n'a pas de place, ne peut pas agir (il peut écrire dans la discussion), et ne reçoit ni le salon ni les decks.
   */
  private helloSpectator(connId: string, msg: Extract<ClientMessage, { type: "hello" }>, conn: { send: Send; playerId: PlayerId | null; identity?: ConnectionIdentity; spectator?: boolean; spectatorName?: string }): void {
    const refuse = (message: string) => conn.send({ type: "error", fatal: true, message });
    if (conn.playerId) return refuse("Tu joues déjà à cette table.");
    if (this.endedByVote) return refuse("La partie a été arrêtée par vote.");
    if (!this.game) return refuse("La partie n'a pas encore commencé : tu pourras la regarder une fois lancée.");
    if (conn.identity && this.players.some((p) => p.account === conn.identity!.account)) {
      return refuse("Tu es assis à cette table : reprends ta place au lieu de regarder.");
    }
    if (!conn.spectator && this.spectatorIds().length >= MAX_SPECTATORS) return refuse("Il y a déjà trop de spectateurs à cette table.");
    conn.spectator = true;
    conn.spectatorName = cleanName(conn.identity ? conn.identity.name : msg.name);
    this.sentCards.delete(SPECTATOR_ID + connId);
    conn.send({ type: "welcome", playerId: SPECTATOR_ID, token: "", isHost: false, spectator: true });
    this.sendSpectatorState(connId);
    if (this.deadline !== null) conn.send({ type: "clock", clock: this.clockState() });
    else if (this.waiting.length > 0) conn.send({ type: "waiting", waiting: this.waiting });
    for (const [lang, cards] of this.translations.byLang()) {
      for (const chunk of chunkTranslations(cards)) conn.send({ type: "translations", lang, cards: chunk });
    }
  }

  private spectatorIds(): string[] {
    return [...this.connections].filter(([, c]) => c.spectator).map(([id]) => id);
  }

  private sendSpectatorState(connId: string): void {
    const conn = this.connections.get(connId);
    if (!conn?.spectator || !this.game) return;
    const key = SPECTATOR_ID + connId;
    const view = viewFor(this.game, SPECTATOR_ID);
    view.spectator = true;
    let sent = this.sentCards.get(key);
    const firstSend = !sent;
    if (!sent) this.sentCards.set(key, (sent = new Set()));
    const fresh: Record<string, CardData> = {};
    for (const [id, data] of Object.entries(view.cardData)) {
      if (!sent.has(id)) {
        fresh[id] = data;
        sent.add(id);
      }
    }
    view.cardData = fresh;
    if (!firstSend) view.log = view.log.slice(-LOG_WINDOW);
    conn.send({ type: "state", view });
  }

  private setDeck(player: HostedPlayer, deck: ResolvedDeck, schemes: CardData[] | undefined): void {
    this.assertLobby();
    if (this.config.randomDecks) throw new HostError("Les decks de cette table sont tirés au sort par l'hôte.");
    if (!isDeck(deck)) throw new HostError("Deck invalide.");
    if (schemes !== undefined && (!Array.isArray(schemes) || schemes.length > 100)) {
      throw new HostError("Pioche de machinations invalide.");
    }
    const schemeProblem = schemes?.length ? schemeDeckProblem(schemes) : null;
    if (schemeProblem) throw new HostError(schemeProblem);
    assertPlayable(deck);
    this.assertBracket(deck);
    this.assertCampaignDeck(player, [...deck.commanders, ...deck.cards.map((e) => e.card), ...(schemes ?? [])]);
    const verifier = this.options.cardVerifier;
    if (!verifier || (player.isHost && !this.options.verifyHostDeck)) return this.storeDeck(player, deck, schemes);
    // Les cartes d'un autre joueur sont comparées à Scryfall avant d'être acceptées ; une seule
    // vérification compte par joueur (un deck plus récent annule celui en cours de vérification).
    const ticket = (this.deckTickets.get(player.id) ?? 0) + 1;
    this.deckTickets.set(player.id, ticket);
    const cards = [...deck.commanders, ...deck.cards.map((e) => e.card), ...(schemes ?? [])];
    void verifier(cards)
      .then((problem) => problem, () => "Impossible de vérifier les cartes du deck.")
      .then((problem) => {
        if (this.deckTickets.get(player.id) !== ticket || !this.players.includes(player)) return;
        try {
          if (problem) throw new HostError(problem);
          this.assertLobby();
          this.storeDeck(player, deck, schemes);
        } catch (err) {
          this.sendTo(player, { type: "error", message: err instanceof HostError ? err.message : "Deck refusé." });
        }
      });
  }

  /**
   * Table « deck aléatoire pour tous » : l'hôte envoie le deck tiré pour chaque joueur (bots compris). Chaque deck doit
   * être géré à 100 % et de la tranche choisie ; les joueurs sont alors prêts. Rien n'est changé si un deck est refusé.
   */
  private assignDecks(player: HostedPlayer, decks: unknown): void {
    this.assertHost(player);
    this.assertLobby();
    const random = this.config.randomDecks;
    if (!random) throw new HostError("Cette table ne tire pas les decks au sort.");
    if (!Array.isArray(decks) || decks.length === 0 || decks.length > MAX_PLAYERS) throw new HostError("Tirage invalide.");
    const assigned = new Map<PlayerId, { name: string; deck: ResolvedDeck }>();
    for (const entry of decks as { playerId?: unknown; name?: unknown; deck?: unknown }[]) {
      const target = typeof entry?.playerId === "string" ? this.player(entry.playerId) : undefined;
      if (!target || assigned.has(target.id)) throw new HostError("Tirage invalide : joueur inconnu.");
      if (!isDeck(entry.deck)) throw new HostError("Deck invalide.");
      assertPlayable(entry.deck);
      this.assertBracket(entry.deck);
      if (deckBracket(entry.deck).bracket !== random.bracket) throw new HostError(`Le deck tiré pour ${target.name} n'est pas de la tranche ${random.bracket}.`);
      const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 80) : entry.deck.commanders.map((c) => c.name).join(" & ");
      assigned.set(target.id, { name, deck: entry.deck });
    }
    const store = () => {
      for (const [id, { name, deck }] of assigned) {
        const target = this.player(id);
        if (!target) continue;
        target.deck = deck;
        target.drawnDeck = name;
        target.ready = true;
      }
      this.broadcastLobby();
      this.changed();
    };
    const verifier = this.options.cardVerifier;
    if (!verifier || !this.options.verifyHostDeck) return store();
    const ticket = (this.deckTickets.get(player.id) ?? 0) + 1;
    this.deckTickets.set(player.id, ticket);
    const cards = [...assigned.values()].flatMap(({ deck }) => [...deck.commanders, ...deck.cards.map((e) => e.card)]);
    void verifier(cards)
      .then((problem) => problem, () => "Impossible de vérifier les cartes des decks.")
      .then((problem) => {
        if (this.deckTickets.get(player.id) !== ticket) return;
        try {
          if (problem) throw new HostError(problem);
          this.assertLobby();
          store();
        } catch (err) {
          this.sendTo(player, { type: "error", message: err instanceof HostError ? err.message : "Tirage refusé." });
        }
      });
  }

  private storeDeck(player: HostedPlayer, deck: ResolvedDeck, schemes: CardData[] | undefined): void {
    player.deck = deck;
    // Sans machinations dans le message, celles déjà choisies restent : changer de deck ne vide pas la pioche.
    if (schemes !== undefined) player.schemes = schemes;
    player.ready = false;
    this.broadcastLobby();
    this.changed();
  }

  /** Archenemy, Supervillain Rumble : le joueur choisit sa pioche de machinations (904.13d), à part de son deck. */
  private setSchemes(player: HostedPlayer, schemes: CardData[]): void {
    this.assertLobby();
    if (!Array.isArray(schemes) || schemes.length > 100) throw new HostError("Pioche de machinations invalide.");
    const problem = schemeDeckProblem(schemes);
    if (problem) throw new HostError(problem);
    const store = () => {
      player.schemes = schemes;
      this.broadcastLobby();
      this.changed();
    };
    const verifier = this.options.cardVerifier;
    if (!verifier || (player.isHost && !this.options.verifyHostDeck)) return store();
    const ticket = (this.schemeTickets.get(player.id) ?? 0) + 1;
    this.schemeTickets.set(player.id, ticket);
    void verifier(schemes)
      .then((refused) => refused, () => "Impossible de vérifier les machinations.")
      .then((refused) => {
        if (this.schemeTickets.get(player.id) !== ticket || !this.players.includes(player)) return;
        try {
          if (refused) throw new HostError(refused);
          this.assertLobby();
          store();
        } catch (err) {
          this.sendTo(player, { type: "error", message: err instanceof HostError ? err.message : "Pioche de machinations refusée." });
        }
      });
  }

  /** Table Campagne : les cartes d'un humain doivent être dans sa collection (vérifié par le serveur central). */
  private assertCampaignDeck(player: HostedPlayer, cards: CardData[]): void {
    const campaign = this.options.campaign;
    if (!campaign || !this.config.campagne || player.isBot || !player.account) return;
    const manquantes = campaign.cartesManquantes(player.account, cards.map((c) => c.name));
    if (manquantes === null) throw new HostError("Choisis d'abord ton préconstruit de départ dans la Campagne.");
    if (manquantes.length > 0) {
      throw new HostError(`Cartes absentes de ta collection : ${manquantes.slice(0, 10).join(", ")}${manquantes.length > 10 ? "…" : ""}`);
    }
  }

  /** Refuse un deck estimé au-dessus de la tranche maximale de la table. */
  private assertBracket(deck: ResolvedDeck): void {
    const problem = bracketLimitProblem(deckBracket(deck).bracket, this.config.maxBracket);
    if (problem) throw new HostError(problem);
  }

  private setReady(player: HostedPlayer, ready: boolean): void {
    this.assertLobby();
    if (typeof ready !== "boolean") throw new HostError("Message invalide.");
    if (ready && !player.deck) throw new HostError("Choisis un deck avant de te déclarer prêt.");
    player.ready = ready;
    this.broadcastLobby();
    this.changed();
  }

  private configure(player: HostedPlayer, config: LobbyConfig, planarDeck: CardData[] | undefined): void {
    this.assertHost(player);
    this.assertLobby();
    if (!config || !(config.mode in GAME_MODES)) throw new HostError("Mode de jeu inconnu.");
    // Table Campagne : le type de partie ne se change pas, les decks non légaux et le tirage au sort restent refusés.
    config = { ...config };
    delete config.campagne;
    if (this.options.campaign) {
      config.campagne = true;
      config.allowIllegalDecks = false;
      delete config.randomDecks;
    }
    if (config.turnTimerSeconds !== undefined && !isValidTurnTimer(config.turnTimerSeconds)) {
      throw new HostError("Chrono de réflexion invalide.");
    }
    if (config.maxBracket !== undefined && !isValidMaxBracket(config.maxBracket)) {
      throw new HostError("Limite de tranche invalide (1 à 5).");
    }
    if (config.randomDecks !== undefined && !isValidRandomDecks(config.randomDecks)) throw new HostError("Tirage des decks invalide.");
    // Réserve ou tranche du tirage changée : les decks déjà tirés ne valent plus.
    const before = this.config.randomDecks;
    const after = config.randomDecks;
    if (before?.pool !== after?.pool || before?.bracket !== after?.bracket) {
      for (const p of this.players) {
        if (p.drawnDeck === undefined) continue;
        delete p.drawnDeck;
        if (!p.isBot) {
          p.deck = null;
          p.ready = false;
        }
      }
    }
    this.config = structuredClone(config);
    if (planarDeck !== undefined) {
      if (!Array.isArray(planarDeck) || planarDeck.length > 200) throw new HostError("Pioche de plans invalide.");
      this.planarDeck = planarDeck;
    }
    this.broadcastLobby();
    this.changed();
  }

  private start(player: HostedPlayer): void {
    this.assertHost(player);
    this.assertLobby();
    // « Prêt » survit à une coupure ; lancer sans le joueur ferait attendre toute la table sur sa main de départ.
    const absent = this.players.filter((p) => !p.isBot && p.connId === null);
    if (absent.length > 0) {
      throw new HostError(`${absent.map((p) => p.name).join(", ")} ${absent.length > 1 ? "sont déconnectés : attends leur retour ou retire-les" : "est déconnecté : attends son retour ou retire-le"} de la table.`);
    }
    if (this.config.randomDecks) {
      const notDrawn = this.players.filter((p) => p.drawnDeck === undefined);
      if (notDrawn.length > 0) throw new HostError(`Tire d'abord les decks : ${notDrawn.map((p) => p.name).join(", ")} n'en a pas encore.`);
    }
    this.launchGame();
  }

  /** Partie finie (vainqueur ou égalité), pas arrêtée par vote. */
  private isOver(): boolean {
    return this.game !== null && !this.endedByVote && evaluateOutcome(this.game).winners !== null;
  }

  /**
   * Revanche : chaque joueur humain la demande ; quand tous l'ont fait, une nouvelle partie démarre à la même table,
   * avec les mêmes joueurs (bots compris) et les mêmes decks. Un joueur absent est attendu.
   */
  private askRematch(player: HostedPlayer): void {
    if (!this.isOver()) throw new HostError("La revanche n'est possible qu'une fois la partie terminée.");
    this.rematchVotes.add(player.id);
    if (this.players.every((p) => p.isBot || this.rematchVotes.has(p.id))) {
      this.launchGame();
      return;
    }
    this.broadcastLobby();
  }

  /** Montre une carte (zone publique) ou un joueur à tous pendant quelques secondes ; rien de caché n'est dévoilé. */
  private signal(player: HostedPlayer, target: SignalTarget): void {
    if (!this.game || !target || typeof target !== "object") return;
    if (target.kind === "player") {
      if (!this.game.players[target.id]) throw new HostError("Joueur inconnu.");
    } else if (target.kind === "card") {
      const card = typeof target.id === "string" ? this.game.cards[target.id] : undefined;
      if (!card || !["battlefield", "graveyard", "exile", "command", "stack"].includes(card.zone)) {
        throw new HostError("Seules les cartes visibles de tous peuvent être signalées.");
      }
    } else throw new HostError("Signalement invalide.");
    this.broadcast({
      type: "signal",
      fromId: player.id,
      fromName: player.name,
      target: target.kind === "card" ? { kind: "card", id: target.id } : { kind: "player", id: target.id },
      at: Date.now(),
    });
  }

  private launchGame(): void {
    const missing = this.players.filter((p) => !p.deck);
    if (missing.length > 0) {
      throw new HostError(`En attente du deck de ${missing.map((p) => p.name).join(", ")}.`);
    }
    const notReady = this.players.filter((p) => !p.isHost && !p.isBot && !p.ready);
    if (notReady.length > 0) {
      throw new HostError(`En attente que ${notReady.map((p) => p.name).join(", ")} soi${notReady.length > 1 ? "ent" : "t"} prêt${notReady.length > 1 ? "s" : ""}.`);
    }
    if (this.config.mode === "supervillainRumble") {
      const without = this.players.filter((p) => p.schemes.length === 0);
      if (without.length > 0) throw new HostError(`En attente de la pioche de machinations de ${without.map((p) => p.name).join(", ")}.`);
    }
    // Limite abaissée après le choix des decks : on revérifie tout le monde (bots compris).
    const tooStrong = this.players.filter((p) => bracketLimitProblem(deckBracket(p.deck!).bracket, this.config.maxBracket));
    if (tooStrong.length > 0) {
      throw new HostError(
        `Decks au-dessus de la tranche ${this.config.maxBracket} : ${tooStrong.map((p) => p.name).join(", ")}. Changez de deck ou relevez la limite de la table.`,
      );
    }
    if (this.config.allowIllegalDecks === false) {
      const format = formatForMode(this.config.mode);
      const illegal = this.players.filter((p) => !isDeckLegal(validateCommanderDeck(p.deck!, format)));
      if (illegal.length > 0) {
        throw new HostError(
          `Decks non légaux pour ce mode : ${illegal.map((p) => p.name).join(", ")}. Corrigez-les ou autorisez les decks non légaux.`,
        );
      }
    }
    try {
      const options: Parameters<typeof createGame>[0] = {
        id: this.gameId,
        mode: this.config.mode,
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          deck: p.deck!,
          schemes: p.schemes,
          ...(p.sleeve ? { sleeve: p.sleeve } : {}),
          // Un bot ne répond jamais : on ne l'attend pas pendant le tour des autres.
          ...(p.isBot ? { priorityStops: [], autoMana: true as const } : {}),
        })),
      };
      if (this.config.teams) options.teams = this.config.teams;
      if (this.config.archenemyId) options.archenemyId = this.config.archenemyId;
      // Seuls les decks gérés à 100 % sont jouables (vérifié à l'arrivée de chaque deck) :
      // plus aucune action manuelle en partie, pour tous les clients.
      options.settings = { ...this.config.settings, autoTurnActions: true };
      if (this.planarDeck.length > 0 && this.config.settings?.planechase !== false) {
        options.planarDeck = this.planarDeck;
      }
      options.seed = this.options.seed ?? randomSeed();
      const rematch = this.game !== null;
      if (rematch) {
        // Revanche : nouvelle partie, nouvel identifiant (historique) ; ce que l'ancienne attendait est oublié.
        this.currentGameId = randomUUID();
        options.id = this.currentGameId;
        this.botEpoch++;
        this.botRequests.clear();
        this.vote = null;
        this.voteDue = null;
        this.deadline = null;
      }
      this.game = createGame(options);
      this.rematchVotes.clear();
      this.sessionStart = Date.now();
      this.record = { seed: options.seed, actions: [], elapsedMs: 0, start: { engine: ENGINE_VERSION, state: structuredClone(this.game) } };
    } catch (err) {
      throw new HostError(err instanceof Error ? err.message : "Impossible de lancer la partie.");
    }
    this.broadcastLobby();
    this.broadcastState();
    this.changed();
    this.scheduleBots();
    this.updateClock(null);
  }

  /** Archenemy (904.13d) : l'hôte donne au bot sa pioche de machinations (10 noms différents au moins). */
  private setBotSchemes(player: HostedPlayer, botId: PlayerId, schemes: CardData[]): void {
    this.assertHost(player);
    this.assertLobby();
    const bot = this.player(botId);
    if (!bot?.isBot) throw new HostError("Bot introuvable.");
    if (!Array.isArray(schemes) || schemes.length > 100) throw new HostError("Pioche de machinations invalide.");
    const problem = schemeDeckProblem(schemes);
    if (problem) throw new HostError(problem);
    bot.schemes = schemes;
    this.broadcastLobby();
    this.changed();
  }

  private addBot(player: HostedPlayer, deck: ResolvedDeck, level: unknown): void {
    this.assertHost(player);
    this.assertLobby();
    if (!isDeck(deck)) throw new HostError("Deck invalide.");
    assertPlayable(deck);
    this.assertBracket(deck);
    if (level !== undefined && !isBotLevel(level)) throw new HostError("Niveau de bot inconnu.");
    if (this.players.length >= MAX_PLAYERS) throw new HostError(`La table est pleine (${MAX_PLAYERS} joueurs).`);
    this.players.push({
      id: `b${randomBytes(4).toString("hex")}`,
      name: this.uniqueName("Bot"),
      token: randomBytes(16).toString("hex"),
      isHost: false,
      deck,
      schemes: [],
      connId: null,
      isBot: true,
      botLevel: level ?? DEFAULT_BOT_LEVEL,
    });
    this.broadcastLobby();
    this.changed();
  }

  /**
   * Fait jouer une action à un bot, s'il en a une, en réfléchissant sur ce thread. Retourne vrai si un bot a
   * joué. Appelé tout seul (avec un délai) après chaque changement quand il n'y a pas de `botThinker`.
   */
  stepBots(): boolean {
    const game = this.game;
    if (!game || evaluateOutcome(game).winners) return false;
    for (const bot of this.players.filter((p) => p.isBot)) {
      const action = chooseLevelAction(game, bot.id, bot.botLevel ?? DEFAULT_BOT_LEVEL);
      if (action && this.playBot(game, bot.id, action)) return true;
    }
    return false;
  }

  /**
   * Même chose avec `botThinker` : le bot réfléchit dans un thread et la table reste servie. Si la partie change
   * pendant sa réflexion (un joueur a agi, le chrono a joué pour quelqu'un), son coup est oublié et il recommence.
   */
  private async thinkBots(): Promise<void> {
    const game = this.game;
    const epoch = this.botEpoch;
    if (!game || evaluateOutcome(game).winners) return;
    for (const bot of this.players.filter((p) => p.isBot)) {
      // Rien à faire pour ce bot (le bot simple le dit vite) : pas de réflexion.
      if (!chooseBotAction(game, bot.id)) continue;
      const level = bot.botLevel ?? DEFAULT_BOT_LEVEL;
      let action: GameAction | null;
      if (BOT_LEVELS[level].kind === "simple" || !this.options.botThinker) action = chooseLevelAction(game, bot.id, level);
      else {
        this.botThinking = true;
        try {
          action = await this.options.botThinker(game, bot.id, level);
        } catch (err) {
          console.warn("Réflexion du bot :", err);
          action = chooseBotAction(game, bot.id);
        } finally {
          this.botThinking = false;
        }
        if (epoch !== this.botEpoch) return;
        if (this.game !== game) {
          this.scheduleBots();
          return;
        }
      }
      if (action && this.playBot(game, bot.id, action)) {
        this.scheduleBots();
        return;
      }
    }
  }

  /** Joue le coup d'un bot ; faux si le moteur le refuse (cela ne doit pas arriver ; on n'insiste pas pour ne pas boucler). */
  private playBot(game: GameState, botId: PlayerId, action: GameAction): boolean {
    const result = applyAction(game, { actorId: botId, action });
    if (!result.ok) return false;
    this.game = result.state;
    this.recordAction(game.version, botId, action);
    this.checkGameOver();
    this.broadcastState();
    this.changed();
    this.updateClock(botId);
    return true;
  }

  private scheduleBots(): void {
    const delay = this.options.botDelayMs === undefined ? 800 : this.options.botDelayMs;
    if (delay === null || this.botTimer || this.botThinking || !this.players.some((p) => p.isBot)) return;
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      if (this.options.remoteBots) this.dispatchBots();
      else if (this.options.botThinker) void this.thinkBots();
      else if (this.stepBots()) this.scheduleBots();
    }, delay);
  }

  // -------------------------------------------------------------------------
  // Bots pilotés par l'appli d'un joueur (tables du serveur en ligne)

  /** Le joueur dont l'appli fait jouer les bots : le créateur de la table s'il est connecté, sinon le premier joueur connecté. */
  private botPilot(): HostedPlayer | undefined {
    const humans = this.players.filter((p) => !p.isBot && p.connId !== null);
    return humans.find((p) => p.isHost) ?? humans[0];
  }

  /**
   * Envoie au pilote chaque bot que la partie attend, avec la partie telle que ce bot la voit. Une demande déjà
   * envoyée au même pilote pour la même version n'est pas renvoyée ; un changement de pilote la renvoie au nouveau.
   */
  private dispatchBots(): void {
    const game = this.game;
    const over = !game || this.endedByVote || evaluateOutcome(game).winners !== null;
    const pilot = over ? undefined : this.botPilot();
    for (const bot of this.players.filter((p) => p.isBot)) {
      const current = this.botRequests.get(bot.id);
      const waited = game !== null && !over && timeoutAction(game, bot.id) !== null;
      if (!waited || !pilot?.connId) {
        if (current) this.dropBotRequest(bot.id);
        continue;
      }
      if (current && current.version === game.version && (current.stuck || current.pilotConnId === pilot.connId)) continue;
      if (current) this.dropBotRequest(bot.id);
      const { state, aliases } = botStateFor(game, bot.id, randomSeed());
      const request: BotRequest = { version: game.version, pilotConnId: pilot.connId, aliases, timer: null };
      request.timer = setTimeout(() => {
        request.timer = null;
        if (this.botRequests.get(bot.id) === request && this.game?.version === request.version) this.playBotDefault(bot.id, "son pilote n'a pas répondu à temps");
      }, this.options.remoteBots?.replyMs ?? 45_000);
      this.botRequests.set(bot.id, request);
      this.sendTo(pilot, { type: "botTurn", botId: bot.id, level: bot.botLevel ?? DEFAULT_BOT_LEVEL, version: game.version, state });
    }
  }

  private dropBotRequest(botId: PlayerId): void {
    const request = this.botRequests.get(botId);
    if (request?.timer) clearTimeout(request.timer);
    this.botRequests.delete(botId);
  }

  /**
   * Coup reçu du pilote. Seul le pilote à qui la demande a été envoyée peut jouer pour ce bot, et seulement pour
   * la version demandée : une réponse périmée (la partie a changé pendant la réflexion, un autre pilote a pris la
   * main) est ignorée sans message.
   */
  private remoteBotAction(player: HostedPlayer, botId: unknown, version: unknown, action: unknown): void {
    if (!this.options.remoteBots) throw new HostError("Les bots de cette partie sont joués par l'hôte.");
    const request = typeof botId === "string" ? this.botRequests.get(botId) : undefined;
    const game = this.game;
    if (!request || !game || request.pilotConnId !== player.connId || request.version !== version || game.version !== version || request.stuck) return;
    const id = botId as PlayerId;
    this.dropBotRequest(id);
    if (action === null) return this.playBotDefault(id, null);
    if (!action || typeof action !== "object" || typeof (action as { type?: unknown }).type !== "string") return this.playBotDefault(id, "coup illisible");
    const restored = restoreBotAction(action as GameAction, request.aliases);
    let result;
    try {
      result = applyAction(game, { actorId: id, action: restored });
    } catch (err) {
      this.recordAction(game.version, id, restored, `exception : ${err instanceof Error ? err.message : String(err)}`);
      return this.playBotDefault(id, "coup refusé");
    }
    if (!result.ok) {
      this.recordAction(game.version, id, restored, result.error);
      return this.playBotDefault(id, "coup refusé");
    }
    this.game = result.state;
    this.recordAction(game.version, id, restored);
    this.afterBotMove(id);
  }

  /**
   * Le pilote n'a rien proposé (ou un coup refusé, ou trop tard) : l'action par défaut du chrono. `why` : dit dans
   * le journal de la partie (rien quand le bot n'avait simplement rien à faire). Refusée elle aussi : on attend
   * que la partie change.
   */
  private playBotDefault(botId: PlayerId, why: string | null): void {
    const game = this.game;
    if (!game) return;
    const action = timeoutAction(game, botId);
    let result = action ? applyAction(game, { actorId: botId, action }) : null;
    if (result && !result.ok && action?.type === "passTurn") result = applyAction(game, { actorId: botId, action: { type: "nextStep" } });
    if (!action || !result?.ok) {
      this.dropBotRequest(botId);
      this.botRequests.set(botId, { version: game.version, pilotConnId: "", aliases: {}, timer: null, stuck: true });
      return;
    }
    this.game = result.state;
    this.recordAction(game.version, botId, action, undefined, "timer");
    if (why) {
      const seq = (this.game.log[this.game.log.length - 1]?.seq ?? 0) + 1;
      this.game.log.push({ seq, actorId: null, message: `${this.player(botId)?.name ?? "Le bot"} : action par défaut (${why}).` });
    }
    this.afterBotMove(botId);
  }

  private afterBotMove(botId: PlayerId): void {
    this.checkGameOver();
    this.broadcastState();
    this.changed();
    this.updateClock(botId);
    this.scheduleBots();
    if (this.vote || this.voteDue !== null) this.reviewAbsences();
  }

  /** Arrête les bots, le chrono et le vote (fermeture de la partie). */
  stopBots(): void {
    this.botEpoch++;
    for (const id of [...this.botRequests.keys()]) this.dropBotRequest(id);
    if (this.botTimer) clearTimeout(this.botTimer);
    this.botTimer = null;
    if (this.voteTimer) clearTimeout(this.voteTimer);
    this.voteTimer = null;
    if (this.clockTimer) clearTimeout(this.clockTimer);
    this.clockTimer = null;
    if (this.campaignTimer) clearTimeout(this.campaignTimer);
    this.campaignTimer = null;
  }

  // -------------------------------------------------------------------------
  // Vote quand un joueur est déconnecté (tables du serveur en ligne)

  /**
   * Revoit le vote après un changement (connexion, déconnexion, action, reprise) : un joueur encore en jeu
   * déconnecté pendant `graceMs` ouvre un vote parmi les joueurs connectés ; son retour l'annule.
   */
  private reviewAbsences(): void {
    const settings = this.options.disconnectVote;
    if (!settings) return;
    const game = this.game;
    const outcome = game ? evaluateOutcome(game) : null;
    const over = !outcome || this.endedByVote || outcome.winners !== null;
    const absent = over ? [] : this.players.filter((p) => !p.isBot && !(p.id in outcome.eliminated) && p.connId === null);
    const voters = this.voters();
    if (absent.length === 0 || voters.length === 0) {
      if (this.voteTimer) clearTimeout(this.voteTimer);
      this.voteTimer = null;
      // Tout le monde est revenu : le prochain départ redonne le délai de grâce complet.
      if (absent.length === 0) this.voteDue = null;
      if (this.vote) {
        this.vote = null;
        this.broadcast({ type: "vote", vote: null });
      }
      return;
    }
    if (this.vote) {
      this.vote.absent = absent.map((p) => p.id);
      for (const id of [...this.vote.votes.keys()]) if (!voters.some((p) => p.id === id)) this.vote.votes.delete(id);
      if (!this.decideVote()) this.broadcast({ type: "vote", vote: this.voteState() });
      return;
    }
    const now = Date.now();
    this.voteDue ??= now + (settings.graceMs ?? 30_000);
    if (now < this.voteDue) {
      if (!this.voteTimer) {
        this.voteTimer = setTimeout(() => {
          this.voteTimer = null;
          this.reviewAbsences();
        }, this.voteDue - now);
      }
      return;
    }
    this.vote = { absent: absent.map((p) => p.id), votes: new Map(), openedAt: now };
    this.broadcast({ type: "vote", vote: this.voteState() });
  }

  /** Joueurs connectés qui votent : ceux encore en jeu, ou tous les connectés s'il n'en reste aucun. */
  private voters(): HostedPlayer[] {
    const connected = this.players.filter((p) => !p.isBot && p.connId !== null);
    const eliminated = this.game ? evaluateOutcome(this.game).eliminated : {};
    const playing = connected.filter((p) => !(p.id in eliminated));
    return playing.length ? playing : connected;
  }

  private voteState(): DisconnectVote {
    const vote = this.vote!;
    return {
      absent: vote.absent.map((id) => ({ id, name: this.player(id)?.name ?? id })),
      voters: this.voters().map((p) => p.id),
      votes: Object.fromEntries(vote.votes),
      openedAt: vote.openedAt,
    };
  }

  private castVote(player: HostedPlayer, choice: unknown): void {
    if (choice !== "attendre" && choice !== "terminer") throw new HostError("Vote invalide.");
    if (!this.vote) throw new HostError("Aucun vote en cours.");
    if (!this.voters().includes(player)) throw new HostError("Tu ne participes pas à ce vote.");
    this.vote.votes.set(player.id, choice);
    if (!this.decideVote()) this.broadcast({ type: "vote", vote: this.voteState() });
  }

  /**
   * Majorité des joueurs qui votent : « terminer » l'emporte avec plus de la moitié des voix, « attendre »
   * avec au moins la moitié (une égalité fait attendre). Vrai si le vote est clos.
   */
  private decideVote(): boolean {
    const vote = this.vote;
    if (!vote) return false;
    const voters = this.voters().length;
    const count = (c: DisconnectChoice) => [...vote.votes.values()].filter((v) => v === c).length;
    const decided: DisconnectChoice | null = count("terminer") * 2 > voters ? "terminer" : count("attendre") * 2 >= voters ? "attendre" : null;
    if (!decided) return false;
    const absentNames = vote.absent.map((id) => this.player(id)?.name ?? id);
    const absentIds = new Set(vote.absent);
    this.vote = null;
    this.broadcast({ type: "vote", vote: null, decided });
    if (decided === "attendre") {
      this.voteDue = Date.now() + (this.options.disconnectVote?.retryMs ?? 5 * 60_000);
      this.reviewAbsences();
      return true;
    }
    this.endedByVote = true;
    this.stopBots();
    this.deadline = null;
    this.updateWaiting([]);
    this.broadcast({ type: "clock", clock: null });
    this.settleCampaign(null, absentIds);
    this.options.disconnectVote?.onEnd(absentNames);
    return true;
  }

  // -------------------------------------------------------------------------
  // Chrono de réflexion

  private get timerMs(): number {
    return (this.config.turnTimerSeconds ?? 0) * 1000;
  }

  /**
   * Recalcule qui la partie attend après un changement. L'échéance repart de
   * zéro quand les joueurs attendus changent ou quand l'un d'eux vient d'agir
   * (`actorId`) : agir hors de son tour ne gagne donc pas de temps.
   */
  private updateClock(actorId: PlayerId | null): void {
    const game = this.game;
    if (this.timerMs === 0) return this.updateWaiting(game && !evaluateOutcome(game).winners ? playersOnClock(game, () => false) : []);
    const active = game !== null && !evaluateOutcome(game).winners;
    const waiting = active ? playersOnClock(game, (id) => this.player(id)?.isBot === true) : [];
    if (waiting.length === 0) {
      const wasRunning = this.deadline !== null;
      this.deadline = null;
      this.waiting = [];
      if (this.clockTimer) clearTimeout(this.clockTimer);
      this.clockTimer = null;
      if (wasRunning) this.broadcast({ type: "clock", clock: null });
      return;
    }
    const same = waiting.length === this.waiting.length && waiting.every((id, i) => id === this.waiting[i]);
    const reset = this.deadline === null || !same || (actorId !== null && this.waiting.includes(actorId));
    this.waiting = waiting;
    if (!reset) return;
    this.deadline = Date.now() + this.timerMs;
    if (this.clockTimer) clearTimeout(this.clockTimer);
    this.clockTimer = setTimeout(() => this.expire(), this.timerMs);
    this.broadcastClock();
  }

  /** Sans chrono : dit à tous qui la partie attend, bots compris, seulement quand cela change. */
  private updateWaiting(waiting: PlayerId[]): void {
    if (waiting.join() === this.waiting.join()) return;
    this.waiting = waiting;
    this.broadcast({ type: "waiting", waiting });
  }

  private clockState(): ClockState | null {
    if (this.deadline === null) return null;
    return { totalMs: this.timerMs, remainingMs: Math.max(0, this.deadline - Date.now()), waiting: [...this.waiting] };
  }

  private broadcastClock(): void {
    this.broadcast({ type: "clock", clock: this.clockState() });
  }

  /** Temps écoulé : chaque joueur attendu subit l'action par défaut. */
  private expire(): void {
    this.clockTimer = null;
    if (!this.game || this.deadline === null) return;
    for (const id of [...this.waiting]) {
      const game = this.game;
      const action = timeoutAction(game, id);
      if (!action) continue;
      const name = this.player(id)?.name ?? "Un joueur";
      let result = applyAction(game, { actorId: id, action });
      // Passer le tour refusé (étape qui ne s'y prête pas) : on avance simplement d'une étape.
      if (!result.ok && action.type === "passTurn") result = applyAction(game, { actorId: id, action: { type: "nextStep" } });
      if (!result.ok) continue;
      this.game = result.state;
      this.recordAction(game.version, id, action, undefined, "timer");
      const seq = (this.game.log[this.game.log.length - 1]?.seq ?? 0) + 1;
      this.game.log.push({ seq, actorId: null, message: `Temps de réflexion écoulé pour ${name} : action par défaut.` });
    }
    this.checkGameOver();
    this.broadcastState();
    this.changed();
    // Échéance neuve même si personne n'a pu agir : on ne reboucle pas dans la foulée.
    this.waiting = [];
    this.deadline = null;
    this.updateClock(null);
    this.scheduleBots();
  }

  private kick(player: HostedPlayer, targetId: PlayerId): void {
    this.assertHost(player);
    this.assertLobby();
    const target = this.player(targetId);
    if (!target || target.isHost) throw new HostError("Joueur introuvable.");
    this.players = this.players.filter((p) => p !== target);
    if (target.account) this.kickedAccounts.add(target.account);
    if (target.connId) {
      const conn = this.connections.get(target.connId);
      conn?.send({ type: "error", fatal: true, message: "L'hôte t'a retiré de la partie." });
      if (conn) conn.playerId = null;
    }
    this.broadcastLobby();
    this.changed();
  }

  private chat(player: HostedPlayer, text: string): void {
    const clean = String(text).trim().slice(0, MAX_CHAT_LENGTH);
    if (!clean) return;
    this.broadcast({ type: "chat", fromId: player.id, fromName: player.name, text: clean, at: Date.now() });
  }

  /** Message d'un spectateur : reçu par les joueurs et les autres spectateurs (jamais d'action de jeu). */
  private spectatorChat(conn: { spectatorName?: string }, text: string): void {
    const clean = String(text).trim().slice(0, MAX_CHAT_LENGTH);
    if (!clean) return;
    this.broadcast({ type: "chat", fromId: SPECTATOR_ID, fromName: `👁 ${conn.spectatorName ?? "Spectateur"}`, text: clean, at: Date.now() });
  }

  /** Garde les traductions reçues et transmet les nouvelles aux autres joueurs. */
  private shareTranslations(player: HostedPlayer, lang: unknown, cards: unknown): void {
    const clean = cleanTranslations(lang, cards);
    if (!clean) throw new HostError("Traductions invalides.");
    const added = this.translations.add(clean.lang, clean.cards);
    if (Object.keys(added).length === 0) return;
    for (const other of this.players) {
      if (other.id !== player.id) this.sendTo(other, { type: "translations", lang: clean.lang, cards: added });
    }
  }

  private action(player: HostedPlayer, action: unknown, requestId: string | undefined): void {
    const reply = (ok: boolean, error?: string) => {
      const msg: ServerMessage = { type: "actionResult", ok };
      if (requestId !== undefined) msg.requestId = String(requestId);
      if (error !== undefined) msg.error = error;
      this.sendTo(player, msg);
    };
    if (!this.game) return reply(false, "La partie n'a pas commencé.");
    if (!action || typeof action !== "object" || typeof (action as { type?: unknown }).type !== "string") {
      return reply(false, "Action invalide.");
    }
    if ((action as { type: string }).type === "forceKeep" && !player.isHost) {
      return reply(false, "Seul l'hôte peut faire garder sa main à un joueur.");
    }
    let result;
    try {
      result = applyAction(this.game, { actorId: player.id, action: action as never });
    } catch (err) {
      // Action mal formée (champ manquant…) : on la refuse sans planter l'hôte.
      this.recordAction(this.game.version, player.id, action, `exception : ${err instanceof Error ? err.message : String(err)}`);
      return reply(false, "Action invalide.");
    }
    if (!result.ok) {
      this.recordAction(this.game.version, player.id, action, result.error);
      return reply(false, result.error);
    }
    const before = this.game.version;
    this.game = result.state;
    this.recordAction(before, player.id, action);
    if ((action as { type: string }).type === "concede" && this.record && !(this.record.conceders ??= []).includes(player.id)) this.record.conceders.push(player.id);
    reply(true);
    this.checkGameOver();
    this.broadcastState();
    this.changed();
    this.scheduleBots();
    this.updateClock(player.id);
    // Un joueur absent peut avoir perdu (ou la partie être finie) : plus besoin de l'attendre.
    if (this.vote || this.voteDue !== null) this.reviewAbsences();
  }

  // -------------------------------------------------------------------------

  private lobbyState(): LobbyState {
    const format = formatForMode(this.config.mode);
    const pilotId = this.options.remoteBots ? this.botPilot()?.id : undefined;
    return {
      players: this.players.map((p) => {
        const issues = p.deck ? validateCommanderDeck(p.deck, format) : [];
        return {
          id: p.id,
          name: p.name,
          isHost: p.isHost,
          connected: p.isBot === true || p.connId !== null,
          ...(p.isBot ? { isBot: true, botLevel: p.botLevel ?? DEFAULT_BOT_LEVEL, ...(pilotId ? { pilotId } : {}) } : {}),
          deck: p.deck
            ? {
                commanders: p.deck.commanders.map((c) => c.name),
                cardCount: p.deck.commanders.length + p.deck.cards.reduce((n, c) => n + c.quantity, 0),
                issues,
                legal: isDeckLegal(issues),
                bracket: deckBracket(p.deck).bracket,
              }
            : null,
          ready: p.isHost || p.isBot === true || p.ready === true,
          ...(p.drawnDeck !== undefined ? { drawnDeck: p.drawnDeck } : {}),
          schemeCount: p.schemes.length,
          ...(p.app ? { app: { ...p.app } } : {}),
          ...(p.sleeve ? { sleeve: p.sleeve } : p.deck ? { sleeve: defaultSleeve(p.deck) } : {}),
        };
      }),
      config: structuredClone(this.config),
      planeCount: this.planarDeck.length,
      started: this.started,
      maxPlayers: MAX_PLAYERS,
      ...(this.isOver() ? { rematch: [...this.rematchVotes] } : {}),
    };
  }

  private broadcastLobby(): void {
    const lobby = this.lobbyState();
    this.broadcast({ type: "lobby", lobby });
  }

  private broadcastState(): void {
    // Les couches ne dépendent pas du joueur : un seul calcul pour toutes les vues.
    if (this.game) {
      withLayerScope(this.game, () => {
        for (const player of this.players) this.sendState(player);
        for (const id of this.spectatorIds()) this.sendSpectatorState(id);
      });
    }
  }

  private sendState(player: HostedPlayer): void {
    if (!this.game || !player.connId) return;
    const view = viewFor(this.game, player.id);
    let sent = this.sentCards.get(player.id);
    // Premier envoi depuis la connexion : tout le journal, pour remonter jusqu'au début de la partie ; ensuite, la fin seulement.
    const firstSend = !sent;
    if (!sent) this.sentCards.set(player.id, (sent = new Set()));
    const fresh: Record<string, CardData> = {};
    for (const [id, data] of Object.entries(view.cardData)) {
      if (!sent.has(id)) {
        fresh[id] = data;
        sent.add(id);
      }
    }
    view.cardData = fresh;
    if (!firstSend) view.log = view.log.slice(-LOG_WINDOW);
    this.sendTo(player, { type: "state", view });
  }

  private broadcast(msg: ServerMessage): void {
    for (const player of this.players) this.sendTo(player, msg);
    // Les spectateurs ne reçoivent que le chrono et le chat (ni le salon, ni les votes).
    if (msg.type === "clock" || msg.type === "chat") for (const id of this.spectatorIds()) this.connections.get(id)?.send(msg);
  }


  private sendTo(player: HostedPlayer, msg: ServerMessage): void {
    if (!player.connId) return;
    this.connections.get(player.connId)?.send(msg);
  }

  // -------------------------------------------------------------------------
  // Journal de partie et historique

  private elapsedMs(): number {
    return (this.record?.elapsedMs ?? 0) + (Date.now() - this.sessionStart);
  }

  private recordAction(version: number, actorId: PlayerId, action: unknown, refused?: string, source?: "timer"): void {
    const record = this.record;
    if (!record) return;
    const entry: GameActionRecord = { t: this.elapsedMs(), version, actorId, action: structuredClone(action) };
    if (this.game) {
      entry.turn = this.game.turn.number;
      entry.step = this.game.turn.step;
      const cards = this.cardNamesOf(action);
      if (cards.length > 0) entry.cards = cards;
    }
    if (refused !== undefined) {
      if (record.actions.filter((a) => a.refused !== undefined).length >= MAX_RECORDED_REFUSALS) return;
      entry.refused = refused;
    } else if (record.actions.length >= MAX_RECORDED_ACTIONS) return;
    if (source) entry.source = source;
    record.actions.push(entry);
    if (refused === undefined) this.noteTurn();
  }

  /** Les noms des cartes qu'une action cite : toute valeur qui est l'identifiant d'une carte de la partie, quel que soit le champ. */
  private cardNamesOf(action: unknown): string[] {
    const game = this.game;
    if (!game) return [];
    const names: string[] = [];
    const visit = (value: unknown, depth: number): void => {
      if (depth > 4 || value === null) return;
      if (typeof value === "string") {
        const card = game.cards[value];
        const data = card ? game.cardData[card.cardId] : undefined;
        if (data) names.push(data.name);
      } else if (Array.isArray(value)) value.forEach((v) => visit(v, depth + 1));
      else if (typeof value === "object") {
        for (const [key, v] of Object.entries(value as Record<string, unknown>)) if (key !== "type") visit(v, depth + 1);
      }
    };
    visit(action, 0);
    return names;
  }

  private cardNameIn(id: string): string {
    const game = this.game!;
    const card = game.cards[id];
    return (card && game.cardData[card.cardId]?.name) ?? id;
  }

  /** Ajoute un instantané quand un nouveau tour commence (ou au premier appel). */
  private noteTurn(force = false): void {
    const game = this.game;
    const record = this.record;
    if (!game || !record) return;
    const timeline = (record.timeline ??= []);
    const last = timeline[timeline.length - 1];
    if (!force && last && last.turn === game.turn.number && last.activePlayerId === game.turn.activePlayerId) return;
    if (timeline.length >= MAX_TIMELINE) return;
    timeline.push({
      t: this.elapsedMs(),
      turn: game.turn.number,
      activePlayerId: game.turn.activePlayerId,
      step: game.turn.step,
      version: game.version,
      players: Object.values(game.players).map((p) => ({
        id: p.id,
        life: p.life,
        poison: p.poison,
        hand: p.zones.hand.length,
        library: p.zones.library.length,
        graveyard: p.zones.graveyard.length,
        battlefield: p.zones.battlefield.length,
        ...(this.player(p.id)?.isBot ? { handNames: p.zones.hand.map((id) => this.cardNameIn(id)), battlefieldNames: p.zones.battlefield.map((id) => this.cardNameIn(id)) } : {}),
        ...(p.lostReason ? { lost: p.lostReason } : {}),
      })),
    });
  }

  /** Cartes des decks que le moteur ne reconnaît pas entièrement. */
  private unsupportedCards(): CardSupportNote[] {
    const seen = new Map<string, CardSupportNote>();
    for (const p of this.players) {
      const cards = [...(p.deck?.commanders ?? []), ...(p.deck?.cards.map((e) => e.card) ?? [])];
      for (const card of cards) {
        if (seen.has(card.name)) continue;
        try {
          const s = cardSupport(card);
          if (s.level !== "full") seen.set(card.name, { name: card.name, level: s.level, unknown: s.unknown });
        } catch {
          // Une carte illisible ne doit pas empêcher d'écrire le journal.
        }
      }
    }
    return [...seen.values()];
  }

  /** Jeu fini ou fermeture de l'hôte avec des bots à la table : remet le journal complet à `onBotGame`. */
  flushBotGame(): void {
    const game = this.game;
    const record = this.record;
    if (!game || !record || record.reported || !this.options.onBotGame) return;
    if (!this.players.some((p) => p.isBot) || record.actions.length === 0) return;
    record.reported = true;
    const outcome = evaluateOutcome(game);
    this.noteTurn(true);
    const report = this.buildReport(outcome.winners ? outcome : null);
    try {
      this.options.onBotGame(report);
    } catch {
      // Le journal ne doit jamais gêner la partie.
    }
  }

  /**
   * Table Campagne : déclare le résultat au serveur (une seule fois par partie) et verse les gains. `vainqueurs`
   * nul : partie arrêtée par vote, `absents` = joueurs partis. Voir `resultatCampagne` pour les issues.
   */
  private settleCampaign(vainqueurs: PlayerId[] | null, absents: ReadonlySet<PlayerId> = new Set()): void {
    const game = this.game;
    const record = this.record;
    if (!this.options.campaign || !this.config.campagne || !game || !record || record.campagne) return;
    record.campagne = { resultat: resultatCampagne(this.gameId, game, this.players, vainqueurs, absents, new Set(record.conceders ?? [])) };
    this.changed();
    this.payCampaign();
  }

  /** Verse les gains ; si le serveur est momentanément injoignable, réessaie toutes les 30 s (et à la reprise de la table). */
  private payCampaign(): void {
    const campaign = this.options.campaign;
    const state = this.record?.campagne;
    if (!campaign || !state || state.gains) return;
    if (this.campaignTimer) clearTimeout(this.campaignTimer);
    this.campaignTimer = null;
    try {
      const paiements = campaign.declarer(state.resultat);
      state.gains = state.resultat.joueurs.map((j) => ({
        playerId: j.playerId,
        issue: j.issue,
        pieces: paiements.find((p) => p.account === j.account)?.pieces ?? 0,
        ...(paiements.find((p) => p.account === j.account)?.elo ? { elo: paiements.find((p) => p.account === j.account)!.elo! } : {}),
      }));
    } catch {
      this.campaignTimer = setTimeout(() => {
        this.campaignTimer = null;
        this.payCampaign();
      }, this.options.campaignRetryMs ?? 30_000);
      this.campaignTimer.unref?.();
      return;
    }
    this.broadcast({ type: "campaignGains", gameId: state.resultat.id, gains: state.gains });
    this.changed();
  }

  /** Gains pas encore versés (serveur injoignable) : la table ne doit pas être supprimée. */
  get campaignPending(): boolean {
    const state = this.record?.campagne;
    return !!state && !state.gains;
  }

  private retryCampaign(): void {
    if (this.campaignPending) this.payCampaign();
  }

  /** Quand la partie a un vainqueur, remet le résultat et le journal à `onGameOver` (une seule fois). */
  private checkGameOver(): void {
    const game = this.game;
    const record = this.record;
    if (!game || !record) return;
    const outcome = evaluateOutcome(game);
    if (outcome.winners) this.settleCampaign(outcome.winners);
    if (record.reported) return;
    if (!outcome.winners) return;
    // Contre des bots : journal local pour l'analyse, jamais dans l'historique du groupe.
    if (this.players.some((p) => p.isBot)) {
      this.flushBotGame();
      record.reported = true;
      // Campagne : la partie contre des bots rapporte des pièces, elle entre donc dans l'historique de Campagne.
      if (!this.config.campagne) return;
    }
    if (!this.options.onGameOver) return;
    record.reported = true;
    if (this.players.length < 2) return;
    this.noteTurn(true);
    try {
      this.options.onGameOver(this.buildReport(outcome));
    } catch {
      // L'historique ne doit jamais gêner la partie.
    }
  }

  /**
   * Bouton « Signaler un bug » : journal complet de la partie en cours (état du moteur, graine, actions, Oracle),
   * sans rien changer à la partie ni au résultat à venir. `null` avant le début de la partie.
   */
  bugSnapshot(): GameLogFile | null {
    if (!this.game || !this.record) return null;
    return this.buildReport(null).log;
  }

  /** Résumé et journal complet de la partie ; `outcome` nul : partie interrompue, sans vainqueur. */
  private buildReport(outcome: ReturnType<typeof evaluateOutcome> | null): GameReport {
    const game = this.game!;
    const record = this.record!;
    const endedAt = Date.now();
    const durationMs = this.elapsedMs();
    const names = new Map(this.players.map((p) => [p.id, p.name]));
    const eliminatedOf = (id: PlayerId) => outcome?.eliminated[id] ?? game.players[id]?.lostReason;
    const recap = buildRecap(game, outcome?.eliminated ?? {});
    const summary: GameSummary = {
      id: this.gameId,
      mode: game.settings.mode,
      ...(this.config.campagne ? { campagne: true } : {}),
      ...(this.players.some((p) => p.isBot) ? { bots: true } : {}),
      startedAt: endedAt - durationMs,
      endedAt,
      durationMs,
      turns: game.turn.number,
      players: this.players.map((p) => {
        const eliminated = eliminatedOf(p.id);
        return {
          name: p.name,
          commanders: p.deck?.commanders.map((c) => c.name) ?? [],
          winner: outcome?.winners?.includes(p.id) ?? false,
          ...(eliminated ? { eliminated } : {}),
          ...(p.isBot ? { bot: true } : {}),
          ...(this.config.campagne && p.account ? { member: p.account } : {}),
        };
      }),
      winners: (outcome?.winners ?? []).map((id) => names.get(id) ?? id),
      ...(recap ? { recap } : {}),
    };
    const { cardData, ...state } = game;
    const hostPlayer = this.players.find((p) => p.isHost);
    const vsBots = this.players.some((p) => p.isBot);
    const unsupportedCards = this.unsupportedCards();
    const log: GameLogFile = {
      format: 1,
      gameId: this.gameId,
      ...(this.options.app ? { hostApp: this.options.app } : {}),
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        isHost: p.isHost,
        ...(p.isBot ? { isBot: true } : {}),
        ...(p.app ? { app: p.app } : {}),
        deck: {
          commanders: p.deck?.commanders.map((c) => c.name) ?? [],
          cards: p.deck?.cards.map((e) => ({ name: e.card.name, quantity: e.quantity })) ?? [],
        },
      })),
      summary,
      config: { ...this.config, hostName: hostPlayer?.name },
      seed: record.seed,
      actions: record.actions,
      log: game.log,
      finalState: state,
      cardNames: Object.fromEntries(Object.entries(cardData).map(([id, c]) => [id, c.name])),
      oracle: Object.fromEntries(
        Object.values(cardData).map((c) => [c.name, { typeLine: c.typeLine, ...(c.manaCost ? { manaCost: c.manaCost } : {}), ...(c.oracleText ? { oracleText: c.oracleText } : {}) }]),
      ),
      ...(vsBots ? { vsBots } : {}),
      finished: outcome?.winners !== undefined,
      ...(unsupportedCards.length > 0 ? { unsupportedCards } : {}),
      ...(record.timeline?.length ? { timeline: record.timeline } : {}),
      ...(record.start ? { start: record.start } : {}),
    };
    return { summary, log };
  }

  private changed(): void {
    this.options.onChange?.(this.snapshot());
  }

  private player(id: PlayerId): HostedPlayer | undefined {
    return this.players.find((p) => p.id === id);
  }

  private uniqueName(name: string): string {
    let candidate = name;
    for (let i = 2; this.players.some((p) => p.name === candidate); i++) candidate = `${name} ${i}`;
    return candidate;
  }

  private assertHost(player: HostedPlayer): void {
    if (!player.isHost) throw new HostError("Seul l'hôte peut faire ça.");
  }

  private assertLobby(): void {
    if (this.started) throw new HostError("La partie a déjà commencé.");
  }
}

class HostError extends Error {}

function cleanName(name: unknown): string {
  const clean = String(name ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return clean || "Joueur";
}

/** Garde une version reçue d'un client seulement si elle est bien formée. */
function cleanAppVersion(app: unknown): AppVersion | undefined {
  if (!app || typeof app !== "object") return undefined;
  const { version, commit, engine } = app as Record<string, unknown>;
  const ok = (v: unknown): v is string => typeof v === "string" && /^[\w.+-]{1,40}$/.test(v);
  if (!ok(version)) return undefined;
  const out: AppVersion = ok(commit) ? { version, commit } : { version };
  if (typeof engine === "number" && Number.isInteger(engine) && engine >= 0 && engine < 1e6) out.engine = engine;
  return out;
}

function parseMessage(raw: unknown): ClientMessage {
  const msg = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!msg || typeof msg !== "object" || typeof (msg as { type?: unknown }).type !== "string") {
    throw new HostError("Message invalide.");
  }
  const known = ["hello", "setDeck", "setReady", "setSleeve", "configure", "start", "kick", "addBot", "setSchemes", "setBotSchemes", "assignDecks", "action", "chat", "signal", "rematch", "translations", "vote", "botAction", "ping"];
  if (!known.includes((msg as { type: string }).type)) throw new HostError("Message inconnu.");
  return msg as ClientMessage;
}

/** Règle du projet : un deck dont une carte n'est pas gérée à 100 % ne se joue pas. */
function assertPlayable(deck: ResolvedDeck): void {
  if (!deckFullySupported(deck)) {
    throw new HostError("Ce deck contient des cartes que le moteur ne gère pas encore à 100 % : seuls les decks entièrement automatiques peuvent être joués.");
  }
}

function isDeck(deck: unknown): deck is ResolvedDeck {
  if (!deck || typeof deck !== "object") return false;
  const d = deck as ResolvedDeck;
  if (!Array.isArray(d.commanders) || !Array.isArray(d.cards)) return false;
  if (d.commanders.length > 2 || d.cards.length > MAX_DECK_ENTRIES) return false;
  const isCard = (c: CardData) => c && typeof c.id === "string" && typeof c.name === "string";
  return (
    d.commanders.every(isCard) &&
    d.cards.every((e) => e && isCard(e.card) && Number.isInteger(e.quantity) && e.quantity > 0 && e.quantity <= 100)
  );
}
