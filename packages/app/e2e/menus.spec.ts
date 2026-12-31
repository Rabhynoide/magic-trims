import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { lancer, lancerAccueil, menuDeCarte, nouvellePartie, ouvrirDecks, type AppliLancee } from "./lancer-appli.js";
import { fakeDeck } from "../../core/test/helpers.js";
import { raccordEnCartes, choixHorsTour, coutsMotsCles, blocageMultiple, blocageDUnAutre, activableParTous, activerDepuisCommandement, ninjutsuCommandant, cibleParCouleur, archenemy, aventureExilee, badges, boardRempli, capacitesCreatures, cinqJoueurs, rangeeMixte, terrainsEngages, cadeau, dissimule, citadelle, exilCimetiere, jetDe, jetons, jetPiece, dePlanaire, paiement, planActif, grandeMain, joueurCharge, cibleAuto, cibleChoisie, cartesRevelees, ciblesFacultatives, finDePartie, conspiration, epuiser, eveil, fusion, nomEtType, payerPvMana, repliqueEngager, resterEngage, sansPayer, coutAlternatifCompose, motsClesCoutAlternatif, journalReplay, creatureEnX, mainTropPleine, coutFacultatif, coutFacultatifPermanent, offrande, modesJoueursDifferents, sacrificeFacultatif, cibleJoueurs, choixDonjon, miracle, ponder, voteEnCours, etiquettesSerrees, toursAdverses } from "./scenarios.js";


let appli: AppliLancee | null = null;
test.afterEach(async () => {
  await appli?.fermer();
  appli = null;
});

test("menu « en promettant un cadeau » (Wear Down)", async () => {
  appli = await lancer(cadeau());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /Lancer Wear Down/.test(e) && !/cadeau/.test(e))).toBe(true);
  expect(entrees.some((e) => /en promettant un cadeau/.test(e))).toBe(true);
  await appli.page.screenshot({ path: "e2e-captures/menu-cadeau.png" });
});

test("menu « avec éveil » (Planar Outburst)", async () => {
  appli = await lancer(eveil());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /avec éveil 4/.test(e))).toBe(true);
  await appli.page.screenshot({ path: "e2e-captures/menu-eveil.png" });
});

test("coûts « maîtrise de l'eau », « flétrir » et « preuves » : libellés, puis artefacts engagés pour payer (Foggy Swamp Vinebender)", async () => {
  appli = await lancer(coutsMotsCles());
  const { page, ids } = appli;
  const carte = (id: string) => page.locator(`[data-instance-id="${id}"]`).first();
  expect((await menuDeCarte(page, ids.preuves!)).join(" | ")).toMatch(/engager, rassembler des preuves 3/);
  await page.keyboard.press("Escape");
  expect((await menuDeCarte(page, ids.fletrir!)).join(" | ")).toMatch(/engager, mettre un marqueur -1\/-1 sur une créature que tu contrôles/);
  await page.keyboard.press("Escape");
  await menuDeCarte(page, ids.eau!);
  await page.getByTestId("menu-entree").filter({ hasText: /Activer \(maîtrise de l'eau \{?5\}?\)/ }).click();
  await expect(page.getByText(/artefact ou créature à engager \(maîtrise de l'eau/)).toBeVisible();
  await page.screenshot({ path: "e2e-captures/maitrise-eau.png" });
  await carte(ids.artefact1!).click();
  await carte(ids.artefact2!).click();
  await page.getByTestId("cible-passer").click();
  await expect(page.getByTestId("ciblage").filter({ hasText: "maîtrise de l'eau" })).toHaveCount(0);
  for (const id of [ids.artefact1!, ids.artefact2!]) await expect(carte(id)).toHaveClass(/tapped/);
});

test("menu « en payant le coût supplémentaire facultatif » (Voltage Surge : sacrifier un artefact)", async () => {
  appli = await lancer(coutFacultatif());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.join(" | ")).toMatch(/en payant le coût supplémentaire facultatif \(Sacrifier un\(e\) artefact/);
});

test("menu « en payant le coût supplémentaire facultatif » sur un permanent (Scaleguard Sentinels : révéler un Dragon)", async () => {
  appli = await lancer(coutFacultatifPermanent());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.join(" | ")).toMatch(/en payant le coût supplémentaire facultatif \(Révéler une carte Dragon/);
});

test("menu « avec offrande » (Blast-Furnace Hellkite : sacrifier un artefact, à vitesse d'éphémère)", async () => {
  appli = await lancer(offrande());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.join(" | ")).toMatch(/avec offrande \(sacrifier un permanent « Artifact »/);
});

test("menu « sans payer son coût » (Deflecting Swat avec un commandant)", async () => {
  appli = await lancer(sansPayer());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /sans payer son coût/.test(e))).toBe(true);
});

test("menu du coût alternatif composé (Gush : renvoyer deux Îles dans sa main)", async () => {
  appli = await lancer(coutAlternatifCompose());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /renvoyer 2 × .* dans ta main.*coût alternatif/.test(e))).toBe(true);
});

test("raccord payé en cartes (Veil of Secrecy : renvoyer une créature bleue), puis la cible du texte ajouté", async () => {
  appli = await lancer(raccordEnCartes());
  const { page, ids } = appli;
  page.on("dialog", (d) => void d.accept());
  await menuDeCarte(page, ids.sort!);
  await page.getByTestId("menu-entree").filter({ hasText: /Reach Through Mists/ }).first().click();
  await expect(page.getByText(/raccord.*renvoyer|renvoyer.*raccord/i).first()).toBeVisible();
  await page.locator(`[data-instance-id="${ids.oiseau}"]`).first().click();
  await page.screenshot({ path: "e2e-captures/raccord-cible.png" });
  await page.locator(`[data-instance-id="${ids.ours}"]`).first().click();
  // Le corbeau est revenu en main (Veil of Secrecy y reste) et le sort est sur la pile.
  await expect(page.getByText(/MAIN \(4\)/i)).toBeVisible();
});

test("menu des mots-clés à coût alternatif : sneak, web-slinging, freerunning, puis mayhem depuis le cimetière", async () => {
  appli = await lancer(motsClesCoutAlternatif());
  const { page, ids } = appli;
  const entree = (texte: RegExp) => page.getByTestId("menu-entree").filter({ hasText: texte });
  // Hors de l'étape de déclaration des bloqueurs, sans blessures d'un Assassin : entrées présentes mais grisées.
  await menuDeCarte(page, ids.karai!);
  await expect(entree(/avec sournoiserie \(sneak\).*renvoyer 1 × .*non bloqué/)).toBeDisabled();
  await page.keyboard.press("Escape");
  await menuDeCarte(page, ids.detection!);
  await expect(entree(/avec course libre \(freerunning\) renvoyer 1 ×/)).toBeDisabled();
  await page.keyboard.press("Escape");
  // Sort et terrain défaussés ce tour : lancés ou joués depuis le cimetière.
  await page.locator('[data-zone="graveyard"][data-owner="p1"]').click();
  await menuDeCarte(page, ids.oscorp!);
  await expect(entree(/Jouer Oscorp Industries.*mayhem/)).toBeEnabled();
  // Échap ferme aussi la fenêtre du cimetière : on la rouvre.
  await page.keyboard.press("Escape");
  await page.locator('[data-zone="graveyard"][data-owner="p1"]').click();
  await menuDeCarte(page, ids.bolt!);
  await expect(entree(/avec chaos \(mayhem\).*depuis le cimetière/)).toBeEnabled();
  await page.screenshot({ path: "e2e-captures/menu-mayhem.png" });
});

test("lancer pour le coût de web-slinging : la créature engagée à renvoyer se choisit, puis le sort part sur la pile", async () => {
  appli = await lancer(motsClesCoutAlternatif());
  await appli.page.getByTestId("bouton-journal").click();
  const { page, ids } = appli;
  await menuDeCarte(page, ids.spider!);
  await page.screenshot({ path: "e2e-captures/menu-web-slinging.png" });
  await page.getByTestId("menu-entree").filter({ hasText: /avec lancer de toile \(web-slinging\)/ }).click();
  await expect(page.getByText(/renvoyer 1 × .* dans ta main/).first()).toBeVisible();
  await page.screenshot({ path: "e2e-captures/choix-web-slinging.png" });
  await page.locator(`[data-instance-id="${ids.ours}"]`).first().click();
  await expect(page.getByText(/lancer de toile \(web-slinging\) \{?R/).or(page.getByText(/lance.*Scarlet Spider, Ben Reilly/)).first()).toBeVisible();
  await expect(page.getByText(/MAIN \(4\)/i)).toBeVisible();
});

test("menu « en PV » depuis le dessus de la bibliothèque (Bolas's Citadel)", async () => {
  appli = await lancer(citadelle());
  // La carte du dessus (visible grâce à la Citadelle) se trouve dans « Cartes connues ».
  await appli.page.getByTestId("cartes-connues").click();
  const entrees = await menuDeCarte(appli.page, appli.ids.dessus!);
  expect(entrees.some((e) => /dessus de la bibliothèque/.test(e))).toBe(true);
});

test("badges d'effets temporaires (+2/+2 et vol)", async () => {
  appli = await lancer(badges());
  const carte = appli.page.locator(`[data-instance-id="${appli.ids.ours}"]`).first();
  const textes = await carte.getByTestId("badge-effet").allTextContents();
  // Le vol gagné est montré par son icône, plus par un badge écrit.
  expect(textes).toEqual(["+2/+2"]);
  await expect(carte.locator('[data-testid="mot-cle"][data-kind="flying"]')).toHaveCount(1);
});

test("icônes de capacités sur les vignettes, avec « +N » au-delà de la place", async () => {
  appli = await lancer(capacitesCreatures());
  const carte = (id: string) => appli!.page.locator(`[data-instance-id="${id}"]`).first();
  const icones = (id: string) => carte(id).getByTestId("mot-cle");
  await expect(icones(appli.ids.ange!)).toHaveCount(3);
  await expect(icones(appli.ids.rat!)).toHaveAttribute("data-kind", "deathtouch");
  await expect(carte(appli.ids.dragon!).getByTestId("mot-cle-reste")).toBeVisible();
  await expect(icones(appli.ids.ours!)).toHaveCount(0);
  await appli.page.screenshot({ path: "e2e-captures/capacites.png" });
});

test("menu « fusionnée » (Gallifrey Falls // No More)", async () => {
  appli = await lancer(fusion());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /Lancer Gallifrey Falls \/\/ No More fusionnée/.test(e))).toBe(true);
  expect(entrees.some((e) => /Lancer No More/.test(e))).toBe(true);
  await appli.page.screenshot({ path: "e2e-captures/menu-fusion.png" });
});

test("menu « Ne pas dégager à l'étape de dégagement » (The Pandorica)", async () => {
  appli = await lancer(resterEngage());
  const entrees = await menuDeCarte(appli.page, appli.ids.pandorica!);
  expect(entrees.some((e) => /Ne pas dégager à l'étape de dégagement/.test(e))).toBe(true);
  await appli.page.screenshot({ path: "e2e-captures/menu-rester-engage.png" });
});

test("menu d'une capacité activable par tous sur la carte d'un adversaire (Flailing Ogre)", async () => {
  appli = await lancer(activableParTous());
  const entrees = await menuDeCarte(appli.page, appli.ids.ogre!);
  expect(entrees.filter((e) => /Activer \(.*capacité activable par tous/.test(e)).length).toBe(2);
});

test("capacité activée depuis la zone de commandement (Derevi) : proposée au menu, puis Derevi arrive en jeu", async () => {
  appli = await lancer(activerDepuisCommandement());
  await appli.page.getByTestId("bouton-journal").click();
  const { page, ids } = appli;
  const entrees = await menuDeCarte(page, ids.derevi!);
  expect(entrees.filter((e) => /^Activer/.test(e))).toHaveLength(1);
  await page.screenshot({ path: "e2e-captures/menu-zone-commandement.png" });
  await page.getByTestId("menu-entree").filter({ hasText: /^Activer/ }).click();
  await expect(page.getByText(/active Derevi, Empyrial Tactician/).first()).toBeVisible();
});

test("ninjutsu de commandant (Yuriko, #1068) : l'attaquant non bloqué se choisit sur la table, puis revient en main", async () => {
  appli = await lancer(ninjutsuCommandant());
  await appli.page.getByTestId("bouton-journal").click();
  const { page, ids } = appli;
  await menuDeCarte(page, ids.yuriko!);
  await page.getByTestId("menu-entree").filter({ hasText: /^Activer/ }).click();
  const bandeau = page.getByTestId("ciblage").filter({ hasText: "Yuriko" });
  await expect(bandeau).toBeVisible();
  // Au centre : l'attaquant est engagé, donc pivoté.
  await page.locator(`[data-instance-id="${ids.ours}"]`).first().click();
  await expect(bandeau).toBeHidden();
  await expect(page.getByText(/en renvoyant en main Ours/).first()).toBeVisible();
});

test("« Counter target blue spell » (Red Elemental Blast) : un sort vert de la pile n'est pas cliquable, un bleu l'est", async () => {
  appli = await lancer(cibleParCouleur());
  await appli.page.getByTestId("bouton-journal").click();
  const { page, ids } = appli;
  await page.locator(`[data-instance-id="${ids.contre}"]`).first().dblclick();
  const bandeau = page.getByTestId("ciblage").filter({ hasText: "Contre rouge" });
  await expect(bandeau).toBeVisible();
  await page.locator(`[data-instance-id="${ids.vert}"]`).first().click({ position: { x: 6, y: 6 } });
  await expect(bandeau).toBeVisible();
  await page.locator(`[data-instance-id="${ids.bleu}"]`).first().click({ position: { x: 6, y: 6 } });
  await expect(bandeau).toBeHidden();
  await expect(page.getByText(/lance Contre rouge/).first()).toBeVisible();
});

test("bandeau du choix du nom et du type (Psychic Paper)", async () => {
  appli = await lancer(nomEtType());
  const bandeau = appli.page.getByTestId("name-type-banner");
  await expect(bandeau).toBeVisible();
  await expect(appli.page.getByRole("button", { name: /Choisir le nom et le type/ })).toBeVisible();
  await appli.page.screenshot({ path: "e2e-captures/bandeau-nom-type.png" });
});

test("case « Épuiser » en déclarant les attaquants (Clockwork Droid)", async () => {
  appli = await lancer(epuiser());
  await appli.page.locator(`[data-instance-id="${appli.ids.droid}"]`).first().click();
  await expect(appli.page.getByLabel("Épuiser Clockwork Droid")).toBeVisible();
  await appli.page.screenshot({ path: "e2e-captures/case-epuiser.png" });
});

test("blocage de deux attaquants par la même créature (Night Market Guard) : les deux blocages prévus, puis déclarés", async () => {
  appli = await lancer(blocageMultiple());
  const { page, ids } = appli;
  const carte = (id: string) => page.locator(`[data-instance-id="${id}"]`).first();
  await carte(ids.garde!).click();
  await carte(ids.a!).click();
  await expect(page.getByTestId("blocage-prevu")).toHaveCount(1);
  // Elle reste choisie : le second attaquant s'ajoute, sans remplacer le premier.
  await expect(page.getByTestId("combat")).toContainText("encore 1");
  await carte(ids.b!).click();
  await expect(page.getByTestId("blocage-prevu")).toHaveCount(2);
  // Un trait par blocage prévu, avant même de les déclarer.
  await expect(page.locator(".combat-arrows .combat-blocked")).toHaveCount(2);
  await page.screenshot({ path: "e2e-captures/blocage-multiple.png" });
  await page.getByRole("button", { name: "Bloquer (2)" }).click();
  await expect(carte(ids.garde!)).toContainText("bloque Ours et Ours");
});

test("blocages choisis pour un adversaire (Brutal Hordechief) : ses créatures se choisissent sur la table", async () => {
  appli = await lancer(blocageDUnAutre());
  const { page, ids } = appli;
  const carte = (id: string) => page.locator(`[data-instance-id="${id}"]`).first();
  await expect(page.getByTestId("combat")).toContainText("Tu choisis les blocages");
  await carte(ids.garde!).click();
  await carte(ids.ours!).click();
  await expect(page.getByTestId("blocage-prevu")).toHaveCount(1);
  await page.screenshot({ path: "e2e-captures/blocage-d-un-autre.png" });
  await page.getByRole("button", { name: "Bloquer (1)" }).click();
  await expect(carte(ids.garde!)).toContainText("bloque Ours");
});

test("menu « avec conspiration » donnée par Rassilon (sort exilé)", async () => {
  appli = await lancer(conspiration());
  // La carte exilée se voit en ouvrant la pile « Exil » de son joueur.
  await appli.page.getByTitle("Exil : clic pour voir").filter({ hasText: "Exil 1" }).click();
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /avec conspiration/.test(e))).toBe(true);
  await appli.page.screenshot({ path: "e2e-captures/menu-conspiration.png" });
});

test("menu « avec réplique » en engageant un Dalek (Exterminate!)", async () => {
  appli = await lancer(repliqueEngager());
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /Lancer Exterminate! avec réplique \(engager un Dalek/.test(e))).toBe(true);
});

test("menu « Retourner face visible » d'une créature dissimulée (Ransom Note)", async () => {
  appli = await lancer(dissimule());
  const entrees = await menuDeCarte(appli.page, appli.ids.ours!);
  expect(entrees.some((e) => /Retourner face visible pour \{1\}\{G\}/.test(e))).toBe(true);
});

test("bouton « 1 PV → {C} » de Channel (Yavimaya Bloomsage)", async () => {
  appli = await lancer(payerPvMana());
  const bouton = appli.page.getByTestId("payer-pv-mana");
  await expect(bouton).toBeVisible();
  await bouton.click();
  await expect(appli.page.getByLabel("Mana incolore : 1")).toBeVisible();
  await appli.page.screenshot({ path: "e2e-captures/bouton-pv-mana.png" });
});

test("menu « Lancer Beanstalk Giant (aventure) » depuis l'exil, sans relancer l'Aventure (715.3d)", async () => {
  appli = await lancer(aventureExilee());
  await appli.page.getByTitle("Exil : clic pour voir").filter({ hasText: "Exil 1" }).click();
  const entrees = await menuDeCarte(appli.page, appli.ids.sort!);
  expect(entrees.some((e) => /Lancer Beanstalk Giant .*\(aventure\)/.test(e))).toBe(true);
  expect(entrees.some((e) => /Fertile Footsteps/.test(e))).toBe(false);
  await appli.page.screenshot({ path: "e2e-captures/menu-aventure.png" });
});

test("plusieurs cartes du cimetière choisies dans une seule fenêtre, un seul Valider (coût « Exile three cards »)", async () => {
  appli = await lancer(exilCimetiere());
  const { page } = appli;
  await menuDeCarte(page, appli.ids.oculus!);
  await page.getByTestId("menu-entree").filter({ hasText: /Activer/ }).first().click();
  const fenetre = page.locator(".fenetre-choix");
  await expect(page.getByTestId("choix-cartes")).toContainText("Choisis 3 × carte de ton cimetière à exiler");
  const valider = page.getByTestId("touche-1");
  const cartes = fenetre.locator(".zone-grid [data-testid=carte]");
  await expect(cartes).toHaveCount(4);
  await cartes.nth(0).click();
  await cartes.nth(1).click();
  await expect(valider).toContainText("2 sur 3");
  await expect(valider).toBeDisabled();
  // Bascule : un second clic désélectionne.
  await cartes.nth(1).click();
  await expect(valider).toContainText("1 sur 3");
  await cartes.nth(1).click();
  await cartes.nth(2).click();
  await expect(valider).toContainText("3 sur 3");
  await page.screenshot({ path: "e2e-captures/selection-multiple-cimetiere.png" });
  await valider.click();
  await expect(fenetre).toHaveCount(0);
});

test("bouton « Traduire mes decks à l'avance » sur l'accueil", async () => {
  appli = await lancer(cadeau(), async (page) => {
    const bouton = page.getByTestId("traduire-decks");
    await expect(bouton).toBeVisible();
    // Dossier de données vide : aucun deck à traduire.
    await expect(bouton).toBeDisabled();
  });
});

test("bouton « Signaler un bug » en partie : capture, contexte et rapport enregistré sur le PC sans serveur", async () => {
  appli = await lancer(cadeau());
  const page = appli.page;
  // L'appli ouvre le dossier du rapport : sous Linux (CI), le gestionnaire de fichiers lancé empêchait sa fermeture.
  await appli.app.evaluate(({ shell }) => {
    shell.openPath = async () => "";
  });
  await page.getByTestId("engrenage").click();
  await page.getByTestId("signaler-bug").click();
  await expect(page.getByText("Joindre cette capture")).toBeVisible();
  await expect(page.getByText(/le journal complet de la partie/)).toBeVisible();
  // Sans connexion au serveur du groupe : pas d'envoi Discord, seulement l'enregistrement local.
  await expect(page.getByTestId("bug-envoyer")).toBeDisabled();
  await page.getByTestId("bug-titre").fill("Wear Down ne détruit rien");
  await page.getByTestId("bug-observe").fill("Rien n'est détruit");
  await page.screenshot({ path: "e2e-captures/signaler-bug.png" });
  await page.getByRole("button", { name: "Enregistrer sur ce PC" }).click();
  await expect(page.getByText(/Rapport enregistré/)).toBeVisible();
  const userData = await appli.app.evaluate(({ app }) => app.getPath("userData"));
  const racine = join(userData, "rapports-bugs");
  const [dossier] = await readdir(racine);
  const fichiers = (await readdir(join(racine, dossier!))).sort();
  expect(fichiers[0]).toBe("capture.png");
  expect(fichiers[1]).toMatch(/^journal-partie-bug-.*\.json$/);
  expect(fichiers[2]).toBe("rapport-bug.json");
  const rapport = JSON.parse(await readFile(join(racine, dossier!, "rapport-bug.json"), "utf8"));
  expect(rapport).toMatchObject({ titre: "Wear Down ne détruit rien", mode: "solo", contexte: { ecran: "partie" } });
  expect(rapport.contexte.tour).toBeGreaterThan(0);
});

test("frise du tour entre les boards : étape en cours, saut d'étape, plus de barre en bas", async () => {
  appli = await lancer(eveil());
  const frise = appli.page.getByTestId("turn-band");
  await expect(frise).toContainText("Tour 1");
  await expect(frise.locator(".turn-step")).toHaveCount(12);
  await expect(frise.locator('[aria-current="step"]')).toHaveText("Principale");
  await expect(appli.page.locator(".phase-bar")).toHaveCount(0);
  await expect(frise.locator(".turn-band-owner, .turn-band-steps").first()).not.toContainText("priorité");
  await expect(frise.locator(".turn-band-steps")).not.toContainText("priorité");
  // Barre du bas : plus de « Tour N · mode » ni de boutons de dé.
  await expect(appli.page.locator(".toolbar")).not.toContainText("Dé 6");
  await expect(appli.page.locator(".toolbar")).not.toContainText("Chacun pour soi");
  // La frise se trouve aux 3/5 de la hauteur de la fenêtre en partant du bas (demande du user).
  const boite = (await frise.boundingBox())!;
  const hauteur = appli.page.viewportSize()?.height ?? (await appli.page.evaluate("innerHeight") as number);
  const depuisLeBas = (hauteur - (boite.y + boite.height / 2)) / hauteur;
  expect(Math.abs(depuisLeBas - 0.6)).toBeLessThan(0.02);
  await appli.page.screenshot({ path: "e2e-captures/frise-tour.png" });
  // Les étapes ne bougent pas quand l'étape en cours change (cases de largeur égale).
  const positions = () => frise.locator(".turn-step").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  const avant = await positions();
  // Un clic sur une étape où l'on peut répondre pose puis retire l'arrêt (plus de saut d'étape).
  const entretien = frise.getByTestId("frise-upkeep");
  const etat = (await entretien.getAttribute("aria-pressed")) === "true";
  await entretien.click();
  await expect(entretien).toHaveAttribute("aria-pressed", String(!etat));
  await entretien.click();
  await expect(entretien).toHaveAttribute("aria-pressed", String(etat));
  await expect(frise.getByTestId("frise-main2")).toBeDisabled();
  // Boutons à raccourci du bas : largeur fixe, aucun libellé coupé, et rien ne bouge quand celui de la touche 1 change.
  const touches = appli.page.locator(".toolbar .key-button");
  const placesTouches = () => touches.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; }));
  const coupes = () => touches.locator(".key-button-label").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  const placesAvant = await placesTouches();
  expect(await coupes()).toEqual([]);
  // La touche 1 (bouton « OK / Passer ») avance à l'étape suivante.
  await appli.page.getByTestId("touche-1").click();
  await expect(frise.locator('[aria-current="step"]')).toHaveAttribute("title", /combat/i);
  // Début de combat : le bouton rappelle qu'on ne pourra plus agir avant de déclarer ses attaquants (508.1, #1216).
  await expect(appli.page.getByTestId("touche-1")).toContainText("dernier moment pour agir avant l'attaque");
  if (process.env.CAPTURE) await appli.page.screenshot({ path: process.env.CAPTURE });
  expect(await positions()).toEqual(avant);
  expect(await placesTouches()).toEqual(placesAvant);
  expect(await coupes()).toEqual([]);
  // Les autres libellés fixes de la touche 1 tiennent aussi dans sa largeur (les noms de joueur peuvent finir en « … »).
  const coupesTouche1 = await appli.page.getByTestId("touche-1").locator(".key-button-label").evaluate((e) => {
    const libelles = ["OK / Passer", "Passer la priorité", "Passer (pas de réponse)"];
    return libelles.filter((t) => { e.textContent = t; return e.scrollWidth > e.clientWidth; }).map((t) => `${t} (${e.scrollWidth} > ${e.clientWidth} px)`);
  });
  expect(coupesTouche1).toEqual([]);
});

test("ses zones en 2 × 2 au format carte ; celles des adversaires en puces dans leur bandeau", async () => {
  appli = await lancer(eveil());
  const moi = appli.page.locator(".player-area.mine");
  const cases = moi.locator(".side-zones > *");
  await expect(cases).toHaveCount(4);
  const [bib, cmd, cim, exil] = await Promise.all([0, 1, 2, 3].map(async (i) => (await cases.nth(i).boundingBox())!));
  for (const b of [bib!, cmd!, cim!, exil!]) expect(Math.abs(b.width / b.height - 63 / 88)).toBeLessThan(0.02);
  // Bibliothèque | Commandement, puis Cimetière | Exil.
  expect(Math.abs(cim!.x - bib!.x)).toBeLessThan(1);
  expect(Math.abs(exil!.x - cmd!.x)).toBeLessThan(1);
  expect(Math.abs(cmd!.y - bib!.y)).toBeLessThan(1);
  expect(cim!.y).toBeGreaterThan(bib!.y);
  // La colonne (zones, portrait, nom) tient dans la zone du joueur.
  const zone = (await moi.boundingBox())!;
  const bandeau = (await moi.locator(".bandeau").boundingBox())!;
  expect(bandeau.y + bandeau.height).toBeLessThanOrEqual(zone.y + zone.height + 1);
  await expect(moi.locator('.command-zone [data-testid="carte"]')).toHaveCount(1);
  // Adversaire : pas de cases, des puces cliquables.
  const adversaire = appli.page.locator(".player-area.compact");
  await expect(adversaire.locator(".side-zones")).toHaveCount(0);
  await expect(adversaire.locator(".puce-command")).toBeVisible();
  await adversaire.locator(".puce-command").click();
  await expect(appli.page.locator('.modal [data-testid="carte"]')).toHaveCount(1);
  await appli.page.screenshot({ path: "e2e-captures/bandeaux.png" });
});

test("vignettes du champ de bataille : leur taille suit le remplissage", async () => {
  const largeur = async (n: number) => {
    appli = await lancer(boardRempli(n));
    const cartes = appli.page.locator('.player-area.mine .battlefield [data-testid="carte"]');
    await expect(cartes).toHaveCount(n);
    // Toutes les créatures tiennent sur une ligne (une fois la taille de la zone mesurée).
    await expect
      .poll(async () => cartes.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)).join()))
      .toBe(Array(n).fill(await cartes.first().evaluate((e) => Math.round(e.getBoundingClientRect().top))).join());
    const b = (await cartes.first().boundingBox())!;
    // Des vignettes : illustration recadrée, nom au-dessus.
    await expect(cartes.first()).toHaveClass(/vignette/);
    await expect(cartes.first().locator(".vignette-nom")).toBeVisible();
    // Cartes centrées dans leur rangée.
    const zone = (await appli.page.locator(".player-area.mine .battlefield-row").first().boundingBox())!;
    const fin = (await cartes.last().boundingBox())!;
    expect(Math.abs(b.x - zone.x - (zone.x + zone.width - (fin.x + fin.width)))).toBeLessThan(4);
    await appli.page.screenshot({ path: `e2e-captures/board-rempli-${n}.png` });
    await appli.fermer();
    appli = null;
    return b.width;
  };
  const peu = await largeur(2);
  const beaucoup = await largeur(12);
  expect(beaucoup).toBeLessThan(peu);
});

test("colonne du journal : couleurs, zoom au survol d'un nom de carte, ouvrir / fermer", async () => {
  appli = await lancer(boardRempli(2));
  const page = appli.page;
  const journal = page.getByTestId("journal");
  // Fermé par défaut : le bouton « Journal » de la frise l'ouvre.
  await expect(journal).toHaveCount(0);
  await page.getByTestId("bouton-journal").click();
  await expect(journal).toBeVisible();
  await expect(page.locator(".preview")).toHaveCount(0);
  await expect(page.locator(".sidebar .chat, .sidebar-chat")).toHaveCount(0);
  await expect(journal.locator(".log-player").first()).toBeVisible();
  const nom = journal.locator(".log-card", { hasText: "Ours" }).first();
  await expect(nom).toBeVisible();
  await nom.hover();
  await expect(page.locator(".card-zoom")).toBeVisible();
  await page.screenshot({ path: "e2e-captures/journal.png" });
  // Fermer : la table prend toute la largeur ; rouvrir.
  const table = (await page.getByTestId("table").boundingBox())!.width;
  await page.getByTestId("bouton-journal").click();
  await expect(journal).toHaveCount(0);
  await expect.poll(async () => (await page.getByTestId("table").boundingBox())!.width).toBeGreaterThan(table + 200);
  await page.getByTestId("bouton-journal").click();
  await expect(page.getByTestId("journal")).toBeVisible();
  // Largeur à la souris : on tire le bord gauche du journal vers la gauche.
  const avant = (await page.locator(".sidebar").boundingBox())!;
  const poignee = (await page.getByTestId("poignee-journal").boundingBox())!;
  await page.mouse.move(poignee.x + poignee.width / 2, poignee.y + 200);
  await page.mouse.down();
  await page.mouse.move(poignee.x - 150, poignee.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await page.locator(".sidebar").boundingBox())!.width).toBeGreaterThan(avant.width + 100);
  // Cartes en main : 23 % de la hauteur de la fenêtre.
  const hauteur = page.viewportSize()?.height ?? (await page.evaluate("innerHeight") as number);
  // Hauteur de mise en page : en éventail, la boîte affichée est inclinée.
  const main = { height: await page.locator('.hand-cards [data-testid="carte"]').first().evaluate((e) => (e as unknown as { offsetHeight: number }).offsetHeight) };
  expect(Math.abs(main.height - Math.min(Math.max(hauteur * 0.23, 110), 291))).toBeLessThan(2);
});

test("terrains engagés : aucun chevauchement dans la rangée", async () => {
  appli = await lancer(terrainsEngages());
  const cartes = appli.page.locator('.player-area.mine .battlefield-row.lands [data-testid="carte"]');
  await expect(cartes).toHaveCount(6);
  await expect(appli.page.locator(".player-area.mine .battlefield-row.lands .card.tapped")).toHaveCount(4);
  // Boîtes visibles (après rotation), triées de gauche à droite : chacune finit avant la suivante.
  await expect
    .poll(async () => {
      const boites = (await cartes.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right]))).sort((a, b) => a[0]! - b[0]!);
      return boites.every((b, i) => i === 0 || boites[i - 1]![1]! <= b[0]! + 0.5);
    })
    .toBe(true);
  await appli.page.screenshot({ path: "e2e-captures/terrains-engages.png" });
});

test("accueil : cartes gérées / légales en Commander après la version, sans l'ancienne devise", async () => {
  appli = await lancer(cadeau(), async (page) => {
    await expect(page.getByTestId("cartes-gerees")).toHaveText(/^[\d\s  ]+ \/ [\d\s  ]+ cartes gérées$/);
    const ligne = page.locator(".hp-heros footer");
    await expect(ligne).toContainText(/Version .*moteur \d+ · /);
    await expect(ligne).not.toContainText("Commander entre amis");
  });
});

test("salon : sleeve du deck (couleurs du commandant par défaut, autre choix, vu dans la liste des joueurs)", async () => {
  const deck = fakeDeck("Sleeve");
  deck.commanders[0]!.colorIdentity = ["U", "W"];
  appli = await lancerAccueil({
    "magic-trims.decks": [{ id: "deck-sleeve", name: "Deck bleu-blanc", text: "", deck, importedAt: 0 }],
    "magic-trims.selectedDeck": "deck-sleeve",
  });
  const { page } = appli;
  await nouvellePartie(page);
  const choix = page.getByTestId("choix-sleeve");
  await expect(choix).toBeVisible({ timeout: 20_000 });
  // Par défaut : l'identité du commandant (ordre WUBRG), dans l'aperçu et dans la liste des joueurs.
  await expect(choix).toHaveValue("");
  await expect(choix.locator("option").first()).toHaveText("Couleurs du commandant : Blanc-bleu (WU)");
  await expect(page.getByTestId("apercu-sleeve")).toHaveAttribute("data-sleeve", "couleurs-WU");
  const maLigne = page.locator('[data-testid^="sleeve-"]').first();
  await expect(maLigne).toHaveAttribute("data-sleeve", "couleurs-WU");
  // 32 identités fournies, des motifs et l'import d'une image.
  await expect(choix.locator('option[value^="couleurs-"]')).toHaveCount(32);
  await expect(choix.locator('option[value="importer"]')).toHaveText("Importer une image…");
  await choix.selectOption("couleurs-BRG");
  await expect(page.getByTestId("apercu-sleeve")).toHaveAttribute("data-sleeve", "couleurs-BRG");
  // Transmis à l'hôte : la liste des joueurs (ce que voient les autres) suit.
  await expect(maLigne).toHaveAttribute("data-sleeve", "couleurs-BRG");
  // L'image fournie est bien chargée (fichier embarqué dans l'appli).
  await expect(page.getByTestId("apercu-sleeve")).toHaveCSS("background-image", /BRG[^"]*\.webp/);
  await page.locator(".lobby").screenshot({ path: "e2e-captures/salon-sleeve.png" });
});

test("fond de table : « Par défaut », pierre, bois et image perso ; l'image est appliquée à la table", async () => {
  appli = await lancer(eveil());
  const { page } = appli;
  await page.getByTestId("engrenage").click();
  const choix = page.getByTestId("reglage-fond");
  await expect(choix.locator("option")).toHaveText(["Par défaut", "Donjon en pierre", "Taverne en bois", "Mon image…"]);
  const table = page.getByTestId("table");
  await expect(table).not.toHaveCSS("background-image", /\.webp/);
  await choix.selectOption("wood");
  await expect(table).toHaveCSS("background-image", /wood[^"]*\.webp/);
  await choix.selectOption("stone");
  await expect(table).toHaveCSS("background-image", /stone[^"]*\.webp/);
  // Le panneau couvre la table : un clic dessus ne le ferme pas, un clic ailleurs ou Échap oui.
  await expect(choix).toBeVisible();
  await page.getByTestId("turn-band").click({ position: { x: 5, y: 5 } });
  await expect(choix).toBeHidden();
  await page.getByTestId("engrenage").click();
  await expect(choix).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(choix).toBeHidden();
  // Échap aussitôt après l'ouverture n'est pas perdu.
  await page.getByTestId("engrenage").evaluate(async (e) => {
    (e as unknown as { click(): void }).click();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    const Touche = (globalThis as unknown as { KeyboardEvent: new (type: string, init: object) => Event }).KeyboardEvent;
    e.dispatchEvent(new Touche("keydown", { key: "Escape", bubbles: true }));
  });
  await page.waitForTimeout(200);
  await expect(choix).toBeHidden();
});

test("pile masquable : « Masquer » cache la fenêtre de pile, « Afficher » la ramène", async () => {
  appli = await lancer(jetDe());
  const { page } = appli;
  await menuDeCarte(page, appli.ids.rouleur!);
  await page.getByTestId("menu-entree").filter({ hasText: /Activer/ }).first().click();
  const boite = page.locator(".center-stack-box");
  await expect(boite).toBeVisible();
  await page.getByTestId("pile-masquer").click();
  await expect(boite).toHaveCount(0);
  await page.getByTestId("pile-afficher").click();
  await expect(boite).toBeVisible();
});

test("jet de dé visuel : le d20 roule puis s'arrête sur le résultat du journal", async () => {
  appli = await lancer(jetDe());
  const { page } = appli;
  await menuDeCarte(page, appli.ids.rouleur!);
  await page.getByTestId("menu-entree").filter({ hasText: /Activer/ }).first().click();
  // La capacité est sur la pile : Alice passe la priorité, l'adversaire aussi (bot ou scénario), elle se résout.
  await page.getByRole("button", { name: /Passer la priorité/ }).first().click();
  const de = page.getByTestId("de-visuel");
  await expect(de).toBeVisible();
  await expect(de).toHaveAttribute("data-faces", "20");
  await expect(de).toHaveAttribute("data-etat", "roule");
  await expect(de).toHaveAttribute("data-etat", "arrete");
  // Le chiffre affiché est celui que le moteur a tiré et écrit dans la bande de la table.
  const resultat = await de.getAttribute("data-resultats");
  expect(resultat).toMatch(/^\d+$/);
  await expect(page.locator(".turn-band-event")).toContainText(`d20 → ${resultat}`);
  await expect(de.locator("text")).toHaveText(resultat!);
  await page.screenshot({ path: "e2e-captures/jet-de.png" });
});

test("jetons : le vrai visuel officiel quand il existe, le visuel générique sinon", async () => {
  appli = await lancer(jetons());
  const { page } = appli;
  const jeton = (nom: string) => page.locator(`[data-testid="carte"][data-card-name="${nom}"]`).first();
  // Les images officielles sont celles de Scryfall (Soldier, Treasure) ; le 13/13 vert n'existe pas : pas d'image, le nom générique.
  await expect(jeton("Soldier").locator("img")).toHaveAttribute("src", /^https:\/\/cards\.scryfall\.io\/art_crop\/front\//);
  await expect(jeton("Treasure").locator("img")).toHaveAttribute("src", /^https:\/\/cards\.scryfall\.io\/art_crop\/front\//);
  await expect(jeton("Shapeshifter").locator("img")).toHaveCount(0);
  await expect(jeton("Shapeshifter").locator(".vignette-nom")).toHaveText("Shapeshifter");
});

test("modes à viser un joueur différent (Balor) : pas plus de modes cochés que d'adversaires", async () => {
  appli = await lancer(modesJoueursDifferents());
  const { page } = appli;
  await expect(page.getByText("Choisis de 1 à 2 modes. Chaque mode vise un joueur différent.")).toBeVisible();
  const cases = page.locator(".modes-list input");
  await expect(cases).toHaveCount(3);
  for (let i = 0; i < 3; i++) await cases.nth(i).click();
  await expect(page.locator(".modes-list input:checked")).toHaveCount(2);
  await page.screenshot({ path: "e2e-captures/modes-joueurs-differents.png" });
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(cases).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("cible choisie d'office : la source, la cible et la bande s'affichent même si la capacité se résout aussitôt", async () => {
  appli = await lancer(cibleAuto());
  const { page } = appli;
  await page.getByRole("button", { name: /Passer/ }).first().click();
  const bande = page.getByTestId("cible-auto");
  await expect(bande).toBeVisible();
  await expect(bande).toContainText("Sentinelle du caveau");
  await expect(bande).toContainText("seule cible possible");
  await expect(bande.locator(".auto-aim-line")).toHaveAttribute("data-source", appli.ids.sentinelle!);
  // La source du plateau est cernée et l'adversaire visé aussi (même si la pile est déjà vide).
  await expect(page.locator(`[data-instance-id="${appli.ids.sentinelle}"]`).first()).toHaveAttribute("data-auto-vise", "source");
  await expect(page.locator("[data-player-id][data-auto-vise=cible]")).toHaveCount(1);
  await page.screenshot({ path: "e2e-captures/cible-auto.png" });
  // Elle disparaît d'elle-même.
  await expect(bande).toBeHidden({ timeout: 6000 });
});

test("cible choisie par le joueur : la bande la montre sans dire que c'était la seule possible", async () => {
  appli = await lancer(cibleChoisie());
  const { page } = appli;
  await page.getByRole("button", { name: /Passer/ }).first().click();
  // Passer serait refusé tant que la cible n'est pas choisie : le gros bouton cède sa place à la consigne.
  await expect(page.getByTestId("touche-1")).toHaveCount(0);
  await expect(page.locator(".gros-consigne")).toHaveText("Clique sur un portrait doré");
  await page.getByRole("button", { name: "Cibler" }).first().click();
  const bande = page.getByTestId("cible-auto");
  await expect(bande).toContainText("Sentinelle du caveau");
  await page.screenshot({ path: "e2e-captures/cible-choisie.png" });
  await expect(bande).not.toContainText("seule cible possible");
});

test("cartes révélées : le panneau reste dans la colonne de droite et ne couvre aucune carte en jeu", async () => {
  appli = await lancer(cartesRevelees());
  const { page } = appli;
  for (const taille of [{ width: 1920, height: 1080 }, { width: 1024, height: 680 }]) {
    await page.setViewportSize(taille);
    const panneau = page.getByTestId("reveal-panel");
    await page.screenshot({ path: `e2e-captures/cartes-revelees-${taille.width}.png` });
    await expect(panneau.locator('[data-testid="carte"]')).toHaveCount(3);
    const boite = (await panneau.boundingBox())!;
    const colonne = (await page.locator(".colonne-droite").boundingBox())!;
    expect(boite.x).toBeGreaterThanOrEqual(colonne.x);
    expect(boite.x + boite.width).toBeLessThanOrEqual(colonne.x + colonne.width + 1);
  }
});

test("« up to one target » : « Passer cette cible » laisse la première vide et vise quand même la suivante", async () => {
  appli = await lancer(ciblesFacultatives());
  await appli.page.getByTestId("bouton-journal").click();
  const { page, ids } = appli;
  const bandeau = page.getByTestId("ciblage").filter({ hasText: "All Shall Smolder in My Wake" });
  const passer = page.getByTestId("cible-passer");
  await expect(bandeau).toContainText("cible 1 sur 3");
  await expect(passer).toContainText("Passer cette cible");
  await page.screenshot({ path: "e2e-captures/cible-passer.png" });
  await passer.click();
  await expect(bandeau).toContainText("cible 2 sur 3");
  await page.locator(`[data-instance-id="${ids.enchantement}"]`).first().click();
  await expect(bandeau).toContainText("cible 3 sur 3");
  await expect(passer).toContainText("Terminé");
  await passer.click();
  // Le moteur a accepté le choix : une seule cible, l'enchantement.
  await expect(passer).toBeHidden();
  await expect(page.getByText(/cible : Sentinelle du caveau\)|vise Sentinelle du caveau avec/).first()).toBeVisible();
});

test("pile ou face visuel : la pièce tourne puis s'arrête sur l'issue du journal", async () => {
  appli = await lancer(jetPiece());
  const { page } = appli;
  await menuDeCarte(page, appli.ids.lanceur!);
  await page.getByTestId("menu-entree").filter({ hasText: /Activer/ }).first().click();
  await page.getByRole("button", { name: /Passer la priorité/ }).first().click();
  const piece = page.getByTestId("piece-visuelle");
  await expect(piece).toBeVisible();
  await expect(piece).toHaveAttribute("data-etat", "roule");
  await expect(piece).toHaveAttribute("data-etat", "arrete");
  const resultat = await piece.getAttribute("data-resultat");
  await expect(page.locator(".turn-band-event")).toContainText(resultat === "gagne" ? "gagné" : "perdu");
});

test("dé planaire visuel : le cube roule puis montre la face tirée", async () => {
  appli = await lancer(dePlanaire());
  const { page } = appli;
  await page.getByRole("button", { name: "Dé planaire" }).click();
  const de = page.getByTestId("de-planaire");
  await expect(de).toBeVisible();
  await expect(de).toHaveAttribute("data-etat", "roule");
  await expect(de).toHaveAttribute("data-etat", "arrete");
  const face = await de.getAttribute("data-face");
  expect(["planeswalk", "chaos", "blank"]).toContain(face);
  await expect(page.locator(".turn-band-event")).toContainText("dé planaire");
});

test("fenêtre ouverte : la touche 1 valide le paiement ou ne fait rien, jamais avancer le tour derrière", async () => {
  appli = await lancer(paiement());
  const { page, ids } = appli;
  const etape = page.locator(".turn-band .current, .turn-band [aria-current]").first();
  // Fenêtre de consultation : rien à valider, le tour ne bouge pas.
  await page.locator(".board-mine .pile", { hasText: "Cimetière" }).first().click();
  await expect(page.locator(".modal-backdrop")).toBeVisible();
  await page.keyboard.press("1");
  await page.keyboard.press("6");
  await page.waitForTimeout(400);
  await expect(etape).toContainText("Principale");
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal-backdrop")).toHaveCount(0);
  // Paiement : la touche 1 est le bouton « Payer ».
  await page.locator(`.hand [data-instance-id="${ids.oiseau}"]`).dblclick();
  const paiementEnCours = page.locator(".dock-question", { hasText: "Payer Storm Crow" });
  await expect(paiementEnCours).toBeVisible();
  await page.screenshot({ path: "e2e-captures/payer.png" });
  await page.keyboard.press("1");
  await expect(paiementEnCours).toHaveCount(0);
  await expect(page.locator(`.hand [data-instance-id="${ids.oiseau}"]`)).toHaveCount(0);
  await expect(etape).toContainText("Principale");
});

test("petite fenêtre, beaucoup de marqueurs : la réserve de mana et les PV restent visibles dans le cadre du joueur", async () => {
  appli = await lancer(joueurCharge());
  const { page } = appli;
  await page.setViewportSize({ width: 1024, height: 680 });
  const cadre = (await page.locator(".board-mine .player-area").boundingBox())!;
  for (const sel of [".portrait-pv", ".mana-pool .mana >> nth=0", ".badge-warn"]) {
    const b = (await page.locator(".colonne-moi").locator(sel).boundingBox())!;
    expect(b.y, sel).toBeGreaterThanOrEqual(cadre.y);
    expect(b.y + b.height, sel).toBeLessThanOrEqual(cadre.y + cadre.height);
  }
  await expect(page.locator(".colonne-moi")).toContainText("expérience 2");
});

test("main de 15 cartes : l'éventail ne sort pas de sa place et ne recouvre pas les boutons", async () => {
  appli = await lancer(grandeMain());
  const { page } = appli;
  for (const taille of [{ width: 1024, height: 680 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(taille);
    await expect(page.locator(".hand [data-testid=carte]")).toHaveCount(15);
    await expect
      .poll(() => page.evaluate(`(() => {
        const cartes = [...document.querySelectorAll(".hand [data-testid=carte]")].map((c) => c.getBoundingClientRect());
        const boutons = document.querySelector(".colonne-droite").getBoundingClientRect();
        return Math.min(...cartes.map((c) => c.left)) >= 0 && Math.max(...cartes.map((c) => c.right)) <= boutons.left;
      })()`))
      .toBe(true);
  }
});

test("Planechase : le plan actif se voit journal fermé ; les rappels de la carte agrandie tiennent dans la fenêtre", async () => {
  appli = await lancer(planActif());
  const { page, ids } = appli;
  await expect(page.getByTestId("journal")).toHaveCount(0);
  await expect(page.getByTestId("plan-actif")).toContainText("Jardin du caveau");
  await page.screenshot({ path: "e2e-captures/plan-actif.png" });
  await page.setViewportSize({ width: 1024, height: 680 });
  await page.locator(`.hand [data-instance-id="${ids.oiseau}"]`).hover();
  const rappels = page.getByTestId("zoom-keywords");
  await expect(rappels).toBeVisible();
  await expect.poll(async () => { const b = (await page.locator(".zoom-markers").boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(680);
});

test("salon : les decks de la communauté s'affichent dans « Choisir mon deck » et se choisissent", async () => {
  const deck = fakeDeck("Partage");
  const partage = { id: "deck-partage", name: "Deck de Bob", text: "", deck, owner: { id: "bob", name: "Bob" }, updatedAt: 0 };
  const mien = { ...partage, id: "deck-mien", name: "Mon deck partagé", owner: { id: "alice", name: "Alice" } };
  // Faux serveur central : ne répond qu'à la liste des decks partagés.
  const serveur = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(req.url?.startsWith("/api/decks") ? { decks: [mien, partage] } : { decks: [], devices: [], games: [], tables: [] }));
  });
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  try {
    appli = await lancerAccueil({
      "magic-trims.central": { url, token: "jeton", member: { id: "alice", name: "Alice" }, group: { id: "g", name: "Groupe" } },
    });
    const { page } = appli;
    await nouvellePartie(page);
    await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
    await page.getByRole("tab", { name: /Communauté/ }).click();
    const ligne = page.locator(".deck-table tbody tr", { hasText: "Deck de Bob" });
    await expect(ligne).toBeVisible({ timeout: 20_000 });
    await expect(ligne).toContainText("partagé par Bob");
    // Mes propres decks partagés n'apparaissent pas dans la communauté.
    await expect(page.locator(".deck-table tbody tr", { hasText: "Mon deck partagé" })).toHaveCount(0);
    // N'importe où sur la ligne, même dans la case « Moteur » vide d'un deck géré à 100 %.
    await ligne.locator(".deck-prompt-col").click();
    // Le deck est copié dans « Mes decks » et choisi : le salon l'affiche pour moi.
    await expect(page.locator(".player-deck", { hasText: "Partage Commander" })).toBeVisible({ timeout: 20_000 });
  } finally {
    serveur.close();
  }
});

test("salon : filtres et tri des tableaux de decks (nom, couleurs, tranche, légal en), sans colonne Format", async () => {
  const bleu = fakeDeck("Alpha");
  bleu.commanders[0]!.colorIdentity = ["U", "W"];
  const rouge = fakeDeck("Zebre");
  rouge.commanders[0]!.colorIdentity = ["R"];
  appli = await lancerAccueil({
    "magic-trims.decks": [
      { id: "d-zebre", name: "Zèbre rouge", text: "", deck: rouge, importedAt: 0 },
      { id: "d-alpha", name: "Alpha bleu-blanc", text: "", deck: bleu, importedAt: 0 },
    ],
  });
  const { page } = appli;
  await nouvellePartie(page);
  await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
  const noms = () => page.locator(".deck-table tbody tr .deck-name strong").allTextContents();
  await expect(page.locator(".deck-table tbody tr")).toHaveCount(2, { timeout: 20_000 });
  // Plus de colonne « Format ».
  await expect(page.locator(".deck-table thead th", { hasText: /^Format$/ })).toHaveCount(0);
  // Tri par nom : croissant, puis décroissant, puis ordre d'origine.
  await page.getByTestId("tri-nom").click();
  expect(await noms()).toEqual(["Alpha bleu-blanc", "Zèbre rouge"]);
  await page.getByTestId("tri-nom").click();
  expect(await noms()).toEqual(["Zèbre rouge", "Alpha bleu-blanc"]);
  await page.getByTestId("tri-nom").click();
  expect(await noms()).toEqual(["Zèbre rouge", "Alpha bleu-blanc"]);
  // Couleurs : sélection multiple, l'une ou l'autre suffit.
  await page.getByTestId("filtre-couleur-R").click();
  expect(await noms()).toEqual(["Zèbre rouge"]);
  await page.getByTestId("filtre-couleur-W").click();
  expect((await noms()).sort()).toEqual(["Alpha bleu-blanc", "Zèbre rouge"]);
  await page.getByTestId("filtre-couleur-R").click();
  expect(await noms()).toEqual(["Alpha bleu-blanc"]);
  await page.getByTestId("filtre-couleur-W").click();
  await page.getByTestId("filtre-couleur-G").click();
  await expect(page.getByText("Aucun deck ne correspond aux filtres.")).toBeVisible();
  await page.getByTestId("filtre-effacer").click();
  await expect(page.locator(".deck-table tbody tr")).toHaveCount(2);
  // Tranche : tri croissant puis décroissant ; chaque pastille se coche et se décoche.
  await page.getByTestId("tri-tranche").click();
  await expect(page.getByTestId("tri-tranche")).toHaveAttribute("aria-sort", "ascending");
  await page.getByTestId("tri-tranche").click();
  await expect(page.getByTestId("tri-tranche")).toHaveAttribute("aria-sort", "descending");
  await page.getByTestId("filtre-tranche-5").click();
  await expect(page.getByTestId("filtre-tranche-5")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("filtre-tranche-5").click();
  await expect(page.locator(".deck-table tbody tr")).toHaveCount(2);
  // Légal en : marche / arrêt.
  await page.getByTestId("filtre-mode-duel").click();
  await expect(page.getByTestId("filtre-mode-duel")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("filtre-mode-duel").click();
  await expect(page.getByTestId("filtre-mode-duel")).toHaveAttribute("aria-pressed", "false");
});

test("deck lié à un site : « Modifier » propose de synchroniser avec Archidekt", async () => {
  appli = await lancerAccueil({
    "magic-trims.decks": [
      { id: "deck-lie", name: "Deck lié", text: "https://archidekt.com/decks/1", deck: fakeDeck("Lie"), importedAt: 0, sourceUrl: "https://archidekt.com/decks/1" },
      { id: "deck-libre", name: "Deck libre", text: "", deck: fakeDeck("Libre"), importedAt: 0 },
    ],
  });
  const { page } = appli;
  await ouvrirDecks(page);
  await page.getByRole("row", { name: /Deck libre/ }).getByRole("button", { name: "Modifier" }).click();
  await page.getByTestId("modifier-liste").click();
  await expect(page.getByTestId("liste-texte")).toHaveValue(/Libre Commander/);
  await expect(page.getByTestId("synchroniser-deck")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByTestId("quitter-editeur").click();
  await page.getByRole("row", { name: /Deck lié/ }).getByRole("button", { name: "Modifier" }).click();
  await page.getByTestId("modifier-liste").click();
  await expect(page.getByTestId("synchroniser-deck")).toHaveText("Synchroniser avec Archidekt");
});

test("fenêtre du deck : stats (courbe, couleurs, sources) et mains d'essai avec mulligan", async () => {
  const deck = fakeDeck("Stats");
  const carte = (i: number) => deck.cards[i]!.card;
  // 36 forêts, 3 îles, 60 sorts : les cartes de remplissage valent 1 ; trois sorts verts à 3.
  for (let i = 0; i < 99; i++) {
    const c = carte(i);
    if (i < 36) Object.assign(c, { name: `Forêt ${i}`, typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });
    else if (i < 39) Object.assign(c, { name: `Île ${i}`, typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "", manaValue: 0 });
    else if (i < 42) Object.assign(c, { typeLine: "Creature — Elf", manaCost: "{2}{G}", manaValue: 3 });
  }
  appli = await lancerAccueil({
    "magic-trims.decks": [{ id: "deck-stats", name: "Deck stats", text: "", deck, importedAt: 0 }],
  });
  const { page } = appli;
  await nouvellePartie(page);
  await page.getByRole("button", { name: /^(Choisir un deck|Changer)$/ }).click();
  await page.locator(".deck-table tbody tr", { hasText: "Deck stats" }).locator("td.deck-name").click();
  await page.getByTestId("onglet-stats").click();
  await expect(page.getByTestId("stats-resume")).toContainText("100 cartes · 39 terrains · 61 autres cartes");
  await expect(page.getByTestId("courbe-3")).toHaveAttribute("data-count", "3");
  await expect(page.getByTestId("courbe-1")).toHaveAttribute("data-count", "58");
  await expect(page.getByTestId("couleur-G")).toHaveAttribute("data-pips", "3");
  await expect(page.getByTestId("couleur-G")).toHaveAttribute("data-sources", "36");
  await expect(page.getByTestId("couleur-U")).toHaveAttribute("data-sources", "3");
  await page.getByTestId("onglet-hand").click();
  await expect(page.getByTestId("carte-main")).toHaveCount(7);
  await expect(page.getByTestId("main-resume")).toHaveAttribute("data-mulligans", "0");
  // Premier mulligan gratuit : toujours 7 cartes à garder.
  await page.getByTestId("mulligan").click();
  await expect(page.getByTestId("main-resume")).toHaveAttribute("data-mulligans", "1");
  await expect(page.getByTestId("main-dessous")).toHaveCount(0);
  // Deuxième : une carte à remettre sous la bibliothèque.
  await page.getByTestId("mulligan").click();
  await expect(page.getByTestId("main-dessous")).toContainText("1 carte");
  await page.getByTestId("carte-main").first().click();
  await expect(page.locator('[data-testid="carte-main"][data-dimmed="true"]')).toHaveCount(1);
  await page.getByTestId("nouvelle-main").click();
  await expect(page.getByTestId("main-resume")).toHaveAttribute("data-mulligans", "0");
  await page.screenshot({ path: "e2e-captures/stats-deck.png" });
});

test("revoir une partie contre des bots depuis l'historique (lecture, pas à pas, tours)", async () => {
  const journal = journalReplay();
  appli = await lancerAccueil({}, { "logs-parties-bots/partie-bots-2026-12-18-21-40-00-e2e-repl-interrompue.json": JSON.stringify(journal) });
  const { page } = appli;
  await page.getByTestId("onglet-historique").click();
  await expect(page.getByTestId("replays-locaux")).toContainText("Alice Commander");
  await page.getByTestId("replay-local").first().click();
  await expect(page.getByTestId("replay")).toBeVisible();
  // Un replay se regarde : aucune commande de jeu sur les panneaux des joueurs.
  await expect(page.getByRole("button", { name: "aider" })).toHaveCount(0);
  const position = page.getByTestId("replay-position");
  await expect(position).toHaveAttribute("data-total", String(journal.actions.filter((a) => a.refused === undefined).length));
  await expect(position).toHaveAttribute("data-etape", "0");
  // Pas à pas : chaque clic avance jusqu'à la prochaine ligne du journal.
  await page.getByTestId("replay-suivant").click();
  await expect(position).not.toHaveAttribute("data-etape", "0");
  await page.getByTestId("replay-precedent").click();
  await expect(position).toHaveAttribute("data-etape", "0");
  // Tour suivant : le tour 2 commence (Bruno).
  await page.getByTestId("replay-tour-suivant").click();
  await expect(position).toContainText("Tour 2");
  await page.getByTestId("replay-tour-precedent").click();
  await expect(position).toContainText("Tour 1");
  // Lecture jusqu'au bout, puis retour à l'accueil.
  await page.getByTestId("replay-vitesse").selectOption("3");
  await page.getByTestId("replay-lecture").click();
  await expect(position).toHaveAttribute("data-etape", "3", { timeout: 10_000 });
  await expect(page.getByTestId("replay-lecture")).toContainText("Lecture");
  await page.screenshot({ path: "e2e-captures/replay.png" });
  // Le journal se ferme et se rouvre depuis la frise.
  await expect(page.getByTestId("journal")).toBeVisible();
  await page.getByTestId("fermer-journal").click();
  await expect(page.getByTestId("journal")).toHaveCount(0);
  await page.getByTestId("bouton-journal").click();
  await expect(page.getByTestId("journal")).toBeVisible();
  // Échap réduit d'abord le champ de bataille agrandi, sans quitter le replay.
  const agrandir = page.getByTestId("agrandir").first();
  await agrandir.click();
  await expect(agrandir).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(agrandir).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("replay")).toBeVisible();
  await page.getByTestId("replay-quitter").click();
  await expect(page.getByTestId("replays-locaux")).toBeVisible();
});

test("signalement : un clic molette sur une carte la met en évidence quelques secondes, avec le nom de qui la montre", async () => {
  appli = await lancer(badges());
  const { page } = appli;
  const carte = page.locator(`[data-instance-id="${appli.ids.ours}"]`).first();
  await expect(carte).not.toHaveAttribute("data-signale", /.+/);
  await carte.click({ button: "middle" });
  await expect(carte).toHaveAttribute("data-signale", "Alice");
  await expect(carte).toHaveClass(/signaled/);
  // La feuille de style s'applique vraiment : contour jaune et pastille avec le nom.
  await expect(carte).toHaveCSS("outline-style", "solid");
  expect(await carte.evaluate('getComputedStyle(document.querySelector("[data-signale]"), "::after").content')).toContain("Alice");
  await page.screenshot({ path: "e2e-captures/signalement.png" });
  // Le marqueur disparaît tout seul au bout d'environ 3 s.
  await expect(carte).not.toHaveAttribute("data-signale", /.+/, { timeout: 6000 });
});

test("signalement d'un joueur : clic molette sur son en-tête", async () => {
  appli = await lancer(badges());
  const { page } = appli;
  const entete = page.locator('.player-header[data-player-id="p2"]').first();
  await entete.click({ button: "middle" });
  await expect(entete).toHaveAttribute("data-signale", "Alice");
});

test("revanche : le bouton de l'écran de fin demande la revanche et attend les autres joueurs", async () => {
  appli = await lancer(finDePartie());
  const { page } = appli;
  await expect(page.getByTestId("fin-de-partie")).toBeVisible();
  const bouton = page.getByTestId("revanche");
  await expect(bouton).toContainText("Revanche");
  await expect(bouton).toHaveAttribute("data-demandee", "non");
  await bouton.click();
  // Bruno n'est pas connecté : la demande est enregistrée et la partie attend sa réponse.
  await expect(bouton).toHaveAttribute("data-demandee", "oui");
  await expect(bouton).toContainText("en attente de Bruno");
  await page.screenshot({ path: "e2e-captures/revanche.png" });
  // L'écran de fin fermé, le bouton reste accessible, sans recouvrir « Quitter », même avec un long texte et le journal ouvert.
  await page.getByRole("button", { name: "Voir la table" }).click();
  await expect(page.getByTestId("fin-de-partie")).toHaveCount(0);
  await page.getByTestId("voir-bilan").click();
  await expect(page.getByTestId("fin-de-partie")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1024, height: 680 });
  for (let i = 0; i < 2; i++) {
    const revanche = page.getByTestId("revanche-barre");
    await expect(revanche).toContainText("en attente de Bruno");
    const haut = (await revanche.boundingBox())!;
    const quitter = (await page.getByTestId("barre-fin").getByRole("button", { name: "Quitter" }).boundingBox())!;
    expect(haut.y + haut.height).toBeLessThanOrEqual(quitter.y);
    expect(quitter.y + quitter.height).toBeLessThanOrEqual(680);
    if (i === 0) {
      await page.screenshot({ path: "e2e-captures/revanche-barre.png" });
      await page.getByRole("button", { name: "Journal" }).click();
    }
  }
  await page.screenshot({ path: "e2e-captures/revanche-barre-journal.png" });
});

test("fin de partie : le récapitulatif dit qui a éliminé qui, les blessures, le plus gros tour et la carte de la partie", async () => {
  appli = await lancer(finDePartie());
  const { page } = appli;
  await expect(page.getByTestId("fin-de-partie")).toBeVisible();
  const recap = page.getByTestId("recap-partie");
  await expect(page.getByTestId("recap-eliminations")).toContainText("éliminé par");
  await expect(page.getByTestId("recap-eliminations")).toContainText("Sentinelle du caveau");
  await expect(page.getByTestId("recap-degats")).toContainText("Blessures infligées");
  await expect(page.getByTestId("recap-gros-tour")).toContainText("Plus gros tour");
  await expect(page.getByTestId("recap-mvp")).toContainText("Carte de la partie");
  await expect(recap).toBeVisible();
});

test("salon : table « préconstruit aléatoire pour tous », tranche choisie avant le tirage", async () => {
  test.setTimeout(120_000);
  const deck = fakeDeck("Perso");
  appli = await lancerAccueil({
    "magic-trims.decks": [{ id: "deck-perso", name: "Mon deck", text: "", deck, importedAt: 0 }],
    "magic-trims.selectedDeck": "deck-perso",
  });
  const { page } = appli;
  await nouvellePartie(page);
  const choixDecks = page.getByTestId("choix-decks-table");
  await expect(choixDecks).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Ajouter un bot").selectOption("deck-perso");
  await expect(page.locator(".player-list li")).toHaveCount(2);
  await expect(choixDecks.locator("option")).toHaveText(["Chacun choisit son deck", "Préconstruit aléatoire pour tous", "Préconstruit ou deck de la communauté, aléatoire pour tous"]);
  await choixDecks.selectOption("precons");
  const tranche = page.getByTestId("tranche-tirage");
  await expect(tranche.locator("option")).toHaveText(["Tranche 2", "Tranche 3", "Tranche 4"]);
  await tranche.selectOption("2");
  // Les decks d'avant ne comptent plus : il faut tirer.
  await expect(page.getByTestId("mon-deck-tire")).toContainText("tirés au sort");
  const possibles = page.getByTestId("decks-possibles");
  // L'analyse de tous les préconstruits prend de 13 à 20 s sur les machines de la CI : 20 s ne laissait aucune marge.
  await expect(possibles).toHaveAttribute("data-nombre", /^[1-9]\d*$/, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Lancer la partie" })).toBeDisabled();
  // Hors ligne, pas de Scryfall : chaque préconstruit possible a déjà sa copie dans « Mes decks » (petit deck de la tranche 2).
  const ids = ((await possibles.getAttribute("data-candidats")) ?? "").split("\n").filter(Boolean);
  await page.evaluate((liste) => {
    const carte = (nom: string, type: string) => ({ id: nom, name: nom, typeLine: type, manaCost: "", manaValue: 0, colors: [], colorIdentity: [], oracleText: "" });
    const decks = JSON.parse(localStorage.getItem("magic-trims.decks") ?? "[]");
    for (const id of liste) {
      decks.push({ id: `precon-${id}`, name: id, text: "", importedAt: 0, preconId: id, deck: { commanders: [carte(`Cmd ${id}`, "Legendary Creature — Elf")], cards: [{ card: carte("Forest", "Basic Land — Forest"), quantity: 99 }] } });
    }
    localStorage.setItem("magic-trims.decks", JSON.stringify(decks));
  }, ids);
  await page.getByTestId("tirer-decks").click();
  const tires = page.locator('[data-testid^="deck-tire-"]');
  await expect(tires).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByTestId("mon-deck-tire")).toContainText("Deck tiré au sort");
  await expect(page.getByTestId("tirer-decks")).toContainText("Tirer d'autres decks");
  await expect(page.getByRole("button", { name: "Lancer la partie" })).toBeEnabled();
  await page.locator(".lobby").screenshot({ path: "e2e-captures/salon-deck-aleatoire.png" });
});

test("Archenemy : la machination en cours et la pioche de machinations se voient sur la table", async () => {
  appli = await lancer(archenemy());
  const { page } = appli;
  await expect(page.getByTestId("machination-en-cours")).toHaveText("Machination en cours d'Alice");
  // Seul le commandant est dans la case Commandement : la machination ne le recouvre pas.
  await expect(page.locator(".command-zone .command-card")).toHaveCount(1);
  await expect(page.getByTestId("pioche-machinations")).toHaveText("Machinations 9");
});

test("Supervillain Rumble : chaque joueur a sa pioche de machinations sur la table", async () => {
  appli = await lancer(archenemy("supervillainRumble"));
  const { page } = appli;
  await expect(page.getByTestId("machination-en-cours")).toHaveCount(1);
  await expect(page.getByTestId("pioche-machinations")).toHaveCount(3);
});

test("salon Supervillain Rumble : une pioche de machinations est tirée pour chacun, bots compris", async () => {
  const deck = fakeDeck("Perso");
  appli = await lancerAccueil({
    "magic-trims.decks": [{ id: "deck-perso", name: "Mon deck", text: "", deck, importedAt: 0 }],
    "magic-trims.selectedDeck": "deck-perso",
  });
  const { page, app } = appli;
  // Sans Scryfall : la recherche de machinations répond toujours la même liste.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("cards:search");
    ipcMain.handle("cards:search", () =>
      Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Machination ${i}`, typeLine: "Scheme", manaCost: "", manaValue: 0, colors: [], colorIdentity: [], keywords: [], oracleText: "When you set this scheme in motion, draw a card." })),
    );
  });
  await nouvellePartie(page);
  for (let n = 2; n <= 3; n++) {
    await page.getByLabel("Ajouter un bot").selectOption("deck-perso", { timeout: 20_000 });
    await expect(page.locator(".player-list li")).toHaveCount(n);
  }
  await page.getByLabel("Mode de jeu").selectOption("supervillainRumble");
  await expect(page.locator(".player-list .player-deck", { hasText: "12 machinations" })).toHaveCount(3);
  await page.locator(".lobby").screenshot({ path: "e2e-captures/salon-supervillain-rumble.png" });
  await page.getByRole("button", { name: "Lancer la partie" }).click();
  await expect(page.getByTestId("pioche-machinations")).toHaveCount(3, { timeout: 20_000 });
});

test("salon Archenemy : pas de départ tant que l'archenemy n'a pas sa pioche de machinations", async () => {
  const deck = fakeDeck("Perso");
  appli = await lancerAccueil({
    "magic-trims.decks": [{ id: "deck-perso", name: "Mon deck", text: "", deck, importedAt: 0 }],
    "magic-trims.selectedDeck": "deck-perso",
  });
  const { page, app } = appli;
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("cards:search");
    ipcMain.handle("cards:search", () =>
      Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Machination ${i}`, typeLine: "Scheme", manaCost: "", manaValue: 0, colors: [], colorIdentity: [], keywords: [], oracleText: "When you set this scheme in motion, draw a card." })),
    );
  });
  await nouvellePartie(page);
  for (let n = 2; n <= 3; n++) {
    await page.getByLabel("Ajouter un bot").selectOption("deck-perso", { timeout: 20_000 });
    await expect(page.locator(".player-list li")).toHaveCount(n);
  }
  const lancerPartie = page.getByRole("button", { name: "Lancer la partie" });
  await expect(lancerPartie).toBeEnabled();
  await page.getByLabel("Mode de jeu").selectOption("archenemy");
  await expect(page.getByText(/En attente de la pioche de machinations/)).toBeVisible();
  await expect(lancerPartie).toBeDisabled();
  await page.getByRole("button", { name: /Tirer une pioche de machinations/ }).click();
  await expect(lancerPartie).toBeEnabled();
});

test("accueil sans deck : les préconstruits sont montrés, leur bouton visible sans défiler de côté", async () => {
  appli = await lancerAccueil({});
  const { page } = appli;
  await page.setViewportSize({ width: 1100, height: 760 });
  await ouvrirDecks(page);
  await expect(page.getByRole("tab", { name: /Préconstruits officiels/ })).toHaveAttribute("aria-selected", "true");
  const bouton = page.locator(".deck-table td.deck-actions").first();
  await expect(bouton).toBeVisible();
  const droite = await bouton.evaluate((e) => [e.getBoundingClientRect().right, e.closest(".deck-table-wrap")!.getBoundingClientRect().right]);
  expect(droite[0]!).toBeLessThanOrEqual(droite[1]! + 1);
  // Un choix d'onglet du joueur est gardé.
  await page.getByRole("tab", { name: /Mes decks importés/ }).click();
  await expect(page.getByText("Aucun deck pour l'instant.")).toBeVisible();
});

test("salon : un deck enregistré après l'entrée apparaît dans la liste et pour les bots", async () => {
  appli = await lancerAccueil({});
  const { page } = appli;
  await nouvellePartie(page);
  const bots = page.getByLabel("Ajouter un bot", { exact: true });
  await expect(bots.locator("option")).toHaveText(["Ajouter un bot avec le deck…", "🎲 Un préconstruit au hasard"]);
  await page.evaluate((deck) => {
    localStorage.setItem("magic-trims.decks", JSON.stringify([{ id: "d-tard", name: "Deck arrivé tard", text: "", deck, importedAt: 0 }]));
    (globalThis as unknown as { dispatchEvent(e: Event): void }).dispatchEvent(new Event("magic-trims:decks-synced"));
  }, fakeDeck("Tard"));
  await expect(bots.locator("option", { hasText: "Deck arrivé tard" })).toHaveCount(1);
});

test("double-clic sur une carte injouable maintenant : le refus s'affiche sans demander de choix, au-dessus de la main", async () => {
  appli = await lancer(choixHorsTour());
  const { page, ids } = appli;
  await page.locator(`[data-instance-id="${ids.icone}"]`).dblclick();
  const message = page.locator(".toast");
  await expect(message).toHaveCount(1);
  await expect(page.getByText("Type de créature choisi")).toHaveCount(0);
  const bas = await message.evaluate((e) => e.getBoundingClientRect().bottom);
  expect(bas).toBeLessThanOrEqual(await page.locator(".hand").evaluate((e) => e.getBoundingClientRect().top));
  // Répété, le message ne s'empile pas.
  await page.locator(`[data-instance-id="${ids.icone}"]`).dblclick();
  await expect(message).toHaveCount(1);
});

test("table à cinq dans une petite fenêtre : les quatre adversaires sur une rangée, piles et cartes visibles", async () => {
  appli = await lancer(cinqJoueurs());
  const { page } = appli;
  await page.setViewportSize({ width: 1280, height: 800 });
  const zones = page.locator(".player-area.compact");
  await expect(zones).toHaveCount(4);
  const boites = await zones.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect(new Set(boites.map(Math.round)).size).toBe(1);
  await expect
    .poll(() =>
      zones.first().evaluate((zone) => {
        const bas = zone.getBoundingClientRect().bottom;
        const cartes = [...zone.querySelectorAll('.battlefield [data-testid="carte"]')].map((c) => c.getBoundingClientRect());
        return cartes.filter((c) => c.bottom <= bas).length;
      }),
    )
    .toBeGreaterThanOrEqual(8);
  await expect(zones.first().locator(".puce-library")).toBeInViewport();
  await page.screenshot({ path: "e2e-captures/table-a-cinq.png" });
});

test("rangée du bas : artefacts à gauche, terrains à droite, chez soi et chez les adversaires", async () => {
  appli = await lancer(rangeeMixte());
  const { page } = appli;
  for (const [w, h] of [[1280, 800], [1920, 1080]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect
      .poll(() =>
        page.locator(".player-area .battlefield-row.bas").evaluateAll((rangees) =>
          rangees.filter((r) => {
            const zone = r.getBoundingClientRect();
            const autres = r.querySelector(".groupe-autres")!.getBoundingClientRect();
            const terrains = r.querySelector(".groupe-terrains")!.getBoundingClientRect();
            return autres.right <= terrains.left && Math.abs(zone.right - terrains.right) < 2 && autres.left - zone.left < 2;
          }).length,
        ),
      )
      .toBe(5);
    await page.screenshot({ path: `e2e-captures/rangee-mixte-${w}.png` });
  }
});

test("main trop pleine en fin de tour : le bouton 1 dit de défausser au lieu d'échouer, puis la touche 1 valide", async () => {
  appli = await lancer(mainTropPleine());
  const { page } = appli;
  await expect(page.getByTestId("touche-1").filter({ hasText: "0 sur 2" })).toBeVisible();
  const passer = page.getByTestId("touche-1");
  await page.screenshot({ path: "e2e-captures/main-trop-pleine.png" });
  await expect(passer).toBeDisabled();
  await expect(passer).toContainText("Défausser");
  const cartes = page.locator('.hand [data-testid="carte"]');
  await cartes.nth(0).click();
  await cartes.nth(1).click();
  await page.keyboard.press("1");
  await expect(cartes).toHaveCount(7);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("Partie libre : un bot reçoit un préconstruit au hasard, même sans aucun deck enregistré", async () => {
  appli = await lancerAccueil({});
  const { page, app } = appli;
  await app.evaluate(({ ipcMain }, deck) => {
    ipcMain.removeHandler("deck:import");
    ipcMain.handle("deck:import", () => ({ deck, unresolved: [], issues: [] }));
  }, fakeDeck("Hasard"));
  await nouvellePartie(page);
  await page.getByLabel("Ajouter un bot", { exact: true }).selectOption({ label: "🎲 Un préconstruit au hasard" });
  await expect(page.locator(".player-list li")).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator(".player-list li").nth(1)).toContainText("Hasard");
  await page.screenshot({ path: "e2e-captures/bot-au-hasard.png" });
  // Le deck du bot n'est pas ajouté à ceux du joueur.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("magic-trims.decks") ?? "[]"))).toHaveLength(0);
});

test("sort à {X} : la fenêtre nomme la carte, accepte X = 0 et refuse un nombre négatif en français", async () => {
  appli = await lancer(creatureEnX());
  const { page, ids } = appli;
  await page.locator(`[data-instance-id="${ids.sort}"]`).dblclick();
  const fenetre = page.getByTestId("invite").filter({ hasText: "Hydre d'essai : valeur de X" });
  const champ = fenetre.locator("input");
  await champ.fill("-1");
  await expect(fenetre).toContainText("Un nombre entier, au moins 0.");
  await expect(page.getByTestId("touche-1")).toBeDisabled();
  await champ.fill("0");
  await page.screenshot({ path: "e2e-captures/valeur-de-x.png" });
  await champ.press("Enter");
  await expect(fenetre).toHaveCount(0);
  await expect(page.locator(`.hand [data-instance-id="${ids.sort}"]`)).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("« you may sacrifice a creature » : après « Oui », la question s'efface pour laisser cliquer la créature ; « Annuler » reste accessible journal fermé", async () => {
  appli = await lancer(sacrificeFacultatif());
  const { page, ids } = appli;
  const passer = page.getByRole("button", { name: /Passer/ }).first();
  const question = page.getByTestId("question").filter({ hasText: "Autel du caveau" });
  const bandeau = page.getByTestId("ciblage").filter({ hasText: "à sacrifier" });
  await expect(page.locator(".table.log-closed")).toHaveCount(1);
  await passer.click();
  await page.getByTestId("touche-3").click();
  await expect(bandeau).toBeVisible();
  await expect(question).toHaveCount(0);
  await page.screenshot({ path: "e2e-captures/sacrifice-facultatif.png" });
  // Clic réel : Playwright échoue si un autre élément couvre le bouton.
  await page.getByTestId("touche-5").click({ timeout: 5000 });
  await page.getByTestId("touche-3").click();
  await page.locator(`[data-instance-id="${ids.ours}"]`).first().click({ timeout: 5000 });
  await expect(question).toHaveCount(0);
  await expect(bandeau).toHaveCount(0);
  await expect(page.locator(".player-area", { hasText: "Alice" }).last()).toContainText("Cimetière 1");
});

test("lancer une partie sans nom : « Nouvelle partie » est grisé et dit pourquoi", async () => {
  appli = await lancerAccueil({});
  const { page } = appli;
  await page.getByTestId("reglages").click();
  await page.getByTestId("nom-joueur").fill("");
  await page.getByTestId("fermer-panneau").click();
  await page.getByTestId("tuile-bots").click();
  await expect(page.getByTestId("nouvelle-partie")).toBeDisabled();
  await expect(page.getByTestId("nom-manquant")).toHaveText("Écris d'abord ton nom ci-dessus.");
  await page.getByTestId("nom-joueur").fill("Alice");
  await expect(page.getByTestId("nouvelle-partie")).toBeEnabled();
  await expect(page.getByTestId("nom-manquant")).toHaveCount(0);
});

test("choix d'une cible : on clique le portrait du joueur (le sien compris), seules les cibles légales s'allument", async () => {
  appli = await lancer(cibleJoueurs());
  const { page, ids } = appli;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await menuDeCarte(page, ids.sort!);
  await page.getByTestId("menu-entree").filter({ hasText: /Lancer/ }).first().click();
  const portraits = page.getByTestId("portrait");
  await expect(page.getByTestId("ciblage").filter({ hasText: "portrait d'un joueur" })).toBeVisible();
  // Toi et deux adversaires ; Bruno (défense talismanique) reste sombre et sans bouton.
  await expect(page.locator(".portrait.cible-ciblable")).toHaveCount(3);
  await expect(page.locator(".portrait.cible-exclu")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Te cibler" })).toBeVisible();
  await expect(page.locator(`[data-instance-id="${ids.creature}"]`).first()).toHaveClass(/selectable/);
  await page.getByRole("button", { name: /^Cibler / }).first().hover();
  await page.screenshot({ path: "e2e-captures/cible-joueurs.png" });
  await page.setViewportSize({ width: 1024, height: 680 });
  await page.getByRole("button", { name: "Te cibler" }).hover();
  await page.screenshot({ path: "e2e-captures/cible-joueurs-petit.png" });
  await page.getByRole("button", { name: "Te cibler" }).click();
  await expect(portraits.first()).not.toHaveClass(/cible-/);
  await expect(page.locator(".center-stack-effect")).toContainText("Cible : Alice");
});

test("s'aventurer : un clic sur une salle choisit le donjon entier (#1153)", async () => {
  appli = await lancer(choixDonjon());
  const { page } = appli;
  // La carte du donjon (ou, sans réseau, le plan de ses salles) remplit le bouton : un clic dessus le choisit.
  const carte = page.getByRole("dialog").locator(".dungeon-choix", { hasText: "Lost Mine of Phandelver" });
  await carte.locator(".dungeon-image, .dungeon-map").click();
  await expect(page.getByTestId("touche-1")).toContainText("Lost Mine of Phandelver");
  await expect(page.getByTestId("touche-1")).toBeEnabled();
});

for (const [nom, scenario, bouton] of [["miracle : « Révéler »", miracle, "Révéler"], ["Ponder : « Valider et mélanger »", ponder, "Valider et mélanger"]] as const) {
  test(`${nom} reste visible sans défiler, à 1024×680 (#1154)`, async () => {
    appli = await lancer(scenario());
    const { page, app } = appli;
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 680));
    await expect.poll(() => page.evaluate<number>("window.innerHeight")).toBeLessThanOrEqual(680);
    await expect(page.locator(".dock-question").getByRole("button", { name: bouton })).toBeInViewport({ ratio: 1 });
  });
}

test("vote : pendant le vote d'un autre joueur, son panneau dit qu'il vote et montre le décompte (#1155)", async () => {
  appli = await lancer(voteEnCours());
  const panneau = appli.page.locator(".dock-question");
  await expect(panneau).toContainText("Bruno vote pour Plea for Power.");
  await expect(panneau.locator(".vote-tally")).toContainText("1 time Alice");
  await expect(panneau.locator(".vote-tally")).toContainText("0 knowledge");
  await appli.page.screenshot({ path: "e2e-captures/vote-attente.png" });
});

test("table chargée : une étiquette d'Équipement n'est jamais plus large que sa carte (#1159)", async () => {
  appli = await lancer(etiquettesSerrees());
  const { page, app } = appli;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 680));
  await expect.poll(() => page.evaluate<number>("window.innerHeight")).toBeLessThanOrEqual(680);
  const hotes = page.locator(".board-mine .card.vignette:has(.card-attachment)");
  await expect(hotes).toHaveCount(20);
  // Mesure reprise jusqu'à ce que la mise en page de la petite fenêtre soit posée.
  await expect
    .poll(async () => {
      let pire = 0;
      for (const hote of await hotes.all()) {
        const carte = (await hote.boundingBox())!;
        const etiquette = (await hote.locator(".card-attachment").boundingBox())!;
        pire = Math.max(pire, carte.x - etiquette.x, etiquette.x + etiquette.width - (carte.x + carte.width));
      }
      return pire;
    })
    .toBeLessThanOrEqual(1);
  await page.screenshot({ path: "e2e-captures/etiquettes-serrees.png" });
});

test("tours adverses : le sort du bot en grand, puis le résumé à mon tour", async () => {
  appli = await lancer(toursAdverses());
  const { page } = appli;
  await page.keyboard.press("6");
  const grand = page.getByTestId("sort-grand");
  await expect(grand).toBeVisible({ timeout: 20_000 });
  await expect(grand).toContainText("Voltage Surge");
  await page.screenshot({ path: "e2e-resultats/sort-grand.png" });
  const resume = page.getByTestId("resume-tour");
  // Rien n'attend le grand sort : Alice passe sa priorité, le bot finit son tour.
  await expect(async () => {
    await page.keyboard.press("1");
    await expect(resume).toBeVisible({ timeout: 700 });
  }).toPass({ timeout: 30_000 });
  await expect(resume).toContainText("Voltage Surge");
  await page.screenshot({ path: "e2e-resultats/resume.png" });
  await page.getByTestId("fermer-resume").click();
  await expect(resume).toBeHidden();
  await page.getByTestId("bouton-resume").click();
  await expect(resume).toBeVisible();
});

test("adversaire agrandi au clic (cinq joueurs) puis réduit ; aide des touches", async () => {
  appli = await lancer(cinqJoueurs());
  const { page } = appli;
  const adversaires = page.locator(".player-area.compact");
  await expect(adversaires).toHaveCount(4);
  const largeur = async (i: number) => (await adversaires.nth(i).boundingBox())!.width;
  const avant = await largeur(1);
  // Clic sur le portrait : ce champ de bataille prend la place, les autres restent affichés avec leurs cartes.
  await adversaires.nth(1).getByTestId("portrait").click();
  await expect(adversaires.nth(1)).toHaveClass(/agrandi/);
  await expect.poll(() => largeur(1)).toBeGreaterThan(avant * 1.5);
  for (const i of [0, 2, 3]) {
    expect(await largeur(i)).toBeGreaterThan(140);
    await expect(adversaires.nth(i).locator('.battlefield [data-testid="carte"]')).toHaveCount(11);
  }
  await page.screenshot({ path: "e2e-captures/adversaire-agrandi.png" });
  // Un autre adversaire prend sa place ; Échap réduit.
  await adversaires.nth(3).getByTestId("agrandir").click();
  await expect(adversaires.nth(3)).toHaveClass(/agrandi/);
  await expect(adversaires.nth(1)).not.toHaveClass(/agrandi/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".player-area.agrandi")).toHaveCount(0);
  await expect.poll(() => largeur(1)).toBeLessThan(avant + 2);

  await page.getByTestId("bouton-aide").click();
  await expect(page.getByTestId("aide-touches")).toContainText("Passer le tour");
  await page.screenshot({ path: "e2e-captures/aide-touches.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("aide-touches")).toHaveCount(0);
});

test("pile : la carte qui arrive n'anime pas sans fin (la colonne ne doit pas défiler pendant l'animation)", async () => {
  appli = await lancer(cadeau());
  const { page, ids } = appli;
  // Fenêtre haute : la pile tient dans sa colonne, seule la carte en route pourrait la faire déborder.
  await appli.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1920, 1300));
  await page.waitForTimeout(500);
  // En texte : les types de ces tests ne connaissent pas le DOM.
  await page.evaluate(`document.addEventListener("animationstart", (e) => {
    if (e.animationName.startsWith("stack-in")) document.body.dataset.arrivees = String(Number(document.body.dataset.arrivees ?? 0) + 1);
  })`);
  await menuDeCarte(page, ids.sort!);
  await page.getByTestId("menu-entree").filter({ hasText: /Lancer Wear Down/ }).first().click();
  await page.locator(`[data-instance-id="${ids.a}"]`).first().click();
  await expect(page.locator(".center-stack-item")).toHaveCount(1);
  await page.waitForTimeout(2000);
  expect(Number(await page.evaluate("document.body.dataset.arrivees ?? 0"))).toBeLessThanOrEqual(2);
});
