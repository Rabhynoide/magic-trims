import type { BotLevel } from "../ia/niveaux.js";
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
  /** Elo du joueur (1000 au départ). */
  elo: EloJoueur;
  /** Elo fixe de chaque niveau de bot (réglage du serveur, pour conseiller un niveau). */
  niveauxBot: Record<BotLevel, number>;
  /** Pièces d'une victoire contre des bots, selon le niveau le plus fort de la table (donne le « gain modifié » du niveau). */
  gainsContreBot: Record<BotLevel, number>;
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

// ───────────── Elo (docs/progression-elo.md) ─────────────

/** Elo d'un joueur sur les parties Campagne (calculé par le serveur). */
export interface EloJoueur {
  elo: number;
  parties: number;
  victoires: number;
  /** Vrai tant que le joueur a moins de parties que le seuil : le score bouge vite et n'est pas encore fiable. */
  provisoire: boolean;
}

/** Variation d'Elo d'un joueur après une partie (écran de fin). */
export interface VariationElo {
  avant: number;
  apres: number;
  /** Vrai si l'Elo « après » est encore provisoire. */
  provisoire: boolean;
}

/** Une ligne du classement du groupe. */
export interface LigneClassement extends EloJoueur {
  nom: string;
  /** Vrai pour le joueur qui demande. */
  moi: boolean;
}

/** Niveau de bot conseillé pour un Elo : le niveau dont l'Elo est le plus proche (le plus faible en cas d'égalité). */
export function niveauConseille(elo: number, niveaux: Record<BotLevel, number>): BotLevel {
  const ordre: BotLevel[] = ["facile", "moyen", "difficile", "expert"];
  return ordre.reduce((meilleur, n) => (Math.abs(niveaux[n] - elo) < Math.abs(niveaux[meilleur] - elo) ? n : meilleur), ordre[0]!);
}
