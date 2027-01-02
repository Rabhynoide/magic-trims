/** Cartes Commander manquantes, lot S1 : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5f.ts`). */
import type { StaticAbility } from "../statics-types.js";

export function lireStatiqueManquantesS1(ligne: string): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  // Ascendant Packleader.
  const meute = /^(?:~|this creature) enters with a \+1\/\+1 counter on it if you control a permanent with mana value (\d+) or greater$/i.exec(l);
  if (meute) return [{ kind: "entersWithCounters", counter: "+1/+1", count: 1, when: { kind: "count", count: { kind: "permanents", filter: { types: [], whose: "you", valeurMin: parseInt(meute[1]!, 10) } }, min: 1 } }];
  // Scion of Draco.
  if (/^each creature you control has vigilance if it's white, hexproof if it's blue, lifelink if it's black, first strike if it's red, and trample if it's green$/i.test(l)) {
    return ([["W", "vigilance"], ["U", "hexproof"], ["B", "lifelink"], ["R", "first strike"], ["G", "trample"]] as const).map(([couleur, mot]) => ({ kind: "anthem", filters: [{ types: ["creature"], whose: "you", colors: [couleur] }], keywords: [mot], power: 0, toughness: 0 }));
  }
  // Marina Vendrell's Grimoire.
  if (/^you have no maximum hand size and don't lose the game for having 0 or less life$/i.test(l)) return [{ kind: "noMaxHandSize" }, { kind: "noLoseAtZeroLife" }];
  return null;
}
