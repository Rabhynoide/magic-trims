/**
 * Cibles en nombre variable
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant le dernier recours) : « X target … »,
 * « up to X target … », « any number of target … » avec un verbe que les autres lecteurs ne lisent qu'avec une seule cible
 * (Glimpse the Sun God « Tap X target creatures », Death Denied « Return X target creature cards from your graveyard to your hand »,
 * Scapegoat « Return any number of target creatures you control to their owner's hand »). La phrase est relue au singulier par les
 * lecteurs existants (« Tap target creature »), puis sa cible devient un emplacement `anyNumber` et l'effet vaut pour chacune.
 * « …, where X is Q » : `TargetSpec.maxOf`, la quantité fixée quand les cibles sont choisies (601.2c, 603.3d).
 * Effets produits : ceux de la phrase au singulier (`each` / `fromIndex`), `graveyardCards`.
 */
import { parsePermanentFilter, permanentLabel, quantiteDeSeuil } from "../effects-filters.js";
import { offsetTargets } from "../effects-match.js";
import type { Effect, TargetSpec } from "../effects-types.js";
import { parseGraveyardTarget } from "../effects-types-filtres.js";
import { parseSpellEffects } from "../effects.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

const NOMBRE_DE_CIBLES = /\b(?:each of )?(up to (?:X|that many|two|three|four|five|six|seven|eight|nine|ten)|X|any number of) ((?:other )?)(targets?)\b/i;

/** Le nom (et le verbe) qui suit « target », ramené au singulier : « creatures each get +1/+1 » → « creature gets +1/+1 ». */
function auSingulier(texte: string): string {
  // Un texte entre guillemets (capacité donnée) reste tel quel.
  if (texte.includes('"')) return texte.split('"').map((morceau, i) => (i % 2 === 0 ? auSingulier(morceau) : morceau)).join('"');
  return texte
    .replace(/\band\/or\b/g, "or")
    .replace(/,? and (?=(?:creature|artifact|enchantment|land|planeswalker)s\b)/g, " or ")
    .replace(/\b(creature|artifact|enchantment|land|permanent|planeswalker|card|spell|token|battle|player|opponent|Vehicle|Aura|Swamp|Forest|Island|Plain|Mountain)s\b/g, "$1")
    .replace(/\b(?:to|into) their owners?'s? hands?\b/i, "to its owner's hand")
    .replace(/\b(?:each )?(get|gain|connive|explore)\b(?=[ .]|$)/g, "$1s")
    .replace(/(?<!mana )\babilities\b(?= ?$)/g, "ability")
    .replace(/\beach (draw|discard)\b/g, "$1s")
    .replace(/\btheir controllers?'s?\b/i, "its controller's")
    .replace(/\bthat have (an? )?(-1\/-1|\+1\/\+1) counters on them\b/g, "that has a $2 counter on it")
    .replace(/\bthat (have|don't have)\b/g, (_, v: string) => `that ${v === "have" ? "has" : "doesn't have"}`)
    .replace(/\bdon't\b/g, "doesn't");
}

/** L'effet lu avec une seule cible, étendu à toutes les cibles à partir de `target` ; `null` si cet effet ne sait pas le faire. */
function pourChacune(e: Effect): Effect | null {
  switch (e.type) {
    case "tap":
    case "untapTarget":
      return { ...e, each: true };
    case "pumpTarget":
      return e.x === undefined || typeof e.x.amount !== "object" || !("q" in e.x.amount) || !("stat" in e.x.amount.q && typeof e.x.amount.q.of === "number") ? { ...e, each: true } : null;
    case "counterTarget":
    case "grantTrigger":
      return { ...e, each: true };
    case "bounce":
    case "destroy":
    case "takeControl":
    case "phaseOut":
      return { ...e, fromIndex: true } as Effect;
    case "devientEnPlus":
      return e.target !== undefined ? { ...e, each: true } : null;
    case "goad":
      return e.targets.length === 1 ? { ...e, fromIndex: true } : null;
    case "permanentToLibrary":
      return { ...e, each: true };
    // Mindbreak Trap : « Exile any number of target spells ».
    case "spellToZone":
      return e.target !== undefined ? { ...e, each: true } : null;
    case "copyTarget":
      return { ...e, each: true };
    case "noUntap":
      return typeof e.on === "object" && "target" in e.on ? { ...e, on: { ...e.on, each: true } } : null;
    case "connive":
    case "explore":
      return typeof e.on === "object" && "target" in e.on ? ({ ...e, on: { ...e.on, each: true } } as Effect) : null;
    case "animate":
      return e.target !== undefined ? { ...e, each: true } : null;
    case "damage":
      return typeof e.target === "number" ? { ...e, fromIndex: true } : null;
    case "exile":
      if (e.untilLeaves && Object.keys(e).length === 3) return { type: "exileTargets", first: e.target, draw: false, untilLeaves: true };
      return Object.keys(e).length === 2 ? { type: "exileTargets", first: e.target, draw: false } : null;
    case "exileGraveyardCard":
      return Object.keys(e).length === 2 ? { type: "graveyardCards", first: e.target, to: "exile" } : null;
    case "fromGraveyard": {
      const { type: _t, target, to, tapped, ...reste } = e;
      return Object.keys(reste).length === 0 ? { type: "graveyardCards", first: target, to, ...(tapped ? { tapped: true } : {}) } : null;
    }
    default:
      return null;
  }
}

/**
 * « For each opponent, tap up to one target creature that player controls. » (Hapatra) : relue avec « target creature an opponent controls », puis la cible
 * devient un emplacement par adversaire (`perOpponent`), facultatif après « up to one », sinon obligatoire si l'adversaire en a une (601.2c, 603.3d).
 */
function lirePourChaqueAdversaire(c: Lecture): boolean {
  const { result, readAlone } = c;
  const m = /^(?:then )?for each opponent, (.+)$/i.exec(c.s);
  if (!m || (m[1]!.match(/\btargets?\b/gi) ?? []).length !== 1 || /["•]/.test(m[1]!)) return false;
  const facultatif = /\bup to one (?:other )?target\b/i.test(m[1]!);
  const corps = m[1]!
    .replace(/\bup to one ((?:other )?)target\b/i, (_, o: string) => `${o ? "another " : ""}target`)
    .replace(/\b(?:that (?:player|opponent) controls|they control)\b/i, "an opponent controls")
    .replace(/\bfrom (?:that (?:player|opponent)'s|their) graveyard\b/i, "from an opponent's graveyard");
  if (corps === m[1] || /\b(?:that (?:player|opponent)|they|their)\b/i.test(corps)) return false;
  c.readAfterOther = c.index > 0;
  const lu = readAlone(corps, true);
  if (!lu || lu.targets.length !== 1) return false;
  const effets = lu.effects.map(pourChacune);
  if (effets.some((e) => !e)) return false;
  const { upTo: _u, ...spec } = lu.targets[0]!;
  if (spec.anyNumber || spec.perOpponent || spec.perPlayer || spec.choice || (spec.permanent ? spec.permanent.controller !== "opponent" : spec.graveyard?.whose !== "opponent")) return false;
  result.targets.push({ ...spec, upTo: true, perOpponent: true, ...(facultatif ? {} : { eachRequired: true }) });
  result.effects.push(...(effets as Effect[]));
  return true;
}

/**
 * « Put a stun counter on each of those creatures. », « Those creatures don't untap … », après une phrase à plusieurs cibles (un « any number of », « X target » ou
 * « for each opponent », ou le groupe d'un « Choose two target creatures ») : relue avec « target creature », puis appliquée à chacune de ces mêmes cibles.
 */
function lireSuiteDesCibles(c: Lecture): boolean {
  const { result, cardName } = c;
  // Last Night Together, Run Away Together : un groupe d'emplacements fixes, encore les derniers du texte (« chacune » = toutes les cibles à partir de la première).
  const groupe = c.chosenGroup.length > 1 && c.chosenGroup.at(-1) === result.targets.length - 1 && !c.sentences.slice(c.sentences.indexOf(c.sentence) + 1).some((p) => /\btargets?\b/i.test(p));
  const i = groupe ? c.chosenGroup[0]! : result.targets.length - 1;
  const spec = result.targets[i];
  if (!spec?.permanent || !(groupe || spec.anyNumber || spec.perOpponent || spec.perPlayer) || spec.repeatable || /["•]|\btarget/i.test(c.s)) return false;
  const nom = spec.permanent.types.length === 1 && spec.permanent.types[0] === "creature" ? "creature" : "permanent";
  const reste = "(?:creatures|permanents|artifacts|lands)";
  // Lost in the Maze : « Put a stun counter on each of those creatures you don't control. » : une partie des cibles.
  const tri = /\beach of those \w+ (you control|you don't control|(?:an opponent|your opponents) controls?|with(?:out)? [a-z]+)$/i.exec(c.s);
  const parmi = tri ? parsePermanentFilter(`${nom} ${tri[1]!}`) : undefined;
  if (tri && !parmi) return false;
  const texte = tri ? c.s.slice(0, -tri[1]!.length - 1) : c.s;
  let phrase = texte.replace(new RegExp(`\\b(?:each of (?:those ${reste}|them)|those ${reste})\\b`, "i"), `target ${nom}`);
  if (phrase === texte) phrase = texte.replace(/^they\b/i, `target ${nom}`).replace(/\b(on|untap|tap|goad|exile|destroy) them\b/i, `$1 target ${nom}`);
  if (phrase === texte || (phrase.match(/\btarget\b/g) ?? []).length !== 1 || /\b(?:those|them|they)\b/i.test(phrase)) return false;
  phrase = auSingulier(phrase).replace(/\btheir controllers?'s?\b/i, "its controller's").replace(/\buntap steps\b/i, "untap step").replace(/\bbecome\b/i, "becomes").replace(/\btheir\b/gi, "its");
  const lu = parseSpellEffects(`${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}.`, cardName);
  if (lu.unknown.length > 0 || lu.modes || lu.targets.length !== 1 || Object.keys(lu.targets[0]!).some((k) => k !== "label" && k !== "permanent")) return false;
  // « each of those creatures with flying » (Winter Blast) : une restriction de plus ne se perd pas.
  if (JSON.stringify(lu.targets[0]!.permanent) !== JSON.stringify(parsePermanentFilter(nom))) return false;
  const effets = lu.effects.map(pourChacune);
  if (effets.length === 0 || effets.some((e) => !e || !vise(e))) return false;
  if (parmi && effets.some((e) => e!.type !== "counterTarget")) return false;
  result.effects.push(...(effets as Effect[]).map((e) => offsetTargets(parmi ? ({ ...e, parmi } as Effect) : e, i)));
  return true;
}

/** L'effet agit-il sur la cible (et non sur autre chose de la phrase) ? */
function vise(e: Effect): boolean {
  return JSON.stringify(offsetTargets(e, 1)) !== JSON.stringify(e);
}

/** `dernier` : en dernier recours, « up to three target … » aussi (les lecteurs habituels en font autant d'emplacements facultatifs, que les phrases suivantes connaissent). */
/** Geth's Summons : « For each opponent who has three or more poison counters as you cast ~, put up to one target creature card from that player's graveyard … » : une cible par adversaire empoisonné. */
function lireCorrompu(c: Lecture, s: string): boolean {
  const m = /^(?:Corrupted — )?For each opponent who has (\w+) or more poison counters as you cast ~, put up to one target creature card from that player's graveyard onto the battlefield under your control$/i.exec(s);
  const min = m && NUMBER_WORDS[m[1]!.toLowerCase()];
  if (!min) return false;
  const graveyard = parseGraveyardTarget("target creature card from an opponent's graveyard");
  if (!graveyard) return false;
  c.result.effects.push({ type: "reanimateTargets", first: c.result.targets.length });
  c.result.targets.push({ label: "carte de créature du cimetière d'un adversaire empoisonné", graveyard: { ...graveyard, ownerPoison: min }, upTo: true, perOpponent: true });
  return true;
}

export function lireCiblesEnNombre(c: Lecture, dernier = false): boolean {
  if (lireCorrompu(c, c.s)) return true;
  if (lirePourChaqueAdversaire(c) || lireSuiteDesCibles(c)) return true;
  const { result, readAlone } = c;
  // Cauldron of Souls : « Choose any number of target creatures. Each of those creatures gains persist … » : la phrase ne fait que désigner les cibles, la suivante agit sur chacune.
  const designe = /^choose any number of target (creatures)$/i.exec(c.s);
  if (designe && /^each of those creatures\b/i.test(c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "")) {
    const filter = parsePermanentFilter("creature");
    if (filter) {
      result.targets.push({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true });
      return true;
    }
  }
  let phrase = c.s;
  let maxOf: TargetSpec["maxOf"];
  const ou = /^(.+?),? where X is (.+?)(?: as you (?:cast|activate) (?:~|this (?:spell|ability)))?$/i.exec(phrase);
  if (ou) {
    // Un pronom désignerait une des cibles, pas la source : pas lu.
    if (/\b(?:its|it|that creature's|their|his|her)\b/i.test(ou[2]!.replace(/ counters on it$/i, ""))) return false;
    const q = quantityOf(ou[2]!, -1);
    if (!q || !quantiteDeSeuil(q)) return false;
    phrase = ou[1]!;
    maxOf = q;
  }
  const m = NOMBRE_DE_CIBLES.exec(phrase);
  if (!m || (phrase.replace(/"[^"]*"/g, "").match(/\btargets?\b/gi) ?? []).length > 1 || /•/.test(phrase)) return false;
  if (!dernier && /^up to (?!X$|that many$)/i.test(m[1]!)) return false;
  const libre = /^any/i.test(m[1]!);
  const avant = phrase.slice(0, m.index);
  const apres = phrase.slice(m.index + m[0].length);
  // « X target … with mana value X », « deals X damage … up to X targets, where X is … » : un seul X à la fois avec une quantité ; « divided » a ses propres motifs.
  if ((maxOf !== undefined && (libre || /\bX\b/.test(avant + apres))) || /\b(?:divided|total|different|each with)\b/i.test(phrase)) return false;
  const cible = /^targets$/i.test(m[3]!) ? "any target" : "target";
  if (cible === "any target" && m[2]) return false;
  // Aether Tide : après le seul coût supplémentaire, « their owners' hands » renvoie aux cibles : pas un pronom d'une phrase d'avant.
  c.readAfterOther = c.index > 0 && (result.targets.length > 0 || /\b(?:that|those|they|them|their|its|it)\b/i.test(phrase.replace(/\b(?:its|their) owners?'s? hands?\b/gi, "")));
  const lu = readAlone(`${avant}${m[2] ? "another " : ""}${cible}${auSingulier(apres)}`, true);
  if (!lu || lu.targets.length !== 1) return false;
  const effets = lu.effects.map(pourChacune);
  const { upTo: _u, ...spec } = lu.targets[0]!;
  if (spec.anyNumber || spec.perOpponent || spec.perPlayer || spec.choice) return false;
  // Yosei, the Morning Star : « that player » est le joueur visé juste avant, pas celui de l'événement : non géré plutôt que faux.
  if (spec.eventPlayer && result.targets.some((t) => t.player)) return false;
  if (effets.some((e) => !e)) {
    // Double Negative, Whirlwind Technique, Invert : un effet qui ne connaît qu'une cible, redit pour chacun des emplacements facultatifs (601.2c : tous différents).
    const n = NUMBER_WORDS[/^up to (.+)$/i.exec(m[1]!)?.[1]?.toLowerCase() ?? ""];
    if (!n || n > 6 || maxOf !== undefined) return false;
    for (let i = 0; i < n; i++) {
      result.targets.push({ ...spec, upTo: true, distinct: true });
      for (const e of lu.effects) result.effects.push(i === 0 ? e : offsetTargets(structuredClone(e), i));
    }
    return true;
  }
  // « up to three target … » : au plus ce nombre ; « up to that many target … » : le nombre de l'événement, fixé en mettant la capacité sur la pile (603.3d).
  const mot = /^up to (.+)$/i.exec(m[1]!)?.[1]?.toLowerCase();
  const fixe = mot === "that many" ? { maxEventAmount: true } : mot && NUMBER_WORDS[mot] ? { max: NUMBER_WORDS[mot] } : null;
  if (fixe && maxOf !== undefined) return false;
  if (fixe) {
    result.targets.push({ ...spec, anyNumber: true, distinct: true, ...fixe });
    result.effects.push(...(effets as Effect[]));
    return true;
  }
  result.targets.push({ ...spec, anyNumber: true, distinct: true, ...(libre ? {} : maxOf !== undefined ? { maxOf } : { maxX: true }), ...(/^X$/i.test(m[1]!) ? { exactX: true } : {}) });
  result.effects.push(...(effets as Effect[]));
  return true;
}
