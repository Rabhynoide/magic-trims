import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { CentralClient, indexerBoosters, type DonneesBoosters, type PreconPourRecherche } from "@magic-trims/core";
import { startServeur } from "../../serveur/src/serveur.js";

const lire = (chemin: string) => JSON.parse(readFileSync(new URL(chemin, import.meta.url), "utf8"));
/** Mêmes données que le serveur maison (`serveur/src/progression.ts`), lues sans import JSON (inconnu du chargeur de Playwright). */
const donneesProgression = () => ({
  index: indexerBoosters(lire("../../core/src/progression/donnees/editions.json") as DonneesBoosters),
  precons: (lire("../src/renderer/src/data/precons.json").decks as PreconPourRecherche[]).map((d) => ({ id: d.id, name: d.name, set: d.set, commanders: d.commanders, cards: d.cards })),
});

// Espace Campagne (caché aux joueurs, ouvert ici par localStorage) contre un vrai serveur central local :
// départ, boutique, ouverture de booster, collection, achat à l'unité et renvoi d'un achat sans double débit.
const CAPTURES = process.env.CAPTURES_DIR ?? "e2e-captures";

/** Faux Discord : le code « code-<id> » donne l'utilisateur <id>, membre du serveur « G1 ». */
const fakeDiscord = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: `at-${new URLSearchParams(String(init?.body)).get("code")!.slice(5)}` }));
  if (u.includes("/guilds/")) return new Response(JSON.stringify({ nick: null, roles: [] }));
  const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
  return new Response(JSON.stringify({ id, username: `user${id}`, global_name: "Alice" }));
}) as typeof fetch;

/** Attend que des images de cartes soient affichées (les cartes viennent de Scryfall, à petit débit) avant la capture. */
const attendreImages = (page: Page, selecteur: string) =>
  page
    .waitForFunction(`[...document.querySelectorAll(${JSON.stringify(`${selecteur} img`)})].some((i) => i.complete && i.naturalWidth > 0)`, null, { timeout: 90_000 })
    .catch(() => undefined);
const capture = (page: Page, nom: string) => page.screenshot({ path: join(CAPTURES, `${nom}.png`) });

test("Campagne : départ, boutique, ouverture, collection, achat à l'unité, renvoi sans double débit", async () => {
  test.setTimeout(240_000);
  await mkdir(CAPTURES, { recursive: true });
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-campagne-"));
  const serveur = await startServeur({
    port: 0,
    hostname: "127.0.0.1",
    dataDir: dossier,
    maxTables: 1,
    languesCartes: [],
    traductionsDeFond: false,
    trustProxy: false,
    version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test",
    discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
    progression: donneesProgression(),
  });
  const url = `http://127.0.0.1:${serveur.port}`;
  const groupe = serveur.store.createGroup("Les amis", { guildId: "G1" });
  const anonyme = new CentralClient({ url });
  const debut = await anonyme.authStart();
  await fetch(`${url}/api/auth/callback?state=${new URL(debut.url).searchParams.get("state")}&code=code-1`);
  const joint = await anonyme.join(groupe.id, "Alice", { auth: { state: debut.state, secret: debut.secret } });
  const reglages = { url, token: joint.token, member: joint.member, group: joint.group };

  const app = await electron.launch({ args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${join(dossier, "app")}`, "--no-sandbox"] });
  try {
    const page = await app.firstWindow();
    // Environnement sans accès direct à Internet pour Chromium (proxy) : les images passent par curl, pour les captures seulement.
    if (process.env.IMAGES_VIA_CURL) {
      await page.route("https://cards.scryfall.io/**", (route) =>
        execFile("curl", ["-s", "--max-time", "20", route.request().url()], { encoding: "buffer", maxBuffer: 5_000_000 }, (err, out) =>
          err ? void route.abort() : void route.fulfill({ status: 200, contentType: "image/jpeg", body: out }),
        ),
      );
    }
    await page.setViewportSize({ width: 1280, height: 900 }).catch(() => undefined);
    await page.evaluate(
      ([r]) => {
        localStorage.setItem("magic-trims.espace", "campagne");
        localStorage.setItem("magic-trims.central", JSON.stringify(r));
        localStorage.setItem("magic-trims.animations", "off");
        localStorage.setItem("magic-trims.cardLang", JSON.stringify("en")); // pas de traduction : les captures n'attendent pas Scryfall
      },
      [reglages],
    );
    await page.reload();

    // Départ : rien d'autre n'est ouvert avant le choix du préconstruit.
    await expect(page.getByTestId("espace-campagne-contenu")).toBeVisible();
    await page.getByTestId("campagne-boutique").click();
    await expect(page.getByTestId("verrou-depart")).toBeVisible();
    await page.getByTestId("campagne-depart").click();
    await expect(page.getByTestId("depart-precon").first()).toBeVisible();
    await attendreImages(page, ".depart");
    await capture(page, "1-depart");
    // Un autre deck s'ouvre au clic sur son volet.
    await page.getByTestId("depart-precon").nth(1).locator(".dp-prend").click();
    await expect(page.getByTestId("depart-precon").nth(1).getByTestId("precon-voir")).toBeVisible();
    await page.getByTestId("depart-precon").first().locator(".dp-prend").click();
    // Avant de choisir : une carte clé en grand au survol et la liste complète du deck.
    await page.getByTestId("precon-voir").click();
    await expect(page.locator(".deck-cards-section").first()).toContainText("Commandant", { timeout: 90_000 });
    await attendreImages(page, ".deck-cards");
    await capture(page, "1b-depart-cartes");
    await page.keyboard.press("Escape");
    await expect(page.locator(".deck-cards")).toHaveCount(0);
    await expect(page.getByTestId("depart-carte-cle")).toHaveCount(4);
    await page.getByTestId("depart-carte-cle").last().hover();
    await expect(page.locator(".card-zoom")).toBeVisible();
    await capture(page, "1c-depart-carte-cle");
    await page.mouse.move(0, 0);
    // Le bouton de la fenêtre mène à la même confirmation que celui du bas.
    await page.getByTestId("precon-voir").click();
    await page.locator(".deck-cards-bar").getByRole("button", { name: "Commencer avec ce deck" }).click({ timeout: 90_000 });
    await expect(page.getByTestId("depart-confirmation")).toBeVisible();
    await capture(page, "1d-depart-confirmation");
    await page.getByRole("button", { name: "Choisir un autre deck" }).click();
    await page.getByTestId("precon-action").click();
    await page.getByTestId("depart-confirmer").click();
    await expect(page.getByTestId("ouverture")).toBeVisible({ timeout: 60_000 });
    const bilan = await page.getByTestId("ouverture-bilan").innerText();
    expect(bilan).toMatch(/\d+ nouvelles cartes/);
    await attendreImages(page, "[data-testid=ouverture]");
    await capture(page, "2-ouverture-depart");
    await page.getByTestId("ouverture-fermer").click();
    await expect(page.getByTestId("depart-choisi")).toBeVisible();
    await page.getByTestId("depart-jouer").click();
    await expect(page.getByTestId("panneau-jouer")).toBeVisible();

    // Des pièces gagnées en partie (versées par le serveur) : 1 000.
    const prog = serveur.store.progression!;
    const discordId = serveur.store.discordIdOf(joint.member.id)!;
    for (let i = 0; i < 4; i++) prog.verserGains({ id: `p${i}`, joueurs: [{ discordId, issue: "victoire" }, { discordId: "autre", issue: "defaite" }] });
    await page.reload();
    await expect(page.getByTestId("solde")).toContainText("1200");

    // Boutique : booster d'une édition choisie.
    await page.getByTestId("campagne-boutique").click();
    await expect(page.getByTestId("booster-hasard")).toBeVisible();
    // Toutes les éditions restent achetables : au-delà des premières, par la recherche ou « Afficher plus ».
    await expect(page.getByTestId("booster-edition")).toHaveCount(11);
    await page.getByTestId("plus-editions").click();
    await expect(page.getByTestId("booster-edition")).toHaveCount(35);
    await page.getByTestId("recherche-edition").fill("aucune édition");
    await expect(page.getByTestId("editions-vide")).toBeVisible();
    await page.getByTestId("recherche-edition").fill("Modérn Horizons 3");
    await page.locator('[data-testid=booster-edition][data-code="mh3"]').click();
    await expect(page.getByTestId("booster-selection")).toContainText("Modern Horizons 3");
    await expect(page.getByTestId("booster-selection")).toContainText("Il te restera");
    // Un préconstruit coûte cher : une confirmation avant de payer.
    await page.getByTestId("boutique-precon").first().getByTestId("precon-action").click();
    await expect(page.getByTestId("precon-confirmation")).toContainText("Il te restera 200 pièces");
    await page.getByTestId("precon-confirmation").getByRole("button", { name: "Annuler" }).click();
    await expect(page.getByTestId("precon-confirmation")).toHaveCount(0);
    await attendreImages(page, ".bq-booster");
    await attendreImages(page, ".bq-precon");
    await page.getByTestId("booster-hasard").scrollIntoViewIfNeeded();
    await page.locator(".hp-contenu").evaluate((e) => e.scrollTo(0, 0));
    await capture(page, "3-boutique");
    await page.getByTestId("boutique-precon").first().scrollIntoViewIfNeeded();
    await capture(page, "3b-boutique-precons");
    await page.getByTestId("acheter-booster-choisi").click();
    await expect(page.getByTestId("ouverture")).toBeVisible();
    await expect(page.getByTestId("carte-ouverte").first()).toBeVisible();
    // 1 200 − 150 = 1 050, plus les pièces rendues pour les doublons du booster (tirage aléatoire).
    await expect
      .poll(async () => Number((await page.getByTestId("solde-pieces").innerText()).replace(/\D/g, "")))
      .toBeGreaterThanOrEqual(1050);
    expect(Number((await page.getByTestId("solde-pieces").innerText()).replace(/\D/g, ""))).toBeLessThanOrEqual(1050 + 20 * 40);
    await attendreImages(page, "[data-testid=ouverture]");
    await capture(page, "4-ouverture-booster");
    // Survol d'une carte du booster : elle s'affiche en grand, et disparaît quand la souris la quitte.
    await expect(page.getByTestId("carte-ouverte").first().locator("img")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("carte-ouverte").first().hover();
    await expect(page.locator(".card-zoom")).toBeVisible();
    await capture(page, "4b-ouverture-zoom");
    await page.getByTestId("ouverture-bilan").hover();
    await expect(page.locator(".card-zoom")).toHaveCount(0);
    await page.getByTestId("ouverture-fermer").click();

    // Collection : éditions à gauche (les siennes d'abord), classeur à droite.
    await page.getByTestId("campagne-collection").click();
    await expect(page.getByTestId("apercu-edition").first()).toBeVisible();
    await attendreImages(page, ".col-editions");
    await attendreImages(page, "[data-testid=classeur-grille]");
    await capture(page, "5-collection-apercu");
    await page.getByTestId("apercu-toutes").click();
    await expect(page.getByTestId("apercu-edition")).toHaveCount(30);
    await page.getByTestId("apercu-plus").click();
    await expect(page.getByTestId("apercu-edition")).toHaveCount(60);
    await page.getByTestId("apercu-recherche").fill("Modern Horizons 3");
    await page.getByTestId("apercu-edition").first().click();
    await expect(page.getByTestId("classeur-progression")).toContainText(/\d+ cartes? sur \d+/);
    await expect(page.getByTestId("carte-manquante").first()).toBeVisible();
    await attendreImages(page, "[data-testid=classeur-grille]");
    await capture(page, "6-classeur");
    await page.getByTestId("filtre-possession-possedees").click();
    // Booster aléatoire : sans ce filtre, aucune carte possédée n'est forcément parmi les 60 premières de l'édition.
    await expect(page.getByTestId("carte-possedee").first()).toBeVisible();
    await expect(page.getByTestId("carte-manquante")).toHaveCount(0);
    await page.getByTestId("filtre-possession-manquantes").click();
    await page.getByTestId("filtres-plus").click();
    await page.getByTestId("filtre-type").selectOption("Creature");
    await page.getByTestId("filtre-commandants").check();
    await page.waitForTimeout(1500);
    await capture(page, "7-classeur-filtres");
    await page.getByTestId("filtre-commandants").uncheck();
    await page.getByTestId("filtre-type").selectOption("");

    // Détail d'une carte manquante et achat à l'unité.
    await page.getByTestId("carte-manquante").first().click();
    await expect(page.getByTestId("detail-carte")).toBeVisible();
    await expect(page.getByTestId("detail-trouver")).toBeVisible();
    await attendreImages(page, "[data-testid=detail-carte]");
    await capture(page, "8-detail-carte");
    const avant = Number((await page.getByTestId("solde").innerText()).replace(/\D/g, ""));
    await page.getByTestId("detail-acheter").click();
    await page.getByTestId("detail-confirmer").click();
    await expect(page.getByTestId("ouverture")).toBeVisible();
    await expect(page.getByTestId("ouverture-bilan")).toContainText("1 nouvelle carte");
    // Échap ne ferme que la fenêtre du dessus : la fiche de la carte reste ouverte.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ouverture")).toHaveCount(0);
    await expect(page.getByTestId("detail-carte")).toBeVisible();
    const apres = Number((await page.getByTestId("solde").innerText()).replace(/\D/g, ""));
    expect(apres).toBeLessThan(avant);
    // La fiche restée ouverte sait que la carte est possédée : pas de second achat possible.
    await expect(page.getByTestId("detail-possession")).toContainText("Dans ta collection");
    await expect(page.getByTestId("detail-confirmer")).toHaveCount(0);
    await expect(page.getByTestId("detail-acheter")).toHaveCount(0);
    // Échap ferme la fiche ; la liste des éditions est restée à côté, recherche gardée.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("detail-carte")).toHaveCount(0);
    await expect(page.getByTestId("apercu-recherche")).toHaveValue("Modern Horizons 3");
    // La section ouverte est retrouvée après un passage par la Partie libre.
    await page.getByTestId("espace-libre").click();
    await page.getByTestId("espace-campagne").click();
    await expect(page.getByTestId("campagne-accueil")).toHaveAttribute("aria-selected", "true");

    // Renvoi après une coupure : l'achat est déjà passé côté serveur, le renvoyer ne débite pas une seconde fois.
    const client = new CentralClient({ url, token: joint.token });
    const opId = "op-deja-passee";
    const passe = await client.campagneAcheterBooster(opId);
    const solde = passe.pieces;
    await page.evaluate(
      ([cle, op]) => localStorage.setItem(cle, JSON.stringify(op)),
      [`magic-trims.campagne.operation.${url}|${joint.member.id}`, { opId, demande: { type: "booster" }, depuis: Date.now() }] as const,
    );
    await page.reload();
    await page.getByTestId("campagne-boutique").click();
    await expect(page.getByTestId("achat-alerte")).toBeVisible();
    await capture(page, "9-achat-a-renvoyer");
    await page.getByTestId("achat-renvoyer").click();
    await expect(page.getByTestId("ouverture")).toContainText("rien n'a été débité une seconde fois");
    await expect(page.getByTestId("solde")).toContainText(String(solde));
    await capture(page, "10-achat-renvoye");
    expect(prog.etat(discordId).pieces).toBe(solde);
  } finally {
    await app.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});

test("Campagne : Elo, classement du groupe et niveau de bot conseillé", async () => {
  test.setTimeout(120_000);
  await mkdir(CAPTURES, { recursive: true });
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-elo-"));
  const serveur = await startServeur({
    port: 0,
    hostname: "127.0.0.1",
    dataDir: dossier,
    maxTables: 1,
    languesCartes: [],
    traductionsDeFond: false,
    trustProxy: false,
    version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test",
    discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
    progression: donneesProgression(),
  });
  const url = `http://127.0.0.1:${serveur.port}`;
  const groupe = serveur.store.createGroup("Les amis", { guildId: "G1" });
  const rejoindre = async (code: string, nom: string) => {
    const anonyme = new CentralClient({ url });
    const debut = await anonyme.authStart();
    await fetch(`${url}/api/auth/callback?state=${new URL(debut.url).searchParams.get("state")}&code=code-${code}`);
    return anonyme.join(groupe.id, nom, { auth: { state: debut.state, secret: debut.secret } });
  };
  const alice = await rejoindre("1", "Alice");
  const bob = await rejoindre("2", "Bob");
  const prog = serveur.store.progression!;
  const idAlice = serveur.store.discordIdOf(alice.member.id)!;
  const idBob = serveur.store.discordIdOf(bob.member.id)!;
  const depart = prog.etat(idAlice).departs[0]!.id;
  prog.choisirDepart(idAlice, "op-a", depart);
  prog.choisirDepart(idBob, "op-b", depart);
  // Alice (provisoire) bat Bob deux fois, puis Bob gagne une partie contre un bot expert.
  for (const id of ["p1", "p2"]) prog.verserGains({ id, joueurs: [{ discordId: idAlice, issue: "victoire" }, { discordId: idBob, issue: "defaite" }] });
  prog.verserGains({ id: "p3", joueurs: [{ discordId: idBob, issue: "victoire" }], bots: ["expert"] });
  const reglages = { url, token: alice.token, member: alice.member, group: alice.group };

  const app = await electron.launch({ args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${join(dossier, "app")}`, "--no-sandbox"] });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 900 }).catch(() => undefined);
    await page.evaluate(
      ([r]) => {
        localStorage.setItem("magic-trims.espace", "campagne");
        localStorage.setItem("magic-trims.central", JSON.stringify(r));
        localStorage.setItem("magic-trims.animations", "off");
      },
      [reglages],
    );
    await page.reload();
    await expect(page.getByTestId("solde-elo")).toContainText(String(prog.etat(idAlice).elo.elo));
    await page.getByTestId("campagne-classement").click();
    await expect(page.getByTestId("classement-ligne")).toHaveCount(2);
    await expect(page.getByTestId("classement-ligne").first()).toContainText("Alice");
    await expect(page.getByTestId("classement-ligne").nth(1)).toContainText("Bob");
    await expect(page.getByTestId("mon-elo")).toContainText("Niveau de bot conseillé");
    await expect(page.getByTestId("mon-elo")).toContainText(/sur 2, avec \d+ victoires? en \d+ parties?/);
    await capture(page, "11-classement");

    // Salon d'une partie Campagne : niveau de bot conseillé (jamais imposé) et gain par niveau.
    await page.getByTestId("campagne-accueil").click();
    await page.getByTestId("jouer").click();
    await page.getByRole("button", { name: "Créer une partie de Campagne" }).click();
    await expect(page.getByTestId("bot-conseille")).toContainText("Niveau conseillé : Moyen");
    await expect(page.getByLabel("Niveau du bot")).toHaveValue("moyen");
    await expect(page.getByLabel("Niveau du bot")).toContainText("conseillé");
    await capture(page, "12-salon-bot-conseille");
  } finally {
    await app.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});
