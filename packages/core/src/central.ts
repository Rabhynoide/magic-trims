import type { ResolvedDeck } from "./deck/resolve.js";
import type { GameHistoryEntry, ReportGameInput } from "./history.js";

/**
 * Serveur central facultatif : partage de decks entre amis d'un même groupe.
 * Le jeu n'en dépend jamais : s'il est injoignable, seules les fonctions de
 * communauté sont indisponibles.
 */

/** Port du serveur central d'essai local (celui des parties est 47474). */
export const CENTRAL_DEFAULT_PORT = 47475;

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
  /** Anciens joueurs (créés avant Discord) à reprendre. */
  claimable: string[];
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
 * https (`magic-trims-central.toto.workers.dev` → `https://…`) ; une adresse IP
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
  const suffix = " Le jeu reste utilisable sans lui.";
  const name = err instanceof Error ? err.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return `Serveur central (${url}) : pas de réponse en ${Math.round(timeoutMs / 1000)} s.${suffix}`;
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
  return `Serveur central (${url}) injoignable : ${detail}.${hint}${suffix}`;
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface CentralClientOptions {
  url: string;
  token?: string;
  /** Délai maximal d'une requête (15 s par défaut : un Worker qui se réveille peut être lent). */
  timeoutMs?: number;
  fetch?: FetchFn;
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

  /** Rejoint un groupe avec son code ; renvoie le jeton à garder. */
  join(target: string | { groupId: string }, name: string, options: { device?: string; auth?: CentralDiscordAuth } = {}): Promise<CentralJoinResult> {
    return this.request("POST", "/api/join", {
      ...(typeof target === "string" ? { code: target } : { groupId: target.groupId }),
      name,
      ...(options.device ? { device: options.device } : {}),
      ...(options.auth ? { authState: options.auth.state, authSecret: options.auth.secret } : {}),
    });
  }

  /** Version du serveur et connexion Discord disponible ou non. */
  info(): Promise<{ service: string; version: number; discord?: boolean }> {
    return this.request("GET", "/api");
  }

  /** Démarre une connexion Discord : ouvrir `url` dans le navigateur, puis interroger `authPoll`. */
  authStart(): Promise<CentralDiscordAuth & { url: string }> {
    return this.request("POST", "/api/auth/start", {});
  }

  authPoll(auth: CentralDiscordAuth): Promise<{ status: "pending" } | { status: "ready"; name: string; groups: CentralDiscordGroup[] }> {
    return this.request("POST", "/api/auth/poll", auth);
  }

  me(): Promise<{ member: CentralMember; group: CentralGroup; deviceId: string | null; discord: boolean }> {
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

  /** Partage un deck (ou met à jour un deck déjà partagé par ce joueur). */
  shareDeck(deck: ShareDeckInput): Promise<SharedDeck> {
    return this.request("PUT", `/api/decks/${encodeURIComponent(deck.id)}`, {
      name: deck.name,
      text: deck.text,
      deck: deck.deck,
    });
  }

  unshareDeck(id: string): Promise<void> {
    return this.request("DELETE", `/api/decks/${encodeURIComponent(id)}`);
  }

  /** Enregistre une partie terminée dans l'historique du groupe (sans effet si elle y est déjà). */
  reportGame(input: ReportGameInput): Promise<GameHistoryEntry> {
    return this.request("PUT", `/api/games/${encodeURIComponent(input.summary.id)}`, input, 60_000);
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
