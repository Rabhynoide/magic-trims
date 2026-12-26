import type { Rarete } from "./types.js";

/**
 * Formes échangées entre le serveur central et l'appli pour le compte du mode Campagne (pièces, collection,
 * boutique). Le serveur fait tous les calculs : le client n'envoie jamais un prix, un tirage ou un solde.
 */

/** Préconstruit proposé au départ ou à la vente. */
export interface PreconPropose {
  id: string;
  nom: string;
  /** Code de l'édition (« MKC »). */
  edition: string;
  commandants: string[];
  /** Nombre de cartes à entrées en collection (terrains de base exclus). */
  cartes: number;
}

export interface TarifsCampagne {
  boosterAuHasard: number;
  boosterChoisi: number;
  preconstruit: number;
  /** Prix d'une carte précise selon sa rareté. */
  carte: Record<"c" | "u" | "r" | "m", number>;
  /** Pièces rendues pour un doublon selon la rareté. */
  doublon: Record<"c" | "u" | "r" | "m", number>;
}

export interface EtatCampagne {
  /** Faux tant que le joueur n'a pas choisi son préconstruit de départ. */
  commence: boolean;
  pieces: number;
  departId: string | null;
  cartesEnCollection: number;
  /** Préconstruits proposés pour le départ (liste réglable côté serveur). */
  departs: PreconPropose[];
  tarifs: TarifsCampagne;
}

export interface EditionEnVente {
  code: string;
  nom: string;
  date: string;
}

export interface CatalogueBoutique {
  editions: EditionEnVente[];
  preconstruits: (PreconPropose & { prix: number })[];
  tarifs: TarifsCampagne;
}

export interface CarteCollection {
  nom: string;
  /** Édition (code en minuscules) : la même carte d'une autre édition est une autre entrée. */
  edition: string;
  /** Numéro de collection dans l'édition : une illustration alternative est une autre entrée. */
  numero: string;
  /** Moment de l'entrée en collection (ms). */
  depuis: number;
}

/** Une carte sortie d'un booster ou d'un achat, avec ce qu'elle a rapporté si le joueur l'avait déjà. */
export interface CarteObtenue {
  nom: string;
  rarete: Rarete;
  edition: string;
  numero: string;
  nouvelle: boolean;
  /** Pièces rendues pour un doublon (0 pour une carte nouvelle). */
  pieces: number;
  exclusivePrecon?: true;
}

export interface ResultatAchat {
  /** Rejeu d'une demande déjà traitée : rien n'a été débité une seconde fois. */
  rejoue: boolean;
  type: "booster" | "carte" | "preconstruit" | "depart";
  prix: number;
  /** Édition tirée (booster) ou préconstruit acheté. */
  source: string;
  cartes: CarteObtenue[];
  /** Total des pièces rendues pour les doublons. */
  piecesDoublons: number;
  pieces: number;
}
