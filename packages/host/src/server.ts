import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { DEFAULT_PORT, type AppVersion, type CardVerifier } from "@magic-trims/core";
import { WebSocketServer, type WebSocket } from "ws";
import { GameHost, type BotThinker, type GameReport, type HostSnapshot } from "./game-host.js";
import { debouncedSaver } from "./persistence.js";
import { attachSocket, startHeartbeat, WS_SERVER_OPTIONS } from "./sockets.js";

export interface HostServerOptions {
  /** Port d'écoute (47474 par défaut ; 0 = n'importe quel port libre). */
  port?: number;
  /** Fichier de sauvegarde automatique de la partie. */
  savePath?: string;
  /** Partie à reprendre. */
  restore?: HostSnapshot;
  /** Graine des mélanges (tests). */
  seed?: number;
  /** Version de l'appli de l'hôte (journal de partie). */
  app?: AppVersion;
  /** Appelé à la fin (ou à l'interruption) d'une partie contre des bots : journal complet, à garder en local. */
  onBotGame?: (report: GameReport) => void;
  /** Vérifie le texte des cartes des decks des autres joueurs (l'appli : cache Scryfall de l'hôte). */
  cardVerifier?: CardVerifier;
  /** Réflexion des bots hors du fil principal (l'appli : threads). */
  botThinker?: BotThinker;
}

export interface HostServer {
  host: GameHost;
  port: number;
  /** Clé à donner au client de l'appli qui héberge, pour qu'il soit reconnu comme hôte. */
  hostKey: string;
  close(): Promise<void>;
}

/**
 * Lance le serveur de la partie solo (contre des bots) dans l'appli : il n'écoute que sur ce PC
 * (127.0.0.1). Les parties entre amis se jouent aux tables du serveur maison (`packages/serveur`).
 */
export async function startHostServer(options: HostServerOptions = {}): Promise<HostServer> {
  const saver = options.savePath ? debouncedSaver(options.savePath) : null;
  const hostKey = options.restore?.hostKey ?? randomBytes(16).toString("hex");
  const hostOptions = {
    hostKey,
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.app ? { app: options.app } : {}),
    ...(options.onBotGame ? { onBotGame: options.onBotGame } : {}),
    ...(options.botThinker ? { botThinker: options.botThinker } : {}),
    ...(options.cardVerifier ? { cardVerifier: options.cardVerifier } : {}),
    ...(saver ? { onChange: (s: HostSnapshot) => saver.save(s) } : {}),
  };
  const host = options.restore ? GameHost.restore(options.restore, hostOptions) : new GameHost(hostOptions);

  const http: Server = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Magic Trims : serveur de partie.\n");
  });
  const wss = new WebSocketServer({ server: http, ...WS_SERVER_OPTIONS });
  const alive = new WeakMap<WebSocket, boolean>();
  // `ws` répète les erreurs du serveur HTTP (port déjà pris) : sans écouteur, l'appli s'arrêtait sur une fenêtre d'erreur
  // au lieu d'afficher le message ci-dessous.
  wss.on("error", () => undefined);
  wss.on("connection", (socket) => attachSocket(host, socket, alive));
  const stopHeartbeat = startHeartbeat(wss, alive);

  const port = await new Promise<number>((resolve, reject) => {
    http.once("error", (err: NodeJS.ErrnoException) => {
      reject(
        err.code === "EADDRINUSE"
          ? new Error(`Le port ${options.port ?? DEFAULT_PORT} est déjà utilisé : Magic Trims est sans doute déjà ouvert dans une autre fenêtre. Ferme-la, puis réessaie.`)
          : err,
      );
    });
    // Partie solo de l'appli : seule l'appli de ce PC s'y connecte (les parties entre amis passent par le serveur maison).
    http.listen(options.port ?? DEFAULT_PORT, "127.0.0.1", () => {
      const address = http.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });

  return {
    host,
    port,
    hostKey,
    async close() {
      stopHeartbeat();
      host.stopBots();
      // Partie contre des bots interrompue : le journal est quand même écrit.
      host.flushBotGame();
      for (const socket of wss.clients) socket.close(1001, "Fin de la partie");
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await saver?.flush();
    },
  };
}
