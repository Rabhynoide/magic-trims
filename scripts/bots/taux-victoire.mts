// Met à jour les taux de victoire affichés dans la liste des decks (packages/core/src/deck/mesure-benchmark.ts) à partir d'un benchmark de bots.
//   npx tsx scripts/bots/taux-victoire.mts E:/benchmark            (dossier de sortie d'un benchmark : decks.csv + benchmark.json)
// Appelé aussi à la fin de chaque benchmark complet (benchmark.mts). Les decks du benchmark remplacent leur ancienne mesure ; les autres gardent la leur.
// Seuls les benchmarks à 4 joueurs comptent (25 % = à égalité) : une autre table ne serait pas comparable.
// Le fichier est embarqué dans l'appli : il faut ensuite le commiter (PR) pour que la release suivante affiche les nouveaux taux.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const FICHIER_MESURE = resolve(import.meta.dirname, "../../packages/core/src/deck/mesure-benchmark.ts");
import { fichierResultat } from "./commun.mts";
import { fusionnerMesure } from "./taux-victoire-logique.mts";

/** Fusionne le benchmark du dossier dans mesure-benchmark.ts. Renvoie un message pour la console. */
export function majTauxVictoire(dossier: string, fichier = FICHIER_MESURE): string {
  const csv = join(dossier, "decks.csv"), cfgFile = fichierResultat(dossier, "json");
  if (!existsSync(csv) || !existsSync(cfgFile)) return `Taux de victoire non mis à jour : decks.csv ou benchmark.json absent de ${dossier}.`;
  const r = fusionnerMesure(existsSync(fichier) ? readFileSync(fichier, "utf8") : "", readFileSync(csv, "utf8"), JSON.parse(readFileSync(cfgFile, "utf8")));
  if (r.texte === undefined) return r.message;
  writeFileSync(fichier, r.texte);
  return `${r.message} Fichier : ${fichier}, à commiter (PR) pour que l'appli les affiche.`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dossier = process.argv[2];
  if (!dossier) {
    console.error("Usage : npx tsx scripts/bots/taux-victoire.mts <dossier de benchmark>");
    process.exit(1);
  }
  console.log(majTauxVictoire(resolve(dossier)));
}
