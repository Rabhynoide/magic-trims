/**
 * K'rrik, Son of Yawgmoth : « For each {B} in a cost, you may pay 2 life rather than pay that mana. »
 *
 * Vaut pour tout coût en mana (sorts, capacités, actions spéciales, paiements pendant une résolution), jamais pour du mana générique, même s'il doit
 * être noir. Un symbole qui peut se payer en {B} ({B/R}, {2/B}) compte ; {B/P} se paie déjà ainsi. Le coût lui-même ne change pas (601.2f).
 */
import { lifeLocked } from "./reducer-permanents.js";
import { statiquesActifs } from "./remplacements-actifs.js";
import { costPaymentBarred } from "./statics-restrictions.js";
import type { GameState, PlayerState } from "./types.js";

/** Du moins remplaçable au plus : {B} n'a pas d'autre paiement, {2/B} coûte deux mana sans noir, {B/R} se paie aussi en rouge. */
const RANG = [/^B$/, /^2\/B$/, /^(?:B\/[WURGC]|[WURGC]\/B)$/];

/** Les places, dans le coût, des symboles payables en {B}, dans l'ordre où il vaut mieux les payer en points de vie. */
function symbolesNoirs(cost: string): number[] {
  return [...cost.matchAll(/\{([^}]+)\}/g)]
    .map((m) => ({ place: m.index, rang: RANG.findIndex((re) => re.test(m[1]!.toUpperCase())) }))
    .filter((s) => s.rang >= 0)
    .sort((a, b) => a.rang - b.rang || a.place - b.place)
    .map((s) => s.place);
}

/** Le nombre de {B} de ce coût que ce joueur peut payer 2 PV chacun (119.4, 119.8) ; `action` : pour lancer un sort ou activer une capacité (Angel of Jubilation). */
export function noirsEnVie(g: GameState, actor: PlayerState, cost: string, action: boolean): number {
  if (!/B/i.test(cost)) return 0;
  const n = symbolesNoirs(cost).length;
  if (n === 0 || statiquesActifs(g, actor.id, "noirEnVie").length === 0) return 0;
  if (lifeLocked(g, actor.id) || (action && costPaymentBarred(g, "life"))) return 0;
  return Math.min(n, Math.max(0, Math.floor(actor.life / 2)));
}

/** Ce qui reste à payer en mana quand `n` symboles noirs sont payés en points de vie. */
export function sansNoirs(cost: string, n: number): string {
  if (n <= 0) return cost;
  const places = new Set(symbolesNoirs(cost).slice(0, n));
  return cost.replace(/\{([^}]+)\}/g, (s, _c, place: number) => (places.has(place) ? "" : s));
}
