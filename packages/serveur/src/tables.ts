import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { ENGINE_VERSION, evaluateOutcome, type AppVersion, type CardVerifier, type GameLogFile } from "@magic-trims/core";
import { attachSocket, debouncedSaver, GameHost, type OptionsCampagne, type ConnectionIdentity, type GameReport, type HostSnapshot, type HostSummary } from "@magic-trims/host";
import type { WebSocket } from "ws";
import type { Journal } from "./journal.js";

/**
 * Les tables de jeu du serveur : au plus `maxTables` en même temps, chacune un
 * `GameHost` (le même arbitre que l'hôte de l'appli), sauvegardée sur le volume
 * à chaque changement et reprise au redémarrage du conteneur.
 */

/** Ce qui est écrit sur le disque pour une table (`<dossier>/<id>.json`). */
interface TableFile {
  format: 1;
  /** Un état sauvegardé par une version du moteur n'est jamais relu par une autre. */
  engineVersion: number;
  id: string;
  createdAt: number;
  groupId: string;
  creatorId: string;
  /** Nom du créateur dans le groupe (absent des sauvegardes d'avant le lot 2). */
  creatorName?: string;
  snapshot: HostSnapshot;
}

export interface TableInfo extends HostSummary {
  id: string;
  groupId: string;
  creatorId: string;
  creatorName: string;
  createdAt: number;
  /** Connexions ouvertes. */
  connected: number;
  started: boolean;
  finished: boolean;
  /** Table de partie Campagne (decks de la collection, gains versés à la fin). */
  campagne: boolean;
}

interface Table {
  id: string;
  groupId: string;
  creatorId: string;
  creatorName: string;
  createdAt: number;
  campagne: boolean;
  host: GameHost;
  saver: ReturnType<typeof debouncedSaver<TableFile>>;
  sockets: Set<WebSocket>;
  /** Dernier changement de la table, ou dernière déconnexion. */
  lastActivity: number;
  finishedAt: number | null;
}

export interface TableManagerOptions {
  dir: string;
  maxTables: number;
  log: Journal;
  app?: AppVersion;
  /** Salon (partie non commencée) sans personne : supprimé après ce délai (5 min par défaut). */
  idleLobbyMs?: number;
  /** Partie commencée sans personne de connecté : abandonnée après ce délai (30 min par défaut). */
  abandonedMs?: number;
  /** Partie terminée sans personne de connecté : supprimée après ce délai (1 min par défaut). */
  finishedMs?: number;
  /** Connexions au plus par table (5 joueurs, reconnexions et onglets en trop compris). */
  maxSocketsPerTable?: number;
  /** Parties Campagne : vérification des decks et versement des gains (absent : le mode Campagne est indisponible). */
  campaign?: OptionsCampagne;
  /** Délai avant de réessayer de verser des gains (tests). */
  campaignRetryMs?: number;
  /** Vérifie le texte des cartes de chaque deck envoyé (Scryfall) ; absent : pas de vérification (tests). */
  cardVerifier?: CardVerifier;
  /** Partie terminée entre vrais joueurs : historique du groupe. */
  onGameOver?: (table: TableInfo, report: GameReport) => void;
  /** Vote quand un joueur est déconnecté : délais (tests). */
  disconnectVote?: { graceMs?: number; retryMs?: number };
  now?: () => number;
}

export class TableFullError extends Error {}
/** Le membre a déjà une table ouverte d'un autre type (Campagne / Partie libre), ou la Campagne est indisponible. */
export class TableConflictError extends Error {}

const ID = /^[0-9a-f]{16}$/;

export class TableManager {
  private readonly tables = new Map<string, Table>();
  private readonly now: () => number;
  private readonly alive = new WeakMap<WebSocket, boolean>();

  constructor(private readonly options: TableManagerOptions) {
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.tables.size;
  }

  get max(): number {
    return this.options.maxTables;
  }

  /** Connexions vivantes (battement de cœur du serveur). */
  get aliveMap(): WeakMap<WebSocket, boolean> {
    return this.alive;
  }

  /** Reprend les tables sauvegardées. Celles d'une autre version du moteur sont mises de côté (`anciennes/`). */
  async restore(): Promise<void> {
    await mkdir(this.options.dir, { recursive: true });
    for (const name of await readdir(this.options.dir)) {
      if (!/^[0-9a-f]{16}\.json$/.test(name)) continue;
      const path = join(this.options.dir, name);
      let file: TableFile;
      try {
        file = JSON.parse(await readFile(path, "utf8")) as TableFile;
        if (file.format !== 1 || file.snapshot?.format !== 1 || !ID.test(file.id)) throw new Error("format inconnu");
      } catch (err) {
        this.options.log("erreur", "Sauvegarde de table illisible, mise de côté", { fichier: name, raison: (err as Error).message });
        await this.setAside(path, name);
        continue;
      }
      if (file.engineVersion !== ENGINE_VERSION) {
        this.options.log("attention", "Table sauvegardée par une autre version du moteur, mise de côté", {
          table: file.id,
          moteur: file.engineVersion,
          moteurActuel: ENGINE_VERSION,
        });
        await this.setAside(path, name);
        continue;
      }
      const creatorName = file.creatorName ?? file.snapshot.players.find((p) => p.isHost)?.name ?? "?";
      const table = this.open(file.id, file.groupId, { id: file.creatorId, name: creatorName }, file.createdAt, file.snapshot, file.snapshot.config.campagne === true);
      const game = table.host.state;
      if (game && evaluateOutcome(game).winners) table.finishedAt = this.now();
      this.options.log("info", "Table reprise", { table: table.id, joueurs: file.snapshot.players.length, commencee: !!game });
    }
  }

  /**
   * Ouvre une table pour un membre d'un groupe. Rend son identifiant et la clé d'hôte, à ne donner qu'au
   * créateur. Un membre n'a qu'une table à la fois : s'il en a déjà une en cours, elle est rendue
   * (`existing`) au lieu d'en ouvrir une deuxième.
   */
  create(groupId: string, creator: { id: string; name: string }, campagne = false): { id: string; hostKey: string; existing: boolean } {
    this.sweep();
    if (campagne && !this.options.campaign) throw new TableConflictError("Le mode Campagne n'est pas disponible sur ce serveur.");
    const mine = [...this.tables.values()].find((t) => t.groupId === groupId && t.creatorId === creator.id && t.finishedAt === null);
    if (mine && mine.campagne !== campagne) {
      throw new TableConflictError(mine.campagne ? "Tu as déjà une table de Campagne ouverte : termine-la avant d'ouvrir une partie libre." : "Tu as déjà une partie libre ouverte : termine-la avant d'ouvrir une partie de Campagne.");
    }
    if (mine) return { id: mine.id, hostKey: mine.host.hostKey, existing: true };
    // Une partie finie que tout le monde a quittée laisse sa place tout de suite, sans attendre le délai de `sweep`.
    if (this.tables.size >= this.options.maxTables) {
      const libre = [...this.tables.values()]
        .filter((t) => t.finishedAt !== null && t.sockets.size === 0 && !t.host.campaignPending)
        .sort((a, b) => a.finishedAt! - b.finishedAt!)[0];
      if (libre) void this.remove(libre, "place demandée après la fin de la partie");
    }
    if (this.tables.size >= this.options.maxTables) {
      throw new TableFullError(
        this.options.maxTables === 1
          ? "La table du serveur est occupée. Réessaie à la fin de la partie en cours."
          : `Les ${this.options.maxTables} tables du serveur sont occupées. Réessaie à la fin d'une partie.`,
      );
    }
    let id: string;
    do id = randomBytes(8).toString("hex");
    while (this.tables.has(id));
    const table = this.open(id, groupId, creator, this.now(), null, campagne);
    this.save(table);
    this.options.log("info", "Table ouverte", { table: id, tables: this.tables.size, max: this.options.maxTables });
    return { id, hostKey: table.host.hostKey, existing: false };
  }

  /** Groupe d'une table (vérification de l'entrée), ou `undefined` si elle n'existe pas. */
  groupOf(id: string): string | undefined {
    return ID.test(id) ? this.tables.get(id)?.groupId : undefined;
  }

  /**
   * Bouton « Signaler un bug » : journal complet de la partie d'une table, seulement pour un membre assis à cette
   * table et de son groupe ; `null` sinon (table inconnue, autre groupe, pas assis, partie non commencée).
   */
  bugSnapshot(id: string, groupId: string, account: string): GameLogFile | null {
    const table = ID.test(id) ? this.tables.get(id) : undefined;
    if (!table || table.groupId !== groupId) return null;
    if (!table.host.summary().players.some((p) => p.account === account)) return null;
    return table.host.bugSnapshot();
  }

  has(id: string): boolean {
    return ID.test(id) && this.tables.has(id);
  }

  list(groupId?: string): TableInfo[] {
    return [...this.tables.values()]
      .filter((t) => groupId === undefined || t.groupId === groupId)
      .map((t) => this.info(t));
  }

  /**
   * Branche une connexion WebSocket sur une table, pour un membre vérifié du groupe de la table ; `first` est
   * le message de présentation déjà lu. Faux si la table n'existe pas ou a trop de connexions.
   */
  attach(id: string, socket: WebSocket, identity: ConnectionIdentity, first: unknown): boolean {
    const table = ID.test(id) ? this.tables.get(id) : undefined;
    if (!table) return false;
    if (table.sockets.size >= (this.options.maxSocketsPerTable ?? 12)) return false;
    table.sockets.add(socket);
    table.lastActivity = this.now();
    attachSocket(table.host, socket, this.alive, {
      identity,
      first,
      onClose: () => {
        table.sockets.delete(socket);
        table.lastActivity = this.now();
      },
    });
    return true;
  }

  /** Supprime les tables finies, abandonnées ou vides depuis trop longtemps. */
  sweep(): void {
    const now = this.now();
    for (const table of [...this.tables.values()]) {
      if (table.sockets.size > 0) continue;
      const idle = now - table.lastActivity;
      // Gains Campagne pas encore versés : on garde la table jusqu'à une heure de plus.
      if (table.finishedAt !== null && table.host.campaignPending && now - table.finishedAt < 3_600_000) continue;
      let reason: string | null = null;
      if (table.finishedAt !== null && now - table.finishedAt >= (this.options.finishedMs ?? 60_000) && idle >= (this.options.finishedMs ?? 60_000)) {
        reason = "partie terminée";
      } else if (!table.host.started && idle >= (this.options.idleLobbyMs ?? 5 * 60_000)) {
        reason = "salon vide";
      } else if (table.host.started && idle >= (this.options.abandonedMs ?? 30 * 60_000)) {
        reason = "partie abandonnée";
      }
      if (reason) void this.remove(table, reason);
    }
  }

  /** Arrêt du serveur : coupe les connexions et écrit les dernières sauvegardes (les tables reprendront au redémarrage). */
  async close(reason = "Le serveur redémarre"): Promise<void> {
    const flushes: Promise<void>[] = [];
    for (const table of this.tables.values()) {
      for (const socket of table.sockets) socket.close(1001, reason);
      table.host.stopBots();
      this.save(table);
      flushes.push(table.saver.flush());
    }
    await Promise.all(flushes);
    this.tables.clear();
  }

  // -------------------------------------------------------------------------

  private info(t: Table): TableInfo {
    return {
      ...t.host.summary(),
      id: t.id,
      groupId: t.groupId,
      creatorId: t.creatorId,
      creatorName: t.creatorName,
      createdAt: t.createdAt,
      connected: t.sockets.size,
      started: t.host.started,
      finished: t.finishedAt !== null,
      campagne: t.campagne,
    };
  }

  private open(id: string, groupId: string, creator: { id: string; name: string }, createdAt: number, snapshot: HostSnapshot | null, campagne = false): Table {
    const table: Table = {
      id,
      groupId,
      creatorId: creator.id,
      creatorName: creator.name,
      createdAt,
      campagne,
      saver: debouncedSaver<TableFile>(join(this.options.dir, `${id}.json`)),
      sockets: new Set(),
      lastActivity: this.now(),
      finishedAt: null,
      host: undefined as unknown as GameHost,
    };
    const hostOptions = {
      hostKey: snapshot?.hostKey ?? randomBytes(16).toString("hex"),
      // Les bots ne réfléchissent pas sur le serveur : l'appli d'un joueur les pilote (lot 3).
      remoteBots: {},
      hostAccount: creator.id,
      verifyHostDeck: true,
      ...(campagne && this.options.campaign ? { campaign: this.options.campaign } : {}),
      ...(this.options.campaignRetryMs !== undefined ? { campaignRetryMs: this.options.campaignRetryMs } : {}),
      ...(this.options.app ? { app: this.options.app } : {}),
      ...(this.options.cardVerifier ? { cardVerifier: this.options.cardVerifier } : {}),
      onChange: (s: HostSnapshot) => {
        table.lastActivity = this.now();
        // Revanche : une nouvelle partie démarre à la même table, qui n'est plus finie.
        if (table.finishedAt !== null && s.game && !evaluateOutcome(s.game).winners) table.finishedAt = null;
        this.save(table, s);
      },
      onGameOver: (report: GameReport) => {
        table.finishedAt = this.now();
        this.options.log("info", "Partie terminée", { table: id });
        try {
          this.options.onGameOver?.(this.info(table), report);
        } catch (err) {
          this.options.log("erreur", "Résultat de partie non enregistré", { table: id, erreur: (err as Error).message });
        }
      },
      // Partie avec des bots : jamais dans l'historique du groupe (comme dans l'appli), mais la table est finie.
      onBotGame: (report: GameReport) => {
        if (!report.log.finished) return;
        table.finishedAt = this.now();
        this.options.log("info", "Partie avec des bots terminée", { table: id });
      },
      disconnectVote: {
        ...this.options.disconnectVote,
        onEnd: (absent: string[]) => this.endByVote(table, absent),
      },
    };
    table.host = snapshot ? GameHost.restore(snapshot, hostOptions) : new GameHost(hostOptions);
    this.tables.set(id, table);
    return table;
  }

  /** Les joueurs ont voté pour mettre fin à la partie : chacun est prévenu, puis la table est fermée. */
  private endByVote(table: Table, absent: string[]): void {
    const names = absent.join(", ");
    const message = `Partie arrêtée par vote : ${names} ${absent.length > 1 ? "ne revenaient" : "ne revenait"} pas.`;
    // Après le message de vote envoyé par la table (`decided`) : on laisse partir les envois avant de couper.
    setTimeout(() => {
      for (const socket of table.sockets) {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "error", fatal: true, message }));
        socket.close(4000, "Partie arrêtée par vote");
      }
    }, 0);
    table.finishedAt = this.now();
    this.options.log("info", "Partie arrêtée par vote", { table: table.id, absents: absent.length });
    void this.remove(table, "arrêtée par vote");
  }

  /** Le fichier garde la version du moteur et la table, autour de l'état de `GameHost`. */
  private save(table: Table, snapshot: HostSnapshot = table.host.snapshot()): void {
    const { id, createdAt, groupId, creatorId, creatorName } = table;
    table.saver.save({ format: 1, engineVersion: ENGINE_VERSION, id, createdAt, groupId, creatorId, creatorName, snapshot });
  }

  private async remove(table: Table, reason: string): Promise<void> {
    if (this.tables.get(table.id) !== table) return;
    this.tables.delete(table.id);
    table.host.stopBots();
    await table.saver.flush();
    await rm(join(this.options.dir, `${table.id}.json`), { force: true });
    this.options.log("info", "Table fermée", { table: table.id, raison: reason, tables: this.tables.size });
  }

  private async setAside(path: string, name: string): Promise<void> {
    const dir = join(this.options.dir, "anciennes");
    await mkdir(dir, { recursive: true });
    await rename(path, join(dir, `${Date.now()}-${name}`)).catch(() => {});
  }
}
