import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";
import { CentralClient, GameClient, indexerBoosters, type CardData, type DonneesBoosters, type PreconPourRecherche, type ResolvedDeck } from "@magic-trims/core";
import { startServeur } from "../../serveur/src/serveur.js";

const lire = (chemin: string) => JSON.parse(readFileSync(new URL(chemin, import.meta.url), "utf8"));
const precons = lire("../src/renderer/src/data/precons.json").decks as (PreconPourRecherche & { id: string })[];
const donneesProgression = () => ({
  index: indexerBoosters(lire("../../core/src/progression/donnees/editions.json") as DonneesBoosters),
  precons: precons.map((d) => ({ id: d.id, name: d.name, set: d.set, commanders: d.commanders, cards: d.cards })),
});
const CAPTURES = process.env.CAPTURES_DIR ?? "e2e-captures";

const fakeDiscord = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: `at-${new URLSearchParams(String(init?.body)).get("code")!.slice(5)}` }));
  if (u.includes("/guilds/")) return new Response(JSON.stringify({ nick: null, roles: [] }));
  const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
  return new Response(JSON.stringify({ id, username: `user${id}`, global_name: null }));
}) as typeof fetch;

const carte = (name: string, extra: Partial<CardData> = {}): CardData => ({
  id: `id-${name}`, oracleId: `oracle-${name}`, name, manaCost: "{1}", manaValue: 1, typeLine: "Artifact", oracleText: "", colors: [], colorIdentity: [], keywords: [],
  commanderLegality: "legal", set: "tst", collectorNumber: "1", ...extra,
});
/** Deck de test aux vrais noms du préconstruit (la collection est vérifiée par nom), sans texte Oracle. */
function deckDe(id: string): ResolvedDeck {
  const d = precons.find((x) => x.id === id)!;
  const ligne = (l: string) => /^(\d+) (.+?)(?: \([a-z0-9]+\) \S+)?$/.exec(l)!;
  const terrain = /^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
  return {
    commanders: d.commanders.map((l) => carte(ligne(l)[2]!, { typeLine: "Legendary Creature — Test" })),
    cards: d.cards.map((l) => {
      const m = ligne(l);
      return { card: carte(m[2]!, terrain.test(m[2]!) ? { typeLine: `Basic Land — ${m[2]}`, manaCost: "", manaValue: 0 } : {}), quantity: Number(m[1]) };
    }),
  };
}

// Partie Campagne complète : Alice dans l'appli (deck de Campagne choisi dans le salon), Bruno par le réseau ; Bruno abandonne.
// Alice voit ses pièces et son Elo à l'écran de fin, le serveur a versé une seule fois.
test("Campagne : partie à deux, victoire par abandon, pièces et Elo à l'écran de fin", async () => {
  test.setTimeout(180_000);
  await mkdir(CAPTURES, { recursive: true });
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-partie-"));
  const serveur = await startServeur({
    port: 0, hostname: "127.0.0.1", dataDir: dossier, maxTables: 1, languesCartes: [], traductionsDeFond: false, trustProxy: false, version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test", discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord }, progression: donneesProgression(),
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
  const bruno = await rejoindre("2", "Bruno");
  const prog = serveur.store.progression!;
  const departs = prog.etat(serveur.store.discordIdOf(alice.member.id)!).departs.map((d) => d.id);
  const ca = new CentralClient({ url, token: alice.token });
  const cb = new CentralClient({ url, token: bruno.token });
  await ca.campagneDepart("a", departs[0]!);
  await cb.campagneDepart("b", departs[1]!);
  await ca.putCampagneDeck({ id: "deck-a", name: "Deck d'Alice", text: "", deck: deckDe(departs[0]!), updatedAt: Date.now() });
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
        localStorage.setItem("magic-trims.cardLang", JSON.stringify("en"));
      },
      [reglages],
    );
    await page.reload();
    await page.getByTestId("jouer").click();
    await page.getByRole("button", { name: "Créer une partie de Campagne" }).click();
    // Réglages sans effet en Campagne : absents. Points de vie : la saisie n'est pas remplacée par la réponse du serveur.
    await expect(page.getByRole("heading", { name: "Salon de Campagne" })).toBeVisible();
    await expect(page.getByText("Autoriser les decks non légaux")).toHaveCount(0);
    await expect(page.getByTestId("choix-decks-table")).toHaveCount(0);
    const vie = page.getByTestId("points-de-vie");
    await vie.fill("");
    await vie.pressSequentially("30", { delay: 60 });
    await vie.press("Enter");
    await expect(vie).toHaveValue("30");
    await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
    await page.getByRole("row", { name: /Deck d.Alice/ }).first().click();
    await expect(page.locator(".chosen-deck")).toContainText("Deck d'Alice");
    await page.screenshot({ path: join(CAPTURES, "20-salon-campagne.png") });
    // Quitter le salon le laisse ouvert ; au retour, le deck déjà choisi est montré.
    await page.getByRole("button", { name: "Quitter" }).click();
    await page.getByTestId("jouer").click();
    await page.getByRole("button", { name: "Retourner à ma table" }).click();
    await expect(page.getByTestId("deck-choisi")).not.toContainText("Aucun deck");

    const table = serveur.tables.list()[0]!;
    const b = new GameClient({ url: `ws://127.0.0.1:${serveur.port}/tables/${table.id}`, name: "Bruno", autoReconnect: false, auth: bruno.token });
    await b.connect();
    b.setDeck(deckDe(departs[1]!));
    b.setReady(true);
    const lancer = page.getByRole("button", { name: "Lancer la partie" });
    await expect(lancer).toBeEnabled({ timeout: 30_000 });
    await lancer.click();
    await expect.poll(() => b.view !== null, { timeout: 30_000 }).toBe(true);
    await b.act({ type: "keepHand" });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(CAPTURES, "21-partie-campagne.png") });
    await b.act({ type: "concede" });
    await expect(page.getByTestId("fin-de-partie")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("gains-campagne")).toContainText("+300 pièces", { timeout: 15_000 });
    await expect(page.getByTestId("elo-campagne")).toContainText("1000 → 1020");
    await page.screenshot({ path: join(CAPTURES, "22-fin-partie-campagne.png") });
    expect(prog.etat(serveur.store.discordIdOf(alice.member.id)!).pieces).toBe(300);
    expect(prog.etat(serveur.store.discordIdOf(bruno.member.id)!).pieces).toBe(0);
    b.close();
  } finally {
    await app.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});

// Parcours d'un joueur, à la souris : compte neuf → préconstruit de départ → table → son deck de départ (prêt d'office)
// → un bot (préconstruit tiré au hasard) → partie lancée. Les cartes viennent de Scryfall : réseau nécessaire.
test("Campagne : d'un compte neuf à la partie lancée contre un bot", async () => {
  test.setTimeout(240_000);
  await mkdir(CAPTURES, { recursive: true });
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-solo-"));
  const options = {
    port: 0, hostname: "127.0.0.1", dataDir: dossier, maxTables: 1, languesCartes: [], traductionsDeFond: false, trustProxy: false, version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test", discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord }, progression: donneesProgression(),
  };
  let serveur = await startServeur(options);
  const url = `http://127.0.0.1:${serveur.port}`;
  const groupe = serveur.store.createGroup("Les amis", { guildId: "G1" });
  const anonyme = new CentralClient({ url });
  const debut = await anonyme.authStart();
  await fetch(`${url}/api/auth/callback?state=${new URL(debut.url).searchParams.get("state")}&code=code-1`);
  const alice = await anonyme.join(groupe.id, "Alice", { auth: { state: debut.state, secret: debut.secret } });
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
        localStorage.setItem("magic-trims.cardLang", JSON.stringify("en"));
      },
      [reglages],
    );
    await page.reload();
    await page.getByTestId("campagne-depart").click();
    const depart = page.getByTestId("depart-precon").first();
    const nom = (await depart.getByRole("heading").textContent())!.trim();
    await depart.getByTestId("precon-action").click();
    await page.getByTestId("depart-confirmer").click();
    await page.getByTestId("ouverture-fermer").click().catch(() => page.keyboard.press("Escape"));
    await page.getByTestId("depart-jouer").click();
    await page.getByRole("button", { name: "Créer une partie de Campagne" }).click();
    await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
    await page.getByRole("row", { name: new RegExp(nom) }).first().locator(".deck-colors").click({ timeout: 60_000 });
    await expect(page.locator(".chosen-deck")).toContainText(nom);
    // Seul à table : la partie ne se lance pas.
    await expect(page.getByRole("button", { name: "Lancer la partie" })).toBeDisabled();
    await page.getByTestId("ajouter-bot").click();
    await expect(page.getByRole("heading", { name: "Joueurs (2/5)" })).toBeVisible({ timeout: 90_000 });
    const lancer = page.getByRole("button", { name: "Lancer la partie" });
    await expect(lancer).toBeEnabled({ timeout: 90_000 });
    await page.screenshot({ path: join(CAPTURES, "23-salon-campagne-bot.png") });
    await lancer.click();
    await expect(page.getByTestId("table")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /Garder/ }).click();
    await expect(page.getByText("Bot", { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(8_000);
    await page.screenshot({ path: join(CAPTURES, "24-partie-campagne-bot.png") });

    // Le deck de départ supprimé par le joueur n'est pas recréé.
    const ca = new CentralClient({ url, token: alice.token });
    const decks = await ca.listCampagneDecks();
    expect(decks.filter((d) => !d.deleted).map((d) => d.name)).toEqual([nom]);

    // Blessures de commandant : affichées, jamais modifiables d'un clic (un adversaire pouvait en recevoir 21).
    await expect(page.getByTestId("blessures-commandant").getByRole("button")).toHaveCount(0);
    // Coupure du serveur : un seul bandeau tant qu'elle dure, puis la partie reprend sans rien faire.
    await serveur.close();
    await expect(page.getByTestId("coupure")).toHaveCount(1);
    await page.screenshot({ path: join(CAPTURES, "25-coupure.png") });
    serveur = await startServeur({ ...options, port: Number(new URL(url).port) });
    await expect(page.getByTestId("coupure")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("table")).toBeVisible();
  } finally {
    await app.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});

// La Campagne est ouverte à tous : l'onglet est là au premier lancement, la Partie libre reste l'espace par défaut.
test("la Campagne est proposée à côté de la Partie libre", async () => {
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-espaces-"));
  const app = await electron.launch({ args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${join(dossier, "app")}`, "--no-sandbox"] });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId("espace-libre")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("espace-campagne").click();
    await expect(page.getByTestId("espace-campagne-contenu")).toContainText("Connexion requise");
  } finally {
    await app.close();
    await rm(dossier, { recursive: true, force: true });
  }
});

/**
 * Table en ligne en Partie libre : Alice dans l'appli, les autres par le réseau (le premier est l'hôte), tous avec
 * le même deck. Rend la main une fois la partie lancée et les mains de départ gardées.
 */
async function tableEnLigne(noms: string[], regler: (hote: GameClient) => void = () => undefined) {
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-table-"));
  const serveur = await startServeur({
    port: 0, hostname: "127.0.0.1", dataDir: dossier, maxTables: 1, languesCartes: [], traductionsDeFond: false, trustProxy: false, version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test", discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
    tableOptions: { disconnectVote: { graceMs: 2_500 } },
  });
  const joueurs: Record<string, GameClient> = {};
  let app: ElectronApplication | null = null;
  const fermer = async () => {
    for (const j of Object.values(joueurs)) j.close();
    await app?.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  };
  try {
    const url = `http://127.0.0.1:${serveur.port}`;
    const groupe = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const rejoindre = async (code: string, nom: string) => {
      const anonyme = new CentralClient({ url });
      const debut = await anonyme.authStart();
      await fetch(`${url}/api/auth/callback?state=${new URL(debut.url).searchParams.get("state")}&code=code-${code}`);
      return anonyme.join(groupe.id, nom, { auth: { state: debut.state, secret: debut.secret } });
    };
    const alice = await rejoindre("1", "Alice");
    const comptes: Record<string, typeof alice> = {};
    for (const [i, nom] of noms.entries()) comptes[nom] = await rejoindre(String(i + 2), nom);
    const deck = deckDe(precons[0]!.id);
    const table = await new CentralClient({ url, token: comptes[noms[0]!]!.token }).createTable();
    const asseoir = async (nom: string) => {
      const c = new GameClient({ url: `ws://127.0.0.1:${serveur.port}/tables/${table.id}`, name: nom, autoReconnect: false, auth: comptes[nom]!.token });
      await c.connect();
      joueurs[nom] = c;
      return c;
    };
    for (const nom of noms) await asseoir(nom);
    const hote = joueurs[noms[0]!]!;
    regler(hote);
    app = await electron.launch({ args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${join(dossier, "app")}`, "--no-sandbox"] });
    const page = await app.firstWindow();
    page.on("dialog", (d) => void d.accept());
    await page.setViewportSize({ width: 1280, height: 720 }).catch(() => undefined);
    await page.evaluate(
      ([reglages, d]) => {
        localStorage.setItem("magic-trims.central", JSON.stringify(reglages));
        localStorage.setItem("magic-trims.animations", "off");
        localStorage.setItem("magic-trims.cardLang", JSON.stringify("en"));
        localStorage.setItem("magic-trims.decks", JSON.stringify([{ id: "d1", name: "Deck d'Alice", text: "", deck: d, updatedAt: Date.now() }]));
      },
      [{ url, token: alice.token, member: alice.member, group: alice.group }, deck] as const,
    );
    await page.reload();
    await page.getByRole("button", { name: "Rejoindre" }).click();
    await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
    await page.getByRole("row", { name: /Deck d.Alice/ }).first().click();
    // Même avec des réglages longs ou une petite fenêtre, le bouton reste à l'écran sans défiler.
    await expect(page.getByTestId("ready-button")).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Je suis prêt" }).click();
    for (const j of Object.values(joueurs)) {
      j.setDeck(deck);
      j.setReady(true);
    }
    await expect.poll(() => hote.lobby?.players.every((p) => p.isHost || p.ready)).toBe(true);
    hote.start();
    await page.getByRole("button", { name: /Garder \(/ }).click();
    for (const j of Object.values(joueurs)) await j.act({ type: "keepHand" });
    return { page, joueurs, asseoir, fermer };
  } catch (e) {
    await fermer();
    throw e;
  }
}

// Table à trois, tous avec le même commandant.
test("table en ligne à trois : joueur déconnecté signalé, vote, abandon, puis reprise de sa place", async () => {
  test.setTimeout(90_000);
  await mkdir(CAPTURES, { recursive: true });
  const { page, joueurs, asseoir, fermer } = await tableEnLigne(["Bruno", "Chloé"]);
  try {
    // Aucune blessure de commandant reçue : pas de pastille.
    await expect(page.getByTestId("blessures-commandant")).toHaveCount(0);
    await expect(page.getByTestId("joueur-deconnecte")).toHaveCount(0);
    // Sans chrono : la table dit qui elle attend après deux secondes, sauf à ce joueur lui-même.
    const aQui = (await page.getByTestId("turn-band").textContent())!;
    const attendu = ["Bruno", "Chloé"].find((n) => aQui.includes(n));
    await page.waitForTimeout(2_500);
    if (attendu) {
      await expect(page.locator(".player-header", { hasText: attendu }).getByTestId("joueur-attendu")).toBeVisible();
      await expect(page.getByTestId("touche-1")).toContainText(`Attend ${attendu}`);
    } else await expect(page.getByTestId("joueur-attendu")).toHaveCount(0);
    await page.screenshot({ path: join(CAPTURES, "39-joueur-attendu.png") });
    joueurs["Chloé"]!.close();
    await expect(page.locator(".player-header", { hasText: "Chloé" }).getByTestId("joueur-deconnecte")).toBeVisible();
    const vote = page.getByTestId("vote-deconnexion");
    await expect(vote).toContainText("0 pour attendre, 0 pour terminer (2 votants)");
    const [attendre, terminer] = [await vote.getByRole("button", { name: "Attendre" }).boundingBox(), await vote.getByRole("button", { name: "Mettre fin" }).boundingBox()];
    expect(Math.abs(attendre!.y - terminer!.y)).toBeLessThan(2);
    await page.screenshot({ path: join(CAPTURES, "40-joueur-deconnecte.png") });
    await vote.getByRole("button", { name: "Attendre" }).click();
    await expect(vote).toHaveCount(0);
    await asseoir("Chloé");
    await expect(page.getByTestId("joueur-deconnecte")).toHaveCount(0);

    await page.getByTestId("engrenage").click();
    await page.getByRole("button", { name: "Abandonner" }).click();
    await expect(page.getByText("éliminé (abandon)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Abandonner" })).toHaveCount(0);
    await page.screenshot({ path: join(CAPTURES, "41-elimine.png") });
    // De retour à l'accueil : reprendre sa place, sans « Regarder » à côté des joueurs de sa propre table.
    await page.getByTestId("engrenage").click();
    await page.getByRole("button", { name: "Quitter" }).click();
    await expect(page.getByRole("button", { name: "Reprendre ma place" })).toBeVisible();
    await expect(page.getByTestId("membres-en-ligne")).toContainText("Bruno · en partie");
    await expect(page.getByTestId("regarder-membre")).toHaveCount(0);
    await page.screenshot({ path: join(CAPTURES, "42-accueil-ma-table.png") });
  } finally {
    await fermer();
  }
});

// Géant à deux têtes : la main du coéquipier se consulte, les équipes gardent leur numéro du salon, le tour est partagé.
test("Géant à deux têtes : main du coéquipier, numéros d'équipe du salon, tour partagé", async () => {
  test.setTimeout(90_000);
  await mkdir(CAPTURES, { recursive: true });
  const { page, joueurs, fermer } = await tableEnLigne(["Bruno", "Chloé", "David"], (hote) => hote.configure({ mode: "twoHeadedGiant" }));
  try {
    // Salon : Bruno et Chloé équipe 1, David et Alice équipe 2.
    await expect(page.locator(".player-header", { hasText: "Bruno" }).getByText("équipe 1")).toBeVisible();
    const david = page.locator(".player-header", { hasText: "David" });
    await expect(david.getByText("équipe 2")).toBeVisible();
    await expect(david.getByText("coéquipier")).toBeVisible();
    await expect(page.getByTestId("turn-band")).toContainText(/À toi et David|Bruno et Chloé|Chloé et Bruno/);
    await expect(page.getByTestId("voir-main")).toHaveCount(1);
    await david.getByTestId("voir-main").click();
    await expect(page.getByRole("heading", { name: "Main de David" })).toBeVisible();
    await expect(page.locator(".zone-grid [data-card-name]")).toHaveCount(7);
    await page.screenshot({ path: join(CAPTURES, "43-main-coequipier.png") });
    await page.keyboard.press("Escape");
    for (const nom of ["Bruno", "Chloé"]) await joueurs[nom]!.act({ type: "concede" });
    await expect(page.getByTestId("fin-de-partie")).toContainText("Avec David.");
  } finally {
    await fermer();
  }
});
