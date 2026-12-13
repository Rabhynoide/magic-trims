import type { SharedTranslations, LocalizedCard, ResolvedDeck, TranslationStats, TranslationsPage } from "@magic-trims/core";
import type { Sql } from "./store.js";

/**
 * Traductions de cartes gardées par le serveur (lot 5 du chantier « parties en ligne »).
 *
 * - `translations` : une ligne par (langue, impression Scryfall). `data` = JSON d'une `LocalizedCard`,
 *   ou NULL quand la carte n'a jamais été imprimée dans cette langue. `updated_at` change seulement
 *   quand les données changent : c'est la date que les applis comparent pour ne recevoir que les
 *   changements (strictement croissante, donc sûre comme curseur de pagination).
 *   `checked_at` : dernière recherche chez Scryfall (pour revérifier les « aucune traduction » de temps en temps).
 * - `card_catalog` : les cartes à traduire (préconstruits, decks importés et partagés), avec ce qu'il faut
 *   pour les chercher chez Scryfall. Rempli par la tâche de fond du serveur.
 *
 * N'utilise que des API web standard.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS translations (
  lang TEXT NOT NULL,
  card_id TEXT NOT NULL,
  data TEXT,
  updated_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (lang, card_id)
);
CREATE TABLE IF NOT EXISTS manual_translations (
  lang TEXT NOT NULL,
  card_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (lang, card_id)
);
CREATE INDEX IF NOT EXISTS translations_depuis ON translations (lang, updated_at);
CREATE TABLE IF NOT EXISTS card_catalog (
  card_id TEXT PRIMARY KEY,
  oracle_id TEXT NOT NULL,
  set_code TEXT NOT NULL,
  collector_number TEXT NOT NULL,
  source TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
`;

/** Tables à supprimer pour repartir de zéro (voir `CentralStore.reset`). */
export const TRANSLATION_TABLES = ["translations", "card_catalog", "manual_translations"];

/** Cartes par page de `GET /api/translations`. */
const TRANSLATIONS_PAGE = 500;

/** Une carte à traduire, avec ce que cherche Scryfall. */
export interface CatalogCard {
  id: string;
  oracleId: string;
  set: string;
  collectorNumber: string;
  /** Nom anglais, s'il est connu (affiché dans l'administration). */
  name?: string;
}

/** Une carte du catalogue sans traduction dans la langue demandée. */
export interface MissingCard {
  id: string;
  name: string | null;
  set: string;
  collectorNumber: string;
  /** `pending` : pas encore cherchée ; `none` : Scryfall n'a pas de version dans cette langue. */
  status: "pending" | "none";
  source: string;
  checkedAt: number | null;
}

export class TranslationStore {
  private lastStamp: number;

  constructor(private readonly sql: Sql) {
    sql.script(SCHEMA);
    this.lastStamp = sql.all<{ m: number | null }>("SELECT MAX(updated_at) AS m FROM translations")[0]?.m ?? 0;
    // Nom de la carte (anglais), pour la liste de l'administration ; absent des catalogues créés avant.
    if (!sql.all<{ name: string }>("PRAGMA table_info(card_catalog)").some((c) => c.name === "name")) {
      sql.run("ALTER TABLE card_catalog ADD COLUMN name TEXT");
    }
  }

  /** Date strictement croissante (même dans la même milliseconde). */
  private stamp(now: number): number {
    this.lastStamp = Math.max(now, this.lastStamp + 1);
    return this.lastStamp;
  }

  /** Les traductions modifiées après `since` (0 = toutes), par ordre de date. */
  list(lang: string, since: number, limit = TRANSLATIONS_PAGE): TranslationsPage {
    const rows = this.sql.all<{ card_id: string; data: string | null; updated_at: number }>(
      "SELECT card_id, data, updated_at FROM translations WHERE lang = ? AND updated_at > ? ORDER BY updated_at LIMIT ?",
      lang,
      since,
      limit + 1,
    );
    const page = rows.slice(0, limit);
    const cards: SharedTranslations = {};
    for (const r of page) cards[r.card_id] = r.data === null ? null : (JSON.parse(r.data) as LocalizedCard);
    const more = rows.length > limit;
    const last = page.at(-1)?.updated_at ?? since;
    const remaining = more
      ? (this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM translations WHERE lang = ? AND updated_at > ?", lang, last)[0]?.n ?? 0)
      : 0;
    return { cards, since: last, more, remaining };
  }

  /**
   * Enregistre des traductions. `scryfall` : résultat d'une recherche du serveur, qui fait foi (une
   * traduction trouvée remplace la précédente si elle diffère). `appli` : envoyée par un joueur, elle
   * complète seulement ce qui manque (jamais de remplacement d'une traduction connue, jamais « aucune »
   * à la place d'une traduction). Renvoie le nombre de lignes créées ou modifiées.
   */
  save(lang: string, cards: SharedTranslations, source: "scryfall" | "appli", now = Date.now()): number {
    let changed = 0;
    for (const [id, value] of Object.entries(cards)) {
      const data = value === null ? null : JSON.stringify(value);
      const existing = this.sql.all<{ data: string | null }>(
        "SELECT data FROM translations WHERE lang = ? AND card_id = ?",
        lang,
        id,
      )[0];
      if (!existing) {
        this.sql.run("INSERT INTO translations (lang, card_id, data, updated_at, checked_at) VALUES (?, ?, ?, ?, ?)", lang, id, data, this.stamp(now), now);
        changed++;
        continue;
      }
      if (source === "scryfall") {
        // Une nouvelle vérification note la date sans rien changer pour les applis.
        if (existing.data === data || data === null) {
          this.sql.run("UPDATE translations SET checked_at = ? WHERE lang = ? AND card_id = ?", now, lang, id);
        } else {
          // Une version officielle apparue chez Scryfall remplace la saisie manuelle.
          this.sql.run("UPDATE translations SET data = ?, updated_at = ?, checked_at = ? WHERE lang = ? AND card_id = ?", data, this.stamp(now), now, lang, id);
          this.sql.run("DELETE FROM manual_translations WHERE lang = ? AND card_id = ?", lang, id);
          changed++;
        }
      } else if (existing.data === null && data !== null) {
        this.sql.run("UPDATE translations SET data = ?, updated_at = ?, checked_at = ? WHERE lang = ? AND card_id = ?", data, this.stamp(now), now, lang, id);
        changed++;
      }
    }
    return changed;
  }

  /** Ajoute des cartes à traduire (celles déjà connues sont ignorées). Renvoie le nombre d'ajouts. */
  addToCatalog(cards: CatalogCard[], source: "precon" | "deck", now = Date.now()): number {
    let added = 0;
    for (const c of cards) {
      if (!c.id || !c.oracleId || !c.set || !c.collectorNumber) continue;
      const known = this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM card_catalog WHERE card_id = ?", c.id)[0]!.n;
      // Nom anglais manquant (lignes d'avant la colonne `name`) : on le complète aussi par édition + numéro,
      // au cas où l'identifiant de la ligne ne soit plus celui que Scryfall renvoie aujourd'hui.
      if (c.name) this.sql.run("UPDATE card_catalog SET name = ? WHERE name IS NULL AND (card_id = ? OR (set_code = ? AND collector_number = ?))", c.name, c.id, c.set, c.collectorNumber);
      if (known > 0) continue;
      this.sql.run(
        "INSERT INTO card_catalog (card_id, oracle_id, set_code, collector_number, source, added_at, name) VALUES (?, ?, ?, ?, ?, ?, ?)",
        c.id,
        c.oracleId,
        c.set,
        c.collectorNumber,
        source,
        now,
        c.name ?? null,
      );
      added++;
    }
    return added;
  }

  /**
   * Cartes du catalogue à chercher chez Scryfall dans cette langue : jamais cherchées d'abord, puis les
   * « aucune traduction » cherchées avant `recheckBefore` (une impression dans cette langue peut sortir plus tard).
   */
  toFetch(lang: string, recheckBefore: number, limit: number): CatalogCard[] {
    return this.sql
      .all<{ card_id: string; oracle_id: string; set_code: string; collector_number: string }>(
        `SELECT c.card_id, c.oracle_id, c.set_code, c.collector_number
           FROM card_catalog c LEFT JOIN translations t ON t.lang = ? AND t.card_id = c.card_id
          WHERE t.card_id IS NULL OR ((t.data IS NULL OR EXISTS (SELECT 1 FROM manual_translations m WHERE m.lang = t.lang AND m.card_id = t.card_id)) AND t.checked_at < ?)
          ORDER BY (t.card_id IS NULL) DESC, c.added_at, c.card_id LIMIT ?`,
        lang,
        recheckBefore,
        limit,
      )
      .map((r) => ({ id: r.card_id, oracleId: r.oracle_id, set: r.set_code, collectorNumber: r.collector_number }));
  }

  /**
   * Cartes du catalogue sans traduction dans cette langue (pas encore cherchées, ou sans version), filtrées par
   * `query` (nom, édition ou numéro) et `status`, par page. Renvoie aussi le total correspondant au filtre.
   */
  listMissing(
    lang: string,
    opts: { query?: string; status?: "pending" | "none" | "all"; offset?: number; limit?: number } = {},
  ): { total: number; cards: MissingCard[] } {
    const status = opts.status ?? "all";
    const where = ["(t.card_id IS NULL OR t.data IS NULL)"];
    const params: (string | number)[] = [lang];
    if (status === "pending") where.push("t.card_id IS NULL");
    if (status === "none") where.push("t.card_id IS NOT NULL");
    const q = (opts.query ?? "").trim().toLowerCase().slice(0, 100);
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(LOWER(COALESCE(c.name, '')) LIKE ? ESCAPE '\\' OR LOWER(c.set_code) LIKE ? ESCAPE '\\' OR LOWER(c.collector_number) LIKE ? ESCAPE '\\')");
      params.push(like, like, like);
    }
    const from = `FROM card_catalog c LEFT JOIN translations t ON t.lang = ? AND t.card_id = c.card_id WHERE ${where.join(" AND ")}`;
    const total = this.sql.all<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...params)[0]?.n ?? 0;
    const rows = this.sql.all<{ card_id: string; name: string | null; set_code: string; collector_number: string; source: string; pending: number; checked_at: number | null }>(
      `SELECT c.card_id, c.name, c.set_code, c.collector_number, c.source, (t.card_id IS NULL) AS pending, t.checked_at ${from}
        ORDER BY LOWER(COALESCE(c.name, c.set_code)), c.set_code, c.collector_number LIMIT ? OFFSET ?`,
      ...params,
      Math.min(Math.max(opts.limit ?? 100, 1), 500),
      Math.max(opts.offset ?? 0, 0),
    );
    return {
      total,
      cards: rows.map((r) => ({
        id: r.card_id,
        name: r.name,
        set: r.set_code,
        collectorNumber: r.collector_number,
        status: r.pending ? "pending" : "none",
        source: r.source,
        checkedAt: r.pending ? null : r.checked_at,
      })),
    };
  }

  /**
   * Saisie à la main (administration) d'une traduction pour une carte sans version officielle. Elle est
   * servie comme les autres ; la recherche Scryfall la remplace si une version officielle apparaît.
   * Remplace une saisie manuelle précédente, jamais une traduction venue de Scryfall ou d'un joueur.
   * Renvoie `false` dans ce cas.
   */
  saveManual(lang: string, cardId: string, card: LocalizedCard, now = Date.now()): boolean {
    const existing = this.sql.all<{ data: string | null }>("SELECT data FROM translations WHERE lang = ? AND card_id = ?", lang, cardId)[0];
    const manual = this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM manual_translations WHERE lang = ? AND card_id = ?", lang, cardId)[0]!.n > 0;
    if (existing?.data && !manual) return false;
    const data = JSON.stringify(card);
    if (existing) {
      if (existing.data !== data) this.sql.run("UPDATE translations SET data = ?, updated_at = ?, checked_at = ? WHERE lang = ? AND card_id = ?", data, this.stamp(now), now, lang, cardId);
    } else {
      this.sql.run("INSERT INTO translations (lang, card_id, data, updated_at, checked_at) VALUES (?, ?, ?, ?, ?)", lang, cardId, data, this.stamp(now), now);
    }
    this.sql.run("INSERT OR REPLACE INTO manual_translations (lang, card_id, updated_at) VALUES (?, ?, ?)", lang, cardId, now);
    return true;
  }

  /** Supprime une saisie manuelle : la carte redevient « sans version » (les applis reçoivent l'annulation). */
  deleteManual(lang: string, cardId: string, now = Date.now()): boolean {
    const manual = this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM manual_translations WHERE lang = ? AND card_id = ?", lang, cardId)[0]!.n > 0;
    if (!manual) return false;
    this.sql.run("DELETE FROM manual_translations WHERE lang = ? AND card_id = ?", lang, cardId);
    this.sql.run("UPDATE translations SET data = NULL, updated_at = ?, checked_at = ? WHERE lang = ? AND card_id = ?", this.stamp(now), now, lang, cardId);
    return true;
  }

  /** Les traductions saisies à la main dans cette langue, avec le nom anglais du catalogue. */
  listManual(lang: string): { id: string; name: string | null; set: string; collectorNumber: string; card: LocalizedCard; updatedAt: number }[] {
    return this.sql
      .all<{ card_id: string; name: string | null; set_code: string | null; collector_number: string | null; data: string; updated_at: number }>(
        `SELECT m.card_id, c.name, c.set_code, c.collector_number, t.data, m.updated_at
           FROM manual_translations m JOIN translations t ON t.lang = m.lang AND t.card_id = m.card_id
           LEFT JOIN card_catalog c ON c.card_id = m.card_id
          WHERE m.lang = ? AND t.data IS NOT NULL ORDER BY LOWER(COALESCE(c.name, m.card_id))`,
        lang,
      )
      .map((r) => ({ id: r.card_id, name: r.name, set: r.set_code ?? "", collectorNumber: r.collector_number ?? "", card: JSON.parse(r.data) as LocalizedCard, updatedAt: r.updated_at }));
  }

  /** Une carte du catalogue (pour valider une saisie manuelle). */
  inCatalog(cardId: string): boolean {
    return this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM card_catalog WHERE card_id = ?", cardId)[0]!.n > 0;
  }

  stats(lang: string): TranslationStats {
    const catalog = this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM card_catalog")[0]!.n;
    const row = this.sql.all<{ translated: number | null; none: number | null }>(
      `SELECT SUM(t.data IS NOT NULL) AS translated, SUM(t.data IS NULL) AS none
         FROM card_catalog c JOIN translations t ON t.lang = ? AND t.card_id = c.card_id`,
      lang,
    )[0];
    const translated = row?.translated ?? 0;
    const none = row?.none ?? 0;
    return { catalog, translated, none, pending: catalog - translated - none };
  }

  /**
   * Ajoute au catalogue les cartes des decks partagés et importés modifiés depuis le dernier passage
   * (`scanFrom`). Renvoie la nouvelle date de passage et le nombre de cartes ajoutées.
   */
  scanDecks(scanFrom: number, now = Date.now()): { scanned: number; added: number } {
    let added = 0;
    const rows = [
      ...this.sql.all<{ deck_json: string }>("SELECT deck_json FROM decks WHERE updated_at > ?", scanFrom),
      ...this.sql.all<{ deck_json: string }>("SELECT deck_json FROM account_decks WHERE deleted = 0 AND updated_at > ?", scanFrom),
    ];
    for (const row of rows) {
      let deck: ResolvedDeck;
      try {
        deck = JSON.parse(row.deck_json) as ResolvedDeck;
      } catch {
        continue;
      }
      const cards = [...(deck.commanders ?? []), ...(deck.cards ?? []).map((e) => e.card)];
      added += this.addToCatalog(
        cards.map((c) => ({ id: c.id, oracleId: c.oracleId, set: c.set, collectorNumber: c.collectorNumber, name: c.name })),
        "deck",
        now,
      );
    }
    return { scanned: rows.length, added };
  }
}
