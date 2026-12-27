import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { announceGame, announceTable, CentralStore, createHandler, nodeSql, serveCentral, type HandlerOptions } from "@magic-trims/central";
import { ENGINE_VERSION, PROTOCOL_VERSION, type CardVerifier } from "@magic-trims/core";
import { packGameLog, startHeartbeat, WS_SERVER_OPTIONS, type GameReport, type OptionsCampagne } from "@magic-trims/host";
import { WebSocketServer, type WebSocket } from "ws";
import type { ServeurConfig } from "./config.js";
import { journalMuet, type Journal } from "./journal.js";
import { scryfallDeFond, TraductionsDeFond, type SourceCartes } from "./traductions.js";
import type { ListePrecons } from "./precons.js";
import { TableConflictError, TableFullError, TableManager, type TableInfo, type TableManagerOptions } from "./tables.js";
import { createAdmin } from "./admin.js";
import { MiseAJour, registreGhcr, watchtower, type Declencheur, type MiseAJourOptions, type SourceVersions } from "./mise-a-jour.js";
import { RelaisGithub } from "./relais-github.js";
import { Presence } from "./presence.js";

/**
 * Le serveur Magic Trims hébergé chez le user : un seul processus et un seul
 * port pour tout le jeu en ligne.
 *
 *   GET  /sante               état du serveur (vérification de Docker), sans authentification
 *   /admin                    page d'administration (clé `ADMIN_KEY`) : versions, mise à jour, tables (admin.ts)
 *   GET  /api/tables          tables du groupe du joueur connecté (jeton d'appareil Discord)
 *   GET/POST /api/membres     membres du groupe et leur état (en ligne, absent, en partie) ; POST = battement de présence
 *   POST /api/tables          ouvre une table (ou rend celle déjà ouverte par ce membre), message Discord
 *   /api/…                    serveur central (Discord, decks, historique, annonces) : packages/central
 *   WebSocket /tables/<id>    une table de jeu (protocole de l'hôte : packages/host). Le premier message
 *                             (`hello`) porte le jeton d'appareil (`auth`) : seul un membre du groupe de la
 *                             table entre, sous son nom du groupe, et retrouve sa place depuis tout appareil.
 *
 * Décisions, installation et pièges : docs/serveur-maison.md.
 */

export interface Serveur {
  port: number;
  store: CentralStore;
  tables: TableManager;
  /** Tâche de fond des traductions (absente si coupée). */
  traductions: TraductionsDeFond | null;
  /** Mises à jour après les parties (lot 6). */
  miseAJour: MiseAJour;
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
  /** Données du mode Campagne (boosters, préconstruits) : `main.ts` les fournit ; absentes, la Campagne répond 503. */
  progression?: HandlerOptions["progression"];
  traductions?: { source: SourceCartes; precons?: ListePrecons; reposMs?: number };
  /** Fichier SQLite (`:memory:` pour les tests ; `<dataDir>/central.sqlite` par défaut). */
  dbPath?: string;
  /** Vérifie le texte des cartes des decks envoyés aux tables (Scryfall : `main.ts`) ; absent : pas de vérification (essais). */
  cardVerifier?: CardVerifier;
  /**
   * Mises à jour (tests) : source des versions et déclencheur remplaçant le registre GHCR et Watchtower de
   * `miseAJour`, et délais.
   */
  majTest?: { source?: SourceVersions; declencheur?: Declencheur; options?: Partial<Omit<MiseAJourOptions, "version" | "tables" | "log" | "source" | "declencheur">> };
}

/**
 * Une appli dont la version du moteur diffère de celle du serveur ne crée ni ne rejoint de table : les deux
 * ne joueraient pas les mêmes règles. Rend le message à afficher, ou `null` (version absente : appli ancienne,
 * laissée passer comme avant).
 */
function engineProblem(engine: number | undefined): string | null {
  if (engine === undefined || engine === ENGINE_VERSION) return null;
  return engine < ENGINE_VERSION
    ? `Ton appli n'a pas la même version des règles que le serveur (appli ${engine}, serveur ${ENGINE_VERSION}) : mets l'appli à jour pour jouer en ligne.`
    : `Le serveur n'a pas encore la nouvelle version des règles (serveur ${ENGINE_VERSION}, ton appli ${engine}) : il se met à jour après les parties en cours. Réessaie dans un moment.`;
}

/** Délai laissé à une connexion pour se présenter (`hello` avec le jeton) avant d'être coupée. */
const HELLO_TIMEOUT_MS = 10_000;

const SWEEP_MS = 60_000;

export async function startServeur(options: ServeurOptions): Promise<Serveur> {
  const log = options.log ?? journalMuet;
  const startedAt = Date.now();
  const sql = nodeSql(options.dbPath ?? join(options.dataDir, "central.sqlite"));
  const store = new CentralStore(sql);
  const handlerOptions: HandlerOptions = {
    adminKey: options.adminKey,
    discord: options.discord,
    webhookUrl: options.webhookUrl,
    resultsWebhookUrl: options.resultsWebhookUrl,
    decksWebhookUrl: options.decksWebhookUrl,
    bugsWebhookUrl: options.bugsWebhookUrl,
    bugsTagIds: options.bugsTagIds,
    progression: options.progression,
    // Rapport de bug depuis une table en ligne : le journal complet est pris ici, jamais envoyé par l'appli.
    bugSnapshot: (tableId, groupId, memberId) => tables.bugSnapshot(tableId, groupId, memberId),
  };
  const central = createHandler(store, handlerOptions);
  const groupName = (id: string) => store.listGroups().find((g) => g.id === id)?.name ?? "?";

  /** Partie finie (entre membres, ou de Campagne) : enregistrée dans l'historique du groupe (au nom du créateur de la table) et annoncée. */
  const recordGame = (table: TableInfo, report: GameReport) => {
    const isNew = store.gameLog(table.groupId, report.summary.id) === null;
    store.saveGame(table.groupId, { id: table.creatorId, name: table.creatorName }, report.summary, packGameLog(report.log));
    log("info", "Partie enregistrée dans l'historique", { table: table.id, tours: report.summary.turns });
    // Les parties contre des bots ne sont pas annoncées sur Discord.
    if (isNew && !report.summary.bots) void announceGame(handlerOptions, groupName(table.groupId), report.summary);
  };

  /** Parties Campagne : les decks sont vérifiés contre la collection et les gains versés par le serveur central (même processus). */
  const campaign: OptionsCampagne | undefined = store.progression
    ? {
        cartesManquantes: (membre, noms) => {
          const compte = store.discordIdOf(membre);
          const prog = store.progression!;
          if (!compte || !prog.etat(compte).commence) return null;
          return prog.cartesManquantes(compte, noms);
        },
        declarer: (resultat) => {
          const prog = store.progression!;
          const comptes = new Map(resultat.joueurs.map((j) => [j.account, store.discordIdOf(j.account)]));
          const gains = prog.verserGains({
            id: resultat.id,
            // L'Elo (et l'écart qui règle le bonus de victoire) est calculé par le serveur central dans `verserGains`.
            joueurs: resultat.joueurs.flatMap((j) => (comptes.get(j.account) ? [{ discordId: comptes.get(j.account)!, issue: j.issue }] : [])),
            bots: resultat.bots,
            botsVainqueurs: resultat.botsVainqueurs ?? [],
          });
          log("info", "Gains de Campagne versés", { partie: resultat.id, joueurs: gains.length });
          return resultat.joueurs.map((j) => ({ account: j.account, pieces: gains.find((g) => g.discordId === comptes.get(j.account))?.pieces ?? 0, elo: gains.find((g) => g.discordId === comptes.get(j.account))?.elo }));
        },
      }
    : undefined;

  const tables = new TableManager({
    ...(campaign ? { campaign } : {}),
    dir: join(options.dataDir, "tables"),
    maxTables: options.maxTables,
    log,
    app: { version: options.version, engine: ENGINE_VERSION },
    onGameOver: recordGame,
    ...(options.cardVerifier ? { cardVerifier: options.cardVerifier } : {}),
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

  const maj = options.miseAJour;
  const miseAJour = new MiseAJour({
    version: options.version,
    tables: () => tables.list(),
    log,
    source: options.majTest?.source ?? (maj?.recherche ? registreGhcr({ image: maj.image, ...(maj.jeton ? { jeton: maj.jeton } : {}) }) : undefined),
    declencheur: options.majTest?.declencheur ?? (maj?.watchtower ? watchtower({ ...maj.watchtower, image: maj.image }) : undefined),
    ...(maj ? { auto: maj.auto, intervalleMs: maj.intervalleMin * 60_000 } : {}),
    ...options.majTest?.options,
  });
  miseAJour.demarrer();

  const relaisGithub = options.relaisGithub
    ? new RelaisGithub({ jeton: options.relaisGithub.jeton, depot: options.relaisGithub.depot, workflow: "discord-forum.yml", ref: "main", intervalleMs: options.relaisGithub.intervalleMin * 60_000, log })
    : null;
  relaisGithub?.demarrer();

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

  /** Corps de `POST /api/tables` : version du moteur de l'appli (absente d'une appli ancienne) et type de partie. */
  async function readTableRequest(req: IncomingMessage): Promise<{ engine: number | undefined; campagne: boolean }> {
    let raw = "";
    for await (const chunk of req) {
      raw += String(chunk);
      if (raw.length > 4096) return { engine: undefined, campagne: false };
    }
    try {
      const body = JSON.parse(raw) as { engine?: unknown; campagne?: unknown };
      return { engine: typeof body?.engine === "number" && Number.isInteger(body.engine) ? body.engine : undefined, campagne: body?.campagne === true };
    } catch {
      return { engine: undefined, campagne: false };
    }
  }

  const presence = new Presence();

  async function handleMembres(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const auth = await authenticate(req);
    if (!auth) return sendJson(res, 401, { error: "Connexion au groupe expirée : reconnecte-toi avec Discord." });
    if (req.method !== "GET" && req.method !== "POST") {
      res.writeHead(405, { Allow: "GET, POST" });
      return void res.end();
    }
    if (req.method === "POST") {
      let raw = "";
      for await (const chunk of req) {
        raw += String(chunk);
        if (raw.length > 1024) break;
      }
      let active = true;
      try {
        active = (JSON.parse(raw) as { active?: unknown })?.active !== false;
      } catch {
        /* corps absent ou illisible : membre actif */
      }
      presence.beat(auth.member.id, active);
    }
    return sendJson(res, 200, { members: presence.list(store.listMembers(auth.group.id), tables.list(auth.group.id), auth.member.id) });
  }

  async function handleTables(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const auth = await authenticate(req);
    if (!auth) return sendJson(res, 401, { error: "Connexion au groupe expirée : reconnecte-toi avec Discord." });
    if (req.method === "GET") {
      return sendJson(res, 200, {
        max: tables.max,
        engine: ENGINE_VERSION,
        // Version exacte de l'image (`0.1.<n>`, comme l'appli) : l'appli propose de s'y mettre.
        version: options.version,
        maintenance: miseAJour.creationBloquee,
        tables: tables.list(auth.group.id).map((t) => ({
          id: t.id,
          createdAt: t.createdAt,
          creatorName: t.creatorName,
          players: t.players.map((p) => ({ name: p.name, connected: p.connected })),
          mode: t.mode,
          maxPlayers: t.maxPlayers,
          ...(t.maxBracket !== undefined ? { maxBracket: t.maxBracket } : {}),
          started: t.started,
          finished: t.finished,
          campagne: t.campagne,
          spectators: t.spectators,
          mine: t.creatorId === auth.member.id,
          seated: t.players.some((p) => p.account === auth.member.id),
        })),
      });
    }
    if (req.method === "POST") {
      const request = await readTableRequest(req);
      const versionProblem = engineProblem(request.engine);
      if (versionProblem) return sendJson(res, 409, { error: versionProblem, engine: ENGINE_VERSION });
      const own = tables.list(auth.group.id).find((t) => t.creatorId === auth.member.id && !t.finished);
      const blocked = miseAJour.creationBloquee;
      if (blocked && (!own || miseAJour.entreeBloquee)) return sendJson(res, 503, { error: blocked, maintenance: true });
      try {
        if (request.campagne) {
          const compte = store.discordIdOf(auth.member.id);
          if (!compte || !store.progression?.etat(compte).commence) return sendJson(res, 409, { error: "Choisis d'abord ton préconstruit de départ dans la Campagne." });
        }
        const { id, existing } = tables.create(auth.group.id, auth.member, request.campagne);
        if (!existing) {
          log("info", "Table demandée", { table: id, groupe: auth.group.id });
          void announceTable(handlerOptions, auth.member.name, auth.group.name);
        }
        return sendJson(res, existing ? 200 : 201, { id, path: `/tables/${id}`, engine: ENGINE_VERSION, protocol: PROTOCOL_VERSION, existing, campagne: request.campagne });
      } catch (err) {
        if (err instanceof TableFullError) return sendJson(res, 503, { error: err.message });
        if (err instanceof TableConflictError) return sendJson(res, 409, { error: err.message });
        throw err;
      }
    }
    res.writeHead(405, { Allow: "GET, POST" });
    res.end();
  }

  const sante = () => ({
    ok: true,
    version: options.version,
    engine: ENGINE_VERSION,
    protocol: PROTOCOL_VERSION,
    tables: tables.size,
    maxTables: tables.max,
    uptimeS: Math.round((Date.now() - startedAt) / 1000),
  });
  const handleAdmin = createAdmin({
    adminKey: options.adminKey,
    ...(options.adminDiscord ? { discord: { ...options.discord, ...options.adminDiscord } } : {}),
    trustProxy: options.trustProxy,
    log: (niveau, message, details) => log(niveau, message, details),
    miseAJour,
    traductions,
    store,
    tables: () => tables.list(),
    groupName,
    sante,
    clientIp,
  });

  const http: Server = createServer((req, res) => {
    const begin = Date.now();
    const path = (req.url ?? "/").split("?")[0]!;
    res.on("finish", () => {
      // Les lectures réussies (synchronisation des decks, listes) ne sont pas journalisées : trop fréquentes.
      if (path !== "/sante" && !(path.startsWith("/admin") && req.method === "GET" && res.statusCode < 400) && (res.statusCode >= 400 || req.method !== "GET")) log(res.statusCode >= 500 ? "erreur" : "info", "Requête", { methode: req.method, chemin: path.replace(/[0-9a-f]{16,}/g, "…"), statut: res.statusCode, ms: Date.now() - begin });
    });
    void (async () => {
      if (path === "/sante" && (req.method === "GET" || req.method === "HEAD")) {
        const m = miseAJour.etat();
        return sendJson(res, 200, { ...sante(), miseAJour: m.lancee ? "lancee" : m.attente ? "en-attente" : m.nouvelle ? "disponible" : "a-jour" });
      }
      if (path === "/api/tables") return handleTables(req, res);
      if (path === "/api/membres") return handleMembres(req, res);
      if (await handleAdmin(req, res, path)) return;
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
    if (!id) return refuse(socket, "404 Not Found");
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Un navigateur ne voit pas un refus HTTP : l'appli d'un joueur coupé réessaierait sans fin. On ouvre pour le lui dire.
      if (!tables.has(id)) {
        ws.on("error", () => ws.terminate());
        ws.send(JSON.stringify({ type: "error", fatal: true, message: "Cette table n'existe plus : la partie est terminée, ou le serveur a été mis à jour." }));
        return ws.close(4004, "Table inconnue");
      }
      void admit(id, ws).catch((err: unknown) => {
        log("erreur", "Entrée à une table impossible", { table: id, erreur: (err as Error)?.message ?? String(err) });
        ws.close(1011, "Erreur du serveur");
      });
    });
  });

  /**
   * Entrée à une table : le premier message doit être la présentation (`hello`) avec le jeton d'appareil du
   * groupe (`auth`). Le jeton est vérifié dans la base (même processus), le membre doit être du groupe de la
   * table ; la table reçoit ensuite la présentation, sans le jeton, avec l'identité du membre.
   */
  async function admit(id: string, ws: WebSocket): Promise<void> {
    const refuse = (code: number, message: string) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "error", fatal: true, message }));
      ws.close(code, "Entrée refusée");
    };
    const first = await new Promise<Record<string, unknown> | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), HELLO_TIMEOUT_MS);
      ws.once("message", (data, isBinary) => {
        clearTimeout(timer);
        try {
          const parsed: unknown = isBinary ? null : JSON.parse(data.toString());
          resolve(parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null);
        } catch {
          resolve(null);
        }
      });
      ws.once("close", () => resolve(null));
    });
    if (ws.readyState !== ws.OPEN) return;
    if (!first || first.type !== "hello") return refuse(4001, "Présentation attendue.");
    const { auth: token, ...hello } = first;
    const auth = typeof token === "string" && token.length <= 200 ? await store.authenticate(token) : null;
    if (!auth) return refuse(4001, "Connexion au groupe expirée : reconnecte-toi avec Discord pour rejoindre une table en ligne.");
    if (tables.groupOf(id) !== auth.group.id) return refuse(4003, "Cette table appartient à un autre groupe.");
    const app = hello.app as { engine?: unknown } | undefined;
    const versionProblem = engineProblem(typeof app?.engine === "number" ? app.engine : undefined);
    if (versionProblem) return refuse(4009, versionProblem);
    if (miseAJour.entreeBloquee) {
      // Un joueur qui revient à sa place garde ses essais automatiques : sa table reprend après le redémarrage.
      if (typeof hello.token === "string") return ws.close(1012, "Le serveur redémarre");
      return refuse(4503, "Le serveur redémarre pour une mise à jour : réessaie dans une minute.");
    }
    if (ws.readyState !== ws.OPEN) return;
    if (!tables.attach(id, ws, { account: auth.member.id, name: auth.member.name }, hello)) {
      return refuse(4029, "Table pleine ou fermée.");
    }
    log("info", "Connexion à une table", { table: id, compression: ws.extensions.includes("permessage-deflate") });
  }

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
    administration: [options.adminKey ? "clé" : "", options.adminDiscord ? "Discord" : ""].filter(Boolean).join(" + ") || "fermée",
    miseAJour: !miseAJour.etat().source ? "recherche coupée" : miseAJour.etat().declencheur ? (miseAJour.etat().auto ? "automatique après les parties" : "à la main (page /admin)") : "signalée seulement (Watchtower non configuré)",
    mandataire: options.trustProxy,
  });

  let closing: Promise<void> | null = null;
  return {
    port,
    store,
    tables,
    traductions,
    miseAJour,
    close() {
      closing ??= (async () => {
        clearInterval(sweeper);
        miseAJour.arreter();
        relaisGithub?.arreter();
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
