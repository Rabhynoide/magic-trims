import type { CardData, CardFace, CardImages, LocalizedCard } from "../types.js";

/**
 * Accès à l'API Scryfall (https://scryfall.com/docs/api).
 *
 * Scryfall demande au plus 10 requêtes par seconde et un en-tête User-Agent.
 * On regroupe les cartes par paquets de 75 (limite de /cards/collection) et
 * on garde tout en cache pour ne pas redemander une carte déjà connue.
 */

const SCRYFALL_API = "https://api.scryfall.com";
const COLLECTION_BATCH = 75;
/** Scryfall limite `/cards/search`, `/cards/named` et `/cards/collection` à 2 requêtes par seconde. */
const MIN_DELAY_MS = 500;
/** Cartes par recherche de traduction (la requête reste sous ~1 000 caractères). */
const LOCALIZE_BATCH = 15;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Cache de cartes. L'appli fournira une version sur disque. */
export interface CardCache {
  get(key: string): Promise<CardData | undefined>;
  set(key: string, card: CardData): Promise<void>;
}

export class MemoryCardCache implements CardCache {
  private readonly map = new Map<string, CardData>();
  async get(key: string) {
    return this.map.get(key);
  }
  async set(key: string, card: CardData) {
    this.map.set(key, card);
  }
}

export interface CardSearchPage {
  cards: CardData[];
  /** Nombre total de cartes trouvées, toutes pages confondues. */
  total: number;
  more: boolean;
}

export type CardIdentifier =
  | { name: string }
  | { name: string; set: string }
  | { oracle_id: string }
  | { set: string; collector_number: string };

interface ScryfallClientOptions {
  fetch?: FetchLike;
  cache?: CardCache;
  userAgent?: string;
  /** Pause entre deux requêtes, en millisecondes. */
  delayMs?: number;
  /** Attente (remplaçable dans les tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Nouvelles tentatives après une réponse 429 (défaut 2). */
  maxRetries?: number;
  /** Scryfall impose une pause alors que le joueur attend un résultat (pas pour les traductions de fond). */
  onPause?: (ms: number) => void;
}

/** Attente maximale acceptée après un 429 (Scryfall demande ~60 s). */
const MAX_RETRY_WAIT_MS = 120_000;
const DEFAULT_RETRY_WAIT_MS = 60_000;

export class ScryfallClient {
  private readonly fetchFn: FetchLike;
  private readonly cache: CardCache;
  private readonly headers: Record<string, string>;
  private readonly delayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxRetries: number;
  /** File des requêtes : une seule à la fois, même si plusieurs appels se chevauchent. */
  private readonly jobs: (() => Promise<void>)[] = [];
  /** Traductions : elles passent après les recherches que le joueur attend. */
  private readonly backgroundJobs: (() => Promise<void>)[] = [];
  private running = false;
  private lastRequest = 0;
  private readonly onPause: (ms: number) => void;
  /** Fin de la pause imposée par Scryfall (0 : aucune). */
  private pausedUntil = 0;

  constructor(options: ScryfallClientOptions = {}) {
    this.fetchFn = options.fetch ?? ((url, init) => fetch(url, init));
    this.cache = options.cache ?? new MemoryCardCache();
    this.delayMs = options.delayMs ?? MIN_DELAY_MS;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxRetries = options.maxRetries ?? 2;
    this.onPause = options.onPause ?? (() => undefined);
    this.headers = {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": options.userAgent ?? "MagicTrims/0.1",
    };
  }

  /**
   * Récupère plusieurs cartes. Retourne les cartes trouvées (indexées par la
   * clé de leur identifiant) et la liste des identifiants introuvables.
   */
  async getCollection(
    identifiers: CardIdentifier[],
  ): Promise<{ found: Map<string, CardData>; notFound: CardIdentifier[] }> {
    const found = new Map<string, CardData>();
    const missing: CardIdentifier[] = [];
    for (const id of identifiers) {
      const key = identifierKey(id);
      if (found.has(key)) continue;
      const cached = await this.cache.get(key);
      if (cached) found.set(key, cached);
      else if (!missing.some((m) => identifierKey(m) === key)) missing.push(id);
    }

    const notFound: CardIdentifier[] = [];
    for (let i = 0; i < missing.length; i += COLLECTION_BATCH) {
      const batch = missing.slice(i, i + COLLECTION_BATCH);
      const body = await this.request("/cards/collection", {
        method: "POST",
        body: JSON.stringify({ identifiers: batch }),
      });
      const data = (body.data ?? []) as ScryfallCard[];
      const misses = (body.not_found ?? []) as CardIdentifier[];
      const missKeys = new Set(misses.map(identifierKey));
      const requested = batch.filter((id) => !missKeys.has(identifierKey(id)));
      const remaining = [...data];
      requested.forEach((id) => {
        // On associe chaque carte reçue à l'identifiant demandé (accents, casse et
        // face seule d'une carte double comprises).
        let pos = remaining.findIndex((raw) => matchesIdentifier(raw, id));
        if (pos < 0) {
          notFound.push(id);
          return;
        }
        const card = toCardData(remaining.splice(pos, 1)[0]!);
        const key = identifierKey(id);
        found.set(key, card);
        void this.cache.set(key, card);
      });
      notFound.push(...misses);
    }
    return { found, notFound };
  }

  /** Recherche approximative d'une carte par son nom (tolère les fautes). */
  async getByFuzzyName(name: string): Promise<CardData | undefined> {
    try {
      const raw = (await this.request(`/cards/named?fuzzy=${encodeURIComponent(name)}`)) as unknown as ScryfallCard;
      return toCardData(raw);
    } catch (err) {
      if (err instanceof ScryfallError && err.status === 404) return undefined;
      throw err;
    }
  }

  /**
   * Recherche libre avec la syntaxe Scryfall (« t:plane », « t:token soldier »…).
   * Retourne au plus la première page de résultats (175 cartes).
   */
  async search(query: string): Promise<CardData[]> {
    try {
      const body = await this.request(`/cards/search?q=${encodeURIComponent(query)}&unique=cards`);
      return ((body.data ?? []) as ScryfallCard[]).map(toCardData);
    } catch (err) {
      if (err instanceof ScryfallError && err.status === 404) return [];
      throw err;
    }
  }

  /**
   * Une page de résultats (175 cartes au plus) de la recherche de l'éditeur de deck. Avec `lang`, la première page
   * ajoute en tête les cartes trouvées par leur nom dans cette langue (« anneau solaire »), en données anglaises.
   */
  async searchPage(request: { query: string; order: string; page: number; lang?: string; unique?: "cards" | "prints" }): Promise<CardSearchPage> {
    const { query, order, page, lang, unique = "cards" } = request;
    const fetchPage = async (q: string): Promise<{ data: ScryfallCard[]; total: number; more: boolean }> => {
      try {
        const body = await this.request(`/cards/search?q=${encodeURIComponent(q)}&unique=${unique}&order=${order}&page=${page}`);
        const data = (body.data ?? []) as ScryfallCard[];
        return { data, total: Number(body.total_cards ?? data.length), more: body.has_more === true };
      } catch (err) {
        // 404 : aucun résultat ; 400 : requête incomprise (en cours de frappe).
        if (err instanceof ScryfallError && (err.status === 404 || err.status === 400)) return { data: [], total: 0, more: false };
        throw err;
      }
    };
    const main = await fetchPage(query);
    const cards = main.data.map(toCardData);
    if (!lang || lang === "en" || page > 1 || unique === "prints") return { cards, total: main.total, more: main.more };
    const known = new Set(cards.map((c) => c.oracleId));
    const translated = (await fetchPage(`lang:${lang} ${query}`)).data;
    const extra = [...new Set(translated.map(oracleIdOf))].filter((id): id is string => id !== undefined && !known.has(id)).slice(0, COLLECTION_BATCH);
    if (extra.length === 0) return { cards, total: main.total, more: main.more };
    const { found } = await this.getCollection(extra.map((oracle_id) => ({ oracle_id })));
    const english = extra.flatMap((id) => found.get(identifierKey({ oracle_id: id })) ?? []);
    return { cards: [...english, ...cards], total: main.total + english.length, more: main.more };
  }

  /** Recherche de jetons (« t:token name:Soldier »…). */
  async searchTokens(query: string): Promise<CardData[]> {
    try {
      const body = await this.request(`/cards/search?q=${encodeURIComponent(`t:token ${query}`)}&unique=art`);
      return ((body.data ?? []) as ScryfallCard[]).map(toCardData);
    } catch (err) {
      if (err instanceof ScryfallError && err.status === 404) return [];
      throw err;
    }
  }

  /**
   * Cherche les cartes imprimées dans la langue voulue : d'abord la même
   * édition et le même numéro que la carte d'origine (même illustration),
   * sinon n'importe quelle impression dans cette langue. Une impression dont
   * le texte imprimé manque sur Scryfall (fréquent pour les vieilles éditions
   * traduites) est écartée au profit d'une autre impression complète. Retourne
   * `null` pour les cartes sans aucune impression complète dans cette langue
   * (on garde l'anglais).
   */
  async localize(
    cards: Pick<CardData, "id" | "oracleId" | "set" | "collectorNumber">[],
    lang: string,
  ): Promise<Map<string, LocalizedCard | null>> {
    const result = new Map<string, LocalizedCard | null>();
    if (!/^[a-z]{2,3}$/.test(lang)) throw new Error(`Langue inconnue : ${lang}`);
    const quote = (value: string) => value.replace(/[^\w-]/g, "");
    // Un identifiant sans caractère valide une fois nettoyé (numéro de collection « ★ », « † »…) donnerait une
    // requête cassée (« cn: » vide : Scryfall répond 400 « unclosed parentheses » pour tout le lot).
    const searchable = (c: (typeof cards)[number]) => [c.oracleId, c.set, c.collectorNumber].every((v) => quote(v ?? "") !== "" && quote(v ?? "") === v);
    const byOracle = (list: typeof cards) =>
      `lang:${lang} (${[...new Set(list.map((c) => `oracleid:${quote(c.oracleId)}`))].join(" or ")})`;
    for (let i = 0; i < cards.length; i += LOCALIZE_BATCH) {
      const allBatch = cards.slice(i, i + LOCALIZE_BATCH);
      // Sans identifiant d'Oracle : rien à chercher (on garde l'anglais).
      const batch = allBatch.filter((c) => quote(c.oracleId ?? "") !== "");
      for (const c of allBatch) if (!batch.includes(c)) result.set(c.id, null);
      if (batch.length === 0) continue;
      // 1. Même impression, dans la langue voulue (si son texte est complet).
      const exactable = batch.filter(searchable);
      const exact =
        exactable.length === 0
          ? []
          : await this.searchAll(
              `lang:${lang} (${exactable
                .map((c) => `(oracleid:${quote(c.oracleId)} set:${quote(c.set)} cn:${quote(c.collectorNumber)})`)
                .join(" or ")})`,
              "prints",
            );
      let rest: typeof batch = [];
      for (const card of batch) {
        const raw = exact.find(
          (r) =>
            oracleIdOf(r) === card.oracleId &&
            r.set === card.set &&
            r.collector_number === card.collectorNumber &&
            hasPrintedText(r),
        );
        if (raw) result.set(card.id, toLocalizedCard(raw, lang));
        else rest.push(card);
      }
      if (rest.length === 0) continue;
      // 2. Une impression quelconque dans cette langue (celle que Scryfall
      // retient par carte), si son texte est complet.
      const any = await this.searchAll(byOracle(rest), "cards");
      const incomplete: typeof batch = [];
      for (const card of rest) {
        const raw = any.find((r) => oracleIdOf(r) === card.oracleId);
        if (raw && hasPrintedText(raw)) result.set(card.id, toLocalizedCard(raw, lang));
        else if (raw) incomplete.push(card);
        else result.set(card.id, null);
      }
      rest = incomplete;
      if (rest.length === 0) continue;
      // 3. Toutes les impressions dans cette langue, pour en trouver une
      // complète ; à défaut, l'anglais.
      const prints = await this.searchAll(byOracle(rest), "prints");
      for (const card of rest) {
        const raw = prints.find((r) => oracleIdOf(r) === card.oracleId && hasPrintedText(r));
        result.set(card.id, raw ? toLocalizedCard(raw, lang) : null);
      }
    }
    return result;
  }

  private async searchAll(query: string, unique: "cards" | "prints"): Promise<ScryfallCard[]> {
    try {
      const body = await this.request(
        `/cards/search?q=${encodeURIComponent(query)}&unique=${unique}&include_multilingual=true`,
        {},
        true,
      );
      return (body.data ?? []) as ScryfallCard[];
    } catch (err) {
      if (err instanceof ScryfallError && err.status === 404) return [];
      throw err;
    }
  }

  /**
   * Toutes les requêtes passent par une file : jamais deux en même temps, au
   * moins `delayMs` entre deux, et un 429 fait attendre (Retry-After, sinon
   * 60 s) avant de réessayer un nombre borné de fois.
   */
  private request(path: string, init: RequestInit = {}, background = false): Promise<Record<string, unknown>> {
    const reste = this.pausedUntil - Date.now();
    if (!background && reste > 0) this.onPause(reste);
    return new Promise((resolve, reject) => {
      (background ? this.backgroundJobs : this.jobs).push(() => this.send(path, init, background).then(resolve, reject));
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    for (let job = this.jobs.shift() ?? this.backgroundJobs.shift(); job; job = this.jobs.shift() ?? this.backgroundJobs.shift()) await job();
    this.running = false;
  }

  private async send(path: string, init: RequestInit, background: boolean): Promise<Record<string, unknown>> {
    for (let attempt = 0; ; attempt++) {
      const wait = this.lastRequest + this.delayMs - Date.now();
      if (wait > 0) await this.sleep(wait);
      this.lastRequest = Date.now();
      const response = await this.fetchFn(`${SCRYFALL_API}${path}`, { ...init, headers: this.headers });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.status === 429 && attempt < this.maxRetries) {
        const seconds = Number(response.headers?.get?.("Retry-After"));
        const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_WAIT_MS;
        const pause = Math.min(ms, MAX_RETRY_WAIT_MS);
        this.pausedUntil = Date.now() + pause;
        if (!background || this.jobs.length > 0) this.onPause(pause);
        await this.sleep(pause);
        this.pausedUntil = 0;
        this.lastRequest = Date.now();
        continue;
      }
      if (!response.ok) {
        throw new ScryfallError(response.status, String(body.details ?? response.statusText));
      }
      return body;
    }
  }
}

class ScryfallError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`Scryfall (${status}) : ${message}`);
  }
}

export function identifierKey(id: CardIdentifier): string {
  if ("oracle_id" in id) return `oracle:${id.oracle_id}`;
  if ("collector_number" in id) return `set:${id.set.toLowerCase()}#${id.collector_number.toLowerCase()}`;
  if ("set" in id) return `name:${id.name.toLowerCase()}@${id.set.toLowerCase()}`;
  return `name:${id.name.toLowerCase()}`;
}

export function matchesIdentifier(raw: ScryfallCard, id: CardIdentifier): boolean {
  if ("oracle_id" in id) return oracleIdOf(raw) === id.oracle_id;
  if ("collector_number" in id) {
    return raw.set.toLowerCase() === id.set.toLowerCase() && raw.collector_number.toLowerCase() === id.collector_number.toLowerCase();
  }
  if ("set" in id && raw.set.toLowerCase() !== id.set.toLowerCase()) return false;
  const wanted = foldName(id.name);
  const names = [raw.name, ...(raw.card_faces ?? []).map((f) => f.name)].map(foldName);
  return names.includes(wanted);
}

/**
 * Forme comparable d'un nom de carte : sans accents (« Khârn » = « Kharn »),
 * sans casse, apostrophes et espaces normalisés (« Dovin’s » = « Dovin's »).
 */
export function foldName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// ---------------------------------------------------------------------------
// Conversion du format Scryfall vers notre format.

/** Champs Scryfall utilisés (le reste est ignoré). */
export interface ScryfallCard {
  id: string;
  oracle_id?: string;
  lang?: string;
  name: string;
  printed_name?: string;
  printed_type_line?: string;
  printed_text?: string;
  mana_cost?: string;
  artist?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  defense?: string;
  colors?: string[];
  color_identity?: string[];
  keywords?: string[];
  legalities?: Record<string, string>;
  set: string;
  collector_number: string;
  image_uris?: ScryfallImages;
  card_faces?: ScryfallFace[];
}

interface ScryfallFace {
  name: string;
  printed_name?: string;
  printed_type_line?: string;
  printed_text?: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  defense?: string;
  colors?: string[];
  oracle_id?: string;
  image_uris?: ScryfallImages;
}

interface ScryfallImages {
  small: string;
  normal: string;
  large: string;
  art_crop?: string;
}

export function toCardData(raw: ScryfallCard): CardData {
  const firstFace = raw.card_faces?.[0];
  const card: CardData = {
    id: raw.id,
    oracleId: raw.oracle_id ?? firstFace?.oracle_id ?? raw.id,
    name: raw.name,
    manaCost: raw.mana_cost ?? firstFace?.mana_cost ?? "",
    manaValue: raw.cmc ?? 0,
    typeLine: raw.type_line ?? firstFace?.type_line ?? "",
    oracleText:
      raw.oracle_text ??
      (raw.card_faces ?? []).map((f) => f.oracle_text ?? "").filter(Boolean).join("\n//\n"),
    colors: raw.colors ?? firstFace?.colors ?? [],
    colorIdentity: raw.color_identity ?? [],
    keywords: raw.keywords ?? [],
    commanderLegality: raw.legalities?.commander ?? "unknown",
    set: raw.set,
    collectorNumber: raw.collector_number,
    ...(raw.artist ? { artist: raw.artist } : {}),
  };
  if (raw.legalities?.duel) card.duelLegality = raw.legalities.duel;
  if (raw.printed_name) card.printedName = raw.printed_name;
  if (raw.power !== undefined) card.power = raw.power;
  if (raw.toughness !== undefined) card.toughness = raw.toughness;
  if (raw.loyalty !== undefined) card.loyalty = raw.loyalty;
  if (raw.defense !== undefined) card.defense = raw.defense;
  const image = toImages(raw.image_uris ?? firstFace?.image_uris);
  if (image) card.image = image;
  if (raw.card_faces && raw.card_faces.length > 1) {
    card.faces = raw.card_faces.map((f) => {
      const face: CardFace = {
        name: f.name,
        manaCost: f.mana_cost ?? "",
        typeLine: f.type_line ?? "",
        oracleText: f.oracle_text ?? "",
      };
      if (f.power !== undefined) face.power = f.power;
      if (f.toughness !== undefined) face.toughness = f.toughness;
      if (f.loyalty !== undefined) face.loyalty = f.loyalty;
      if (f.defense !== undefined) face.defense = f.defense;
      if (f.colors !== undefined) face.colors = f.colors;
      // Cartes scindées ou à aventure : une seule image pour toutes les faces.
      const faceImage = toImages(f.image_uris ?? raw.image_uris);
      if (faceImage) face.image = faceImage;
      return face;
    });
  }
  return card;
}

function oracleIdOf(raw: ScryfallCard): string | undefined {
  return raw.oracle_id ?? raw.card_faces?.[0]?.oracle_id;
}

/**
 * Vrai si l'impression traduite porte bien son texte : chaque face qui a un
 * texte Oracle doit avoir un texte imprimé. Les cartes sans texte et les
 * terrains de base (texte de rappel souvent absent) passent toujours.
 */
function hasPrintedText(raw: ScryfallCard): boolean {
  if (/\bBasic\b/.test(raw.type_line ?? "")) return true;
  if (raw.card_faces && raw.card_faces.length > 0 && raw.oracle_text === undefined) {
    return raw.card_faces.every((f) => !f.oracle_text || !!f.printed_text);
  }
  return !raw.oracle_text || !!raw.printed_text;
}

/** Texte et images traduits d'une carte Scryfall (anglais à défaut). */
function toLocalizedCard(raw: ScryfallCard, lang: string): LocalizedCard {
  const firstFace = raw.card_faces?.[0];
  const localized: LocalizedCard = {
    lang,
    name:
      raw.printed_name ??
      (raw.card_faces?.every((f) => f.printed_name)
        ? raw.card_faces.map((f) => f.printed_name).join(" // ")
        : raw.name),
  };
  const typeLine = raw.printed_type_line ?? firstFace?.printed_type_line;
  if (typeLine) localized.typeLine = typeLine;
  const text =
    raw.printed_text ??
    (raw.card_faces ?? []).map((f) => f.printed_text ?? "").filter(Boolean).join("\n//\n");
  if (text) localized.oracleText = text;
  const image = toImages(raw.image_uris ?? firstFace?.image_uris);
  if (image) localized.image = image;
  if (raw.card_faces && raw.card_faces.length > 1) {
    localized.faces = raw.card_faces.map((f) => {
      const face: NonNullable<LocalizedCard["faces"]>[number] = { name: f.printed_name ?? f.name };
      if (f.printed_type_line) face.typeLine = f.printed_type_line;
      if (f.printed_text) face.oracleText = f.printed_text;
      const faceImage = toImages(f.image_uris ?? raw.image_uris);
      if (faceImage) face.image = faceImage;
      return face;
    });
  }
  return localized;
}

/**
 * Ajoute une traduction aux données d'une carte, pour l'affichage seulement :
 * les champs anglais restent intacts (ils servent aux règles, comme « Land »).
 */
export function applyLocalization(card: CardData, localized: LocalizedCard | null | undefined): CardData {
  return localized ? { ...card, localized } : card;
}

function toImages(images: ScryfallImages | undefined): CardImages | undefined {
  if (!images) return undefined;
  const result: CardImages = { small: images.small, normal: images.normal, large: images.large };
  if (images.art_crop) result.artCrop = images.art_crop;
  return result;
}
