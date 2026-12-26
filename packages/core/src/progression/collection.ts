import type { ResolvedDeck } from "../deck/resolve.js";
import { cleNomCarte, estTerrainDeBase } from "./donnees.js";
import type { CarteCollection } from "./compte.js";
import type { OuTrouver, RechercheCartes } from "./recherche.js";

/**
 * Cartes possédées, par nom de face avant en minuscules : n'importe quelle édition ou illustration d'une carte
 * possédée sert dans autant de decks que voulu (la collection garde une ligne par impression, le deck pas).
 */
export const clesPossedees = (cartes: CarteCollection[]): Set<string> => new Set(cartes.map((c) => cleNomCarte(c.nom)));

/** La carte peut-elle entrer dans un deck de Campagne (possédée, ou terrain de base gratuit) ? */
export const estPossedee = (nom: string, possedees: Set<string>): boolean => estTerrainDeBase(nom) || possedees.has(cleNomCarte(nom));

/** Cartes d'un deck (commandants compris) absentes de la collection, une fois chacune ; mêmes règles que le serveur. */
export function cartesAbsentes(deck: Pick<ResolvedDeck, "commanders" | "cards">, possedees: Set<string>): string[] {
  const vues = new Map<string, string>();
  for (const c of [...deck.commanders, ...deck.cards.map((x) => x.card)]) {
    if (!estPossedee(c.name, possedees)) vues.set(cleNomCarte(c.name), c.name);
  }
  return [...vues.values()];
}

/** Une carte d'une liste importée qui n'est pas en collection, avec où la trouver. */
export interface CarteManquante {
  nom: string;
  /** Exemplaires demandés par la liste (hors terrains de base). */
  quantite: number;
  ou: OuTrouver;
}

/** Une source (édition à boosters ou préconstruit) et les cartes manquantes qu'elle contient. */
export interface SourceDeCartes {
  /** Code d'édition en minuscules, ou identifiant de préconstruit. */
  id: string;
  nom: string;
  cartes: string[];
}

export interface AnalyseImport {
  /** Cartes différentes de la liste, terrains de base exclus. */
  differentes: number;
  possedees: number;
  manquantes: CarteManquante[];
  /** Éditions à boosters classées par nombre de cartes manquantes qu'elles contiennent (plus d'abord, puis plus récente). */
  editions: SourceDeCartes[];
  /** Préconstruits classés de la même façon. */
  precons: SourceDeCartes[];
  /** Cartes manquantes qu'aucune édition à boosters ni aucun préconstruit ne contient. */
  introuvables: string[];
}

/**
 * Compare une liste importée à la collection : cartes possédées et manquantes, et pour chaque manquante les
 * éditions à boosters et préconstruits où la trouver. Les éditions sont classées par nombre de cartes manquantes
 * (l'achat d'un booster d'une édition choisie rapporte d'autant plus qu'elle en contient).
 */
export function analyserImport(
  deck: Pick<ResolvedDeck, "commanders" | "cards">,
  possedees: Set<string>,
  recherche: RechercheCartes,
): AnalyseImport {
  const demandees = new Map<string, { nom: string; quantite: number }>();
  const ajouter = (nom: string, quantite: number) => {
    if (estTerrainDeBase(nom)) return;
    const cle = cleNomCarte(nom);
    const d = demandees.get(cle);
    if (d) d.quantite += quantite;
    else demandees.set(cle, { nom, quantite });
  };
  for (const c of deck.commanders) ajouter(c.name, 1);
  for (const x of deck.cards) ajouter(x.card.name, x.quantity);

  const manquantes: CarteManquante[] = [];
  const editions = new Map<string, SourceDeCartes & { date: string }>();
  const precons = new Map<string, SourceDeCartes>();
  const introuvables: string[] = [];
  for (const [cle, d] of demandees) {
    if (possedees.has(cle)) continue;
    const ou = recherche.ouTrouver(d.nom);
    manquantes.push({ nom: d.nom, quantite: d.quantite, ou });
    const sources = new Set<string>();
    for (const e of ou.editions) {
      sources.add(`e:${e.code}`);
      const s = editions.get(e.code) ?? { id: e.code, nom: e.nom, date: e.date, cartes: [] };
      s.cartes.push(d.nom);
      editions.set(e.code, s);
    }
    for (const p of ou.precons) {
      sources.add(`p:${p.id}`);
      const s = precons.get(p.id) ?? { id: p.id, nom: p.nom, cartes: [] };
      s.cartes.push(d.nom);
      precons.set(p.id, s);
    }
    // Exclusive de préconstruit : la petite chance en booster ne compte pas comme une source sûre.
    if (sources.size === 0) introuvables.push(d.nom);
  }
  const classer = <T extends SourceDeCartes & { date?: string }>(m: Map<string, T>) =>
    [...m.values()].sort((a, b) => b.cartes.length - a.cartes.length || (b.date ?? "").localeCompare(a.date ?? "") || a.nom.localeCompare(b.nom));
  return {
    differentes: demandees.size,
    possedees: demandees.size - manquantes.length,
    manquantes: manquantes.sort((a, b) => a.nom.localeCompare(b.nom)),
    editions: classer(editions).map(({ id, nom, cartes }) => ({ id, nom, cartes })),
    precons: classer(precons),
    introuvables,
  };
}
