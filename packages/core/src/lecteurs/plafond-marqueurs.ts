/**
 * Plafond de marqueurs
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « This ability can't cause the total number of +1/+0 counters on this creature to be greater than four »
 * (Clockwork Steed et ses semblables), phrase qui complète le `counterSelf` qui précède.
 * Effets produits : aucun (complète `counterSelf.maxTotal`).
 */
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

export function lirePlafondMarqueurs(c: Lecture): boolean {
  const { result, s } = c;
  const m = /^this ability can't cause the total number of (\+\d+\/\+\d+|-\d+\/-\d+) counters on ~ to be greater than (\w+)$/i.exec(s);
  const prev = result.effects.at(-1);
  if (!m || prev?.type !== "counterSelf" || prev.kind !== m[1]) return false;
  const n = NUMBER_WORDS[m[2]!.toLowerCase()] ?? Number(m[2]);
  if (!Number.isInteger(n) || n <= 0) return false;
  prev.maxTotal = n;
  return true;
}
