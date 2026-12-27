// Raccord (702.47a) : « Splice onto Arcane {1}{R} », « Splice onto Arcane—Return a blue creature you control to its owner's hand. »
import { type AltPart } from "./effects-types-sorts.js";
import { libelleAltPart } from "./cout-alternatif-libelles.js";
import { lireMorceau } from "./morceaux-cout.js";
import type { CardData } from "./types.js";

/** Le coût de raccord : du mana, ou des parties payées en cartes, permanents ou points de vie (les mêmes que celles d'un coût alternatif composé). */
export interface CoutRaccord {
  mana: string;
  parts: AltPart[];
}

/** Lit une ligne « Splice onto Arcane … » ; `null` si ce n'en est pas une ou si son coût n'est pas compris. */
export function lireRaccord(ligne: string): CoutRaccord | null {
  const m = /^Splice onto Arcane(?: ((?:\{[^}]+\})+)|\s*[—–]\s*([^(]+?))\.?(?:\s*\(.*\))?$/i.exec(ligne.trim());
  if (!m) return null;
  if (m[1]) return { mana: m[1], parts: [] };
  const morceau = lireMorceau(m[2]!);
  if (morceau?.k === "life") return { mana: "", parts: [{ kind: "life", amount: morceau.n }] };
  return morceau?.k === "part" && !morceau.mvX ? { mana: "", parts: [morceau.part] } : null;
}

/** Le coût de raccord d'une carte, ou `null` si elle n'en a pas (ou s'il n'est pas compris). */
export function spliceCost(data: CardData | undefined): CoutRaccord | null {
  for (const ligne of (data?.oracleText ?? "").split("\n")) {
    const cout = /^Splice onto Arcane/i.test(ligne) ? lireRaccord(ligne) : null;
    if (cout) return cout;
  }
  return null;
}

/** Libellé français du coût (menu de lancer). */
export function libelleRaccord(cout: CoutRaccord): string {
  return [cout.mana, ...cout.parts.map(libelleAltPart)].filter(Boolean).join(", ");
}
