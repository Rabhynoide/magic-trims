import type { ResolvedDeck } from "../deck/resolve.js";
import { cleNomCarte, estTerrainDeBase } from "./donnees.js";
import type { CarteCollection } from "./compte.js";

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
