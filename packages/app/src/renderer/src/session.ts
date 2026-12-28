import { texteErreur } from "./erreurs";
import { useSyncExternalStore } from "react";
import {
  chooseBotAction,
  mergeLog,
  GameClient,
  type ClockState,
  type DisconnectChoice,
  type DisconnectVote,
  type GainCampagne,
  tableSocketUrl,
  websocketUrl,
  type GameAction,
  type GameView,
  type LobbyState,
  type ServerMessage,
  type SignalTarget,
} from "@magic-trims/core";
import type { HostInfo } from "../../shared/api";
import { localizeLogMessage } from "./cards";
import { localizer } from "./localization";
import { signals } from "./signals";
import { storage } from "./storage";

export interface ChatLine {
  fromId?: string;
  fromName: string;
  text: string;
  at: number;
}

export interface Toast {
  id: number;
  text: string;
  kind: "error" | "info";
}

export interface SessionState {
  screen: "home" | "lobby" | "game";
  connecting: boolean;
  /** Écran de chargement des traductions du serveur au lancement d'une partie (`total` 0 : encore inconnu). */
  translationsLoading: { done: number; total: number } | null;
  connected: boolean;
  /** Coupure en cours : l'appli retente seule de rejoindre la table. */
  reconnecting: boolean;
  playerId: string | null;
  isHost: boolean;
  /** On regarde la partie sans y jouer (mode spectateur : aucune main visible, aucune action). */
  spectator: boolean;
  lobby: LobbyState | null;
  view: GameView | null;
  host: HostInfo | null;
  /** Table du serveur en ligne où l'on joue (rapport de bug : le serveur y prend le journal complet). */
  onlineTableId: string | null;
  /** Chrono de réflexion (absent : pas de chrono). `receivedAt` : heure locale de réception. */
  clock: (ClockState & { receivedAt: number }) | null;
  /** Sans chrono : joueurs (bots compris) que la partie attend. */
  waiting: string[];
  /** Table en ligne : vote « attendre / mettre fin » quand un joueur est déconnecté. */
  vote: DisconnectVote | null;
  /** Partie Campagne finie : pièces gagnées par chaque joueur (écran de fin). */
  campaignGains: { gameId: string; gains: GainCampagne[] } | null;
  chat: ChatLine[];
  toasts: Toast[];
}

const initial: SessionState = {
  screen: "home",
  connecting: false,
  translationsLoading: null,
  connected: false,
  reconnecting: false,
  playerId: null,
  isHost: false,
  spectator: false,
  lobby: null,
  view: null,
  host: null,
  onlineTableId: null,
  clock: null,
  waiting: [],
  vote: null,
  campaignGains: null,
  chat: [],
  toasts: [],
};

/**
 * État de l'appli partagé par tous les écrans : la connexion à la partie,
 * le salon, la vue de la partie, le chat et les messages d'erreur.
 */
class Session {
  state: SessionState = initial;
  client: GameClient | null = null;
  private listeners = new Set<() => void>();
  private toastSeq = 0;
  /** Vue reçue de l'hôte, avant traduction des cartes. */
  private rawView: GameView | null = null;
  /** Tables en ligne : dernière demande reçue pour chaque bot que cette appli pilote (numéro de version de la partie). */
  private botTurns = new Map<string, number>();

  constructor() {
    localizer.subscribe(() => {
      if (this.rawView) this.set({ view: localizer.apply(this.rawView) });
    });
    // Une seule annonce par pause, même si plusieurs recherches attendent.
    let annoncee = 0;
    if (typeof window !== "undefined") window.magic?.onScryfallPause((ms) => {
      if (Date.now() < annoncee) return;
      annoncee = Date.now() + ms;
      this.toast(`Scryfall limite les recherches : la suite reprend toute seule dans ${Math.ceil(ms / 1000)} s.`, "info");
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  toast(text: string, kind: Toast["kind"] = "error") {
    const id = ++this.toastSeq;
    // Electron préfixe les erreurs du processus principal (« Error invoking remote method … ») : le joueur lit le message seul.
    const message = text.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, "");
    // Le même message répété remplace le précédent : dix refus identiques empilés cachaient la main et les boutons.
    this.set({ toasts: [...this.state.toasts.filter((t) => t.text !== message), { id, text: message, kind }] });
    setTimeout(() => this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) }), 5000);
  }

  /** Partie solo contre des bots : lance le serveur local de l'appli et s'y connecte. */
  async host(name: string, resume: boolean) {
    const api = window.magic;
    if (!api) return this.toast("L'hébergement n'est possible que dans l'appli Windows.");
    this.set({ connecting: true });
    try {
      const info = await api.startHost({ resume });
      this.set({ host: info, onlineTableId: null });
      await this.join(websocketUrl("127.0.0.1", info.port), name, { hostKey: info.hostKey });
    } catch (err) {
      this.set({ connecting: false });
      this.toast(texteErreur(err));
    }
  }

  /**
   * Entre à une table du serveur en ligne du groupe (serveur maison) : la connexion porte le jeton du groupe,
   * le serveur assied le joueur sous son nom du groupe et lui rend sa place depuis n'importe quel appareil.
   */
  async joinOnlineTable(tableId: string) {
    const central = storage.getCentral();
    if (!central) return this.toast("Connecte-toi d'abord au groupe avec Discord (onglet Decks → Communauté).");
    this.set({ onlineTableId: tableId, host: null });
    await this.join(tableSocketUrl(central.url, tableId), central.member.name, { auth: central.token });
  }

  /**
   * Regarder une partie en cours d'une table du groupe : le serveur n'envoie que ce que tout le monde voit (jamais
   * une main ni une bibliothèque), aucune place n'est prise et aucune action n'est possible.
   */
  async spectateOnlineTable(tableId: string) {
    const central = storage.getCentral();
    if (!central) return this.toast("Connecte-toi d'abord au groupe avec Discord (onglet Decks → Communauté).");
    this.set({ onlineTableId: tableId, host: null });
    await this.join(tableSocketUrl(central.url, tableId), central.member.name, { auth: central.token, spectator: true });
  }

  /**
   * Tables en ligne : le serveur confie à cette appli un bot dont c'est le tour, avec la partie telle que ce bot la
   * voit (jamais les mains des autres joueurs). Le bot réfléchit sur les threads de l'appli, puis le coup est
   * renvoyé, sauf si une demande plus récente est arrivée pour ce bot entre-temps (la partie a changé).
   */
  private async pilotBot(client: GameClient, turn: Extract<ServerMessage, { type: "botTurn" }>) {
    this.botTurns.set(turn.botId, turn.version);
    let action = null;
    try {
      action = window.magic ? await window.magic.thinkBot(turn.state, turn.botId, turn.level) : chooseBotAction(turn.state, turn.botId);
    } catch (err) {
      console.warn("Réflexion du bot :", err);
      try {
        action = chooseBotAction(turn.state, turn.botId);
      } catch {
        // Le serveur jouera l'action par défaut.
      }
    }
    if (this.client !== client || this.botTurns.get(turn.botId) !== turn.version) return;
    client.sendBotAction(turn.botId, turn.version, action);
  }

  /** Clic molette : montre une carte visible de tous ou un joueur aux autres pendant quelques secondes. */
  signal(target: SignalTarget) {
    if (this.state.spectator) return;
    this.client?.signal(target);
  }

  /** Fin de partie : demande la revanche (même table, mêmes joueurs et mêmes decks). */
  rematch() {
    this.client?.rematch();
  }

  /** Répond au vote ouvert quand un joueur est déconnecté. */
  voteDisconnect(choice: DisconnectChoice) {
    this.client?.voteDisconnect(choice);
  }

  private async join(url: string, name: string, extra: { hostKey?: string; token?: string; auth?: string; spectator?: boolean }) {
    this.client?.close();
    const info = await window.magic?.appInfo().catch(() => undefined);
    const app = info ? { version: info.version, ...(info.commit ? { commit: info.commit } : {}), ...(info.engine !== undefined ? { engine: info.engine } : {}) } : undefined;
    const client = new GameClient({ url, name, ...extra, ...(app ? { app } : {}) });
    this.client = client;
    this.rawView = null;
    this.botTurns.clear();
    signals.clear();
    this.set({ connecting: true, chat: [], view: null, lobby: null, clock: null, waiting: [], vote: null, campaignGains: null });
    // Chargement des traductions du serveur du groupe (seulement ce qui a changé) : 10 s au plus, la suite
    // continue en arrière-plan. Sans serveur, en anglais ou hors ligne (réseau local) : aucun délai.
    await this.loadServerTranslations();
    if (this.client !== client) return;

    client.on("welcome", (w) => {
      // Un spectateur n'a pas de place à reprendre : rien n'est gardé pour la reconnexion automatique.
      if (!w.spectator) storage.setSession({ url, token: w.token, name, isHost: w.isHost });
      if (this.state.reconnecting) this.toast("Reconnecté à la table.", "info");
      this.set({ connected: true, reconnecting: false, connecting: false, playerId: w.playerId, isHost: w.isHost, spectator: w.spectator === true });
    });
    client.on("lobby", (lobby) => {
      this.set({ lobby, screen: lobby.started ? (this.state.view ? "game" : this.state.screen) : "lobby" });
    });
    client.on("state", (view) => {
      // L'hôte n'envoie que la fin du journal : on garde le début reçu avant, pour remonter jusqu'au début de la partie.
      this.rawView = { ...view, log: mergeLog(this.rawView?.log ?? [], view.log) };
      this.set({ view: localizer.apply(view), screen: "game" });
    });
    client.on("clock", (clock) => this.set({ clock }));
    client.on("waiting", (waiting) => this.set({ waiting }));
    client.on("campaignGains", (m) => this.set({ campaignGains: { gameId: m.gameId, gains: m.gains } }));
    client.on("vote", ({ vote, decided }) => {
      this.set({ vote });
      if (decided === "attendre") this.toast("Vote : on attend le joueur absent (nouveau vote dans 5 minutes s'il ne revient pas).", "info");
    });
    // Traductions des cartes : partagées avec les autres joueurs par l'hôte.
    client.on("translations", ({ lang, cards }) => localizer.receive(lang, cards));
    localizer.setSharer((lang, cards) => {
      // L'hôte refuse tout message d'un spectateur : sans ce test, un message d'erreur s'affichait à chaque nouvelle carte.
      if (this.client === client && !this.state.spectator) client.shareTranslations(lang, cards);
    });
    client.on("signal", (s) => signals.add(s.fromName, s.target));
    client.on("chat", (c) => this.set({ chat: [...this.state.chat.slice(-199), c] }));
    client.on("botTurn", (turn) => void this.pilotBot(client, turn));
    client.on("error", (e) => {
      this.toast(e.message);
      if (e.fatal) this.leave();
    });
    client.on("disconnected", ({ willReconnect }) => {
      // Un seul bandeau pendant toute la coupure, au lieu d'un message par essai.
      this.set({ connected: false, reconnecting: willReconnect });
    });

    try {
      await client.connect();
    } catch (err) {
      if (this.client === client) {
        this.client = null;
        this.set({ connecting: false });
      }
      this.toast(texteErreur(err));
    }
  }

  /** Ferme l'attente des traductions (« Continuer sans attendre ») : elles finissent d'arriver en arrière-plan. */
  skipTranslations: () => void = () => undefined;

  /**
   * Écran de chargement : l'écran n'apparaît que si la récupération dure plus de 0,4 s (sinon rien ne clignote),
   * avec une barre de progression par pages reçues. 30 s au plus ; le joueur peut aussi continuer sans attendre.
   */
  private async loadServerTranslations() {
    const skip = new Promise<void>((resolve) => {
      this.skipTranslations = resolve;
    });
    const off = window.magic?.central.onTranslationsProgress((p) => {
      if (this.state.translationsLoading) this.set({ translationsLoading: p });
    });
    const timer = setTimeout(() => this.set({ translationsLoading: { done: 0, total: 0 } }), 400);
    try {
      await localizer.syncFromServer({ waitMs: 30_000, minAgeMs: 10 * 60_000, giveUp: skip });
    } finally {
      clearTimeout(timer);
      off?.();
      this.skipTranslations = () => undefined;
      if (this.state.translationsLoading) this.set({ translationsLoading: null });
    }
  }

  /** Vue reçue de l'hôte, noms de cartes en anglais (rapport de bug : le moteur lit l'Oracle anglais). */
  get rawGameView(): GameView | null {
    return this.rawView;
  }

  /** Heure de la dernière action envoyée par ce joueur (pour le son de priorité). */
  lastActAt = 0;

  /** Envoie une action ; affiche l'erreur si l'hôte la refuse. */
  async act(action: GameAction): Promise<boolean> {
    if (!this.client || this.state.spectator) return false;
    // Partie terminée (victoire annoncée) : plus aucune action de jeu ; l'hôte les refuse aussi.
    if (this.rawGameView?.outcome.winners) return false;
    this.lastActAt = Date.now();
    const result = await this.client.act(action);
    // Le moteur nomme les cartes en anglais : le refus suit la langue choisie, comme le journal.
    if (!result.ok && result.error) this.toast(this.state.view ? localizeLogMessage(this.state.view, result.error) : result.error);
    return result.ok;
  }

  leave() {
    this.client?.close();
    this.client = null;
    localizer.setSharer(null);
    if (this.state.isHost) void window.magic?.stopHost();
    this.rawView = null;
    this.set({ ...initial, toasts: this.state.toasts });
  }
}

export const session = new Session();

export function useSession(): SessionState {
  return useSyncExternalStore(session.subscribe, () => session.state);
}
