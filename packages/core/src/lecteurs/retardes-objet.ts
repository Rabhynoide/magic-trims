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
const REFERENT = /(?<!\w)(~|this (?:creature|artifact|permanent|enchantment|land|aura|equipment|vehicle|card)|it|that (?:token|creature|card|permanent)|the token|those (?:tokens|creatures|cards|permanents|lands)|the (?:[A-Z][a-z]+ )?tokens|them|each of them)(?!\w)/i;
/** Effets dont l'objet est noté pour l'effet suivant (jeton créé, carte revenue, copie) : « it » les désigne. */
const NOTE = new Set(["token", "copyTarget", "copyEventCard", "copySelf", "copyEach", "copyEquipped", "jetonsCopies", "returnSelfToBattlefield", "fromGraveyard", "returnEventCard", "populate", "returnCards", "remettreMortes"]);
const QUAND = "at the beginning of (?:the|your) next (?:end|cleanup) step|at the beginning of (?:your|their|the) next upkeep|at (?:this turn's next )?end of combat";

type Retarde = Extract<Effect, { type: "delayedObject" }>;
type Etape = Retarde["step"];
const etapeDe = (when: string): Etape => (/end of combat/i.test(when) ? "endCombat" : /cleanup/i.test(when) ? "cleanup" : /your next end step/i.test(when) ? "yourEnd" : /upkeep/i.test(when) ? (/your next/i.test(when) ? "yourUpkeep" : /their next/i.test(when) ? "ownerUpkeep" : "upkeep") : "end");
const INTROS: Record<Etape, string> = { endCombat: "At end of combat", cleanup: "At the beginning of the cleanup step", yourEnd: "At the beginning of the end step", end: "At the beginning of the end step", yourUpkeep: "At the beginning of your upkeep", ownerUpkeep: "At the beginning of your upkeep", upkeep: "At the beginning of your upkeep" };

/** L'effet de la phrase `s` (sans le point final), ou `null` : `precedents` : les effets qui la précèdent, le dernier est `prev` (l'objet qu'il note est celui que « it » désigne), `targetCount` le nombre de cibles déjà lues (« it » ne peut être l'objet de l'événement que sans cible : sinon il peut désigner une cible que `prev` ne porte pas). */
export function lireRetardesObjet(s: string, precedents: Effect[], cardName: string, targetCount: number, suivante?: string): (Extract<Effect, { type: "delayedObject" }> & { phraseSuivante?: true }) | null {
  let when: string | undefined;
  let clause: string | undefined;
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`^(${QUAND}), (.+)$`, "i").exec(s))) [when, clause] = [m[1]!, m[2]!];
  else if ((m = new RegExp(`^(.+?) (${QUAND})$`, "i").exec(s))) [clause, when] = [m[1]!, m[2]!];
  if (!when || !clause) return null;
  // Un objet encore en jeu à renvoyer en main : `delayedAtEnd` (« returnHand »), pas « return ~ to your hand » qui part du cimetière.
  if (/^return (?:it|that creature|that card|~) to your hand$/i.test(clause)) return null;
  const ref = REFERENT.exec(clause);
  if (!ref) return null;
  const word = ref[1]!.toLowerCase();
  const prev = precedents.at(-1);
  const plural = /^(?:those|the (?:[a-z]+ )?tokens|them|each of them)/.test(word);
  const selfWord = word === "~" || word.startsWith("this ");
  const targeted = prev && "target" in prev && typeof (prev as { target?: unknown }).target === "number" ? (prev as { target: number }).target : undefined;
  if (!selfWord && !plural && !(prev && NOTE.has(prev.type)) && targeted === undefined && targetCount > 0) return null;
  // « Put that card onto the battlefield. That creature gains haste. Sacrifice it at … » : l'objet d'un effet précédent passe avant celui de l'événement.
  const rangs = origineDe(precedents);
  const of: Extract<Effect, { type: "delayedObject" }>["of"] = selfWord ? "self" : plural || (prev && NOTE.has(prev.type)) ? "last" : targeted !== undefined ? { target: targeted } : (rangs ? { avant: rangs } : "event");
  const step = etapeDe(when);
  const intro = INTROS[step];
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
  // Corrosive Ooze : « destroy all Equipment attached to that creature » se lit plus bas, la source garde la capacité.
  for (const body of autreObjet || /\battached to that creature\b/i.test(clause) ? [] : [clause.replace(REFERENT, "~"), clause.replace(REFERENT, "it")]) {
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

/** Effets qui déplacent ou créent des objets que la suite désigne par « it », « that card », « the exiled cards »… (leurs objets sont dans `EffectState.objets` ou dans les déplacements de l'effet). */
const PRODUIT = new Set([...NOTE, "putFromHand", "exile", "exileTargets", "exileChosenOwn", "exileAll", "exileGroup", "exileSelf", "exileSelfPermanent", "returnRandomFromGraveyard", "topTake", "exileTop", "exileGraveyard", "chooseDiscard", "deplacerCarte", "graveyardAll"]);
/** Effets qui peuvent s'intercaler sans changer l'objet dont on parle (« It gains haste », « investigate X times »). */
const NEUTRE = new Set(["pumpTarget", "pumpEvent", "pumpDernier", "topGain", "topRest", "investigate", "draw", "life", "shuffle", "goad", "permissionExil", "playExiledFree", "devientCopie", "becomeCopy", "attacksIfAble", "counterTarget", "gainPrecedents", "delayedAtEnd", "delayedObject"]);
/** Le mot qui désigne les objets de l'effet précédent. */
const OBJETS = /(?<![\w-])(?:the exiled cards?|the (?:creature|token|card|permanent)(?: created this way| put onto the battlefield this way)?(?! (?:you|cards?|that|with))|all tokens created this way|(?:that|the) (?:token|creature|card|permanent|artifact|land)s?(?!')|those (?:tokens|creatures|cards|permanents|lands|auras|artifacts)|them|it)(?!\w)/i;

/** Le rang (compté depuis la fin) des effets dont les objets sont ceux de la phrase, ou `null` s'il n'y en a pas de sûr. */
export function origineDe(effects: Effect[]): number[] | null {
  for (let i = effects.length - 1; i >= 0; i--) {
    const type = effects[i]!.type;
    if (PRODUIT.has(type)) {
      const rangs = [effects.length - i];
      // « Exile up to two target creatures » : un effet par cible.
      for (let j = i - 1; j >= 0 && effects[j]!.type === type && "target" in effects[j]!; j--) rangs.push(effects.length - j);
      return rangs;
    }
    if (!NEUTRE.has(type)) return null;
  }
  return null;
}

const SIMPLE: [RegExp, Extract<Effect, { type: "delayedAtEnd" }>["action"]][] = [
  [/^exile OBJ$/i, "exile"],
  [/^sacrifice OBJ$/i, "sacrifice"],
  [/^return OBJ to (?:your|(?:its|their) owner(?:'s|s')) hands?$/i, "returnHand"],
  [/^return OBJ to the battlefield( tapped)?(?: under (?:its|their) owner(?:'s|s') control)?$/i, "returnBattlefield"],
  [/^return OBJ to the command zone$/i, "commandZone"],
  [/^if any of OBJ remain exiled, return OBJ to (?:its|their) owner(?:'s|s') graveyards?$/i, "toGraveyard"],
];

/**
 * Suite plus large de `lireRetardesObjet`, tout à la fin : l'objet est celui d'un effet précédent, même si « It gains haste » les sépare (`avant` : rangs
 * comptés depuis la fin) ; « If you do, » (rien à retarder si rien n'a été exilé ou posé) ; « … if it has mana value 3 or less » (vérifié à la résolution) ;
 * phrases qui suivent et appartiennent à la capacité retardée (« If you lose the flip, sacrifice that creature ») ; corps qui ne parle d'aucun objet
 * (« Discard three cards at the beginning of the next end step »).
 */
export function lireRetardesSuite(s: string, effects: Effect[], cardName: string, cibles: number, suivantes: string[]): { effets: Effect[]; absorbees: number } | null {
  const siFait = /^if you do, /i.test(s);
  const phrase = s.replace(/^if you do, /i, "").replace(/^then /i, "");
  let m: RegExpExecArray | null;
  let quand: string;
  let corps: string;
  if ((m = new RegExp(`^(${QUAND}), (.+)$`, "i").exec(phrase))) [quand, corps] = [m[1]!, m[2]!];
  else if ((m = new RegExp(`^(.+?) (${QUAND})( if .+)?$`, "i").exec(phrase))) [quand, corps] = [m[2]!, `${m[1]!}${m[3] ?? ""}`];
  else return null;
  const step = etapeDe(quand);
  const lit = (corpsLu: string): boolean => {
    const lu = parsePermanentAbilities(`${INTROS[step]}, ${corpsLu}.`, cardName);
    return lu.unknown.length === 0 && lu.triggers.length === 1 && !lu.triggers[0]!.effects.unknown.length && lu.activated.length === 0 && lu.statics.length === 0;
  };
  const avant = origineDe(effects);
  const dernier = effects.at(-1);
  const cible = dernier && ["pumpTarget", "takeControl", "counterTarget", "preventDamage"].includes(dernier.type) && "target" in dernier && typeof dernier.target === "number" ? dernier.target : undefined;
  const soi = dernier?.type === "pumpSelf" || (dernier?.type === "pumpEvent" && cibles === 0);
  // Le « si » de l'effet précédent vaut pour « If you do » (Systems Override).
  const condition = siFait && dernier?.ifTargetIs ? { ifTargetIs: dernier.ifTargetIs } : {};
  if (siFait && !avant && cible === undefined && !soi) return null;
  if (avant && (m = OBJETS.exec(corps))) {
    const reduit = corps.replace(new RegExp(OBJETS.source, "gi"), "OBJ");
    if (step === "end" || step === "yourEnd") for (const [re, action] of SIMPLE) {
      const lu = re.exec(reduit);
      if (lu) return { effets: [{ type: "delayedAtEnd", action, of: { avant }, ...(lu[1] ? { tapped: true as const } : {}), ...(step === "yourEnd" ? { aToi: true as const } : {}), ...condition }], absorbees: 0 };
    }
  }
  const of: Retarde["of"] | null = avant ? { avant } : cible !== undefined ? { target: cible } : soi || (!dernier && cibles === 0) ? (soi ? "self" : null) : null;
  // Les phrases qui suivent, tant qu'elles dépendent de la capacité retardée.
  let n = 0;
  while (n < Math.min(2, suivantes.length) && /^(?:if you (?:do|don't|lose|win)|when you do|otherwise|the token enters)\b/i.test(suivantes[n]!)) n++;
  // Obzedat : « return it to the battlefield … at the beginning of your next upkeep. It gains haste. » : le permanent revenu, pas la carte encore en exil.
  if (n === 0 && /^(?:return|put) .+ (?:to|onto) the battlefield\b/i.test(corps) && /^(?:it|that creature|that permanent) gains haste\b/i.test(suivantes[0] ?? "")) n = 1;
  for (let k = n; k >= 0; k--) {
    const texte = [corps, ...suivantes.slice(0, k).map((p) => p.replace(/\.$/, ""))].join(". ");
    if (of && OBJETS.test(texte)) {
      const tous = new RegExp(OBJETS.source, "gi");
      const base = texte.replace(/ to your hand\b/i, " to its owner's hand").replace(/ (?:on|to) the bottom of your library\b/i, " on the bottom of its owner's library");
      let premier = true;
      const mixte = base.replace(tous, () => (premier ? ((premier = false), "~") : "it"));
      const si = /^(.+?) if ((?:it|that creature|that permanent) .+)$/i.exec(base);
      const essais = [base.replace(tous, "~"), mixte, base.replace(tous, "it"), ...(si ? [`if ${si[2]!.replace(tous, "it")}, ${si[1]!.replace(tous, "~")}`, `if ${si[2]!.replace(tous, "~")}, ${si[1]!.replace(tous, "it")}`] : [])];
      const text = essais.find(lit);
      if (text) return { effets: [{ type: "delayedObject", text, step, of, ...condition }], absorbees: k };
    }
    // Ideas Unbound, Bearer of the Heavens, Erica Ortegas : le corps se lit seul ; la source garde la capacité retardée.
    if (!OBJETS.test(corps) && !/\b(?:that|those|its?|their|them|they|this way)\b/i.test(texte) && lit(texte)) {
      const lu = parsePermanentAbilities(`${INTROS[step]}, ${texte}.`, cardName).triggers[0]!;
      if (lu.effects.targets.length === 0) return { effets: [{ type: "delayedObject", text: texte, step, of: "self", ...(siFait && avant ? { siObjets: avant } : {}), ...condition }], absorbees: k };
    }
  }
  return null;
}
