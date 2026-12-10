import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { ENGINE_VERSION, evaluateOutcome, type AppVersion } from "@magic-trims/core";
import { attachSocket, debouncedSaver, GameHost, type HostSnapshot } from "@magic-trims/host";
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
  snapshot: HostSnapshot;
}

export interface TableInfo {
  id: string;
  groupId: string;
  creatorId: string;
  createdAt: number;
  /** Joueurs assis (bots compris), connectés ou non. */
  players: number;
  /** Connexions ouvertes. */
  connected: number;
  started: boolean;
  finished: boolean;
}

interface Table {
  id: string;
  groupId: string;
  creatorId: string;
  createdAt: number;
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
  /** Salon (partie non commencée) sans personne : supprimé après ce délai (30 min par défaut). */
  idleLobbyMs?: number;
  /** Partie commencée sans personne de connecté : abandonnée après ce délai (12 h par défaut). */
  abandonedMs?: number;
  /** Partie terminée sans personne de connecté : supprimée après ce délai (5 min par défaut). */
  finishedMs?: number;
  /** Connexions au plus par table (5 joueurs, reconnexions et onglets en trop compris). */
  maxSocketsPerTable?: number;
  now?: () => number;
}

export class TableFullError extends Error {}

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
      const table = this.open(file.id, file.groupId, file.creatorId, file.createdAt, file.snapshot);
      const game = table.host.state;
      if (game && evaluateOutcome(game).winners) table.finishedAt = this.now();
      this.options.log("info", "Table reprise", { table: table.id, joueurs: file.snapshot.players.length, commencee: !!game });
    }
  }

  /** Ouvre une table pour un membre d'un groupe. Rend son identifiant et la clé d'hôte, à ne donner qu'au créateur. */
  create(groupId: string, creatorId: string): { id: string; hostKey: string } {
    this.sweep();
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
    const table = this.open(id, groupId, creatorId, this.now(), null);
    this.save(table);
    this.options.log("info", "Table ouverte", { table: id, tables: this.tables.size, max: this.options.maxTables });
    return { id, hostKey: table.host.hostKey };
  }

  has(id: string): boolean {
    return ID.test(id) && this.tables.has(id);
  }

  list(groupId?: string): TableInfo[] {
    return [...this.tables.values()]
      .filter((t) => groupId === undefined || t.groupId === groupId)
      .map((t) => {
        const snapshot = t.host.snapshot();
        return {
          id: t.id,
          groupId: t.groupId,
          creatorId: t.creatorId,
          createdAt: t.createdAt,
          players: snapshot.players.length,
          connected: t.sockets.size,
          started: t.host.started,
          finished: t.finishedAt !== null,
        };
      });
  }

  /** Branche une connexion WebSocket sur une table. Faux si la table n'existe pas ou a trop de connexions. */
  attach(id: string, socket: WebSocket): boolean {
    const table = ID.test(id) ? this.tables.get(id) : undefined;
    if (!table) return false;
    if (table.sockets.size >= (this.options.maxSocketsPerTable ?? 12)) return false;
    table.sockets.add(socket);
    table.lastActivity = this.now();
    attachSocket(table.host, socket, this.alive, {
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
      let reason: string | null = null;
      if (table.finishedAt !== null && now - table.finishedAt >= (this.options.finishedMs ?? 5 * 60_000) && idle >= (this.options.finishedMs ?? 5 * 60_000)) {
        reason = "partie terminée";
      } else if (!table.host.started && idle >= (this.options.idleLobbyMs ?? 30 * 60_000)) {
        reason = "salon vide";
      } else if (table.host.started && idle >= (this.options.abandonedMs ?? 12 * 3_600_000)) {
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

  private open(id: string, groupId: string, creatorId: string, createdAt: number, snapshot: HostSnapshot | null): Table {
    const table: Table = {
      id,
      groupId,
      creatorId,
      createdAt,
      saver: debouncedSaver<TableFile>(join(this.options.dir, `${id}.json`)),
      sockets: new Set(),
      lastActivity: this.now(),
      finishedAt: null,
      host: undefined as unknown as GameHost,
    };
    const hostOptions = {
      hostKey: snapshot?.hostKey ?? randomBytes(16).toString("hex"),
      allowBots: false,
      ...(this.options.app ? { app: this.options.app } : {}),
      onChange: (s: HostSnapshot) => {
        table.lastActivity = this.now();
        this.save(table, s);
      },
      onGameOver: () => {
        table.finishedAt = this.now();
        this.options.log("info", "Partie terminée", { table: id });
      },
    };
    table.host = snapshot ? GameHost.restore(snapshot, hostOptions) : new GameHost(hostOptions);
    this.tables.set(id, table);
    return table;
  }

  /** Le fichier garde la version du moteur et la table, autour de l'état de `GameHost`. */
  private save(table: Table, snapshot: HostSnapshot = table.host.snapshot()): void {
    const { id, createdAt, groupId, creatorId } = table;
    table.saver.save({ format: 1, engineVersion: ENGINE_VERSION, id, createdAt, groupId, creatorId, snapshot });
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
