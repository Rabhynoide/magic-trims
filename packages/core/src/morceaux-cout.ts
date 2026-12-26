/**
 * Les morceaux d'un coût alternatif composé (« exile two white cards from your hand », « return a blue creature you control to its owner's hand ») :
 * lus pour « rather than pay » (`lecteurs/cout-alternatif.ts`) et pour les mots-clés à coût non mana (`statics-cout-mot-cle.ts`).
 */
import { amount, COLORS, parsePermanentFilter } from "./effects-filters.js";
import type { AltPart } from "./effects-types-sorts.js";

const MOTS = "one|two|three|four|five|six|seven|eight|nine|ten";
const CHIFFRE = `(?:an?|${MOTS}|\\d+)`;

/** Un morceau du coût (« exile two white cards from your hand »), ou `null` s'il n'est pas lu. */
export type Morceau =
  | { k: "mana"; mana: string }
  | { k: "life"; n: number }
  | { k: "tap"; filter: NonNullable<ReturnType<typeof parsePermanentFilter>>; count: number }
  | { k: "part"; part: AltPart; mvX?: boolean };

export function lireMorceau(brut: string): Morceau | null {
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
