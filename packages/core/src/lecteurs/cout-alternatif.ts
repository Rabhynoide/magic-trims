/**
 * Coûts alternatifs composés du sort lui-même (118.9)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`), après `conditions.ts` qui garde les cas historiques (Snuff Out, Force of Will…).
 * « [If COND, ]you may [pay {M}] [and] [pay N life] [and] exile / sacrifice / discard / return / tap … rather than pay ~'s mana cost » :
 * un coût de mana (`alternativeCost`, {0} par défaut), des PV, un engagement, une carte exilée de la main, un sacrifice (champs `alternative*` de `SpellEffects`)
 * et, pour tout le reste, `alternativeParts` (Gush, Sunscour, Snag, Fireblast, Spinning Darkness, Land Grant). La condition de tête passe par `parseStaticCondition`
 * (`alternativeIfCond`) : pièges, « if you control a Plains », « if it's your turn ».
 * Effets produits : aucun effet de sort, seulement les champs `alternative*`.
 */
import { lireMorceau, type Morceau } from "../morceaux-cout.js";
import type { AltPart } from "../effects-types-sorts.js";
import type { StaticCondition } from "../statics.js";
import { parseStaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";

const COUT = "(?:~'s|this spell's)";
export function lireCoutAlternatif(c: Lecture): boolean {
  const { result } = c;
  const s = c.s.replace(/^[A-Z][a-z]+ — /, "");
  // Reverent Silence : « If you control a Forest, rather than pay … » est lu par `conditions.ts` (PV donnés).
  const m = new RegExp(`^(?:if (.+?), )?you may (.+?) rather than pay ${COUT} mana cost(?: if (.+))?$`, "i").exec(s);
  if (!m || result.alternativeCost) return false;
  const texteConds = [m[1], m[3]].filter((x): x is string => !!x);
  const conds: StaticCondition[] = [];
  for (const t of texteConds) {
    if (/\bcommander\b/i.test(t)) return false;
    const cond = parseStaticCondition(t);
    if (!cond) return false;
    conds.push(cond);
  }
  const morceaux = m[2]!.split(/,? and (?=pay |exile |sacrifice |return |discard |tap |another card|reveal )/i).map((x) => lireMorceau(/^another card$/i.test(x) ? "discard another card" : x));
  if (morceaux.some((x) => x === null)) return false;
  const liste = morceaux as Morceau[];
  const mana = liste.filter((x) => x.k === "mana");
  const vies = liste.filter((x) => x.k === "life");
  const taps = liste.filter((x) => x.k === "tap");
  if (mana.length > 1 || vies.length > 1 || taps.length > 1) return false;
  const parts = liste.filter((x): x is Extract<Morceau, { k: "part" }> => x.k === "part");
  const out: Partial<typeof result> = {};
  out.alternativeCost = mana[0]?.k === "mana" ? mana[0].mana : "{0}";
  if (vies[0]?.k === "life") out.alternativeLife = vies[0].n;
  if (taps[0]?.k === "tap") out.alternativeTap = { filter: taps[0].filter, count: taps[0].count };
  const reste: AltPart[] = [];
  let mvX = false;
  for (const p of parts) {
    const part = p.part;
    // Un seul sacrifice, une seule carte colorée exilée de la main : les champs historiques (menu, bot et moteur les connaissent).
    if (part.kind === "sacrifice" && part.count === 1 && !out.alternativeSacrifice && !parts.some((q) => q !== p && q.part.kind === "sacrifice")) out.alternativeSacrifice = part.filter;
    else if (part.kind === "exileHand" && part.count === 1 && part.color && !out.alternativeExileColor && !parts.some((q) => q !== p && q.part.kind === "exileHand")) {
      out.alternativeExileColor = part.color;
      if (p.mvX) mvX = true;
    } else if (p.mvX) return false;
    else reste.push(part);
  }
  if (mvX) out.alternativeExileMvX = true;
  if (reste.length > 0) out.alternativeParts = reste;
  if (conds.length > 0) out.alternativeIfCond = conds.length === 1 ? conds[0]! : { kind: "all", conds };
  // Lu seulement s'il y a bien un coût autre que du mana (« you may pay {1}{B} rather than … » reste lu par `conditions.ts`) ou une condition.
  if (!out.alternativeLife && !out.alternativeTap && !out.alternativeSacrifice && !out.alternativeExileColor && !out.alternativeParts && conds.length === 0 && out.alternativeCost === "{0}") return false;
  Object.assign(result, out);
  return true;
}
