/**
 * « …, where X is Q » : réécritures d'un texte qu'aucun lecteur ne lit entier (107.3i : X y vaut Q partout où il apparaît).
 *
 * Le texte est ramené à des tournures déjà lues — une phrase par effet, la définition de X à la fin de chacune, les calculs
 * (« X plus 2 », « half X ») passés dans la quantité — puis relu. La relecture n'est gardée que si elle est lue entière
 * (`parseSpellEffects`, `parseTriggerBody`) : une réécriture ne remplace jamais une lecture.
 */
import { NUMBER_WORDS } from "../text.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const nombre = (w: string): number | undefined => (/^\d+$/.test(w) ? parseInt(w, 10) : NUMBER_WORDS[w.toLowerCase()]);

/** Une phrase (sans son point). Rend une ou plusieurs phrases, ou `null` si rien ne change. */
type Regle = (p: string) => string[] | null;

const REGLES: Regle[] = [
  // Sunflare Shaman : « ~ deals X damage to any target and X damage to itself, where X is Q » ; Eternal Flame : « … and half X damage, rounded up, to you, where … ».
  (p) => {
    const m = /^((?:~|it|this creature) deals) X damage to (.+?) and (half )?X damage,?(?: rounded (up|down),)? to (.+?), where X is (.+)$/i.exec(p);
    if (!m) return null;
    return [`${m[1]!} X damage to ${m[2]!}, where X is ${m[6]!}`, `${m[1]!} X damage to ${m[5]!}, where X is ${m[3] ? `half ${m[6]!}, rounded ${m[4] ?? "down"}` : m[6]!}`];
  },
  // Psionic Entity : « ~ deals 2 damage to any target and 3 damage to itself » (les deux dans la même résolution).
  (p) => {
    const m = /^((?:~|it|this creature) deals) (\w+) damage to (.+?) and (\w+) damage to (itself|himself|herself)$/i.exec(p);
    return m ? [`${m[1]!} ${m[2]!} damage to ${m[3]!}`, `${m[1]!} ${m[4]!} damage to ${m[5]!}`] : null;
  },
  // Gloom Ripper : « target creature you control gets +X/+0 until end of turn and up to one target creature an opponent controls gets -0/-X until end of turn, where … » ;
  // Monoist Circuit-Feeder : « until end of turn, target … gets +X/+0 and target … gets -0/-X, where … ».
  (p) => {
    const m = /^(until end of turn, )?((?:up to one )?(?:other )?target .+? gets [+-]\S+)( until end of turn)? and ((?:up to one )?(?:other )?target .+? gets [+-][^ ,]+)( until end of turn)?(, where X is .+)$/i.exec(p);
    if (!m || (!m[1] && !m[5])) return null;
    return [`${m[2]!} until end of turn${m[6]!}`, `${m[4]!} until end of turn${m[6]!}`];
  },
  // Descendant of Soramaro : « look at the top X cards of your library, where X is Q, then put them back in any order ».
  (p) => {
    const m = /^(look at the top X cards of your library), where X is (.+?), then (put them back in any order)$/i.exec(p);
    return m ? [`${m[1]!}, where X is ${m[2]!}, then ${m[3]!}`] : null;
  },
  // Lunar « draw X cards, where X is Q, then … » : la suite devient une phrase (avec sa propre définition de X si elle en a besoin).
  (p) => {
    const m = /^(.*?\bX\b.*?), where X is (.+?), then (.+)$/i.exec(p);
    if (!m || /^put them back in any order$/i.test(m[3]!) || /\bwhere X is\b/i.test(m[3]!)) return null;
    return [`${m[1]!}, where X is ${m[2]!}`, `Then ${m[3]!}${/\bX\b/.test(m[3]!) ? `, where X is ${m[2]!}` : ""}`];
  },
  // Lobelia : « exile target … card …, then create X Treasure tokens, where X is … » ; Shagrat garde ses deux phrases.
  (p) => {
    const m = /^((?:exile|destroy|return|sacrifice|attach) (?:(?!\bX\b|\bwhere\b).)+?), then (.+?\bX\b.*?, where X is .+)$/i.exec(p);
    return m ? [m[1]!, m[2]!] : null;
  },
  // An-Havva Inn : « You gain X plus 1 life, where X is Q » ; Hellfire : « deals X plus 3 damage to you, where X is Q ».
  (p) => {
    const m = /^(.*)\bX plus (\w+) (.*), where X is (.+)$/i.exec(p);
    return m && !/\bX\b/.test(m[1]! + m[3]!) && nombre(m[2]!) !== undefined ? [`${m[1]!}X ${m[3]!}, where X is ${nombre(m[2]!)!} plus ${m[4]!}`] : null;
  },
  // General Tazri : « Ally creatures you control get +X/+X …, where X is the number of colors among those creatures ».
  (p) => {
    const m = /^(.+? you control) (get .+?), where X is the number of colors among those creatures$/i.exec(p);
    return m ? [`${m[1]!} ${m[2]!}, where X is the number of colors among ${m[1]!}`] : null;
  },
  // Alandra : « ~ and Drakes you control each get +X/+X until end of turn, where X is … ».
  (p) => {
    const m = /^~ and ([^,]+? you control) each get (\+\S+ until end of turn, where X is .+)$/i.exec(p);
    return m ? [`~ gets ${m[2]!}`, `${m[1]!} get ${m[2]!}`] : null;
  },
];

/** Tournures réécrites sur le texte entier (elles touchent plusieurs phrases). */
const TEXTE: [RegExp, string | ((...m: string[]) => string)][] = [
  // Saavik, Themberchaud, Batroc : « she deals X damage to … » : la source.
  [/(^|[.,] )(?:he|she) deals\b/gi, "$1~ deals"],
  // Tymna, Tivash, Mask of Griselbrand, G'raha Tia : « you may pay X life, where X is Q. If you do, draw X cards. » : X est ce qui a été payé (119.4).
  [/\byou may pay X life, where X is ([^.]+)\. If you do, ([^.]*\bX\b[^.]*?)(?=\.|$)/gi, (_, q, suite) => `you may pay life equal to ${q}. If you do, ${suite}, where X is the amount of life paid this way`],
  // Contest of Claws, Bolg : « If excess damage was dealt this way, discover X, where X is that excess damage. »
  [/(\bif excess damage was dealt (?:to that \w+ )?this way, [^.]*where X is )that excess damage\b/gi, "$1the excess damage dealt this way"],
  // Monkey Cage : « When a creature enters, sacrifice ~ and create X …, where X is that creature's mana value » : la créature de l'événement (rien d'autre dans la phrase ne peut l'être).
  [/^((?:sacrifice ~ and )?create X [^.]*, where X is )that creature's mana value(?=\.?$)/i, "$1that permanent's mana value"],
  // Pure Reflection : « the mana value of that spell ».
  [/\bwhere X is the mana value of that spell\b/gi, "where X is that spell's mana value"],
  // Return of the Mole Man, Cloudspire Coordinator : « Create X … tokens …, where X is Q. The tokens have "…" »
  [/\b(create (?:X|\w+) [^.",]+? tokens?(?: named [A-Z][\w'-]*(?: [A-Z][\w'-]*)*)?)(, where X is [^."]+)?\. (?:The tokens have|The token has|It has|They have) ("[^"]+")\.?/gi, (_, jeton, q, texte) => `${jeton} with ${texte}${q ?? ""}.`],
  // Printlifter Ooze : « create a 0/0 … token …. The token enters with X +1/+1 counters on it, where X is Q » (rien ne se passe entre les deux, 608.2f).
  [/\bThe token enters with (X|\w+) (\S+ counters?) on it\b/gi, "Put $1 $2 on it"],
];

/** Le texte réécrit, ou `null` si aucune règle ne s'applique. */
export function reecrireOuXEst(texte: string): string | null {
  if (!/\bwhere X is\b|\bdamage to (?:it|him|her)self\b/i.test(texte)) return null;
  let t = texte;
  for (const [re, par] of TEXTE) t = typeof par === "string" ? t.replace(re, par) : t.replace(re, (...m) => par(...(m as string[])));
  // Phrase par phrase, hors des textes entre guillemets et des puces.
  const morceaux = t.split(/("[^"]*")/);
  t = morceaux
    .map((morceau, i) => (i % 2 === 1 || (morceaux.length > 1 && /\bwith $/i.test(morceau) && !/\./.test(morceau)) ? morceau : morceau.replace(/(^|[.•\n] ?|— )([^.•\n]+?)(?=\.|$|\n)/g, (tout, avant: string, phrase: string) => {
      // « Then … », « When you do, … », « If you do, … » restent devant la première phrase.
      const tete = /^((?:then,? |(?:if|when) you do, )*)(.+)$/i.exec(phrase.trim());
      if (!tete) return tout;
      for (const regle of REGLES) {
        const lu = regle(tete[2]!);
        if (!lu) continue;
        const premiere = tete[1] ? `${tete[1]}${lu[0]!.charAt(0).toLowerCase()}${lu[0]!.slice(1)}` : lu[0]!;
        const majuscule = /^[A-Z]/.test(phrase.trim()) || avant !== "";
        return `${avant}${majuscule ? cap(premiere) : premiere}${lu.slice(1).map((x) => `. ${cap(x)}`).join("")}`;
      }
      return tout;
    })))
    .join("");
  return t === texte ? null : t;
}
