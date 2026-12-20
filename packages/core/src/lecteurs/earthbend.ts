/**
 * Earthbend (701.66)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « Earthbend N », « Earthbend X, where X is … », « Earthbend N, then untap that land ».
 * Effets produits : `animate`, `counterTarget`, `delayedTrigger`, `untapTarget`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { quantityOf } from "../effects-variable.js";
import type { Amount } from "../effects-types-quantites.js";
import type { Lecture } from "./contexte.js";

/** 701.66a : « Target land you control becomes a 0/0 land creature with haste in addition to its other types. Put N +1/+1 counters on it. When that land dies or is put into exile, return it to the battlefield tapped under your control. » */
export function lireEarthbend(c: Lecture): boolean {
  const { result, target } = c;
  // « Earthbend 8, then untap that land. » : la phrase est coupée en « Earthbend 8 » puis « untap that land ».
  const last = result.effects.at(-1);
  if (/^untap that land$/i.test(c.s) && last?.type === "delayedTrigger" && last.duration === "forever" && last.target !== undefined) {
    result.effects.push({ type: "untapTarget", target: last.target });
    return true;
  }
  const m = /^earthbend (\d+|X)(?:, where X is (.+))?$/i.exec(c.s);
  if (!m) return false;
  let count: Amount;
  if (/^\d+$/.test(m[1]!)) count = parseInt(m[1]!, 10);
  else {
    if (!m[2]) return false;
    const q = quantityOf(m[2]!, -1);
    if (q === null) return false;
    count = q;
  }
  const filter = parsePermanentFilter("land you control");
  if (!filter) return false;
  const t = target({ label: permanentLabel(filter), permanent: filter });
  // L'ordre de 701.66a : devient une créature, puis les marqueurs, puis la capacité retardée.
  result.effects.push({ type: "animate", target: t, power: 0, toughness: 0, keywords: ["haste"], duration: "forever" });
  result.effects.push(typeof count === "number" ? { type: "counterTarget", target: t, kind: "+1/+1", count } : { type: "counterTarget", target: t, kind: "+1/+1", count: 0, x: count });
  result.effects.push({
    type: "delayedTrigger",
    text: "Whenever a creature dies or is put into exile, return that card to the battlefield tapped under your control.",
    once: true,
    duration: "forever",
    target: t,
  });
  return true;
}
