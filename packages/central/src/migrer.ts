import { normalizeCentralUrl } from "@magic-trims/core";
import { MIGRATION_TABLES, type MigrationRow, type MigrationTable } from "./migration.js";

/**
 * Copie les données d'un serveur central vers un autre par leurs routes
 * d'administration (`/api/admin/export` et `/api/admin/import`) : bascule de
 * Cloudflare vers le serveur maison (lot 7). Relançable sans risque : l'import
 * n'écrase jamais un deck plus récent et ignore ce qui existe déjà.
 */

export interface MigrationOptions {
  from: { url: string; key: string };
  to: { url: string; key: string };
  /** « Nom source=Nom cible » : groupe de la source reçu dans un groupe qui existe déjà sur la cible (sinon : même nom, puis créé tel quel). */
  groupMap?: Record<string, string>;
  /** Lire sans rien écrire. */
  dryRun?: boolean;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

export interface MigrationReport {
  counts: Record<MigrationTable, { read: number; written: number; skipped: number }>;
  groups: { source: string; target: string; created: boolean }[];
  renamedMembers: { from: string; to: string }[];
}

async function call<T>(f: typeof fetch, side: { url: string; key: string }, method: string, path: string, body?: unknown): Promise<T> {
  const url = normalizeCentralUrl(side.url);
  const res = await f(`${url}${path}`, {
    method,
    headers: { Authorization: `Bearer ${side.key}`, "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }).catch((err: unknown) => {
    throw new Error(`Serveur injoignable : ${url} (${err instanceof Error ? err.message : String(err)})`);
  });
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if ((res.status === 404 || res.status === 401) && path.startsWith("/api/admin/")) {
    throw new Error(`${url} ne connaît pas encore les routes /api/admin/export et /api/admin/import (il les prend pour une route de joueur) : il tourne avec une ancienne version. Mets le dépôt à jour (git pull, npm install) et redéploie avec npm run central:deploy, puis relance.`);
  }
  if (!res.ok) throw new Error(`${method} ${path} sur ${url} : ${data?.error ?? res.status}`);
  return data as T;
}

async function readAll(f: typeof fetch, side: { url: string; key: string }, table: MigrationTable): Promise<MigrationRow[]> {
  const rows: MigrationRow[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page: { rows: MigrationRow[]; next: number | null } = await call(f, side, "GET", `/api/admin/export?table=${table}&offset=${offset}`);
    rows.push(...page.rows);
    offset = page.next;
  }
  return rows;
}

async function writeAll(f: typeof fetch, side: { url: string; key: string }, table: MigrationTable, rows: MigrationRow[]) {
  let written = 0;
  let skipped = 0;
  const maxChars = 4_000_000;
  let batch: MigrationRow[] = [];
  let size = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    const r = await call<{ written: number; skipped: number }>(f, side, "POST", "/api/admin/import", { table, rows: batch });
    written += r.written;
    skipped += r.skipped;
    batch = [];
    size = 0;
  };
  for (const row of rows) {
    const n = JSON.stringify(row).length;
    if (size + n > maxChars || batch.length >= 200) await flush();
    batch.push(row);
    size += n;
  }
  await flush();
  return { written, skipped };
}

export async function migrate(options: MigrationOptions): Promise<MigrationReport> {
  const f = options.fetch ?? fetch;
  const log = options.log ?? (() => {});
  const source: Record<MigrationTable, MigrationRow[]> = {} as never;
  for (const table of MIGRATION_TABLES) {
    source[table] = await readAll(f, options.from, table);
    log(`Source : ${source[table].length} ligne(s) dans ${table}.`);
  }
  const target = { groups: await readAll(f, options.to, "groups"), members: await readAll(f, options.to, "members") };

  // Groupes : correspondance demandée, sinon même nom, sinon créé tel quel.
  const groupIds = new Map<string, string>();
  const groups: MigrationReport["groups"] = [];
  for (const g of source.groups) {
    const wanted = options.groupMap?.[g.name as string] ?? (g.name as string);
    const match = target.groups.find((t) => t.name === wanted);
    groupIds.set(g.id as string, (match?.id ?? g.id) as string);
    groups.push({ source: g.name as string, target: (match?.name ?? g.name) as string, created: !match });
  }

  // Membres : le même compte Discord dans le même groupe garde son identifiant de la cible (et reprend son nom de la source).
  const memberIds = new Map<string, string>();
  const renamedMembers: MigrationReport["renamedMembers"] = [];
  const members = source.members.map((m) => {
    const groupId = groupIds.get(m.group_id as string) ?? (m.group_id as string);
    const existing = target.members.find((t) => t.group_id === groupId && t.discord_id === m.discord_id);
    const id = (existing?.id ?? m.id) as string;
    memberIds.set(m.id as string, id);
    if (existing && existing.name !== m.name) renamedMembers.push({ from: existing.name as string, to: m.name as string });
    return { ...m, id, group_id: groupId };
  });
  const remap = (id: unknown) => memberIds.get(id as string) ?? (id as string);

  const rewritten: Record<MigrationTable, MigrationRow[]> = {
    groups: source.groups.filter((g) => groups.find((x) => x.source === g.name)?.created),
    members,
    decks: source.decks.map((d) => ({ ...d, group_id: groupIds.get(d.group_id as string) ?? d.group_id!, owner_id: remap(d.owner_id) })),
    account_decks: source.account_decks,
    games: source.games.map((g) => ({ ...g, group_id: groupIds.get(g.group_id as string) ?? g.group_id!, reported_by: remap(g.reported_by) })),
    game_logs: source.game_logs.map((l) => ({ ...l, group_id: groupIds.get(l.group_id as string) ?? l.group_id! })),
  };

  const counts = {} as MigrationReport["counts"];
  for (const table of MIGRATION_TABLES) {
    const rows = rewritten[table];
    const result = options.dryRun ? { written: 0, skipped: 0 } : await writeAll(f, options.to, table, rows);
    counts[table] = { read: source[table].length, ...result };
    log(`${options.dryRun ? "Essai" : "Cible"} : ${table} ${options.dryRun ? `${rows.length} à écrire` : `${result.written} écrite(s), ${result.skipped} ignorée(s)`}.`);
  }
  return { counts, groups, renamedMembers };
}
