import type {
  AppVersion,
  BotLevel,
  GameAction,
  GameState,
  PlayerId,
  CardData,
  CentralConnection,
  CentralDevice,
  CentralDiscordAuth,
  CentralDiscordGroup,
  CentralJoinResult,
  DeckSyncResult,
  DeckEntry,
  DeckIssue,
  GameHistoryEntry,
  LocalizedCard,
  CreatedTable,
  OnlineTables as OnlineTableList,
  OpenRoom,
  OpenRoomInput,
  ResolvedDeck,
  ShareDeckInput,
  SharedDeck,
  SyncLocalDeck,
  SyncLocalDeletion,
} from "@magic-trims/core";

export interface HostInfo {
  port: number;
  hostKey: string;
  addresses: { ip: string; kind: string; code: string }[];
  upnp: { ok: boolean; publicIp?: string; reason?: string };
}

export interface DeckImportResult {
  deck: ResolvedDeck;
  /** Cartes introuvables sur Scryfall. */
  unresolved: DeckEntry[];
  /** Lignes illisibles. */
  parseErrors: { line: number; text: string }[];
  issues: DeckIssue[];
  /** Nom du deck sur le site d'origine (import par lien). */
  name?: string;
}

export type CardToLocalize = Pick<CardData, "id" | "oracleId" | "set" | "collectorNumber">;

/** Réponse d'un appel au serveur central : jamais d'exception, pour afficher un message clair. */
export type CentralResult<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

/** Serveur central facultatif (partage de decks). Les appels passent par le processus principal. */
export interface CentralApi {
  /** Ouvre la page de connexion Discord dans le navigateur (seule façon de rejoindre un groupe). */
  discordStart(url: string): Promise<CentralResult<CentralDiscordAuth>>;
  /** Où en est la connexion Discord (à interroger toutes les 2 s environ). */
  discordPoll(url: string, auth: CentralDiscordAuth): Promise<CentralResult<{ status: "pending" } | { status: "ready"; name: string; groups: CentralDiscordGroup[] }>>;
  /** Termine la connexion : rejoint le groupe du serveur Discord avec ce compte. */
  discordJoin(url: string, auth: CentralDiscordAuth, groupId: string, name: string): Promise<CentralResult<CentralJoinResult & { url: string }>>;
  listDevices(conn: CentralConnection): Promise<CentralResult<(CentralDevice & { current: boolean })[]>>;
  removeDevice(conn: CentralConnection, id: string): Promise<CentralResult<void>>;
  /** Synchronise les decks importés privés du compte ; renvoie ce qu'il faut écrire ou supprimer ici. */
  syncMyDecks(
    conn: CentralConnection,
    local: { decks: SyncLocalDeck[]; deletions: SyncLocalDeletion[] },
  ): Promise<CentralResult<DeckSyncResult>>;
  listDecks(conn: CentralConnection): Promise<CentralResult<SharedDeck[]>>;
  shareDeck(conn: CentralConnection, deck: ShareDeckInput): Promise<CentralResult<SharedDeck>>;
  unshareDeck(conn: CentralConnection, id: string): Promise<CentralResult<void>>;
  /** Historique des parties du groupe (renvoie d'abord les parties restées en attente). */
  /**
   * Récupère les traductions du serveur modifiées depuis la dernière fois (gardées sur ce PC comme celles de Scryfall).
   * Renvoie le nombre de cartes reçues, et ce qu'il reste à traduire côté serveur.
   */
  syncTranslations(conn: CentralConnection, lang: string): Promise<CentralResult<{ received: number; pending: number }>>;
  /** Envoie au serveur les traductions trouvées (il garde ce qui lui manque ; au plus 50 cartes par appel). */
  uploadTranslations(conn: CentralConnection, lang: string, cards: Record<string, LocalizedCard | null>): Promise<CentralResult<void>>;
  listGames(conn: CentralConnection): Promise<CentralResult<GameHistoryEntry[]>>;
  /** Déclare (ou renouvelle) la salle d'attente de l'hôte pour la liste « Parties ouvertes » du groupe. */
  openRoom(conn: CentralConnection, room: OpenRoomInput): Promise<CentralResult<{ announced: boolean }>>;
  closeRoom(conn: CentralConnection): Promise<CentralResult<void>>;
  listRooms(conn: CentralConnection): Promise<CentralResult<OpenRoom[]>>;
  /** Tables du serveur en ligne du groupe (serveur maison) et nombre de tables au plus. */
  listTables(conn: CentralConnection): Promise<CentralResult<OnlineTableList>>;
  /** Ouvre la table du membre (ou rend celle qu'il a déjà) ; on y entre ensuite avec `session.joinOnlineTable`. */
  createTable(conn: CentralConnection): Promise<CentralResult<CreatedTable>>;
  /** Avancement de la récupération des traductions du serveur (pages reçues sur le total estimé). */
  onTranslationsProgress(listener: (progress: TranslationsProgress) => void): () => void;
  /** Demande où enregistrer le journal d'une partie puis l'écrit ; renvoie le chemin (`null` : annulé). */
  downloadGameLog(conn: CentralConnection, id: string, fileName: string): Promise<CentralResult<string | null>>;
}

/** Avancement de `syncTranslations` : cartes reçues et total estimé (reçues + restantes annoncées par le serveur). */
export interface TranslationsProgress {
  done: number;
  total: number;
}

/** Où en est la mise à jour de l'appli installée. */
export type UpdateStatus =
  | { state: "idle" }
  | { state: "checking" }
  /** À jour (ou vérification impossible, sans gêner le joueur). */
  | { state: "none" }
  /** Vérification demandée par le joueur qui a échoué (pas d'Internet, GitHub injoignable…). */
  | { state: "checkFailed"; message: string }
  /** `server` : version que fait tourner le serveur du groupe (l'appli s'y aligne, même plus ancienne). */
  | { state: "available"; version: string; server?: boolean }
  | { state: "downloading"; version: string; percent: number; server?: boolean }
  /** Téléchargée : s'installe au clic (ou tout de suite si le joueur l'a demandé). */
  | { state: "ready"; version: string; server?: boolean }
  | { state: "error"; message: string; version?: string }
  /** Appli lancée depuis le code : pas de mise à jour automatique. */
  | { state: "unsupported"; reason: string };

export interface UpdatesApi {
  status(): Promise<UpdateStatus>;
  /** Appelé à chaque changement ; renvoie de quoi se désabonner. */
  onStatus(listener: (status: UpdateStatus) => void): () => void;
  check(): Promise<void>;
  /** Télécharge la nouvelle version, l'installe et relance l'appli. */
  install(): Promise<void>;
  /**
   * Version exacte du serveur du groupe (`0.1.<n>`), ou `null` sans serveur de tables : l'appli propose alors
   * cette version-là (même plus ancienne) au lieu de la dernière publiée, pour jouer en ligne au même niveau.
   */
  follow(version: string | null): Promise<void>;
}

export interface AppInfo extends AppVersion {
  /** Vrai pour l'appli installée (.exe), faux avec `npm run app`. */
  packaged: boolean;
}

/** Ce que le processus principal d'Electron offre à l'interface (via le preload). */
export interface MagicApi {
  /** `central` : connexion au groupe d'amis, pour inscrire la partie dans l'historique. */
  startHost(options: { resume: boolean; central?: CentralConnection | null }): Promise<HostInfo>;
  /** Appelé quand la partie hébergée est terminée (`saved` faux : gardée pour un nouvel essai). */
  onGameReported(listener: (result: { saved: boolean }) => void): () => void;
  stopHost(): Promise<void>;
  hasSavedGame(): Promise<boolean>;
  importDeck(text: string): Promise<DeckImportResult>;
  /** Cherche des cartes par nom (jetons, plans, machinations…). */
  searchCards(query: string): Promise<CardData[]>;
  /** Cherche les cartes imprimées dans une langue (`null` : on garde l'anglais). */
  localizeCards(cards: CardToLocalize[], lang: string): Promise<Record<string, LocalizedCard | null>>;
  /** Garde dans le cache des traductions celles reçues des autres joueurs (au plus 50 cartes par appel). */
  storeLocalizedCards(lang: string, cards: Record<string, LocalizedCard | null>): Promise<void>;
  /**
   * Cartes de lignes de deck (« 1 Sol Ring (c21) 263 »), dans le même ordre
   * (`null` : introuvable). Sert aux commandants des préconstruits.
   */
  resolveCards(lines: string[]): Promise<(CardData | null)[]>;
  /** Écrit `miroir-campagne.json` dans le dossier de données de l'appli (lu par la campagne de bugs en ligne de commande). */
  writeCampaignMirror(contenu: string): Promise<void>;
  /** Chiffrement local (`safeStorage` d'Electron : DPAPI sous Windows) des secrets gardés dans le stockage de l'interface. Renvoie `null` si le chiffrement n'est pas disponible. Asynchrone : l'interface charge les secrets au démarrage (`storage.init`). */
  secrets: {
    encrypt(clair: string): Promise<string | null>;
    /** `rechiffrer` : la clé a changé, il faut réécrire le secret chiffré. `null` : déchiffrement impossible. */
    decrypt(chiffre: string): Promise<{ clair: string; rechiffrer: boolean } | null>;
  };
  /** Ouvre le dossier des journaux de parties contre des bots (analyse des bugs). */
  openBotLogsFolder(): Promise<void>;
  /**
   * Tables en ligne : fait réfléchir un bot que cette appli pilote (threads de l'appli, comme pour une partie
   * hébergée). `state` : la partie vue par le bot, reçue du serveur. Rend son coup, ou `null`.
   */
  thinkBot(state: GameState, botId: PlayerId, level: BotLevel): Promise<GameAction | null>;
  central: CentralApi;
  /** Ouvre la page « nouvelle issue » du dépôt du projet (adresse vérifiée côté principal) dans le navigateur par défaut. */
  openIssuePage(url: string): Promise<void>;
  appInfo(): Promise<AppInfo>;
  updates: UpdatesApi;
}

declare global {
  interface Window {
    magic?: MagicApi;
  }
}
