import { app, BrowserWindow, ipcMain, net, shell } from "electron";
import electronUpdater from "electron-updater";
import type { UpdateStatus } from "../shared/api.js";

const { autoUpdater } = electronUpdater;

/** Vérification au démarrage, puis toutes les deux heures. */
const FIRST_CHECK_MS = 3000;
const OWNER = "Rabhynoide";
const REPO = "magic-trims";
const CHECK_EVERY_MS = 2 * 60 * 60 * 1000;

/**
 * Mise à jour de l'appli installée (.exe) depuis les GitHub Releases du dépôt.
 * Rien n'est téléchargé sans l'accord du joueur : l'interface affiche un
 * bandeau, et le bouton télécharge puis installe la nouvelle version avant de
 * relancer l'appli.
 *
 * Lancée avec `npm run app`, l'appli ne se met pas à jour toute seule (c'est
 * `git pull` qui s'en charge) : l'état reste « unsupported ».
 *
 * Serveur du groupe (parties en ligne) : l'accueil transmet sa version exacte (`updates:follow`). L'appli
 * propose alors cette release-là, même plus ancienne, au lieu de la dernière publiée : le serveur ne se met à
 * jour qu'après les parties en cours, et une appli en avance n'aurait peut-être plus les mêmes règles que lui.
 * Déjà à son niveau : pas de bandeau. Sans serveur de tables (ou version « dev ») : dernière release, comme avant.
 */
/** Mac : appli non signée, donc pas de mise à jour automatique (macOS la refuserait) : on prévient seulement. */
const MAC = process.platform === "darwin";

/** `0.1.12` -> [0, 1, 12] ; null si le format n'est pas `x.y.z`. */
function parseVersion(v: string): number[] | null {
  return /^\d+\.\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null;
}

/** Vrai si `a` est strictement plus récente que `b`. */
function isNewer(a: string, b: string): boolean {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i]! !== y[i]!) return x[i]! > y[i]!;
  return false;
}

export function setupUpdater(beforeInstall: () => Promise<void>): void {
  let status: UpdateStatus = app.isPackaged
    ? { state: "idle" }
    : { state: "unsupported", reason: "Appli lancée depuis le code (npm run app) : mise à jour par git pull." };
  /** Le joueur a demandé l'installation : on installe dès la fin du téléchargement. */
  let installWanted = false;
  /** Vérification lancée par le bouton : un échec ou « à jour » doit se voir. */
  let manualCheck = false;
  /** Version du serveur du groupe à suivre (null : dernière release publiée). */
  let target: string | null = null;
  /** Mac : vérification de la dernière release (définie par `setupMacNotice`). */
  let macCheck: ((manual?: boolean) => Promise<void>) | null = null;

  const set = (next: UpdateStatus) => {
    status = next;
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("updates:status", status);
  };

  const install = async () => {
    await beforeInstall();
    // Installation silencieuse dans le même dossier, puis relance de l'appli.
    autoUpdater.quitAndInstall(true, true);
  };

  ipcMain.handle("updates:status", () => status);
  ipcMain.handle("updates:check", () => check(true));
  ipcMain.handle("updates:follow", (_e, version: unknown) => {
    const next = typeof version === "string" && /^\d+\.\d+\.\d+$/.test(version) ? version : null;
    if (next === target) return;
    target = next;
    if (!app.isPackaged || status.state === "downloading" || status.state === "ready") return;
    if (!MAC) useFeed();
    // Bandeau d'une autre version (dernière release, ou ancienne version du serveur) : on revérifie.
    if (status.state === "available") set({ state: "none" });
    void check();
  });
  ipcMain.handle("updates:install", async () => {
    // Mac : pas d'installation automatique, on ouvre la page de la release (le .dmg s'y trouve).
    if (MAC) {
      if (status.state === "available" && status.url) await shell.openExternal(status.url);
      return;
    }
    if (status.state === "ready") return install();
    if ((status.state !== "available" && status.state !== "error") || !status.version) return;
    const version = status.version;
    const server = "server" in status && status.server ? { server: true } : {};
    installWanted = true;
    set({ state: "downloading", version, percent: 0, ...server });
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      installWanted = false;
      set({ state: "error", message: errorText(err), version });
    }
  });

  if (!app.isPackaged) return;

  if (MAC) {
    setupMacNotice();
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () => {
    if (status.state === "idle" || status.state === "none" || status.state === "error" || status.state === "checkFailed") {
      set({ state: "checking" });
    }
  });
  autoUpdater.on("update-available", (info) => set({ state: "available", version: info.version, ...(target ? { server: true } : {}) }));
  autoUpdater.on("update-not-available", () => set({ state: "none" }));
  autoUpdater.on("download-progress", (p) => {
    const version = ("version" in status ? status.version : undefined) ?? "";
    set({ state: "downloading", version, percent: Math.round(p.percent), ...(target ? { server: true } : {}) });
  });
  autoUpdater.on("update-downloaded", (info) => {
    set({ state: "ready", version: info.version, ...(target ? { server: true } : {}) });
    if (installWanted) void install();
  });
  // Une vérification ratée (pas d'Internet…) ne dérange pas le joueur ; une
  // installation ratée s'affiche, avec un bouton pour réessayer.
  autoUpdater.on("error", (err) => {
    if (installWanted || status.state === "downloading") {
      installWanted = false;
      set({ state: "error", message: errorText(err), ...("version" in status ? { version: status.version } : {}) });
    } else if (status.state === "checking") failCheck(err);
    console.warn("Mise à jour :", errorText(err));
  });

  /**
   * Mac : interroge l'API GitHub (release de la version du serveur du groupe, sinon la dernière) et affiche
   * « nouvelle version disponible » avec un lien vers la release. Rien n'est téléchargé ni installé.
   */
  function setupMacNotice(): void {
    const checkMac = async (manual = false) => {
      manualCheck = manual;
      if (status.state === "available" && !manual) return;
      if (target === app.getVersion()) return set({ state: "none" });
      try {
        const api = `https://api.github.com/repos/${OWNER}/${REPO}/releases/${target ? `tags/v${target}` : "latest"}`;
        const res = await net.fetch(api, { headers: { Accept: "application/vnd.github+json", "User-Agent": "magic-trims" } });
        if (!res.ok) throw new Error(`GitHub : ${res.status}`);
        const rel = (await res.json()) as { tag_name?: string; html_url?: string };
        const version = (rel.tag_name ?? "").replace(/^v/, "");
        const url = rel.html_url ?? `https://github.com/${OWNER}/${REPO}/releases/latest`;
        const différente = target ? version !== app.getVersion() : isNewer(version, app.getVersion());
        set(différente && parseVersion(version) ? { state: "available", version, url, ...(target ? { server: true } : {}) } : { state: "none" });
      } catch (err) {
        if (manual) set({ state: "checkFailed", message: errorText(err) });
        console.warn("Mise à jour (Mac) :", errorText(err));
      }
    };
    macCheck = checkMac;
    setTimeout(() => void checkMac(), FIRST_CHECK_MS);
    setInterval(() => void checkMac(), CHECK_EVERY_MS);
  }

  /**
   * Source des mises à jour : la release exacte du serveur (dossier de téléchargement de son étiquette, qui
   * contient son `latest.yml`), retour en arrière permis ; sinon la dernière release du dépôt.
   */
  function useFeed(): void {
    if (target) {
      autoUpdater.setFeedURL({ provider: "generic", url: `https://github.com/${OWNER}/${REPO}/releases/download/v${target}` });
      autoUpdater.allowDowngrade = true;
    } else {
      autoUpdater.setFeedURL({ provider: "github", owner: OWNER, repo: REPO, releaseType: "release" });
      autoUpdater.allowDowngrade = false;
    }
  }

  /** Échec de vérification : visible seulement si le joueur l'a demandée. */
  function failCheck(err: unknown): void {
    set(manualCheck ? { state: "checkFailed", message: errorText(err) } : { state: "none" });
  }

  async function check(manual = false): Promise<void> {
    if (MAC) return macCheck?.(manual);
    // Pas de nouvelle vérification pendant un téléchargement ou une fois prêt.
    if (status.state === "downloading" || status.state === "ready" || status.state === "unsupported") return;
    manualCheck = manual;
    // Déjà au niveau du serveur du groupe : rien à proposer (pas la dernière release, qui le dépasserait).
    if (target === app.getVersion()) {
      set({ state: "none" });
      return;
    }
    // Mise à jour déjà trouvée : on la remontre (bandeau) au lieu de la chercher à nouveau.
    if (manual && status.state === "available") {
      set({ ...status });
      return;
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      if (status.state === "checking") failCheck(err);
      console.warn("Mise à jour :", errorText(err));
    }
  }

  setTimeout(() => void check(), FIRST_CHECK_MS);
  setInterval(() => void check(), CHECK_EVERY_MS);
}

function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  // Les erreurs d'electron-updater peuvent contenir toute une réponse HTTP.
  return text.split("\n")[0]!.slice(0, 200);
}
