/**
 * Normalisation des bonus de groupe : « Creatures you control get +1/+1 », « Each creature you control gets +1/+1 »,
 * « All creatures get -1/-1 », « Creatures your opponents control gain flying » donnent le même effet `grantAll`
 * (filtre + bonus + mots-clés), quelle que soit la façon de désigner le groupe (« each », « all », pluriel, « other »).
 *
 * Essayé en dernier recours (après tous les motifs particuliers) : aucune phrase déjà lue ne change.
 */
import { parsePermanentFilter } from "./effects-filters.js";
import { knownKeyword } from "./effects-support.js";
import type { Effect } from "./effects-types.js";
import { keywordList } from "./text.js";
import { RE_JUSQU_A_LA_FIN_DU_TOUR_VIRGULE, RE_SUFFIXE_QUI_CONTROLE } from "./motifs-phrases.js";

const PT = "([+-](?:\\d+|X))\\/([+-](?:\\d+|X))";

export function parseGroupSentence(s: string): Effect[] | null {
  const m = new RegExp(
    `^(?:until end of turn, )?(?:(?:all|each) )?(other )?(.+?) (?:each )?(?:gets?|gains?) (?:${PT}(?: and gains? (.+?))?|(.+?))( until end of turn| until your next turn)?$`,
    "i",
  ).exec(s);
  if (!m) return null;
  const leadingDuration = RE_JUSQU_A_LA_FIN_DU_TOUR_VIRGULE.test(s);
  if (!m[7] && !leadingDuration) return null;
  // Le groupe : pas de cible (« target creatures ») ni de pronom ; le filtre doit se lire en entier.
  // « with counters on them » (Mutational Advantage) n'est pas un pronom.
  if (/\b(?:target|it|they|them|that|those|this|each of|up to)\b/i.test(m[2]!.replace(/ with (?:no |an? )?(?:\S+ )?counters? on (?:it|them)$| that (?:aren't|are) of the chosen type$| that shares? a creature type with (?:~|that creature|enchanted creature|equipped creature)$/i, ""))) return null;
  const filter = parsePermanentFilter(m[2]!.replace(/^(?:all|each) /i, ""));
  if (!filter) return null;
  // Un type de créature seul (« All Zombies », « Zombies you control », « Dragon creatures ») : jamais un nom ou un pronom
  // (« He gains … », « Hercules gains … ») : il faut « all / each », un contrôleur ou le mot « creatures ».
  const marked = /^(?:until end of turn, )?(?:all|each) /i.test(s) || RE_SUFFIXE_QUI_CONTROLE.test(m[2]!) || /\b(?:creatures?|permanents?)\b/i.test(m[2]!);
  if (filter.subtype && !marked) return null;
  const keywords = keywordList(m[5] ?? m[6] ?? "");
  if (keywords.length === 0 && !m[3]) return null;
  if (!keywords.every(knownKeyword)) return null;
  // Un bonus de force / d'endurance ne vise que des créatures.
  if (m[3] && !filter.types.includes("creature")) return null;
  const pt = (v: string): number | "X" | "-X" => (/x$/i.test(v) ? (v.startsWith("-") ? "-X" : "X") : parseInt(v, 10));
  // « …gain trample … where X is … » et les durées autres que celles de grantAll ne se lisent pas ici.
  if (m[3] && (/x$/i.test(m[3]) || /x$/i.test(m[4]!))) return null;
  return [
    {
      type: "grantAll",
      filter,
      keywords,
      ...(m[3] ? { power: pt(m[3]), toughness: pt(m[4]!) } : {}),
      ...(m[1] ? { others: true } : {}),
      ...(/next turn/i.test(m[7] ?? "") ? { duration: "untilYourNextTurn" as const } : {}),
    },
  ];
}
