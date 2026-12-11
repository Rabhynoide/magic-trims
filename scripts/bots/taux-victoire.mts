// Met à jour les taux de victoire affichés dans la liste des decks (packages/core/src/deck/mesure-campagne.ts) à partir d'une campagne de bots.
//   npx tsx scripts/bots/taux-victoire.mts E:/campagne            (dossier de sortie d'une campagne : decks.csv + campagne.json)
// Appelé aussi à la fin de chaque campagne complète (campagne.mts). Les decks de la campagne remplacent leur ancienne mesure ; les autres gardent la leur.
// Seules les campagnes à 4 joueurs comptent (25 % = à égalité) : une autre table ne serait pas comparable.
// Le fichier est embarqué dans l'appli : il faut ensuite le commiter (PR) pour que la release suivante affiche les nouveaux taux.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const FICHIER_MESURE = resolve(import.meta.dirname, "../../packages/core/src/deck/mesure-campagne.ts");
const JOUEURS = 4;

export interface MesureDeck { taux: number; parties: number; date: string; moteur: number }

/** Lit decks.csv (séparateur « ; », champs texte entre guillemets, décimales à virgule, BOM). */
export function lireDecksCsv(texte: string): { deck: string; parties: number; taux: number }[] {
  const lignes = texte.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const champs = (l: string) => [...l.matchAll(/"((?:[^"]|"")*)"|([^;]*)/g)].filter((m) => m.index === 0 || l[m.index - 1] === ";").map((m) => (m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]!));
  const entete = champs(lignes[0] ?? "");
  const iDeck = entete.indexOf("deck"), iParties = entete.indexOf("parties"), iTaux = entete.indexOf("taux de victoire %");
  if (iDeck < 0 || iParties < 0 || iTaux < 0) throw new Error("decks.csv : colonnes « deck », « parties » ou « taux de victoire % » introuvables.");
  return lignes.slice(1).map(champs).map((c) => ({ deck: c[iDeck]!, parties: Number(c[iParties]), taux: Number(c[iTaux]!.replace(",", ".")) }))
    .filter((d) => d.deck && d.parties > 0 && Number.isFinite(d.taux));
}

/** Contenu de mesure-campagne.ts pour ces mesures (triées par nom). */
export function genererMesure(decks: Record<string, MesureDeck>): string {
  const noms = Object.keys(decks).sort((a, b) => a.localeCompare(b, "en"));
  const lignes = noms.map((n) => { const d = decks[n]!; return `    ${JSON.stringify(n)}: { taux: ${d.taux}, parties: ${d.parties}, date: ${JSON.stringify(d.date)}, moteur: ${d.moteur} },`; });
  return `/**
 * Taux de victoire mesuré en campagne de bots contre bots (4 joueurs, donc
 * 25 % = à égalité), par nom de deck. INDICATIF : le bot joue certains decks
 * mieux que d'autres.
 *
 * FICHIER GÉNÉRÉ par \`scripts/bots/taux-victoire.mts\` (appelé à la fin de
 * chaque campagne complète) : ne pas l'éditer à la main. Chaque deck garde la
 * mesure de la dernière campagne qui l'a joué.
 */
export interface MesureDeck {
  /** Taux de victoire en %. */
  taux: number;
  parties: number;
  /** Date de la campagne (AAAA-MM-JJ). */
  date: string;
  /** Version du moteur de la campagne. */
  moteur: number;
}

export const MESURE_CAMPAGNE: { decks: Record<string, MesureDeck> } = {
  decks: {
${lignes.join("\n")}
  },
};

export function mesureVictoire(deckName: string): MesureDeck | null {
  return MESURE_CAMPAGNE.decks[deckName] ?? null;
}

export function tauxVictoireMesure(deckName: string): number | null {
  return mesureVictoire(deckName)?.taux ?? null;
}
`;
}

/** Mesures actuelles du fichier (vide s'il est absent ou dans l'ancien format). */
export function lireMesureActuelle(texte: string): Record<string, MesureDeck> {
  const out: Record<string, MesureDeck> = {};
  for (const m of texte.matchAll(/^\s*("(?:[^"\\]|\\.)*"): \{ taux: ([\d.]+), parties: (\d+), date: "([^"]*)", moteur: (\d+) \},$/gm)) {
    out[JSON.parse(m[1]!) as string] = { taux: Number(m[2]), parties: Number(m[3]), date: m[4]!, moteur: Number(m[5]) };
  }
  return out;
}

/** Fusionne la campagne du dossier dans mesure-campagne.ts. Renvoie un message pour la console. */
export function majTauxVictoire(dossier: string, fichier = FICHIER_MESURE): string {
  const csv = join(dossier, "decks.csv"), cfgFile = join(dossier, "campagne.json");
  if (!existsSync(csv) || !existsSync(cfgFile)) return `Taux de victoire non mis à jour : decks.csv ou campagne.json absent de ${dossier}.`;
  const cfg = JSON.parse(readFileSync(cfgFile, "utf8")) as { joueurs?: number; moteur?: string | number; date?: string };
  if (cfg.joueurs !== JOUEURS) return `Taux de victoire non mis à jour : campagne à ${cfg.joueurs} joueurs (seules les tables de ${JOUEURS} sont comparables).`;
  const date = (cfg.date ?? new Date().toISOString()).slice(0, 10);
  const moteur = Number(cfg.moteur) || 0;
  const mesures = lireMesureActuelle(existsSync(fichier) ? readFileSync(fichier, "utf8") : "");
  const decks = lireDecksCsv(readFileSync(csv, "utf8"));
  for (const d of decks) mesures[d.deck] = { taux: d.taux, parties: d.parties, date, moteur };
  writeFileSync(fichier, genererMesure(mesures));
  return `Taux de victoire de ${decks.length} decks mis à jour dans ${fichier} (campagne du ${date}, moteur ${moteur}). À commiter (PR) pour que l'appli les affiche.`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dossier = process.argv[2];
  if (!dossier) {
    console.error("Usage : npx tsx scripts/bots/taux-victoire.mts <dossier de campagne>");
    process.exit(1);
  }
  console.log(majTauxVictoire(resolve(dossier)));
}
