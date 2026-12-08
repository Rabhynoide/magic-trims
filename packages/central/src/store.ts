import type { CentralDevice, CentralGroup, CentralMember, GameHistoryEntry, GameSummary, ResolvedDeck, SharedDeck } from "@magic-trims/core";

/**
 * Données du serveur central, en SQLite : celui des Durable Objects de
 * Cloudflare en production, `node:sqlite` pour l'essai local et les tests.
 *
 * Comptes : chaque groupe d'amis a un code secret. Un joueur rejoint le
 * groupe avec ce code et son pseudo, et reçoit un jeton que l'appli garde.
 * Seule l'empreinte des jetons est stockée.
 *
 * N'utilise que des API web standard (Web Crypto), communes à Node et aux Workers.
 */

/** Accès SQL minimal, pour brancher le SQLite de Cloudflare ou celui de Node. */
export interface Sql {
  /** Exécute un script de plusieurs instructions, sans paramètre. */
  script(sql: string): void;
  all<T>(sql: string, ...params: (string | number | null)[]): T[];
  run(sql: string, ...params: (string | number | null)[]): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  UNIQUE (group_id, name)
);
CREATE TABLE IF NOT EXISTS decks (
  id TEXT NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  deck_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, id)
);
CREATE TABLE IF NOT EXISTS games (
  id TEXT NOT NULL,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  reported_by TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  ended_at INTEGER NOT NULL,
  summary_json TEXT NOT NULL,
  log_size INTEGER NOT NULL,
  PRIMARY KEY (group_id, id)
);
CREATE INDEX IF NOT EXISTS games_by_date ON games (group_id, ended_at DESC);
-- Un appareil = une session : se connecter depuis un autre PC n'en déconnecte pas un autre.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS devices_by_member ON devices (member_id);
-- Connexions Discord en cours : l'appli attend (poll) que le navigateur ait fini.
CREATE TABLE IF NOT EXISTS auth_states (
  state TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  discord_id TEXT,
  discord_name TEXT,
  -- Groupes dont l'identité Discord est membre : [{ id, nick }]
  groups_json TEXT
);
-- Le journal est découpé : une ligne de SQLite de Cloudflare ne dépasse pas 2 Mo.
CREATE TABLE IF NOT EXISTS game_logs (
  group_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (group_id, game_id, idx)
);
`;

/** Taille d'un morceau de journal (caractères base64). */
const LOG_CHUNK = 1_000_000;

const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** Durée de validité d'une connexion Discord en attente. */
const AUTH_TTL_MS = 15 * 60_000;
const MAX_PENDING_AUTH = 200;

/** Compte Discord (identifiant stable et nom d'affichage). */
export interface DiscordIdentity {
  id: string;
  name: string;
}

export type JoinResult =
  | { kind: "ok"; token: string; deviceId: string; member: CentralMember; group: CentralGroup }
  | { kind: "no-group" }
  /** Ce pseudo est lié à Discord : il faut se connecter avec Discord. */
  | { kind: "linked" }
  /** Ce pseudo est lié à un autre compte Discord. */
  | { kind: "taken" }
  /** Le groupe est réservé aux membres d'un serveur Discord dont ce compte ne fait pas partie. */
  | { kind: "not-member" };

interface GroupRow extends CentralGroup {
  discord_guild_id: string | null;
}

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function randomString(length: number, alphabet: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

/** Code de groupe lisible : 10 caractères sans lettres ambiguës, en deux blocs. */
export function newGroupCode(): string {
  const code = randomString(10, ALPHABET);
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Les joueurs tapent le code à la main : on ignore casse, espaces et tirets. */
export function normalizeGroupCode(code: string): string {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

const formatCode = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface GroupWithCode extends CentralGroup {
  code: string;
  /** Serveur Discord dont les membres ont accès au groupe (sans code). */
  guildId?: string;
  /** Rôle exigé sur ce serveur (tous les membres sinon). */
  roleId?: string;
}

/** Groupe proposé à une identité Discord après sa connexion. */
export interface DiscordGroupChoice {
  id: string;
  name: string;
  /** Surnom Discord sur le serveur du groupe. */
  nick: string | null;
  /** Joueur déjà lié à ce compte Discord dans le groupe. */
  existing: string | null;
  /** Anciens joueurs pas encore liés à Discord, à reprendre. */
  claimable: string[];
}

interface DeckRow {
  id: string;
  name: string;
  text: string;
  deck_json: string;
  updated_at: number;
  owner_id: string;
  owner_name: string;
}

export class CentralStore {
  constructor(private readonly sql: Sql) {
    sql.script(SCHEMA);
    // Colonne ajoutée après coup : les bases déjà déployées la reçoivent ici.
    if (!sql.all<{ name: string }>("PRAGMA table_info(members)").some((c) => c.name === "discord_id")) {
      sql.script("ALTER TABLE members ADD COLUMN discord_id TEXT");
    }
    const addColumn = (table: string, column: string, type: string) => {
      if (!sql.all<{ name: string }>(`PRAGMA table_info(${table})`).some((c) => c.name === column)) {
        sql.script(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
    };
    addColumn("groups", "discord_guild_id", "TEXT");
    addColumn("groups", "discord_role_id", "TEXT");
    addColumn("auth_states", "groups_json", "TEXT");
    sql.script("CREATE UNIQUE INDEX IF NOT EXISTS members_by_discord ON members (group_id, discord_id) WHERE discord_id IS NOT NULL");
  }

  createGroup(name: string, discord?: { guildId?: string; roleId?: string }): GroupWithCode {
    const group = { id: crypto.randomUUID(), name: name.trim() || "Mes amis", code: newGroupCode() };
    this.sql.run(
      "INSERT INTO groups (id, name, code, created_at, discord_guild_id, discord_role_id) VALUES (?, ?, ?, ?, ?, ?)",
      group.id,
      group.name,
      normalizeGroupCode(group.code),
      Date.now(),
      discord?.guildId ?? null,
      discord?.roleId ?? null,
    );
    return { ...group, ...(discord?.guildId ? { guildId: discord.guildId } : {}), ...(discord?.roleId ? { roleId: discord.roleId } : {}) };
  }

  listGroups(): GroupWithCode[] {
    return this.sql
      .all<{ id: string; name: string; code: string; discord_guild_id: string | null; discord_role_id: string | null }>(
        "SELECT id, name, code, discord_guild_id, discord_role_id FROM groups ORDER BY created_at",
      )
      .map((r) => ({
        id: r.id,
        name: r.name,
        code: formatCode(r.code),
        ...(r.discord_guild_id ? { guildId: r.discord_guild_id } : {}),
        ...(r.discord_role_id ? { roleId: r.discord_role_id } : {}),
      }));
  }

  /** Relie un groupe (retrouvé par son nom, son identifiant ou son code) à un serveur Discord ; `null` : le délie. */
  setGroupDiscord(ref: string, guildId: string | null, roleId: string | null): GroupWithCode | null {
    const group = this.listGroups().find(
      (g) => g.id === ref || g.name === ref || normalizeGroupCode(g.code) === normalizeGroupCode(ref),
    );
    if (!group) return null;
    this.sql.run("UPDATE groups SET discord_guild_id = ?, discord_role_id = ? WHERE id = ?", guildId, guildId ? roleId : null, group.id);
    return this.listGroups().find((g) => g.id === group.id) ?? null;
  }

  /**
   * Rejoint un groupe : chaque connexion crée un **appareil** avec son propre
   * jeton, donc se connecter depuis un autre PC ne déconnecte pas le premier.
   *
   * - Avec une identité Discord : le compte Discord retrouve son joueur dans le
   *   groupe ; sinon il reprend le pseudo donné s'il existe et n'est lié à
   *   personne (migration d'un ancien compte), ou crée un nouveau joueur.
   * - Sans Discord : on retrouve le joueur par son pseudo, sauf s'il est déjà
   *   lié à Discord (alors `"linked"`).
   */
  async join(
    target: { code: string } | { groupId: string },
    name: string,
    device: string,
    discord?: DiscordIdentity,
    /** Groupes dont l'identité Discord est membre (vérifié à la connexion). */
    memberOf: string[] = [],
  ): Promise<JoinResult> {
    const group =
      "code" in target
        ? this.sql.all<GroupRow>("SELECT id, name, discord_guild_id FROM groups WHERE code = ?", normalizeGroupCode(target.code))[0]
        : this.sql.all<GroupRow>("SELECT id, name, discord_guild_id FROM groups WHERE id = ?", target.groupId)[0];
    if (!group) return { kind: "no-group" };
    // Un groupe relié à un serveur Discord n'est ouvert qu'à ses membres, code ou pas.
    if (group.discord_guild_id && !(discord && memberOf.includes(group.id))) return { kind: "not-member" };
    type Row = CentralMember & { discord_id: string | null };
    const byName = this.sql.all<Row>(
      "SELECT id, name, discord_id FROM members WHERE group_id = ? AND name = ?",
      group.id,
      name,
    )[0];
    let member: CentralMember | undefined;
    if (discord) {
      const byDiscord = this.sql.all<Row>(
        "SELECT id, name, discord_id FROM members WHERE group_id = ? AND discord_id = ?",
        group.id,
        discord.id,
      )[0];
      if (byDiscord) member = { id: byDiscord.id, name: byDiscord.name };
      else if (byName) {
        if (byName.discord_id) return { kind: "taken" };
        // Migration : l'ancien compte est lié à Discord, son ancien jeton ne marche plus.
        this.sql.run(
          "UPDATE members SET discord_id = ?, token_hash = ? WHERE id = ?",
          discord.id,
          await hashToken(randomString(32, TOKEN_ALPHABET)),
          byName.id,
        );
        member = { id: byName.id, name: byName.name };
      }
    } else if (byName) {
      if (byName.discord_id) return { kind: "linked" };
      member = { id: byName.id, name: byName.name };
    }
    if (!member) {
      member = { id: crypto.randomUUID(), name };
      this.sql.run(
        "INSERT INTO members (id, group_id, name, token_hash, created_at, discord_id) VALUES (?, ?, ?, ?, ?, ?)",
        member.id,
        group.id,
        name,
        // Les jetons vivent dans `devices` ; celui-ci ne sert plus qu'aux anciens comptes.
        await hashToken(randomString(32, TOKEN_ALPHABET)),
        Date.now(),
        discord?.id ?? null,
      );
    }
    const created = await this.createDevice(member.id, device);
    return { kind: "ok", token: created.token, deviceId: created.id, member, group: { id: group.id, name: group.name } };
  }

  private async createDevice(memberId: string, label: string): Promise<{ id: string; token: string }> {
    const token = randomString(32, TOKEN_ALPHABET);
    const id = crypto.randomUUID();
    const now = Date.now();
    this.sql.run(
      "INSERT INTO devices (id, member_id, token_hash, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      memberId,
      await hashToken(token),
      label,
      now,
      now,
    );
    return { id, token };
  }

  /** `deviceId` est `null` pour un ancien jeton (compte créé avant les appareils). */
  async authenticate(
    token: string,
  ): Promise<{ member: CentralMember; group: CentralGroup; deviceId: string | null; discord: boolean } | null> {
    const hash = await hashToken(token);
    type Row = {
      member_id: string;
      member_name: string;
      group_id: string;
      group_name: string;
      discord_id: string | null;
      device_id?: string;
      last_seen?: number;
    };
    const select = `SELECT m.id AS member_id, m.name AS member_name, m.discord_id, g.id AS group_id, g.name AS group_name`;
    const device = this.sql.all<Row>(
      `${select}, d.id AS device_id, d.last_seen
       FROM devices d JOIN members m ON m.id = d.member_id JOIN groups g ON g.id = m.group_id WHERE d.token_hash = ?`,
      hash,
    )[0];
    const row =
      device ??
      this.sql.all<Row>(`${select} FROM members m JOIN groups g ON g.id = m.group_id WHERE m.token_hash = ?`, hash)[0];
    if (!row) return null;
    const now = Date.now();
    if (device?.device_id && now - (device.last_seen ?? 0) > 5 * 60_000) {
      this.sql.run("UPDATE devices SET last_seen = ? WHERE id = ?", now, device.device_id);
    }
    return {
      member: { id: row.member_id, name: row.member_name },
      group: { id: row.group_id, name: row.group_name },
      deviceId: device?.device_id ?? null,
      discord: row.discord_id !== null,
    };
  }

  listDevices(memberId: string): CentralDevice[] {
    return this.sql
      .all<{ id: string; label: string; created_at: number; last_seen: number }>(
        "SELECT id, label, created_at, last_seen FROM devices WHERE member_id = ? ORDER BY last_seen DESC",
        memberId,
      )
      .map((r) => ({ id: r.id, label: r.label, createdAt: r.created_at, lastSeen: r.last_seen }));
  }

  /** Déconnecte un appareil du joueur ; `false` s'il n'existe pas (ou n'est pas à lui). */
  removeDevice(memberId: string, id: string): boolean {
    const found = this.sql.all<{ id: string }>("SELECT id FROM devices WHERE id = ? AND member_id = ?", id, memberId);
    if (found.length === 0) return false;
    this.sql.run("DELETE FROM devices WHERE id = ?", id);
    return true;
  }

  /** Début d'une connexion Discord : l'appli garde `secret`, le navigateur porte `state`. */
  async startAuth(): Promise<{ state: string; secret: string } | null> {
    const now = Date.now();
    this.sql.run("DELETE FROM auth_states WHERE created_at < ?", now - AUTH_TTL_MS);
    if (this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM auth_states")[0]!.n >= MAX_PENDING_AUTH) return null;
    const state = randomString(32, TOKEN_ALPHABET);
    const secret = randomString(32, TOKEN_ALPHABET);
    this.sql.run(
      "INSERT INTO auth_states (state, secret_hash, created_at) VALUES (?, ?, ?)",
      state,
      await hashToken(secret),
      now,
    );
    return { state, secret };
  }

  /** Retour de Discord : rattache l'identité à la connexion en attente. `false` si `state` est inconnu ou périmé. */
  completeAuth(state: string, identity: DiscordIdentity, memberships: { id: string; nick: string | null }[] = []): boolean {
    const row = this.sql.all<{ created_at: number; discord_id: string | null }>(
      "SELECT created_at, discord_id FROM auth_states WHERE state = ?",
      state,
    )[0];
    if (!row || row.discord_id || Date.now() - row.created_at > AUTH_TTL_MS) return false;
    this.sql.run(
      "UPDATE auth_states SET discord_id = ?, discord_name = ?, groups_json = ? WHERE state = ?",
      identity.id,
      identity.name,
      JSON.stringify(memberships),
      state,
    );
    return true;
  }

  /** Identité Discord d'une connexion terminée (`null` : en attente, inconnue ou secret faux). Ne la consomme pas. */
  async pollAuth(
    state: string,
    secret: string,
  ): Promise<(DiscordIdentity & { memberships: { id: string; nick: string | null }[] }) | "pending" | null> {
    const row = this.sql.all<{
      secret_hash: string;
      created_at: number;
      discord_id: string | null;
      discord_name: string | null;
      groups_json: string | null;
    }>("SELECT secret_hash, created_at, discord_id, discord_name, groups_json FROM auth_states WHERE state = ?", state)[0];
    if (!row || Date.now() - row.created_at > AUTH_TTL_MS || row.secret_hash !== (await hashToken(secret))) return null;
    if (!row.discord_id) return "pending";
    return {
      id: row.discord_id,
      name: row.discord_name ?? "",
      memberships: row.groups_json ? (JSON.parse(row.groups_json) as { id: string; nick: string | null }[]) : [],
    };
  }

  /** Ce que la connexion Discord ouvre : groupes du serveur Discord, joueur déjà lié, anciens joueurs à reprendre. */
  discordChoices(discordId: string, memberships: { id: string; nick: string | null }[]): DiscordGroupChoice[] {
    return memberships.flatMap(({ id, nick }) => {
      const group = this.sql.all<CentralGroup>("SELECT id, name FROM groups WHERE id = ?", id)[0];
      if (!group) return [];
      const members = this.sql.all<{ name: string; discord_id: string | null }>(
        "SELECT name, discord_id FROM members WHERE group_id = ? ORDER BY name",
        id,
      );
      return [
        {
          id,
          name: group.name,
          nick,
          existing: members.find((m) => m.discord_id === discordId)?.name ?? null,
          claimable: members.filter((m) => !m.discord_id).map((m) => m.name),
        },
      ];
    });
  }

  /** Groupes reliés à un serveur Discord (pour vérifier l'appartenance à la connexion). */
  discordGroups(): { id: string; guildId: string; roleId: string | null }[] {
    return this.sql
      .all<{ id: string; discord_guild_id: string; discord_role_id: string | null }>(
        "SELECT id, discord_guild_id, discord_role_id FROM groups WHERE discord_guild_id IS NOT NULL",
      )
      .map((r) => ({ id: r.id, guildId: r.discord_guild_id, roleId: r.discord_role_id }));
  }

  /** Une connexion Discord ne sert qu'une fois, une fois le groupe rejoint. */
  consumeAuth(state: string): void {
    this.sql.run("DELETE FROM auth_states WHERE state = ?", state);
  }

  listDecks(groupId: string): SharedDeck[] {
    return this.sql
      .all<DeckRow>(
        `SELECT d.id, d.name, d.text, d.deck_json, d.updated_at, d.owner_id, m.name AS owner_name
         FROM decks d JOIN members m ON m.id = d.owner_id
         WHERE d.group_id = ? ORDER BY d.updated_at DESC`,
        groupId,
      )
      .map(toSharedDeck);
  }

  /** Partage ou met à jour un deck ; `"forbidden"` si ce deck appartient à un autre joueur. */
  saveDeck(
    groupId: string,
    owner: CentralMember,
    deck: { id: string; name: string; text: string; deck: ResolvedDeck },
  ): SharedDeck | "forbidden" {
    const existing = this.ownerOf(groupId, deck.id);
    if (existing && existing !== owner.id) return "forbidden";
    const updatedAt = Date.now();
    this.sql.run(
      `INSERT INTO decks (id, group_id, owner_id, name, text, deck_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (group_id, id) DO UPDATE SET name = excluded.name, text = excluded.text,
         deck_json = excluded.deck_json, updated_at = excluded.updated_at`,
      deck.id,
      groupId,
      owner.id,
      deck.name,
      deck.text,
      JSON.stringify(deck.deck),
      updatedAt,
    );
    return { id: deck.id, name: deck.name, text: deck.text, deck: deck.deck, owner, updatedAt };
  }

  /** `"missing"` si le deck n'existe pas, `"forbidden"` s'il appartient à un autre joueur. */
  deleteDeck(groupId: string, ownerId: string, id: string): "ok" | "missing" | "forbidden" {
    const existing = this.ownerOf(groupId, id);
    if (!existing) return "missing";
    if (existing !== ownerId) return "forbidden";
    this.sql.run("DELETE FROM decks WHERE group_id = ? AND id = ?", groupId, id);
    return "ok";
  }

  /**
   * Enregistre une partie terminée avec son journal (gzip en base64).
   * Une partie déjà enregistrée n'est pas modifiée : un envoi répété est sans effet.
   */
  saveGame(groupId: string, reporter: CentralMember, summary: GameSummary, log: string): GameHistoryEntry {
    const existing = this.sql.all<GameRow>(
      GAME_SELECT + " AND g.id = ?",
      groupId,
      summary.id,
    )[0];
    if (existing) return toGameEntry(existing);
    // Les octets du journal : 3 octets pour 4 caractères base64.
    const logSize = Math.floor((log.length * 3) / 4);
    this.sql.run(
      "INSERT INTO games (id, group_id, reported_by, ended_at, summary_json, log_size) VALUES (?, ?, ?, ?, ?, ?)",
      summary.id,
      groupId,
      reporter.id,
      summary.endedAt,
      JSON.stringify(summary),
      logSize,
    );
    for (let idx = 0, at = 0; at < log.length; idx++, at += LOG_CHUNK) {
      this.sql.run(
        "INSERT INTO game_logs (group_id, game_id, idx, data) VALUES (?, ?, ?, ?)",
        groupId,
        summary.id,
        idx,
        log.slice(at, at + LOG_CHUNK),
      );
    }
    return { ...summary, reportedBy: reporter, logSize };
  }

  /** Les parties du groupe, les plus récentes d'abord. */
  listGames(groupId: string, limit = 500): GameHistoryEntry[] {
    return this.sql
      .all<GameRow>(
        GAME_SELECT + " ORDER BY g.ended_at DESC LIMIT ?",
        groupId,
        limit,
      )
      .map(toGameEntry);
  }

  /** Journal d'une partie (gzip en base64), ou `null` si la partie est inconnue. */
  gameLog(groupId: string, id: string): string | null {
    const chunks = this.sql.all<{ data: string }>(
      "SELECT data FROM game_logs WHERE group_id = ? AND game_id = ? ORDER BY idx",
      groupId,
      id,
    );
    if (chunks.length > 0) return chunks.map((c) => c.data).join("");
    return this.sql.all<{ id: string }>("SELECT id FROM games WHERE group_id = ? AND id = ?", groupId, id).length > 0
      ? ""
      : null;
  }

  private ownerOf(groupId: string, id: string): string | undefined {
    return this.sql.all<{ owner_id: string }>("SELECT owner_id FROM decks WHERE group_id = ? AND id = ?", groupId, id)[0]
      ?.owner_id;
  }
}

interface GameRow {
  id: string;
  reported_by: string;
  reporter_name: string;
  summary_json: string;
  log_size: number;
}

const GAME_SELECT = `SELECT g.id, g.reported_by, m.name AS reporter_name, g.summary_json, g.log_size
  FROM games g JOIN members m ON m.id = g.reported_by WHERE g.group_id = ?`;

function toGameEntry(r: GameRow): GameHistoryEntry {
  return {
    ...(JSON.parse(r.summary_json) as GameSummary),
    reportedBy: { id: r.reported_by, name: r.reporter_name },
    logSize: r.log_size,
  };
}

function toSharedDeck(r: DeckRow): SharedDeck {
  return {
    id: r.id,
    name: r.name,
    text: r.text,
    deck: JSON.parse(r.deck_json) as ResolvedDeck,
    owner: { id: r.owner_id, name: r.owner_name },
    updatedAt: r.updated_at,
  };
}
