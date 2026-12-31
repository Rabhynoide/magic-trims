/**
 * Statiques de couleur et de type de terrain que le reste de `parseStaticLine` ne lit pas (dernier recours, une lecture existante ne change jamais) :
 * « All creatures are black », « … are the chosen color », « Forests you control are 1/1 green Elf creatures that are still lands », « Creatures of the
 * chosen color get +1/+1 », « ~ has protection from the chosen color », « ~ is every nonbasic land type » (105, 205.3i, 305, 613.1d et 613.1e).
 */
import { parseStaticCondition } from "./statics-conditions.js";
import { COLOR_WORDS, parsePermanentSubject } from "./statics-filtres.js";
import type { PermFilter, StaticAbility } from "./statics-types.js";
import { PROTECTION_CHOSEN_COLOR, PROTECTION_DE_SES_COULEURS, TERRAINS_DE_BASE } from "./text.js";

/** Les types de terrain qui ne sont pas de base (205.3i). */
export const TERRAINS_NON_BASE = ["Cave", "Desert", "Gate", "Lair", "Locus", "Mine", "Planet", "Power-Plant", "Sphere", "Tower", "Town", "Urza's"];

const SOI: PermFilter = { types: [], self: true, whose: "all" };
const rien = { keywords: [] as string[], power: 0, toughness: 0 };

/** « All Slivers », « Each nonland permanent you control », « All nonland permanents », « Creatures of the chosen color ». */
function groupe(texte: string): PermFilter | null {
  if (/^~$/.test(texte)) return SOI;
  if (/^(?:enchanted|equipped)\b/i.test(texte)) return null;
  const choisie = / of the chosen color$/i.test(texte);
  const t = texte.replace(/ of the chosen color$/i, "").replace(/^(?:all|each) /i, "");
  const f = parsePermanentSubject(t) ?? parsePermanentSubject(`${t} on the battlefield`);
  return f && choisie ? (f.chosenColor ? null : { ...f, chosenColor: true }) : f;
}

export function parseStatiqueCouleur(ligne: string, lire: (ligne: string) => StaticAbility | null): StaticAbility | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if (/^as ~ enters, choose a basic land type$/i.test(l)) return { kind: "chooseType", what: "option", options: [...TERRAINS_DE_BASE] };
  if ((m = /^(.+?) (?:is|are) (?:(white|blue|black|red|green|colorless)|(all colors)|the chosen color)$/i.exec(l))) {
    const f = groupe(m[1]!);
    if (!f) return null;
    const couleur = m[2]?.toLowerCase();
    return { kind: "anthem", filters: [f], ...rien, ...(couleur ? { setColors: couleur === "colorless" ? [] : [COLOR_WORDS[couleur]!] } : m[3] ? { setColors: ["W", "U", "B", "R", "G"] } : { couleurChoisie: true as const }) };
  }
  // « … that are still lands », « … . They're still lands » : en plus de leurs autres types (205.1b, 305.9).
  if ((m = /^(.+? are \d+\/\d+ .*?creatures(?: with [a-z, ]+)?)(?: that are still lands|\. they're still lands)$/i.exec(l))) return lire(m[1]!.replace(/ creatures( with .+)?$/i, (_, avec: string | undefined) => ` creatures in addition to their other types${avec ? ` and have ${avec.slice(6)}` : ""}`));
  // Lord of Atlantis : un pluriel sans « s » : « Other Merfolk get … » (tout permanent de ce type, comme « Other Goblins »).
  if ((m = /^other (merfolk|treefolk) (?=get |have )(.+)$/i.exec(l))) {
    const st = lire(`Other ${m[1]!} creatures ${m[2]!}`);
    return st?.kind === "anthem" ? { ...st, filters: st.filters.map((f) => ({ ...f, types: [] })) } : null;
  }
  if (/^~ is every nonbasic land type$/i.test(l)) return { kind: "layered", filters: [SOI], addSubtypes: [...TERRAINS_NON_BASE] };
  if (/^all lands are no longer snow$/i.test(l)) return { kind: "anthem", filters: [{ types: ["land"], whose: "all" }], ...rien, retireSupertypes: ["Snow"] };
  if ((m = /^permanents with ([a-z]+) counters on them are snow$/i.exec(l))) {
    const f = parsePermanentSubject(`permanents on the battlefield with ${m[1]!} counters on them`) ?? parsePermanentSubject(`permanents with ${m[1]!} counters on them`);
    return f ? { kind: "anthem", filters: [f], ...rien, addSupertypes: ["Snow"] } : null;
  }
  if ((m = /^(.+? of the chosen color) gets? ([+-]\d+)\/([+-]\d+)$/i.exec(l))) {
    const f = groupe(m[1]!);
    return f ? { kind: "anthem", filters: [f], keywords: [], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) } : null;
  }
  if ((m = /^(~|enchanted creature) has protection from the chosen color$/i.exec(l))) {
    return m[1] === "~" ? { kind: "anthem", filters: [SOI], ...rien, keywords: [PROTECTION_CHOSEN_COLOR] } : { kind: "attached", ...rien, keywords: [PROTECTION_CHOSEN_COLOR] };
  }
  if ((m = /^(.+?) ha(?:s|ve) protection from each of (?:its|their) colors$/i.exec(l))) {
    const f = groupe(m[1]!);
    return f ? { kind: "anthem", filters: [f], ...rien, keywords: [PROTECTION_DE_SES_COULEURS] } : null;
  }
  return null;
}

/** Magnigoth Treefolk : « For each basic land type among lands you control, ~ has landwalk of that type » : une capacité par type de terrain. */
export function parseTraverseeParType(ligne: string): StaticAbility[] | null {
  if (!/^(?:domain — )?for each basic land type among lands you control, ~ has landwalk of that type\.?$/i.test(ligne.trim())) return null;
  return TERRAINS_DE_BASE.map((t): StaticAbility => {
    const condition = parseStaticCondition(`you control ${t === "Island" ? "an" : "a"} ${t}`)!;
    return { kind: "conditionalSelf", condition, keywords: [`${t.toLowerCase()}walk`], power: 0, toughness: 0 };
  });
}
