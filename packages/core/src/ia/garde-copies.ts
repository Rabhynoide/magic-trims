import type { Effect } from "../effects.js";
import type { GameState } from "../types.js";

/** Effets qui copient des sorts ou des capacités déjà sur la pile (707.10). */
const COPIES_DE_PILE = new Set<Effect["type"]>(["copyAllOnStack", "copyStackSpell", "copySpell", "copyTriggered", "copyEventAbility", "copyEventSpellPerCreature", "copyForEachOtherTarget", "copyThisSpell"]);

/** Taille de pile au-delà de laquelle le bot refuse une copie facultative de la pile. */
export const PILE_MAX_COPIES = 20;

/**
 * #864 (Ulalek, Fused Atrocity + Echoes of Eternity) : chaque copie facultative de « tous les sorts et toutes les autres capacités »
 * recopie les autres copies, et la pile double à chaque paiement ; le bot qui accepte à chaque fois produit des milliers d'objets.
 * Le choix est facultatif (« you may »), refuser est toujours légal : le bot s'arrête quand la pile est déjà grande.
 */
export function copieDePileExcessive(g: GameState, effects: readonly Effect[] | undefined): boolean {
  return g.stack.length >= PILE_MAX_COPIES && !!effects?.some((e) => COPIES_DE_PILE.has(e.type));
}
