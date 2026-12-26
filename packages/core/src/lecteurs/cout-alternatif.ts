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
import { amount, COLORS, parsePermanentFilter } from "../effects-filters.js";
import type { AltPart } from "../effects-types-sorts.js";
import type { StaticCondition } from "../statics.js";
import { parseStaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";

const COUT = "(?:~'s|this spell's)";
const MOTS = "one|two|three|four|five|six|seven|eight|nine|ten";
const CHIFFRE = `(?:an?|${MOTS}|\\d+)`;

/** Un morceau du coût (« exile two white cards from your hand »), ou `null` s'il n'est pas lu. */
type Morceau =
  | { k: "mana"; mana: string }
  | { k: "life"; n: number }
  | { k: "tap"; filter: NonNullable<ReturnType<typeof parsePermanentFilter>>; count: number }
  | { k: "part"; part: AltPart; mvX?: boolean };

function lireMorceau(brut: string): Morceau | null {
  // Les terrains de base au pluriel (« two Islands ») se lisent au singulier ; le nombre est déjà dans le morceau.
  const t = brut.replace(/\b(Island|Mountain|Forest|Swamp)s\b/g, "$1");
  let m: RegExpExecArray | null;
  if ((m = /^pay ((?:\{[^}]+\})+)$/i.exec(t))) return { k: "mana", mana: m[1]! };
  if ((m = /^pay (\d+) life$/i.exec(t))) return { k: "life", n: parseInt(m[1]!, 10) };
  if (/^reveal your hand$/i.test(t)) return { k: "part", part: { kind: "revealHand" } };
  if ((m = new RegExp(`^exile (${CHIFFRE}) (?:(white|blue|black|red|green) )?cards?( with mana value X)? from your hand$`, "i").exec(t))) {
    const count = amount(m[1]!.replace(/^an?$/i, "1"));
    if (typeof count !== "number") return null;
    return { k: "part", part: { kind: "exileHand", count, ...(m[2] ? { color: COLORS[m[2].toLowerCase()]! } : {}) }, ...(m[3] ? { mvX: true } : {}) };
  }
  if ((m = new RegExp(`^exile the top (${MOTS}) (?:(white|blue|black|red|green) )?cards of your graveyard$`, "i").exec(t))) {
    const count = amount(m[1]!);
    if (typeof count !== "number") return null;
    return { k: "part", part: { kind: "exileGraveyard", count, top: true, ...(m[2] ? { color: COLORS[m[2].toLowerCase()]! } : {}) } };
  }
  if ((m = new RegExp(`^exile (${CHIFFRE}) (creature |artifact |land |instant |sorcery )?cards? from your graveyard$`, "i").exec(t))) {
    const count = amount(m[1]!.replace(/^an?$/i, "1"));
    if (typeof count !== "number") return null;
    return { k: "part", part: { kind: "exileGraveyard", count, ...(m[2] ? { type: m[2].trim() } : {}) } };
  }
  if ((m = new RegExp(`^sacrifice (${CHIFFRE}) (.+)$`, "i").exec(t))) {
    const count = amount(m[1]!.replace(/^an?$/i, "1"));
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    if (typeof count !== "number" || !filter) return null;
    return { k: "part", part: { kind: "sacrifice", count, filter: { ...filter, controller: "you" } } };
  }
  if ((m = new RegExp(`^return (${CHIFFRE}) (.+?) you control to (?:its|their) owner's hand$`, "i").exec(t))) {
    const count = amount(m[1]!.replace(/^an?$/i, "1"));
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    if (typeof count !== "number" || !filter) return null;
    return { k: "part", part: { kind: "bounce", count, filter: { ...filter, controller: "you" } } };
  }
  if ((m = new RegExp(`^discard (?:(${CHIFFRE}) ([A-Z][a-z]+) cards?|another card|(${CHIFFRE}) cards?)$`, "i").exec(t))) {
    if (m[2]) {
      const count = amount(m[1]!.replace(/^an?$/i, "1"));
      return typeof count === "number" ? { k: "part", part: { kind: "discard", count, subtype: m[2] } } : null;
    }
    const count = m[3] ? amount(m[3].replace(/^an?$/i, "1")) : 1;
    return typeof count === "number" ? { k: "part", part: { kind: "discard", count } } : null;
  }
  if ((m = new RegExp(`^tap (${CHIFFRE}) untapped (.+?) you control$`, "i").exec(t))) {
    const count = amount(m[1]!.replace(/^an?$/i, "1"));
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    if (typeof count !== "number" || !filter) return null;
    return { k: "tap", filter: { ...filter, controller: "you" }, count };
  }
  return null;
}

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
