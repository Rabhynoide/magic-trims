import type { Sql } from "./store.js";

/**
 * Migration des données d'un serveur central vers un autre (bascule de
 * Cloudflare vers le serveur maison, lot 7). L'export lit les tables par pages,
 * l'import les réécrit sans jamais remplacer ce qui existe déjà de plus récent.
 *
 * Les appareils (jetons) ne sont pas migrés : chaque joueur se reconnecte une
 * fois avec Discord sur le nouveau serveur. Les connexions Discord en cours et
 * les traductions (que le serveur maison retrouve seul) ne sont pas migrées non plus.
 */

export const MIGRATION_TABLES = ["groups", "members", "decks", "account_decks", "games", "game_logs"] as const;
export type MigrationTable = (typeof MIGRATION_TABLES)[number];

interface TableSpec {
  columns: string[];
  /** Colonnes numériques (les autres sont du texte). */
  numeric: string[];
  /** Nombre de lignes par page d'export (les journaux sont gros). */
  page: number;
}

const SPECS: Record<MigrationTable, TableSpec> = {
  groups: { columns: ["id", "name", "discord_guild_id", "discord_role_id", "created_at"], numeric: ["created_at"], page: 200 },
  members: { columns: ["id", "group_id", "discord_id", "name", "created_at"], numeric: ["created_at"], page: 500 },
  decks: { columns: ["id", "group_id", "owner_id", "name", "text", "deck_json", "updated_at"], numeric: ["updated_at"], page: 20 },
  account_decks: { columns: ["discord_id", "id", "name", "text", "deck_json", "updated_at", "deleted"], numeric: ["updated_at", "deleted"], page: 20 },
  games: { columns: ["id", "group_id", "reported_by", "ended_at", "summary_json", "log_size"], numeric: ["ended_at", "log_size"], page: 200 },
  game_logs: { columns: ["group_id", "game_id", "idx", "data"], numeric: ["idx"], page: 1 },
};

export function isMigrationTable(name: string): name is MigrationTable {
  return (MIGRATION_TABLES as readonly string[]).includes(name);
}

export type MigrationRow = Record<string, string | number | null>;

/** Une page de lignes (`rowid` croissant) et le décalage de la suivante, ou `null` à la fin. */
export function exportRows(sql: Sql, table: MigrationTable, offset: number): { rows: MigrationRow[]; next: number | null; total: number } {
  const spec = SPECS[table];
  const total = sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)[0]?.n ?? 0;
  const rows = sql.all<MigrationRow>(`SELECT ${spec.columns.join(", ")} FROM ${table} ORDER BY rowid LIMIT ? OFFSET ?`, spec.page, offset);
  const next = offset + rows.length < total && rows.length > 0 ? offset + rows.length : null;
  return { rows, next, total };
}

function clean(spec: TableSpec, row: unknown): MigrationRow | null {
  if (!row || typeof row !== "object") return null;
  const out: MigrationRow = {};
  for (const column of spec.columns) {
    const value = (row as Record<string, unknown>)[column];
    if (spec.numeric.includes(column)) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        if (value === null && column === "discord_role_id") out[column] = null;
        else return null;
      } else out[column] = value;
    } else if (typeof value === "string") out[column] = value;
    else if (value === null && column === "discord_role_id") out[column] = null;
    else return null;
  }
  return out;
}

/**
 * Écrit des lignes exportées. Idempotent : relancer l'import ne change rien.
 * - `groups`, `decks` (sauf plus récent), `games`, `game_logs` : ignorés s'ils existent ;
 * - `members` : un membre déjà là (même identifiant) prend le nom de la source ;
 * - `decks`, `account_decks` : la date la plus récente gagne.
 * Retourne le nombre de lignes écrites et de lignes refusées (forme invalide ou conflit de nom).
 */
export function importRows(sql: Sql, table: MigrationTable, rawRows: unknown[]): { written: number; skipped: number } {
  const spec = SPECS[table];
  const cols = spec.columns.join(", ");
  const marks = spec.columns.map(() => "?").join(", ");
  let written = 0;
  let skipped = 0;
  for (const raw of rawRows) {
    const row = clean(spec, raw);
    if (!row) {
      skipped++;
      continue;
    }
    const params = spec.columns.map((c) => row[c]!);
    try {
      if (table === "members") {
        const exists = sql.all<{ id: string }>("SELECT id FROM members WHERE id = ?", row.id as string)[0];
        if (exists) sql.run("UPDATE members SET name = ? WHERE id = ?", row.name as string, row.id as string);
        else sql.run(`INSERT INTO members (${cols}) VALUES (${marks})`, ...params);
      } else if (table === "decks") {
        sql.run(
          `INSERT INTO decks (${cols}) VALUES (${marks}) ON CONFLICT (group_id, id) DO UPDATE SET name = excluded.name, text = excluded.text, deck_json = excluded.deck_json, updated_at = excluded.updated_at, owner_id = excluded.owner_id WHERE excluded.updated_at > decks.updated_at`,
          ...params,
        );
      } else if (table === "account_decks") {
        sql.run(
          `INSERT INTO account_decks (${cols}) VALUES (${marks}) ON CONFLICT (discord_id, id) DO UPDATE SET name = excluded.name, text = excluded.text, deck_json = excluded.deck_json, updated_at = excluded.updated_at, deleted = excluded.deleted WHERE excluded.updated_at > account_decks.updated_at`,
          ...params,
        );
      } else {
        sql.run(`INSERT OR IGNORE INTO ${table} (${cols}) VALUES (${marks})`, ...params);
      }
      written++;
    } catch {
      skipped++;
    }
  }
  return { written, skipped };
}
