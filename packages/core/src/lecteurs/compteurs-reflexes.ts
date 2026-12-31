/**
 * Marqueurs, capacités réflexes et conditions sur la cible
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « when you do / when they do », marqueurs au choix, déplacés ou doublés, « if it was a creature », « if X is N or more ».
 * Effets produits : `exileTargets`, `token`, `extraCounterKindEach`, `counterTarget`, `sacrificeAny`, `reflexive`, `tap`, `draw`, `exileGraveyardTargetsCopyRandom`, `shuffleTargetsExileUntil`, `chooseAttackDirection`, `drawReveal`, `counterSelf`, `removeCounterEach`, `exileTop`, `doubleCounters`, `moveCounterSelfToTarget`, `sacrificeOrDamage`, `pumpSelf`, `pumpTarget`, `becomePrepared`.
 */
import { amount, COLORS, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { counterKind, parseToken } from "../effects-helpers.js";
import { KEYWORD_HELP, knownKeyword } from "../effects-support.js";
import { type Effect, graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { resolutionCostOf } from "../activated.js";
import { CANT_BE_BLOCKED, NUMBER_WORDS, NUM } from "../text.js";
import type { Lecture } from "./contexte.js";
import { isCreatureSubtype } from "../statics-couts.js";
import { RE_CHOISIR_GAUCHE_OU_DROITE } from "../motifs-phrases.js";
import { RE_COUT_PUIS_COPIE, RE_ENGAGER_OU_RENDRE } from "./outils.js";

const COPIE_DE_JETON = /^create [^"]*\btokens? that(?:'s| are) (?:a )?cop(?:y|ies) of [^"]*$/i;
const SUITE_DU_JETON = /^(?:(?:it|they|(?:that|the|those) tokens?) gains? haste\b[^.]*|(?:sacrifice|exile) (?:it|them|(?:that|the|those) tokens?) at (?:the beginning of the next end step|end of combat))\.?$/i;
const SUITE_DE_LA_CIBLE = /^(?:untap (?:it|that creature)\.?$|(?:it|that creature) (?:gains|gets|becomes|doesn't untap)\b|it's an? .+ in addition to its other )/i;

/** Marqueurs, capacités réflexes et conditions sur la cible : « when you do / when they do », marqueurs au choix, déplacés ou doublés, « if it was a creature », « if X is N or more ». */
export function lireCompteursReflexes(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  let { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Lily Bowen, Raging Grandma : « double the number of +1/+1 counters on ~ if its power is 16 or less. Otherwise, remove all but one +1/+1 counter from it, then you gain 1 life for each +1/+1 counter removed this way. »
  if ((m = /^double the number of (\+1\/\+1) counters on ~ if its power is (\d+) or less$/i.exec(s)) && /^otherwise, remove all but one \+1\/\+1 counter from it$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, "")) && /^(?:then )?you gain 1 life for each \+1\/\+1 counter removed this way$/i.test((sentences[sentences.indexOf(sentence) + 2] ?? "").replace(/\.$/, ""))) {
    const limit = parseInt(m[2]!, 10);
    result.effects.push({ type: "doubleCounters", on: "self", kind: m[1]!, ifSelfPower: { max: limit } }, { type: "removeCountersKeepGain", kind: m[1]!, keep: 1, gain: 1, ifSelfPower: { over: limit } });
    followUps.push(/^otherwise, remove all but one \+1\/\+1 counter from it$/i, /^(?:then )?you gain 1 life for each \+1\/\+1 counter removed this way$/i);
    return true;
  }
  // Marcus, Mutant Mayor : « draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it. »
  if (/^draw a card if that creature has a \+1\/\+1 counter on it$/i.test(s) && /^if it doesn't, put a \+1\/\+1 counter on it\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "draw", who: "you", count: 1, ifEventHasCounter: { kind: "+1/+1" } }, { type: "counterEvent", kind: "+1/+1", count: 1, ifEventHasCounter: { kind: "+1/+1", not: true } });
    followUps.push(/^if it doesn't, put a \+1\/\+1 counter on it$/i);
    return true;
  }
  // Vexing Radgull : « that player gets two rad counters if they don't have any rad counters. Otherwise, proliferate. »
  if ((m = new RegExp(`^that player gets ${NUM} rad counters if they don't have any rad counters$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && /^otherwise, proliferate\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "playerCounters", who: "event", kind: "rad", count: amount(m[1]!), ifEventPlayerRad: "none" }, { type: "proliferate", ifEventPlayerRad: "some" });
    followUps.push(/^otherwise, proliferate$/i);
    return true;
  }
  // The Curse of Fenric : « For each player, destroy up to one target creature that player controls. For each creature destroyed this way, its controller creates a 3/3 green Mutant creature token with deathtouch. »
  if ((m = /^for each player, destroy up to one target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    const next = /^for each (?:creature|permanent) destroyed this way, its controller creates (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const token = next ? parseToken(next[1]!.replace(/^an? /i, "")) : null;
    result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perPlayer: true }), draw: false, destroy: true, ...(token ? { tokenForController: token } : {}) });
    if (token) followUps.push(/^for each (?:creature|permanent) destroyed this way, its controller creates /i);
    return true;
  }
  // The War Games : « Each player creates three tapped 1/1 white Warrior creature tokens. The tokens are goaded for as long as this Saga remains on the battlefield. »
  if (/^the tokens are goaded for as long as (?:~|this saga|this enchantment|this artifact|this creature) remains on the battlefield$/i.test(s) && result.effects.at(-1)?.type === "token") {
    (result.effects.at(-1) as Extract<Effect, { type: "token" }>).goadWhileSource = true;
    return true;
  }
  // Ichormoon Gauntlet : « Choose a counter on target permanent. Put an additional counter of that kind on that permanent. »
  if (/^choose a counter on target permanent$/i.test(s) && /^put an additional counter of that kind on that permanent\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "extraCounterKindTarget", target: target({ label: "permanent", permanent: { types: [], notTypes: [] } }) });
    followUps.push(/^put an additional counter of that kind on that permanent$/i);
    return true;
  }
  // The Caves of Androzani : « For each non-Saga permanent, choose a counter on it. You may put an additional counter of that kind on that permanent. »
  if ((m = /^for each (.+?), choose a counter on it$/i.exec(s)) && parsePermanentFilter(m[1]!) && /^you may put an additional counter of that kind on that permanent\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "extraCounterKindEach", filter: parsePermanentFilter(m[1]!)! });
    followUps.push(/^you may put an additional counter of that kind on that permanent$/i);
    return true;
  }
  // Elspeth Resplendent : « Choose up to one target creature. Put a +1/+1 counter and a counter from among flying, first strike, lifelink, or vigilance on it. »
  if ((m = /^choose (up to one )?target (creature)$/i.exec(s))) {
    const next = /^put a \+1\/\+1 counter and a counter from among (.+?) on it\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const kinds = next?.[1]!.split(/,? or |, /).map((k) => k.trim().toLowerCase()).filter(Boolean) ?? [];
    if (next && kinds.length >= 2 && kinds.every(knownKeyword)) {
      const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [] }, ...(m[1] ? { upTo: true } : {}) });
      result.effects.push({ type: "counterTarget", target: t, kind: "+1/+1", count: 1 }, { type: "counterTarget", target: t, kind: kinds[0]!, count: 1, choiceKinds: kinds });
      followUps.push(/^put a \+1\/\+1 counter and a counter from among .+ on it$/i);
      return true;
    }
  }
  // Teferi, Who Slows the Sunset : « Choose up to one target artifact, up to one target creature, and up to one target land. Untap the chosen permanents you control. Tap the chosen permanents you don't control. You gain 2 life. »
  if ((m = /^choose up to one target (artifact), up to one target (creature), and up to one target (land)$/i.exec(s)) &&
    /^untap the chosen permanents you control\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^tap the chosen permanents you don't control\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
    const ts = [m[1]!, m[2]!, m[3]!].map((k) => target({ label: k.toLowerCase() === "artifact" ? "artefact" : k.toLowerCase() === "creature" ? "créature" : "terrain", permanent: { types: [k.toLowerCase()], notTypes: [] }, upTo: true }));
    result.effects.push({ type: "untapTapChosen", targets: ts });
    followUps.push(/^untap the chosen permanents you control$/i, /^tap the chosen permanents you don't control$/i);
    return true;
  }
  // Reluctant Role Model : « put a flying, lifelink, or +1/+1 counter on it » (la source ; le genre est choisi à la résolution).
  if ((m = /^put an? ([\w+\/ -]+(?:, [\w+\/ -]+)*,? or [\w+\/ -]+?) counter on (?:it|~)$/i.exec(s))) {
    const kinds = m[1]!.split(/,? or |, /).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kinds.length >= 2 && kinds.every((k) => KEYWORD_HELP[k] || /^[+-]\d+\/[+-]\d+$/.test(k))) {
      result.effects.push({ type: "counterSelf", kind: kinds[0]!, count: 1, choiceKinds: kinds });
      return true;
    }
  }
  // The Night of the Doctor : « Put your choice of a first strike, vigilance, or lifelink counter on it. » (la cible de l'effet précédent).
  if ((m = /^put your choice of an? (.+?) counter on it$/i.exec(s)) && result.targets.length > 0) {
    const kinds = m[1]!.split(/,? or |, /).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kinds.length >= 2 && kinds.every((k) => KEYWORD_HELP[k] || k === "loyalty" || /^[+-]\d+\/[+-]\d+$/.test(k))) {
      result.effects.push({ type: "counterTarget", target: result.targets.length - 1, kind: kinds[0]!, count: 1, choiceKinds: kinds });
      return true;
    }
  }
  // Nyssa of Traken : « sacrifice any number of artifacts. When you sacrifice one or more artifacts this way, tap up to that many target creatures and draw that many cards. »
  // God-Eternal Bontu : « sacrifice any number of other permanents, then draw that many cards » (pas la source ; « that many » : le nombre sacrifié).
  // Magnetic Mountain… : « sacrifice any number of Mountains » (un type de terrain de base au pluriel).
  if ((m = /^sacrifice any number of (other )?(.+)$/i.exec(s)) && parsePermanentFilter(m[2]!.replace(/^(Island|Swamp|Mountain|Forest)s$/, "$1"))) {
    result.effects.push({ type: "sacrificeAny", filter: { ...parsePermanentFilter(m[2]!.replace(/^(Island|Swamp|Mountain|Forest)s$/, "$1"))!, controller: "you" }, ...(m[1] ? { another: true as const } : {}) });
    return true;
  }
  // Lotus Field : « sacrifice two lands » (exactement ce nombre, au plus ce que le joueur contrôle : 701.21).
  if ((m = /^sacrifice (two|three|four|five|\d+) (.+)$/i.exec(s)) && NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined && !/^(?:it|them|~)$/i.test(m[2]!) && parsePermanentFilter(m[2]!)) {
    result.effects.push({ type: "sacrificeAny", filter: { ...parsePermanentFilter(m[2]!)!, controller: "you" }, count: NUMBER_WORDS[m[1]!.toLowerCase()]! });
    return true;
  }
  // Ravenous Rotbelly : « you may sacrifice up to three Zombies » (facultatif : on peut s'arrêter à tout moment).
  if ((m = /^(?:you may )?sacrifice up to (\w+) (.+)$/i.exec(s)) && NUMBER_WORDS[m[1]!.toLowerCase()] && parsePermanentFilter(m[2]!.replace(/s$/i, "")) && /^when you sacrifice one or more /i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "sacrificeAny", filter: { ...parsePermanentFilter(m[2]!.replace(/s$/i, ""))!, controller: "you" }, max: NUMBER_WORDS[m[1]!.toLowerCase()]! });
    return true;
  }
  if ((m = /^when you sacrifice one or more (.+?) this way, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "sacrificeAny") {
    const body = parseSpellEffects(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), "~");
    result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] }, sacrificedThisWay: true });
    result.unknown.push(...body.unknown);
    return true;
  }
  // « tap up to that many target creatures » (le nombre de l'événement, fixé par la capacité réflexe de Nyssa of Traken).
  if ((m = /^tap up to that many target (.+?)(?: and (draw that many cards))?$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxEvent: true });
    result.effects.push({ type: "tap", target: t, each: true });
    if (m[2]) result.effects.push({ type: "draw", who: "you", count: "event" });
    return true;
  }
  // Yes Man : « Target opponent gains control of ~. When they do, you draw two cards … » (603.12 : réflexe, si le contrôle a changé).
  if ((m = /^when they do, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "gainControl") {
    const body = parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), "~");
    result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] }, afterCost: true });
    result.unknown.push(...body.unknown);
    return true;
  }
  // 603.12 / 608.2c : « You may tap two untapped creatures you control. When you do, … » (Kitt Kanto), « You may sacrifice a creature. When you do, … » (Grist −2) :
  // un coût facultatif payé pendant la résolution (`mayPayCost`) ; la capacité réflexe qui suit n'existe que s'il l'a été.
  if ((m = /^you may (.+)$/i.exec(s)) && /^when you do, /i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const cost = resolutionCostOf(m[1]!);
    if (cost && !cost.energy) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // 608.2d : « You may pay {1}{G} if ~ is attached to a creature you control. If you do, … » (Springheart Nantuko) : paiement de mana pendant la résolution.
  if ((m = /^you may pay ((?:\{(?:\d+|[WUBRGC])\})+)(?: if (?:~|this (?:permanent|creature|enchantment|aura)) is attached to (an? .+?))?$/i.exec(s)) && /^if you do, /i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const host = m[2] ? parsePermanentFilter(m[2].replace(/^an? /i, "")) : undefined;
    if (!m[2] || host) {
      result.effects.push({ type: "mayPayMana", cost: m[1]!, ...(host ? { ifAttached: host } : {}) });
      return true;
    }
  }
  // Tevesh Szat, Doom of Fools : « You may sacrifice another creature or planeswalker. If you do, draw two cards, … » ; Vraska, Golgari Queen :
  // « You may sacrifice another permanent. If you do, … » : le sacrifice facultatif est fait à la résolution (`mayPayCost`), la suite seulement s'il l'a été.
  // (Pas quand la suite reprend l'objet sacrifié : Heart-Shaped Herb, « If you do, return that card … », lu ailleurs.)
  const afterSac = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
  if ((m = /^you may (sacrifice .+)$/i.exec(s)) && /^if you do, /i.test(afterSac) && !/\b(?:that card|that creature|that permanent|it|its)\b/i.test(afterSac.replace(/\bwhere X is that creature's mana value\b/i, ""))) {
    const cost = resolutionCostOf(m[1]!);
    if (cost?.sacrifice && !cost.tapSelf && !cost.tapOthers && !cost.life && !cost.energy && !cost.discard && !cost.exileFromGraveyard && !cost.removeCounter) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // Gravelgill Scoundrel, Raff : « You may tap another untapped creature you control. If you do, … » (la suite ne reprend pas l'objet du coût).
  if ((m = RE_ENGAGER_OU_RENDRE.exec(`${s}. ${afterSac}`))) {
    const cost = resolutionCostOf(m[1]!);
    if (cost?.tapOthers) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // Aziza, Verazol, Verrak, Mercurial Spelldancer : « You may <coût>. If you do, copy that spell. » (608.2d).
  if ((m = /^you may (.+)$/i.exec(s)) && RE_COUT_PUIS_COPIE.test(`${s}. ${afterSac}`)) {
    const cost = /^pay that much life(?: again)?$/i.test(m[1]!) ? { text: m[1]!, lifeOf: "event" as const } : resolutionCostOf(m[1]!);
    if (cost) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // Sanctuary Warden : « You may remove a counter from a creature or planeswalker you control. If you do, … » : marqueur retiré à la résolution (`mayPayCost`).
  if ((m = /^you may (remove a counter from an? .+? you control)$/i.exec(s)) && /^if you do, /i.test(afterSac)) {
    const cost = resolutionCostOf(m[1]!);
    if (cost?.removeCounterFrom) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // Madame Null, Power Broker : « You may pay life equal to its power. If you do, … » (119.4 : payé à la résolution).
  if ((m = /^you may pay (life equal to (.+))$/i.exec(s)) && /^if you do, /i.test(afterSac)) {
    const lifeOf = quantityOf(m[2]!, result.targets.length - 1);
    if (lifeOf !== null) {
      result.effects.push({ type: "mayPayCost", cost: { text: `pay ${m[1]!}`, lifeOf } });
      return true;
    }
  }
  // Waterbending Lesson : « Then discard a card unless you waterbend {2}. » = « You may waterbend {2}. If you don't, discard a card. »
  if ((m = /^(?:then )?(.+) unless you (waterbend (?:\{\d+\})+|blight \d+|collect evidence \d+)$/i.exec(s))) {
    const cost = resolutionCostOf(m[2]!);
    const inner = cost ? parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, c.cardName) : null;
    if (cost && inner && inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0) {
      result.effects.push({ type: "mayPayCost", cost }, ...inner.effects.map((e) => ({ ...e, ifPaid: false })));
      return true;
    }
  }
  // Sourbread Auntie, Izoni, Sarkhan : « You may blight 2 / collect evidence 4 / behold a Dragon. [If you do / If you don't, …] » (la suite est facultative : Evidence Examiner).
  // (« … a copy of the blighted creature » : non lu, 701.68c.)
  if ((m = /^you may ((?:blight \d+|collect evidence \d+|waterbend (?:\{\d+\})+|behold an? [A-Z][a-z]+))$/i.exec(s))) {
    const cost = resolutionCostOf(m[1]!);
    if (cost) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // God-Pharaoh's Gift : « You may exile a creature card from your graveyard. If you do, create a token that's a copy of that card, … » (jetons copies, `jetons-copies.ts`).
  if ((m = /^you may (exile an? [^.]+ card from your graveyard)$/i.exec(s)) && /^if you do, create .*\btokens? that(?:'s| are) (?:a )?cop(?:y|ies) of\b/i.test(afterSac)) {
    const cost = resolutionCostOf(m[1]!);
    if (cost?.exileFromGraveyard) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // Masked Vandal, Aegis Sculptor, Skywarp Skaab : « You may exile (two) creature card(s) from your graveyard. If you do, … » (la suite ne reprend pas les cartes exilées).
  if ((m = /^you may (exile (?:an?|one|two|three|four|five|six|seven|eight|\d+) [^.]*?cards? from your graveyard)$/i.exec(s)) && /^if you do, /i.test(afterSac) && !/\b(?:that card|those cards|the exiled cards?|them|it|its)\b/i.test(afterSac)) {
    const cost = resolutionCostOf(m[1]!);
    if (cost?.exileFromGraveyard && !cost.tapSelf && !cost.tapOthers && !cost.life && !cost.energy && !cost.discard && !cost.sacrifice) {
      result.effects.push({ type: "mayPayCost", cost });
      return true;
    }
  }
  // Capacité réflexe (603.12) : « When you do, … » après un effet de la même capacité ; elle va sur la pile avec ses propres cibles.
  // Obscura Interceptor : « it connives. When it connives this way, return up to one target spell to its owner's hand. »
  const parConnive = /^(?:connive|explore)$/.test(result.effects.at(-1)?.type ?? "") ? /^when (?:it|~) (?:connives|explores) this way, (.+)$/i.exec(s) : null;
  if ((m = parConnive ?? /^when you do, (.+)$/i.exec(s)) && result.effects.length > 0) {
    // Dream Eater : « When you do, you may return target … » : les cibles sont choisies à la mise sur la pile, le « you may » à la résolution.
    // Minsc & Boo : « Sacrifice a creature. When you do, … where X is that creature's power » : la créature sacrifiée par l'effet précédent.
    if (result.effects.at(-1)?.type === "sacrifice") m[1] = m[1]!.replace(/\bthat creature's (power|toughness|mana value)\b/gi, "the sacrificed creature's $1");
    // Saheeli, Radiant Creator : « … create a token that's a copy of …. Sacrifice it at the beginning of the next end step. » : la suite parle du jeton de la capacité réflexe.
    if (COPIE_DE_JETON.test(m[1]!)) {
      const i = sentences.indexOf(sentence);
      while (SUITE_DU_JETON.test(sentences[i + 1]?.trim() ?? "")) m[1] += `. ${sentences.splice(i + 1, 1)[0]!.trim().replace(/\.$/, "")}`;
    }
    // Inti, Guide of Souls, Terror of Towashi : « When you do, put … on target creature. It gains … / It becomes … » : « it » est la cible de la capacité réflexe.
    if (/\btarget (?!player|opponent)/i.test(m[1]!)) {
      const i = sentences.indexOf(sentence);
      while (SUITE_DE_LA_CIBLE.test(sentences[i + 1]?.trim() ?? "")) m[1] += `. ${sentences.splice(i + 1, 1)[0]!.trim().replace(/\.$/, "")}`;
    }
    // Earthbender Ascension : « When you do, if it has four or more quest counters on it, … » : la condition vaut pour toute la capacité, au déclenchement et à la résolution (603.4).
    const seuil = result.effects.at(-1)?.type === "counterSelf" ? new RegExp(`^if (?:it|~) has ${NUM} or more ([a-z]+|[+-]\\d\\/[+-]\\d) counters on it, (.+)$`, "i").exec(m[1]!) : null;
    const ifSelfCounters = seuil ? { kind: seuil[2]!.toLowerCase(), atLeast: amount(seuil[1]!) as number } : null;
    if (seuil) m[1] = seuil[3]!;
    const may = /^you may (.+)$/i.exec(m[1]!);
    const mayBody = may ? parseSpellEffects(may[1]!.charAt(0).toUpperCase() + may[1]!.slice(1), "~") : undefined;
    const optional = !!mayBody && mayBody.unknown.length === 0 && mayBody.effects.length > 0;
    const body = optional ? mayBody! : parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), "~");
    // Back for More : « When you do, it fights … » : « it » est l'objet de l'effet précédent, pas la créature d'un événement (non lu).
    if (body.effects.some((e) => e.type === "fightSelf" && e.event)) return false;
    if (ifSelfCounters) for (const e of body.effects) e.ifSelfCounters ??= ifSelfCounters;
    // Regenerations Restored : « Then if ~ has no time counters on it, exile it. When you do, … » : la capacité réflexe suit la même condition.
    const before = result.effects.at(-1);
    // « When you do, attach it to target creature » : « it » est le jeton Équipement créé par la phrase d'avant, pas la source.
    const jetonNomme = before?.type === "customArtifactToken" && before.subtype === "Equipment" && /^attach it to /i.test(m[1]!) ? before.name : undefined;
    if (jetonNomme) body.effects = body.effects.map((e) => (e.type === "attach" ? { ...e, type: "attachEventTo" as const } : e));
    result.effects.push({ type: "reflexive", ...(jetonNomme ? { jetonNomme } : {}), effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] }, ...(before?.type === "exileSelfPermanent" || before?.type === "sacrificeSelf" || before?.type === "payEnergy" || before?.type === "mayPayCost" || before?.type === "peutReveler" || before?.type === "retirerMarqueurs" ? { afterCost: true } : {}), ...(optional ? { optional: true as const } : {}), ...(ifSelfCounters ? { ifSelfCounters } : {}) });
    result.unknown.push(...body.unknown);
    return true;
  }
  // The Thing : « Double the number of each kind of counter on any number of target permanents you control. »
  // Mysterious Stranger : « for each graveyard with an instant or sorcery card in it, exile target instant or sorcery card from that graveyard.
  // If two or more cards are exiled this way, choose one of them at random and copy it. You may cast the copy without paying its mana cost. »
  if ((m = /^for each graveyard with an? (.+?) card in it, exile target (.+?) card from that graveyard$/i.exec(s)) && m[1]!.toLowerCase() === m[2]!.toLowerCase()) {
    const filter = parseGraveyardTarget(`target ${m[2]!} card from a graveyard`);
    const next = sentences.slice(sentences.indexOf(sentence) + 1).map((x) => x.trim().replace(/\.$/, ""));
    const many = /^if (two|three) or more cards are exiled this way, choose one of them at random and copy it$/i.exec(next[0] ?? "");
    if (filter && many && /^you may cast the copy without paying its mana cost$/i.test(next[1] ?? "")) {
      const first = target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, perPlayer: true, eachRequired: true });
      result.effects.push({ type: "exileGraveyardTargetsCopyRandom", first, min: NUMBER_WORDS[many[1]!.toLowerCase()]! });
      followUps.push(/^if (?:two|three) or more cards are exiled this way, choose one of them at random and copy it$/i, /^you may cast the copy without paying its mana cost$/i);
      return true;
    }
  }
  // Guff Rewrites History : « For each player, choose target nonenchantment, nonland permanent that player controls. » (une cible par joueur).
  if ((m = /^for each player, choose (up to one )?target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    const first = target({ label: permanentLabel(filter), permanent: filter, upTo: true, perPlayer: true, ...(m[1] ? {} : { eachRequired: true }) });
    const next = sentences.slice(sentences.indexOf(sentence) + 1).map((x) => x.replace(/\.$/, ""));
    const shuffle = /^those permanents' owners shuffle them into their libraries$/i.test(next[0] ?? "");
    const until = /^each player who controlled one of those permanents exiles cards from the top of their library until they exile a nonland card$/i.test(next[1] ?? "");
    const rest = /^(?:then )?puts? the rest on the bottom of their library in a random order$/i.test(next[2] ?? "");
    const cast = /^each player may cast the nonland card they exiled without paying its mana cost$/i.test(next[3] ?? "");
    if (shuffle && until && rest) {
      result.effects.push({ type: "shuffleTargetsExileUntil", target: first, castFree: cast });
      followUps.push(/^those permanents' owners shuffle them into their libraries$/i, /^each player who controlled one of those permanents exiles cards /i, /^(?:then )?puts? the rest on the bottom of their library in a random order$/i);
      if (cast) followUps.push(/^each player may cast the nonland card they exiled without paying its mana cost$/i);
      return true;
    }
  }
  // Forge of Heroes : « Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker. » (la dernière cible).
  if ((m = /^put an? ([a-z+\/\d-]+) counter on it if it's an? (\w+) and an? ([a-z+\/\d-]+) counter on it if it's an? (\w+)$/i.exec(s)) && result.targets.at(-1)?.permanent) {
    const t = result.targets.length - 1;
    result.effects.push(
      { type: "counterTarget", target: t, kind: m[1]!.toLowerCase(), count: 1, ifTargetType: { target: t, type: m[2]!.toLowerCase() } },
      { type: "counterTarget", target: t, kind: m[3]!.toLowerCase(), count: 1, ifTargetType: { target: t, type: m[4]!.toLowerCase() } },
    );
    return true;
  }
  // Teyo, Geometric Tactician : « Choose left or right. Until your next turn, each player may attack only the nearest opponent in the last chosen direction
  // and planeswalkers controlled by that opponent. »
  if (RE_CHOISIR_GAUCHE_OU_DROITE.test(s) && /^until your next turn, each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "chooseAttackDirection" });
    followUps.push(/^until your next turn, each player may attack only the nearest opponent in the last chosen direction/i);
    return true;
  }
  // Jace, Mirror Mage : « Draw a card and reveal it. Remove a number of loyalty counters equal to that card's mana value from Jace. »
  if (/^draw a card and reveal it$/i.test(s)) {
    result.effects.push({ type: "drawReveal" });
    return true;
  }
  if ((m = /^remove a number of ([a-z+\/\d-]+) counters equal to that card's mana value from ~$/i.exec(s)) && result.effects.at(-1)?.type === "drawReveal") {
    result.effects.push({ type: "counterSelf", kind: m[1]!.toLowerCase(), count: -1, times: { q: { revealedDrawnMv: true } } });
    return true;
  }
  // Chandra, Legacy of Fire : « Remove a loyalty counter from each of any number of permanents you control. »
  if ((m = /^remove an? ([a-z+\/\d-]+) counter from each of any number of (.+)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    result.effects.push({ type: "removeCounterEach", kind: m[1]!.toLowerCase(), filter: parsePermanentFilter(m[2]!)! });
    return true;
  }
  // « Exile that many cards from the top of your library » : autant que les marqueurs retirés par l'effet précédent.
  if (/^exile that many cards from the top of your library$/i.test(s) && result.effects.at(-1)?.type === "removeCounterEach") {
    result.effects.push({ type: "exileTop", who: "you", count: { q: { countersRemoved: true } } });
    return true;
  }
  // Deepglow Skate : « … on any number of target permanents. » (n'importe quels permanents).
  if ((m = /^double the number of each kind of counter on any number of target permanents( you control)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1] ? "permanent you control" : "permanent")!;
    result.effects.push({ type: "doubleCounters", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }) });
    return true;
  }
  // Diamond City : « Move a shield counter from this land onto target creature. » (122.5)
  if ((m = /^move an? ([a-z+\-\/0-9]+) counter from ~ onto target (.+?)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "moveCounterSelfToTarget", kind: m[1]!.toLowerCase(), target: target({ label: permanentLabel(filter), permanent: filter }) });
    return true;
  }
  // Star Athlete : « Choose up to one target nonland permanent. Its controller may sacrifice it. If they don't, ~ deals N damage to that player. »
  if ((m = /^choose (up to one )?target (.+?)$/i.exec(s)) && /^its controller may sacrifice it\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") && (m[1] = /^if they don't, (?:~|this creature) deals (\d+) damage to that player\.?$/i.exec(sentences[sentences.indexOf(sentence) + 2] ?? "")?.[1] ?? "") && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "sacrificeOrDamage", target: target({ label: permanentLabel(filter), permanent: filter, upTo: /up to one/i.test(s) }), damage: Number(m[1]) });
    followUps.push(/^its controller may sacrifice it$/i, /^if they don't, (?:~|this creature) deals \d+ damage to that player$/i);
    return true;
  }
  // Lockjaw : « When you do, ~ and up to one other target creature you control can't be blocked this turn. » (réaction approchée : à la suite).
  if ((m = /^(?:when you do, )?~ and up to one other target (.+?) can't be blocked this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
    const filter = parsePermanentFilter(m[1]!)!;
    const tgt = target({ label: permanentLabel(filter), permanent: filter, upTo: true, another: true });
    result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] }, { type: "pumpTarget", target: tgt, power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
    return true;
  }
  // Invisible Woman : « Target creature gets +1/+0 until end of turn for each creature you control and can't be blocked this turn. »
  if ((m = /^(target creature) gets \+(\d+)\/\+(\d+) until end of turn for each (.+?) and can't be blocked this turn$/i.exec(s))) {
    const q = quantityOf(`the number of ${m[4]!}`, -1);
    if (q !== null && typeof q !== "number") {
      const pw = m[2] !== "0";
      const th = m[3] !== "0";
      c.pumpX = { amount: q, power: pw, toughness: th };
      s = c.s = `${m[1]!} gets +0/+0 and can't be blocked this turn`;
    }
  }
  // Yavimaya Bloomsage : « Then if that creature has power 7 or greater, ~ becomes prepared. » (la créature visée juste avant).
  if ((m = /^then if that creature has power (\d+) or greater, (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.permanent) {
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, minPower: parseInt(m[1]!, 10) } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Hadana's Climb : « Then if that creature has three or more +1/+1 counters on it, transform ~. » (la créature visée juste avant).
  if ((m = new RegExp(`^then if that creature has ${NUM} or more ([\\w+/-]+) counters on it, (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && result.targets.length > 0 && result.targets[result.targets.length - 1]!.permanent) {
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, minCounters: { kind: counterKind(m[2]!), atLeast: amount(m[1]!) as number } } };
    s = c.s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
  }
  // Renfort (702.165a) : « If that's another creature, it gains the following abilities until end of turn. » (les capacités imprimées
  // après « Backup N » sur la source, lues à la résolution).
  if (/^if that's another creature, it gains the following abilit(?:y|ies) until end of turn$/i.test(s) && result.targets.length > 0 && result.targets.at(-1)!.permanent) {
    result.effects.push({ type: "backupGrant", target: result.targets.length - 1 });
    return true;
  }
  // 722.3a : « ~ becomes prepared ».
  if (/^(?:~|it) becomes prepared$/i.test(s)) {
    result.effects.push({ type: "becomePrepared" });
    return true;
  }
  // « Target creature gets +2/+2 … If it's a Goblin, it also gains haste » ; « If that creature is legendary, … » (608.2c : la créature visée,
  // telle qu'elle est à la résolution).
  if ((m = /^if (?:it's|it is|that creature is) (?:an? )?(legendary|artifact creature|[A-Z][a-z]+), (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets.at(-1)!.permanent && (result.effects.at(-1)?.type === "pumpTarget" || (result.effects.at(-1) as { type?: string; target?: number } | undefined)?.type === "devientEnPlus" && (result.effects.at(-1) as { target?: number }).target !== undefined)) {
    const mot = m[1]!;
    const low = mot.toLowerCase();
    const cond = low === "legendary" ? { cardType: "legendary" } : low === "artifact creature" ? { cardType: "artifact" } : COLORS[low] ? { color: COLORS[low] } : low === "suspected" ? { filtre: { types: [], notTypes: [], status: "suspected" as const } } : low === "token" ? { filtre: { types: [], notTypes: [], token: true } } : isCreatureSubtype(mot) || /^(?:Spacecraft|Vehicle|Equipment|Aura)$/.test(mot) ? { subtype: mot } : null;
    if (cond) {
      c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, ...cond } };
      s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
  }
  // General's Enforcer : « Exile target card from a graveyard. If it was a creature card, create … » (la carte visée, où qu'elle soit maintenant).
  if ((m = /^if it was an? (creature|artifact|enchantment|land|instant|sorcery|planeswalker) card, (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.graveyard) {
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, cardType: m[1]!.toLowerCase() } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Thieving Skydiver : « If that artifact is an Equipment, attach it to ~ » (le permanent visé, sur le champ de bataille).
  if ((m = /^if that (?:artifact|permanent) is an? (Equipment|Vehicle|Aura), (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.permanent) {
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, cardType: m[1]!.toLowerCase() } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Burn the Impure : « If that creature has infect, ~ deals 3 damage to that creature's controller » ; Starfall : « If that creature is an enchantment, … » ;
  // Rending Flame : « If that permanent is a Spirit, … » ; Icequake : « If that land was a snow land, … » ; Molten Rain : « If that land was nonbasic, … »
  // (la cible de la phrase précédente, telle qu'elle est à la résolution, 608.2b ; seulement devant des blessures au contrôleur de cette cible).
  if ((m = /^if that (creature|permanent|land|artifact) (?:(?:is|was) (?:an? )?(enchantment|artifact|planeswalker|snow land|nonbasic(?: land)?|[A-Z][a-z]+)|has (infect|flying|deathtouch|trample|haste|lifelink|menace|vigilance|reach|defender)), (~ (?:also )?deals \d+ damage to (?:that|the) (?:creature|permanent|land|artifact)'s controller)$/i.exec(s)) && result.targets.length > 0 && result.targets.at(-1)!.permanent) {
    const mot = m[2] ?? "";
    const low = mot.toLowerCase();
    const cond: NonNullable<Effect["ifTargetIs"]> | null = m[3] ? { target: result.targets.length - 1, keyword: m[3].charAt(0).toUpperCase() + m[3].slice(1).toLowerCase() }
      : low.startsWith("nonbasic") ? { target: result.targets.length - 1, cardType: "basic", not: true }
      : low === "snow land" ? { target: result.targets.length - 1, cardType: "snow" }
      : /^(enchantment|artifact|planeswalker)$/.test(low) ? { target: result.targets.length - 1, cardType: low }
      : isCreatureSubtype(mot) ? { target: result.targets.length - 1, subtype: mot } : null;
    if (cond) {
      c.pendingTargetIs = { from: result.effects.length, cond };
      s = c.s = m[4]!;
    }
  }
  // Deathbringer Liege : « Destroy target creature if it's tapped » : la cible lue par la phrase (la prochaine) doit être engagée à la résolution.
  // Pyroblast : « Destroy target permanent if it's blue » (couleur actuelle de la cible à la résolution).
  if ((m = /^((?:destroy|exile) target [^,]+?) if (?:it's|that (?:creature|permanent) is) (tapped|white|blue|black|red|green)$/i.exec(s))) {
    const word = m[2]!.toLowerCase();
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length, ...(word === "tapped" ? { tapped: true } : { color: COLORS[word]! }) } };
    s = c.s = m[1]!;
  }
  // Prismatic Ending, Exert Influence (converge), Ghastly Demise, Dispersal Shield : « Exile target nonland permanent if its mana value is less than or equal to Q »
  // (608.2b : la valeur de la cible à la résolution, comparée à la quantité).
  if ((m = /^((?:you may )?(?:destroy|exile|gain control of|return|put|counter) target [^,]+?) if (?:its|that (?:creature|permanent|card|spell|artifact)'s) (mana value|power|toughness) is (less than or equal to|less than|greater than or equal to|greater than|equal to) (.+)$/i.exec(s))) {
    const q = quantityOf(m[4]!, -1);
    if (q !== null && typeof q !== "number" && !/\b(?:sacrificed|that|their)\b/i.test(m[4]!)) {
      const stat = m[2]!.toLowerCase();
      const cmp = ({ "less than or equal to": "le", "less than": "lt", "greater than or equal to": "ge", "greater than": "gt", "equal to": "eq" } as Record<string, "le" | "lt" | "ge" | "gt" | "eq">)[m[3]!.toLowerCase()]!;
      c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length, maxStat: { stat: stat === "power" ? "power" : stat === "toughness" ? "toughness" : "manaValue", ...(cmp === "le" ? {} : { cmp }), amount: q } } };
      s = c.s = m[1]!;
    }
  }
  // Return Upon the Tide : « If it's an Elf, create two 1/1 green Elf Warrior creature tokens. » (la carte revenue du cimetière).
  if ((m = /^if it's an? ([A-Za-z]+), (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.graveyard) {
    c.pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() } };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Finale of Devastation : « If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn. »
  if ((m = /^if X is (\d+) or more, (?!destroy (?!all (?!other\b))|those |~ deals twice X damage divided |you may cast an? [A-Z][a-z]+ spell from your hand )(.+)$/i.exec(s))) {
    c.pendingXAtLeast = { from: result.effects.length, n: parseInt(m[1]!, 10) };
    s = c.s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
  }
  // Maester Seymour : « Monstrosity X, where X is the number of counters among creatures you control. » (701.31 : X lu au moment de la résolution).
  if ((m = /^monstrosity x, where x is (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, -1);
    if (q !== null) {
      result.effects.push({ type: "monstrosity", count: 0, x: q });
      return true;
    }
  }
  // Pako, Arcane Retriever : « exile the top card of each player's library and put a fetch counter on each of them » : les cartes exilées, pas la créature de l'événement.
  if ((m = new RegExp(`^put ${NUM} ([a-z]+) counters? on (?:it|that card|them|each of them)$`, "i").exec(s)) && result.effects.at(-1)?.type === "exileTop" && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "counterExiled", kind: counterKind(m[2]!), count: amount(m[1]!) as number });
    return true;
  }
  // Bristly Bill, Spine Sower : « Double the number of +1/+1 counters on each creature you control. »
  if ((m = /^double the number of (each kind of counter|\+1\/\+1 counters|-1\/-1 counters|[a-z]+ counters) on each (.+? you control)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const kind = /^each kind/i.test(m[1]!) ? undefined : counterKind(m[1]!.replace(/ counters$/i, ""));
    result.effects.push({ type: "doubleCounters", each: parsePermanentFilter(m[2]!)!, ...(kind ? { kind } : {}) });
    return true;
  }
  // 701.10e. Tanazir Quandrix : « double the number of +1/+1 counters on target creature you control » ; Kinetic Ooze : « … on any number of
  // other target creatures » ; Primordial Hydra : « … on ~ » ; Fractal Harness : « … on it » (la créature qui attaque).
  // Solidarity of Heroes : « Choose any number of target creatures. Double the number of +1/+1 counters on each of them. » (les cibles de la phrase précédente) ;
  // Elvish Vatkeeper : « Transform target Incubator token you control. Double the number of +1/+1 counters on it. » (la cible, pas la créature de l'événement).
  if ((m = /^double the number of (each kind of counter|\+1\/\+1 counters|-1\/-1 counters|[a-z]+ counters) on (it|that creature|each of them|each of those creatures)$/i.exec(s)) && result.targets.length > 0) {
    const kind = /^each kind/i.test(m[1]!) ? undefined : counterKind(m[1]!.replace(/ counters$/i, ""));
    const last = result.targets.length - 1;
    const several = /^each of/i.test(m[2]!) || !!result.targets[last]!.anyNumber;
    result.effects.push({ type: "doubleCounters", target: last, ...(several ? {} : { single: true }), ...(kind ? { kind } : {}) });
    return true;
  }
  if ((m = /^double the number of (each kind of counter|\+1\/\+1 counters|-1\/-1 counters|[a-z]+ counters) on (?:(any number of )?(other |another )?target (.+?)|~|it|that creature)$/i.exec(s))) {
    const kind = /^each kind/i.test(m[1]!) ? undefined : counterKind(m[1]!.replace(/ counters$/i, ""));
    const filter = m[4] ? parsePermanentFilter(m[4]) : null;
    if (m[4] && !filter) {
      result.unknown.push(sentence);
      return true;
    }
    if (filter) {
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { anyNumber: true, distinct: true } : {}), ...(m[3] ? { another: true } : {}) });
      result.effects.push({ type: "doubleCounters", target: t, ...(m[2] ? {} : { single: true }), ...(kind ? { kind } : {}) });
    } else result.effects.push({ type: "doubleCounters", on: /~/.test(s) ? "self" : "event", ...(kind ? { kind } : {}) });
    return true;
  }
  // Chandra, Fire of Kaladesh : « If ~ has dealt 3 or more damage this turn, exile her, then return her … transformed … ».
  if ((m = /^if ~ has dealt (\d+) or more damage this turn, (.+)$/i.exec(s))) {
    const rest = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}.`, cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      for (const e of rest.effects) e.ifSelfDealtAtLeast = parseInt(m[1]!, 10);
      result.effects.push(...rest.effects);
      return true;
    }
  }
  // Azor's Gateway : « If cards with five or more different mana values are exiled with ~, you gain 5 life, untap ~, and transform it. »
  if ((m = new RegExp(`^if cards with ${NUM} or more different mana values are exiled with ~, (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const rest = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}.`, cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      for (const e of rest.effects) e.ifExiledWithDistinctMv = amount(m[1]!) as number;
      result.effects.push(...rest.effects);
      return true;
    }
  }
  // Treasure Map : « Then if there are three or more landmark counters on it, remove those counters, transform ~, and create three Treasure tokens. »
  if ((m = new RegExp(`^(?:then )?if (?:there are ${NUM} or more ([\\w+/-]+) counters on (?:it|~)|~ has ${NUM} or more ([\\w+/-]+) counters on it|it has ${NUM} or more ([\\w+/-]+) counters on it), (.+)$`, "i").exec(s)) && typeof amount((m[1] ?? m[3] ?? m[5])!) === "number" && !(m[5] && result.effects.at(-1)?.type === "counterEvent")) {
    const kind = counterKind((m[2] ?? m[4] ?? m[6])!);
    c.pendingSelfCounters = { from: result.effects.length, kind, atLeast: amount((m[1] ?? m[3] ?? m[5])!) as number };
    s = c.s = m[7]!.replace(/^remove (?:those counters|all of them)(?=,| and|$)/i, `remove all ${kind} counters from ~`);
    // Ifrit, Warden of Inferno : « If ~ has three or more lore counters on it, exile it, then return it to the battlefield » : « it » est la source.
    if (m[3] && /^exile it$/i.test(s) && /^return it to the battlefield\.?$/i.test((c.sentences[c.index + 1] ?? "").trim())) {
      const aller = parseSpellEffects("Exile ~, then return it to the battlefield.", cardName);
      result.effects.push(...aller.effects);
      c.sentences.splice(c.index + 1, 1);
      return true;
    }
    s = c.s = s.charAt(0).toUpperCase() + s.slice(1);
    // Une suite d'actions sans cible (« remove …, transform ~, and create … ») : lue comme un texte à part.
    if (/, | and create /.test(s)) {
      const rest = parseSpellEffects(`${s}.`, cardName);
      if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
        result.effects.push(...rest.effects);
        return true;
      }
    }
  }
  // Ordeal of Nylea : « Whenever enchanted creature attacks, put a +1/+1 counter on it. Then if it has three or more +1/+1 counters on it, sacrifice this Aura. »
  // (« it » : la créature de l'événement, qui vient de recevoir le marqueur ; la suite est lue comme une phrase à part).
  if ((m = new RegExp(`^then if it has ${NUM} or more ([\\w+/-]+) counters on it, (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && result.effects.at(-1)?.type === "counterEvent") {
    const kind = counterKind(m[2]!);
    const rest = parseSpellEffects(`${m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1)}.`, cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      for (const e of rest.effects) e.ifSelfCounters = { kind, atLeast: amount(m[1]!) as number, event: true };
      result.effects.push(...rest.effects);
      return true;
    }
  }
  // Reckoner Bankbuster : « Then if there are no charge counters on this Vehicle, create … ».
  if ((m = /^(?:then )?if (?:there are no (\w+) counters on ~|~ has no (\w+) counters on it), (.+)$/i.exec(s))) {
    c.pendingNoCounters = { from: result.effects.length, kind: counterKind((m[1] ?? m[2])!) };
    // Hickory Woodlot : « If there are no depletion counters on this land, sacrifice it. » : « it » est la source (Regenerations Restored : « exile it »).
    s = c.s = /^sacrifice it$/i.test(m[3]!) ? "Sacrifice ~" : /^exile it$/i.test(m[3]!) ? "Exile ~" : m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
  }
  return false;
}
