import type { CarteCollection, DonneesBoosters, EditionBooster, Rarete } from "@magic-trims/core";

/**
 * Calculs purs de l'écran Collection : progression par édition, cartes d'un classeur, filtres.
 * Les données (`editions.json`, ~45 000 entrées) sont lues édition par édition : rien n'est dupliqué en mémoire.
 */

export const COULEURS = ["W", "U", "B", "R", "G"] as const;
export type Couleur = (typeof COULEURS)[number] | "C";

/** Clé d'une carte précise : (édition, numéro de collection), comme sur le serveur. */
export function cleCarte(edition: string, numero: string): string {
  return `${edition.toLowerCase()}/${numero}`;
}

/** Ensemble des cartes possédées (clés `cleCarte`). */
export function ensembleCollection(cartes: readonly CarteCollection[]): Set<string> {
  return new Set(cartes.map((c) => cleCarte(c.edition, c.numero)));
}

/** Nombre de cartes possédées par édition. */
export function compteParEdition(cartes: readonly CarteCollection[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of cartes) m.set(c.edition.toLowerCase(), (m.get(c.edition.toLowerCase()) ?? 0) + 1);
  return m;
}

export interface EntreeClasseur {
  nom: string;
  numero: string;
  rarete: Rarete;
  /** Couleurs de la carte (WUBRG), vide pour une carte incolore. */
  couleurs: Couleur[];
  possedee: boolean;
}

/** Couleurs d'une carte : un caractère en base 32, un bit par couleur (W=1, U=2, B=4, R=8, G=16). */
export function couleursDe(k: string | undefined): Couleur[] {
  const bits = k ? parseInt(k, 32) : 0;
  return COULEURS.filter((_, i) => (bits & (1 << i)) !== 0);
}

/** Cartes d'une édition à collectionner (terrains de base exclus : gratuits partout). */
export function entreesEdition(donnees: DonneesBoosters, edition: EditionBooster, possedees: ReadonlySet<string>): EntreeClasseur[] {
  const entrees: EntreeClasseur[] = [];
  edition.n.forEach((idNom, i) => {
    const rarete = (edition.r[i] ?? "s") as Rarete;
    if (rarete === "b") return;
    const numero = edition.c[i] ?? "";
    entrees.push({
      nom: donnees.noms[idNom] ?? "",
      numero,
      rarete,
      couleurs: couleursDe(edition.k[i]),
      possedee: possedees.has(cleCarte(edition.code, numero)),
    });
  });
  return entrees;
}

/** Ordre naturel des numéros de collection (« 9 » avant « 10 », « 10a » après « 10 »). */
export function comparerNumeros(a: string, b: string): number {
  const na = parseInt(a, 10);
  const nb = parseInt(b, 10);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.localeCompare(b, "en", { numeric: true });
}

export interface LigneApercu {
  code: string;
  nom: string;
  date: string;
  possedees: number;
  total: number;
}

/** Vue d'ensemble : une ligne par édition à boosters, plus récentes d'abord. Ne lit que les tailles, pas les cartes. */
export function apercuEditions(donnees: DonneesBoosters, parEdition: ReadonlyMap<string, number>): LigneApercu[] {
  return donnees.editions
    .map((e) => {
      const total = e.r.split("").filter((r) => r !== "b").length;
      return { code: e.code, nom: e.nom, date: e.date, possedees: Math.min(parEdition.get(e.code) ?? 0, total), total };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.nom.localeCompare(b.nom));
}

/** Cartes possédées dont l'édition n'a pas de booster dans les données (cartes de préconstruits, promos). */
export function editionsHorsBoosters(donnees: DonneesBoosters, parEdition: ReadonlyMap<string, number>): { code: string; possedees: number }[] {
  const connues = new Set(donnees.editions.map((e) => e.code));
  return [...parEdition].filter(([code]) => !connues.has(code)).map(([code, possedees]) => ({ code, possedees })).sort((a, b) => a.code.localeCompare(b.code));
}

export type FiltrePossession = "toutes" | "possedees" | "manquantes";
export type FiltreMoteur = "tous" | "geres" | "non-geres";

export interface Filtres {
  recherche: string;
  couleurs: Couleur[];
  raretes: Rarete[];
  /** Mot de la ligne de types (« Creature », « Instant »…) ; vide : tous. */
  type: string;
  possession: FiltrePossession;
  commandants: boolean;
  moteur: FiltreMoteur;
}

export const SANS_FILTRE: Filtres = { recherche: "", couleurs: [], raretes: [], type: "", possession: "toutes", commandants: false, moteur: "tous" };

/** Ce qu'on sait d'une carte par Scryfall et le moteur ; absent tant que l'édition n'est pas chargée. */
export interface InfosCarte {
  typeLine: string;
  peutEtreCommandant: boolean;
  geree: boolean;
}

/** Types de carte du filtre : le mot anglais lu dans la ligne de type, et son nom affiché. */
export const TYPES = [
  ["Creature", "Créature"],
  ["Instant", "Éphémère"],
  ["Sorcery", "Rituel"],
  ["Artifact", "Artefact"],
  ["Enchantment", "Enchantement"],
  ["Planeswalker", "Planeswalker"],
  ["Land", "Terrain"],
  ["Battle", "Bataille"],
] as const;

/** Faut-il les informations Scryfall pour appliquer ces filtres ? */
export function filtresAvances(f: Filtres): boolean {
  return f.type !== "" || f.commandants || f.moteur !== "tous";
}

/** Texte comparable pour une recherche : sans accents ni majuscules. */
export function sansAccents(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Applique les filtres. `noms` donne le nom affiché (traduit) de chaque carte pour la recherche par nom ; `infos`
 * (par numéro) sert aux filtres de type, de commandant et de moteur : une carte sans infos est écartée si l'un d'eux est actif.
 */
export function filtrer(
  entrees: readonly EntreeClasseur[],
  f: Filtres,
  noms: (e: EntreeClasseur) => string,
  infos: ReadonlyMap<string, InfosCarte> | null,
): EntreeClasseur[] {
  const mot = sansAccents(f.recherche.trim());
  return entrees.filter((e) => {
    if (f.possession === "possedees" && !e.possedee) return false;
    if (f.possession === "manquantes" && e.possedee) return false;
    if (f.raretes.length > 0 && !f.raretes.includes(e.rarete)) return false;
    if (f.couleurs.length > 0) {
      const ok = f.couleurs.some((c) => (c === "C" ? e.couleurs.length === 0 : e.couleurs.includes(c)));
      if (!ok) return false;
    }
    if (mot && !sansAccents(noms(e)).includes(mot) && !sansAccents(e.nom).includes(mot)) return false;
    if (filtresAvances(f)) {
      const i = infos?.get(e.numero);
      if (!i) return false;
      if (f.type && !i.typeLine.toLowerCase().includes(f.type.toLowerCase())) return false;
      if (f.commandants && !i.peutEtreCommandant) return false;
      if (f.moteur === "geres" && !i.geree) return false;
      if (f.moteur === "non-geres" && i.geree) return false;
    }
    return true;
  });
}

/** Pourcentage entier, jamais 100 tant qu'il manque une carte. */
export function pourcentage(possedees: number, total: number): number {
  if (total <= 0) return 0;
  const p = Math.floor((possedees / total) * 100);
  return possedees < total ? Math.min(p, 99) : 100;
}

/** Carte qui illustre le booster d'une édition : sa n-ième mythique, à défaut une rare ou la première carte. */
export function carteVitrine(donnees: DonneesBoosters, edition: EditionBooster, rang = 0): { nom: string; numero: string } | null {
  const cartes = entreesEdition(donnees, edition, new Set());
  const mythiques = cartes.filter((c) => c.rarete === "m");
  const choix = mythiques.length > 0 ? mythiques : cartes.filter((c) => c.rarete === "r");
  return choix[rang % Math.max(choix.length, 1)] ?? cartes[0] ?? null;
}

/** Carte précise d'un achat. Un terrain de base n'a pas de numéro dans les données : n'importe laquelle de ses versions dans l'édition. */
export function carteOuverte<C extends { name: string }>(cartes: Map<string, C> | null, c: { edition: string; numero: string; nom: string }): C | undefined {
  const edition = `${c.edition.toLowerCase()}/`;
  if (c.numero) return cartes?.get(edition + c.numero.toLowerCase());
  return [...(cartes ?? [])].find(([cle, d]) => cle.startsWith(edition) && d.name === c.nom)?.[1];
}
