/**
 * Cibles en nombre variable
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant le dernier recours) : « X target … »,
 * « up to X target … », « any number of target … » avec un verbe que les autres lecteurs ne lisent qu'avec une seule cible
 * (Glimpse the Sun God « Tap X target creatures », Death Denied « Return X target creature cards from your graveyard to your hand »,
 * Scapegoat « Return any number of target creatures you control to their owner's hand »). La phrase est relue au singulier par les
 * lecteurs existants (« Tap target creature »), puis sa cible devient un emplacement `anyNumber` et l'effet vaut pour chacune.
 * « …, where X is Q » : `TargetSpec.maxOf`, la quantité fixée quand les cibles sont choisies (601.2c, 603.3d).
 * Effets produits : ceux de la phrase au singulier (`each` / `fromIndex`), `graveyardCards`.
 */
import { quantiteDeSeuil } from "../effects-filters.js";
import type { Effect, TargetSpec } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import type { Lecture } from "./contexte.js";

const NOMBRE_DE_CIBLES = /\b(?:each of )?(up to X|X|any number of) ((?:other )?)(targets?)\b/i;

/** Le nom (et le verbe) qui suit « target », ramené au singulier : « creatures each get +1/+1 » → « creature gets +1/+1 ». */
export function auSingulier(texte: string): string {
  return texte
    .replace(/\band\/or\b/g, "or")
    .replace(/,? and (?=(?:creature|artifact|enchantment|land|planeswalker)s\b)/g, " or ")
    .replace(/\b(creature|artifact|enchantment|land|permanent|planeswalker|card|spell|token|battle|player|opponent|Vehicle|Aura|Swamp|Forest|Island|Plain|Mountain)s\b/g, "$1")
    .replace(/\b(?:to|into) their owners?'s? hands?\b/i, "to its owner's hand")
    .replace(/\b(?:each )?(get|gain|connive|explore)\b(?=[ .]|$)/g, "$1s")
    .replace(/\bthat (have|don't have)\b/g, (_, v: string) => `that ${v === "have" ? "has" : "doesn't have"}`)
    .replace(/\bdon't\b/g, "doesn't");
}

/** L'effet lu avec une seule cible, étendu à toutes les cibles à partir de `target` ; `null` si cet effet ne sait pas le faire. */
function pourChacune(e: Effect): Effect | null {
  switch (e.type) {
    case "tap":
    case "untapTarget":
      return { ...e, each: true };
    case "pumpTarget":
      return e.x === undefined || typeof e.x.amount !== "object" || !("q" in e.x.amount) || !("stat" in e.x.amount.q && typeof e.x.amount.q.of === "number") ? { ...e, each: true } : null;
    case "counterTarget":
      return { ...e, each: true };
    case "bounce":
    case "destroy":
      return { ...e, fromIndex: true };
    case "damage":
      return typeof e.target === "number" ? { ...e, fromIndex: true } : null;
    case "exile":
      return Object.keys(e).length === 2 ? { type: "exileTargets", first: e.target, draw: false } : null;
    case "exileGraveyardCard":
      return Object.keys(e).length === 2 ? { type: "graveyardCards", first: e.target, to: "exile" } : null;
    case "fromGraveyard": {
      const { type: _t, target, to, tapped, ...reste } = e;
      return Object.keys(reste).length === 0 ? { type: "graveyardCards", first: target, to, ...(tapped ? { tapped: true } : {}) } : null;
    }
    default:
      return null;
  }
}

export function lireCiblesEnNombre(c: Lecture): boolean {
  const { result, readAlone } = c;
  let phrase = c.s;
  let maxOf: TargetSpec["maxOf"];
  const ou = /^(.+?),? where X is (.+?)(?: as you (?:cast|activate) (?:~|this (?:spell|ability)))?$/i.exec(phrase);
  if (ou) {
    // Un pronom désignerait une des cibles, pas la source : pas lu.
    if (/\b(?:its|it|that creature's|their|his|her)\b/i.test(ou[2]!.replace(/ counters on it$/i, ""))) return false;
    const q = quantityOf(ou[2]!, -1);
    if (!q || !quantiteDeSeuil(q)) return false;
    phrase = ou[1]!;
    maxOf = q;
  }
  const m = NOMBRE_DE_CIBLES.exec(phrase);
  if (!m || (phrase.match(/\btargets?\b/gi) ?? []).length > 1 || /["•]/.test(phrase)) return false;
  const libre = /^any/i.test(m[1]!);
  const avant = phrase.slice(0, m.index);
  const apres = phrase.slice(m.index + m[0].length);
  // « X target … with mana value X », « deals X damage … up to X targets, where X is … » : un seul X à la fois avec une quantité ; « divided » a ses propres motifs.
  if ((maxOf !== undefined && (libre || /\bX\b/.test(avant + apres))) || /\b(?:divided|total|different|each with)\b/i.test(phrase)) return false;
  const cible = /^targets$/i.test(m[3]!) ? "any target" : "target";
  if (cible === "any target" && m[2]) return false;
  c.readAfterOther = c.index > 0;
  const lu = readAlone(`${avant}${m[2] ? "another " : ""}${cible}${auSingulier(apres)}`, true);
  if (!lu || lu.targets.length !== 1) return false;
  const effets = lu.effects.map(pourChacune);
  if (effets.some((e) => !e)) return false;
  const { upTo: _u, ...spec } = lu.targets[0]!;
  if (spec.anyNumber || spec.perOpponent || spec.perPlayer || spec.choice) return false;
  result.targets.push({ ...spec, anyNumber: true, distinct: true, ...(libre ? {} : maxOf !== undefined ? { maxOf } : { maxX: true }), ...(/^X$/i.test(m[1]!) ? { exactX: true } : {}) });
  result.effects.push(...(effets as Effect[]));
  return true;
}
