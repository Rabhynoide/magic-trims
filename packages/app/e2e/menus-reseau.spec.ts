import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { CentralClient } from "@magic-trims/core";
import { startServeur } from "../../serveur/src/serveur.js";

// Menus quand le serveur du groupe tombe puis revient (mise à jour du serveur, réseau coupé).

/** Faux Discord : un seul utilisateur, membre du serveur « G1 ». */
const fakeDiscord = (async (url: string | URL | Request) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "at-1" }));
  if (u.includes("/guilds/")) return new Response(JSON.stringify({ nick: null, roles: [] }));
  return new Response(JSON.stringify({ id: "1", username: "user1", global_name: "Alice" }));
}) as typeof fetch;

test("serveur injoignable au lancement : le nom du compte permet de jouer, et la connexion revient toute seule", async () => {
  test.setTimeout(90_000);
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-reseau-"));
  const options = {
    hostname: "127.0.0.1",
    dataDir: dossier,
    maxTables: 1,
    languesCartes: [],
    traductionsDeFond: false,
    trustProxy: false,
    version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test",
    discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
  };
  let serveur = await startServeur({ ...options, port: 0 });
  const port = serveur.port;
  const url = `http://127.0.0.1:${port}`;
  const groupe = serveur.store.createGroup("Les amis", { guildId: "G1" });
  const anonyme = new CentralClient({ url });
  const debut = await anonyme.authStart();
  await fetch(`${url}/api/auth/callback?state=${new URL(debut.url).searchParams.get("state")}&code=code-1`);
  const joint = await anonyme.join(groupe.id, "Alice", { auth: { state: debut.state, secret: debut.secret } });

  const app = await electron.launch({ args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${join(dossier, "app")}`, "--no-sandbox"] });
  try {
    const page = await app.firstWindow();
    const tuile = page.getByTestId("tuile-table");
    await page.evaluate((r) => localStorage.setItem("magic-trims.central", JSON.stringify(r)), { url, token: joint.token, member: joint.member, group: joint.group });
    await page.reload();
    await expect(tuile).toContainText("Aucune table ouverte");

    // Le serveur tombe pendant que l'accueil est ouvert : la liste des tables est relue toutes les 10 s.
    await serveur.close();
    await expect(tuile).toContainText("Serveur injoignable", { timeout: 15_000 });

    // Lancement sans serveur : le nom du compte Discord suffit pour une partie contre des bots.
    await page.reload();
    await expect(tuile).toContainText("Serveur injoignable");
    await page.getByTestId("tuile-bots").click();
    await expect(page.getByTestId("nouvelle-partie")).toBeEnabled();
    await page.getByTestId("fermer-panneau").click();

    serveur = await startServeur({ ...options, port });
    await page.evaluate(`window.dispatchEvent(new Event("online"))`);
    await expect(tuile).toContainText("Aucune table ouverte");
    await expect(page.getByTestId("amis-bouton")).toBeVisible();
  } finally {
    await app.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});
