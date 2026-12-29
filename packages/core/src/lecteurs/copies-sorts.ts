/**
 * Copies de sorts et de capacités (707.10), lecture générale
 *
 * Lecteur de `parseSpellEffects` (juste après `copies.ts` dans `LECTEURS`, `lecteurs/index.ts`) : ce que `copies.ts` ne lit pas dans « [qui] copies [quoi] [combien de fois] [si …] ».
 * - qui : le contrôleur, « that player », « each other player [may] », « up to one target opponent may also », « the controller of target spell » ;
 * - quoi : le sort ou la capacité de l'événement, un sort ciblé (`cibleSort`), une capacité ciblée d'une source précise (`capaciteDeSource`) ;
 * - combien : « N / X times », « for each other … you've cast this turn », « for each other creature that spell could target » (707.10d) ;
 * - capacités retardées « When you next cast / activate … this turn, copy … » : relues comme un déclencheur ordinaire (`delayedCopyTriggers`).
 * Effets produits : `copySpell`, `copyEventAbility`, `copyStackSpell`, `copyTriggered`, `copiePourCibles`, `delayedCopyTriggers`, `delayedCopyCast`, `adversaireAuHasard`.
 */
import { amount, parsePermanentFilter, playerTarget, thresholdOf } from "../effects-filters.js";
import { capacitesLisibles, parseCopyExcept } from "../effects-helpers.js";
import { parseSpellFilter, spellLabel } from "../effects-match.js";
import { knownKeyword } from "../effects-support.js";
import type { Amount, Effect, TargetSpec } from "../effects-types.js";
import { libelleSeuil } from "../effects-types-filtres.js";
import { countOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { parseStaticCondition } from "../statics.js";
import { keywordList, NUM } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { Lecture } from "./contexte.js";

/** « [,] and you may choose new targets for the copy » en fin de phrase. */
const AVEC_CIBLES = /,? and (?:you )?may choose (?:a )?new targets? for (?:the|that|each|their) cop(?:y|ies)(?: (?:they|you) control)?$/i;
/** La même permission en phrase séparée : « You may choose new targets for the copy. », « Each of those players may choose new targets for their copy. ». */
const CIBLES_SUITE = /^(?:you|they|that player|each of those players) may choose (?:a )?new targets? for (?:the|that|each|their) cop(?:y|ies)$/i;

/** « target [instant or sorcery] spell [you control] [with mana value …] [that wasn't cast / that targets you] » : la cible d'une copie ; `null` si le texte n'est pas compris. */
export function cibleSort(texte: string): TargetSpec | null {
  let t = texte.trim();
  const en: Partial<TargetSpec> = {};
  const plus: NonNullable<Partial<TargetSpec["spell"]>> = {};
  let suffixe = "";
  let m: RegExpExecArray | null;
  for (;;) {
    if ((m = / that wasn't cast$/i.exec(t))) {
      plus.pasLance = true;
      suffixe = " qui n'a pas été lancé" + suffixe;
    } else if ((m = / that targets you$/i.exec(t))) {
      en.targetsYouPlayer = true;
      suffixe = " qui te cible" + suffixe;
    } else if ((m = / you control$/i.exec(t))) {
      plus.youControl = true;
      suffixe = " que tu contrôles" + suffixe;
    } else if ((m = / an opponent controls$/i.exec(t))) {
      plus.opponentControls = true;
      suffixe = " d'un adversaire" + suffixe;
    } else if ((m = / with mana value (?:(\w+)( or less| or greater)?|((?:less|greater) than .+|equal to .+))$/i.exec(t))) {
      const n = m[1] ? amount(m[1]) : undefined;
      const threshold = m[3]
        ? thresholdOf(`with mana value ${m[3]}`, `with mana value ${m[3]}`.toLowerCase())
        : n === "X" || (typeof n === "number" && !Number.isNaN(n)) ? { stat: "manaValue" as const, cmp: !m[2] ? ("eq" as const) : /less/i.test(m[2]) ? ("le" as const) : ("ge" as const), amount: n } : null;
      if (!threshold) return null;
      plus.threshold = threshold;
      suffixe = ` (${libelleSeuil(threshold)})` + suffixe;
    } else break;
    t = t.slice(0, m.index);
  }
  const base = /^(?:(.+) )?spell$/i.exec(t);
  const spell = base ? (base[1] ? parseSpellFilter(base[1]) : { types: [], notTypes: [] }) : null;
  return spell ? { ...en, label: `${spellLabel(spell)}${suffixe}`, spell: { ...spell, ...plus } } : null;
}

/** « activated or triggered ability you control from a colorless source » : la cible, sur la pile (707.10) ; `null` si la source n'est pas comprise. */
function capaciteDeSource(texte: string): TargetSpec | null {
  const m = /^(activated or triggered|activated|triggered) ability( you control)?(?: from (?:an? (colorless|(?:artifact|creature|enchantment|land|planeswalker)(?: or (?:artifact|creature|enchantment|land|planeswalker))*) source|(another legendary source that's not a commander)))?$/i.exec(texte);
  if (!m) return null;
  const genre = m[1]!.toLowerCase();
  const source = m[3]?.toLowerCase();
  const stackAbility: NonNullable<TargetSpec["stackAbility"]> = {
    activated: genre !== "triggered",
    triggered: genre !== "activated",
    ...(m[2] ? { youControl: true } : {}),
    ...(source === "colorless" ? { sourceIncolore: true as const } : source ? { sourceTypes: source.split(" or ") } : {}),
    ...(m[4] ? { sourceLegendaire: true as const } : {}),
  };
  const sources: Record<string, string> = { artifact: "d'artefact", creature: "de créature", enchantment: "d'enchantement", land: "de terrain", planeswalker: "de planeswalker" };
  const deQuoi = source === "colorless" ? " d'une source incolore" : source ? ` d'une source ${source.split(" or ").map((x) => sources[x]).join(" ou ")}` : m[4] ? " d'une autre source légendaire (pas un commandant)" : "";
  return { label: `capacité ${genre === "activated" ? "activée" : genre === "triggered" ? "déclenchée" : "activée ou déclenchée"}${m[2] ? " que tu contrôles" : ""}${deQuoi}`, stackAbility };
}

/** « twice », « three times », « X times », « an additional time », rien : le nombre de copies. */
function foisDe(texte: string | undefined): Amount | null {
  const t = texte?.trim().toLowerCase();
  if (!t || t === "an additional time") return 1;
  if (t === "twice") return 2;
  const n = amount(t.replace(/ times$/, ""));
  return typeof n === "number" && Number.isNaN(n) ? null : n;
}
/** Une fonction, pas une constante : `NUM` n'est pas encore prêt quand ce module est chargé (import circulaire). */
const fois = (): string => `(?: (twice|an additional time|${NUM.replace("(", "(?:")} times))?`;

/** Copies de sorts et de capacités : voir l'en-tête du fichier. */
export function lireCopiesSorts(c: Lecture): boolean {
  const { result, target, followUps } = c;
  const { prev } = c;
  const brut = c.s.trim();
  if (!/\bcop(?:y|ies|ied)\b/i.test(`${brut} ${(c.sentences[c.index + 1] ?? "")}`)) return lireAuHasard(c);
  const suite = (n: number): string => (c.sentences[c.index + n] ?? "").trim().replace(/\.$/, "");
  const consommer = (texte: string): void => void followUps.push(new RegExp(`^${texte.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
  let m: RegExpExecArray | null;

  // Choreographed Sparks : « This spell can't be copied. » (vérifié en copiant : `peutEtreCopie`).
  if (/^(?:~|this (?:spell|ability)) can't be copied$/i.test(brut)) return true;

  // « Each of those players may choose new targets for their copy », « They may choose new targets for that copy ».
  if (CIBLES_SUITE.test(brut) && (prev?.type === "copySpell" || prev?.type === "copyStackSpell" || prev?.type === "copyTriggered" || prev?.type === "copyEventAbility" || prev?.type === "delayedCopyCast")) {
    prev.newTargets = true;
    return true;
  }
  const newTargets = AVEC_CIBLES.test(brut);
  const cibles = newTargets ? { newTargets: true } : {};
  const s = brut.replace(AVEC_CIBLES, "").replace(/^then /i, "");

  // --- Capacités retardées : « When you next cast X this turn, copy that spell … », « When you next activate X this turn, copy it » (603.7) ---
  if ((m = /^when you next (cast|activate) (an? .+?) this turn, ((?:for each other opponent, .+, )?copy .+)$/i.exec(s)) && lireRetardee(c, m, newTargets)) return true;

  // --- Une copie pour d'autres cibles (707.10d, 707.10e) ---
  const eff = lirePourCibles(c, s, suite, consommer);
  if (eff) {
    result.effects.push(eff);
    return true;
  }
  // Ivy : « you may copy that spell. The copy targets ~. » ; Frontline Heroism : « … The copy targets that token. »
  if ((m = /^the copy targets (?:(~)|that token)$/i.exec(brut)) && prev?.type === "copySpell" && Object.keys(prev).length === 1) {
    result.effects.pop();
    result.effects.push({ type: "copiePourCibles", vers: m[1] ? "source" : "jeton" });
    return true;
  }

  // --- Le sort de l'événement ---
  // Bonus Round : « that player copies it » ; Hive Mind : « each other player copies that spell » ; Curse of Echoes : « each other player may copy that spell ».
  if ((m = /^(that player|each other player) (copies|may copy) (?:it|that spell)$/i.exec(s))) {
    result.effects.push({ type: "copySpell", copieurs: /^each/i.test(m[1]!) ? "autres" : "event", ...(/^may/i.test(m[2]!) ? { facultatif: true as const } : {}), ...cibles });
    return true;
  }
  // Parnesse : « up to one target opponent may also copy that spell ».
  if (/^up to one target opponent may also copy that spell$/i.test(s)) {
    result.effects.push({ type: "copySpell", forPlayer: target({ ...playerTarget("target opponent"), upTo: true }), facultatif: true });
    return true;
  }
  if ((m = new RegExp(`^copy (?:it|~|that spell)${fois()}$`, "i").exec(s)) && (m[1] || newTargets)) {
    const times = foisDe(m[1]);
    if (times !== null) {
      result.effects.push({ type: "copySpell", ...(times !== 1 ? { times } : {}), ...cibles });
      return true;
    }
  }
  // Thousand-Year Storm : « copy it for each other instant and sorcery spell you've cast before it this turn » ; Show of Confidence : « … you've cast this turn ».
  if (/^copy (?:it|~|that spell) for each other instant and sorcery spell you've cast (before it )?this turn$/i.test(s)) {
    result.effects.push({ type: "copySpell", parSortLance: { types: ["instant", "sorcery"], ...(/ before it /i.test(s) ? { avant: true as const } : {}) }, ...cibles });
    return true;
  }
  // « copy it for each artifact you control » : une quantité ordinaire, comptée à la résolution (608.2h).
  if ((m = /^copy (?:it|~|that spell) for each ((?!other\b|time\b).+)$/i.exec(s))) {
    const times = countOf(m[1]!);
    if (times !== null) {
      result.effects.push({ type: "copySpell", times, ...cibles });
      return true;
    }
  }
  // Shiko and Narset : « copy that spell if it targets a permanent or player » ; Mentor's Guidance : « copy it if you control a planeswalker, … ».
  if ((m = /^copy (?:it|~|that spell) if (.+)$/i.exec(s))) {
    if (/^it targets a permanent or player$/i.test(m[1]!)) {
      result.effects.push({ type: "copySpell", siCible: true, ...cibles });
      return true;
    }
    const cond = parseStaticCondition(m[1]!);
    if (cond) {
      result.effects.push({ type: "copySpell", ifCond: cond, ...cibles });
      return true;
    }
  }
  if ((m = /^if you don't copy a spell this way, (.+)$/i.exec(brut)) && prev?.type === "copySpell" && prev.siCible) {
    const lu = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName);
    if (lu.unknown.length === 0 && lu.targets.length === 0 && lu.effects.length > 0) {
      result.effects.push(...lu.effects.map((e) => ({ ...e, ifPaid: false })));
      return true;
    }
  }

  // --- Un sort ou une capacité ciblés ---
  if ((m = new RegExp(`^copy target (.+?)${fois()}(?:, except (?:that )?(.+))?$`, "i").exec(s))) {
    const times = foisDe(m[2]);
    // Double Major : « except it isn't legendary if the spell is legendary ».
    const except = m[3] ? parseCopyExcept(copieAuPronom(m[3]).replace(/ if the spell is legendary$/i, "")) : undefined;
    const spec = cibleSort(m[1]!);
    if (times !== null && except !== null && spec) {
      result.effects.push({ type: "copyStackSpell", target: target(spec), times, ...(except ? { except } : {}), ...cibles });
      return true;
    }
    const capacite = !m[3] ? capaciteDeSource(m[1]!) : null;
    if (times !== null && capacite) {
      result.effects.push({ type: "copyTriggered", target: target(capacite), times, ...cibles });
      return true;
    }
  }
  // Meletis Charlatan : « The controller of target instant or sorcery spell copies it. That player may choose new targets for the copy. »
  if ((m = /^the controller of target (.+?) copies it$/i.exec(s))) {
    const spec = cibleSort(m[1]!);
    if (spec) {
      result.effects.push({ type: "copyStackSpell", target: target(spec), times: 1, parSonControleur: true, ...cibles });
      return true;
    }
  }
  // Mizzix, Replica Rider, Spider-Verse : « If the copy is a permanent spell, it gains haste and "…" » ; Choreographed Sparks : « The copy gains haste and "…" » (400.7a).
  if ((m = /^(?:if (?:it's|the copy is) a permanent spell, (?:the copy|it)|the copy) gains ([a-z ,]+?)(?:,? and "([^"]+?)\.?")?$/i.exec(brut)) && (prev?.type === "copySpell" || prev?.type === "copyStackSpell")) {
    const keywords = keywordList(m[1]!);
    const abilities = m[2] ? [`${m[2].replace(/\bthis token\b/gi, "this permanent")}.`] : undefined;
    if (keywords.every(knownKeyword) && (!abilities || capacitesLisibles(abilities))) {
      prev.permanentGains = { keywords, ...(abilities ? { abilities } : {}) };
      return true;
    }
  }
  return false;
}

/** « the copy is a 1/1 Spirit », « the copy isn't legendary » : la forme « it's … », « it isn't … » que lit `parseCopyExcept`. */
export function copieAuPronom(texte: string): string {
  return texte.replace(/^(?:that )?the copy is\b/i, "it's").replace(/^(?:that )?the copy\b/i, "it");
}

/** Truth or Consequences l'écrit en deux phrases ; Zaffai : « ~ deals 10 damage to an opponent chosen at random » : l'adversaire tiré au sort devient « that player ». */
function lireAuHasard(c: Lecture): boolean {
  const m = /^(.+ deals .+? damage to) an opponent chosen at random$/i.exec(c.s.trim());
  if (!m) return false;
  const lu = parseSpellEffects(`${m[1]!} that player.`, c.cardName);
  if (lu.unknown.length > 0 || lu.targets.length > 0 || lu.effects.length !== 1) return false;
  c.result.effects.push({ type: "adversaireAuHasard" }, lu.effects[0]!);
  return true;
}

/** Une copie par objet que le sort (ou la capacité) de l'événement pourrait cibler, ou une seule vers un objet choisi. */
function lirePourCibles(c: Lecture, s: string, suite: (n: number) => string, consommer: (texte: string) => void): Effect | null {
  let m: RegExpExecArray | null;
  // Zada : « copy that spell for each other creature you control that the spell could target. Each copy targets a different one of those creatures. »
  if ((m = /^(that player copies|copy) (?:that|the) (?:spell|ability) for each other (.+?) (?:that )?(?:that|the) (?:spell|ability) could target$/i.exec(s)) && /^each copy targets a different one of those [a-z]+$/i.test(suite(1))) {
    const parLanceur = /^that player/i.test(m[1]!);
    if (/ they control$/i.test(m[2]!) && !parLanceur) return null;
    const filter = parsePermanentFilter(m[2]!.replace(/ they control$/i, " you control"));
    if (!filter) return null;
    consommer(suite(1));
    return { type: "copiePourCibles", vers: "chaque", filter, ...(parLanceur ? { parLanceur: true } : {}) };
  }
  // Beamsplitter Mage : « if you control one or more other creatures that spell could target, choose one of those creatures. Copy that spell. The copy targets the chosen creature. »
  // Exterminator Magmarch : « if another opponent controls one or more nonland permanents that spell could target, choose one of those permanents. … »
  if ((m = /^if (you control|another opponent controls) one or more (?:other )?(.+?)s that spell could target, choose one of those [a-z]+$/i.exec(s)) && /^copy that spell$/i.test(suite(1)) && /^the copy targets the chosen (?:creature|permanent)$/i.test(suite(2))) {
    const adverse = /^another/i.test(m[1]!);
    const filter = parsePermanentFilter(`${m[2]!} ${adverse ? "an opponent controls" : "you control"}`);
    if (!filter) return null;
    consommer(suite(1));
    consommer(suite(2));
    return { type: "copiePourCibles", vers: "une", filter, ...(adverse ? { autreAdversaire: true } : {}) };
  }
  // Zevlor (texte de la capacité retardée) : « for each other opponent, choose that player or a permanent they control, copy that spell, and the copy targets the chosen player or permanent ».
  if (/^for each other opponent, choose that player or a permanent they control, copy that spell, and the copy targets the chosen player or permanent$/i.test(s)) return { type: "copiePourCibles", vers: "parAdversaire" };
  return null;
}

/** « When you next cast X with … this turn, copy that spell N times » : un déclencheur ordinaire « Whenever you cast X, … », consommé une fois (`delayedCopyTriggers`). */
function lireRetardee(c: Lecture, m: RegExpExecArray, newTargets: boolean): boolean {
  const { result, followUps } = c;
  const activer = /^activate$/i.test(m[1]!);
  let corps = m[3]!;
  if (activer) {
    corps = corps.replace(/^copy it\b/i, "copy that ability");
    if (!/^copy that ability\b/i.test(corps)) return false;
  }
  const suite = (c.sentences[c.index + 1] ?? "").trim().replace(/\.$/, "");
  const phrase = CIBLES_SUITE.test(suite);
  // Storm King's Thunder : « copy that spell X times » : X est celui du sort qui installe la capacité, fixé à la résolution (`{X}` remplacé par sa valeur).
  const texte = `Whenever you ${m[1]!.toLowerCase()} ${m[2]!}, ${corps}.${newTargets || phrase ? " You may choose new targets for the copies." : ""}`;
  const essai = parsePermanentAbilities(texte.replace(/\bX times\b/i, "3 times"), "~", "Creature");
  const seul = essai.triggers.length === 1 && essai.unknown.length === 0 && essai.triggers[0]!.effects.unknown.length === 0 && essai.triggers[0]!.effects.effects.every((e) => /^cop(?:y|ie)/.test(e.type));
  if (!seul) return false;
  if (phrase) followUps.push(CIBLES_SUITE);
  result.effects.push({ type: "delayedCopyTriggers", texts: [texte], label: activer ? "la prochaine capacité qui convient" : "le prochain sort qui convient" });
  return true;
}
