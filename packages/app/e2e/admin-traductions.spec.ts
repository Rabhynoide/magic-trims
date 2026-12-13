import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { startServeur } from "../../serveur/src/serveur.js";

// Page d'administration du serveur maison (section « Traductions des cartes ») : saisie manuelle
// d'une traduction pour une carte sans version officielle. La page est chargée dans une fenêtre
// Electron (seul navigateur installé en CI) ; assertions DOM seulement.
const CLE = "cle-admin-assez-longue-pour-le-test";

test("l'administration permet de saisir, modifier et supprimer une traduction manuelle", async () => {
  const dossier = await mkdtemp(join(tmpdir(), "magic-trims-e2e-admin-"));
  const serveur = await startServeur({
    port: 0,
    hostname: "127.0.0.1",
    dataDir: dossier,
    maxTables: 1,
    languesCartes: ["fr"],
    traductionsDeFond: false,
    trustProxy: false,
    version: "test",
    adminKey: CLE,
    discord: { clientId: "cid", clientSecret: "secret" },
  });
  serveur.store.translations.addToCatalog([{ id: "g", oracleId: "og", set: "40k", collectorNumber: "111", name: "Inquisitor Greyfax" }], "deck");
  serveur.store.translations.save("fr", { g: null }, "scryfall");
  // La liste des langues vient de la tâche de fond : on la simule par le cache de la page.
  const app = await electron.launch({ args: [join(import.meta.dirname, "../out/main/index.js"), `--user-data-dir=${join(dossier, "app")}`, "--no-sandbox"] });
  try {
    const page = await app.firstWindow();
    await page.addInitScript(`sessionStorage.setItem("magic-trims-admin", ${JSON.stringify(CLE)})`);
    await page.goto(`http://127.0.0.1:${serveur.port}/admin`);
    // Sans tâche de fond, aucune langue n'est suivie : on ajoute l'option comme le ferait afficherTraductions.
    await page.evaluate(`(() => {
      const choix = document.getElementById("manq-lang");
      const o = document.createElement("option");
      o.value = "fr";
      o.textContent = "fr";
      choix.append(o);
      choix.value = "fr";
      choix.dispatchEvent(new Event("change"));
    })()`);
    const ligne = page.locator("#manq tbody tr", { hasText: "Inquisitor Greyfax" });
    await expect(ligne).toBeVisible();
    await ligne.getByRole("button", { name: "Saisir" }).click();
    await page.locator("#saisie-nom").fill("Inquisitrice Greyfax");
    await page.locator("#saisie-type").fill("Créature légendaire");
    await page.locator("#saisie-texte").fill("Texte traduit à la main.");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    const manuelle = page.locator("#manuel tbody tr", { hasText: "Inquisitrice Greyfax" });
    await expect(manuelle).toBeVisible();
    await expect(page.locator("#manq tbody tr", { hasText: "Inquisitor Greyfax" })).toHaveCount(0);
    expect(serveur.store.translations.list("fr", 0).cards.g?.oracleText).toBe("Texte traduit à la main.");
    // Modification
    await manuelle.getByRole("button", { name: "Modifier" }).click();
    await expect(page.locator("#saisie-nom")).toHaveValue("Inquisitrice Greyfax");
    await page.locator("#saisie-nom").fill("Inquisitrice Greyfax II");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("#manuel tbody tr", { hasText: "Greyfax II" })).toBeVisible();
    // Suppression (la confirmation du navigateur est acceptée)
    page.on("dialog", (d) => void d.accept());
    await page.locator("#manuel tbody tr").getByRole("button", { name: "Supprimer" }).click();
    await expect(page.locator("#manuel")).toBeHidden();
    await expect(page.locator("#manq tbody tr", { hasText: "Inquisitor Greyfax" })).toBeVisible();
  } finally {
    await app.close();
    await serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});
