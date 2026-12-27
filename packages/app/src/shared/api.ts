import type {
  AccountDeck,
  AccountDeckInfo,
  AppVersion,
  BotLevel,
  GameAction,
  GameState,
  PlayerId,
  CardData,
  CardSearchPage,
  CarteCollection,
  CatalogueBoutique,
  EtatCampagne,
  LigneClassement,
  ResultatAchat,
  CardSearchRequest,
  CentralConnection,
  CentralDiscordAuth,
  CentralDiscordGroup,
  CentralJoinResult,
  DeckSyncResult,
  DeckEntry,
  DeckIssue,
  GameHistoryEntry,
  GameLogFile,
  GameSummary,
  LocalizedCard,
  CreatedTable,
  OnlineMembers,
  OnlineTables as OnlineTableList,
  ResolvedDeck,
  ShareDeckInput,
  SharedDeck,
  SyncLocalDeck,
  SyncLocalDeletion,
  BugReportResult,
} from "@magic-trims/core";

export interface HostInfo {
  port: number;
  hostKey: string;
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
  /** Lien du deck sur le site (Archidekt, deckstats) : gardé pour la synchronisation. */
  sourceUrl?: string;
  /** Liste lue sur le site (import par lien), avec les catégories du joueur. */
  text?: string;
}

export type CardToLocalize = Pick<CardData, "id" | "oracleId" | "set" | "collectorNumber">;

/** Réponse d'un appel au serveur central : jamais d'exception, pour afficher un message clair. */
export type CentralResult<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

/** Serveur central facultatif (partage de decks). Les appels passent par le processus principal. */
export interface CentralApi {
  /** Ouvre la page de connexion Discord dans le navigateur (seule façon de rejoindre un groupe). */
  discordStart(url: string): Promise<CentralResult<CentralDiscordAuth>>;
  /** Où en est la connexion Discord (à interroger toutes les 2 s environ). */
  discordPoll(url: string, auth: CentralDiscordAuth): Promise<CentralResult<{ status: "pending" } | { status: "ready"; name: string; username?: string; groups: CentralDiscordGroup[] }>>;
  /** Termine la connexion : rejoint le groupe du serveur Discord avec ce compte. */
  discordJoin(url: string, auth: CentralDiscordAuth, groupId: string, name: string): Promise<CentralResult<CentralJoinResult & { url: string }>>;
  /** Synchronise les decks importés privés du compte ; renvoie ce qu'il faut écrire ou supprimer ici. */
  syncMyDecks(
    conn: CentralConnection,
    local: { decks: SyncLocalDeck[]; deletions: SyncLocalDeletion[] },
  ): Promise<CentralResult<DeckSyncResult>>;
  listDecks(conn: CentralConnection): Promise<CentralResult<SharedDeck[]>>;
  /** Decks de Campagne du compte (sans contenu, suppressions comprises). */
  campagneListDecks(conn: CentralConnection): Promise<CentralResult<AccountDeckInfo[]>>;
  campagneGetDeck(conn: CentralConnection, id: string): Promise<CentralResult<AccountDeck>>;
  /** Enregistre un deck de Campagne ; le serveur refuse une carte absente de la collection (message clair dans `error`). */
  campagnePutDeck(conn: CentralConnection, deck: ShareDeckInput & { updatedAt: number }): Promise<CentralResult<{ applied: boolean; updatedAt: number }>>;
  campagneDeleteDeck(conn: CentralConnection, id: string, updatedAt: number): Promise<CentralResult<{ applied: boolean; updatedAt: number }>>;
  shareDeck(conn: CentralConnection, deck: ShareDeckInput): Promise<CentralResult<SharedDeck>>;
  unshareDeck(conn: CentralConnection, id: string): Promise<CentralResult<void>>;
  /**
   * Récupère les traductions du serveur modifiées depuis la dernière fois (gardées sur ce PC comme celles de Scryfall).
   * Renvoie le nombre de cartes reçues, ce qu'il reste à traduire côté serveur, et (200 au plus) les traductions reçues, que l'interface applique tout de suite à ce qu'elle a déjà en mémoire.
   */
  syncTranslations(conn: CentralConnection, lang: string): Promise<CentralResult<{ received: number; pending: number; updated?: Record<string, LocalizedCard | null> }>>;
  /** Envoie au serveur les traductions trouvées (il garde ce qui lui manque ; au plus 50 cartes par appel). */
  uploadTranslations(conn: CentralConnection, lang: string, cards: Record<string, LocalizedCard | null>): Promise<CentralResult<void>>;
  /** Historique des parties du groupe (renvoie d'abord les parties restées en attente sur ce PC). */
  listGames(conn: CentralConnection): Promise<CentralResult<GameHistoryEntry[]>>;
  /** Tables du serveur en ligne du groupe (serveur maison) et nombre de tables au plus. */
  listTables(conn: CentralConnection): Promise<CentralResult<OnlineTableList>>;
  /** Signale la présence du membre et rend les membres du groupe avec leur état (serveur maison). */
  heartbeatMembers(conn: CentralConnection, active: boolean): Promise<CentralResult<OnlineMembers>>;
  /** Ouvre la table du membre (ou rend celle qu'il a déjà) ; on y entre ensuite avec `session.joinOnlineTable`. */
  createTable(conn: CentralConnection, campagne?: boolean): Promise<CentralResult<CreatedTable>>;
  /** Avancement de la récupération des traductions du serveur (pages reçues sur le total estimé). */
  onTranslationsProgress(listener: (progress: TranslationsProgress) => void): () => void;
  /** Mode Campagne : pièces et tarifs du joueur. */
  campagneEtat(conn: CentralConnection): Promise<CentralResult<EtatCampagne>>;
  /** Classement Elo du groupe (Campagne). */
  campagneClassement(conn: CentralConnection): Promise<CentralResult<LigneClassement[]>>;
  /** Parties de Campagne du groupe (statut 404 : le serveur n'a pas encore cet historique). */
  campagneHistorique(conn: CentralConnection): Promise<CentralResult<GameHistoryEntry[]>>;
  campagneCollection(conn: CentralConnection): Promise<CentralResult<CarteCollection[]>>;
  campagneBoutique(conn: CentralConnection): Promise<CentralResult<CatalogueBoutique>>;
  /** Les achats portent un `opId` choisi par l'appli : le renvoyer après une coupure ne débite jamais deux fois. */
  campagneDepart(conn: CentralConnection, opId: string, preconId: string): Promise<CentralResult<ResultatAchat>>;
  campagneAcheterBooster(conn: CentralConnection, opId: string, edition?: string): Promise<CentralResult<ResultatAchat>>;
  campagneAcheterCarte(conn: CentralConnection, opId: string, nom: string, edition: string, numero: string): Promise<CentralResult<ResultatAchat>>;
  campagneAcheterPrecon(conn: CentralConnection, opId: string, preconId: string): Promise<CentralResult<ResultatAchat>>;
  /** Journal complet d'une partie de l'historique (pour la revoir). */
  gameLog(conn: CentralConnection, id: string): Promise<CentralResult<GameLogFile>>;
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
  | { state: "available"; version: string; server?: boolean; url?: string }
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

/** Bouton « Signaler un bug ». */
export interface BugApi {
  /** Capture la fenêtre (gardée par le processus principal) ; renvoie une miniature à afficher (`null` : impossible). */
  capture(): Promise<string | null>;
  /**
   * Envoie le rapport au serveur du groupe (forum Discord des bugs), avec la capture si `withCapture` et, en solo,
   * le journal complet de la partie hébergée par l'appli. `rapport` : un `BugReportInput`, revérifié côté principal.
   */
  send(conn: CentralConnection, rapport: unknown, withCapture: boolean): Promise<CentralResult<BugReportResult>>;
  /** Sans serveur : écrit le rapport (et la capture, le journal) dans un dossier de ce PC et l'ouvre ; renvoie le dossier. */
  save(rapport: unknown, withCapture: boolean): Promise<string | null>;
}

/** Une partie contre des bots gardée sur ce PC (dossier des journaux). */
export interface LocalReplay {
  file: string;
  summary: GameSummary;
  /** Faux : partie interrompue (fermeture de l'appli). */
  finished: boolean;
  /** Le journal a l'état de départ : la partie peut être revue. */
  canReplay: boolean;
}

/** Revoir une partie. */
export interface ReplayApi {
  /** Les parties contre des bots gardées sur ce PC, les plus récentes d'abord (30 au plus). */
  listLocal(): Promise<LocalReplay[]>;
  /** Journal d'une partie de `listLocal` (`null` : nom refusé). */
  readLocal(file: string): Promise<GameLogFile | null>;
  /** Demande un fichier de journal (.json) et le lit (`null` : annulé). */
  openFile(): Promise<GameLogFile | null>;
}

/** Ce que le processus principal d'Electron offre à l'interface (via le preload). */
export interface MagicApi {
  bug: BugApi;
  replay: ReplayApi;
  /** Lance la partie solo contre des bots (serveur local de l'appli, sur ce PC seulement). */
  startHost(options: { resume: boolean }): Promise<HostInfo>;
  stopHost(): Promise<void>;
  hasSavedGame(): Promise<boolean>;
  importDeck(text: string): Promise<DeckImportResult>;
  /** Scryfall impose une pause (millisecondes) à une recherche que le joueur attend. */
  onScryfallPause(listener: (ms: number) => void): () => void;
  /** Cherche des cartes par nom (jetons, plans, machinations…). */
  searchCards(query: string): Promise<CardData[]>;
  /** Une page de la recherche de l'éditeur de deck (nom cherché aussi dans la langue du joueur). */
  searchCardsPage(request: CardSearchRequest): Promise<CardSearchPage>;
  /** Toutes les impressions d'une édition (code Scryfall), pour le classeur de la Campagne. */
  editionCards(code: string): Promise<CardData[]>;
  /** Toutes les éditions d'une carte, les plus récentes d'abord. */
  cardPrints(oracleId: string): Promise<CardData[]>;
  /** Cherche les cartes imprimées dans une langue (`null` : on garde l'anglais). */
  localizeCards(cards: CardToLocalize[], lang: string): Promise<Record<string, LocalizedCard | null>>;
  /** Garde dans le cache des traductions celles reçues des autres joueurs (au plus 50 cartes par appel). */
  storeLocalizedCards(lang: string, cards: Record<string, LocalizedCard | null>): Promise<void>;
  /**
   * Cartes de lignes de deck (« 1 Sol Ring (c21) 263 »), dans le même ordre
   * (`null` : introuvable). Sert aux commandants des préconstruits.
   */
  resolveCards(lines: string[]): Promise<(CardData | null)[]>;
  /** Écrit `miroir-benchmark.json` dans le dossier de données de l'appli (lu par le benchmark de bots en ligne de commande). */
  writeBenchmarkMirror(contenu: string): Promise<void>;
  /** Chiffrement local (`safeStorage` d'Electron : DPAPI sous Windows) des secrets gardés dans le stockage de l'interface. Renvoie `null` si le chiffrement n'est pas disponible. Asynchrone : l'interface charge les secrets au démarrage (`storage.init`). */
  secrets: {
    encrypt(clair: string): Promise<string | null>;
    /** `rechiffrer` : la clé a changé, il faut réécrire le secret chiffré. `null` : déchiffrement impossible. */
    decrypt(chiffre: string): Promise<{ clair: string; rechiffrer: boolean } | null>;
  };
  /** Musique perso : dossier choisi par le joueur (fichiers audio lus par l'appli, jamais en dehors de ce dossier). */
  musique: {
    /** Dossier retenu et noms des fichiers audio qu'il contient (`null` : aucun dossier). */
    dossier(): Promise<{ chemin: string; fichiers: string[] } | null>;
    /** Ouvre le sélecteur de dossier ; `null` si annulé. */
    choisirDossier(): Promise<{ chemin: string; fichiers: string[] } | null>;
    /** Contenu d'un fichier du dossier retenu (nom simple, sans chemin) ; `null` si introuvable ou refusé. */
    lire(nom: string): Promise<ArrayBuffer | null>;
    oublierDossier(): Promise<void>;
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
