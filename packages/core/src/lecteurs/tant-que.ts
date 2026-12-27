/**
 * Durée « for as long as … » (611.2b)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant le dernier recours : il ne lit que ce que les autres
 * ne lisent pas). La durée est mise à part (`lireDuree`, une ou plusieurs conditions), puis le reste de la phrase est relu par les autres lecteurs avec
 * une durée qu'ils connaissent (« until end of turn »), ou lu ici (contrôle, dégagement, mise hors phase, capacités données) ; chaque effet reçoit
 * la brique commune `Effect.tantQue`, qui remplace sa durée à l'exécution.
 * Effets produits : ceux de la phrase relue, `takeControl`, `noUntap`, `devientEnPlus`.
 */
import type { Effect } from "../effects-types.js";
import { lireFormeEnPlus } from "../forme-en-plus.js";
import type { TantQue } from "../types.js";
import type { Lecteur, Lecture } from "./contexte.js";
import { sujetDe } from "./en-plus.js";

const SOURCE = "(?:~|this (?:creature|artifact|enchantment|land|permanent|saga|aura|equipment|vehicle))";
const OBJET = "(?:it|that (?:creature|land|permanent|artifact|attraction)|they|those (?:creatures|lands|permanents))";

/** « you control ~ and ~ remains tapped », « it has a bounty counter on it » → conditions ; `null` si l'une n'est pas comprise. */
export function lireDuree(texte: string, sujetSource = false): TantQue[] | null {
  const out: TantQue[] = [];
  for (const t of texte.trim().split(/ and (?=~|this |you |that |it )/i)) {
    let m: RegExpExecArray | null;
    if (new RegExp(`^you control ${SOURCE}$`, "i").test(t)) out.push("control");
    else if (new RegExp(`^${SOURCE} remains on the battlefield$`, "i").test(t)) out.push("battlefield");
    else if (new RegExp(`^${SOURCE} remains tapped$`, "i").test(t)) out.push("tapped");
    else if (/^it remains tapped$/i.test(t)) out.push(sujetSource ? "tapped" : "engagee");
    else if (/^that creature is enchanted$/i.test(t)) out.push("enchantee");
    else if (/^they're the monarch$/i.test(t)) out.push("monarque");
    else if (new RegExp(`^that creature's power remains less than or equal to ${SOURCE}'s power$`, "i").test(t)) out.push("forceMax");
    else if ((m = new RegExp(`^${OBJET} ha(?:s|ve) an? ([a-z]+|[+-]\\d+/[+-]\\d+) counters? on (?:it|them)$`, "i").exec(t))) out.push({ marqueur: m[1]!.toLowerCase() });
    else return null;
  }
  return out;
}

/** Les effets dont tout ce qui dure passe par `addContinuousEffect` ou `addPtBoost` (`layers.ts`), donc par la durée imposée. */
function accepte(e: Effect): boolean {
  if (e.duration && e.duration !== "forever") return false;
  switch (e.type) {
    case "pumpTarget":
    case "pumpSelf":
    case "grantAll":
    case "grantTrigger":
    case "grantTriggerSelf":
    case "setBasePT":
    case "loseAllAbilities":
    case "takeControl":
    case "devientEnPlus":
    case "changerTypes":
    case "changerTerrain":
      return true;
    case "animate":
      return !e.setTypes && !e.name;
    case "noUntap":
      return !e.steps && !e.hold;
    default:
      return false;
  }
}

/** Relit la phrase par les autres lecteurs ; ses effets s'ils acceptent tous la durée, sinon tout est remis comme avant. */
function relire(c: Lecture, phrase: string, autres: () => readonly Lecteur[]): Effect[] | null {
  const { result } = c;
  const { s, sentence } = c;
  const avant = { effects: result.effects.length, targets: result.targets.length, unknown: result.unknown.length, derniers: structuredClone(result.effects) };
  c.s = c.sentence = phrase;
  const lu = autres().some((lire) => lire(c));
  c.s = s;
  c.sentence = sentence;
  const effets = result.effects.slice(avant.effects);
  const memes = JSON.stringify(result.effects.slice(0, avant.effects)) === JSON.stringify(avant.derniers);
  if (lu && memes && result.unknown.length === avant.unknown && effets.length > 0 && effets.every(accepte)) {
    result.effects.length = avant.effects;
    return effets;
  }
  result.effects.splice(0, result.effects.length, ...avant.derniers);
  result.targets.length = avant.targets;
  result.unknown.length = avant.unknown;
  return null;
}

/** L'effet « de durée » d'une phrase sans sa durée. */
function lireCorps(c: Lecture, corps: string, autres: () => readonly Lecteur[]): Effect[] | null {
  const { result } = c;
  const effets = result.effects.length;
  const cibles = result.targets.length;
  let m: RegExpExecArray | null;
  const annuler = (): null => {
    result.effects.length = effets;
    result.targets.length = cibles;
    return null;
  };
  const sujet = (texte: string) => {
    const lu = sujetDe(c, texte, autres);
    result.effects.splice(effets);
    return lu;
  };
  // « gain control of that permanent, it loses all abilities, and it can't attack or block » (Opportunistic Dragon) : plusieurs effets, une seule durée.
  if ((m = /^((?:you )?gain control of that (?:creature|permanent|artifact)), (it .+)$/i.exec(corps))) {
    const [a, b] = [lireCorps(c, m[1]!, autres), lireCorps(c, m[2]!, autres)];
    return a && b ? [...a, ...b] : annuler();
  }
  if ((m = /^(?:you )?gain control of (.+)$/i.exec(corps))) {
    const relu = relire(c, `gain control of ${m[1]!}`, autres);
    if (relu) return relu;
    const objet = sujet(m[1]!);
    if (!objet) return annuler();
    if (objet.target === undefined) return annuler();
    return [{ type: "takeControl", target: objet.target, ...(objet.each ? { fromIndex: true } : {}), duration: "forever" }];
  }
  if ((m = /^(.+?) (?:(can't become untapped)|(?:doesn't|don't) untap during (?:its controller's|their controllers?'s?) untap steps?)$/i.exec(corps))) {
    const jamais = m[2] ? { jamais: true as const } : {};
    // Kill Switch : « Tap all other artifacts. They don't untap … » : les mêmes permanents, engagés ou non avant l'effet.
    const avant = result.effects.at(-1);
    if (/^they$/i.test(m[1]!) && avant?.type === "tapAll") return avant.player === undefined ? [{ type: "noUntap", on: { filter: avant.filter, ...(avant.exceptSelf ? { sauf: "source" as const } : {}) }, ...jamais }] : null;
    const objet = sujet(m[1]!);
    if (!objet || objet.sur === "arrives" || objet.sur === "hote") return annuler();
    if (objet.target !== undefined) return [{ type: "noUntap", on: { target: objet.target, ...(objet.each ? { each: true } : {}) }, ...jamais }];
    if (objet.sur) return [{ type: "noUntap", on: objet.sur === "source" ? "self" : "event", ...jamais }];
    return annuler();
  }
  const phrase = corps.replace(/^its activated abilities can't be activated$/i, "it can't have its activated abilities activated").replace(/^(it|he|she|that \w+|each of those \w+)(?:'s| is) (an? )/i, "$1 becomes $2");
  // Une capacité donnée entre guillemets, un changement de type de terrain, « loses all abilities » : prédicats communs (`lireFormeEnPlus`).
  if ((m = /^(.+?) (?=(?:gets?|gains?|has|have|is|are|becomes?|loses?|can't) )(.+)$/i.exec(phrase))) {
    const forme = lireFormeEnPlus(m[2]!, true);
    if (forme) {
      const objet = sujet(m[1]!);
      if (!objet) return annuler();
      return [{ type: "devientEnPlus", forme, ...objet }];
    }
  }
  for (const fin of [" until end of turn", " this turn"]) {
    const relu = relire(c, `${phrase}${fin}`, autres);
    if (relu) return relu;
  }
  return annuler();
}

export function lireTantQue(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    const s = c.s;
    // Glamorous Outlaw : « Target land gains "…" until this card is cast from exile ».
    const lancee = /^(.+) until ~ is cast from exile$/i.exec(s);
    if (lancee) {
      const lus = lireCorps(c, lancee[1]!, autres);
      if (!lus) return false;
      c.result.effects.push(...lus.map((e): Effect => ({ ...e, tantQue: ["pasLancee"] })));
      return true;
    }
    if (!/\bfor as long as\b/i.test(s.replace(/"[^"]*"/g, "")) || /\bmay (?:play|cast|look)\b/i.test(s.replace(/"[^"]*"/g, ""))) return false;
    const m = /^(?<d>for as long as (.+?)), (?<corps>.+)$/i.exec(s) ?? /^(?<corps>.+?),? (?<d>for as long as ([^"]+))$/i.exec(s);
    if (!m) return false;
    const corps = m.groups!.corps!;
    const tantQue = lireDuree(m.groups!.d!.replace(/^for as long as /i, ""), /^~ /.test(corps));
    if (!tantQue) return false;
    // The Phasing of Zhalfir : « It can't phase in for as long as you control ~ ».
    const avant = c.result.effects.at(-1);
    if (/^it can't phase in$/i.test(corps)) {
      if (avant?.type !== "phaseOut" || avant.until || avant.fromIndex || tantQue.length !== 1 || tantQue[0] !== "control") return false;
      avant.until = "control";
      return true;
    }
    // The Great Synthesis : la taille de main maximale est une règle du joueur, pas un effet sur un objet.
    if (/^you have no maximum hand size$/i.test(corps) && tantQue.length === 1 && tantQue[0] === "control") {
      c.result.effects.push({ type: "noMaxHandSize", duration: "whileControlSource" });
      return true;
    }
    const lus = lireCorps(c, corps, autres);
    if (!lus) return false;
    for (const e of lus) {
      // Une durée de la source que l'effet sait déjà dire garde sa forme d'origine (Kellogg).
      if (e.type === "takeControl" && tantQue.length === 1 && tantQue[0] === "control") e.duration = "whileControlSource";
      else e.tantQue = tantQue;
      c.result.effects.push(e);
    }
    return true;
  };
}

/**
 * « Tap target creature that player controls » en tête d'un déclencheur (Somnophore, Garland) : « that player » est le joueur de l'événement ; la phrase est
 * relue sans lui, puis sa seule cible se limite à ce joueur (`TargetSpec.eventPlayer`).
 */
export function lireCibleDuJoueur(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    const { s, sentence, result } = c;
    const hors = s.replace(/"[^"]*"/g, "");
    if (c.index > 0 || result.targets.length > 0 || result.effects.length > 0 || (hors.match(/\btargets?\b/gi) ?? []).length !== 1 || !/^[^,]*\btarget [^,.]+? that player controls\b/i.test(hors) || /\bthat player\b.*\b(?:that player|they|their)\b/i.test(hors)) return false;
    const inconnus = result.unknown.length;
    c.s = c.sentence = s.replace(/ that player controls\b/i, "");
    const lu = autres().some((lire) => lire(c)) && result.unknown.length === inconnus && result.targets.length === 1 && !!result.targets[0]!.permanent && !result.targets[0]!.permanent.controller && result.effects.length > 0;
    c.s = s;
    c.sentence = sentence;
    if (lu) {
      result.targets[0]!.eventPlayer = true;
      return true;
    }
    result.effects.length = result.targets.length = 0;
    result.unknown.length = inconnus;
    return false;
  };
}
