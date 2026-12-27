/**
 * Capacités retardées sur un objet (603.7)
 *
 * Lecture de dernier recours de `parseSpellEffects` (appelée par `effects.ts` quand ni les lecteurs, ni les synonymes, ni la relecture à la suite n'ont lu la phrase : une lecture existante ne change jamais) :
 * « sacrifice it at the beginning of the next end step », « remove a +1/+1 counter from it at end of combat », « at the beginning of your next end step, exile it »,
 * « return it to the battlefield … at the beginning of the next end step ».
 * Effets produits : `delayedObject` (texte de la capacité retardée relu comme une déclenchée : `parsePermanentAbilities`).
 * Il ne lit que ce que `prevention-fin-tour.ts` (`delayedAtEnd`), `effects-trigger.ts` (`eventCardToHandAtEnd`) et les autres lecteurs laissent non reconnu.
 */
import type { Effect } from "../effects-types.js";
import { parsePermanentAbilities } from "../triggers.js";

/** Désigne l'objet : la source (« ~ », « this creature »), la carte de l'événement ou l'objet de l'effet précédent (« it », « that token »), plusieurs (« those tokens »). */
const REFERENT = /(?<!\w)(~|this (?:creature|artifact|permanent|enchantment|land|aura|equipment|vehicle|card)|it|that (?:token|creature|card|permanent)|the token|those (?:tokens|creatures|cards|permanents|lands)|the tokens|them|each of them)(?!\w)/i;
/** Effets dont l'objet est noté pour l'effet suivant (jeton créé, carte revenue, copie) : « it » les désigne. */
const NOTE = new Set(["token", "copyTarget", "copyEventCard", "copySelf", "copyEach", "copyEquipped", "jetonsCopies", "returnSelfToBattlefield", "fromGraveyard", "returnEventCard", "populate", "returnCards"]);
const QUAND = "at the beginning of (?:the|your) next end step|at (?:this turn's next )?end of combat";

/** L'effet de la phrase `s` (sans le point final), ou `null` : `prev` est l'effet qui la précède (l'objet qu'il note est celui que « it » désigne), `targetCount` le nombre de cibles déjà lues (« it » ne peut être l'objet de l'événement que sans cible : sinon il peut désigner une cible que `prev` ne porte pas). */
export function lireRetardesObjet(s: string, prev: Effect | undefined, cardName: string, targetCount: number, suivante?: string): (Extract<Effect, { type: "delayedObject" }> & { phraseSuivante?: true }) | null {
  let when: string | undefined;
  let clause: string | undefined;
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`^(${QUAND}), (.+)$`, "i").exec(s))) [when, clause] = [m[1]!, m[2]!];
  else if ((m = new RegExp(`^(.+?) (${QUAND})$`, "i").exec(s))) [clause, when] = [m[1]!, m[2]!];
  if (!when || !clause) return null;
  const ref = REFERENT.exec(clause);
  if (!ref) return null;
  const word = ref[1]!.toLowerCase();
  const plural = /^(?:those|the tokens|them|each of them)/.test(word);
  const selfWord = word === "~" || word.startsWith("this ");
  const targeted = prev && "target" in prev && typeof (prev as { target?: unknown }).target === "number" ? (prev as { target: number }).target : undefined;
  if (!selfWord && !plural && !(prev && NOTE.has(prev.type)) && targeted === undefined && targetCount > 0) return null;
  const of: Extract<Effect, { type: "delayedObject" }>["of"] = selfWord ? "self" : plural || (prev && NOTE.has(prev.type)) ? "last" : targeted !== undefined ? { target: targeted } : "event";
  const step = /end of combat/i.test(when) ? "endCombat" : /your next end step/i.test(when) ? "yourEnd" : "end";
  const intro = step === "endCombat" ? "At end of combat" : "At the beginning of the end step";
  // Le corps est relu tel qu'il le sera au moment de l'étape (l'objet est la source de la capacité retardée) : « ~ », sinon « it » (retours de carte).
  // « ~ deals 1 damage to that creature » parle de deux objets : lu plus bas.
  const autreObjet = selfWord && /\b(?:that|the other) creature(?!')/i.test(clause);
  // Grave Betrayal : « return it to the battlefield under your control … at the beginning of the next end step. That creature is a black Zombie in addition to its other colors and types. » :
  // la phrase suivante dit ce qu'est la créature une fois revenue ; elle est lue avec la capacité retardée.
  const enPlus = suivante ? /^that creature is (an? (?:white|blue|black|red|green) [A-Z][a-z]+ in addition to its other colors and types)$/i.exec(suivante.replace(/\.$/, "")) : null;
  if (enPlus && /^return it to the battlefield\b/i.test(clause)) {
    const body = `${clause.replace(REFERENT, "it")}. It's ${enPlus[1]!}`;
    const lu = parsePermanentAbilities(`${intro}, ${body}.`, cardName);
    if (lu.unknown.length === 0 && lu.triggers.length === 1 && lu.triggers[0]!.effects.unknown.length === 0) return { type: "delayedObject", text: body, step, of, phraseSuivante: true };
  }
  for (const body of autreObjet ? [] : [clause.replace(REFERENT, "~"), clause.replace(REFERENT, "it")]) {
    const lu = parsePermanentAbilities(`${intro}, ${body}.`, cardName);
    if (lu.unknown.length === 0 && lu.triggers.length === 1 && lu.triggers[0]!.effects.unknown.length === 0) return { type: "delayedObject", text: body, step, of };
  }
  // Sawtooth Ogre, Tolarian Entrancer, Venom : l'objet n'est pas la source de la capacité retardée (« ~ deals 1 damage to that creature at end of combat ») :
  // la source la garde, l'objet de l'événement reste « that creature ».
  if (!prev && targetCount === 0 && /\b(?:that creature|the other creature)(?!')/i.test(clause)) {
    const body = clause.replace(/\bthe other creature\b/i, "that creature");
    const lu = parsePermanentAbilities(`${intro}, ${body}.`, cardName);
    if (lu.unknown.length === 0 && lu.triggers.length === 1 && lu.triggers[0]!.effects.unknown.length === 0) return { type: "delayedObject", text: body, step, of: "event", porteur: true };
  }
  return null;
}
