import type { ResolvedDeck } from "./deck/resolve.js";
import { ENGINE_VERSION } from "./engine-version.js";
import type { SharedTranslations, TranslationStats, TranslationsPage } from "./translations.js";
import type { GameHistoryEntry } from "./history.js";
import type { BugReportResult, BugReportUpload } from "./bug-report.js";
import type { CarteCollection, CatalogueBoutique, EtatCampagne, LigneClassement, ResultatAchat } from "./progression/compte.js";

/**
 * Serveur central facultatif : partage de decks entre amis d'un même groupe
 * (groupe = serveur Discord, connexion avec Discord uniquement).
 * Le jeu n'en dépend jamais : s'il est injoignable, seules les fonctions de
 * communauté sont indisponibles.
 */

/** Port du serveur central d'essai local (celui des parties est 47474). */
export const CENTRAL_DEFAULT_PORT = 47475;

/** Serveur Magic Trims proposé par défaut (serveur maison, `docs/serveur-maison.md`). */
export const CENTRAL_DEFAULT_URL = "https://mtg.trimards-island.org";

export interface CentralMember {
  id: string;
  name: string;
}

export interface CentralGroup {
  id: string;
  name: string;
}

/** Ce que l'appli garde pour se reconnecter au serveur central. */
export interface CentralConnection {
  url: string;
  token: string;
}

/** Un appareil connecté au compte (une session par PC). */
export interface CentralDevice {
  id: string;
  label: string;
  createdAt: number;
  lastSeen: number;
}

/** Groupe ouvert à un compte Discord (il est membre du serveur Discord du groupe). */
export interface CentralDiscordGroup {
  id: string;
  name: string;
  /** Surnom du joueur sur le serveur Discord. */
  nick: string | null;
  /** Joueur déjà lié à ce compte Discord dans le groupe. */
  existing: string | null;
}

/** Connexion Discord en cours : `state` voyage par le navigateur, `secret` reste dans l'appli. */
export interface CentralDiscordAuth {
  state: string;
  secret: string;
}

export interface CentralJoinResult {
  token: string;
  deviceId?: string;
  member: CentralMember;
  group: CentralGroup;
}

/** Deck partagé dans le groupe. */
export interface SharedDeck {
  id: string;
  name: string;
  /** Liste d'origine, pour pouvoir la réimporter. */
  text: string;
  deck: ResolvedDeck;
  owner: CentralMember;
  updatedAt: number;
}

/** Deck importé privé, synchronisé entre les appareils d'un même compte. */
export interface AccountDeckInfo {
  id: string;
  name: string;
  updatedAt: number;
  /** Supprimé sur un appareil : la suppression doit se propager. */
  deleted: boolean;
}

export interface AccountDeck extends AccountDeckInfo {
  text: string;
  deck: ResolvedDeck;
}

export interface ShareDeckInput {
  id: string;
  name: string;
  text: string;
  deck: ResolvedDeck;
}

export class CentralError extends Error {
  constructor(
    message: string,
    /** Code HTTP (0 : serveur injoignable). */
    readonly status: number,
  ) {
    super(message);
    this.name = "CentralError";
  }
}

/**
 * Complète une adresse saisie par le joueur. Un nom de domaine passe en
 * https (`mtg.exemple.org` → `https://…`) ; une adresse IP
 * ou `localhost` (serveur d'essai) passe en http sur le port 47475.
 */
export function normalizeCentralUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, "");
  if (!url) throw new CentralError("Adresse du serveur central vide.", 400);
  if (!/^https?:\/\//i.test(url)) {
    const host = url.split(/[/:]/)[0]!;
    const local = host === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    url = `${local ? "http" : "https"}://${url}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new CentralError(`Adresse du serveur central illisible : ${input}`, 400);
  }
  if (!parsed.port && parsed.protocol === "http:") parsed.port = String(CENTRAL_DEFAULT_PORT);
  return parsed.origin;
}

/**
 * Message qui donne la vraie cause d'un échec réseau (délai dépassé, DNS,
 * certificat, connexion refusée, proxy…) au lieu d'un « injoignable » muet.
 */
export function describeNetworkError(err: unknown, url: string, timeoutMs: number): string {
  const suffix = " En attendant, la Partie libre contre des bots fonctionne.";
  const name = err instanceof Error ? err.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return `Serveur du groupe injoignable : pas de réponse en ${Math.round(timeoutMs / 1000)} s.${suffix} (${url})`;
  }
  // Node (undici) met la cause réelle dans `err.cause.code` ; Chromium dans `net::ERR_…` du message.
  const cause = (err as { cause?: { code?: unknown; message?: unknown } } | null)?.cause;
  const code = typeof cause?.code === "string" ? cause.code : undefined;
  const raw = typeof cause?.message === "string" ? cause.message : err instanceof Error ? err.message : String(err);
  const chromium = /net::ERR_[A-Z_]+/.exec(raw)?.[0];
  const detail = code ?? chromium ?? raw;
  const hint =
    code === "ENOTFOUND" || chromium === "net::ERR_NAME_NOT_RESOLVED"
      ? " Le nom de l'adresse est introuvable (DNS)."
      : code === "ECONNREFUSED" || chromium === "net::ERR_CONNECTION_REFUSED"
        ? " Connexion refusée."
        : /CERT|SSL|TLS|ERR_CERT/i.test(detail)
          ? " Problème de certificat ou de chiffrement (antivirus, pare-feu ou proxy d'entreprise ?)."
          : "";
  return `Serveur du groupe injoignable.${hint}${suffix} (${url}, ${detail})`;
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

interface CentralClientOptions {
  url: string;
  token?: string;
  /** Délai maximal d'une requête (15 s par défaut). */
  timeoutMs?: number;
  fetch?: FetchFn;
}

/** Une table de jeu du serveur en ligne (`GET /api/tables`), visible des membres de son groupe. */
export interface OnlineTable {
  /** Identifiant (16 caractères hexadécimaux) : WebSocket `/tables/<id>`. */
  id: string;
  createdAt: number;
  /** Membre qui l'a ouverte (hôte de la table). */
  creatorName: string;
  /** Joueurs assis : nom et connexion. */
  players: { name: string; connected: boolean }[];
  /** Mode de jeu choisi dans le salon. */
  mode: string;
  maxPlayers: number;
  /** Tranche Commander maximale de la table (absente : aucune limite, ou serveur plus ancien). */
  maxBracket?: number;
  started: boolean;
  finished: boolean;
  /** Spectateurs connectés (absent d'un serveur plus ancien). */
  spectators?: number;
  /** Ouverte par ce joueur. */
  mine: boolean;
  /** Ce joueur y a une place (il peut la reprendre même si la partie a commencé). */
  seated: boolean;
  /** Table de la Campagne (absent d'un serveur plus ancien : partie libre). */
  campagne?: boolean;
}

/** État d'un membre du groupe (`GET /api/membres`) : en ligne, absent (appli inactive), en partie ou hors ligne. */
export type MemberPresence = "en-partie" | "en-ligne" | "absent" | "hors-ligne";

export interface OnlineMember {
  name: string;
  /** Ce membre, c'est le joueur qui interroge. */
  me: boolean;
  presence: MemberPresence;
  /** Table où il est assis et connecté (présente pour « en partie », et au salon avant le début) : sert à regarder la partie. */
  table?: { id: string; started: boolean };
}

/** Réponse de `GET /api/membres` (serveur maison seulement). */
export interface OnlineMembers {
  members: OnlineMember[];
}

/** Réponse de `GET /api/tables`. */
export interface OnlineTables {
  /** Tables en même temps au plus sur le serveur. */
  max: number;
  tables: OnlineTable[];
  /** Version du moteur du serveur (absente d'un serveur d'avant le lot 6) : une appli d'une autre version ne joue pas en ligne. */
  engine?: number;
  /** Version exacte du serveur (`0.1.<n>`, même numéro que l'appli ; « dev » en essai) : l'appli propose de s'y aligner. */
  version?: string;
  /** Mise à jour du serveur en attente de la fin des parties : message à afficher, plus de nouvelle table. */
  maintenance?: string | null;
}

/** Table ouverte par `POST /api/tables`. */
export interface CreatedTable {
  id: string;
  /** Chemin du WebSocket de la table. */
  path: string;
  engine: number;
  protocol: number;
  /** Table de Campagne (absent d'un serveur plus ancien). */
  campagne?: boolean;
}

/** Adresse WebSocket d'une table du serveur en ligne (`https://` → `wss://`). */
export function tableSocketUrl(centralUrl: string, tableId: string): string {
  return `${centralUrl.replace(/^http/i, "ws").replace(/\/+$/, "")}/tables/${tableId}`;
}

/** Longueur maximale d'un nom de deck sur le serveur (`central/src/handler.ts`). */
const NOM_DECK_MAX = 60;

/** Nom de deck accepté par le serveur : le titre d'un deck importé (Archidekt, deux commandants) peut être plus long. */
export function nomDeDeckEnvoye(nom: string): string {
  return nom.trim().slice(0, NOM_DECK_MAX).trim() || "Deck sans nom";
}

/** Petit client HTTP du serveur central. Chaque appel échoue vite et proprement s'il est injoignable. */
export class CentralClient {
  readonly url: string;
  private readonly token: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchFn;

  constructor(options: CentralClientOptions) {
    this.url = normalizeCentralUrl(options.url);
    this.token = options.token;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn = options.fetch ?? ((url, init) => fetch(url, init));
  }

  /** Rejoint un groupe après la connexion Discord (`auth`) ; renvoie le jeton de cet appareil à garder. */
  join(groupId: string, name: string, options: { device?: string; auth: CentralDiscordAuth }): Promise<CentralJoinResult> {
    return this.request("POST", "/api/join", {
      groupId,
      name,
      ...(options.device ? { device: options.device } : {}),
      authState: options.auth.state,
      authSecret: options.auth.secret,
    });
  }

  /** Vérifie qu'il s'agit d'un serveur Magic Trims. */
  info(): Promise<{ service: string; version: number }> {
    return this.request("GET", "/api");
  }

  /** Démarre une connexion Discord : ouvrir `url` dans le navigateur, puis interroger `authPoll`. */
  authStart(): Promise<CentralDiscordAuth & { url: string }> {
    return this.request("POST", "/api/auth/start", {});
  }

  authPoll(auth: CentralDiscordAuth): Promise<{ status: "pending" } | { status: "ready"; name: string; username?: string; groups: CentralDiscordGroup[] }> {
    return this.request("POST", "/api/auth/poll", auth);
  }

  me(): Promise<{ member: CentralMember; group: CentralGroup; deviceId: string }> {
    return this.request("GET", "/api/me");
  }

  listDevices(): Promise<(CentralDevice & { current: boolean })[]> {
    return this.request<{ devices: (CentralDevice & { current: boolean })[] }>("GET", "/api/devices").then((r) => r.devices);
  }

  /** Déconnecte un appareil du compte. */
  removeDevice(id: string): Promise<void> {
    return this.request("DELETE", `/api/devices/${encodeURIComponent(id)}`);
  }

  listDecks(): Promise<SharedDeck[]> {
    return this.request<{ decks: SharedDeck[] }>("GET", "/api/decks").then((r) => r.decks);
  }

  /** Decks importés privés du compte (sans leur contenu), suppressions comprises. */
  listMyDecks(): Promise<AccountDeckInfo[]> {
    return this.request<{ decks: AccountDeckInfo[] }>("GET", "/api/my-decks").then((r) => r.decks);
  }

  getMyDeck(id: string): Promise<AccountDeck> {
    return this.request("GET", `/api/my-decks/${encodeURIComponent(id)}`, undefined, 30_000);
  }

  /** Envoie un deck privé ; `applied` est faux si le serveur en avait une version plus récente. */
  putMyDeck(deck: ShareDeckInput & { updatedAt: number }): Promise<{ applied: boolean; updatedAt: number }> {
    return this.request("PUT", `/api/my-decks/${encodeURIComponent(deck.id)}`, { ...deck, name: nomDeDeckEnvoye(deck.name) }, 30_000);
  }

  /** Propage la suppression d'un deck privé (la plus récente des deux dates gagne). */
  deleteMyDeck(id: string, updatedAt: number): Promise<{ applied: boolean; updatedAt: number }> {
    return this.request("DELETE", `/api/my-decks/${encodeURIComponent(id)}?updatedAt=${Math.round(updatedAt)}`);
  }

  /** Decks de Campagne du compte (sans leur contenu), suppressions comprises. */
  listCampagneDecks(): Promise<AccountDeckInfo[]> {
    return this.request<{ decks: AccountDeckInfo[] }>("GET", "/api/campagne/decks").then((r) => r.decks);
  }

  getCampagneDeck(id: string): Promise<AccountDeck> {
    return this.request("GET", `/api/campagne/decks/${encodeURIComponent(id)}`, undefined, 30_000);
  }

  /** Enregistre un deck de Campagne ; refusé (422) si une carte n'est pas dans la collection. */
  putCampagneDeck(deck: ShareDeckInput & { updatedAt: number }): Promise<{ applied: boolean; updatedAt: number }> {
    return this.request("PUT", `/api/campagne/decks/${encodeURIComponent(deck.id)}`, { ...deck, name: nomDeDeckEnvoye(deck.name) }, 30_000);
  }

  deleteCampagneDeck(id: string, updatedAt: number): Promise<{ applied: boolean; updatedAt: number }> {
    return this.request("DELETE", `/api/campagne/decks/${encodeURIComponent(id)}?updatedAt=${Math.round(updatedAt)}`);
  }

  /** Partage un deck (ou met à jour un deck déjà partagé par ce joueur). */
  shareDeck(deck: ShareDeckInput): Promise<SharedDeck> {
    return this.request("PUT", `/api/decks/${encodeURIComponent(deck.id)}`, {
      name: nomDeDeckEnvoye(deck.name),
      text: deck.text,
      deck: deck.deck,
    });
  }

  unshareDeck(id: string): Promise<void> {
    return this.request("DELETE", `/api/decks/${encodeURIComponent(id)}`);
  }

  /** Bouton « Signaler un bug » : le serveur ouvre un post dans le forum Discord des bugs. */
  reportBug(upload: BugReportUpload): Promise<BugReportResult> {
    return this.request("POST", "/api/bug-reports", upload, 60_000);
  }

  listGames(): Promise<GameHistoryEntry[]> {
    return this.request<{ games: GameHistoryEntry[] }>("GET", "/api/games").then((r) => r.games);
  }

  /** Journal d'une partie : JSON compressé en gzip, puis en base64. */
  gameLog(id: string): Promise<string> {
    return this.request<{ log: string }>("GET", `/api/games/${encodeURIComponent(id)}/log`, undefined, 60_000).then(
      (r) => r.log,
    );
  }

  /** Tables du serveur en ligne (serveur maison seulement) ouvertes par le groupe, et nombre de tables au plus. */
  listTables(): Promise<OnlineTables> {
    return this.request("GET", "/api/tables");
  }

  /**
   * Signale que ce membre est là (`active` : l'appli a servi récemment, sinon « absent ») et rend la liste des
   * membres du groupe avec leur état. À appeler toutes les 20 s environ ; serveur maison seulement (404 sinon).
   */
  heartbeatMembers(active: boolean): Promise<OnlineMembers> {
    return this.request("POST", "/api/membres", { active });
  }

  /** Ouvre une table sur le serveur en ligne ; on y entre ensuite avec `tableSocketUrl` et le jeton du groupe. */
  createTable(campagne = false): Promise<CreatedTable> {
    // La version du moteur : le serveur refuse une appli qui ne joue pas les mêmes règles que lui.
    return this.request("POST", "/api/tables", { engine: ENGINE_VERSION, ...(campagne ? { campagne: true } : {}) });
  }

  /** Traductions du serveur modifiées depuis `since` (0 = toutes) : une page à la fois, `more` dit s'il en reste. */
  getTranslations(lang: string, since: number): Promise<TranslationsPage> {
    return this.request("GET", `/api/translations?lang=${encodeURIComponent(lang)}&depuis=${Math.round(since)}`, undefined, 30_000);
  }

  /** Cartes à traduire connues du serveur et avancement de sa recherche (pour l'écran de chargement). */
  translationStats(lang: string): Promise<TranslationStats> {
    return this.request("GET", `/api/translations/etat?lang=${encodeURIComponent(lang)}`);
  }

  /** Envoie au serveur des traductions trouvées (50 cartes au plus) ; il garde ce qui lui manque. */
  putTranslations(lang: string, cards: SharedTranslations): Promise<{ saved: number }> {
    return this.request("PUT", "/api/translations", { lang, cards }, 30_000);
  }

  // ───────────── mode Campagne (le serveur fait tous les calculs et choisit tous les tirages) ─────────────

  /** Pièces, préconstruit de départ, tarifs. */
  campagneEtat(): Promise<EtatCampagne> {
    return this.request("GET", "/api/campagne");
  }

  /** Toute la collection du joueur : une ligne par carte précise (édition, numéro). */
  campagneCollection(): Promise<CarteCollection[]> {
    return this.request<{ cartes: CarteCollection[] }>("GET", "/api/campagne/collection", undefined, 30_000).then((r) => r.cartes);
  }

  /** Classement Elo du groupe (joueurs ayant joué au moins une partie Campagne, plus le joueur). */
  campagneClassement(): Promise<LigneClassement[]> {
    return this.request<{ joueurs: LigneClassement[] }>("GET", "/api/campagne/classement").then((r) => r.joueurs);
  }

  /** Parties de Campagne du groupe (bots compris), avec les pièces gagnées. 404 : serveur à mettre à jour. */
  campagneHistorique(): Promise<GameHistoryEntry[]> {
    return this.request<{ games: GameHistoryEntry[] }>("GET", "/api/campagne/historique").then((r) => r.games);
  }

  campagneBoutique(): Promise<CatalogueBoutique> {
    return this.request("GET", "/api/campagne/boutique");
  }

  /** `opId` : identifiant de la demande, choisi par l'appli ; le renvoyer après une coupure rend le même résultat sans rien débiter de plus. */
  campagneDepart(opId: string, preconId: string): Promise<ResultatAchat> {
    return this.request("POST", "/api/campagne/depart", { opId, preconId }, 30_000);
  }

  /** Booster d'une édition choisie, ou tiré au hasard par le serveur si `edition` est absente. */
  campagneAcheterBooster(opId: string, edition?: string): Promise<ResultatAchat> {
    return this.request("POST", "/api/campagne/boutique/booster", { opId, ...(edition ? { edition } : {}) }, 30_000);
  }

  campagneAcheterCarte(opId: string, nom: string, edition: string, numero: string): Promise<ResultatAchat> {
    return this.request("POST", "/api/campagne/boutique/carte", { opId, nom, edition, numero }, 30_000);
  }

  campagneAcheterPrecon(opId: string, preconId: string): Promise<ResultatAchat> {
    return this.request("POST", "/api/campagne/boutique/precon", { opId, preconId }, 30_000);
  }

  private async request<T>(method: string, path: string, body?: unknown, timeoutMs = this.timeoutMs): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let res: Response;
    try {
      res = await this.fetchFn(this.url + path, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new CentralError(describeNetworkError(err, this.url, timeoutMs), 0);
    }
    if (res.status === 204) return undefined as T;
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      // Réponse vide ou qui ne vient pas d'un serveur Magic Trims.
    }
    if (!res.ok) {
      const message =
        data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
          ? (data as { error: string }).error
          : `Le serveur central a répondu ${res.status}.`;
      throw new CentralError(message, res.status);
    }
    return data as T;
  }
}
