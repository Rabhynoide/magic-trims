import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CENTRAL_DEFAULT_PORT } from "@magic-trims/core";
import { createHandler, type CentralHandler, type HandlerOptions } from "./handler.js";
import { CentralStore, type Sql } from "./store.js";

/**
 * Serveur central en Node : essai local et tests, et serveur maison
 * (`packages/serveur`, qui le réunit aux tables de jeu dans une image Docker).
 * Utilisé par le serveur maison (`packages/serveur`) et par l'essai local.
 */

export interface CentralServerOptions {
  /** Port d'écoute (47475 par défaut ; 0 = n'importe quel port libre). */
  port?: number;
  /** Adresse d'écoute (toutes les interfaces par défaut). */
  hostname?: string;
  /** Fichier SQLite (`:memory:` pour les tests). */
  dbPath: string;
  adminKey?: string;
  /** Application Discord (obligatoire). */
  discord: HandlerOptions["discord"];
  /** Webhook Discord prévenu à l'ouverture d'une table (facultatif). */
  webhookUrl?: string;
  /** Webhooks facultatifs des salons « résultats » et « decks partagés ». */
  resultsWebhookUrl?: string;
  decksWebhookUrl?: string;
  /** Forum Discord des bugs (bouton « Signaler un bug ») : webhook, étiquettes, journal d'une table. */
  bugsWebhookUrl?: string;
  bugsTagIds?: string[];
  bugSnapshot?: HandlerOptions["bugSnapshot"];
  /** Données du mode Campagne (boosters, préconstruits). */
  progression?: HandlerOptions["progression"];
}

export interface CentralServer {
  port: number;
  store: CentralStore;
  close(): Promise<void>;
}

/** SQLite de Node (`node:sqlite`, Node 22.13 ou plus). */
export function nodeSql(path: string): Sql & { close(): void } {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // WAL : lectures pendant une écriture ; synchronous NORMAL : sûr en WAL (au pire la dernière transaction
  // perdue sur coupure de courant, jamais une base abîmée) ; busy_timeout : attend un verrou au lieu d'échouer.
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  return {
    script: (sql) => db.exec(sql),
    all: <T>(sql: string, ...params: (string | number | null)[]) => db.prepare(sql).all(...params) as T[],
    run: (sql, ...params) => void db.prepare(sql).run(...params),
    close: () => db.close(),
  };
}

export async function startCentralServer(options: CentralServerOptions): Promise<CentralServer> {
  const sql = nodeSql(options.dbPath);
  const store = new CentralStore(sql);
  const handler = createHandler(store, { adminKey: options.adminKey, discord: options.discord, webhookUrl: options.webhookUrl, resultsWebhookUrl: options.resultsWebhookUrl, decksWebhookUrl: options.decksWebhookUrl, bugsWebhookUrl: options.bugsWebhookUrl, bugsTagIds: options.bugsTagIds, bugSnapshot: options.bugSnapshot, progression: options.progression });

  const http: Server = createServer((req, res) => void serveCentral(handler, req, res, req.socket.remoteAddress ?? "?"));

  const port = await new Promise<number>((resolve, reject) => {
    http.once("error", (err: NodeJS.ErrnoException) => {
      reject(
        err.code === "EADDRINUSE" ? new Error(`Le port ${options.port ?? CENTRAL_DEFAULT_PORT} est déjà utilisé.`) : err,
      );
    });
    http.listen(options.port ?? CENTRAL_DEFAULT_PORT, options.hostname, () => {
      const address = http.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });

  return {
    port,
    store,
    async close() {
      await new Promise<void>((resolve) => {
        http.close(() => resolve());
        http.closeAllConnections();
      });
      sql.close();
    },
  };
}

/**
 * Passe une requête HTTP de Node au gestionnaire du serveur central (API web `Request` / `Response`).
 * `trustProxy` : derrière un mandataire inverse qui termine le HTTPS (BunkerWeb), le schéma vient de
 * `X-Forwarded-Proto`, sinon l'adresse de retour Discord serait en `http://`.
 */
export async function serveCentral(
  handler: CentralHandler,
  req: IncomingMessage,
  res: ServerResponse,
  clientIp: string,
  trustProxy = false,
): Promise<void> {
  try {
    const response = await handler(await toRequest(req, trustProxy), clientIp);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}

async function toRequest(req: IncomingMessage, trustProxy: boolean): Promise<Request> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    // Le gestionnaire refuse au-delà de 8 Mo (journal de partie) ; inutile de garder plus en mémoire.
    if (size > 9 * 1024 * 1024) break;
    chunks.push(chunk as Buffer);
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
  }
  const method = req.method ?? "GET";
  const forwarded = trustProxy ? String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]!.trim() : "";
  const scheme = forwarded === "https" ? "https" : "http";
  return new Request(`${scheme}://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
    method,
    headers,
    ...(method !== "GET" && method !== "HEAD" ? { body: Buffer.concat(chunks) } : {}),
  });
}
