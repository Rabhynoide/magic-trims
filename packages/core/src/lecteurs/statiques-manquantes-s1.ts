/** Cartes Commander manquantes, lot S1 : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5f.ts`). */
import type { StaticAbility } from "../statics-types.js";

export function lireStatiqueManquantesS1(ligne: string): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  void l;
  return null;
}
