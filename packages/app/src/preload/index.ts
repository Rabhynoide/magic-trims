import { contextBridge, ipcRenderer } from "electron";
import type { MagicApi, TranslationsProgress, UpdateStatus } from "../shared/api.js";

const api: MagicApi = {
  startHost: (options) => ipcRenderer.invoke("host:start", options),
  writeBenchmarkMirror: (contenu) => ipcRenderer.invoke("benchmark:miroir", contenu),
  thinkBot: (state, botId, level) => ipcRenderer.invoke("bots:think", state, botId, level),
  secrets: {
    encrypt: (clair) => ipcRenderer.invoke("secrets:encrypt", clair) as Promise<string | null>,
    decrypt: (chiffre) => ipcRenderer.invoke("secrets:decrypt", chiffre) as Promise<{ clair: string; rechiffrer: boolean } | null>,
  },
  musique: {
    dossier: () => ipcRenderer.invoke("musique:dossier"),
    choisirDossier: () => ipcRenderer.invoke("musique:choisirDossier"),
    lire: (nom) => ipcRenderer.invoke("musique:lire", nom),
    oublierDossier: () => ipcRenderer.invoke("musique:oublier"),
  },
  openBotLogsFolder: () => ipcRenderer.invoke("logs:openBotFolder"),
  stopHost: () => ipcRenderer.invoke("host:stop"),
  hasSavedGame: () => ipcRenderer.invoke("host:hasSavedGame"),
  importDeck: (text) => ipcRenderer.invoke("deck:import", text),
  onScryfallPause: (listener) => {
    const handler = (_e: unknown, ms: number) => listener(ms);
    ipcRenderer.on("scryfall:pause", handler);
    return () => ipcRenderer.off("scryfall:pause", handler);
  },
  searchCards: (query) => ipcRenderer.invoke("cards:search", query),
  searchCardsPage: (request) => ipcRenderer.invoke("cards:searchPage", request),
  editionCards: (code) => ipcRenderer.invoke("cards:edition", code),
  cardPrints: (oracleId) => ipcRenderer.invoke("cards:prints", oracleId),
  localizeCards: (cards, lang) => ipcRenderer.invoke("cards:localize", cards, lang),
  storeLocalizedCards: (lang, cards) => ipcRenderer.invoke("cards:storeLocalized", lang, cards),
  resolveCards: (lines) => ipcRenderer.invoke("cards:resolve", lines),
  central: {
    discordStart: (url) => ipcRenderer.invoke("central:discordStart", url),
    discordPoll: (url, auth) => ipcRenderer.invoke("central:discordPoll", url, auth),
    discordJoin: (url, auth, groupId, name) => ipcRenderer.invoke("central:discordJoin", url, auth, groupId, name),
    syncMyDecks: (conn, local) => ipcRenderer.invoke("central:syncMyDecks", conn, local),
    listDecks: (conn) => ipcRenderer.invoke("central:listDecks", conn),
    campagneListDecks: (conn) => ipcRenderer.invoke("central:campagneListDecks", conn),
    campagneGetDeck: (conn, id) => ipcRenderer.invoke("central:campagneGetDeck", conn, id),
    campagnePutDeck: (conn, deck) => ipcRenderer.invoke("central:campagnePutDeck", conn, deck),
    campagneDeleteDeck: (conn, id, updatedAt) => ipcRenderer.invoke("central:campagneDeleteDeck", conn, id, updatedAt),
    shareDeck: (conn, deck) => ipcRenderer.invoke("central:shareDeck", conn, deck),
    unshareDeck: (conn, id) => ipcRenderer.invoke("central:unshareDeck", conn, id),
    syncTranslations: (conn, lang) => ipcRenderer.invoke("central:syncTranslations", conn, lang),
    uploadTranslations: (conn, lang, cards) => ipcRenderer.invoke("central:uploadTranslations", conn, lang, cards),
    listGames: (conn) => ipcRenderer.invoke("central:listGames", conn),
    listTables: (conn) => ipcRenderer.invoke("central:listTables", conn),
    heartbeatMembers: (conn, active) => ipcRenderer.invoke("central:heartbeatMembers", conn, active),
    createTable: (conn, campagne) => ipcRenderer.invoke("central:createTable", conn, campagne),
    onTranslationsProgress: (listener) => {
      const handler = (_e: unknown, progress: TranslationsProgress) => listener(progress);
      ipcRenderer.on("central:translationsProgress", handler);
      return () => ipcRenderer.off("central:translationsProgress", handler);
    },
    campagneEtat: (conn) => ipcRenderer.invoke("central:campagne", conn, { type: "etat" }),
    campagneClassement: (conn) => ipcRenderer.invoke("central:campagne", conn, { type: "classement" }),
    campagneHistorique: (conn) => ipcRenderer.invoke("central:campagne", conn, { type: "historique" }),
    campagneCollection: (conn) => ipcRenderer.invoke("central:campagne", conn, { type: "collection" }),
    campagneBoutique: (conn) => ipcRenderer.invoke("central:campagne", conn, { type: "boutique" }),
    campagneDepart: (conn, opId, preconId) => ipcRenderer.invoke("central:campagne", conn, { type: "depart", opId, preconId }),
    campagneAcheterBooster: (conn, opId, edition) => ipcRenderer.invoke("central:campagne", conn, { type: "booster", opId, edition }),
    campagneAcheterCarte: (conn, opId, nom, edition, numero) => ipcRenderer.invoke("central:campagne", conn, { type: "carte", opId, nom, edition, numero }),
    campagneAcheterPrecon: (conn, opId, preconId) => ipcRenderer.invoke("central:campagne", conn, { type: "precon", opId, preconId }),
    gameLog: (conn, id) => ipcRenderer.invoke("central:gameLog", conn, id),
    downloadGameLog: (conn, id, fileName) => ipcRenderer.invoke("central:downloadGameLog", conn, id, fileName),
  },
  replay: {
    listLocal: () => ipcRenderer.invoke("replay:listLocal"),
    readLocal: (file) => ipcRenderer.invoke("replay:readLocal", file),
    openFile: () => ipcRenderer.invoke("replay:openFile"),
  },
  bug: {
    capture: () => ipcRenderer.invoke("bug:capture"),
    send: (conn, rapport, withCapture) => ipcRenderer.invoke("bug:send", conn, rapport, withCapture),
    save: (rapport, withCapture) => ipcRenderer.invoke("bug:save", rapport, withCapture),
  },
  openIssuePage: (url) => ipcRenderer.invoke("issue:open", url),
  appInfo: () => ipcRenderer.invoke("app:info"),
  updates: {
    status: () => ipcRenderer.invoke("updates:status"),
    onStatus: (listener) => {
      const handler = (_e: unknown, status: UpdateStatus) => listener(status);
      ipcRenderer.on("updates:status", handler);
      return () => ipcRenderer.off("updates:status", handler);
    },
    check: () => ipcRenderer.invoke("updates:check"),
    install: () => ipcRenderer.invoke("updates:install"),
    follow: (version) => ipcRenderer.invoke("updates:follow", version),
  },
};

contextBridge.exposeInMainWorld("magic", api);
