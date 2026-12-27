import type { BotLevel } from "./ia/niveaux.js";
import type { GameAction } from "./actions.js";
import type { ClockState } from "./clock.js";
import type { ResolvedDeck } from "./deck/resolve.js";
import {
  PROTOCOL_VERSION,
  type AppVersion,
  type ClientMessage,
  type DisconnectChoice,
  type DisconnectVote,
  type LobbyConfig,
  type LobbyState,
  type ServerMessage,
  type SignalTarget,
} from "./protocol.js";
import type { CardData, PlayerId } from "./types.js";
import { chunkTranslations, type SharedTranslations } from "./translations.js";
import type { GameView } from "./view.js";

/** Le strict nécessaire d'un WebSocket (celui du navigateur ou de Node 22+). */
interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

type WebSocketFactory = (url: string) => WebSocketLike;

interface GameClientOptions {
  url: string;
  name: string;
  /** Jeton d'une connexion précédente, pour reprendre sa place. */
  token?: string;
  /** Clé de l'hôte, pour l'appli qui héberge la partie. */
  hostKey?: string;
  /** Version de l'appli, envoyée à l'hôte. */
  app?: AppVersion;
  /** Tables du serveur en ligne : jeton d'appareil du serveur central, vérifié à chaque connexion. */
  auth?: string;
  /** Regarder la partie sans y jouer (aucune action, ni main ni bibliothèque). */
  spectator?: boolean;
  /** Par défaut, le WebSocket global (navigateur, Electron, Node 22+). */
  createSocket?: WebSocketFactory;
  /** Se reconnecter automatiquement après une coupure (vrai par défaut). */
  autoReconnect?: boolean;
  /** Délai d'attente d'une réponse à une action, en millisecondes. */
  actionTimeoutMs?: number;
}

interface ClientEvents {
  welcome: { playerId: PlayerId; token: string; isHost: boolean; spectator?: boolean };
  lobby: LobbyState;
  state: GameView;
  /** Chrono de réflexion : `remainingMs` est compté à partir de `receivedAt` (heure locale). */
  clock: (ClockState & { receivedAt: number }) | null;
  /** Sans chrono : joueurs que la partie attend. */
  waiting: PlayerId[];
  chat: { fromId: PlayerId; fromName: string; text: string; at: number };
  signal: { fromId: PlayerId; fromName: string; target: SignalTarget; at: number };
  error: { message: string; fatal: boolean };
  /** Traductions de cartes partagées par les autres joueurs. */
  translations: { lang: string; cards: SharedTranslations };
  disconnected: { willReconnect: boolean };
  /** Vote « attendre / mettre fin » quand un joueur est déconnecté (tables en ligne). */
  vote: { vote: DisconnectVote | null; decided?: DisconnectChoice };
  /** Partie Campagne finie : pièces gagnées par chaque joueur. */
  campaignGains: Extract<ServerMessage, { type: "campaignGains" }>;
  /** Tables en ligne : c'est à un bot que cette appli pilote de jouer (répondre par `sendBotAction`). */
  botTurn: Extract<ServerMessage, { type: "botTurn" }>;
}

/** Signe de vie demandé à l'hôte tant que la connexion est ouverte. */
const PING_MS = 10_000;
/** Demandes sans aucune réponse avant de tenir la connexion pour morte. */
const PINGS_PERDUS = 2;

type Listener<T> = (payload: T) => void;

/**
 * Connexion d'un joueur à une partie hébergée. Utilisée par l'interface :
 * elle garde le dernier état du salon et de la partie, et se reconnecte
 * toute seule en cas de coupure.
 */
export class GameClient {
  playerId: PlayerId | null = null;
  token: string | null;
  isHost = false;
  lobby: LobbyState | null = null;
  view: GameView | null = null;
  clock: (ClockState & { receivedAt: number }) | null = null;
  vote: DisconnectVote | null = null;

  private socket: WebSocketLike | null = null;
  private readonly listeners = new Map<keyof ClientEvents, Set<Listener<never>>>();
  private readonly cardCache: Record<string, CardData> = {};
  private readonly pending = new Map<string, (result: { ok: boolean; error?: string }) => void>();
  private requestSeq = 0;
  private closedByUser = false;
  private fatal = false;
  private reconnectDelay = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Demandes envoyées depuis le dernier message reçu. */
  private pingsSansReponse = 0;

  constructor(private readonly options: GameClientOptions) {
    this.token = options.token ?? null;
  }

  on<K extends keyof ClientEvents>(event: K, listener: Listener<ClientEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(listener as Listener<never>);
    return () => set.delete(listener as Listener<never>);
  }

  /** Se connecte et attend l'accueil de l'hôte. */
  connect(): Promise<ClientEvents["welcome"]> {
    this.closedByUser = false;
    this.fatal = false;
    return new Promise((resolve, reject) => {
      const offWelcome = this.on("welcome", (w) => {
        offWelcome();
        offError();
        resolve(w);
      });
      const offError = this.on("error", (e) => {
        if (!e.fatal) return;
        offWelcome();
        offError();
        reject(new Error(e.message));
      });
      const offDisconnected = this.on("disconnected", () => {
        offDisconnected();
        if (this.playerId === null) {
          offWelcome();
          offError();
          reject(new Error("Impossible de joindre l'hôte. Vérifie l'adresse et que la partie est bien lancée."));
        }
      });
      this.open();
    });
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.stopPing();
    this.socket?.close(1000, "Au revoir");
    this.socket = null;
  }

  setDeck(deck: ResolvedDeck, schemes?: CardData[]): void {
    this.send(schemes ? { type: "setDeck", deck, schemes } : { type: "setDeck", deck });
  }

  setSleeve(sleeve: string | null): void {
    this.send({ type: "setSleeve", sleeve });
  }

  /** Partage des traductions trouvées avec les autres joueurs (par lots). */
  shareTranslations(lang: string, cards: SharedTranslations): void {
    for (const chunk of chunkTranslations(cards)) this.send({ type: "translations", lang, cards: chunk });
  }

  configure(config: LobbyConfig, planarDeck?: CardData[]): void {
    this.send(planarDeck ? { type: "configure", config, planarDeck } : { type: "configure", config });
  }

  /** Se déclarer prêt (ou plus) dans le salon. */
  setReady(ready: boolean): void {
    this.send({ type: "setReady", ready });
  }

  start(): void {
    this.send({ type: "start" });
  }

  /** Table « deck aléatoire pour tous » : le deck tiré pour chaque joueur (hôte seulement). */
  assignDecks(decks: { playerId: PlayerId; name: string; deck: ResolvedDeck }[]): void {
    this.send({ type: "assignDecks", decks });
  }

  /** Archenemy, Supervillain Rumble : sa propre pioche de machinations. */
  setSchemes(schemes: CardData[]): void {
    this.send({ type: "setSchemes", schemes });
  }

  /** Archenemy : la pioche de machinations d'un bot (hôte seulement). */
  setBotSchemes(botId: PlayerId, schemes: CardData[]): void {
    this.send({ type: "setBotSchemes", botId, schemes });
  }

  addBot(deck: ResolvedDeck, level?: BotLevel): void {
    this.send({ type: "addBot", deck, ...(level ? { level } : {}) });
  }

  kick(playerId: PlayerId): void {
    this.send({ type: "kick", playerId });
  }

  chat(text: string): void {
    this.send({ type: "chat", text });
  }

  /** Montre une carte ou un joueur aux autres (clic molette). */
  signal(target: SignalTarget): void {
    this.send({ type: "signal", target });
  }

  /** Fin de partie : demande la revanche. */
  rematch(): void {
    this.send({ type: "rematch" });
  }

  /** Répond au vote ouvert quand un joueur est déconnecté. */
  voteDisconnect(choice: DisconnectChoice): void {
    this.send({ type: "vote", choice });
  }

  /** Tables en ligne : le coup choisi pour un bot que cette appli pilote (réponse à `botTurn`, même `version`). */
  sendBotAction(botId: PlayerId, version: number, action: GameAction | null): boolean {
    return this.send({ type: "botAction", botId, version, action });
  }

  /** Envoie une action et attend la réponse de l'hôte (acceptée ou refusée). */
  act(action: GameAction): Promise<{ ok: boolean; error?: string }> {
    const requestId = `r${++this.requestSeq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, error: "L'hôte ne répond pas." });
      }, this.options.actionTimeoutMs ?? 10_000);
      this.pending.set(requestId, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      if (!this.send({ type: "action", action, requestId })) {
        this.pending.delete(requestId);
        clearTimeout(timer);
        resolve({ ok: false, error: "Pas de connexion à l'hôte." });
      }
    });
  }

  private open(): void {
    const create =
      this.options.createSocket ??
      ((url: string) => new (globalThis as unknown as { WebSocket: new (url: string) => WebSocketLike }).WebSocket(url));
    const socket = create(this.options.url);
    this.socket = socket;
    socket.onopen = () => {
      const hello: ClientMessage = { type: "hello", protocol: PROTOCOL_VERSION, name: this.options.name };
      if (this.token) hello.token = this.token;
      if (this.options.hostKey) hello.hostKey = this.options.hostKey;
      if (this.options.app) hello.app = this.options.app;
      if (this.options.auth) hello.auth = this.options.auth;
      if (this.options.spectator) hello.spectator = true;
      this.send(hello);
      this.startPing(socket);
    };
    socket.onmessage = (ev) => {
      if (this.socket === socket) this.pingsSansReponse = 0;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      this.handle(msg);
    };
    // Certains WebSocket (celui de Node) signalent un échec de connexion par
    // une erreur sans événement de fermeture : on traite les deux pareil.
    socket.onerror = () => {
      if (socket.readyState !== 1) socket.onclose?.({});
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.stopPing();
      for (const resolve of this.pending.values()) resolve({ ok: false, error: "Connexion perdue." });
      this.pending.clear();
      const willReconnect =
        !this.closedByUser && !this.fatal && this.playerId !== null && (this.options.autoReconnect ?? true);
      this.emit("disconnected", { willReconnect });
      if (willReconnect) {
        this.reconnectTimer = setTimeout(() => this.open(), this.reconnectDelay);
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, 10_000);
      }
    };
  }

  /**
   * Une coupure silencieuse (PC sorti de veille, Wi-Fi changé, box redémarrée) ne ferme pas le WebSocket : la table
   * resterait figée sans rien dire. Sans réponse à plusieurs demandes d'affilée, la connexion est tenue pour perdue
   * et reprise. On compte les demandes, pas le temps : une fenêtre en arrière-plan ralentit ses minuteries.
   */
  private startPing(socket: WebSocketLike): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.pingsSansReponse >= PINGS_PERDUS) {
        socket.onclose?.({});
        socket.close();
        return;
      }
      if (this.send({ type: "ping" })) this.pingsSansReponse += 1;
    }, PING_MS);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.pingsSansReponse = 0;
  }

  private handle(msg: ServerMessage): void {
    switch (msg.type) {
      case "welcome":
        // Seulement une fois assis : un serveur qui ouvre puis referme aussitôt n'est pas rappelé chaque seconde.
        this.reconnectDelay = 1000;
        this.playerId = msg.playerId;
        this.token = msg.token;
        this.isHost = msg.isHost;
        this.emit("welcome", { playerId: msg.playerId, token: msg.token, isHost: msg.isHost, ...(msg.spectator ? { spectator: true } : {}) });
        break;
      case "lobby":
        this.lobby = msg.lobby;
        this.emit("lobby", msg.lobby);
        break;
      case "state": {
        Object.assign(this.cardCache, msg.view.cardData);
        this.view = { ...msg.view, cardData: this.cardCache };
        this.emit("state", this.view);
        break;
      }
      case "clock":
        this.clock = msg.clock ? { ...msg.clock, receivedAt: Date.now() } : null;
        this.emit("clock", this.clock);
        break;
      case "waiting":
        this.emit("waiting", msg.waiting);
        break;
      case "actionResult": {
        const resolve = msg.requestId ? this.pending.get(msg.requestId) : undefined;
        if (resolve) {
          this.pending.delete(msg.requestId!);
          resolve(msg.error === undefined ? { ok: msg.ok } : { ok: msg.ok, error: msg.error });
        }
        break;
      }
      case "chat":
        this.emit("chat", { fromId: msg.fromId, fromName: msg.fromName, text: msg.text, at: msg.at });
        break;
      case "signal":
        this.emit("signal", { fromId: msg.fromId, fromName: msg.fromName, target: msg.target, at: Date.now() });
        break;
      case "error":
        if (msg.fatal) this.fatal = true;
        this.emit("error", { message: msg.message, fatal: msg.fatal ?? false });
        break;
      case "translations":
        this.emit("translations", { lang: msg.lang, cards: msg.cards });
        break;
      case "vote":
        this.vote = msg.vote;
        this.emit("vote", msg.decided ? { vote: msg.vote, decided: msg.decided } : { vote: msg.vote });
        break;
      case "botTurn":
        this.emit("botTurn", msg);
        break;
      case "campaignGains":
        this.emit("campaignGains", msg);
        break;
      case "pong":
        break;
    }
  }

  private send(msg: ClientMessage): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return false;
    socket.send(JSON.stringify(msg));
    return true;
  }

  private emit<K extends keyof ClientEvents>(event: K, payload: ClientEvents[K]): void {
    for (const listener of this.listeners.get(event) ?? []) (listener as Listener<ClientEvents[K]>)(payload);
  }
}
