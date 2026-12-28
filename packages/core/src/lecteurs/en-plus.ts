/**
 * Types et couleurs ajoutés (205.1b, 105.3)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant le dernier recours : il ne lit que ce que les
 * autres ne lisent pas) : « [Until end of turn,] X becomes / is … in addition to its other colors and types [and gains …] ». Le sujet est la source,
 * une cible, l'objet de l'événement, un groupe, ou ce que la phrase précédente vient de mettre sur le champ de bataille ; les prédicats se lisent
 * par `lireFormeEnPlus`, commune avec les statiques.
 * Effet produit : `devientEnPlus`.
 */
import { parsePermanentFilter } from "../effects-filters.js";
import type { Effect } from "../effects-types.js";
import { lireFormeEnPlus } from "../forme-en-plus.js";
import { RE_EN_PLUS } from "../motifs-phrases.js";
import type { Lecteur, Lecture } from "./contexte.js";
import { objetDe, type Objet } from "./types-creature.js";

type EnPlus = Extract<Effect, { type: "devientEnPlus" }>;
type Sujet = Omit<Objet, "sur"> & Pick<EnPlus, "sur" | "sauf">;

const RE_PERD_AUTRES_TYPES = /,? and loses all other card types(?: and abilities)?$/i;
const RE_PRONOM = /^(?:it|he|she|they|that (?:creature|permanent|land|artifact|card)|those (?:creatures|permanents|lands|cards)|each of (?:them|those (?:creatures|permanents|cards))|the creature)$/i;
/** Une phrase qui met des cartes sur le champ de bataille : le pronom qui suit les désigne. */
const RE_ARRIVEE = /\b(?:return|returns|put|puts)\b[^"]*\b(?:to|onto) the battlefield\b/i;
/** Effets sur la source elle-même : « Put a charge counter on ~. It becomes … ». */
const surLaSource = (e: Effect | undefined): boolean => !!e && (e.type === "counterSelf" || e.type === "pumpSelf" || e.type === "untapSelf" || (e as { self?: boolean }).self === true || (e as { sur?: string }).sur === "source");

export function sujetDe(c: Lecture, texte: string, autres: () => readonly Lecteur[]): Sujet | null {
  const { result } = c;
  if (!RE_PRONOM.test(texte)) {
    const autresQue = /^(?:each )?other (.+)$/i.exec(texte);
    if (autresQue && !/\btarget\b/i.test(texte)) {
      const filter = parsePermanentFilter(autresQue[1]!);
      return filter ? { filter, sauf: "source" } : null;
    }
    // « Up to two target Swamps each become … ».
    return objetDe(c, texte.replace(/^(?:Up to|Target|Another|Any|Each|All)\b/, (t) => t.toLowerCase()).replace(/ each$/i, ""), autres);
  }
  const avant = c.sentences.slice(0, c.index);
  const arrivee = avant.map((t) => RE_ARRIVEE.test(t)).lastIndexOf(true);
  // Une phrase non lue avant celle-ci : on ne sait pas de quoi parle le pronom.
  if (result.unknown.length > 0) return null;
  if (arrivee >= 0 && !avant.slice(arrivee + 1).some((t) => /\btarget\b/i.test(t))) return result.effects.length > 0 ? { sur: "arrives" } : null;
  const dernier = result.targets.length - 1;
  if (dernier >= 0) {
    if (!result.targets[dernier]!.permanent) return null;
    const pluriel = /^(?:they|those|each)\b/i.test(texte);
    // « Target creature … another target creature … » : un seul objet peut être « it ».
    if (pluriel) return { target: 0, each: true };
    return { target: dernier };
  }
  if (surLaSource(result.effects.at(-1))) return { sur: "source" };
  return /^(?:that|it$)/i.test(texte) && !/^that card$/i.test(texte) ? { sur: "event" } : null;
}

export function lireEnPlus(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    // Sorin, Vampire Lord : « Until end of turn, each Vampire you control gains "{T}: Gain control of target creature." » : une capacité donnée, sans autre changement.
    const capacite = !RE_EN_PLUS.test(c.s) && /\bgains? (?:[a-z ,]+ and )?"[^"]+"/.test(c.s);
    // « becomes a Treasure artifact with "…" and loses all other card types and abilities » : même grammaire, types remplacés (205.1a).
    const remplace = RE_PERD_AUTRES_TYPES.test(c.s);
    if (!capacite && !RE_EN_PLUS.test(c.s) && !remplace) return false;
    let s = remplace ? c.s.replace(RE_PERD_AUTRES_TYPES, " in addition to its other types") : c.s;
    let m: RegExpExecArray | null;
    let duree: EnPlus["duration"] = "forever";
    let marqueur: string | undefined;
    let siPas: string | undefined;
    let siEst: string | undefined;
    // « If ~ isn't a creature, it becomes … » (Answered Prayers), « If it isn't a creature, … » (Pizza Face).
    if ((m = /^if (~|it|that permanent) isn't an? (creature|artifact|enchantment|land), (?:it|~) (.+)$/i.exec(s))) {
      siPas = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
      s = `${m[1]!} ${m[3]!}`;
    } else if ((m = /^if it's an? (creature|artifact|enchantment|land), (it(?:'s| is| becomes) .+)$/i.exec(s))) {
      siEst = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
      s = m[2]!;
    }
    if ((m = /^until (end of turn|your next turn), (.+)$/i.exec(s)) || (m = /^for as long as (?:it|that (?:creature|land|permanent)) has an? ([a-z]+) counter on it, (.+)$/i.exec(s))) {
      if (/^for /i.test(s)) marqueur = m[1]!.toLowerCase();
      else duree = /next/i.test(m[1]!) ? "untilYourNextTurn" : undefined;
      s = m[2]!;
    } else if ((m = /^(.+?),? until (end of turn|your next turn)$/i.exec(s))) {
      duree = /next/i.test(m[2]!) ? "untilYourNextTurn" : undefined;
      s = m[1]!;
    } else if ((m = /^(.+?) for as long as it has an? ([a-z]+) counter on it$/i.exec(s))) {
      marqueur = m[2]!.toLowerCase();
      s = m[1]!;
    }
    s = s.replace(/^(it|he|she)'s /i, "$1 is ").replace(/^they're /i, "they are ").replace(/^have (.+?) become /i, "$1 becomes ");
    if (!(m = /^(.+?) (?=(?:gets?|gains?|has|have|is|are|becomes?|loses?) )(.+)$/i.exec(s))) return false;
    const forme = lireFormeEnPlus(m[2]!, capacite);
    if (capacite && !forme?.abilities) return false;
    if (!forme || (forme.bonus && (duree || marqueur))) return false;
    if (remplace) {
      if (!forme.types) return false;
      forme.remplace = true;
      forme.perdTout = true;
    }
    // Une durée au milieu (« it gains haste until end of turn, and it becomes … ») n'est pas commune à toute la phrase.
    if (/\buntil\b/i.test(m[2]!.replace(/"[^"]*"/g, ""))) return false;
    const effets = c.result.effects.length;
    const sujet = sujetDe(c, m[1]!, autres);
    if (!sujet) return false;
    c.result.effects.splice(effets);
    c.result.effects.push({ type: "devientEnPlus", forme, ...sujet, ...(marqueur ? { marqueur } : {}), ...(siPas ? { siPas } : {}), ...(siEst ? { siEst } : {}), ...(duree ? { duration: duree } : {}) });
    return true;
  };
}
