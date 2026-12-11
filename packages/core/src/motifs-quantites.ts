/**
 * Fragments de quantité (« cards in your hand », « the number of … ») lus à l'identique par `effects-variable.ts`
 * (effets : « for each … ») et `statics-filtres.ts` (statiques : « X is the number of … »).
 * Sans drapeau `g` ni `y` : `.test` / `.exec` sont sans état. Ce module n'importe rien.
 */

export const RE_CARTES_EN_MAIN = /^cards? in your hand$/i;
export const RE_CREATURES_DU_GROUPE = /^creatures? in your party$/i;
export const RE_SUR_LE_CHAMP = /^(.+?) on the battlefield$/i;
export const RE_CARTES_PIOCHEES_CE_TOUR = /^cards? you've drawn this turn$/i;
export const RE_LE_NOMBRE_DE = /^the number of (.+)$/i;
