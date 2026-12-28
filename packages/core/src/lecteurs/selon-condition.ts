/**
 * « If <condition>, A. Otherwise, B », « A if <condition> », « A. If <condition>, B instead » : une condition d'état au milieu d'un texte (608.2c)
 *
 * Dernier recours d'un texte que les lecteurs n'ont pas lu entier : chaque phrase est séparée de sa condition (lue par `parseStaticCondition`), relue sans
 * elle à la suite des phrases d'avant, puis ses effets portent la condition (`ifCond`). Une lecture existante ne change jamais.
 * La condition est vérifiée une seule fois, à la première phrase qui en dépend : `condNote` nomme cette vérification (`EffectState.condNotes`), si bien que
 * « Otherwise » et les effets suivants de la même phrase gardent la réponse même si le premier effet a changé l'état de la partie.
 */
import type { Effect, SpellEffects } from "../effects-types.js";
import { parseStaticCondition } from "../statics.js";
import type { StaticCondition } from "../statics-types.js";
import { NUMBER_WORDS, stripAbilityWord } from "../text.js";
import { splitSentencesOutsideQuotes } from "./outils.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const point = (t: string): string => (/[.")]$/.test(t) ? t : `${t}.`);

type Lire = (texte: string) => SpellEffects;
type Selon = { cond: StaticCondition; note: string; sujet: string | null; non?: true };
type Morceau = { cond: StaticCondition; texte: string; corps: string; /** « A if C » : le corps vient avant la condition, ses pronoms ne la reprennent pas. */ apres?: true };

/** Une condition qui parle d'un objet de l'effet (« it was a land card », « that player … ») ou de ce qu'il vient de faire (« this way ») n'est pas un état de la partie. */
const HORS_ETAT = /^(?:it|its|it's|he|she|his|her|they|their|that|those|this spell|the)\b|\b(?:this way|would|do|does|don't|doesn't|instead)$|\bthis way\b/i;

function condition(texte: string): StaticCondition | null {
  if (HORS_ETAT.test(texte.trim()) || /[."]/.test(texte)) return null;
  const c = parseStaticCondition(texte);
  // « ~ was kicked », « targets » : le sort en cours de lancement, pas l'état de la partie.
  return c && c.kind !== "targets" ? c : null;
}

/** « If C, A » ; « A if C » ; « A unless C » : la condition et le reste, ou `null`. */
function separer(phrase: string): Morceau | null {
  const tete = /^if (.+)$/i.exec(phrase);
  if (tete) {
    for (const v of tete[1]!.matchAll(/, /g)) {
      const cond = condition(tete[1]!.slice(0, v.index));
      if (cond) return { cond, texte: tete[1]!.slice(0, v.index), corps: tete[1]!.slice(v.index + 2) };
    }
    // Moon-Circuit Hacker : « If you do, discard a card unless ~ entered this turn » : « if you do » reste avec l'effet.
    if (!/^if you do, /i.test(phrase)) return null;
  }
  if (/\bif able\b|\bas though\b|["•]/i.test(phrase)) return null;
  const sauf = phrase.indexOf(" unless ");
  if (sauf > 0) {
    const cond = condition(phrase.slice(sauf + 8));
    return cond && { cond: { kind: "not", cond }, texte: phrase.slice(sauf + 1), corps: phrase.slice(0, sauf), apres: true };
  }
  const i = phrase.lastIndexOf(" if ");
  const cond = i > 0 ? condition(phrase.slice(i + 4)) : null;
  return cond && { cond, texte: phrase.slice(i + 4), corps: phrase.slice(0, i), apres: true };
}

/** Le sujet de la condition, si c'est la source ou le permanent auquel elle est attachée. */
const sujetDe = (texte: string): string | null => /^(?:equipped|enchanted) (?:creature|permanent|land|artifact)\b/i.exec(texte)?.[0].toLowerCase() ?? (/^~(?:'s)? |\bon ~$/.test(texte) ? "~" : null);

/** « if ~ has no counters on it, sacrifice it », « if equipped creature is a Vampire, put two counters on it » : le pronom reprend le sujet de la condition. */
function nommerLeSujet(sujet: string | null, corps: string): string {
  const pronom = /\bit\b(?!')|\bits\b/i;
  const i = corps.search(pronom);
  // Un autre nom entre les deux : le pronom lui revient.
  if (!sujet || i < 0 || /\b(?:target|tokens?|cards?|creatures?|artifacts?|permanents?|lands?|spells?|opponent|player)\b/i.test(corps.slice(0, i))) return corps;
  return corps.replace(/\bit\b(?!')/gi, sujet).replace(/\bits\b/gi, `${sujet}'s`);
}

/** Le corps parle d'un objet ou d'un nombre que la condition introduit : sans elle, il serait lu de travers. */
const renvoie = (texte: string, corps: string): boolean =>
  /\b(?:that (?:many|much)|the difference)\b/i.test(corps) ||
  (/\b(?:a player|an opponent|another player|each player)\b/i.test(texte) && /\b(?:that player|that opponent|they|their|the player)\b/i.test(corps)) ||
  (/\b(?:an?|another|exactly one) /i.test(texte) && /^[^"]*?\b(?:that|those) (?:creatures?|permanents?|artifacts?|lands?|cards?)\b/i.test(corps) && !/\btarget\b/i.test(corps));

/** « create two of those tokens instead » : la phrase d'avant, avec ce nombre. */
function autantDeJetons(corps: string, avant: string | undefined): string {
  const m = /^create (\w+) of those tokens$/i.exec(corps);
  const n = m && NUMBER_WORDS[m[1]!.toLowerCase()];
  const un = n && avant ? /^create an? (.+?) token( .+)?$/i.exec(avant.replace(/\.$/, "")) : null;
  return un ? `create ${m![1]!} ${un[1]!} tokens${un[2] ?? ""}` : corps;
}

export function lireSelonCondition(texte: string, lire: Lire): SpellEffects | null {
  if (!/\b(?:if|unless)\b/i.test(texte) || /[•\n]/.test(texte)) return null;
  // « Remove a hope counter from ~. If you do, draw a card. » (Dawn of a New Age) : une seule action, lue d'un bloc.
  const phrases = splitSentencesOutsideQuotes(texte.trim()).map((p) => p.trim()).filter(Boolean).reduce<string[]>((l, p) => (/^if you do, /i.test(p) && l.length > 0 && !separer(p.replace(/\.$/, "")) ? [...l.slice(0, -1), `${l.at(-1)!} ${p}`] : [...l, p]), []);
  // « Whenever X, if C, A » : la condition de tête est celle du déclencheur (603.4, `triggers-si.ts`), sauf si « Otherwise » dit l'autre cas.
  // « {0}: If ~ is tapped, … » (Eater of the Dead) : l'état de la source, lu ici.
  if (/^(?:[A-Z][\w' -]* — )?if (?!you do\b|~)/i.test(phrases[0] ?? "") && !/^otherwise, /i.test(phrases[1] ?? "")) return null;
  /** Les phrases déjà lues, sans leur condition ; `branche` : la phrase conditionnelle qui précède, que « Otherwise » ne suit pas. */
  let dit: string[] = [];
  const lus: { effects: Effect[]; phrase: string; selon?: Selon }[] = [];
  const out: SpellEffects = { targets: [], effects: [], unknown: [] };
  let vues = 0;
  /** Lit `phrase` à la suite de `avant` : ses seuls effets, si les cibles d'avant n'ont pas bougé. */
  const ajouter = (avant: string[], phrase: string, selon?: Selon): boolean => {
    const base = avant.length > 0 ? lire(avant.join(" ")) : null;
    const lu = lire([...avant, point(cap(phrase))].join(" "));
    if (lu.unknown.length > 0 || lu.modes || lu.optionalCost || lu.additionalCosts) return false;
    const n = base?.effects.length ?? 0;
    const cibles = base?.targets.length ?? 0;
    if (lu.effects.length <= n || JSON.stringify(lu.effects.slice(0, n)) !== JSON.stringify(base?.effects ?? []) || JSON.stringify(lu.targets.slice(0, cibles)) !== JSON.stringify(base?.targets ?? [])) return false;
    // Une branche écartée de la relecture avait ses propres cibles : les rangs ne correspondraient plus.
    if (cibles !== out.targets.length) return false;
    const effects = lu.effects.slice(n);
    if (selon && effects.some((e) => e.ifCond)) return false;
    if (selon) for (const e of effects) Object.assign(e, { ifCond: selon.cond, condNote: selon.note, ...(selon.non ? { condNon: true } : {}) });
    out.targets.push(...lu.targets.slice(cibles));
    out.effects.push(...effects);
    lus.push({ effects, phrase, ...(selon ? { selon } : {}) });
    return true;
  };
  for (const [i, brute] of phrases.entries()) {
    const phrase = stripAbilityWord(brute.replace(/\.$/, "")).replace(/^then (?=if )/i, "");
    const sinon = /^otherwise, (.+)$/i.exec(phrase);
    const precedent = lus.at(-1);
    if (sinon) {
      if (!precedent?.selon || precedent.selon.non) return null;
      const avant = dit.slice(0, -1);
      const corps = nommerLeSujet(precedent.selon.sujet, sinon[1]!);
      if (renvoie(precedent.selon.note, corps) || !ajouter(avant, corps, { ...precedent.selon, non: true })) return null;
      dit = [...avant, point(cap(corps))];
      continue;
    }
    const s = separer(phrase);
    if (!s) {
      if (!ajouter(dit, phrase)) return null;
      dit.push(point(cap(phrase)));
      continue;
    }
    vues++;
    const selon: Selon = { cond: s.cond, note: `${i}:${s.texte}`, sujet: sujetDe(s.texte) };
    const auLieu = /^instead,? (.+)$/i.exec(s.corps) ?? /^(.+?),? instead$/i.exec(s.corps);
    let corps = nommerLeSujet(sujetDe(s.texte), auLieu ? auLieu[1]! : s.corps);
    if (!s.apres && renvoie(s.texte, corps)) return null;
    let avant = dit;
    if (auLieu) {
      // Aerith, Last Ancient : « return target creature card … to your hand. If C, return that card to the battlefield instead » : la même cible, une autre destination.
      const retour = precedent?.effects.length === 1 ? precedent.effects[0]! : undefined;
      if (/^return (?:that card|it) to the battlefield$/i.test(corps) && retour?.type === "fromGraveyard" && retour.to === "hand" && !retour.ifCond && retour.ifPaid === undefined) {
        out.effects.push({ ...retour, to: "battlefield", ifCond: s.cond, condNote: selon.note });
        Object.assign(retour, { ifCond: s.cond, condNote: selon.note, condNon: true });
        lus.push({ effects: [out.effects.at(-1)!], phrase, selon });
        continue;
      }
      // 608.2e : la phrase remplacée n'a lieu que si la condition n'est pas remplie.
      if (!precedent || precedent.selon || precedent.effects.some((e) => e.ifCond || e.ifPaid !== undefined) || out.targets.length > 0) return null;
      corps = autantDeJetons(corps, precedent.phrase);
      for (const e of precedent.effects) Object.assign(e, { ifCond: s.cond, condNote: selon.note, condNon: true });
      avant = dit.slice(0, -1);
    }
    if (!ajouter(avant, corps, selon)) return null;
    dit = [...avant, point(cap(corps))];
  }
  return vues > 0 ? out : null;
}
