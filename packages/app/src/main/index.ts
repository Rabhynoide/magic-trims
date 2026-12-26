import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, net, safeStorage, shell } from "electron";
import {
  deckSourceOf,
  CentralClient,
  type CentralDiscordAuth,
  CentralError,
  fetchDeckFromLink,
  createCardVerifier,
  isIssueUrl,
  parseDeckList,
  resolveDeck,
  ScryfallClient,
  validateCommanderDeck,
  cleanTranslations,
  bugLogJson,
  cleanBugReport,
  type BugReportInput,
  type CardData,
  type CardSearchPage,
  type CardSearchRequest,
  SEARCH_ORDERS,
  type CentralConnection,
  type DeckEntry,
  type LocalizedCard,
  type ParsedDeck,
  type ShareDeckInput,
  type SyncLocalDeck,
  type SyncLocalDeletion,
  syncAccountDecks,
  ENGINE_VERSION,
  isBotLevel,
  type GameAction,
  type GameState,
  type GameLogFile,
} from "@magic-trims/core";
import { loadSnapshot, startHostServer, unpackGameLog, type GameReport, type HostServer } from "@magic-trims/host";
import type { AppInfo, CardToLocalize, CentralResult, DeckImportResult, HostInfo, LocalReplay } from "../shared/api.js";
import { createBotPool } from "./bot-pool.js";
import { FileCache, FileCardCache } from "./scryfall-cache.js";
import { setupUpdater } from "./updater.js";

/** Commit du code, inscrit au moment de la construction (voir electron.vite.config.ts). */
declare const __APP_COMMIT__: string;

const userData = app.getPath("userData");
const savePath = join(userData, "partie-en-cours.json");
const cardCache = new FileCardCache(join(userData, "cache-scryfall.json"));
/** Traductions déjà cherchées (`null` : pas imprimée dans cette langue). */
// « -v2 » : les traductions gardées avant #32 pouvaient venir d'une impression sans texte imprimé.
const localizedCache = new FileCache<LocalizedCard | null>(join(userData, "cache-traductions-v2.json"));
const scryfall = new ScryfallClient({ cache: cardCache, userAgent: `MagicTrims/${app.getVersion()}` });

/** Parties terminées pas encore reçues par le serveur central. */
/** Journaux des parties contre des bots : en local seulement, jamais dans l'historique du groupe. */
const botLogsDir = join(userData, "logs-parties-bots");

async function saveBotGameLog(report: GameReport): Promise<void> {
  await mkdir(botLogsDir, { recursive: true });
  const d = new Date(report.summary.endedAt).toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const state = report.log.finished === false ? "interrompue" : "terminee";
  await writeFile(join(botLogsDir, `partie-bots-${d}-${report.summary.id.slice(0, 8)}-${state}.json`), JSON.stringify(report.log, null, 1));
}


let server: HostServer | null = null;
/** Threads de réflexion des bots, créés à la première partie hébergée (voir bot-pool.ts). */
let botPool: ReturnType<typeof createBotPool> | null = null;

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#14161c",
    title: "Magic Trims",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
    },
  });
  // Les liens externes (Scryfall, Moxfield…) s'ouvrent dans le navigateur.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  // La fenêtre ne quitte jamais l'appli : toute navigation vers une autre page est refusée.
  win.webContents.on("will-navigate", (event, url) => {
    const base = process.env.ELECTRON_RENDERER_URL;
    if (base ? url.startsWith(base) : url.startsWith("file://")) return;
    event.preventDefault();
    if (url.startsWith("https://")) void shell.openExternal(url);
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

ipcMain.handle("host:start", async (_e, options: { resume: boolean }): Promise<HostInfo> => {
  if (server) await server.close();
  server = await startHostServer({
    savePath,
    botThinker: (botPool ??= createBotPool()).think,
    // Le texte des cartes des decks est comparé à Scryfall (cache disque de l'appli d'abord).
    cardVerifier: createCardVerifier(scryfall),
    onBotGame: (report: GameReport) => void saveBotGameLog(report).catch((err: unknown) => console.warn("Journal de partie contre des bots :", err)),
    app: { version: app.getVersion(), ...(__APP_COMMIT__ ? { commit: __APP_COMMIT__ } : {}), engine: ENGINE_VERSION },
    ...(options.resume && existsSync(savePath) ? { restore: await loadSnapshot(savePath) } : {}),
  });
  return { port: server.port, hostKey: server.hostKey };
});

// Tables en ligne : l'appli pilote les bots que le serveur lui confie (lot 3 des parties en ligne). Elle ne reçoit
// que la partie vue par le bot (`botStateFor` côté serveur) et réfléchit sur ses threads, comme pour une partie hébergée.
ipcMain.handle("bots:think", async (_e, state: GameState, botId: unknown, level: unknown): Promise<GameAction | null> => {
  if (typeof botId !== "string" || !isBotLevel(level) || !state || typeof state !== "object") return null;
  return (botPool ??= createBotPool()).think(state, botId, level);
});

/** Musique perso : le dossier est gardé côté principal (le renderer n'est pas de confiance) ; seuls ses fichiers audio sont lisibles. */
const MUSIQUE_EXT = /\.(mp3|ogg|wav|m4a|flac|opus)$/i;
const MUSIQUE_MAX_OCTETS = 100_000_000;
const musiqueConfig = join(userData, "musique.json");
async function musiqueChemin(): Promise<string | null> {
  try {
    const c = JSON.parse(await readFile(musiqueConfig, "utf8")) as { chemin?: unknown };
    return typeof c.chemin === "string" && c.chemin ? c.chemin : null;
  } catch {
    return null;
  }
}
async function musiqueFichiers(chemin: string): Promise<{ chemin: string; fichiers: string[] } | null> {
  try {
    const noms = (await readdir(chemin, { withFileTypes: true })).filter((d) => d.isFile() && MUSIQUE_EXT.test(d.name)).map((d) => d.name);
    return { chemin, fichiers: noms.sort((a, b) => a.localeCompare(b)) };
  } catch {
    return null;
  }
}
ipcMain.handle("musique:dossier", async () => {
  const chemin = await musiqueChemin();
  return chemin ? musiqueFichiers(chemin) : null;
});
ipcMain.handle("musique:choisirDossier", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const options = { title: "Dossier de musique", properties: ["openDirectory" as const] };
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const chemin = r.filePaths[0];
  if (r.canceled || !chemin) return null;
  await writeFile(musiqueConfig, JSON.stringify({ chemin }));
  return musiqueFichiers(chemin);
});
ipcMain.handle("musique:oublier", async () => {
  await writeFile(musiqueConfig, "{}");
});
ipcMain.handle("musique:lire", async (_e, nom: unknown) => {
  const chemin = await musiqueChemin();
  // Nom simple seulement : ni sous-dossier ni remontée (`..`), extension audio, taille bornée.
  if (!chemin || typeof nom !== "string" || nom !== basename(nom) || !MUSIQUE_EXT.test(nom)) return null;
  try {
    const fichier = join(chemin, nom);
    if ((await stat(fichier)).size > MUSIQUE_MAX_OCTETS) return null;
    const octets = await readFile(fichier);
    return octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength);
  } catch {
    return null;
  }
});

ipcMain.handle("logs:openBotFolder", async () => {
  await mkdir(botLogsDir, { recursive: true });
  await shell.openPath(botLogsDir);
});

// Revoir une partie : journaux des parties contre des bots gardés sur ce PC, ou fichier de journal choisi par le joueur.
const BOT_LOG_NAME = /^partie-bots-[\w-]+\.json$/;
/** Journaux listés au plus (les plus récents), pour ne pas lire des centaines de fichiers. */
const MAX_LOCAL_REPLAYS = 30;

ipcMain.handle("replay:listLocal", async (): Promise<LocalReplay[]> => {
  if (!existsSync(botLogsDir)) return [];
  const files = (await readdir(botLogsDir)).filter((f) => BOT_LOG_NAME.test(f)).sort().reverse().slice(0, MAX_LOCAL_REPLAYS);
  const list: LocalReplay[] = [];
  for (const file of files) {
    try {
      const log = JSON.parse(await readFile(join(botLogsDir, file), "utf8")) as GameLogFile;
      if (log?.format !== 1 || !log.summary) continue;
      list.push({ file, summary: log.summary, finished: log.finished !== false, canReplay: !!log.start });
    } catch {
      // Un journal illisible est simplement ignoré.
    }
  }
  return list;
});

ipcMain.handle("replay:readLocal", async (_e, file: unknown): Promise<GameLogFile | null> => {
  if (typeof file !== "string" || !BOT_LOG_NAME.test(file) || basename(file) !== file) return null;
  return JSON.parse(await readFile(join(botLogsDir, file), "utf8")) as GameLogFile;
});

ipcMain.handle("replay:openFile", async (e): Promise<GameLogFile | null> => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const options = {
    title: "Revoir une partie",
    defaultPath: existsSync(botLogsDir) ? botLogsDir : app.getPath("downloads"),
    filters: [{ name: "Journal de partie", extensions: ["json"] }],
    properties: ["openFile" as const],
  };
  const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  if (canceled || !filePaths[0]) return null;
  return JSON.parse(await readFile(filePaths[0], "utf8")) as GameLogFile;
});

/** Copie lisible hors de l'appli (decks importés + connexion au groupe) pour `scripts/bots/benchmark.mts` : le stockage de l'interface (localStorage) n'est pas lisible par un script. */
ipcMain.handle("benchmark:miroir", async (_e, contenu: string) => {
  if (typeof contenu !== "string" || contenu.length > 200_000_000) return;
  await writeFile(join(userData, "miroir-benchmark.json"), contenu, { mode: 0o600 });
});

/** Chiffrement des secrets du stockage de l'interface (jeton du serveur central) par `safeStorage` : DPAPI sous Windows, clé liée à la session de l'utilisateur. Versions asynchrones (les synchrones sont obsolètes) ; le format est le même, les jetons déjà chiffrés restent lisibles. */
ipcMain.handle("secrets:encrypt", async (_e, clair: unknown) => {
  try {
    if (typeof clair !== "string" || !(await safeStorage.isAsyncEncryptionAvailable())) return null;
    return (await safeStorage.encryptStringAsync(clair)).toString("base64");
  } catch {
    return null;
  }
});
ipcMain.handle("secrets:decrypt", async (_e, chiffre: unknown) => {
  try {
    if (typeof chiffre !== "string") return null;
    const r = await safeStorage.decryptStringAsync(Buffer.from(chiffre, "base64"));
    return { clair: r.result, rechiffrer: r.shouldReEncrypt };
  } catch {
    return null;
  }
});

ipcMain.handle("host:stop", async () => {
  await server?.close();
  server = null;
  await botPool?.close();
  botPool = null;
});

ipcMain.handle("host:hasSavedGame", async () => {
  if (!existsSync(savePath)) return false;
  try {
    return (await loadSnapshot(savePath)).game !== null;
  } catch {
    return false;
  }
});

ipcMain.handle("deck:import", async (_e, text: string): Promise<DeckImportResult> => {
  // Un lien de deck (Archidekt, deckstats) : on va chercher la liste directement.
  const source = deckSourceOf(text);
  let name: string | undefined;
  if (source) {
    const fetched = await fetchDeckFromLink(source);
    name = fetched.name || undefined;
    text = fetched.text;
  }
  const parsed = parseDeckList(text);
  const { deck, unresolved } = await resolveDeck(parsed, scryfall);
  await cardCache.flush();
  return {
    deck,
    unresolved,
    parseErrors: parsed.errors,
    issues: validateCommanderDeck(deck),
    ...(name ? { name } : {}),
    ...(source ? { sourceUrl: source.url, text } : {}),
  };
});

ipcMain.handle("cards:search", async (_e, query: string) => {
  return scryfall.search(query);
});

/** Dernières pages de recherche de l'éditeur de deck : revenir à une recherche ne redemande rien à Scryfall. */
const searchPages = new Map<string, CardSearchPage>();
async function cachedSearch(request: Parameters<typeof scryfall.searchPage>[0]): Promise<CardSearchPage> {
  const key = JSON.stringify(request);
  const known = searchPages.get(key);
  if (known) return known;
  const page = await scryfall.searchPage(request);
  searchPages.set(key, page);
  if (searchPages.size > 60) searchPages.delete(searchPages.keys().next().value!);
  return page;
}

ipcMain.handle("cards:searchPage", (_e, request: Partial<CardSearchRequest> | null): Promise<CardSearchPage> => {
  const { query, order, page, lang } = request ?? {};
  if (typeof query !== "string" || !query.trim() || query.length > 1000) throw new Error("Recherche illisible.");
  if (!SEARCH_ORDERS.some((o) => o.id === order)) throw new Error("Tri inconnu.");
  if (!Number.isInteger(page) || page! < 1 || page! > 500) throw new Error("Page inconnue.");
  return cachedSearch({ query, order: order!, page: page!, ...(typeof lang === "string" && /^[a-z]{2,3}$/.test(lang) ? { lang } : {}) });
});

/** Toutes les impressions d'une édition (classeur de la Campagne) : au plus 8 pages de 175 cartes, gardées en cache. */
ipcMain.handle("cards:edition", async (_e, code: unknown): Promise<CardData[]> => {
  if (typeof code !== "string" || !/^[a-z0-9]{2,6}$/i.test(code)) return [];
  const cards: CardData[] = [];
  for (let page = 1; page <= 8; page++) {
    const r = await cachedSearch({ query: `e:${code} include:extras`, order: "released", page, unique: "prints" });
    cards.push(...r.cards);
    if (!r.more) break;
  }
  return cards;
});

ipcMain.handle("cards:prints", async (_e, oracleId: unknown): Promise<CardData[]> => {
  if (typeof oracleId !== "string" || !/^[0-9a-f-]{36}$/i.test(oracleId)) return [];
  const cards: CardData[] = [];
  // Quatre pages au plus (700 éditions) : seuls les terrains de base en ont davantage.
  for (let page = 1; page <= 4; page++) {
    const r = await cachedSearch({ query: `oracleid:${oracleId}`, order: "released", page, unique: "prints" });
    cards.push(...r.cards);
    if (!r.more) break;
  }
  return cards;
});

ipcMain.handle("cards:resolve", async (_e, lines: string[]): Promise<(CardData | null)[]> => {
  const entries = lines.map((l) => parseDeckList(l).mainboard[0]);
  const deck = (list: DeckEntry[]): ParsedDeck => ({ commanders: list, mainboard: [], other: [], errors: [] });
  // Une requête groupée remplit le cache, puis chaque ligne est relue depuis le cache.
  await resolveDeck(deck(entries.filter((e) => e !== undefined)), scryfall);
  const result: (CardData | null)[] = [];
  for (const e of entries) {
    result.push(e ? ((await resolveDeck(deck([e]), scryfall)).deck.commanders[0] ?? null) : null);
  }
  await cardCache.flush();
  return result;
});

/** Une seule localisation à la fois : les appels de l'interface se suivent au lieu de se chevaucher. */
let localizeQueue: Promise<unknown> = Promise.resolve();

ipcMain.handle("cards:localize", (_e, cards: CardToLocalize[], lang: string) => {
  const run = localizeQueue.then(() => localizeCards(cards, lang));
  localizeQueue = run.catch(() => undefined);
  return run;
});

/** Traductions reçues des autres joueurs de la partie : gardées dans le cache comme si elles venaient de Scryfall. */
ipcMain.handle("cards:storeLocalized", async (_e, lang: unknown, cards: unknown) => {
  const clean = cleanTranslations(lang, cards);
  if (!clean) return;
  for (const [id, value] of Object.entries(clean.cards)) {
    const key = `${clean.lang}:${id}`;
    // Une traduction connue n'est jamais remplacée par « pas de traduction ».
    if (value === null && (await localizedCache.get(key))) continue;
    await localizedCache.set(key, value);
  }
});

async function localizeCards(cards: CardToLocalize[], lang: string): Promise<Record<string, LocalizedCard | null>> {
  {
    const result: Record<string, LocalizedCard | null> = {};
    const missing: CardToLocalize[] = [];
    for (const card of cards) {
      const cached = await localizedCache.get(`${lang}:${card.id}`);
      if (cached !== undefined) result[card.id] = cached;
      else missing.push(card);
    }
    // Par petits lots : un échec (Scryfall limité ou injoignable) ne fait pas perdre les lots déjà traduits.
    // Les cartes d'un lot en échec sont absentes du résultat (et non « null » = pas de traduction) :
    // l'interface les redemandera au lieu de les laisser en anglais.
    let failure: unknown;
    for (let i = 0; i < missing.length; i += 15) {
      const batch = missing.slice(i, i + 15);
      try {
        const found = await scryfall.localize(batch, lang);
        for (const card of batch) {
          const value = found.get(card.id) ?? null;
          result[card.id] = value;
          await localizedCache.set(`${lang}:${card.id}`, value);
        }
      } catch (err) {
        failure = err;
        break;
      }
    }
    if (failure !== undefined && Object.keys(result).length === 0) throw failure;
    return result;
  }
}

/**
 * Serveur central facultatif. Les erreurs (serveur injoignable, code faux…)
 * reviennent comme valeur, pour que l'interface affiche un message clair ;
 * rien d'autre dans l'appli n'en dépend.
 */
async function central<T>(run: () => Promise<T>): Promise<CentralResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (err) {
    if (err instanceof CentralError) return { ok: false, error: err.message, status: err.status };
    return { ok: false, error: err instanceof Error ? err.message : String(err), status: 0 };
  }
}
// `net.fetch` (pile réseau de Chromium) suit le proxy et les certificats de Windows ; le `fetch` de Node, non.
const centralFetch = (url: string, init: RequestInit) => net.fetch(url, init);
const centralClient = (conn: CentralConnection) =>
  new CentralClient({ url: conn.url, token: conn.token, fetch: centralFetch });

/** Nom de ce PC dans la liste « Mes appareils » du compte. */
const deviceLabel = () => hostname().slice(0, 60) || "Appareil";

ipcMain.handle("central:discordStart", (_e, url: string) =>
  central(async () => {
    const client = new CentralClient({ url, fetch: centralFetch });
    const { url: authorizeUrl, ...auth } = await client.authStart();
    await shell.openExternal(authorizeUrl);
    return auth;
  }),
);
ipcMain.handle("central:discordPoll", (_e, url: string, auth: CentralDiscordAuth) =>
  central(() => new CentralClient({ url, fetch: centralFetch }).authPoll(auth)),
);
ipcMain.handle("central:discordJoin", (_e, url: string, auth: CentralDiscordAuth, groupId: string, name: string) =>
  central(async () => {
    const client = new CentralClient({ url, fetch: centralFetch });
    return { ...(await client.join(groupId, name, { device: deviceLabel(), auth })), url: client.url };
  }),
);
ipcMain.handle(
  "central:syncMyDecks",
  (_e, conn: CentralConnection, local: { decks: SyncLocalDeck[]; deletions: SyncLocalDeletion[] }) =>
    central(() => syncAccountDecks(centralClient(conn), local)),
);
ipcMain.handle("central:listDecks", (_e, conn: CentralConnection) => central(() => centralClient(conn).listDecks()));
ipcMain.handle("central:campagneListDecks", (_e, conn: CentralConnection) => central(() => centralClient(conn).listCampagneDecks()));
ipcMain.handle("central:campagneGetDeck", (_e, conn: CentralConnection, id: string) => central(() => centralClient(conn).getCampagneDeck(id)));
ipcMain.handle("central:campagnePutDeck", (_e, conn: CentralConnection, deck: ShareDeckInput & { updatedAt: number }) =>
  central(() => centralClient(conn).putCampagneDeck(deck)),
);
ipcMain.handle("central:campagneDeleteDeck", (_e, conn: CentralConnection, id: string, updatedAt: number) =>
  central(() => centralClient(conn).deleteCampagneDeck(id, updatedAt)),
);
ipcMain.handle("central:shareDeck", (_e, conn: CentralConnection, deck: ShareDeckInput) =>
  central(() => centralClient(conn).shareDeck(deck)),
);
ipcMain.handle("central:unshareDeck", (_e, conn: CentralConnection, id: string) =>
  central(() => centralClient(conn).unshareDeck(id)),
);

/** Dernière date de traduction reçue du serveur, par serveur et par langue (on ne redemande que les changements). */
const translationsSince = new FileCache<number>(join(userData, "traductions-serveur.json"));

ipcMain.handle("central:syncTranslations", (e, conn: CentralConnection, lang: string) =>
  central(async () => {
    const client = centralClient(conn);
    const key = `${client.url}|${lang}`;
    let since = (await translationsSince.get(key)) ?? 0;
    let received = 0;
    let pending = 0;
    let total = 0;
    const updated: Record<string, LocalizedCard | null> = {};
    // Pages de 500 cartes ; la date n'est gardée qu'une fois la page enregistrée, un arrêt en route reprend au bon endroit.
    for (let page = 0; page < 400; page++) {
      const result = await client.getTranslations(lang, since);
      for (const [id, value] of Object.entries(result.cards)) {
        const cacheKey = `${lang}:${id}`;
        // Le serveur fait foi pour une traduction trouvée ; « pas de traduction » ne remplace jamais une traduction connue.
        if (value === null && (await localizedCache.get(cacheKey))) continue;
        await localizedCache.set(cacheKey, value);
        if (Object.keys(updated).length < 200) updated[id] = value;
      }
      received += Object.keys(result.cards).length;
      pending = result.remaining;
      // Total estimé = ce qui est déjà reçu + ce que le serveur annonce encore (il ne change pas en route, sauf nouveautés).
      total = Math.max(total, received + pending);
      if (!e.sender.isDestroyed()) e.sender.send("central:translationsProgress", { done: received, total });
      since = result.since;
      await localizedCache.flush();
      await translationsSince.set(key, since);
      await translationsSince.flush();
      if (!result.more) break;
    }
    return { received, pending, updated };
  }),
);
ipcMain.handle("central:uploadTranslations", (_e, conn: CentralConnection, lang: string, cards: unknown) =>
  central(async () => {
    // Même contrôle que pour les traductions reçues d'un autre joueur : le serveur le refait de son côté.
    const clean = cleanTranslations(lang, cards);
    if (!clean || Object.keys(clean.cards).length === 0) return;
    await centralClient(conn).putTranslations(clean.lang, clean.cards);
  }),
);

/** Mode Campagne : tout passe par une seule route, avec des paramètres vérifiés ici (le serveur re-vérifie tout). */
ipcMain.handle("central:campagne", (_e, conn: CentralConnection, appel: unknown) =>
  central(async () => {
    const a = (appel ?? {}) as Record<string, unknown>;
    const texte = (k: string, max = 200) => {
      const v = a[k];
      if (typeof v !== "string" || v.length > max) throw new Error("Demande illisible.");
      return v;
    };
    const client = centralClient(conn);
    switch (a.type) {
      case "etat": return client.campagneEtat();
      case "classement": return client.campagneClassement();
      case "collection": return client.campagneCollection();
      case "boutique": return client.campagneBoutique();
      case "depart": return client.campagneDepart(texte("opId", 100), texte("preconId"));
      case "booster": return client.campagneAcheterBooster(texte("opId", 100), typeof a.edition === "string" && a.edition ? texte("edition", 20) : undefined);
      case "carte": return client.campagneAcheterCarte(texte("opId", 100), texte("nom"), texte("edition", 20), texte("numero", 20));
      case "precon": return client.campagneAcheterPrecon(texte("opId", 100), texte("preconId"));
      default: throw new Error("Demande inconnue.");
    }
  }),
);
ipcMain.handle("central:listGames", (_e, conn: CentralConnection) => central(() => centralClient(conn).listGames()));
ipcMain.handle("central:heartbeatMembers", (_e, conn: CentralConnection, active: boolean) => central(() => centralClient(conn).heartbeatMembers(active)));
ipcMain.handle("central:listTables", (_e, conn: CentralConnection) => central(() => centralClient(conn).listTables()));
ipcMain.handle("central:createTable", (_e, conn: CentralConnection, campagne?: boolean) => central(() => centralClient(conn).createTable(campagne === true)));
ipcMain.handle("central:gameLog", (_e, conn: CentralConnection, id: string) => central(async () => unpackGameLog(await centralClient(conn).gameLog(String(id)))));
ipcMain.handle("central:downloadGameLog", (e, conn: CentralConnection, id: string, fileName: string) =>
  central(async () => {
    const log = unpackGameLog(await centralClient(conn).gameLog(id));
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: "Enregistrer le journal de la partie",
      defaultPath: join(app.getPath("downloads"), fileName.replace(/[^\w.-]+/g, "-")),
      filters: [{ name: "Journal de partie", extensions: ["json"] }],
    };
    const { canceled, filePath } = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return null;
    await writeFile(filePath, JSON.stringify(log));
    return filePath;
  }),
);

// Bouton « Signaler un bug » : la capture est prise avant l'ouverture du formulaire et gardée ici (le renderer
// n'en reçoit qu'une miniature) ; le rapport est revérifié avant de partir.
let bugCapture: Buffer | null = null;
/** Le serveur refuse plus de 8 Mo : capture et journal compressé, en base64. */
const BUG_UPLOAD_MAX = 7_500_000;

ipcMain.handle("bug:capture", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return null;
  try {
    let image = await win.webContents.capturePage();
    if (image.getSize().width > 1920) image = image.resize({ width: 1920 });
    bugCapture = image.toPNG();
    if (bugCapture.length > 3 * 1024 * 1024) bugCapture = image.resize({ width: 1280 }).toPNG();
    return image.resize({ width: 480 }).toDataURL();
  } catch {
    bugCapture = null;
    return null;
  }
});

/** Rapport relu, journal de la partie solo hébergée par l'appli (absent en ligne : le serveur le prend). */
function bugParts(rapport: unknown): { clean: BugReportInput; journal: ReturnType<NonNullable<typeof server>["host"]["bugSnapshot"]> } {
  const clean = cleanBugReport(rapport);
  if (typeof clean === "string") throw new Error(clean);
  return { clean, journal: clean.mode === "solo" ? (server?.host.bugSnapshot() ?? null) : null };
}

ipcMain.handle("bug:send", (_e, conn: CentralConnection, rapport: unknown, withCapture: unknown) =>
  central(async () => {
    const { clean, journal } = bugParts(rapport);
    const capture = withCapture === true && bugCapture ? bugCapture.toString("base64") : undefined;
    let packed: string | undefined;
    if (journal) {
      // Allégé si besoin pour tenir dans l'envoi avec la capture.
      for (const max of [6_000_000, 2_000_000, 500_000]) {
        packed = gzipSync(bugLogJson(journal, max), { level: 9 }).toString("base64");
        if (packed.length + (capture?.length ?? 0) <= BUG_UPLOAD_MAX) break;
      }
    }
    return centralClient(conn).reportBug({ rapport: clean, ...(capture ? { capture } : {}), ...(packed ? { journal: packed } : {}) });
  }),
);

ipcMain.handle("bug:save", async (_e, rapport: unknown, withCapture: unknown) => {
  const { clean, journal } = bugParts(rapport);
  const d = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
  const dir = join(userData, "rapports-bugs", `rapport-${d}`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "rapport-bug.json"), JSON.stringify({ format: 1, ...clean }, null, 2));
  if (withCapture === true && bugCapture) await writeFile(join(dir, "capture.png"), bugCapture);
  if (journal) await writeFile(join(dir, `journal-partie-bug-${d}.json`), bugLogJson(journal));
  await shell.openPath(dir);
  return dir;
});

ipcMain.handle("issue:open", async (_e, url: string) => {
  if (typeof url === "string" && isIssueUrl(url)) await shell.openExternal(url);
});

ipcMain.handle(
  "app:info",
  (): AppInfo => ({
    version: app.getVersion(),
    ...(__APP_COMMIT__ ? { commit: __APP_COMMIT__ } : {}),
    engine: ENGINE_VERSION,
    packaged: app.isPackaged,
  }),
);

/** Avant d'installer une mise à jour : on ferme proprement la partie hébergée et les caches. */
async function shutdown(): Promise<void> {
  await server?.close();
  server = null;
  await cardCache.flush();
  await localizedCache.flush();
}

setupUpdater(shutdown);

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  void shutdown().then(() => app.quit());
});
