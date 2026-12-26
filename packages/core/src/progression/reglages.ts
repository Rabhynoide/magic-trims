/**
 * Réglages de départ des boosters du mode Progression. Valeurs proposées, à ajuster après les premières
 * parties du groupe : tout est ici, rien n'est écrit en dur dans le tirage.
 */

/** Chance qu'un booster d'une édition rattachée à des préconstruits contienne une carte exclusive de ces préconstruits (1 sur 6). */
export const CHANCE_EXCLUSIVE_PRECON = 1 / 6;

/** Poids de chaque rareté pour choisir l'exclusive tirée (une commune sort plus souvent qu'une mythique). */
export const POIDS_EXCLUSIVE_PAR_RARETE: Record<string, number> = { c: 8, u: 4, r: 2, m: 1, s: 1 };

/** Essais maximum pour équilibrer les couleurs d'une feuille avant de garder le dernier tirage. */
export const ESSAIS_EQUILIBRE_COULEURS = 50;
