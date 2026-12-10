#!/usr/bin/env node
// Rassemble les notes de version de changelog.d/ dans CHANGELOG.md.
//
// Chaque PR écrit sa note dans son propre fichier (changelog.d/<numéro de PR>.md)
// au lieu de modifier le haut de CHANGELOG.md : plus de conflit entre fils
// parallèles. Après chaque fusion sur main, la CI (job « journal » de
// .github/workflows/build.yml) lance ce script, qui insère les notes en tête de
// « ## Non publié » (numéros de PR les plus hauts d'abord), supprime les
// fragments et commite.
//
// Usage :
//   node scripts/changelog/rassembler.mjs             rassemble et supprime les fragments
//   node scripts/changelog/rassembler.mjs --verifier  vérifie seulement le format (CI des PR)
//   node scripts/changelog/rassembler.mjs --afficher  affiche les notes en attente, sans rien modifier
import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dossier = join(racine, "changelog.d");
const journal = join(racine, "CHANGELOG.md");
const SECTION = "## Non publié";

const mode = process.argv[2] ?? "";
if (!["", "--verifier", "--afficher"].includes(mode)) {
  console.error(`Option inconnue : ${mode}`);
  process.exit(2);
}

/** Fragments triés : numéro de PR le plus haut d'abord, puis noms sans numéro. */
function fragments() {
  if (!existsSync(dossier)) return [];
  const numero = (nom) => (/^(\d+)/.exec(nom) ? Number(/^(\d+)/.exec(nom)[1]) : -1);
  return readdirSync(dossier)
    .filter((nom) => nom.endsWith(".md") && nom.toLowerCase() !== "readme.md")
    .sort((a, b) => numero(b) - numero(a) || a.localeCompare(b));
}

const erreurs = [];
const notes = [];
for (const nom of fragments()) {
  const texte = readFileSync(join(dossier, nom), "utf8").replace(/\r\n/g, "\n").trim();
  if (!texte) {
    erreurs.push(`${nom} : fichier vide`);
    continue;
  }
  const lignes = texte.split("\n").filter((l) => l.trim() !== "");
  if (!lignes[0].startsWith("- ")) erreurs.push(`${nom} : chaque note commence par « - » (élément de liste)`);
  const titre = lignes.find((l) => /^#/.test(l));
  if (titre) erreurs.push(`${nom} : pas de titre (« ${titre} ») dans un fragment, seulement des éléments de liste`);
  notes.push({ nom, lignes });
}

if (erreurs.length) {
  console.error("Fragments de changelog.d/ invalides :\n" + erreurs.map((e) => "  " + e).join("\n"));
  process.exit(1);
}

if (mode === "--verifier") {
  console.log(`${notes.length} fragment(s) valide(s) dans changelog.d/.`);
  process.exit(0);
}
if (mode === "--afficher") {
  for (const n of notes) console.log(n.lignes.join("\n"));
  process.exit(0);
}
if (!notes.length) {
  console.log("Aucun fragment dans changelog.d/ : CHANGELOG.md inchangé.");
  process.exit(0);
}

const contenu = readFileSync(journal, "utf8").replace(/\r\n/g, "\n");
const lignes = contenu.split("\n");
const i = lignes.findIndex((l) => l.trim() === SECTION);
if (i < 0) {
  console.error(`Section « ${SECTION} » introuvable dans CHANGELOG.md.`);
  process.exit(1);
}
lignes.splice(i + 1, 0, ...notes.flatMap((n) => n.lignes));
writeFileSync(journal, lignes.join("\n"));
for (const n of notes) rmSync(join(dossier, n.nom));
console.log(`${notes.length} fragment(s) rassemblé(s) dans CHANGELOG.md : ${notes.map((n) => n.nom).join(", ")}`);
