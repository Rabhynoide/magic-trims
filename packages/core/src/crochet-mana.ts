import type { CardInstance, GameState } from "./types.js";

/**
 * Ce que `effects-match.ts` a besoin de savoir du mana d'un permanent, posé par `reducer-mana.ts` à son chargement : un import direct ferait un cycle
 * au chargement des modules.
 */
export const crochetMana: { produitDuMana: (g: GameState, card: CardInstance) => boolean } = { produitDuMana: () => false };
