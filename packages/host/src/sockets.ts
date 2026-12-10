import { randomUUID } from "node:crypto";
import type { ServerOptions, WebSocket, WebSocketServer } from "ws";
import type { ConnectionIdentity, GameHost } from "./game-host.js";
import { RateLimiter } from "./rate-limit.js";

/**
 * Branchement des connexions WebSocket sur un `GameHost`, commun à l'hôte de
 * l'appli (`server.ts`) et au serveur en ligne (`packages/serveur`).
 */

/** Messages plus gros refusés (un deck de 100 cartes pèse environ 200 Ko). */
export const MAX_PAYLOAD = 8 * 1024 * 1024;
export const HEARTBEAT_MS = 15_000;

/**
 * Options du `WebSocketServer`. Compression `permessage-deflate` (RFC 7692) :
 * chaque action renvoie la vue complète à chaque joueur (≈ 80 Ko), réduite à
 * ≈ 9 % pour 2 à 4 ms de CPU par action (mesure du lot 0,
 * docs/etudes/parties-en-ligne.md). Sans contexte gardé d'un message à
 * l'autre, comme la mesure : pas de mémoire de compression par connexion.
 * Le client (WebSocket du navigateur, d'Electron ou de Node) la négocie seul ;
 * un client qui ne la propose pas reçoit les messages non compressés.
 */
export const WS_SERVER_OPTIONS = {
  maxPayload: MAX_PAYLOAD,
  perMessageDeflate: {
    threshold: 1024,
    serverNoContextTakeover: true,
    clientNoContextTakeover: true,
    zlibDeflateOptions: { level: 6 },
  },
} satisfies ServerOptions;

export interface SocketHooks {
  /** Appelé à la fermeture de la connexion (après `host.disconnect`). */
  onClose?: () => void;
  /** Membre vérifié par le serveur en ligne avant le branchement (voir `GameHost.connect`). */
  identity?: ConnectionIdentity;
  /** Premier message déjà lu (et vérifié) par le serveur en ligne, à traiter tout de suite. */
  first?: unknown;
}

/**
 * Relie une connexion à l'arbitre de la partie : envoi des messages, limite de
 * débit (`RateLimiter`), déconnexion. Les connexions mortes sont coupées par
 * `startHeartbeat`.
 */
export function attachSocket(host: GameHost, socket: WebSocket, alive: WeakMap<WebSocket, boolean>, hooks: SocketHooks = {}): void {
  const connId = randomUUID();
  alive.set(socket, true);
  host.connect(connId, (msg) => {
    if (socket.readyState !== socket.OPEN) return;
    socket.send(JSON.stringify(msg));
    if (msg.type === "error" && msg.fatal) socket.close(4000, "fatal");
  }, hooks.identity);
  socket.on("pong", () => alive.set(socket, true));
  const limiter = new RateLimiter();
  socket.on("message", (data, isBinary) => {
    if (isBinary) return;
    const verdict = limiter.take();
    if (verdict === "kick") return socket.close(4008, "Trop de messages");
    if (verdict === "drop") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.toString());
    } catch {
      return;
    }
    host.receive(connId, parsed);
  });
  socket.on("close", () => {
    host.disconnect(connId);
    hooks.onClose?.();
  });
  socket.on("error", () => socket.terminate());
  if (hooks.first !== undefined) host.receive(connId, hooks.first);
}

/** Détecte les connexions mortes (PC en veille, Wi-Fi coupé…) : ping toutes les 15 s. Rend la fonction d'arrêt. */
export function startHeartbeat(wss: WebSocketServer, alive: WeakMap<WebSocket, boolean>, everyMs = HEARTBEAT_MS): () => void {
  const timer = setInterval(() => {
    for (const socket of wss.clients) {
      if (alive.get(socket) === false) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
  }, everyMs);
  return () => clearInterval(timer);
}
