import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { CentralStore, createHandler, nodeSql, serveCentral } from "@magic-trims/central";
import { ENGINE_VERSION, PROTOCOL_VERSION } from "@magic-trims/core";
import { startHeartbeat, WS_SERVER_OPTIONS } from "@magic-trims/host";
import { WebSocketServer } from "ws";
import type { ServeurConfig } from "./config.js";
import { journalMuet, type Journal } from "./journal.js";
import { scryfallDeFond, TraductionsDeFond, type SourceCartes } from "./traductions.js";
import type { ListePrecons } from "./precons.js";
import { TableFullError, TableManager, type TableManagerOptions } from "./tables.js";

/**
 * Le serveur Magic Trims hébergé chez le user : un seul processus et un seul
 * port pour tout le jeu en ligne.
 *
 *   GET  /sante               état du serveur (vérification de Docker), sans authentification
 *   GET  /api/tables          tables du groupe du joueur connecté (jeton d'appareil Discord)
 *   POST /api/tables          ouvre une table : identifiant et clé d'hôte (créateur seulement)
 *   /api/…                    serveur central (Discord, decks, historique, annonces) : packages/central
 *   WebSocket /tables/<id>    une table de jeu (protocole de l'hôte : packages/host)
 *
 * Plan du chantier : docs/etudes/parties-en-ligne.md ; installation : docs/serveur-maison.md.
 */

export interface Serveur {
  port: number;
  store: CentralStore;
  tables: TableManager;
  /** Tâche de fond des traductions (absente si coupée). */
  traductions: TraductionsDeFond | null;
  /** Arrêt propre : plus de nouvelle connexion, tables sauvegardées, base fermée. */
  close(): Promise<void>;
}

export interface ServeurOptions extends ServeurConfig {
  log?: Journal;
  /** Réglages des tables (délais de nettoyage, horloge : tests). */
  tableOptions?: Partial<Omit<TableManagerOptions, "dir" | "maxTables" | "log">>;
  /**
   * Tâche de fond des traductions : absente = non lancée (essais). `main.ts` la fournit avec Scryfall et
   * les préconstruits livrés avec l'image.
   */
  traductions?: { source: SourceCartes; precons?: ListePrecons; reposMs?: number };
  /** Fichier SQLite (`:memory:` pour les tests ; `<dataDir>/central.sqlite` par défaut). */
  dbPath?: string;
}

const SWEEP_MS = 60_000;

export async function startServeur(options: ServeurOptions): Promise<Serveur> {
  const log = options.log ?? journalMuet;
  const startedAt = Date.now();
  const sql = nodeSql(options.dbPath ?? join(options.dataDir, "central.sqlite"));
  const store = new CentralStore(sql);
  const central = createHandler(store, {
    adminKey: options.adminKey,
    discord: options.discord,
    webhookUrl: options.webhookUrl,
    resultsWebhookUrl: options.resultsWebhookUrl,
    decksWebhookUrl: options.decksWebhookUrl,
  });

  const tables = new TableManager({
    dir: join(options.dataDir, "tables"),
    maxTables: options.maxTables,
    log,
    app: { version: options.version, engine: ENGINE_VERSION },
    ...options.tableOptions,
  });
  await tables.restore();

  const traductions = options.traductions
    ? new TraductionsDeFond({
        store,
        log,
        langues: options.languesCartes,
        source: options.traductions.source,
        ...(options.traductions.precons ? { precons: options.traductions.precons } : {}),
        ...(options.traductions.reposMs !== undefined ? { reposMs: options.traductions.reposMs } : {}),
      })
    : null;
  traductions?.demarrer();

  const clientIp = (req: IncomingMessage) => {
    if (options.trustProxy) {
      const forwarded = req.headers["x-forwarded-for"];
      const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
      const real = req.headers["x-real-ip"];
      if (first) return first;
      if (typeof real === "string" && real) return real;
    }
    return req.socket.remoteAddress ?? "?";
  };

  const sendJson = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const authenticate = async (req: IncomingMessage) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    return token ? store.authenticate(token) : null;
  };

  async function handleTables(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const auth = await authenticate(req);
    if (!auth) return sendJson(res, 401, { error: "Connexion au groupe expirée : reconnecte-toi avec Discord." });
    if (req.method === "GET") {
      return sendJson(res, 200, {
        max: tables.max,
        tables: tables.list(auth.group.id).map(({ id, createdAt, players, connected, started, finished, creatorId }) => ({
          id,
          createdAt,
          players,
          connected,
          started,
          finished,
          mine: creatorId === auth.member.id,
        })),
      });
    }
    if (req.method === "POST") {
      try {
        const { id, hostKey } = tables.create(auth.group.id, auth.member.id);
        log("info", "Table demandée", { table: id, groupe: auth.group.id });
        return sendJson(res, 201, { id, hostKey, path: `/tables/${id}`, engine: ENGINE_VERSION, protocol: PROTOCOL_VERSION });
      } catch (err) {
        if (err instanceof TableFullError) return sendJson(res, 503, { error: err.message });
        throw err;
      }
    }
    res.writeHead(405, { Allow: "GET, POST" });
    res.end();
  }

  const http: Server = createServer((req, res) => {
    const begin = Date.now();
    const path = (req.url ?? "/").split("?")[0]!;
    res.on("finish", () => {
      // Les lectures réussies (synchronisation des decks, listes) ne sont pas journalisées : trop fréquentes.
      if (path !== "/sante" && (res.statusCode >= 400 || req.method !== "GET")) log(res.statusCode >= 500 ? "erreur" : "info", "Requête", { methode: req.method, chemin: path.replace(/[0-9a-f]{16,}/g, "…"), statut: res.statusCode, ms: Date.now() - begin });
    });
    void (async () => {
      if (path === "/sante" && (req.method === "GET" || req.method === "HEAD")) {
        return sendJson(res, 200, {
          ok: true,
          version: options.version,
          engine: ENGINE_VERSION,
          protocol: PROTOCOL_VERSION,
          tables: tables.size,
          maxTables: tables.max,
          uptimeS: Math.round((Date.now() - startedAt) / 1000),
        });
      }
      if (path === "/api/tables") return handleTables(req, res);
      return serveCentral(central, req, res, clientIp(req), options.trustProxy);
    })().catch((err: unknown) => {
      log("erreur", "Erreur pendant une requête", { chemin: path, erreur: (err as Error)?.message ?? String(err) });
      if (!res.headersSent) sendJson(res, 500, { error: "Erreur interne du serveur." });
      else res.end();
    });
  });

  const wss = new WebSocketServer({ noServer: true, ...WS_SERVER_OPTIONS });
  const stopHeartbeat = startHeartbeat(wss, tables.aliveMap);
  const refuse = (socket: Duplex, status: string) => {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };
  http.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on("error", () => socket.destroy());
    const id = /^\/tables\/([0-9a-f]{16})$/.exec((req.url ?? "").split("?")[0]!)?.[1];
    if (!id || !tables.has(id)) return refuse(socket, "404 Not Found");
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!tables.attach(id, ws)) {
        ws.close(4029, "Table pleine ou fermée");
        return;
      }
      log("info", "Connexion à une table", { table: id, compression: ws.extensions.includes("permessage-deflate") });
    });
  });

  const sweeper = setInterval(() => tables.sweep(), SWEEP_MS);
  sweeper.unref();

  const port = await new Promise<number>((resolve, reject) => {
    http.once("error", (err: NodeJS.ErrnoException) => {
      reject(err.code === "EADDRINUSE" ? new Error(`Le port ${options.port} est déjà utilisé.`) : err);
    });
    http.listen(options.port, options.hostname, () => {
      const address = http.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
  log("info", "Serveur Magic Trims démarré", {
    port,
    version: options.version,
    moteur: ENGINE_VERSION,
    tables: `${tables.size}/${tables.max}`,
    administration: options.adminKey ? "ouverte" : "fermée",
    mandataire: options.trustProxy,
  });

  let closing: Promise<void> | null = null;
  return {
    port,
    store,
    tables,
    traductions,
    close() {
      closing ??= (async () => {
        clearInterval(sweeper);
        stopHeartbeat();
        await traductions?.arreter();
        const closed = new Promise<void>((resolve) => http.close(() => resolve()));
        await tables.close();
        await new Promise<void>((resolve) => wss.close(() => resolve()));
        http.closeAllConnections();
        await closed;
        sql.close();
        log("info", "Serveur arrêté proprement");
      })();
      return closing;
    },
  };
}
