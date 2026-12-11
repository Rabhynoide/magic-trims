// Met à jour les taux de victoire affichés dans la liste des decks (packages/core/src/deck/mesure-campagne.ts) à partir d'une campagne de bots.
//   npx tsx scripts/bots/taux-victoire.mts E:/campagne            (dossier de sortie d'une campagne : decks.csv + campagne.json)
// Appelé aussi à la fin de chaque campagne complète (campagne.mts). Les decks de la campagne remplacent leur ancienne mesure ; les autres gardent la leur.
// Seules les campagnes à 4 joueurs comptent (25 % = à égalité) : une autre table ne serait pas comparable.
// Le fichier est embarqué dans l'appli : il faut ensuite le commiter (PR) pour que la release suivante affiche les nouveaux taux.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const FICHIER_MESURE = resolve(import.meta.dirname, "../../packages/core/src/deck/mesure-campagne.ts");
import { fusionnerMesure } from "./taux-victoire-logique.mts";

/** Fusionne la campagne du dossier dans mesure-campagne.ts. Renvoie un message pour la console. */
export function majTauxVictoire(dossier: string, fichier = FICHIER_MESURE): string {
  const csv = join(dossier, "decks.csv"), cfgFile = join(dossier, "campagne.json");
  if (!existsSync(csv) || !existsSync(cfgFile)) return `Taux de victoire non mis à jour : decks.csv ou campagne.json absent de ${dossier}.`;
  const r = fusionnerMesure(existsSync(fichier) ? readFileSync(fichier, "utf8") : "", readFileSync(csv, "utf8"), JSON.parse(readFileSync(cfgFile, "utf8")));
  if (r.texte === undefined) return r.message;
  writeFileSync(fichier, r.texte);
  return `${r.message} Fichier : ${fichier}, à commiter (PR) pour que l'appli les affiche.`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dossier = process.argv[2];
  if (!dossier) {
    console.error("Usage : npx tsx scripts/bots/taux-victoire.mts <dossier de campagne>");
    process.exit(1);
  }
  console.log(majTauxVictoire(resolve(dossier)));
}
