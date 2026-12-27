import { CARD_LANGUAGES } from "@magic-trims/core";
import { TRANSLATION_TABLES, TranslationStore } from "./traductions.js";
import { PROGRESSION_SCHEMA, PROGRESSION_TABLES, ProgressionStore, type DonneesProgression } from "./progression.js";
import type { AccountDeck, AccountDeckInfo, CentralDevice, CentralGroup, CentralMember, GameHistoryEntry, GameSummary, ResolvedDeck, SharedDeck } from "@magic-trims/core";

/**
 * Données du serveur central, en SQLite (`node:sqlite`) : serveur maison,
 * essai local et tests.
 *
 * Comptes : Discord seul. Un groupe est un serveur Discord (avec, en option,
 * un rôle exigé) ; un joueur est un compte Discord dans un groupe ; chaque PC
 * où il se connecte est un appareil avec son propre jeton. Seule l'empreinte
 * des jetons est stockée.
 */

/** Accès SQL minimal (branché sur `node:sqlite` par `server.ts`). */
export interface Sql {
  /** Exécute un script de plusieurs instructions, sans paramètre. */
  script(sql: string): void;
  all<T>(sql: string, ...params: (string | number | null)[]): T[];
  run(sql: string, ...params: (string | number | null)[]): void;
}

/** Version du schéma, gardée dans `meta`. */
const SCHEMA_VERSION = "4";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  discord_guild_id TEXT NOT NULL,
  discord_role_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  discord_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (group_id, name),
  UNIQUE (group_id, discord_id)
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
-- Decks importés privés d'un compte Discord, synchronisés entre ses appareils (jamais visibles du groupe).
-- Une suppression reste en base (deleted = 1) pour se propager aux autres appareils.
CREATE TABLE IF NOT EXISTS account_decks (
  discord_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  deck_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (discord_id, id)
);
-- Decks du mode Campagne : séparés des decks importés, mêmes règles de synchronisation entre appareils.
CREATE TABLE IF NOT EXISTS campagne_decks (
  discord_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  deck_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (discord_id, id)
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
  discord_username TEXT,
  -- Groupes dont l'identité Discord est membre : [{ id, nick }]
  groups_json TEXT
);
-- Le journal est découpé en morceaux (format hérité de l'ancien hébergement, gardé tel quel).
CREATE TABLE IF NOT EXISTS game_logs (
  group_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (group_id, game_id, idx)
);
`;

/** Tables à vider, enfants d'abord. */
const TABLES_TO_DROP = [...TRANSLATION_TABLES, ...PROGRESSION_TABLES, "game_logs", "games", "campagne_decks", "account_decks", "decks", "devices", "auth_states", "members", "groups", "meta"];

/** Taille d'un morceau de journal (caractères base64). */
const LOG_CHUNK = 1_000_000;

const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** Durée de validité d'une connexion Discord en attente. */
const AUTH_TTL_MS = 15 * 60_000;
const MAX_PENDING_AUTH = 200;

/** Tables de decks synchronisés par compte. */
export type DeckTable = "account_decks" | "campagne_decks";

/** Nombre maximal de decks (suppressions comprises) gardés par compte. */
const MAX_ACCOUNT_DECKS = 300;
/** Un appareil dont l'horloge avance de plus que cela ne peut pas bloquer les autres. */
const MAX_CLOCK_SKEW_MS = 10 * 60_000;

/** Compte Discord (identifiant stable, nom d'affichage et nom d'utilisateur). */
export interface DiscordIdentity {
  id: string;
  name: string;
  username?: string;
}

export type JoinResult =
  | { kind: "ok"; token: string; deviceId: string; member: CentralMember; group: CentralGroup }
  | { kind: "no-group" }
  /** Ce nom est déjà pris, dans ce groupe, par un autre compte Discord. */
  | { kind: "taken" }
  /** Le compte Discord n'est pas membre du serveur Discord du groupe (ou n'a pas le rôle demandé). */
  | { kind: "not-member" };

function randomString(length: number, alphabet: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Groupe d'amis : un serveur Discord, avec en option un rôle exigé. */
export interface GroupInfo extends CentralGroup {
  /** Serveur Discord dont les membres ont accès au groupe. */
  guildId: string;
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
  /** Traductions de cartes et catalogue des cartes à traduire (lot 5). */
  translations!: TranslationStore;
  /** Mode Campagne (pièces, collection, boutique) : présent seulement si le serveur a chargé les données de boosters. */
  progression: ProgressionStore | null = null;

  /** Active le mode Campagne avec les données chargées par le serveur. */
  enableProgression(data: DonneesProgression): ProgressionStore {
    return (this.progression = new ProgressionStore(this.sql, data));
  }

  constructor(private readonly sql: Sql) {
    this.create();
  }

  private create(): void {
    this.sql.script(SCHEMA);
    this.sql.script(PROGRESSION_SCHEMA);
    if (!this.sql.all<{ name: string }>("PRAGMA table_info(auth_states)").some((c) => c.name === "discord_username")) {
      this.sql.run("ALTER TABLE auth_states ADD COLUMN discord_username TEXT");
    }
    this.sql.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', ?)", SCHEMA_VERSION);
    this.translations = new TranslationStore(this.sql);
  }

  /** Valeur gardée en base pour la tâche de fond (« meta »). */
  getMeta(key: string): string | undefined {
    return this.sql.all<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)[0]?.value;
  }

  setMeta(key: string, value: string): void {
    this.sql.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, value);
  }

  /** Langues de cartes demandées par les applis : la tâche de fond du serveur les traduit aussi (voir `packages/serveur`). */
  requestedCardLangs(): string[] {
    return (this.getMeta("langues_cartes") ?? "").split(",").filter(Boolean);
  }

  noteCardLang(lang: string): void {
    if (lang === "en" || !CARD_LANGUAGES.some((l) => l.code === lang)) return;
    const known = new Set(this.requestedCardLangs());
    if (known.has(lang)) return;
    known.add(lang);
    this.setMeta("langues_cartes", [...known].sort().join(","));
  }

  /** Efface toutes les données (groupes, joueurs, decks, parties) et repart d'un schéma neuf. */
  reset(): void {
    for (const table of TABLES_TO_DROP) this.sql.script(`DROP TABLE IF EXISTS ${table}`);
    this.create();
  }

  /**
   * Efface seulement les données de la Campagne (collection, pièces, Elo, parties payées, decks de Campagne) :
   * groupes, comptes, decks de la Partie libre, historique et traductions ne bougent pas.
   */
  resetCampagne(): void {
    for (const table of [...PROGRESSION_TABLES, "campagne_decks"]) this.sql.script(`DROP TABLE IF EXISTS ${table}`);
    this.create();
  }

  createGroup(name: string, discord: { guildId: string; roleId?: string }): GroupInfo {
    const group = { id: crypto.randomUUID(), name: name.trim() || "Mes amis" };
    this.sql.run(
      "INSERT INTO groups (id, name, discord_guild_id, discord_role_id, created_at) VALUES (?, ?, ?, ?, ?)",
      group.id,
      group.name,
      discord.guildId,
      discord.roleId ?? null,
      Date.now(),
    );
    return { ...group, guildId: discord.guildId, ...(discord.roleId ? { roleId: discord.roleId } : {}) };
  }

  listGroups(): GroupInfo[] {
    return this.sql
      .all<{ id: string; name: string; discord_guild_id: string; discord_role_id: string | null }>(
        "SELECT id, name, discord_guild_id, discord_role_id FROM groups ORDER BY created_at",
      )
      .map((r) => ({
        id: r.id,
        name: r.name,
        guildId: r.discord_guild_id,
        ...(r.discord_role_id ? { roleId: r.discord_role_id } : {}),
      }));
  }

  /** Change le serveur Discord (et le rôle) d'un groupe retrouvé par son nom ou son identifiant. */
  setGroupDiscord(ref: string, guildId: string, roleId: string | null): GroupInfo | null {
    const group = this.listGroups().find((g) => g.id === ref || g.name === ref);
    if (!group) return null;
    this.sql.run("UPDATE groups SET discord_guild_id = ?, discord_role_id = ? WHERE id = ?", guildId, roleId, group.id);
    return this.listGroups().find((g) => g.id === group.id) ?? null;
  }

  /**
   * Rejoint un groupe avec un compte Discord (déjà vérifié comme membre du
   * serveur Discord du groupe : `memberOf`). Le compte retrouve son joueur ;
   * sinon un joueur est créé sous `name`. Chaque connexion crée un **appareil**
   * avec son propre jeton : se connecter depuis un autre PC ne déconnecte pas
   * le premier.
   */
  async join(
    groupId: string,
    name: string,
    device: string,
    discord: DiscordIdentity,
    /** Groupes dont l'identité Discord est membre (vérifié à la connexion). */
    memberOf: string[],
  ): Promise<JoinResult> {
    const group = this.sql.all<CentralGroup>("SELECT id, name FROM groups WHERE id = ?", groupId)[0];
    if (!group) return { kind: "no-group" };
    if (!memberOf.includes(group.id)) return { kind: "not-member" };
    let member = this.sql.all<CentralMember>(
      "SELECT id, name FROM members WHERE group_id = ? AND discord_id = ?",
      group.id,
      discord.id,
    )[0];
    if (!member) {
      if (this.sql.all<{ id: string }>("SELECT id FROM members WHERE group_id = ? AND name = ?", group.id, name).length > 0) {
        return { kind: "taken" };
      }
      member = { id: crypto.randomUUID(), name };
      this.sql.run(
        "INSERT INTO members (id, group_id, discord_id, name, created_at) VALUES (?, ?, ?, ?, ?)",
        member.id,
        group.id,
        discord.id,
        name,
        Date.now(),
      );
    }
    const created = await this.createDevice(member.id, device);
    return { kind: "ok", token: created.token, deviceId: created.id, member, group };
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

  async authenticate(token: string): Promise<{ member: CentralMember; group: CentralGroup; deviceId: string } | null> {
    const row = this.sql.all<{
      member_id: string;
      member_name: string;
      group_id: string;
      group_name: string;
      device_id: string;
      last_seen: number;
    }>(
      `SELECT m.id AS member_id, m.name AS member_name, g.id AS group_id, g.name AS group_name, d.id AS device_id, d.last_seen
       FROM devices d JOIN members m ON m.id = d.member_id JOIN groups g ON g.id = m.group_id WHERE d.token_hash = ?`,
      await hashToken(token),
    )[0];
    if (!row) return null;
    const now = Date.now();
    if (now - row.last_seen > 5 * 60_000) this.sql.run("UPDATE devices SET last_seen = ? WHERE id = ?", now, row.device_id);
    return {
      member: { id: row.member_id, name: row.member_name },
      group: { id: row.group_id, name: row.group_name },
      deviceId: row.device_id,
    };
  }

  /** Membres d'un groupe (pour la liste des membres en ligne). */
  listMembers(groupId: string): CentralMember[] {
    return this.sql.all<CentralMember>("SELECT id, name FROM members WHERE group_id = ? ORDER BY name COLLATE NOCASE", groupId);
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
      "UPDATE auth_states SET discord_id = ?, discord_name = ?, discord_username = ?, groups_json = ? WHERE state = ?",
      identity.id,
      identity.name,
      identity.username ?? null,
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
      discord_username: string | null;
      groups_json: string | null;
    }>("SELECT secret_hash, created_at, discord_id, discord_name, discord_username, groups_json FROM auth_states WHERE state = ?", state)[0];
    if (!row || Date.now() - row.created_at > AUTH_TTL_MS || row.secret_hash !== (await hashToken(secret))) return null;
    if (!row.discord_id) return "pending";
    return {
      id: row.discord_id,
      name: row.discord_name ?? "",
      ...(row.discord_username ? { username: row.discord_username } : {}),
      memberships: row.groups_json ? (JSON.parse(row.groups_json) as { id: string; nick: string | null }[]) : [],
    };
  }

  /** Ce que la connexion Discord ouvre : groupes du serveur Discord et joueur déjà lié. */
  discordChoices(discordId: string, memberships: { id: string; nick: string | null }[]): DiscordGroupChoice[] {
    return memberships.flatMap(({ id, nick }) => {
      const group = this.sql.all<CentralGroup>("SELECT id, name FROM groups WHERE id = ?", id)[0];
      if (!group) return [];
      const existing = this.sql.all<{ name: string }>(
        "SELECT name FROM members WHERE group_id = ? AND discord_id = ?",
        id,
        discordId,
      )[0];
      return [{ id, name: group.name, nick, existing: existing?.name ?? null }];
    });
  }

  /** Groupes et leur serveur Discord (pour vérifier l'appartenance à la connexion). */
  discordGroups(): { id: string; guildId: string; roleId: string | null }[] {
    return this.sql
      .all<{ id: string; discord_guild_id: string; discord_role_id: string | null }>(
        "SELECT id, discord_guild_id, discord_role_id FROM groups",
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

  /** Le deck est-il déjà partagé dans ce groupe ? */
  hasDeck(groupId: string, id: string): boolean {
    return this.ownerOf(groupId, id) !== undefined;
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
      null,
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

  /**
   * Les parties du groupe entre vrais joueurs, les plus récentes d'abord. Celles contre des bots (Campagne) n'y
   * sont pas : les applis d'avant l'historique de Campagne les mêleraient à la Partie libre.
   */
  listGames(groupId: string, limit = 500): GameHistoryEntry[] {
    return this.sql
      .all<GameRow>(
        GAME_SELECT + " AND COALESCE(json_extract(g.summary_json, '$.bots'), 0) = 0 ORDER BY g.ended_at DESC LIMIT ?",
        null,
        groupId,
        limit,
      )
      .map(toGameEntry);
  }

  /**
   * Les parties de Campagne du groupe, bots compris, avec les pièces versées au compte `discordId`. Les parties
   * enregistrées avant la marque `campagne` sont reconnues à leurs paiements.
   */
  listCampaignGames(groupId: string, discordId: string, limit = 500): GameHistoryEntry[] {
    return this.sql
      .all<GameRow>(
        GAME_SELECT +
          " AND (json_extract(g.summary_json, '$.campagne') = 1 OR EXISTS (SELECT 1 FROM prog_paiements p WHERE p.partie_id = g.id))" +
          " ORDER BY g.ended_at DESC LIMIT ?",
        discordId,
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

  /** Compte Discord d'un joueur (les decks privés suivent le compte, pas le groupe). */
  discordIdOf(memberId: string): string | undefined {
    return this.sql.all<{ discord_id: string }>("SELECT discord_id FROM members WHERE id = ?", memberId)[0]?.discord_id;
  }

  listAccountDecks(discordId: string, table: DeckTable = "account_decks"): AccountDeckInfo[] {
    return this.sql
      .all<{ id: string; name: string; updated_at: number; deleted: number }>(
        `SELECT id, name, updated_at, deleted FROM ${table} WHERE discord_id = ? ORDER BY updated_at DESC`,
        discordId,
      )
      .map((r) => ({ id: r.id, name: r.name, updatedAt: r.updated_at, deleted: r.deleted === 1 }));
  }

  getAccountDeck(discordId: string, id: string, table: DeckTable = "account_decks"): AccountDeck | undefined {
    const r = this.sql.all<{ name: string; text: string; deck_json: string; updated_at: number; deleted: number }>(
      `SELECT name, text, deck_json, updated_at, deleted FROM ${table} WHERE discord_id = ? AND id = ?`,
      discordId,
      id,
    )[0];
    if (!r || r.deleted === 1) return undefined;
    return { id, name: r.name, text: r.text, deck: JSON.parse(r.deck_json) as ResolvedDeck, updatedAt: r.updated_at, deleted: false };
  }

  /**
   * Enregistre un deck privé ou sa suppression (`deck` absent) : la version la
   * plus récente gagne, à égalité on garde celle du serveur. Renvoie `applied`
   * faux si le serveur avait déjà mieux, et `"full"` si le compte a trop de decks.
   */
  syncAccountDeck(
    discordId: string,
    input: { id: string; updatedAt: number; deck?: { name: string; text: string; deck: ResolvedDeck } },
    table: DeckTable = "account_decks",
  ): { applied: boolean; updatedAt: number } | "full" {
    const updatedAt = Math.min(Math.round(input.updatedAt), Date.now() + MAX_CLOCK_SKEW_MS);
    const existing = this.sql.all<{ updated_at: number }>(
      `SELECT updated_at FROM ${table} WHERE discord_id = ? AND id = ?`,
      discordId,
      input.id,
    )[0];
    if (existing && existing.updated_at >= updatedAt) return { applied: false, updatedAt: existing.updated_at };
    if (!existing) {
      const count = this.sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE discord_id = ?`, discordId)[0]!.n;
      if (count >= MAX_ACCOUNT_DECKS) return "full";
    }
    const d = input.deck;
    this.sql.run(
      `INSERT INTO ${table} (discord_id, id, name, text, deck_json, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (discord_id, id) DO UPDATE SET name = excluded.name, text = excluded.text,
         deck_json = excluded.deck_json, updated_at = excluded.updated_at, deleted = excluded.deleted`,
      discordId,
      input.id,
      d ? d.name : "",
      d ? d.text : "",
      d ? JSON.stringify(d.deck) : "{}",
      updatedAt,
      d ? 0 : 1,
    );
    return { applied: true, updatedAt };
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
  payee: number;
  gain: number | null;
}

/** Premier paramètre : le compte dont on veut le gain (ou `null`) ; second : le groupe. */
const GAME_SELECT = `SELECT g.id, g.reported_by, m.name AS reporter_name, g.summary_json, g.log_size,
  EXISTS (SELECT 1 FROM prog_paiements p WHERE p.partie_id = g.id) AS payee,
  (SELECT p.pieces FROM prog_paiements p WHERE p.partie_id = g.id AND p.discord_id = ?) AS gain
  FROM games g JOIN members m ON m.id = g.reported_by WHERE g.group_id = ?`;

function toGameEntry(r: GameRow): GameHistoryEntry {
  return {
    ...(JSON.parse(r.summary_json) as GameSummary),
    reportedBy: { id: r.reported_by, name: r.reporter_name },
    logSize: r.log_size,
    ...(r.payee ? { campagne: true } : {}),
    ...(r.gain === null ? {} : { gain: r.gain }),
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
