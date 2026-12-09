/**
 * Effets courants des éphémères et des rituels, lus dans le texte Oracle
 * (en anglais, tel que donné par Scryfall).
 *
 * Le moteur reconnaît une phrase à la fois : piocher, détruire, exiler,
 * renvoyer en main, infliger des blessures, gagner ou perdre des points de
 * vie, créer des jetons, contrer un sort. Ce qu'il ne reconnaît pas reste à
 * appliquer à la main, et le journal le rappelle.
 */
import { counterLabel } from "./counters.js";
import { parseFlashClasses, parseGraveyardReplace, parseStaticLine, isCreatureSubtype, parseStaticCondition } from "./statics.js";
import { parseDamageModify } from "./damage-modify.js";
import { chosenSourceOf, parseDamageRedirect, type RedirectBy, type RedirectDest, type RedirectVictims } from "./damage-redirect.js";
import { ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, CANT_ATTACK, CANT_BLOCK, CANT_BE_BLOCKED, CANT_BE_REGENERATED, MUST_BE_BLOCKED, NUMBER_WORDS, OPPONENT_UNTARGETABLE, joinModes, keywordList, selfToTilde, stripAbilityWord } from "./text.js";
import { parsePermanentAbilities } from "./triggers.js";
import { CARD_TYPES, CARD_TYPE_LIST, COLORS, COUNTER_KIND_WORDS, HARMLESS, NUM, amount, cardTypeList, escapeRe, parseDigPicks, parsePermanentFilter, permanentLabel, playerTarget } from "./effects-filters.js";
import { COPY_COLORS, parseAdditionalCost, counterKind, damageTarget, parseDamageGroup, overloadCost, overloadedText, parseCopyExcept, parseEscalate, parseToken, tokenGrant, NAMED_TOKEN_RE } from "./effects-helpers.js";
import { parseSpellFilter, spellLabel } from "./effects-match.js";
import { KEYWORD_HELP } from "./effects-support.js";
import { parseGroupSentence } from "./effects-group.js";
import { parsePumpSentence } from "./effects-pump.js";
import { splitPropositions, splitSentence } from "./effects-clauses.js";
import { rewriteSentence } from "./effects-synonyms.js";
import { parseFactoredQuantity, parseFactoredSentence } from "./effects-quantities.js";
import { parseElidedVerb, parsePlayerSentence } from "./effects-subject.js";
import { parseTriggerSentence } from "./effects-trigger.js";
import { type Amount, type Effect, type GraveyardFilter, type AdditionalCost, type PermanentFilter, type ChosenSource, type PreventBy, type PreventTo, type SpellEffects, type SpellFilter, type TargetSpec, type ThisWay, type Who, type VillainFacing, graveyardLabel, parseGraveyardTarget } from "./effects-types.js";
import { countOf, negate, parseVariableSentence, quantityOf, thisWayOf } from "./effects-variable.js";

export { selfToTilde };
export { expandTargetSpecs, graveyardLabel, specAt } from "./effects-types.js";
export type { AdditionalCost, Amount, CopyExcept, DigPick, Effect, ExchangeRelation, GraveyardFilter, PermanentFilter, Quantity, SpellEffects, SpellFilter, Target, TargetSpec, ThisWay, TokenSpec, VillainFacing, VillainWho, Who } from "./effects-types.js";
export { parsePermanentFilterText, permanentLabel, typeLineMatches } from "./effects-filters.js";
export { overloadCost, overloadedText, parseCopyExcept, parseToken } from "./effects-helpers.js";
export { duplicateTargetError, targetSetError, flattenModes, giftEffects, isLegalTarget, matchesPermanent, matchesCardInHand, modesAtCast, modesCost, modesMax, modesTargeted, permanentMatches, resolveAmount, spellEffectsOf, spellMatches } from "./effects-match.js";
export type { PermanentFacts } from "./effects-match.js";
export { KEYWORD_HELP, abilityReport, auraTarget, cardSupport, printedAdditionalCost } from "./effects-support.js";
export type { AbilityReportItem, CardSupport, SupportCardData } from "./effects-support.js";

/** Coupe une ligne en phrases à chaque « . » suivi d'un blanc, sauf à l'intérieur d'une capacité entre guillemets (Mercenary : « "{T}: … until end of turn. Activate only as a sorcery." » reste une phrase). */
/** L'effet d'un cadeau (702.174d-i), donné au joueur choisi (`who: "gift"`). */
function giftEffect(kind: string): Effect {
  const creature = (power: string, subtype: string) => ({ power, toughness: power, colors: ["U"], subtypes: [subtype], keywords: [], artifact: false });
  if (kind === "a card") return { type: "draw", who: "gift", count: 1 };
  if (kind === "a tapped fish") return { type: "token", count: 1, token: creature("1", "Fish"), tapped: true, who: "gift" };
  if (kind === "an octopus") return { type: "token", count: 1, token: creature("8", "Octopus"), tapped: false, who: "gift" };
  if (kind === "an extra turn") return { type: "extraTurn", who: "gift" };
  return { type: "namedToken", name: kind === "a food" ? "Food" : "Treasure", count: 1, tapped: false, who: "gift" };
}

function splitSentencesOutsideQuotes(line: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quotes = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      quotes++;
      // Delina : « … it has "At end of combat, exile this token." 15—20 | … » : la phrase finit avec la citation (avant une ligne de table de dé).
      if (quotes % 2 === 0 && line[i - 1] === "." && /^\s+\d+(?:\s*[—–-]\s*\d+|\+)? \| /.test(line.slice(i + 1))) {
        parts.push(line.slice(start, i + 1));
        start = i + 1;
      }
    } else if (ch === "." && quotes % 2 === 0 && /\s/.test(line[i + 1] ?? "")) {
      parts.push(line.slice(start, i + 1));
      start = i + 1;
    }
  }
  parts.push(line.slice(start));
  return parts.map((x) => x.trim()).filter(Boolean);
}

/** Les cibles visées par la dernière série d'effets de même type (« Tap two target creatures. Put … on each of them. ») : leurs numéros. */
function eachOfThem(effects: Effect[]): number[] {
  const last = effects.at(-1) as { type: string; target?: unknown } | undefined;
  if (!last || typeof last.target !== "number") return [];
  const out: number[] = [];
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i] as { type: string; target?: unknown };
    if (e.type !== last.type || typeof e.target !== "number") break;
    out.unshift(e.target);
  }
  return out;
}

/** « an artifact, a creature, an enchantment, and a land », « six lands », « up to two creatures », « a creature or planeswalker » : ce qu'un joueur garde (Cataclysm). */
function parseKeepGroups(list: string, poolWord: string | undefined): { pool: PermanentFilter; groups: { filter: PermanentFilter; count: number; upTo?: boolean }[] } | null {
  const groups: { filter: PermanentFilter; count: number; upTo?: boolean }[] = [];
  for (const item of list.split(/, (?:and )?|,? and /i)) {
    const m = new RegExp(`^(up to )?${NUM} (.+?)$`, "i").exec(item.trim());
    const count = m && typeof amount(m[2]!) === "number" ? (amount(m[2]!) as number) : null;
    const filter = m && count !== null ? parsePermanentFilter(m[3]!.replace(/(?<=\w)s$/i, "").replace(/\bpermanent$/i, "permanent")) : null;
    if (!m || count === null || !filter) return null;
    groups.push({ filter: { ...filter, controller: "you" }, count, ...(m[1] ? { upTo: true } : {}) });
  }
  if (groups.length === 0) return null;
  const pool: PermanentFilter = /^nonland/i.test(poolWord ?? "") ? { types: [], notTypes: ["land"], controller: "you" } : poolWord || groups.length > 1 ? { types: [], notTypes: [], controller: "you" } : groups[0]!.filter;
  return { pool, groups };
}

/** « for each card in your hand » : le décompte (`countOf`, sinon la formulation « the number of … » de `quantityOf`) et le nombre de mana par unité. */
function payPer(text: string, each: number): { amount: Amount; each: number } | null {
  const amount = countOf(text) ?? quantityOf(`the number of ${text}`, -1);
  return amount === null ? null : { amount, each };
}

/** Effets qu'une pioche remplacée peut exécuter sur-le-champ : ni cible ni choix du joueur. */
const DRAW_SHIELD_SAFE = new Set<string>(["life", "token"]);

/** Texte du journal (en français) pour ce qui remplace la pioche. */
function drawShieldLabel(effects: Effect[]): string {
  return effects
    .map((e) => (e.type === "life" && typeof e.amount === "number" ? (e.amount >= 0 ? `gagner ${e.amount} PV` : `perdre ${-e.amount} PV`) : e.type === "token" ? (e.count === 1 ? "créer un jeton" : "créer des jetons") : "un autre effet"))
    .join(", puis ");
}

/** Éveil : « Awaken 4—{5}{W}{W}{W} » (N, coût). */
export const AWAKEN_RE = /^awaken (\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/im;

/** Choix scélérat : « …, then faces a villainous choice — A, then B, or C » ne se coupe qu'avant le choix (les options gardent leurs « then »). */
function villainSplit(s: string): string[] | null {
  if (!/villainous choice — /i.test(s)) return null;
  const m = /^(.*?),\s*then\s+(faces? a villainous choice — .+)$/i.exec(s);
  return m ? [m[1]!, m[2]!] : [s];
}

/** Qui fait face au choix scélérat, d'après le sujet de la phrase ; « previousOwner » : le propriétaire de la dernière cible (« Target creature's owner shuffles it …, then faces »). */
function villainFacing(subject: string): VillainFacing | "previousOwner" | "target" | null {
  const sub = subject.replace(/^then /i, "").trim().toLowerCase();
  if (sub === "") return "previousOwner";
  if (sub === "each opponent") return "opponents";
  if (sub === "each player") return "all";
  if (sub === "you") return "you";
  if (sub === "defending player") return "defending";
  if (sub === "target opponent" || sub === "target player") return "target";
  if (sub === "that player" || sub === "that opponent") return "mostLife";
  let m: RegExpExecArray | null;
  if ((m = /^each opponent who lost (\w+) or more life this turn$/.exec(sub)) && typeof amount(m[1]!) === "number") return { lostLifeAtLeast: amount(m[1]!) as number };
  return null;
}

/** Les deux options d'un choix scélérat, coupées au « , or » qui laisse deux textes entièrement lus, sans cible. */
function villainOptions(text: string, cardName: string): [{ text: string; effects: Effect[] }, { text: string; effects: Effect[] }] | null {
  const read = (t: string): Effect[] | null => {
    const body = t.trim().replace(/\.$/, "");
    // « A and B » : deux actions de la même option (« Destroy all Dalek creatures and each of your opponents loses life … »).
    const ands = [...body.matchAll(/ and /g)].map((m) => `${body.slice(0, m.index)}. ${body.charAt(m.index! + 5).toUpperCase()}${body.slice(m.index! + 6)}`);
    for (const variant of [body, ...ands]) {
      const r = parseSpellEffects(`${variant.charAt(0).toUpperCase()}${variant.slice(1)}.`, cardName);
      const extra = Object.keys(r).filter((k) => !["targets", "effects", "unknown"].includes(k));
      if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 && extra.length === 0) return r.effects;
    }
    return null;
  };
  const cuts = [...text.matchAll(/, or /gi)].map((m) => m.index!);
  for (const at of cuts) {
    const a = text.slice(0, at);
    const b = text.slice(at + ", or ".length);
    const ea = read(a);
    const eb = ea ? read(b) : null;
    if (ea && eb) return [{ text: a.trim(), effects: ea }, { text: b.trim().replace(/\.$/, ""), effects: eb }];
  }
  return null;
}

/**
 * Un objet de la pile désigné par une liste : « spell or ability », « instant spell, sorcery spell, activated ability, or triggered ability ».
 * `null` si un élément n'est ni un sort (éventuellement typé) ni une capacité.
 */
function stackObjectSpec(text: string): TargetSpec | null {
  const spell: SpellFilter = { types: [], notTypes: [] };
  let anySpell = false;
  let typedSpell = false;
  const stackAbility: { activated?: boolean; triggered?: boolean } = {};
  for (const raw of text.split(/,? or |, /i)) {
    const item = raw.trim().toLowerCase();
    let m: RegExpExecArray | null;
    if (item === "ability") Object.assign(stackAbility, { activated: true, triggered: true });
    else if (item === "activated ability") stackAbility.activated = true;
    else if (item === "triggered ability") stackAbility.triggered = true;
    else if (item === "spell") anySpell = true;
    else if ((m = /^(.+) spell$/.exec(item)) && parseSpellFilter(m[1]!)) {
      const f = parseSpellFilter(m[1]!)!;
      if (f.notTypes.length > 0 || f.legendary || f.colorless) return null;
      spell.types.push(...f.types);
      typedSpell = true;
    } else return null;
  }
  if (anySpell && typedSpell) return null;
  const hasSpell = anySpell || typedSpell;
  const abilityLabel = stackAbility.activated && stackAbility.triggered ? "capacité" : stackAbility.activated ? "capacité activée" : stackAbility.triggered ? "capacité déclenchée" : "";
  const label = [hasSpell ? spellLabel(spell) : "", abilityLabel].filter(Boolean).join(" ou ");
  return { label, ...(hasSpell ? { spell } : {}), ...(abilityLabel ? { stackAbility } : {}) };
}

export function parseSpellEffects(oracleText: string, cardName: string, options: { alternative?: boolean } = {}): SpellEffects {
  // « you get {E}{E} (two energy counters). » : le rappel s'en va avec l'espace qui le précède (sinon « {E}{E} . »).
  oracleText = oracleText.replace(/ \([^)]*\)(?=[ .,])/g, "");
  // Escalade : la ligne se lit à part ; le reste du texte est un sort modal ordinaire.
  const escalateLine = oracleText.replace(/\([^)]*\)/g, "").split("\n").find((l) => /^escalate\b/i.test(l.trim()));
  if (escalateLine) {
    const escalate = parseEscalate(escalateLine);
    if (escalate) {
      const rest = oracleText.split("\n").filter((l) => !/^escalate\b/i.test(l.trim())).join("\n");
      return { ...parseSpellEffects(rest, cardName, options), escalate };
    }
  }
  // Surcharge : le coût alternatif change le texte du sort, qui n'a alors plus de cible.
  const overload = overloadCost(oracleText);
  if (overload) {
    const parsed = parseSpellEffects(options.alternative ? overloadedText(oracleText) : oracleText.split("\n").filter((l) => !/^overload \{/i.test(l)).join("\n"), cardName);
    return { ...parsed, alternativeCost: overload, overload: true };
  }
  // Éveil (702.113a) : « Awaken N—{coût} » : lancé pour ce coût, le sort met aussi N marqueurs +1/+1 sur un terrain ciblé que l'on contrôle,
  // qui devient une créature Élémental 0/0 avec la célérité (pour toujours). Sans éveil, la ligne n'a pas d'effet ni de cible.
  const awaken = AWAKEN_RE.exec(oracleText);
  if (awaken) {
    const rest = oracleText.split("\n").filter((l) => !/^awaken \d/i.test(l.trim())).join("\n");
    const text = options.alternative ? `${rest}\nPut ${awaken[1]} +1/+1 counters on target land you control. That land becomes a 0/0 Elemental creature with haste.` : rest;
    return { ...parseSpellEffects(text, cardName), alternativeCost: awaken[2]!, awaken: parseInt(awaken[1]!, 10) };
  }
  // Spree (Trash the Town) : « Spree » puis une ligne par mode, « + {2} — effet ». Au moins un mode, chacun ajoute son coût.
  const lines = oracleText.replace(/\([^)]*\)/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const spreeAt = lines.findIndex((l) => /^spree$/i.test(l));
  if (spreeAt >= 0) {
    const rest = lines.slice(0, spreeAt);
    const list: NonNullable<SpellEffects["modes"]>["list"] = [];
    const unknownModes: string[] = [];
    for (const line of lines.slice(spreeAt + 1)) {
      const m = /^\+\s*((?:\{[^}]+\})+)\s*—\s*(.+)$/.exec(line);
      if (!m) {
        rest.push(line);
        continue;
      }
      const parsed = parseSpellEffects(m[2]!, cardName, options);
      if (parsed.unknown.length > 0 || parsed.effects.length === 0) unknownModes.push(line);
      list.push({ label: line, cost: m[1]!, effects: parsed.effects, ...(parsed.targets.length > 0 ? { targets: parsed.targets } : {}) });
    }
    if (list.length > 0) {
      const result: SpellEffects = rest.length > 0 ? parseSpellEffects(rest.join("\n"), cardName, options) : { targets: [], effects: [], unknown: [] };
      result.unknown.push(...unknownModes);
      result.modes = { min: 1, max: list.length, list };
      return result;
    }
  }
  // « Choose one or more — • Sell Contraband — Create a Treasure token. … • … »
  // Akroma's Will : « Choose one. If you control a commander as you cast this spell, you may choose both instead. • … »
  const modal = /^(.*?)\bchoose (one|two|three|four|five|one or more|one or both|any number|x)(?: that hasn't been chosen(?: this turn)?| at random)?(?: ?(?:—|-)|(\. if you control a commander as you cast (?:this spell|~), you may choose both instead\.)|(\. you may choose the same mode more than once\.))\s*(•.+)$/is.exec(
    joinModes(oracleText).replace(/\([^)]*\)/g, ""),
  );
  if (modal) {
    const before = modal[1]!.trim();
    const result = before ? parseSpellEffects(before, cardName, options) : { targets: [], effects: [], unknown: [] };
    const kind = modal[2]!.toLowerCase();
    const min = kind === "two" ? 2 : kind === "three" ? 3 : kind === "four" ? 4 : kind === "five" ? 5 : kind === "any number" ? 0 : 1;
    const list: { label: string; effects: Effect[]; targets?: TargetSpec[] }[] = [];
    const bullets = modal[5]!.split("•").map((b) => b.trim()).filter(Boolean);
    for (const bullet of bullets) {
      const named = /^([^—.]+?) — (.+)$/s.exec(bullet);
      const parsed = parseSpellEffects(named ? named[2]! : bullet, cardName, options);
      if (parsed.unknown.length > 0 || parsed.effects.length === 0) result.unknown.push(bullet);
      // Le libellé s'arrête à la fin de la ligne : les lignes de mots-clés qui suivent (« Rebound ») n'en font pas partie.
      list.push({ label: bullet.split("\n")[0]!.trim(), effects: parsed.effects, ...(parsed.targets.length > 0 ? { targets: parsed.targets } : {}) });
    }
    // Doomsday Confluence : « Choose X. You may choose the same mode more than once. » : exactement X modes (X payé, `countX`).
    const max = kind === "x" ? 99 : kind === "one or more" || kind === "one or both" || kind === "any number" ? list.length : min;
    result.modes = { min: kind === "x" ? 0 : min, max, list, ...(kind === "x" ? { countX: true } : {}), ...(/\bchoose one at random\b/i.test(oracleText) ? { random: true } : {}), ...(modal[3] ? { maxWithCommander: list.length } : {}), ...(modal[4] ? { repeat: true } : {}), ...(/choose one that hasn't been chosen/i.test(oracleText) ? { exclusive: true } : {}), ...(/choose one that hasn't been chosen this turn/i.test(oracleText) ? { exclusiveThisTurn: true } : {}) };
    return result;
  }
  const result: SpellEffects = { targets: [], effects: [], unknown: [] };
  const target = (spec: TargetSpec) => result.targets.push(spec) - 1;
  /** L'hôte d'un jeton Rôle : « it / that creature » (la dernière cible de permanent, sinon la créature de l'événement ou la source), « [up to one] [another] target creature [you control] », « that creature » dans un « for each ». */
  const roleHost = (text: string): Extract<Effect, { type: "roleToken" }>["host"] | null => {
    const t = text.trim();
    let mm: RegExpExecArray | null;
    if (/^(?:it|that creature)$/i.test(t)) {
      const last = result.targets.at(-1);
      if (!last) return "it";
      return last.permanent && !last.graveyard && !last.spell && !last.player ? { target: result.targets.length - 1 } : null;
    }
    if ((mm = /^(up to one )?(other |another )?target (creature(?: you control| an opponent controls)?)$/i.exec(t))) {
      const filter = parsePermanentFilter(mm[3]!);
      if (!filter) return null;
      return { target: target({ label: permanentLabel(filter), permanent: filter, ...(mm[1] ? { upTo: true } : {}), ...(mm[2] ? { another: true } : {}) }) };
    }
    return null;
  };
  let roleH: ReturnType<typeof roleHost> = null;
  let mm2: RegExpExecArray | null = null;
  /** Le destinataire d'une prévention (« you », « creatures you control », « target creature », « this creature ») : `null` si non compris. Ne crée aucune cible. */
  const preventRecipient = (text: string): { to: PreventTo; spec?: TargetSpec } | null => {
    const t = text.trim();
    let mm: RegExpExecArray | null;
    if (/^you$/i.test(t)) return { to: { you: true } };
    if (/^you and planeswalkers you control$/i.test(t)) return { to: { you: true, planeswalkers: true } };
    if (/^players$/i.test(t)) return { to: { players: true } };
    if (/^(?:~|it)$/i.test(t)) return { to: { self: true } };
    // Maze of Ith : « that creature » : la dernière cible lue.
    if (/^that (?:creature|permanent)$/i.test(t) && result.targets.length > 0) return { to: { target: result.targets.length - 1 } };
    if ((mm = /^you and(?:\/or)? (.+? you control)$/i.exec(t)) && parsePermanentFilter(mm[1]!)) return { to: { you: true, creatures: parsePermanentFilter(mm[1]!)! } };
    if (/^(?:any target|target .+)$/i.test(t)) {
      const spec = damageTarget(t);
      return spec ? { to: { target: -1 }, spec } : null;
    }
    // « creatures », « creatures you control », « Spirits you control », « attacking creatures you control ».
    const filter = /^other /i.test(t) ? null : parsePermanentFilter(t);
    return filter && filter.types.length + (filter.subtype ? 1 : 0) + (filter.anySubtype?.length ?? 0) > 0 ? { to: { creatures: filter } } : null;
  };
  /** 609.7 : « a source of your choice », « a red source of your choice », « a black or red source… », « an artifact source… », « a creature of your choice ». */
  const chosenSource = chosenSourceOf;
  const preventSource = (text: string): { by: PreventBy; spec?: TargetSpec } | null => {
    const t = text.trim();
    let mm: RegExpExecArray | null;
    if (/^(?:~|it)$/i.test(t)) return { by: { self: true } };
    if (/^that (?:creature|permanent)$/i.test(t) && result.targets.length > 0) return { by: { target: result.targets.length - 1 } };
    if (/^target .+$/i.test(t)) {
      const spec = damageTarget(t);
      return spec ? { by: { target: -1 }, spec } : null;
    }
    if (/^creatures$/i.test(t)) return { by: { creatures: {} } };
    // Comeuppance : « by sources you don't control ».
    if (/^sources you don't control$/i.test(t)) return { by: { notYours: true } };
    const chosen = chosenSource(t);
    if (chosen) return { by: { chosen } };
    if ((mm = /^non-([A-Za-z]+) creatures$/i.exec(t))) return { by: { creatures: { notType: mm[1]!.charAt(0).toUpperCase() + mm[1]!.slice(1).toLowerCase() } } };
    if (/^creatures your opponents control$/i.test(t)) return { by: { creatures: { opponents: true } } };
    const filter = parsePermanentFilter(t);
    return filter && filter.types.includes("creature") ? { by: { creatures: { filter } } } : null;
  };
  const parsePrevention = (what: string, nextWord: string | undefined, kind: string | undefined, tailRaw: string): Extract<Effect, { type: "preventDamage" }> | null => {
    const tail = tailRaw.replace(/\bthis turn\b/gi, "").replace(/\s+/g, " ").trim();
    if (!/\bthis turn\b/i.test(tailRaw)) return null;
    const next = /^the next/i.test(what) ? amount(nextWord ?? "") : undefined;
    if (/^the next/i.test(what) && typeof next !== "number" && next !== "X") return null;
    let to: ReturnType<typeof preventRecipient> | undefined;
    let by: ReturnType<typeof preventSource> | undefined;
    let both = false;
    let mm: RegExpExecArray | null;
    if ((mm = /^to and dealt by (.+)$/i.exec(tail))) {
      // Maze of Ith, Soratami Cloud Chariot : « to and dealt by target creature » : deux préventions (la cible reçoit ou inflige).
      to = preventRecipient(mm[1]!);
      by = preventSource(mm[1]!);
      both = true;
      if (!to || !by) return null;
    } else if ((mm = /^(?:to (.+?))?(?: ?by (.+))?$/i.exec(tail)) && (mm[1] || mm[2] || tail === "")) {
      if (mm[1]) to = preventRecipient(mm[1]);
      if (mm[2]) by = preventSource(mm[2]);
      if ((mm[1] && !to) || (mm[2] && !by)) return null;
    } else return null;
    // « the next N » sans destinataire : sans sens (la prévention s'épuiserait sur n'importe quelle blessure).
    const spec = to?.spec ?? by?.spec;
    const eff: Extract<Effect, { type: "preventDamage" }> = {
      type: "preventDamage",
      ...(/^combat/i.test(kind ?? "") ? { combat: true } : {}),
      ...(/^noncombat/i.test(kind ?? "") ? { noncombat: true } : {}),
      ...(typeof next === "number" || next === "X" ? { next } : {}),
      ...(both ? { both: true } : {}),
      ...(to ? { to: to.to } : {}),
      ...(by ? { by: by.by } : {}),
    };
    if (spec) {
      const idx = target(spec);
      if (eff.to?.target === -1) eff.to = { ...eff.to, target: idx };
      if (eff.by?.target === -1) eff.by = { ...eff.by, target: idx };
    }
    return eff;
  };
  /** « Prevent all combat damage target creature would deal this turn » (Restrain : « that would be dealt by target attacking creature » passe par `parsePrevention`). */
  const parsePreventionByTarget = (specText: string, kind: string | undefined): Extract<Effect, { type: "preventDamage" }> | null => {
    const src = preventSource(specText);
    if (!src?.spec) return null;
    const idx = target(src.spec);
    return { type: "preventDamage", ...(/^combat/i.test(kind ?? "") ? { combat: true } : {}), ...(/^noncombat/i.test(kind ?? "") ? { noncombat: true } : {}), by: { target: idx } };
  };
  /** Le destinataire d'un morceau de « deals N damage to … and N damage to … » ; `null` si un morceau n'est pas compris. */
  type DamageRecipient = { spec?: TargetSpec; you?: boolean; controllerOfPrev?: boolean };
  const damageRecipient = (text: string, second: boolean): DamageRecipient | null => {
    const t = text.trim();
    if (/^you$/i.test(t)) return { you: true };
    if (second && /^(?:that|its) (?:creature|permanent|land|spell|planeswalker|artifact)'s controller$/i.test(t)) return { controllerOfPrev: true };
    const up = /^up to one (target .+)$/i.exec(t);
    const other = /^any other target$/i.test(t);
    const spec = damageTarget(other ? "any target" : up ? up[1]! : t);
    return spec ? { spec: { ...spec, ...(up ? { upTo: true } : {}), ...(other || second ? { distinct: true } : {}) } } : null;
  };
  const damageRecipients = (a: string, b: string): [DamageRecipient, DamageRecipient] | null => {
    const first = damageRecipient(a, false);
    const second = damageRecipient(b, true);
    if (!first || !second || first.you || (second.controllerOfPrev && !first.spec)) return null;
    // Les deux cibles « any target » / « any other target » doivent être distinctes (115.3) : la première l'est aussi.
    if (first.spec && second.spec && /any other target/i.test(b)) first.spec.distinct = true;
    return [first, second];
  };
  /** « each of up to three target creatures » / « each of two targets » : le filtre commun et le nombre de cibles. */
  const eachOfTargets = (word: string, rest: string): { spec: TargetSpec; count: number } | null => {
    const count = typeof amount(word) === "number" ? (amount(word) as number) : 0;
    if (count < 1 || count > 5) return null;
    const spec = /^targets$/i.test(rest) ? damageTarget("any target") : damageTarget(rest.replace(/^target (.+?)s?$/i, "target $1"));
    return spec ? { spec, count } : null;
  };
  // « divided as you choose among any number of target creatures » (X ou N blessures), « among one, two, or three targets » (N = le maximum de cibles).
  const dividedTargets = (total: Amount, what: string): { spec: TargetSpec; slots: number; anyNumber: boolean } | null => {
    const plural = (t: string) => t.replace(/\b(creature|planeswalker|player|artifact|enchantment|permanent|battle|opponent)s\b/g, "$1");
    const spec = (rest: string) => (/^targets$/i.test(rest) ? damageTarget("any target") : /^target /i.test(rest) ? damageTarget(plural(rest).replace(/ and\/or /g, " or ")) : null);
    let m: RegExpExecArray | null;
    if ((m = /^any number of (targets|target .+)$/i.exec(what))) {
      const sp = spec(m[1]!);
      return sp ? { spec: sp, slots: 1, anyNumber: true } : null;
    }
    // Blaster Hulk : « 8 damage divided as you choose among up to eight targets ».
    if ((m = new RegExp(`^up to ${NUM} (targets|target .+)$`, "i").exec(what))) {
      const max = amount(m[1]!);
      const sp = spec(m[2]!);
      return sp && typeof max === "number" && max === total && max >= 1 && max <= 10 ? { spec: { ...sp, upTo: true, repeatable: true }, slots: max, anyNumber: false } : null;
    }
    if ((m = new RegExp(`^(?:${NUM}, )*${NUM},? or ${NUM} (targets|target .+)$`, "i").exec(what))) {
      const words = what.split(/ (?:targets|target )/i)[0]!.split(/,? or |, /);
      const max = amount(words.at(-1)!);
      const sp = spec(m.at(-1)!);
      return sp && typeof max === "number" && max === total && max >= 2 && max <= 5 ? { spec: sp, slots: max, anyNumber: false } : null;
    }
    return null;
  };
  // Texte de rappel entre parenthèses, nom de la carte remplacé par « ~ ».
  // Nom complet, faces d'une carte double, et nom court d'un légendaire (« Vito » pour « Vito, Thorn of the Dusk Rose »).
  // « When you cast this spell, … » (Ancestral Communion) : une capacité déclenchée du sort, lue par triggers.ts.
  // Tempête (702.40) : « Storm » est la capacité déclenchée du sort, lue par triggers.ts.
  const isCastTrigger = (line: string) =>
    /^storm$/i.test(line.trim()) ||
    /^When you cast ~[ ,]/i.test(line.trim()) && parsePermanentAbilities(line.trim(), cardName).triggers.some((t) => t.condition.on === "cast" && t.condition.self);
  const text = selfToTilde(oracleText, cardName)
    .split("\n")
    .filter((line) => !isCastTrigger(line))
    .join("\n");
  const sentences = text
    .split("\n")
    .flatMap((line) => splitSentencesOutsideQuotes(line))
    // « Scry 2, then draw two cards. »
    // La fusion (« exile them, then meld them into … ») reste une seule phrase.
    // « exile ~, then return her to the battlefield transformed under her owner's control » (Liliana, Heretical Healer) : une seule action.
    .flatMap((s) => (/then meld them into|, then sacrifices the rest\.?$|^put any number of cards from your hand on the bottom of your library, then draw that many cards plus \w+\.?$|^(?:.*, )?exile (?:~|her|him), then return (?:her|him) to the battlefield transformed under (?:her|his|its) owner's control\.?$/i.test(s) ? [s] : villainSplit(s) ?? s.split(/,\s*then\s+/i)))
    // Thaumatic Compass : « Untap target attacking creature an opponent controls and remove it from combat. » : deux phrases sur la même cible.
    .flatMap((s) => {
      const u = /^(untap target .+?) and (remove it from combat\.?)$/i.exec(s);
      return u ? [u[1]!, u[2]!.charAt(0).toUpperCase() + u[2]!.slice(1)] : [s];
    })
    // Lightning Runner : « untap all creatures you control, and after this phase, there is an additional combat phase » : deux phrases.
    .flatMap((s) => s.split(/, and (?=after this phase, there is )/i).map((p, i) => (i > 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p)))
    // Hercules : « put a +1/+1 counter on him. He gains indestructible until end of turn. » : « him » et « he » sont la source.
    // « He gains … » ne vise la source que juste après une phrase sur « him / her » (seule, la phrase reste inconnue).
    .map((s, i, all) => {
      const fixed = s.replace(/^(put .+? counters? on) (?:him|her)(\.?)$/i, "$1 ~$2");
      const afterHim = i > 0 && /^put .+? counters? on (?:him|her)\.?$/i.test(all[i - 1]!);
      return afterHim ? fixed.replace(/^(?:he|she) (gains|gets|has|can) /i, "~ $1 ") : fixed;
    })
    .map((s) => s.trim())
    .filter(Boolean);

  // La cible précédente d'un « it fights … » : la dernière cible de créature.
  const lastFightable = () => result.targets.length - 1;
  let wheel: "event" | "all" | null = null;
  let revealing: Extract<Effect, { type: "shuffleIntoLibrary" }> | null = null;
  let approach = false;
  let keepOne = false;
  let keepAll = false;
  // Torment of Hailfire : la phrase « Repeat the following process X times » s'applique à la suivante.
  let repeatProcessX = false;
  // Les phrases qui complètent un effet déjà lu (Living Death, Cavalier of Thorns, Tyrant of Discord).
  const followUps: RegExp[] = [];
  let pendingIf: { from: number; cond: NonNullable<Effect["ifControls"]> } | null = null;
  let pendingGraveyard: { from: number; cond: NonNullable<Effect["ifGraveyard"]> } | null = null;
  let pendingMainPhase: number | null = null;
  let pendingDesignation: { from: number; cond: NonNullable<Effect["ifDesignation"]> } | null = null;
  let pendingKicked: number | null = null;
  let pendingKickedWith: { with?: string; times?: number } = {};
  // Cadeau (702.174) : « If the gift was promised, … » (`not` : « If the gift wasn't promised, … »).
  let pendingGift: { from: number; not: boolean } | null = null;
  // « If you do, … » après « you may pay … {E} ».
  let pendingPaid: number | null = null;
  let pendingFromHand: number | null = null;
  let pendingCastAlt: { from: number; kind: "dash" | "blitz" | "spectacle" | "surge" | "prowl" | "emerge" } | null = null;
  let pendingFlip: { from: number; result: "win" | "lose" } | null = null;
  // 615.5 : la suite d'une prévention (« If damage is prevented this way, ~ deals that much damage to any target ») : les effets lus à partir de `from` passent dans `prevention.then`.
  let pendingPrevented: { from: number; prevention: Extract<Effect, { type: "preventDamage" }>; from_?: ChosenSource } | null = null;
  let pendingClash: { from: number; result: "win" | "lose" } | null = null;
  let pendingVote: { from: number; option: string; tie: boolean } | null = null;
  let pendingMostLife = false;
  // Hunted by The Family : les cibles de « Choose up to four target creatures … » (« For each of them, … »).
  let chosenGroup: number[] = [];
  // Dilemme du conseil : « … for each sprout vote » : les quantités lues sont multipliées par le nombre de votes.
  let pendingPerVote: { from: number; option: string; sentence: string } | null = null;
  // Table de dé : la ligne en cours s'applique à toutes les phrases suivantes jusqu'à la ligne suivante.
  let rollRow: { from: number; min: number; max: number } | null = null;
  let pendingNoCounters: { from: number; kind: string } | null = null;
  let pendingSelfCounters: { from: number; kind: string; atLeast: number } | null = null;
  let pendingXAtLeast: { from: number; n: number } | null = null;
  let pendingTargetIs: { from: number; cond: NonNullable<Effect["ifTargetIs"]> } | null = null;
  // « If a land card was milled this way, … » : les cartes déplacées par un effet précédent.
  let pendingThisWay: { from: number; way: ThisWay } | null = null;
  const flushIf = () => {
    if (pendingPrevented) {
      const moved = result.effects.splice(pendingPrevented.from);
      if (moved.length > 0) {
        pendingPrevented.prevention.then = [...(pendingPrevented.prevention.then ?? []), ...moved];
        if (pendingPrevented.from_) pendingPrevented.prevention.thenFrom = pendingPrevented.from_;
      }
    }
    pendingPrevented = null;
    if (pendingThisWay) for (const e of result.effects.slice(pendingThisWay.from)) e.ifThisWay = pendingThisWay.way;
    pendingThisWay = null;
    if (pendingTargetIs) for (const e of result.effects.slice(pendingTargetIs.from)) e.ifTargetIs = pendingTargetIs.cond;
    pendingTargetIs = null;
    if (pendingIf) for (const e of result.effects.slice(pendingIf.from)) e.ifControls = pendingIf.cond;
    if (pendingGraveyard) for (const e of result.effects.slice(pendingGraveyard.from)) e.ifGraveyard = pendingGraveyard.cond;
    pendingGraveyard = null;
    if (pendingMainPhase !== null) for (const e of result.effects.slice(pendingMainPhase)) e.ifMainPhase = true;
    if (pendingNoCounters) for (const e of result.effects.slice(pendingNoCounters.from)) e.ifSelfNoCounters = pendingNoCounters.kind;
    pendingNoCounters = null;
    if (pendingSelfCounters) for (const e of result.effects.slice(pendingSelfCounters.from)) e.ifSelfCounters = { kind: pendingSelfCounters.kind, atLeast: pendingSelfCounters.atLeast };
    pendingSelfCounters = null;
    if (pendingXAtLeast) for (const e of result.effects.slice(pendingXAtLeast.from)) e.ifXAtLeast = pendingXAtLeast.n;
    pendingXAtLeast = null;
    pendingIf = null;
    pendingMainPhase = null;
    if (pendingDesignation) for (const e of result.effects.slice(pendingDesignation.from)) e.ifDesignation = pendingDesignation.cond;
    pendingDesignation = null;
    if (pendingKicked !== null)
      for (const e of result.effects.slice(pendingKicked)) {
        e.ifKicked = true;
        if (pendingKickedWith.with) e.ifKickedWith = pendingKickedWith.with;
        if (pendingKickedWith.times) e.ifKickedTimes = pendingKickedWith.times;
      }
    pendingKicked = null;
    pendingKickedWith = {};
    if (pendingGift) for (const e of result.effects.slice(pendingGift.from)) e[pendingGift.not ? "ifNotGift" : "ifGift"] = true;
    pendingGift = null;
    if (pendingPaid !== null) for (const e of result.effects.slice(pendingPaid)) e.ifPaid = true;
    pendingPaid = null;
    if (pendingFromHand !== null) for (const e of result.effects.slice(pendingFromHand)) e.ifCastFromHand = true;
    pendingFromHand = null;
    if (pendingCastAlt) for (const e of result.effects.slice(pendingCastAlt.from)) e.ifCastAlt = pendingCastAlt.kind;
    pendingCastAlt = null;
    if (pendingFlip) for (const e of result.effects.slice(pendingFlip.from)) e.ifFlip = pendingFlip.result;
    pendingFlip = null;
    if (pendingClash) for (const e of result.effects.slice(pendingClash.from)) e.ifClash = pendingClash.result;
    pendingClash = null;
    if (pendingVote) for (const e of result.effects.slice(pendingVote.from)) e.ifVote = { option: pendingVote.option, ...(pendingVote.tie ? { tie: true } : {}) };
    pendingVote = null;
    if (pendingPerVote) {
      const added = result.effects.slice(pendingPerVote.from);
      const q = { votes: pendingPerVote.option };
      const scale = (n: unknown) => (typeof n === "number" && n > 0 ? { q, times: n } : null);
      const ok =
        added.length > 0 &&
        added.every((e) => {
          if ((e.type === "draw" || e.type === "token" || e.type === "namedToken" || e.type === "investigate" || e.type === "mill") && scale(e.count)) return (e.count = scale(e.count)!), true;
          if ((e.type === "life" || e.type === "damageEach") && scale(e.amount)) return (e.amount = scale(e.amount)!), true;
          if (e.type === "counterSelf" && e.times === undefined) return (e.times = { q }), true;
          return false;
        });
      if (!ok) {
        // Une phrase intérieure non reconnue est déjà signalée.
        if (added.length > 0) result.effects.splice(pendingPerVote.from);
        if (!result.unknown.includes(pendingPerVote.sentence)) result.unknown.push(pendingPerVote.sentence);
      }
    }
    pendingPerVote = null;
    if (rollRow) for (const e of result.effects.slice(rollRow.from)) e.ifRoll = { min: rollRow.min, max: rollRow.max };
  };
  // Début des effets de la phrase courante et de la précédente (« If ~ was kicked, … instead » remplace la phrase d'avant).
  let sentenceStart = 0;
  let previousStart = 0;
  let beforePreviousStart = 0;
  // Phrase non reconnue : elle est relue découpée en propositions (effects-clauses.ts), à la suite et dans le même contexte
  // (cibles, condition de tête portée par toutes les propositions). Si l'une n'est pas lue, l'état d'avant la phrase est rétabli
  // et la phrase entière reste « non reconnue » : jamais d'effet ni de cible partiels. L'état est copié, car une proposition peut
  // compléter un effet déjà lu (« untap it » après « gain control of target creature »).
  type Snapshot = { index: number; sentence: string; effects: Effect[]; targets: TargetSpec[]; unknown: number; followUps: RegExp[] };
  const snapshot = (index: number, sentence: string): Snapshot => ({
    index,
    sentence,
    effects: structuredClone(result.effects),
    targets: structuredClone(result.targets),
    unknown: result.unknown.length,
    followUps: [...followUps],
  });
  /** Indices des premières cibles de « one or two target … » (rendues obligatoires à la fin de la lecture). */
  const oneOrTwo: number[] = [];
  const restore = (snap: Snapshot) => {
    result.effects.splice(0, result.effects.length, ...structuredClone(snap.effects));
    result.targets.splice(0, result.targets.length, ...structuredClone(snap.targets));
    followUps.splice(0, followUps.length, ...snap.followUps);
    result.unknown.length = snap.unknown;
    pendingIf = pendingGraveyard = pendingTargetIs = pendingNoCounters = pendingSelfCounters = pendingXAtLeast = pendingCastAlt = pendingFlip = pendingClash = pendingVote = pendingPerVote = pendingThisWay = null;
    pendingPrevented = null;
    pendingMainPhase = pendingKicked = pendingDesignation = pendingGift = pendingPaid = pendingFromHand = null;
    pendingKickedWith = {};
  };
  let current: Snapshot | null = null;
  let group: (Snapshot & { end: number }) | null = null;
  // Quantité en facteur (effects-quantities.ts) : une phrase relue sans sa quantité, hors contexte (même carte, contexte neuf).
  // `readAfterOther` : la phrase n'est pas la première du texte.
  let readAfterOther = false;
  const readAlone = (inner: string) => {
    const read = parseSpellEffects(`${inner.charAt(0).toUpperCase()}${inner.slice(1)}.`, cardName);
    const extra = Object.keys(read).filter((k) => !["targets", "effects", "unknown"].includes(k));
    if (read.unknown.length > 0 || read.effects.length === 0 || extra.length > 0) return null;
    // Seulement si la carte n'a pas encore de cible (numéros des cibles, pronoms « it », « that creature »).
    if (result.targets.length > 0) return null;
    // Après une autre phrase, un pronom renvoie à ce qu'elle a désigné (« Destroy all creatures target player controls. For each
    // creature that died this way, that player creates … ») : relue seule, la phrase le lirait autrement.
    // « then it deals X damage » (Rolling Hamsphere) garde sa lecture : les blessures viennent de la source de la capacité.
    if (readAfterOther && /\b(?:that player|that creature|that card|those|they|them|their|its controller|its owner|it)\b/i.test(inner.replace(/^it deals\b/i, ""))) return null;
    return { effects: read.effects, targets: read.targets };
  };
  for (let index = 0; ; index++) {
    if (group && index > group.end) {
      // Fin d'un découpage : gardé seulement si toutes les propositions ont été lues.
      if (result.unknown.length > group.unknown) {
        restore(group);
        result.unknown.push(group.sentence);
      }
      group = null;
    } else if (!group && current && result.unknown.length > current.unknown && result.unknown.at(-1) === current.sentence) {
      // Quantité en facteur, sur la phrase entière : un motif plus général a pu la refuser avant le dernier recours.
      readAfterOther = current.index > 0;
      const factored = result.targets.length === current.targets.length ? parseFactoredSentence(current.sentence, readAlone) : null;
      if (factored) {
        restore(current);
        result.targets.push(...factored.targets);
        result.effects.push(...factored.effects);
      } else {
        // Synonymes (effects-synonyms.ts) : la phrase est réécrite sous la forme que les motifs lisent, puis éventuellement découpée.
        const rewritten = rewriteSentence(current.sentence);
        const pieces = rewritten ? (splitSentence(rewritten) ?? [rewritten]) : splitSentence(current.sentence);
        if (pieces) {
          restore(current);
          // « one or two target … » (115.1) : lu « up to two », mais la première cible est obligatoire.
          if (/\bone or two target\b/i.test(current.sentence)) oneOrTwo.push(result.targets.length);
          sentences.splice(current.index + 1, 0, ...pieces);
          group = { ...current, index: current.index + 1, end: current.index + pieces.length };
        }
      }
    }
    current = null;
    if (index >= sentences.length) break;
    const sentence = sentences[index]!;
    // Dans un découpage, la condition de tête (« If you control a Wizard, … ») porte sur toutes les propositions : pas de clôture entre elles.
    if (!group) {
      flushIf();
      beforePreviousStart = previousStart;
      previousStart = sentenceStart;
      sentenceStart = result.effects.length;
      current = snapshot(index, sentence);
    }
    // Mot de capacité (« Ferocious — », « Raid — ») : retiré comme pour les permanents (`stripAbilityWord`), la condition qui suit est lue normalement.
    let s = stripAbilityWord(sentence.replace(/\.$/, ""));
    // Jolrael : « Until end of turn, creatures you control have base power and toughness X/X, where X is … » : l'ordre habituel.
    {
      const jm = /^until end of turn, ((?:target )?[a-z ]+?) (have|has) base power and toughness (\d+|X)\/(\d+|X)(, where X is .+)?$/i.exec(s);
      if (jm) s = `${jm[1]!} ${jm[2]!} base power and toughness ${jm[3]!}/${jm[4]!} until end of turn${jm[5] ?? ""}`;
    }
    // Lisette, Dean of the Root : « put a +1/+1 counter on each creature you control and those creatures gain trample until end of turn » : deux effets
    // sur le même groupe (fixé à la résolution, 611.2c).
    {
      const lm = /^((?:if you do, )?put an? (?:\+1\/\+1|[a-z]+) counter on each (.+?)) and (?:those creatures|they) gain ([a-z ,]+?) until end of turn$/i.exec(s);
      if (lm && /creatures?/i.test(lm[2]!)) {
        const kw = lm[3]!;
        const group = lm[2]!.replace(/^creature\b/i, "creatures");
        const sub = parseSpellEffects(`${lm[1]!.replace(/^if you do, /i, "")}. ${group.charAt(0).toUpperCase()}${group.slice(1)} gain ${kw} until end of turn.`, cardName);
        if (sub.unknown.length === 0 && sub.targets.length === 0 && sub.effects.length === 2) {
          const ifPaid = /^if you do, /i.test(lm[1]!) && result.effects.some((e) => e.type === "payEnergy");
          for (const e of sub.effects) result.effects.push(ifPaid ? { ...e, ifPaid: true } : e);
          continue;
        }
      }
    }
    // Entrapment Maneuver : « Target player sacrifices an attacking creature of their choice. You create X 1/1 white Soldier creature tokens, where X is that creature's toughness. »
    {
      const em = /^(?:you )?create X (.+? tokens?), where X is that creature's (power|toughness)$/i.exec(s);
      const prevSac = result.effects.at(-1);
      if (em && prevSac?.type === "sacrificeMany" && prevSac.count === 1 && parseToken(em[1]!)) {
        result.effects.push({ type: "token", count: { q: { sacrificed: em[2]!.toLowerCase() as "power" | "toughness" } }, token: parseToken(em[1]!)!, tapped: false });
        continue;
      }
    }
    // Aradesh, the Founder : « If that creature's power is 4 or greater, draw a card. » (la créature de l'événement, sans cible).
    {
      const ep = /^if that creature's power is (\d+) or greater, (.+)$/i.exec(s);
      if (ep && result.targets.length === 0) {
        const sub = parseSpellEffects(`${ep[2]!.charAt(0).toUpperCase()}${ep[2]!.slice(1)}.`, cardName);
        if (sub.unknown.length === 0 && sub.targets.length === 0 && sub.effects.length > 0) {
          for (const e of sub.effects) result.effects.push({ ...e, ifEventPower: parseInt(ep[1]!, 10) });
          continue;
        }
      }
    }
    // Lukka, Wayward Bonder : « If a creature card was discarded this way, draw two cards instead. »
    const lukka = new RegExp(`^if an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker|nonland) card was discarded this way, draw ${NUM} cards instead$`, "i").exec(s);
    if (lukka && result.effects.at(-1)?.type === "discardChoose" && (result.effects.at(-1) as Extract<Effect, { type: "discardChoose" }>).thenDraw) {
      (result.effects.at(-1) as Extract<Effect, { type: "discardChoose" }>).thenDrawIfType = { type: lukka[1]!.toLowerCase(), count: amount(lukka[2]!) as number };
      continue;
    }
    // Lightning Runner : « If you pay, untap …, and after this phase, there is an additional combat phase » : la seconde moitié dépend aussi du paiement.
    if (/^after this phase, there is /i.test(s) && result.effects.at(-1)?.ifPaid && !group) pendingPaid = result.effects.length;
    // The Flood of Mars : « If it's a creature, it becomes a copy of this creature. If it's a land, it becomes an Island in addition to its other types. »
    if (/^if it's a creature, it becomes a copy of ~$/i.test(s) && result.targets.at(-1)?.permanent && /^if it's a land, it becomes an? ([A-Z][a-z]+) in addition to its other types\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      const sub = /^if it's a land, it becomes an? ([A-Z][a-z]+) in addition/i.exec(sentences[sentences.indexOf(sentence) + 1]!.trim())![1]!;
      result.effects.push({ type: "copySelfOrLandType", target: result.targets.length - 1, landSubtype: sub });
      followUps.push(/^if it's a land, it becomes an? [a-z]+ in addition to its other types$/i);
      continue;
    }
    // Choix scélérat (701.55) : « Each opponent faces a villainous choice — A, or B. » Chaque option est lue seule ; ses effets portent `villain`.
    {
      // « Each opponent faces a villainous choice — Each artifact creature … » : pas un mot de capacité (retiré à tort par `stripAbilityWord`).
      const v = /^(?:then )?(.*?)\s*\bfaces? a villainous choice — (.+)$/i.exec(/\bvillainous choice — /i.test(s) ? s : sentence.replace(/\.$/, ""));
      const facing = v ? villainFacing(v[1]!) : null;
      if (v && facing) {
        const options = villainOptions(v[2]!, cardName);
        if (options) {
          const index = result.effects.length;
          const f: VillainFacing = facing === "previousOwner" ? { ownerOf: result.targets.length - 1 } : facing === "target" ? { target: target(playerTarget(v[1]!.replace(/^then /i, "")) as TargetSpec) } : facing === "mostLife" ? (pendingMostLife ? "mostLife" : "event") : facing;
          if (facing !== "previousOwner" || result.targets.length > 0) {
            pendingMostLife = false;
            result.effects.push({ type: "villainousChoice", facing: f, labels: [options[0].text, options[1].text] });
            for (const [k, o] of options.entries())
              for (const e of o.effects) {
                const w = e as { who?: unknown };
                if (w.who === "event") w.who = { villain: index, option: k };
                else e.villain = { index, option: k };
                result.effects.push(e);
              }
            continue;
          }
        }
      }
      const mx = new RegExp(`^(?:that player|they) exiles? the top ${NUM} cards of their library$`, "i").exec(s);
      if (mx && typeof amount(mx[1]!) === "number") {
        result.effects.push({ type: "exileTop", who: "event", count: amount(mx[1]!) as number });
        continue;
      }
      if (/^gain control of a creature of your choice that player controls until end of turn$/i.test(s.replace(/^you /i, ""))) {
        result.effects.push({ type: "takeControlChosen", who: "event" });
        continue;
      }
      if (/^if you gain control of a creature this way, tap it, and it's attacking that player$/i.test(s) && result.effects.at(-1)?.type === "takeControlChosen") {
        (result.effects.at(-1) as Extract<Effect, { type: "takeControlChosen" }>).attacking = true;
        continue;
      }
      if (/^(?:they|that player) shuffles? another creature they own into their library$/i.test(s)) {
        result.effects.push({ type: "shuffleOwnCreature", who: "event" });
        continue;
      }
      let mf: RegExpExecArray | null;
      // Face cachée (708) : Missy, The Cyber-Controller, Cybership, Death in Heaven, Cyber Conversion.
      if ((mf = /^return it to the battlefield under your control face down( and tapped)?$/i.exec(s))) {
        result.effects.push({ type: "faceDownBattlefield", from: "event", ...(mf[1] ? { tapped: true } : {}) });
        continue;
      }
      if (/^put all creature cards milled this way onto the battlefield face down under your control$/i.test(s) && result.effects.at(-1)?.type === "mill") {
        result.effects.push({ type: "faceDownBattlefield", from: "milledThisWay" });
        continue;
      }
      if (/^put all creature cards exiled with (?:~|this (?:enchantment|saga|artifact|creature)) onto the battlefield face down under your control$/i.test(s)) {
        result.effects.push({ type: "faceDownBattlefield", from: "exiledWith" });
        continue;
      }
      if ((mf = new RegExp(`^put the top ${NUM} cards? of that player's library onto the battlefield face down under your control$`, "i").exec(s)) && typeof amount(mf[1]!) === "number") {
        result.effects.push({ type: "faceDownBattlefield", from: { top: amount(mf[1]!) as number } });
        continue;
      }
      if (/^turn target creature face down$/i.test(s)) {
        result.effects.push({ type: "turnFaceDown", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }) });
        continue;
      }
      // « It's a 2/2 Cyberman artifact creature. » / « They're 2/2 Cyberman artifact creatures. » après une mise face cachée.
      {
        const last = result.effects.at(-1);
        const fd = /^(?:it's an?|they're) (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)(artifact )?creatures?$/.exec(s.charAt(0).toLowerCase() + s.slice(1));
        if (fd && (last?.type === "faceDownBattlefield" || last?.type === "turnFaceDown")) {
          last.as = { types: fd[4] ? ["Artifact"] : [], subtypes: fd[3]!.trim().split(/\s+/).filter(Boolean), power: parseInt(fd[1]!, 10), toughness: parseInt(fd[2]!, 10) };
          continue;
        }
      }
      // Death in Heaven : « Target player mills two cards, then exiles their graveyard » : le même joueur.
      if (/^exiles their graveyard$/i.test(s) && result.effects.at(-1)?.type === "mill") {
        result.effects.push({ type: "exileGraveyard", who: (result.effects.at(-1) as Extract<Effect, { type: "mill" }>).who });
        continue;
      }
      if (/^choose a creature card name$/i.test(s) && /^goad all creatures with a name chosen for (?:~|this enchantment|this saga)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
        result.effects.push({ type: "goadChosenName" });
        followUps.push(/^goad all creatures with a name chosen for (?:~|this enchantment|this saga)$/i);
        continue;
      }
      if (/^chaos ensues$/i.test(s)) {
        result.effects.push({ type: "chaosEnsues" });
        continue;
      }
      // The Master, Gallifrey's End : « choose an opponent with the most life among your opponents. That player faces a villainous choice … ».
      if (/^choose an opponent with the most life among your opponents$/i.test(s)) {
        pendingMostLife = true;
        continue;
      }
    }
    // Pile ou face (705) : « If you win the flip, … » / « If you lose the flip, … ».
    const flipIf = /^if you (win|lose) the flip, (.+)$/i.exec(s);
    if (flipIf && result.effects.some((e) => e.type === "flipCoin")) {
      pendingFlip = { from: result.effects.length, result: flipIf[1]!.toLowerCase() as "win" | "lose" };
      s = flipIf[2]!.charAt(0).toUpperCase() + flipIf[2]!.slice(1);
    }
    // Affrontement : « If you win, … » / « Otherwise, … » (l'affrontement précède dans le même texte).
    const clashIf = /^(?:if you win|(otherwise)), (.+)$/i.exec(s);
    if (clashIf && result.effects.some((e) => e.type === "clash")) {
      pendingClash = { from: result.effects.length, result: clashIf[1] ? "lose" : "win" };
      s = clashIf[2]!.charAt(0).toUpperCase() + clashIf[2]!.slice(1);
    }
    // Run for Your Life : « One or two target creatures each gain haste … They can't be blocked this turn except by creatures with haste » :
    // « They » reprend les cibles (créatures) de la phrase d'avant ; un bonus par cible.
    {
      const they = /^they (get [+-]\d+\/[+-]\d+.*|gain .+ until end of turn|can't be blocked this turn except by creatures with .+|can't block this turn)$/i.exec(s);
      const prevTargets = they && !group ? [...new Set(result.effects.slice(previousStart, sentenceStart).map((e) => (e as { target?: unknown }).target).filter((t): t is number => typeof t === "number"))] : [];
      if (they && prevTargets.length > 1 && prevTargets.every((t) => result.targets[t]?.permanent?.types.includes("creature"))) {
        const one = `Target creature ${they[1]!.replace(/^get /i, "gets ").replace(/^gain /i, "gains ")}`;
        const per = prevTargets.map((t) => parsePumpSentence(one, () => t, () => t));
        if (per.every((e) => e && e.length > 0)) {
          for (const e of per) result.effects.push(...e!);
          continue;
        }
      }
    }
    // 615.5 : suite d'une prévention lue à la phrase d'avant (« You gain life equal to the damage prevented this way », « For each 1 damage
    // prevented this way, put a +1/+1 counter on that creature », « If damage [from a red source] is prevented this way, ~ deals that much damage to … »).
    {
      const prevention = result.effects.at(-1)?.type === "preventDamage" && sentenceStart === result.effects.length ? (result.effects.at(-1) as Extract<Effect, { type: "preventDamage" }>) : null;
      let mm: RegExpExecArray | null;
      if (prevention && !group) {
        if (/^you gain life equal to the damage prevented this way$/i.test(s)) {
          pendingPrevented = { from: result.effects.length, prevention };
          s = "You gain that much life";
        } else if ((mm = /^for each 1 damage prevented this way, put an? (\S+) counter on that (?:creature|permanent)$/i.exec(s)) && prevention.to?.target !== undefined) {
          prevention.then = [...(prevention.then ?? []), { type: "counterTarget", target: prevention.to.target, kind: mm[1]!, count: 1, x: "event" }];
          continue;
        } else if ((mm = /^if damage from an? (creature|noncreature) source is prevented this way, ~ deals that much damage to (that creature|the source's controller)$/i.exec(s)) && (mm[1]!.toLowerCase() === "creature") === /^that creature$/i.test(mm[2]!)) {
          // Comeuppance : la source créature reçoit les blessures prévenues ; une autre source : son contrôleur.
          const prev = prevention.then?.find((e) => e.type === "reflectPrevented") as Extract<Effect, { type: "reflectPrevented" }> | undefined;
          const key = mm[1]!.toLowerCase() === "creature" ? "toCreature" : "toController";
          if (prev) prev[key] = true;
          else prevention.then = [...(prevention.then ?? []), { type: "reflectPrevented", [key]: true }];
          continue;
        } else if ((mm = /^if damage(?: from an? (.+?) source)? is prevented this way, (.+)$/i.exec(s))) {
          const from_ = mm[1] ? chosenSource(`a ${mm[1]} source of your choice`) : undefined;
          if (from_ !== null) {
            const body = mm[2]!;
            if (/^(?:~|this creature) deals that much damage to (?:that|the) source's controller$/i.test(body)) {
              prevention.then = [...(prevention.then ?? []), { type: "damage", target: "event", amount: "event" }];
              if (from_) prevention.thenFrom = from_;
              continue;
            }
            pendingPrevented = { from: result.effects.length, prevention, ...(from_ ? { from_ } : {}) };
            s = body.charAt(0).toUpperCase() + body.slice(1);
          }
        }
      }
    }
    // Vote : « If grace gets more votes, … », « If condemnation gets more votes or the vote is tied, … », « For each sprout vote, … ».
    if (result.effects.some((e) => e.type === "vote")) {
      const options = result.effects.flatMap((e) => (e.type === "vote" ? e.options : []));
      const voteIf = /^if (.+?) gets more votes( or the vote is tied)?, (.+)$/i.exec(s);
      const before = /^for each (.+?) vote, (.+)$/i.exec(s);
      const after = /^(.+) for each (.+?) vote$/i.exec(s);
      const each = before ? { option: before[1]!, inner: before[2]! } : after ? { option: after[2]!, inner: after[1]! } : null;
      if (voteIf && options.includes(voteIf[1]!.toLowerCase())) {
        pendingVote = { from: result.effects.length, option: voteIf[1]!.toLowerCase(), tie: !!voteIf[2] };
        s = voteIf[3]!.charAt(0).toUpperCase() + voteIf[3]!.slice(1);
      } else if (each) {
        const { option, inner } = each;
        if (options.includes(option.toLowerCase())) {
          pendingPerVote = { from: result.effects.length, option: option.toLowerCase(), sentence };
          s = inner.charAt(0).toUpperCase() + inner.slice(1);
        }
      }
    }
    // Table de dé (706.2) : « 1—9 | Effet. » (tiret long ou court).
    // « 15+ | … » (706.3a) : le résultat N ou plus.
    const row = /^(\d+)(?:\s*[—–-]\s*(\d+)|(\+))? \| (.+)$/.exec(s);
    if (row && result.effects.some((e) => e.type === "rollDie")) {
      rollRow = { from: result.effects.length, min: parseInt(row[1]!, 10), max: row[3] ? Number.MAX_SAFE_INTEGER : parseInt(row[2] ?? row[1]!, 10) };
      s = row[4]!;
    } else if (rollRow) rollRow.from = result.effects.length;
    if (HARMLESS.some((re) => re.test(sentence))) continue;
    // « This spell costs {1} less to cast for each creature on the battlefield » : appliqué en le lançant (selfCostReduction).
    {
      const k = parseStaticLine(sentence)?.kind;
      if (k === "selfCost" || k === "striveCost" || k === "selfFlash" || k === "castWhen") continue;
    }
    const followUp = followUps.findIndex((re) => re.test(s));
    if (followUp >= 0) {
      followUps.splice(followUp, 1);
      continue;
    }
    let m: RegExpExecArray | null;
    let dig: RegExpExecArray | null;
    let picked: ReturnType<typeof parseDigPicks>;
    {
      const at = sentences.indexOf(sentence);
      const next = (k: number) => (sentences[at + k] ?? "").replace(/\.$/, "");
      // Demonic Consultation : « Choose a card name. Exile the top six cards of your library, then reveal cards from the top of your library
      // until you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way. »
      if (
        /^choose a card name$/i.test(s) &&
        (m = new RegExp(`^exile the top ${NUM} cards of your library$`, "i").exec(next(1))) &&
        typeof amount(m[1]!) === "number" &&
        /^reveal cards from the top of your library until you reveal a card with the chosen name$/i.test(next(2)) &&
        /^put that card into your hand and exile all other cards revealed this way$/i.test(next(3))
      ) {
        result.effects.push({ type: "namedRevealUntil", exileFirst: amount(m[1]!) as number });
        followUps.push(new RegExp(`^${escapeRe(next(1))}$`, "i"), /^reveal cards from the top of your library until you reveal a card with the chosen name$/i, /^put that card into your hand and exile all other cards revealed this way$/i);
        continue;
      }
      // Tainted Pact : « Exile the top card of your library. You may put that card into your hand unless it has the same name as another card
      // exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first. »
      if (
        /^exile the top card of your library$/i.test(s) &&
        /^you may put that card into your hand unless it has the same name as another card exiled this way$/i.test(next(1)) &&
        /^repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first$/i.test(next(2))
      ) {
        result.effects.push({ type: "exileUntilKeepOrPair" });
        followUps.push(/^you may put that card into your hand unless it has the same name as another card exiled this way$/i, /^repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first$/i);
        continue;
      }
    }
    // Castle Garenbrig : « Spend this mana only to cast creature spells or activate abilities of creatures. »
    if ((m = /^spend this mana only to cast (creature|artifact|enchantment|instant|sorcery|planeswalker) spells or activate abilities of \1s$/i.exec(s)) && result.effects.at(-1)?.type === "mana") {
      (result.effects.at(-1) as Extract<Effect, { type: "mana" }>).restrict = { subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), abilities: true };
      continue;
    }
    // Elementalist's Palette : « Spend this mana only on costs that contain {X}. » (sort ou capacité dont le coût contient {X}).
    if (/^spend this mana only on costs that contain \{X\}$/i.test(s) && result.effects.at(-1)?.type === "manaPer") {
      (result.effects.at(-1) as Extract<Effect, { type: "manaPer" }>).xOnly = true;
      continue;
    }
    // Opal Palace : « If you spend this mana to cast your commander, it enters with a number of additional +1/+1 counters on it equal to
    // the number of times it's been cast from the command zone this game. » ; Study Hall : « When you spend this mana to cast your commander,
    // scry X, where X is the number of times it's been cast from the command zone this game. »
    if (result.effects.at(-1)?.type === "manaAny" || result.effects.at(-1)?.type === "manaRider") {
      const tail = "the number of times it's been cast from the command zone this game";
      if (new RegExp(`^if you spend this mana to cast your commander, it enters with a number of additional \\+1/\\+1 counters on it equal to ${tail}$`, "i").test(s)) {
        result.effects.push({ type: "manaRider", rider: "commanderCounters" });
        continue;
      }
      if (new RegExp(`^when you spend this mana to cast your commander, scry X, where X is ${tail}$`, "i").test(s)) {
        result.effects.push({ type: "manaRider", rider: "commanderScry" });
        continue;
      }
    }
    // Arena of Glory : « If any of that mana is spent on a creature spell, it gains haste until end of turn. »
    if (/^if any of that mana is spent on a creature spell, it gains haste until end of turn$/i.test(s) && result.effects.at(-1)?.type === "mana") {
      result.effects.push({ type: "manaRider", rider: "creatureHaste" });
      continue;
    }
    // Immortus : « Spend this mana only to cast noncreature spells. » (la mana de l'effet précédent).
    if ((m = /^spend this mana only to cast (?:an? )?(\w+) spells?$/i.exec(s))) {
      const last = result.effects.at(-1);
      if (last?.type === "manaPer" || last?.type === "manaCombo") {
        last.restrict = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
        continue;
      }
    }
    // Jeskai Ascendancy, Valley Floodcaller : « … get +1/+1 until end of turn. Untap those creatures. » / « Untap them. »
    if (/^untap (?:those creatures|them)$/i.test(s)) {
      const last = result.effects.at(-1);
      if (last?.type === "grantAll") {
        last.untap = true;
        continue;
      }
      // The Fifth Doctor : « put a +1/+1 counter on each creature you control that didn't attack or enter this turn. Untap those creatures. » (le même filtre, qui tient encore).
      if (last?.type === "counterAll" && last.player === undefined && !last.other) {
        result.effects.push({ type: "untapAll", filter: last.filter });
        continue;
      }
    }
    // « Target creature gets +3/+3 until end of turn. Untap that creature. » (Seedcradle Witch), « … Untap it. » : le même objet.
    if (/^untap (?:that creature|it)$/i.test(s)) {
      const last = result.effects.at(-1);
      if (last?.type === "pumpTarget") {
        result.effects.push({ type: "untapTarget", target: last.target });
        continue;
      }
      if (last?.type === "pumpSelf") {
        result.effects.push({ type: "untapSelf" });
        continue;
      }
    }
    // Engulfing Flames : « ~ deals X damage to target creature. It can't be regenerated this turn. » : la dernière cible.
    if (/^(?:it|that creature) can't be regenerated this turn$/i.test(s) && result.targets.at(-1)?.permanent) {
      result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [CANT_BE_REGENERATED] });
      continue;
    }
    // Mugging, Wrap in Flames : « ~ deals 2 damage to target creature. That creature can't block this turn. » / « Those creatures can't block this turn. » : les cibles de permanent déjà lues.
    if ((m = /^(it|that creature|they|those creatures) can't (attack|block|attack or block) this turn$/i.exec(s)) && result.targets.some((t) => t.permanent)) {
      const plural = /^(?:they|those)/i.test(m[1]!);
      const kws = /^attack or block$/i.test(m[2]!) ? [CANT_ATTACK, CANT_BLOCK] : /^attack$/i.test(m[2]!) ? [CANT_ATTACK] : [CANT_BLOCK];
      const idx = result.targets.map((t, i) => (t.permanent ? i : -1)).filter((i) => i >= 0);
      for (const i of plural ? idx : [idx.at(-1)!]) result.effects.push({ type: "pumpTarget", target: i, power: 0, toughness: 0, keywords: kws });
      continue;
    }
    // Frontier Warmonger : « those creatures gain menace until end of turn » en tête de l'effet : les créatures de l'événement (déclencheur « one or more creatures attack … »).
    if ((m = /^those creatures gain ([a-z ,]+?) until end of turn$/i.exec(s)) && result.effects.length === 0 && result.targets.length === 0 && keywordList(m[1]!).every((k) => KEYWORD_HELP[k])) {
      result.effects.push({ type: "pumpBatch", power: 0, toughness: 0, keywords: keywordList(m[1]!) });
      continue;
    }
    // Vrestin, Menoptra Leader : « put a +1/+1 counter on each of them » en tête de l'effet d'un déclencheur à lot (« you attack with one or more Insects »).
    if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each of them$`, "i").exec(s)) && result.effects.length === 0 && result.targets.length === 0 && typeof amount(m[1]!) === "number") {
      result.effects.push({ type: "counterBatch", kind: m[2]!.toLowerCase(), count: amount(m[1]!) as number });
      continue;
    }
    // « Creatures you control get +1/+0 until end of turn. They gain haste until end of turn. » : mots-clés ajoutés à l'effet précédent (mêmes objets, même durée).
    if ((m = /^(they|those creatures|it|that creature) (?:also )?gains? ([a-z ,]+?) until end of turn$/i.exec(s))) {
      const last = result.effects.at(-1);
      const plural = /^(?:they|those creatures)$/i.test(m[1]!);
      const kws = keywordList(m[2]!);
      // Run the Play : « Put a +1/+1 counter on each of up to X target creatures. Those creatures gain flying until end of turn. » (les mêmes cibles).
      if (last?.type === "counterTarget" && last.each && plural && kws.length > 0 && kws.every((k) => KEYWORD_HELP[k])) {
        result.effects.push({ type: "pumpTarget", target: last.target, power: 0, toughness: 0, keywords: kws, each: true });
        continue;
      }
      if (last && kws.length > 0 && kws.every((k) => KEYWORD_HELP[k]) && ((plural && last.type === "grantAll" && !last.untilNextTurn) || (!plural && (last.type === "pumpTarget" || last.type === "pumpSelf") && !("untilNextTurn" in last && last.untilNextTurn) && !("each" in last && last.each)))) {
        last.keywords = [...(last.keywords ?? []), ...kws];
        continue;
      }
    }
    // Métal (« Metalcraft — If you control three or more artifacts, … ») : la condition est lue juste après.
    s = s.replace(/^metalcraft — (?=if you control )/i, "");
    // Vote : « Will of the council — Starting with you, … », « Council's dilemma — … » (mots de capacité, sans effet de jeu).
    s = s.replace(/^(?:will of the council|council's dilemma) — (?=starting with you, )/i, "");
    // Conseil secret (Mob Verdict) : « Each player secretly votes for another player, then those votes are revealed. »
    s = s.replace(/^secret council — (?=each player secretly votes )/i, "");
    if (/^each player secretly votes for another player$/i.test(s)) {
      result.effects.push({ type: "vote", options: [], secret: true, forPlayer: true });
      continue;
    }
    // Vault 11 : « Each player secretly votes for up to one creature, then those votes are revealed. »
    if (/^each player secretly votes for up to one creature$/i.test(s)) {
      result.effects.push({ type: "vote", options: [], secret: true, forCreature: true });
      continue;
    }
    if (/^if no creature got votes, each player draws a card$/i.test(s) && result.effects.at(-1)?.type === "vote") {
      if (/^otherwise, destroy each creature with the most votes or tied for most votes\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
        result.effects.push({ type: "voteCreatureOutcome" });
        followUps.push(/^otherwise, destroy each creature with the most votes or tied for most votes$/i);
        continue;
      }
    }
    // Prisoner's Dilemma : « Each opponent secretly chooses silence or snitch, then the choices are revealed. »
    if ((m = /^each opponent secretly chooses ([a-z]+) or ([a-z]+)$/i.exec(s))) {
      result.effects.push({ type: "vote", options: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], secret: true, voters: "opponents" });
      continue;
    }
    if (/^(?:those votes|the choices) are revealed$/i.test(s) && result.effects.at(-1)?.type === "vote") continue;
    if ((m = /^for each vote an opponent received, ~ deals (\d+) damage to that player( and each creature that player controls)?$/i.exec(s)) && result.effects.some((e) => e.type === "vote")) {
      result.effects.push({ type: "voteDamage", perVote: { amount: parseInt(m[1]!, 10), creatures: !!m[2] } });
      continue;
    }
    if (/^for each vote you received, draw a card$/i.test(s) && result.effects.some((e) => e.type === "vote")) {
      result.effects.push({ type: "draw", who: "you", count: { q: { votes: "@you" } } });
      continue;
    }
    if ((m = /^if each opponent chose ([a-z]+), ~ deals (\d+) damage to each of them$/i.exec(s)) && result.effects.some((e) => e.type === "vote")) {
      const prev = result.effects.at(-1);
      if (prev?.type === "voteDamage") prev.unanimous = { ...(prev.unanimous ?? {}), [m[1]!.toLowerCase()]: parseInt(m[2]!, 10) };
      else result.effects.push({ type: "voteDamage", unanimous: { [m[1]!.toLowerCase()]: parseInt(m[2]!, 10) } });
      continue;
    }
    if ((m = /^otherwise, ~ deals (\d+) damage to each opponent who chose ([a-z]+)$/i.exec(s)) && result.effects.at(-1)?.type === "voteDamage") {
      (result.effects.at(-1) as Extract<Effect, { type: "voteDamage" }>).otherwise = { option: m[2]!.toLowerCase(), amount: parseInt(m[1]!, 10) };
      continue;
    }
    // Shuri : « draw a card if you control three or more artifacts » (« Then if you control … » : relu sans « Then » par le découpage en propositions).
    if ((m = /^(draw (?:a|an|one|two|three) cards?) if you control (\w+ or more .+)$/i.exec(s))) s = `If you control ${m[2]!}, ${m[1]!}`;
    // The One Ring : « you gain protection from everything until your next turn » (même effet que la forme « Until your next turn, … »).
    if ((m = /^(you gain protection from everything) until your next turn$/i.exec(s))) s = `Until your next turn, ${m[1]!}`;
    // Gideon, Battle-Forged : « Until your next turn, target creature gains indestructible. » : l'ordre habituel.
    if ((m = /^until (end of turn|your next turn), ((?:another |up to one )?target [a-z ]+?) gains ([a-z ]+?)$/i.exec(s)) && keywordList(m[3]!).every((k) => KEYWORD_HELP[k])) s = `${m[2]!} gains ${m[3]!} until ${m[1]!}`;
    // Storm : « until end of turn, another target attacking creature gains flying and gets +X/+0 » : l'ordre habituel.
    if ((m = /^until end of turn, ((?:another |up to one )?target .+?) gains ([a-z ]+?) and gets ([+-]\w+\/[+-]\w+)(, where X is .+)?$/i.exec(s))) {
      s = `${m[1]!} gets ${m[3]!} and gains ${m[2]!} until end of turn${m[4] ?? ""}`;
    }
    // Berserk : « Target creature gains trample and gets +X/+0 until end of turn, where X is its power. » (X lu à la résolution).
    if ((m = /^target (.+?) gains ([a-z ]+?) and gets \+X\/\+(0|X) until end of turn, where X is its power$/i.exec(s)) && parsePermanentFilter(m[1]!) && keywordList(m[2]!).every((k) => KEYWORD_HELP[k])) {
      const filter = parsePermanentFilter(m[1]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter });
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[2]!), x: { amount: { q: { stat: "power", of: t } }, power: true, toughness: m[3] === "X" } });
      continue;
    }
    let pumpSelfX: { amount: Amount; power: boolean; toughness: boolean } | null = null;
    // Vile Deacon, Dross Scorpion : « ~ gets +1/+0 until end of turn for each creature you control », « it gets +X/+X until end of turn, where X is the number of Clerics on the battlefield ».
    if ((m = /^(?:~|it) gets ([+-])(\d+|X)\/([+-])(\d+|X) until end of turn(?: for each (.+)|, where X is (.+))$/i.exec(s))) {
      // « for each » : « +1/+0 », « +2/+2 » (Rabid Elephant) : un seul multiplicateur, et le même signe, pour les deux valeurs non nulles.
      const per = m[5] ? [m[2]!, m[4]!].filter((v) => v !== "0") : [];
      const step = per.length > 0 && per.every((v) => v === per[0]) && /^\d+$/.test(per[0]!) && (per.length < 2 || m[1] === m[3]) ? parseInt(per[0]!, 10) : 0;
      const pX = /x/i.test(m[2]!) || (!!m[5] && m[2] !== "0");
      const tX = /x/i.test(m[4]!) || (!!m[5] && m[4] !== "0");
      // Rampage N (702.23a) garde sa lecture dédiée (plus bas).
      const rampage = !!m[5] && /^creatures? blocking it beyond the first$/i.test(m[5]) && m[1] === "+" && m[3] === "+" && m[2] === m[4];
      const counted = m[5] && step > 0 && !rampage ? countOf(m[5]) : null;
      const q = m[5] ? (counted && typeof counted === "object" ? (step > 1 ? { ...counted, times: (counted.times ?? 1) * step } : counted) : null) : quantityOf(m[6]!, -1);
      if (q && typeof q === "object" && (pX || tX) && (m[5] || /x/i.test(m[2]! + m[4]!))) {
        const neg = (pX ? m[1]! : m[3]!) === "-";
        const signed = neg ? negate(q) : q;
        if (signed) {
          pumpSelfX = { amount: signed, power: pX, toughness: tX };
          s = `~ gets ${m[1]!}${pX ? 0 : m[2]!}/${m[3]!}${tX ? 0 : m[4]!} until end of turn`;
        }
      }
    }
    // Defile : « Target creature gets -1/-1 until end of turn for each Swamp you control » (= -X/-X, X : le nombre de Marais).
    if ((m = /^(.+ gets )([+-])1\/([+-])1 until end of turn for each (.+)$/i.exec(s)) && m[2] === m[3] && !/\bblocking it\b/i.test(m[4]!)) {
      s = `${m[1]!}${m[2]!}X/${m[2]!}X until end of turn, where X is the number of ${m[4]!}`;
    }
    // Bast : « target attacking creature gets +X/+X until end of turn, where X is the number of creatures you control ».
    // Lys Alana Scarblade : « target creature gets -X/-X until end of turn, where X is the number of Elves you control ».
    let pumpX: { amount: Amount; power: boolean; toughness: boolean } | null = null;
    if ((m = /^((?:another |up to one )?target .+? gets )([+-])(X|\d+)\/([+-])(X|\d+)(.* until end of turn), where X is (.+)$/i.exec(s)) && (/x/i.test(m[3]!) || /x/i.test(m[5]!))) {
      const pX = /x/i.test(m[3]!);
      const tX = /x/i.test(m[5]!);
      const signs = [pX ? m[2]! : null, tX ? m[4]! : null].filter((v): v is string => v !== null);
      const q = signs.every((v) => v === signs[0]) ? quantityOf(m[7]!, result.targets.length - 1) : null;
      const signed = q !== null && typeof q !== "number" ? (signs[0] === "-" ? negate(q) : q) : null;
      if (signed !== null) {
        pumpX = { amount: signed, power: pX, toughness: tX };
        s = `${m[1]!}${m[2]!}${pX ? 0 : m[3]!}/${m[4]!}${tX ? 0 : m[5]!}${m[6]!}`;
      }
    }
    // Narset of the Ancient Way : « When you discard a nonland card this way, ~ deals damage equal to that card's mana value to … » (603.12).
    if ((m = /^when you discard an? ((?:non\w+ )*)card this way, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "discardChoose") {
      const text = m[2]!.replace(/\bthat card's mana value\b/i, "the discarded card's mana value");
      const body = parseSpellEffects(text.charAt(0).toUpperCase() + text.slice(1), "~");
      const notTypes = [...m[1]!.matchAll(/non(\w+)/gi)].map((x) => x[1]!.toLowerCase());
      result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] }, ifDiscarded: { notTypes } });
      result.unknown.push(...body.unknown);
      continue;
    }
    // The Curse of Fenric : « For each player, destroy up to one target creature that player controls. For each creature destroyed this way, its controller creates a 3/3 green Mutant creature token with deathtouch. »
    if ((m = /^for each player, destroy up to one target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      const filter = parsePermanentFilter(m[1]!)!;
      const next = /^for each (?:creature|permanent) destroyed this way, its controller creates (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
      const token = next ? parseToken(next[1]!.replace(/^an? /i, "")) : null;
      result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perPlayer: true }), draw: false, destroy: true, ...(token ? { tokenForController: token } : {}) });
      if (token) followUps.push(/^for each (?:creature|permanent) destroyed this way, its controller creates /i);
      continue;
    }
    // The War Games : « Each player creates three tapped 1/1 white Warrior creature tokens. The tokens are goaded for as long as this Saga remains on the battlefield. »
    if (/^the tokens are goaded for as long as (?:~|this saga|this enchantment|this artifact|this creature) remains on the battlefield$/i.test(s) && result.effects.at(-1)?.type === "token") {
      (result.effects.at(-1) as Extract<Effect, { type: "token" }>).goadWhileSource = true;
      continue;
    }
    // The Caves of Androzani : « For each non-Saga permanent, choose a counter on it. You may put an additional counter of that kind on that permanent. »
    if ((m = /^for each (.+?), choose a counter on it$/i.exec(s)) && parsePermanentFilter(m[1]!) && /^you may put an additional counter of that kind on that permanent\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "extraCounterKindEach", filter: parsePermanentFilter(m[1]!)! });
      followUps.push(/^you may put an additional counter of that kind on that permanent$/i);
      continue;
    }
    // The Night of the Doctor : « Put your choice of a first strike, vigilance, or lifelink counter on it. » (la cible de l'effet précédent).
    if ((m = /^put your choice of an? (.+?) counter on it$/i.exec(s)) && result.targets.length > 0) {
      const kinds = m[1]!.split(/,? or |, /).map((k) => k.trim().toLowerCase()).filter(Boolean);
      if (kinds.length >= 2 && kinds.every((k) => KEYWORD_HELP[k] || /^[+-]\d+\/[+-]\d+$/.test(k))) {
        result.effects.push({ type: "counterTarget", target: result.targets.length - 1, kind: kinds[0]!, count: 1, choiceKinds: kinds });
        continue;
      }
    }
    // Nyssa of Traken : « sacrifice any number of artifacts. When you sacrifice one or more artifacts this way, tap up to that many target creatures and draw that many cards. »
    if ((m = /^sacrifice any number of (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "sacrificeAny", filter: { ...parsePermanentFilter(m[1]!)!, controller: "you" } });
      continue;
    }
    if ((m = /^when you sacrifice one or more (.+?) this way, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "sacrificeAny") {
      const body = parseSpellEffects(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), "~");
      result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] }, sacrificedThisWay: true });
      result.unknown.push(...body.unknown);
      continue;
    }
    // « tap up to that many target creatures » (le nombre de l'événement, fixé par la capacité réflexe de Nyssa of Traken).
    if ((m = /^tap up to that many target (.+?)(?: and (draw that many cards))?$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      const filter = parsePermanentFilter(m[1]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxEvent: true });
      result.effects.push({ type: "tap", target: t, each: true });
      if (m[2]) result.effects.push({ type: "draw", who: "you", count: "event" });
      continue;
    }
    // Yes Man : « Target opponent gains control of ~. When they do, you draw two cards … » (603.12 : réflexe, si le contrôle a changé).
    if ((m = /^when they do, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "gainControl") {
      const body = parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), "~");
      result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] }, afterCost: true });
      result.unknown.push(...body.unknown);
      continue;
    }
    // Capacité réflexe (603.12) : « When you do, … » après un effet de la même capacité ; elle va sur la pile avec ses propres cibles.
    if ((m = /^when you do, (.+)$/i.exec(s)) && result.effects.length > 0) {
      const body = parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), "~");
      // Regenerations Restored : « Then if ~ has no time counters on it, exile it. When you do, … » : la capacité réflexe suit la même condition.
      const before = result.effects.at(-1);
      result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] }, ...(before?.type === "exileSelfPermanent" || before?.type === "payEnergy" ? { afterCost: true } : {}) });
      result.unknown.push(...body.unknown);
      continue;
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
        continue;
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
        continue;
      }
    }
    // Forge of Heroes : « Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker. » (la dernière cible).
    if ((m = /^put an? ([a-z+\/\d-]+) counter on it if it's an? (\w+) and an? ([a-z+\/\d-]+) counter on it if it's an? (\w+)$/i.exec(s)) && result.targets.at(-1)?.permanent) {
      const t = result.targets.length - 1;
      result.effects.push(
        { type: "counterTarget", target: t, kind: m[1]!.toLowerCase(), count: 1, ifTargetType: { target: t, type: m[2]!.toLowerCase() } },
        { type: "counterTarget", target: t, kind: m[3]!.toLowerCase(), count: 1, ifTargetType: { target: t, type: m[4]!.toLowerCase() } },
      );
      continue;
    }
    // Teyo, Geometric Tactician : « Choose left or right. Until your next turn, each player may attack only the nearest opponent in the last chosen direction
    // and planeswalkers controlled by that opponent. »
    if (/^choose left or right$/i.test(s) && /^until your next turn, each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "chooseAttackDirection" });
      followUps.push(/^until your next turn, each player may attack only the nearest opponent in the last chosen direction/i);
      continue;
    }
    // Jace, Mirror Mage : « Draw a card and reveal it. Remove a number of loyalty counters equal to that card's mana value from Jace. »
    if (/^draw a card and reveal it$/i.test(s)) {
      result.effects.push({ type: "drawReveal" });
      continue;
    }
    if ((m = /^remove a number of ([a-z+\/\d-]+) counters equal to that card's mana value from ~$/i.exec(s)) && result.effects.at(-1)?.type === "drawReveal") {
      result.effects.push({ type: "counterSelf", kind: m[1]!.toLowerCase(), count: -1, times: { q: { revealedDrawnMv: true } } });
      continue;
    }
    // Chandra, Legacy of Fire : « Remove a loyalty counter from each of any number of permanents you control. »
    if ((m = /^remove an? ([a-z+\/\d-]+) counter from each of any number of (.+)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
      result.effects.push({ type: "removeCounterEach", kind: m[1]!.toLowerCase(), filter: parsePermanentFilter(m[2]!)! });
      continue;
    }
    // « Exile that many cards from the top of your library » : autant que les marqueurs retirés par l'effet précédent.
    if (/^exile that many cards from the top of your library$/i.test(s) && result.effects.at(-1)?.type === "removeCounterEach") {
      result.effects.push({ type: "exileTop", who: "you", count: { q: { countersRemoved: true } } });
      continue;
    }
    // Deepglow Skate : « … on any number of target permanents. » (n'importe quels permanents).
    if ((m = /^double the number of each kind of counter on any number of target permanents( you control)?$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1] ? "permanent you control" : "permanent")!;
      result.effects.push({ type: "doubleCounters", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }) });
      continue;
    }
    // Diamond City : « Move a shield counter from this land onto target creature. » (122.5)
    if ((m = /^move an? ([a-z+\-\/0-9]+) counter from ~ onto target (.+?)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({ type: "moveCounterSelfToTarget", kind: m[1]!.toLowerCase(), target: target({ label: permanentLabel(filter), permanent: filter }) });
      continue;
    }
    // Star Athlete : « Choose up to one target nonland permanent. Its controller may sacrifice it. If they don't, ~ deals N damage to that player. »
    if ((m = /^choose (up to one )?target (.+?)$/i.exec(s)) && /^its controller may sacrifice it\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") && (m[1] = /^if they don't, (?:~|this creature) deals (\d+) damage to that player\.?$/i.exec(sentences[sentences.indexOf(sentence) + 2] ?? "")?.[1] ?? "") && parsePermanentFilter(m[2]!)) {
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({ type: "sacrificeOrDamage", target: target({ label: permanentLabel(filter), permanent: filter, upTo: /up to one/i.test(s) }), damage: Number(m[1]) });
      followUps.push(/^its controller may sacrifice it$/i, /^if they don't, (?:~|this creature) deals \d+ damage to that player$/i);
      continue;
    }
    // Lockjaw : « When you do, ~ and up to one other target creature you control can't be blocked this turn. » (réaction approchée : à la suite).
    if ((m = /^(?:when you do, )?~ and up to one other target (.+?) can't be blocked this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
      const filter = parsePermanentFilter(m[1]!)!;
      const tgt = target({ label: permanentLabel(filter), permanent: filter, upTo: true, another: true });
      result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] }, { type: "pumpTarget", target: tgt, power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
      continue;
    }
    // Invisible Woman : « Target creature gets +1/+0 until end of turn for each creature you control and can't be blocked this turn. »
    if ((m = /^(target creature) gets \+(\d+)\/\+(\d+) until end of turn for each (.+?) and can't be blocked this turn$/i.exec(s))) {
      const q = quantityOf(`the number of ${m[4]!}`, -1);
      if (q !== null && typeof q !== "number") {
        const pw = m[2] !== "0";
        const th = m[3] !== "0";
        pumpX = { amount: q, power: pw, toughness: th };
        s = `${m[1]!} gets +0/+0 and can't be blocked this turn`;
      }
    }
    // Yavimaya Bloomsage : « Then if that creature has power 7 or greater, ~ becomes prepared. » (la créature visée juste avant).
    if ((m = /^then if that creature has power (\d+) or greater, (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.permanent) {
      pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, minPower: parseInt(m[1]!, 10) } };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Hadana's Climb : « Then if that creature has three or more +1/+1 counters on it, transform ~. » (la créature visée juste avant).
    if ((m = new RegExp(`^then if that creature has ${NUM} or more ([\\w+/-]+) counters on it, (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && result.targets.length > 0 && result.targets[result.targets.length - 1]!.permanent) {
      pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, minCounters: { kind: counterKind(m[2]!), atLeast: amount(m[1]!) as number } } };
      s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
    }
    // 722.3a : « ~ becomes prepared ».
    if (/^(?:~|it) becomes prepared$/i.test(s)) {
      result.effects.push({ type: "becomePrepared" });
      continue;
    }
    // General's Enforcer : « Exile target card from a graveyard. If it was a creature card, create … » (la carte visée, où qu'elle soit maintenant).
    if ((m = /^if it was an? (creature|artifact|enchantment|land|instant|sorcery|planeswalker) card, (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.graveyard) {
      pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, cardType: m[1]!.toLowerCase() } };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Return Upon the Tide : « If it's an Elf, create two 1/1 green Elf Warrior creature tokens. » (la carte revenue du cimetière).
    if ((m = /^if it's an? ([A-Za-z]+), (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.graveyard) {
      pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() } };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Finale of Devastation : « If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn. »
    if ((m = /^if X is (\d+) or more, (?!destroy |those |~ deals twice X damage divided |you may cast an? [A-Z][a-z]+ spell from your hand )(.+)$/i.exec(s))) {
      pendingXAtLeast = { from: result.effects.length, n: parseInt(m[1]!, 10) };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // 701.10e. Tanazir Quandrix : « double the number of +1/+1 counters on target creature you control » ; Kinetic Ooze : « … on any number of
    // other target creatures » ; Primordial Hydra : « … on ~ » ; Fractal Harness : « … on it » (la créature qui attaque).
    if ((m = /^double the number of (each kind of counter|\+1\/\+1 counters|-1\/-1 counters|[a-z]+ counters) on (?:(any number of )?(other |another )?target (.+?)|~|it|that creature)$/i.exec(s))) {
      const kind = /^each kind/i.test(m[1]!) ? undefined : counterKind(m[1]!.replace(/ counters$/i, ""));
      const filter = m[4] ? parsePermanentFilter(m[4]) : null;
      if (m[4] && !filter) {
        result.unknown.push(sentence);
        continue;
      }
      if (filter) {
        const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { anyNumber: true, distinct: true } : {}), ...(m[3] ? { another: true } : {}) });
        result.effects.push({ type: "doubleCounters", target: t, ...(m[2] ? {} : { single: true }), ...(kind ? { kind } : {}) });
      } else result.effects.push({ type: "doubleCounters", on: /~/.test(s) ? "self" : "event", ...(kind ? { kind } : {}) });
      continue;
    }
    // Chandra, Fire of Kaladesh : « If ~ has dealt 3 or more damage this turn, exile her, then return her … transformed … ».
    if ((m = /^if ~ has dealt (\d+) or more damage this turn, (.+)$/i.exec(s))) {
      const rest = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}.`, cardName);
      if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
        for (const e of rest.effects) e.ifSelfDealtAtLeast = parseInt(m[1]!, 10);
        result.effects.push(...rest.effects);
        continue;
      }
    }
    // Azor's Gateway : « If cards with five or more different mana values are exiled with ~, you gain 5 life, untap ~, and transform it. »
    if ((m = new RegExp(`^if cards with ${NUM} or more different mana values are exiled with ~, (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
      const rest = parseSpellEffects(`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1)}.`, cardName);
      if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
        for (const e of rest.effects) e.ifExiledWithDistinctMv = amount(m[1]!) as number;
        result.effects.push(...rest.effects);
        continue;
      }
    }
    // Treasure Map : « Then if there are three or more landmark counters on it, remove those counters, transform ~, and create three Treasure tokens. »
    if ((m = new RegExp(`^(?:then )?if (?:there are ${NUM} or more ([\\w+/-]+) counters on (?:it|~)|~ has ${NUM} or more ([\\w+/-]+) counters on it), (.+)$`, "i").exec(s)) && typeof amount((m[1] ?? m[3])!) === "number") {
      const kind = counterKind((m[2] ?? m[4])!);
      pendingSelfCounters = { from: result.effects.length, kind, atLeast: amount((m[1] ?? m[3])!) as number };
      s = m[5]!.replace(/^remove those counters(?=,| and|$)/i, `remove all ${kind} counters from ~`);
      s = s.charAt(0).toUpperCase() + s.slice(1);
      // Une suite d'actions sans cible (« remove …, transform ~, and create … ») : lue comme un texte à part.
      if (/, /.test(s)) {
        const rest = parseSpellEffects(`${s}.`, cardName);
        if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
          result.effects.push(...rest.effects);
          continue;
        }
      }
    }
    // Reckoner Bankbuster : « Then if there are no charge counters on this Vehicle, create … ».
    if ((m = /^(?:then )?if (?:there are no (\w+) counters on ~|~ has no (\w+) counters on it), (.+)$/i.exec(s))) {
      pendingNoCounters = { from: result.effects.length, kind: counterKind((m[1] ?? m[2])!) };
      // Hickory Woodlot : « If there are no depletion counters on this land, sacrifice it. » : « it » est la source (Regenerations Restored : « exile it »).
      s = /^sacrifice it$/i.test(m[3]!) ? "Sacrifice ~" : /^exile it$/i.test(m[3]!) ? "Exile ~" : m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
    }
    // Fabled Passage : « Then if you control four or more lands, untap that land. » (la terre qui vient d'arriver).
    if ((m = /^(?:then )?if you control (\w+) or more lands,? untap that land$/i.exec(s))) {
      const last = [...result.effects].reverse().find((e) => e.type === "search");
      const n = NUMBER_WORDS[m[1]!.toLowerCase()];
      if (last && last.type === "search" && last.to === "battlefield" && n !== undefined) {
        last.untapIfLands = n;
        continue;
      }
    }
    // W'Kabi : « if you control an artifact with mana value 4 or greater, create … ».
    // Snuff Out : « If you control a Swamp, you may pay 4 life rather than pay ~'s mana cost. »
    if ((m = /^if you control an? (.+?), you may pay (\d+) life rather than pay ~'s mana cost$/i.exec(s))) {
      const filter = parsePermanentFilter(`${m[1]!} you control`);
      if (filter) {
        result.alternativeCost = "{0}";
        result.alternativeLife = parseInt(m[2]!, 10);
        result.alternativeIfControls = { ...filter, controller: "you" };
        continue;
      }
    }
    // Invigorate : « If you control a Forest, rather than pay ~'s mana cost, you may have an opponent gain 3 life. »
    if ((m = /^if you control an? (.+?), rather than pay ~'s mana cost, you may have an opponent gain (\d+) life$/i.exec(s)) && parsePermanentFilter(`${m[1]!} you control`)) {
      result.alternativeCost = "{0}";
      result.alternativeOpponentLife = parseInt(m[2]!, 10);
      result.alternativeIfControls = { ...parsePermanentFilter(`${m[1]!} you control`)!, controller: "you" };
      continue;
    }
    // Force of Will : « You may pay 1 life and exile a blue card from your hand rather than pay ~'s mana cost. » (les deux à la fois, 118.9).
    if ((m = /^you may pay (\d+) life and exile an? (white|blue|black|red|green) card from your hand rather than pay ~'s mana cost$/i.exec(s))) {
      result.alternativeCost = "{0}";
      result.alternativeLife = parseInt(m[1]!, 10);
      result.alternativeExileColor = COLORS[m[2]!.toLowerCase()]!;
      continue;
    }
    // Force of Vigor : « If it's not your turn, you may exile a green card from your hand rather than pay ~'s mana cost. »
    if ((m = /^(if it's not your turn, )?you may exile an? (white|blue|black|red|green) card from your hand rather than pay ~'s mana cost$/i.exec(s))) {
      result.alternativeCost = "{0}";
      result.alternativeExileColor = COLORS[m[2]!.toLowerCase()]!;
      if (m[1]) result.alternativeNotYourTurn = true;
      continue;
    }
    // Hedge Whisperer : « If a land card was milled this way, … », « If a creature card is exiled this way, … ».
    if ((m = /^if (?:a|an|one or more) (.+?) (?:is|was|are|were) (exiled|destroyed|sacrificed|discarded|milled)( from (?:their|your|its owner's) (?:hand|graveyard|library))? this way, (.+)$/i.exec(s))) {
      const way = thisWayOf(`${m[1]!} ${m[2]!}${m[3] ?? ""} this way`);
      if (way) {
        pendingThisWay = { from: result.effects.length, way };
        s = m[4]!.charAt(0).toUpperCase() + m[4]!.slice(1);
      }
    }
    // Dwynen's Elite : « if you control another Elf, create … » (sans compter la source).
    if ((m = /^if you control (an?|another) (?!commander\b)(.+?), (.+)$/i.exec(s)) && !/ or more /i.test(m[2]!)) {
      const base = parsePermanentFilter(m[2]!);
      const filter = base && !base.controller ? { ...base, controller: "you" as const } : null;
      if (filter) {
        const cond = { filter, atLeast: 1, ...(/^another$/i.test(m[1]!) ? { another: true } : {}) };
        pendingIf = { from: result.effects.length, cond };
        s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
        // Entish Restoration : « If you control a creature with power 4 or greater, instead … » : la phrase précédente n'a lieu que sans ce permanent (608.2e).
        const instead = /^instead,? (.+)$/i.exec(s);
        if (instead) {
          s = instead[1]!.charAt(0).toUpperCase() + instead[1]!.slice(1);
          // « …, then shuffle » est lu comme une phrase à part : la phrase remplacée commence alors une phrase plus tôt.
          const from = result.effects.slice(previousStart, sentenceStart).every((e) => e.type === "shuffle") ? beforePreviousStart : previousStart;
          for (const e of result.effects.slice(from, sentenceStart)) if (!e.ifControls) e.ifControls = { ...cond, not: true };
        }
      }
    }
    // Seuil (Far Wanderings) : « If there are seven or more cards in your graveyard, instead search … » : la phrase précédente n'a lieu que sans le seuil.
    // Maîtrise des sorts (Animist's Awakening) : « Spell mastery — If there are two or more instant and/or sorcery cards in your graveyard, … ».
    s = s.replace(/^spell mastery — (?=if there are )/i, "");
    // Search for Azcanta : « Then if you have seven or more cards in your graveyard, … ».
    s = s.replace(/^(?:then )?if you have (\w+) or more cards in your graveyard, /i, "If there are $1 or more cards in your graveyard, ");
    if ((m = /^if there are (\w+) or more (?:([a-z]+(?: and\/or [a-z]+)?) )?cards in your graveyard, (.+)$/i.exec(s)) && typeof amount(m[1]!) === "number") {
      const kinds = m[2] ? m[2].toLowerCase().split(" and/or ") : [];
      const cond = { types: kinds, atLeast: amount(m[1]!) as number, ...(kinds.length > 1 ? { anyOf: true } : {}) };
      pendingGraveyard = { from: result.effects.length, cond };
      s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
      const instead = /^instead,? (.+)$/i.exec(s);
      if (instead) {
        s = instead[1]!.charAt(0).toUpperCase() + instead[1]!.slice(1);
        const from = result.effects.slice(previousStart, sentenceStart).every((e) => e.type === "shuffle") ? beforePreviousStart : previousStart;
        for (const e of result.effects.slice(from, sentenceStart)) if (!e.ifGraveyard) e.ifGraveyard = { ...cond, not: true };
      }
    }
    // « If you control eight or more lands, draw a card. »
    if ((m = /^if you control (\w+) or more (.+?), (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(`${m[2]!} you control`);
      const n = amount(m[1]!);
      if (filter && typeof n === "number" && Number.isInteger(n)) {
        const cond = { filter, atLeast: n };
        pendingIf = { from: result.effects.length, cond };
        s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
        // Zimone, Quandrix Prodigy : « Draw a card. If you control eight or more lands, draw two cards instead. » : la phrase d'avant n'a lieu que sinon (608.2e).
        if (/ instead$/i.test(s) && previousStart < sentenceStart) {
          s = s.replace(/ instead$/i, "");
          for (const e of result.effects.slice(previousStart, sentenceStart)) if (!e.ifControls) e.ifControls = { ...cond, not: true };
        }
      }
    }

    // 615.12 : « The damage can't be prevented. » (Combust, Pinpoint Avalanche) porte sur les blessures de la phrase d'avant ;
    // « Damage can't be prevented this turn. » (Flaring Pain, Unstable Footing) vaut pour toutes les blessures du tour.
    if (/^(?:the|that) damage can't be prevented$/i.test(s) && result.effects.at(-1)?.type === "damage") {
      (result.effects.at(-1) as Extract<Effect, { type: "damage" }>).unpreventable = true;
      continue;
    }
    if (/^damage can't be prevented this turn$/i.test(s)) {
      result.effects.push({ type: "damageUnpreventableTurn" });
      continue;
    }
    if (/^if you control a commander, you may cast ~ without paying its mana cost$/i.test(s)) {
      result.alternativeCost = "{0}";
      result.alternativeIf = "commander";
      continue;
    }
    // Déferlement, spectacle : « If ~'s surge cost was paid, … » ; « … instead … » : la phrase précédente n'a lieu que sans ce coût.
    if ((m = /^if (?:~'s|this spell's|this creature's|its) (surge|spectacle|blitz|dash|prowl|emerge) cost was paid, (.+)$/i.exec(s))) {
      const kind = m[1]!.toLowerCase() as "surge";
      pendingCastAlt = { from: result.effects.length, kind };
      s = m[2]!;
      const instead = /^instead (.+)$/i.exec(s) ?? /^(.+) instead$/i.exec(s);
      if (instead) {
        s = instead[1]!;
        for (const e of result.effects.slice(previousStart, sentenceStart)) e.ifNotCastAlt = kind;
      }
      s = s.charAt(0).toUpperCase() + s.slice(1);
    }
    // Cadeau (702.174a, d-i) : « Gift a card », « Gift a tapped Fish »… : le joueur choisi en lançant le sort reçoit le cadeau, avant les autres effets (702.174j).
    if ((m = /^gift (a card|a tapped fish|a food|a treasure|an extra turn|an octopus)$/i.exec(s))) {
      result.gift = true;
      result.effects.push({ ...giftEffect(m[1]!.toLowerCase()), ifGift: true });
      continue;
    }
    // Énergie (107.14) : « you may pay {E}{E} », « you may pay eight {E} », « you may pay an amount of {E} equal to that permanent's mana value », « you may pay one or more {E} ».
    if ((m = new RegExp(`^(?:then )?you may pay (?:((?:\\{E\\})+)|${NUM} \\{E\\}|an amount of \\{E\\} equal to (.+)|(one or more) \\{E\\})$`, "i").exec(s))) {
      const n = m[1] ? m[1].length / 3 : m[2] ? amount(m[2]) : m[3] ? quantityOf(m[3], result.targets.length - 1) : "any";
      if (n !== null && n !== "X") {
        result.effects.push({ type: "payEnergy", amount: m[4] ? "any" : n });
        continue;
      }
    }
    // Jolted Awake : « Choose up to one target artifact or creature card in your graveyard. »
    if ((m = /^choose (up to one )target (.+? cards?) in your graveyard$/i.exec(s))) {
      const filter = parseGraveyardTarget(`target ${m[2]!} from your graveyard`);
      if (filter) {
        target({ label: graveyardLabel(filter), graveyard: filter, ...(m[1] ? { upTo: true } : {}) });
        continue;
      }
    }
    // Desdemona : « target creature card in your graveyard that's an artifact or that has mana value 3 or less gains escape until end
    // of turn. The escape cost is equal to its mana cost plus exile two other cards from your graveyard. »
    if ((m = /^target (.+? card) in your graveyard(?: that's an? ([a-z]+) or that has mana value (\d+) or less)? gains escape until end of turn$/i.exec(s))) {
      const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
      const cost = new RegExp(`^the escape cost is equal to its mana cost plus exile (\\w+) other cards from your graveyard\\.?$`, "i").exec(next);
      const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`);
      const n = cost ? (NUMBER_WORDS[cost[1]!.toLowerCase()] ?? null) : null;
      if (filter && n !== null) {
        if (m[2]) filter.typeOrMaxMv = { type: m[2]!.toLowerCase(), maxManaValue: parseInt(m[3]!, 10) };
        result.effects.push({ type: "grantEscape", target: target({ label: graveyardLabel(filter), graveyard: filter }), exile: n });
        followUps.push(/^the escape cost is equal to its mana cost plus exile \w+ other cards from your graveyard$/i);
        continue;
      }
    }
    // Filigree Racer : « target instant or sorcery card in your graveyard gains jump-start until end of turn ».
    if ((m = /^target (.+? card) in your graveyard gains jump-start until end of turn$/i.exec(s))) {
      const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`);
      if (filter) {
        result.effects.push({ type: "grantJumpStart", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
        continue;
      }
    }
    // Augusta, Dean of Order : « then tap any number of (untapped) creatures you control » (même choix que Myr Battlesphere, sans suite « If you do »).
    if ((m = /^(?:then )?tap any number of (?:untapped )?(.+?) you control$/i.exec(s))) {
      const filter = parsePermanentFilter(`untapped ${m[1]!} you control`);
      if (filter) {
        result.effects.push({ type: "tapUntappedX", filter });
        continue;
      }
    }
    // Myr Battlesphere : « you may tap X untapped Myr you control ».
    if ((m = /^you may tap X untapped (.+?) you control$/i.exec(s))) {
      const filter = parsePermanentFilter(`untapped ${m[1]!} you control`);
      if (filter) {
        result.effects.push({ type: "tapUntappedX", filter });
        continue;
      }
    }
    // « If you do, … », « If you pay, … » après « you may pay … {E} » ou « you may tap X … ».
    // Cartographer's Hawk : « Return it to its owner's hand. If you do, … » (seulement si la créature est revenue en main).
    // Formidable Speaker : « you may discard a card. If you do, search your library … » (seulement si une carte a été défaussée).
    if ((m = /^if you (?:do|pay), (.+)$/i.exec(s)) && (result.effects.some((e) => e.type === "payEnergy" || e.type === "tapUntappedX") || result.effects.at(-1)?.type === "eventCardToHand" || (result.effects.at(-1)?.type === "discardChoose" && /^search your library\b/i.test(m[1]!)) || (result.effects.at(-1)?.type === "blinkSelf" && (result.effects.at(-1) as { transformed?: boolean }).transformed))) {
      pendingPaid = result.effects.length;
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // Après « you may pay … {E} » : « gain control of it » (Confiscation Coup), « return it from your graveyard to the battlefield » (Jolted Awake) : la dernière cible.
    if (pendingPaid !== null && /^gain control of (?:it|that permanent)$/i.test(s) && result.targets.at(-1)?.permanent) {
      result.effects.push({ type: "takeControl", target: result.targets.length - 1 });
      continue;
    }
    if (pendingPaid !== null && /^return it from your graveyard to the battlefield$/i.test(s) && result.targets.at(-1)?.graveyard) {
      result.effects.push({ type: "fromGraveyard", target: result.targets.length - 1, to: "battlefield" });
      continue;
    }
    // Localized Destruction : « each creature you control with power equal to the amount of {E} paid this way gains indestructible until end of turn ».
    if ((m = /^each creature you control with power equal to (.+?) gains ([a-z ]+) until end of turn$/i.exec(s))) {
      const q = quantityOf(m[1]!, result.targets.length - 1);
      const keywords = keywordList(m[2]!);
      if (q !== null && keywords.length > 0) {
        result.effects.push({ type: "grantAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, keywords, powerEquals: q });
        continue;
      }
    }
    // « If the gift was promised, … » (702.174k) ; « … instead » : la phrase précédente n'a lieu que sans cadeau. « If the gift wasn't promised, … ».
    if ((m = /^if the gift (was|wasn't|was not) promised, (.+)$/i.exec(s))) {
      const not = m[1]!.toLowerCase() !== "was";
      pendingGift = { from: result.effects.length, not };
      s = m[2]!;
      const instead = /^instead,? (.+)$/i.exec(s) ?? /^(.+?),? instead$/i.exec(s);
      if (instead && !not) {
        s = instead[1]!;
        for (const e of result.effects.slice(previousStart, sentenceStart)) e.ifNotGift = true;
      }
      s = s.charAt(0).toUpperCase() + s.slice(1);
    }
    // Vines of Vastwood : « If ~ was kicked, that creature gets +4/+4 until end of turn. »
    // Plusieurs kickers (702.33b) : « If ~ was kicked with its {2}{R} kicker, … » (Illuminate) ; « … kicked twice, … ».
    if ((m = /^if (?:~|this spell|it) was kicked(?: with its ((?:\{[^}]+\})+) kicker| (twice))?, (.+)$/i.exec(s))) {
      pendingKicked = result.effects.length;
      pendingKickedWith = { ...(m[1] ? { with: m[1].toUpperCase() } : {}), ...(m[2] ? { times: 2 } : {}) };
      s = m[3]!;
      // « … instead » (702.33, 608.2e) : la phrase précédente n'a lieu que sans kicker (Primal Growth).
      const instead = /^instead (.+)$/i.exec(s) ?? /^(.+) instead$/i.exec(s);
      if (instead) {
        s = instead[1]!;
        // « …, then shuffle. » forme sa propre phrase : remonter à la phrase d'avant (Grow from the Ashes).
        const from = result.effects.slice(previousStart, sentenceStart).every((e) => e.type === "shuffle") ? beforePreviousStart : previousStart;
        for (const e of result.effects.slice(from, sentenceStart)) e.ifNotKicked = true;
      }
      s = s.charAt(0).toUpperCase() + s.slice(1);
    }
    // Grow from the Ashes : « search your library for two basic land cards, put them onto the battlefield » : 701.23b, rien n'oblige à trouver
    // une carte dans une zone cachée : « two » se lit comme « up to two ».
    if ((m = /^search your library for (two|three) (basic land cards, put them onto the battlefield(?: tapped)?)$/i.exec(s))) s = `Search your library for up to ${m[1]!.toLowerCase()} ${m[2]!}`;
    // Monarque (724), initiative (725), donjon terminé (309.7) : « If you're the monarch, … », « Then if you have the initiative, … instead ».
    if ((m = /^(?:then )?if you(?:'re| are) (not )?the monarch, (.+)$/i.exec(s)) || (m = /^(?:then )?if you (don't )?have the initiative, (.+)$/i.exec(s)) || (m = /^(?:then )?if you(?:'ve| have) (not )?completed a dungeon, (.+)$/i.exec(s))) {
      const which = /monarch/i.test(s) ? "monarch" : /initiative/i.test(s) ? "initiative" : "completedDungeon";
      const not = !!m[1];
      let body = m[2]!;
      const instead = /^instead,? (.+)$/i.exec(body) ?? /^(.+?),? instead$/i.exec(body);
      if (instead) {
        body = instead[1]!;
        if (!not) for (const e of result.effects.slice(previousStart, sentenceStart)) e.ifDesignation = { which, not: true };
      }
      pendingDesignation = { from: result.effects.length, cond: { which, ...(not ? { not: true } : {}) } };
      s = body.charAt(0).toUpperCase() + body.slice(1);
    }
    // Suffixe : « Draw another card if you've completed a dungeon », « … if you're the monarch ».
    if ((m = /^(.+?),? if you(?:'ve| have) completed a dungeon$/i.exec(s)) || (m = /^(.+?),? if you(?:'re| are) the monarch$/i.exec(s))) {
      pendingDesignation = { from: result.effects.length, cond: { which: /monarch/i.test(s) ? "monarch" : "completedDungeon" } };
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // Amped Raptor : « Then if you cast it from your hand, … » (le permanent source a été lancé depuis la main).
    if ((m = /^(?:then )?if you cast (?:it|~) from your hand, (.+)$/i.exec(s))) {
      pendingFromHand = result.effects.length;
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // Addendum : « If you cast this spell during your main phase, … » (Unbreakable Formation).
    if ((m = /^(?:addendum — )?if you cast ~ during your main phase, (.+)$/i.exec(s))) {
      pendingMainPhase = result.effects.length;
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // « … put a +1/+1 counter on each of those creatures and they gain vigilance until end of turn » : les créatures de l'effet précédent.
    const previous = result.effects.at(-1);
    if (
      previous?.type === "grantAll" &&
      (m = /^put a \+1\/\+1 counter on each of those (?:creatures|permanents)(?: and they gain (.+?) until end of turn)?$/i.exec(s)) &&
      keywordList(m[1] ?? "").every((k) => KEYWORD_HELP[k])
    ) {
      result.effects.push({ type: "counterAll", filter: previous.filter, kind: "+1/+1", count: 1 });
      if (m[1]) result.effects.push({ type: "grantAll", filter: previous.filter, keywords: keywordList(m[1]) });
      continue;
    }

    if ((m = /^you may pay ((?:\{[^}]+\})+) rather than pay ~'s mana cost$/i.exec(s))) {
      result.alternativeCost = m[1]!;
      continue;
    }
    // « If the {1}{B} cost was paid, an opponent draws a card. » : seulement quand le coût alternatif est payé.
    if ((m = /^if the ((?:\{[^}]+\})+) cost was paid, (.+)$/i.exec(s))) {
      if (!options.alternative) continue;
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    if ((m = /^if that creature is an? ([A-Z][a-z]+), it deals damage equal to its power to each opponent$/i.exec(s)) && result.effects.at(-1)?.type === "revealUntil") {
      result.effects.push({ type: "revealedDamagesOpponents", subtype: m[1]! });
      continue;
    }
    // Springbloom Druid : « You may sacrifice a land. If you do, search … » (le « may » est porté par la capacité).
    // Ingenious Prodigy : « you may remove a +1/+1 counter from it. If you do, draw a card. » (la condition « if ~ has one or more +1/+1 counters »
    // du déclencheur, revérifiée à la résolution, garantit le retrait).
    const prevEffect = result.effects.at(-1);
    if ((m = /^if you do, (.+)$/i.exec(s)) && (prevEffect?.type === "sacrifice" || (prevEffect?.type === "counterSelf" && prevEffect.count < 0))) {
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // Artist's Talent : « You may discard a card. If you do, draw a card. » (la pioche n'a lieu que si une carte a été défaussée).
    if ((m = /^if you do, (?:you )?draw (a|one|two|three) cards?$/i.exec(s)) && result.effects.at(-1)?.type === "discardChoose") {
      (result.effects.at(-1) as { thenDraw?: number }).thenDraw = { a: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
      continue;
    }
    // Hanabi Blast, Kindle the Carnage : « Discard a card at random. » (le lanceur défausse, au hasard, sans choix).
    if ((m = /^(?:then )?discard (a|one|two|three|four) cards? at random$/i.exec(s))) {
      result.effects.push({ type: "discardPlayers", who: "you", count: { a: 1, one: 1, two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]!, random: true });
      continue;
    }
    // Vengeful Possession, Pursue the Past : « You may discard a card. If you do, draw two cards. » (sorts : le choix de défausser porte sur l'effet).
    // Fable of the Mirror-Breaker : « You may discard up to two cards. If you do, draw that many cards. » (autant de cartes que défaussées).
    if ((m = /^you may discard up to (one|two|three|four) cards?$/i.exec(s))) {
      result.effects.push({ type: "discardChoose", count: { one: 1, two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]!, optional: true });
      continue;
    }
    if (/^if you do, draw that many cards$/i.test(s) && result.effects.at(-1)?.type === "discardChoose") {
      (result.effects.at(-1) as { thenDrawThatMany?: boolean }).thenDrawThatMany = true;
      continue;
    }
    if ((m = /^(?:then )?you may discard (a|one|two|three) cards?$/i.exec(s))) {
      result.effects.push({ type: "discardChoose", count: { a: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!, optional: true });
      continue;
    }
    if ((m = /^until end of turn, whenever a player taps an? (Plains|Island|Swamp|Mountain|Forest) for mana, that player adds an additional \{([WUBRG])\}$/i.exec(s))) {
      result.effects.push({ type: "manaBonus", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), mana: m[2]!.toUpperCase() });
      continue;
    }
    // Fact or Fiction : « Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard. »
    // Steam Augury : « Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard. »
    {
      const piles = new RegExp(`^reveal the top ${NUM} cards of your library( and separate them into two piles)?$`, "i").exec(s);
      const next = sentences[sentences.indexOf(sentence) + 1] ?? "";
      const last = sentences[sentences.indexOf(sentence) + 2] ?? "";
      const byOpponent = !piles?.[2] && /^an opponent separates those cards into two piles\.?$/i.test(next) && /^put one pile into your hand and the other /i.test(last);
      const byYou = !!piles?.[2] && /^an opponent chooses one of those piles\.?$/i.test(next) && /^put that pile into your hand and the other /i.test(last);
      const rest = /the other into your graveyard\.?$/i.test(last) ? "graveyard" : /the other on the bottom of your library in any order\.?$/i.test(last) ? "bottom" : null;
      const count = piles ? amount(piles[1]!) : null;
      if (piles && (byOpponent || byYou) && rest && count !== null) {
        result.effects.push({ type: "twoPiles", count, separator: byOpponent ? "opponent" : "you", rest });
        followUps.push(new RegExp(`^${escapeRe(next.replace(/\.$/, ""))}$`, "i"), new RegExp(`^${escapeRe(last.replace(/\.$/, ""))}$`, "i"));
        continue;
      }
    }
    // Aminatou, the Fateshifter −6 : « Choose left or right. Each player gains control of all nonland permanents other than ~ controlled by the next player in the chosen direction. »
    if (/^choose left or right$/i.test(s)) {
      const next = (sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, "");
      const rot = /^each player gains control of all (.+?)( other than ~)? controlled by the next player in the chosen direction$/i.exec(next);
      const filter = rot ? parsePermanentFilter(rot[1]!) : null;
      if (rot && filter) {
        result.effects.push({ type: "rotateControl", filter, ...(rot[2] ? { exceptSelf: true } : {}) });
        followUps.push(new RegExp(`^${escapeRe(next)}$`, "i"));
        continue;
      }
    }
    // The Day of the Doctor IV : « Choose up to three Doctors. You may exile all other creatures. If you do, this Saga deals 13 damage to you. »
    if (
      (m = /^choose up to (one|two|three|four|five) ([A-Z][a-z]+)s$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) &&
      /^you may exile all other creatures\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      /^if you do, (?:~|this saga) deals (\d+) damage to you\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
    ) {
      const dmg = parseInt(/(\d+) damage/.exec(sentences[sentences.indexOf(sentence) + 2]!)![1]!, 10);
      result.effects.push({ type: "chooseKeepExileOthers", subtype: m[2]!, max: NUMBER_WORDS[m[1]!]!, damage: dmg });
      followUps.push(/^you may exile all other creatures$/i, /^if you do, (?:~|this saga) deals \d+ damage to you$/i);
      continue;
    }
    // Clockspinning : un marqueur choisi sur un permanent ou une carte suspendue, retiré ou doublé d'un autre.
    if (/^choose a counter on target permanent or suspended card$/i.test(s) && /^remove that counter from that permanent or card or put another of those counters on it\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "counterTweak", target: target({ label: "permanent ou carte suspendue", permanent: { types: [], notTypes: [] }, suspended: true }) });
      followUps.push(/^remove that counter from that permanent or card or put another of those counters on it$/i);
      continue;
    }
    // Killer : « ~ deals 3 damage to target creature and each other creature that shares a creature type with it ».
    if ((m = /^~ deals (\w+) damage to target creature and each other creature that shares a creature type with it$/i.exec(s)) && typeof amount(m[1]!) === "number") {
      result.effects.push({ type: "damageSharedType", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }), amount: amount(m[1]!) });
      continue;
    }
    {
      const last = result.effects.at(-1);
      // The Moment : « Untap target creature you control. It phases out until ~ leaves the battlefield. »
      // The Pandorica : « Untap another target nonland permanent, then it phases out. It can't phase in for as long as ~ remains tapped.
      // When ~ becomes untapped or leaves the battlefield, that permanent phases in. »
      if ((m = /^(?:then )?it phases out( until ~ leaves the battlefield)?$/i.exec(s)) && last?.type === "untapTarget") {
        const held = !m[1] && /^it can't phase in for as long as ~ remains tapped\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") && /^when ~ becomes untapped or leaves the battlefield, that permanent phases in\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "");
        if (m[1] || held) {
          result.effects.push({ type: "phaseOut", target: last.target, until: m[1] ? "leaves" : "tapped" });
          if (held) followUps.push(/^it can't phase in for as long as ~ remains tapped$/i, /^when ~ becomes untapped or leaves the battlefield, that permanent phases in$/i);
          continue;
        }
      }
      // Out of Time : « untap all creatures, then those creatures phase out until this enchantment leaves the battlefield. Put a time counter on
      // this enchantment for each creature that phased out this way. »
      if (/^(?:then )?those creatures phase out until ~ leaves the battlefield$/i.test(s) && last?.type === "untapAll") {
        result.effects.push({ type: "phaseOutAll", filter: last.filter, until: "leaves" });
        continue;
      }
      if ((m = /^put an? (\w+) counter on ~ for each creature that phased out this way$/i.exec(s)) && last?.type === "phaseOutAll") {
        last.countersPerPhased = m[1]!.toLowerCase();
        continue;
      }
    }
    // The Moment : « Destroy each nonland permanent with mana value less than or equal to the number of time counters on ~. »
    if ((m = /^destroy (?:each|all) (.+?) with mana value less than or equal to the number of (\w+) counters on ~$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!.replace(/s$/i, ""));
      if (filter) {
        result.effects.push({ type: "destroyAll", filter, maxMvCounters: m[2]!.toLowerCase() });
        continue;
      }
    }
    // Steel Hellkite : « Destroy each nonland permanent with mana value X whose controller was dealt combat damage by this creature this turn. »
    if ((m = /^destroy (?:each|all) (.+?) with mana value x(?: whose controller was dealt (combat )?damage by ~ this turn)?$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!.replace(/s$/i, ""));
      if (filter) {
        result.effects.push({ type: "destroyAll", filter, manaValueX: true, ...(/whose controller/i.test(s) ? { controllerDamagedBySelf: m[2] ? "combat" as const : "any" as const } : {}) });
        continue;
      }
    }
    // TARDIS : « the next spell you cast this turn has cascade and you may planeswalk » ; sans partie de Planechase, on ne change pas de
    // plan (701.31a) : cette partie ne fait rien.
    if (/^the next spell you cast this turn has cascade(?: and you may planeswalk)?$/i.test(s)) {
      result.effects.push({ type: "nextSpellCascade" });
      continue;
    }
    // Idris (Empreinte) : « Exile another artifact you control until ~ leaves the battlefield » : le permanent est choisi à la résolution.
    if ((m = /^exile (an?|another) (.+? you control)( until ~ leaves the battlefield)?$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!);
      if (filter && filter.controller === "you") {
        result.effects.push({ type: "exileChosenOwn", filter, ...(/another/i.test(m[1]!) ? { another: true } : {}), ...(m[3] ? { untilLeaves: true } : {}) });
        continue;
      }
    }
    // Adipose Offspring : « … instead create X of those tokens, where X is the sacrificed creature's toughness » (le jeton de la phrase d'avant).
    if ((m = /^create (\w+) of those tokens(?:, where x is (.+))?$/i.exec(s))) {
      const last = [...result.effects].reverse().find((e) => e.type === "token") as Extract<Effect, { type: "token" }> | undefined;
      const count = m[2] ? (parseSpellEffects(`Create X 1/1 white Spirit creature tokens, where X is ${m[2]}.`, cardName).effects[0] as Extract<Effect, { type: "token" }> | undefined)?.count : amount(m[1]!);
      if (last && count !== undefined && (typeof count !== "number" || !Number.isNaN(count)) && (m[2] ? /^x$/i.test(m[1]!) : true)) {
        result.effects.push({ ...last, count, ifNotCastAlt: undefined } as Effect);
        delete (result.effects.at(-1) as { ifNotCastAlt?: string }).ifNotCastAlt;
        continue;
      }
    }
    // Everything Comes to Dust : « Exile all creatures except those that share a creature type with a creature that convoked ~, all artifacts, and all enchantments. »
    if ((m = /^exile all creatures except those that share a creature type with a creature that convoked ~((?:, all [a-z]+)*,? and all [a-z]+)?$/i.exec(s))) {
      const also = m[1] ? [...m[1].matchAll(/all ([a-z]+)/gi)].map((x) => parsePermanentFilter(x[1]!.replace(/s$/i, ""))) : [];
      if (also.every((f) => !!f)) {
        result.effects.push({ type: "exileAll", filter: { types: ["creature"], notTypes: [] }, exceptConvokedTypes: true, ...(also.length > 0 ? { also: also as PermanentFilter[] } : {}) });
        continue;
      }
    }
    // Everybody Lives! : protections de tous les joueurs jusqu'à la fin du tour.
    if (/^(?:players|each player) /i.test(s)) {
      const parts = s.split(/,? and (?=players |each player )/i);
      const shield: Extract<Effect, { type: "playersTurnShield" }> = { type: "playersTurnShield" };
      const ok = parts.every((part) => {
        const body = part.replace(/^(?:players|each player) /i, "");
        if (/^gains? hexproof until end of turn$/i.test(body)) return (shield.hexproof = true);
        if (/^can't lose life this turn$/i.test(body)) return (shield.cantLoseLife = true);
        const game = /^can't (lose the game|win the game|lose the game or win the game|win the game or lose the game) this turn$/i.exec(body);
        if (!game) return false;
        if (/lose/i.test(game[1]!)) shield.cantLoseGame = true;
        if (/win/i.test(game[1]!)) shield.cantWinGame = true;
        return true;
      });
      if (ok) {
        result.effects.push(shield);
        continue;
      }
    }
    // The Face of Boe : « You may cast a spell with suspend from your hand. If you do, pay its suspend cost rather than its mana cost. »
    if (/^you may cast a spell with suspend from your hand$/i.test(s) && /^if you do, pay its suspend cost rather than its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "castFromHandFree", suspendCost: true });
      followUps.push(/^if you do, pay its suspend cost rather than its mana cost$/i);
      continue;
    }
    // Amy Pond : « choose a suspended card you own and remove that many time counters from it ».
    if ((m = /^choose a suspended card you own and remove (that many|\w+) time counters? from it$/i.exec(s))) {
      const a: Amount = /that many/i.test(m[1]!) ? "event" : amount(m[1]!);
      if (a === "event" || typeof a === "number") {
        result.effects.push({ type: "removeTimeSuspended", amount: a });
        continue;
      }
    }
    // Nicol Bolas, the Arisen : « Exile all but the bottom card of target player's library. »
    if ((m = /^exile all but the bottom card of (target player|target opponent)'s library$/i.exec(s))) {
      result.effects.push({ type: "exileAllButBottom", target: target(playerTarget(m[1]!)) });
      continue;
    }
    // Nissa, Sage Animist : « Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put it into your hand. »
    if (/^reveal the top card of your library$/i.test(s)) {
      const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
      const after = sentences[sentences.indexOf(sentence) + 2]?.trim() ?? "";
      const zoneOf = (z: string): "battlefield" | "hand" | "graveyard" | "libraryTop" => (/battlefield/i.test(z) ? "battlefield" : /hand/i.test(z) ? "hand" : /graveyard/i.test(z) ? "graveyard" : "libraryTop");
      const mm = /^if it's an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent|nonland) card, put it (onto the battlefield|into your hand|into your graveyard)\.?$/i.exec(next);
      const mo = /^otherwise, put it (onto the battlefield|into your hand|into your graveyard|back on top of your library)\.?$/i.exec(after);
      if (mm && mo) {
        result.effects.push({ type: "revealTopSort", types: [mm[1]!.toLowerCase()], match: zoneOf(mm[2]!) as "battlefield" | "hand" | "graveyard", otherwise: zoneOf(mo[1]!) });
        followUps.push(/^if it's an? [a-z]+ card, put it (onto the battlefield|into your hand|into your graveyard)$/i, /^otherwise, put it (onto the battlefield|into your hand|into your graveyard|back on top of your library)$/i);
        continue;
      }
    }
    // Ad Nauseam : « Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times. »
    if (
      /^reveal the top card of your library and put that card into your hand$/i.test(s) &&
      /^you lose life equal to its mana value\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      /^you may repeat this process any number of times\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
    ) {
      result.effects.push({ type: "revealTopLoseLifeRepeat" });
      followUps.push(/^you lose life equal to its mana value$/i, /^you may repeat this process any number of times$/i);
      continue;
    }
    // Torment of Hailfire : « Repeat the following process X times. »
    if (/^repeat the following process X times$/i.test(s) && /^each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      repeatProcessX = true;
      continue;
    }
    if ((m = /^each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card$/i.exec(s))) {
      result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[1]!, 10), repeatX: repeatProcessX });
      repeatProcessX = false;
      continue;
    }
    // Dark Deal : « Each player discards all the cards in their hand, then draws that many cards minus one. »
    // Sycorax Commander : « That opponent discards all the cards in their hand, then draws that many cards minus one » (choix scélérat).
    if ((m = /^(each player|that opponent|that player) discards all the cards in their hand$/i.exec(s)) && /^draws that many cards minus one\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "discardHandDraw", who: /^each/i.test(m[1]!) ? "all" : "event", minus: 1 });
      followUps.push(/^draws that many cards minus one$/i);
      continue;
    }
    // Vampiric Tutor, Imperial Seal : « Search your library for a card, then shuffle and put that card on top. »
    // Worldly Tutor : « Search your library for a creature card, reveal it, then shuffle and put the card on top. »
    // Elvish Harbinger : « you may search your library for an Elf card, reveal it, then shuffle and put that card on top » (sous-type).
    if (
      (m = /^search your library for an? ((?!(?:basic|nonland|nonbasic|legendary|nonlegendary)\b)[a-z]+ (?:or [a-z]+ )?)?card(, reveal it)?$/i.exec(s)) &&
      /^shuffle and put (?:that|the) card on top\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      // Enlightened Tutor, Mystical Tutor : « an artifact or enchantment card » / « an instant or sorcery card » (l'un ou l'autre type).
      result.effects.push({ type: "search", types: m[1] ? m[1].trim().toLowerCase().split(" or ") : [], to: "libraryTop", reveal: !!m[2] });
      followUps.push(/^shuffle and put (?:that|the) card on top$/i);
      continue;
    }
    // Entomb : « Search your library for a card, put that card into your graveyard, then shuffle. »
    if (/^search your library for a card, put that card into your graveyard$/i.test(s)) {
      result.effects.push({ type: "search", types: [], to: "graveyard", reveal: false });
      continue;
    }
    // Beseech the Mirror : « Search your library for a card, exile it face down, then shuffle. »
    if (/^search your library for a card, exile it face down$/i.test(s)) {
      result.effects.push({ type: "search", types: [], to: "exile", reveal: false });
      continue;
    }
    // Praetor's Grasp : « Search target opponent's library for a card and exile it face down. Then that player shuffles. You may play that card for as long as it remains exiled. »
    if (/^search target opponent's library for a card and exile it face down$/i.test(s)) {
      const t = target(playerTarget("target opponent"));
      result.effects.push({ type: "search", types: [], to: "exile", libraryOf: t, reveal: false });
      continue;
    }
    if (/^then that player shuffles$/i.test(s) && result.effects.at(-1)?.type === "search" && (result.effects.at(-1) as { libraryOf?: number }).libraryOf !== undefined) {
      result.effects.push({ type: "shuffle", who: { target: (result.effects.at(-1) as { libraryOf: number }).libraryOf } });
      continue;
    }
    // Unstable Amulet : « Exile the top card of your library. You may play it until you exile another card with this artifact. »
    // Parapet Thrasher : « Exile the top card of your library. You may play it this turn. »
    if (/^you may play it this turn$/i.test(s) && result.effects.at(-1)?.type === "exileTop") {
      result.effects.push({ type: "playExiledThisTurn" });
      continue;
    }
    if (/^you may play (?:it|that card) until you exile another card with ~$/i.test(s) && result.effects.some((e) => e.type === "exileTop" && e.who === "you" && e.count === 1 && !e.faceDown)) {
      result.effects.push({ type: "playExiledFree", lands: true, paid: true, untilNextExile: true });
      continue;
    }
    // Rassilon, the War President : « exile the top card of your library. You may play that card for as long as it remains exiled. »
    if (/^you may play that card for as long as it remains exiled$/i.test(s) && result.effects.some((e) => (e.type === "search" && e.to === "exile") || (e.type === "exileTop" && e.who === "you" && e.count === 1 && !e.faceDown))) {
      result.effects.push({ type: "playExiledFree", lands: true, paid: true });
      continue;
    }
    // The Eleventh Hour : « Search your library for a Doctor card, reveal it, put it into your hand » (un sous-type, avec sa majuscule).
    if ((m = /^[Ss]earch your library for an? ([A-Z][a-z]+) card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/.exec(s)) && !/^(?:Basic|Legendary|Land|Creature|Artifact|Enchantment|Instant|Sorcery|Planeswalker|Nonland)$/.test(m[1]!)) {
      result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: !!m[2] });
      continue;
    }
    // Natural Order : « Search your library for a green creature card, put it onto the battlefield ».
    if ((m = /^search your library for an? (?:(white|blue|black|red|green) )?((?:basic )?(?:land|creature|artifact|enchantment|instant|sorcery|planeswalker)(?: or (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker))? )?card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
      // Nahiri, the Harbinger : « an artifact or creature card » (l'un ou l'autre type).
      const types = (m[2] ?? "").trim().toLowerCase().replace(/^basic /, "").split(/ or | /).filter(Boolean);
      result.effects.push({
        type: "search",
        types,
        to: /hand/i.test(m[4]!) ? "hand" : "battlefield",
        reveal: !!m[3],
        ...(/^basic /i.test(m[2] ?? "") ? { basic: true } : {}),
        ...(m[1] ? { colors: [COLORS[m[1].toLowerCase()]!] } : {}),
      });
      continue;
    }
    // Transmutation : « Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. »
    if (/^search your library for a card with the same mana value as ~, reveal it, put it into your hand$/i.test(s)) {
      result.effects.push({ type: "search", types: [], to: "hand", reveal: true, mv: { cmp: "eq", amount: 0, ofSource: true } });
      continue;
    }
    // Eldritch Evolution : « Search your library for a creature card with mana value X or less, where X is 2 plus the sacrificed creature's mana value. Put that card onto the battlefield, then shuffle. »
    if (
      (m = /^search your library for an? (creature|artifact|enchantment|permanent) card with mana value X or less, where X is (.+)$/i.exec(s)) &&
      /^put that card (onto the battlefield|into your hand)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const q = quantityOf(m[2]!, -1);
      if (q && typeof q === "object") {
        const to = /hand/i.test(sentences[sentences.indexOf(sentence) + 1]!) ? "hand" : "battlefield";
        result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to, reveal: to === "hand", mv: { cmp: "le", amount: q } });
        followUps.push(/^put that card (?:onto the battlefield|into your hand)$/i);
        continue;
      }
    }
    // Finale of Devastation : « Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle. »
    if ((m = /^search your library and\/or graveyard for an? (creature|artifact|enchantment|permanent) card with mana value (\w+) or less and put it (onto the battlefield|into your hand)$/i.exec(s))) {
      const q = amount(m[2]!);
      if (!(typeof q === "number" && Number.isNaN(q))) {
        result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: true, alsoGraveyard: true, mv: { cmp: "le", amount: q } });
        continue;
      }
    }
    // Ashiok's Forerunner, Dragonstorm Forecaster : « Search your library [and/or graveyard] for a card named X [or Y], reveal it, [and] put it into your hand ».
    if ((m = /^search your library( and\/or graveyard)? for a card named (.+?), (?:reveal it, )?(?:and )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
      const names = m[2]!.split(/ or /);
      result.effects.push({ type: "search", types: [], names, to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: true, ...(m[1] ? { alsoGraveyard: true } : {}) });
      continue;
    }
    // The Five Doctors : « Search your library and/or graveyard for up to five Doctor cards, reveal them, and put them into your hand. »
    if ((m = new RegExp(`^search your library( and\\/or graveyard)? for up to ${NUM} ((?:creature|artifact|enchantment|land|[A-Z][a-z]+(?: [A-Z][a-z]+)?)) cards, reveal them, (?:and )?put them (into your hand|onto the battlefield)$`).exec(s.charAt(0).toLowerCase() + s.slice(1))) && typeof amount(m[2]!) === "number" && !/^(Artifact|Creature|Land|Enchantment|Legendary|Basic)$/.test(m[3]!)) {
      result.effects.push({ type: "search", types: [m[3]!.toLowerCase()], to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: true, count: amount(m[2]!) as number, ...(m[1] ? { alsoGraveyard: true } : {}) });
      continue;
    }
    // The Five Doctors : « If ~ was kicked, put those cards onto the battlefield instead of putting them into your hand. » (après le préfixe kicker).
    if (pendingKicked !== null && /^put (?:those cards|them|that card|it) onto the battlefield instead of putting (?:them|it) into your hand$/i.test(s)) {
      const search = [...result.effects].reverse().find((e) => e.type === "search");
      if (search?.type === "search" && search.to === "hand") {
        search.kickedTo = "battlefield";
        continue;
      }
    }
    if (/^if you search your library this way, shuffle$/i.test(s) && result.effects.at(-1)?.type === "search") {
      result.effects.push({ type: "shuffle", ifLibrarySearched: true });
      continue;
    }
    // Aminatou's Augury : après « Exile the top eight cards of your library ».
    if ((m = new RegExp(`^you may put an? (${CARD_TYPE_LIST}) card from among them onto the battlefield$`, "i").exec(s)) && result.effects.at(-1)?.type === "exileTop") {
      result.effects.push({ type: "putExiledLand", types: cardTypeList(m[1]!) });
      continue;
    }
    if (/^until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost$/i.test(s) && result.effects.some((e) => e.type === "exileTop")) {
      result.effects.push({ type: "castExiledPerType" });
      continue;
    }
    // Zimone, Mystery Unraveler : « manifest dread if this is the first time this ability has resolved this turn. Otherwise, you may turn a permanent you control face up. »
    if ((m = /^(.+?) if this is the first time this ability has resolved this turn$/i.exec(s))) {
      const r = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, cardName);
      if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0) {
        for (const e of r.effects) result.effects.push({ ...e, ifFirstResolution: true });
        continue;
      }
    }
    if ((m = /^otherwise, (.+)$/i.exec(s)) && result.effects.at(-1)?.ifFirstResolution) {
      const r = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, cardName);
      if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0) {
        for (const e of r.effects) result.effects.push({ ...e, ifFirstResolution: false });
        continue;
      }
    }
    if ((m = /^(you may )?turn a permanent you control face up$/i.exec(s))) {
      result.effects.push({ type: "turnFaceUpChoose", optional: !!m[1] });
      continue;
    }
    // Hauntwoods Shrieker : « Reveal target face-down permanent. If it's a creature card, you may turn it face up. »
    if (/^reveal target face-down permanent$/i.test(s) && /^if it's a creature card, you may turn it face up\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      const filter: PermanentFilter = { types: [], notTypes: [], faceDown: true };
      result.effects.push({ type: "revealFaceDown", target: target({ label: "permanent face cachée", permanent: filter }), mayTurnUpIfCreature: true });
      followUps.push(/^if it's a creature card, you may turn it face up$/i);
      continue;
    }
    // Brine Elemental : « each opponent skips their next untap step ».
    if ((m = /^(each opponent|target player|target opponent|you) skips? (?:their|your) next untap step$/i.exec(s))) {
      const w = m[1]!.toLowerCase();
      result.effects.push({ type: "skipNextUntap", who: w === "each opponent" ? "opponents" : w === "you" ? "you" : { target: target({ label: w === "target opponent" ? "adversaire" : "joueur", player: true, ...(w === "target opponent" ? { opponent: true } : {}) }) } });
      continue;
    }
    // Koma, Cosmos Serpent : « Tap target permanent. Its activated abilities can't be activated this turn. » (la cible du plus récent effet ciblé).
    if (/^its activated abilities can't be activated this turn$/i.test(s) && result.targets.length > 0 && result.effects.length > 0) {
      result.effects.push({ type: "noActivationsTurn", target: result.targets.length - 1 });
      continue;
    }
    // Cartes « Enduring » : « … return it to the battlefield under its owner's control. It's an enchantment. » (elle n'est plus une créature).
    if ((m = /^it's an (enchantment|artifact|land)$/i.exec(s)) && result.effects.at(-1)?.type === "returnEventCard") {
      const prev = result.effects.at(-1) as Extract<Effect, { type: "returnEventCard" }>;
      prev.setTypes = [m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()];
      continue;
    }
    // Overlord of the Hauntwoods : « create a tapped colorless land token named Everywhere that is every basic land type ».
    if ((m = /^create an? (tapped )?colorless land token named ([A-Z][\w' -]*?) that is every basic land type$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
      result.effects.push({ type: "landToken", name: m[2]!, subtypes: ["Plains", "Island", "Swamp", "Mountain", "Forest"], tapped: !!m[1], count: 1 });
      continue;
    }
    // Yedora, Grave Gardener : « … return it to the battlefield face down … It's a Forest land. » (708.2a : ses caractéristiques face cachée).
    if ((m = /^it's an? (Plains|Island|Swamp|Mountain|Forest) land$/.exec(s.replace(/^It/, "it"))) && result.effects.at(-1)?.type === "returnEventCard" && (result.effects.at(-1) as { faceDown?: boolean }).faceDown) {
      (result.effects.at(-1) as Extract<Effect, { type: "returnEventCard" }>).faceDownAs = { types: ["Land"], subtypes: [m[1]!], power: 0, toughness: 0, notCreature: true };
      continue;
    }
    // Otherworldly Escort : « … return it to the battlefield … It's a Spirit Detective. » (le rappel « It's no longer a Human » est retiré).
    if ((m = /^it's an? ((?:[A-Z][a-z]+ ?)+)$/i.exec(s)) && result.effects.at(-1)?.type === "returnEventCard" && m[1]!.trim().split(" ").every((t) => isCreatureSubtype(t))) {
      (result.effects.at(-1) as Extract<Effect, { type: "returnEventCard" }>).setCreatureTypes = m[1]!.trim().split(" ");
      continue;
    }
    // Sensei's Divining Top : « Draw a card, then put this artifact on top of its owner's library. » (le permanent source de la capacité).
    if ((m = /^put ~ on (top|the bottom) of its owner's library$/i.exec(s))) {
      result.effects.push({ type: "selfToLibrary", position: /top/i.test(m[1]!) ? "top" : "bottom" });
      continue;
    }
    // Green Sun's Zenith : « Shuffle ~ into its owner's library. »
    if (/^shuffle ~ into its owner's library$/i.test(s) && result.effects.length > 0) {
      result.shuffleSelf = true;
      continue;
    }
    // Tuteurs filtrés : « Search your library for a legendary permanent card with mana value less than ~'s power, put that card onto the battlefield » (Sisay).
    if (
      (m = /^search your library for an? (legendary )?(?:(white|blue|black|red|green) )?((?:(?:nonland|land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent)(?: or | )?)+) card with mana value (less than (?:or equal to )?(.+?)|(\w+) or less)(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))
    ) {
      const le = !!m[6] || /or equal to/i.test(m[4]!);
      const q = m[6] ? amount(m[6]) : (/^\w+$/.test(m[5]!) ? amount(m[5]!) : quantityOf(m[5]!, -1));
      const types = m[3]!.toLowerCase().split(/ or | /).filter(Boolean);
      if (q !== null && !(typeof q === "number" && Number.isNaN(q))) {
        result.effects.push({
          type: "search",
          types,
          to: /hand/i.test(m[8]!) ? "hand" : "battlefield",
          reveal: !!m[7],
          ...(m[1] ? { legendary: true } : {}),
          ...(m[2] ? { colors: [COLORS[m[2].toLowerCase()]!] } : {}),
          mv: { cmp: le ? "le" : "lt", amount: q },
        });
        continue;
      }
    }
    // Imperial Recruiter : « Search your library for a creature card with power 2 or less, reveal it, put it into your hand » (force imprimée).
    if ((m = /^search your library for an? (creature) card with (power|toughness) (\d+) or (less|greater),? (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
      result.effects.push({
        type: "search",
        types: [m[1]!.toLowerCase()],
        to: /hand/i.test(m[6]!) ? "hand" : "battlefield",
        reveal: !!m[5],
        stat: { stat: m[2]!.toLowerCase() as "power" | "toughness", cmp: m[4]!.toLowerCase() === "less" ? "le" : "ge", n: parseInt(m[3]!, 10) },
      });
      continue;
    }
    // Fetchlands, Farseek, Rampant Growth, Cultivate, Land Tax : terrains par type ou sous-type.
    const LAND_WORDS = "(?:basic land|land|(?:basic )?(?:plains|island|swamp|mountain|forest))";
    if (
      (m = new RegExp(
        `^search your library for (an?|up to (?:one|two|three)) ((?:${LAND_WORDS})(?:(?:,| or|, or) ${LAND_WORDS})*) cards?( that share a land type)?,? (?:and )?(reveal (?:it|them|those cards), )?(?:then )?put (?:it|that card|them|those cards) (into your hand|onto the battlefield( tapped)?)$`,
        "i",
      ).exec(s))
    ) {
      const words = m[2]!.toLowerCase().split(/,? or |, /).map((w) => w.trim()).filter(Boolean);
      const basic = words.every((w) => w.startsWith("basic "));
      const types = words.every((w) => w === "basic land") ? ["land"] : words.map((w) => w.replace(/^basic /, ""));
      const n = /^up to/i.test(m[1]!) ? (amount(m[1]!.split(" ").at(-1)!) as number) : 1;
      result.effects.push({
        type: "search",
        types,
        to: /hand/i.test(m[5]!) ? "hand" : "battlefield",
        reveal: !!m[4],
        ...(m[6] ? { tapped: true } : {}),
        ...(m[3] ? { sameLandType: true } : {}),
        ...(basic ? { basic: true } : {}),
        ...(n > 1 ? { count: n } : {}),
      });
      continue;
    }
    // The World Tree : « Search your library for any number of God cards, put them onto the battlefield, then shuffle. »
    if ((m = /^search your library for any number of (creature|artifact|enchantment|planeswalker|[A-Z][a-z]+) cards, put them (into your hand|onto the battlefield)$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
      result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[2]!) ? "hand" : "battlefield", reveal: false, anyNumber: true });
      continue;
    }
    // Oreskos Explorer : « Search your library for up to X Plains cards, where X is the number of players who control more lands than you.
    // Reveal those cards, put them into your hand, then shuffle. »
    if ((m = /^search your library for up to X ((?:basic )?(?:land|plains|island|swamp|mountain|forest)) cards, where X is (.+)$/i.exec(s))) {
      const q = quantityOf(m[2]!, -1);
      const next = /^reveal (?:those cards|them), (?:then )?put (?:them|those cards) (into your hand|onto the battlefield( tapped)?)(?:, then shuffle)?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
      if (q && next) {
        const word = m[1]!.toLowerCase();
        result.effects.push({ type: "search", types: [word.replace(/^basic /, "")], to: /hand/i.test(next[1]!) ? "hand" : "battlefield", reveal: true, countAmount: q, ...(/^basic /.test(word) ? { basic: true } : {}), ...(next[2] ? { tapped: true } : {}) });
        followUps.push(/^reveal (?:those cards|them), (?:then )?put (?:them|those cards) (?:into your hand|onto the battlefield(?: tapped)?)$/i);
        continue;
      }
    }
    // Circuitous Route : « Search your library for up to two basic land cards and/or Gate cards, put them onto the battlefield tapped ».
    if ((m = /^search your library for up to (two|three) basic land cards and\/or ([A-Z][a-z]+) cards, put them onto the battlefield( tapped)?$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
      result.effects.push({ type: "search", types: ["land"], basic: true, orTypes: [m[2]!.toLowerCase()], to: "battlefield", reveal: false, count: amount(m[1]!) as number, ...(m[3] ? { tapped: true } : {}) });
      continue;
    }
    // Krosan Verge : « Search your library for a Forest card and a Plains card, put them onto the battlefield tapped » (une recherche par carte).
    if ((m = /^search your library for an? (plains|island|swamp|mountain|forest) card and an? (plains|island|swamp|mountain|forest) card, put them onto the battlefield( tapped)?$/i.exec(s))) {
      for (const t of [m[1]!, m[2]!]) result.effects.push({ type: "search", types: [t.toLowerCase()], to: "battlefield", reveal: false, ...(m[3] ? { tapped: true } : {}) });
      continue;
    }
    // Archdruid's Charm : « Search your library for a creature or land card and reveal it. Put it onto the battlefield tapped if it's a land card.
    // Otherwise, put it into your hand. »
    if (
      (m = /^search your library for an? ([a-z]+(?: or [a-z]+)*) card and reveal it$/i.exec(s)) &&
      /^put it onto the battlefield tapped if it's a land card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      /^otherwise, put it into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
    ) {
      const types = m[1]!.toLowerCase().split(" or ");
      if (types.includes("land") && types.every((t) => ["artifact", "creature", "enchantment", "land", "planeswalker", "instant", "sorcery", "battle"].includes(t))) {
        result.effects.push({ type: "search", types, to: "hand", reveal: true, landToBattlefieldTapped: true });
        followUps.push(/^put it onto the battlefield tapped if it's a land card$/i, /^otherwise, put it into your hand$/i);
        continue;
      }
    }
    // Field of Ruin : « Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles. »
    if ((m = /^each player searches their library for a basic land card, puts it onto the battlefield( tapped)?$/i.exec(s))) {
      result.effects.push({ type: "searchEachBasic", ...(m[1] ? { tapped: true } : {}) });
      if (/^(?:then )?shuffles\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) followUps.push(/^(?:then )?shuffles$/i);
      continue;
    }
    // Fertilid : « Target player searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles. »
    if ((m = /^target player searches their library for (a|up to two|up to three) basic land cards?, puts? (?:it|them) onto the battlefield( tapped)?$/i.exec(s))) {
      const t = target({ label: "joueur", player: true });
      const n = /two/i.test(m[1]!) ? 2 : /three/i.test(m[1]!) ? 3 : 1;
      result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", reveal: false, who: { target: t }, ...(n > 1 ? { count: n } : {}), ...(m[2] ? { tapped: true } : {}) });
      if (/^(?:then )?shuffles\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
        result.effects.push({ type: "shuffle", who: { target: t } });
        followUps.push(/^(?:then )?shuffles$/i);
      }
      continue;
    }
    // Harvest Season : « Search your library for up to X basic land cards, where X is the number of tapped creatures you control, put those cards onto the battlefield tapped ».
    if ((m = /^search your library for up to X basic land cards, where X is (.+?),? put those cards onto the battlefield( tapped)?$/i.exec(s))) {
      const q = quantityOf(m[1]!, -1);
      if (q && typeof q === "object") {
        result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", reveal: true, countAmount: q, ...(m[2] ? { tapped: true } : {}) });
        continue;
      }
    }
    if ((m = /^search your library for up to (two|three) basic land cards, reveal those cards, put one onto the battlefield tapped and the others? into your hand$/i.exec(s))) {
      result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", tapped: true, reveal: true, count: amount(m[1]!) as number, split: true });
      continue;
    }
    // Mogg Fanatic… : « Flip a coin. If you lose the flip, ~ deals 1 damage to you. » est lu d'un bloc (`coinFlipDamage`).
    if (/^flip a coin$/i.test(s) && /^if you lose the flip, ~ deals \d+ damage to you\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) continue;
    if ((m = /^if you lose the flip, ~ deals (\d+) damage to you$/i.exec(s))) {
      result.effects.push({ type: "coinFlipDamage", amount: parseInt(m[1]!, 10) });
      continue;
    }
    // Path to Exile : « Its controller may search their library for a basic land card, put that card onto the battlefield tapped ».
    // Demolition Field : « That land's controller may search … ».
    if ((m = /^(?:its|that (?:land|creature|permanent)'s) controller may search their library for an? (basic land|land) card, put (?:it|that card) onto the battlefield( tapped)?$/i.exec(s)) && result.targets.length > 0) {
      result.effects.push({ type: "search", types: ["land"], to: "battlefield", reveal: true, who: { controllerOf: result.targets.length - 1 }, ...(/^basic/i.test(m[1]!) ? { basic: true } : {}), ...(m[2] ? { tapped: true } : {}) });
      continue;
    }
    // Demolition Field : « You may search your library for a basic land card, put it onto the battlefield, then shuffle. » (701.23b : chercher
    // peut ne rien trouver ; seul le mélange a lieu même si le joueur ne prend rien).
    if ((m = /^you may (search your library for .+)$/i.exec(s))) {
      const r = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, cardName);
      if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 && r.effects.every((e) => e.type === "search")) {
        result.effects.push(...r.effects);
        continue;
      }
    }
    if (/^shuffle$/i.test(s)) {
      const last = result.effects.at(-1);
      result.effects.push({ type: "shuffle", ...(last?.type === "search" && last.who ? { who: last.who } : {}), ...(last?.type === "search" && last.ifPaid ? { ifPaid: true } : {}) });
      continue;
    }
    // Brokers Hideout et les terrains du même cycle : « …, then shuffle and you gain 1 life. »
    if ((m = /^shuffle and you gain (\d+) life$/i.exec(s)) && result.effects.at(-1)?.type === "search") {
      const last = result.effects.at(-1) as { who?: Who };
      result.effects.push({ type: "shuffle", ...(last.who ? { who: last.who } : {}) }, { type: "life", who: "you", amount: parseInt(m[1]!, 10) });
      continue;
    }
    if ((m = /^(target opponent|target player|each opponent) reveals (?:their|his or her) hand$/i.exec(s))) {
      const who: Who = /each/i.test(m[1]!) ? "opponents" : { target: target(playerTarget(m[1]!)) };
      result.effects.push({ type: "revealHand", who });
      continue;
    }
    if ((m = /^choose an? (creature|artifact) card exiled with ~ with mana value X$/i.exec(s)) && /^~ becomes a copy of that card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "becomeCopyExiledWith", types: [m[1]!.toLowerCase()], mvX: true });
      followUps.push(/^~ becomes a copy of that card$/i);
      continue;
    }
    if ((m = /^for each opponent, exile an? (creature|artifact|enchantment|land|planeswalker|nonland) card they revealed this way until ~ leaves the battlefield$/i.exec(s)) && result.effects.at(-1)?.type === "revealHand") {
      result.effects.push({ type: "exileRevealedEach", types: [m[1]!.toLowerCase()] });
      continue;
    }
    // Hideaway : « You may play the exiled card without paying its mana cost (if …). »
    if ((m = /^you may play the exiled card without paying its mana cost(?: if (.+))?$/i.exec(s))) {
      const cond = m[1] ? parseStaticCondition(m[1]) : undefined;
      if (!m[1] || cond) {
        result.effects.push({ type: "playHideaway", ...(cond ? { ifCond: cond } : {}) });
        continue;
      }
    }
    // Mindclaw Shaman : « You may cast an instant or sorcery spell from among those cards without paying its mana cost. » (la main qui vient d'être révélée).
    if ((m = new RegExp(`^you may cast an? ${CARD_TYPE_LIST} spell from among those cards without paying its mana cost$`, "i").exec(s)) && result.effects.at(-1)?.type === "revealHand") {
      const reveal = result.effects.at(-1) as { type: "revealHand"; who: Who };
      result.effects.push({ type: "castFromHandFree", revealedOf: reveal.who, types: m[1]!.toLowerCase().split(/,? or |, /) });
      continue;
    }
    if ((m = /^you choose an? ((?:nonland|creature|planeswalker|artifact|enchantment|instant|sorcery|land)(?: or (?:creature|planeswalker|artifact|enchantment|instant|sorcery|land))* )?card from it$/i.exec(s))) {
      const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
      if (reveal && reveal.type === "revealHand") {
        result.effects.push({ type: "chooseDiscard", who: reveal.who, types: (m[1] ?? "").trim().toLowerCase().split(/ or /).filter(Boolean) });
        continue;
      }
    }
    // Duress, Inquisition of Kozilek, Lay Bare the Heart : « You choose a noncreature, nonland card from it », « a nonland card from it with mana value 3 or less ».
    if ((m = /^you choose an? (?:(.+?) )?card from it(?: with mana value (\d+) or (less|greater))?$/i.exec(s)) && (m[1] || m[2]) && result.effects.some((e) => e.type === "revealHand")) {
      const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
      const base = m[1] ? (/\bpermanent$/i.test(m[1]) ? parsePermanentFilter(m[1]) : parsePermanentFilter(m[1])) : { types: [], notTypes: [] };
      if (reveal && reveal.type === "revealHand" && base) {
        const filter: PermanentFilter = { ...base, ...(/\bpermanent$/i.test(m[1] ?? "") ? { notTypes: [...new Set([...base.notTypes, "instant", "sorcery"])] } : {}) };
        if (m[2]) filter[m[3]!.toLowerCase() === "less" ? "maxManaValue" : "minManaValue"] = parseInt(m[2], 10);
        result.effects.push({ type: "chooseDiscard", who: reveal.who, types: [], filter });
        continue;
      }
    }
    if (/^that player discards that card$/i.test(s) && result.effects.at(-1)?.type === "chooseDiscard") continue;
    // Exchange of Words : deux créatures choisies, puis leurs zones de texte échangées tant que la source reste sur le champ de bataille.
    if ((m = /^choose two target (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        target({ label: permanentLabel(filter), permanent: filter, distinct: true });
        target({ label: permanentLabel(filter), permanent: filter, distinct: true });
        continue;
      }
    }
    if (/^for as long as ~ remains on the battlefield, exchange the text boxes of those creatures$/i.test(s) && result.targets.length >= 2) {
      result.effects.push({ type: "exchangeText", a: result.targets.length - 2, b: result.targets.length - 1 });
      continue;
    }
    // New Blood : « Change the text of that creature by replacing all instances of one creature type with Vampire. »
    if ((m = /^change the text of that creature by replacing all instances of one creature type with ([A-Z][A-Za-z']+)$/i.exec(s))) {
      const take = result.effects.at(-1);
      if (take?.type === "takeControl" && take.target !== undefined) {
        result.effects.push({ type: "replaceCreatureType", target: take.target, to: m[1]! });
        continue;
      }
    }
    const tapped = /^as an additional cost to cast ~, tap an untapped (.+)$/i.exec(s);
    const tapFilter = tapped && parsePermanentFilter(tapped[1]!);
    if (tapFilter) {
      result.tapCost = { ...tapFilter, controller: "you" };
      continue;
    }
    // Heroic Sacrifice : la créature choisie reçoit à la place les blessures destinées à son contrôleur et à ses créatures ; si elle meurt ce tour, ses marqueurs passent à une autre créature.
    if (
      (m = /^choose target (creature you control)$/i.exec(s)) &&
      /^until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead\s*\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const filter = parsePermanentFilter(m[1]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter });
      result.effects.push({ type: "redirectDamageTo", target: t });
      followUps.push(/^until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead\s*$/i);
      if (/^when that creature dies this turn, put its counters on up to one target creature you control and draw a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
        result.effects.push({ type: "grantTrigger", target: t, text: "When ~ dies, put its counters on up to one target creature you control and draw a card." });
        followUps.push(/^when that creature dies this turn, put its counters on up to one target creature you control and draw a card$/i);
      }
      continue;
    }
    // Sevinne's Reclamation : « If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy. »
    if ((m = /^(if ~ was cast from a graveyard, )(you may )?copy ~(?: and (?:you )?may choose (?:a )?new targets? for the copy)?$/i.exec(s))) {
      result.effects.push({ type: "copyThisSpell", ...(m[1] ? { ifCastFromGraveyard: true } : {}), ...(m[2] ? { optional: true } : {}), ...(/new targets?/i.test(s) ? { newTargets: true } : {}) });
      continue;
    }
    // Stalking Leonin : « Exile target creature that's attacking you if it's controlled by the chosen player. »
    if ((m = /^exile (target creature that's attacking you) if it's controlled by the chosen player$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!.replace(/^target /i, ""));
      if (filter) {
        result.effects.push({ type: "exile", target: target({ label: permanentLabel(filter), permanent: filter }), ifSecretPlayer: true });
        continue;
      }
    }
    // Hot Pursuit : « Suspect target creature … As long as this enchantment remains on the battlefield, that creature is also goaded. »
    if (/^as long as ~ remains on the battlefield, that creature is also goaded$/i.test(s) && result.effects.at(-1)?.type === "suspect") {
      (result.effects.at(-1) as Extract<Effect, { type: "suspect" }>).goadWhileSource = true;
      continue;
    }
    // Gideon's Sacrifice : « Choose a creature or planeswalker you control. All damage that would be dealt this turn to you and permanents you control
    // is dealt to the chosen permanent instead. » (choix sans ciblage).
    const gideonNext = /^all damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead\s*\.?$/i;
    if ((m = /^choose an? (creature or planeswalker you control)$/i.exec(s)) && gideonNext.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        const t = target({ label: permanentLabel(filter), permanent: filter, choice: true });
        result.effects.push({ type: "redirectDamageTo", target: t, permanents: true });
        followUps.push(/^all damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead\s*$/i);
        continue;
      }
    }
    // Hunted by The Family : « Choose up to four target creatures you don't control. » (les cibles servent aux phrases suivantes).
    if ((m = new RegExp(`^choose up to ${NUM} target (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && (amount(m[1]!) as number) >= 2 && (amount(m[1]!) as number) <= 5) {
      const filter = parsePermanentFilter(m[2]!);
      if (filter) {
        const first = result.targets.length;
        for (let i = 0; i < (amount(m[1]!) as number); i++) target({ label: permanentLabel(filter), permanent: filter, upTo: true });
        chosenGroup = Array.from({ length: (amount(m[1]!) as number) }, (_, i) => first + i);
        continue;
      }
    }
    let mx2: RegExpExecArray | null;
    // Combustible Gearhulk : « Target opponent may have you draw three cards. If the player doesn't, you mill three cards, then ~ deals damage
    // to that player equal to the total mana value of those cards. » : l'adversaire choisit l'une des deux branches (pas un choix scélérat).
    if ((m = /^(?:then )?target opponent may have you (.+)$/i.exec(s)) && (mx2 = /^if (?:the player|that player|they) (?:doesn't|don't), (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
      const read = (t: string) => {
        const r = parseSpellEffects(`${t.charAt(0).toUpperCase()}${t.slice(1)}.`.replace(/^You (draw|mill|create|gain)\b/, (_, v: string) => v.charAt(0).toUpperCase() + v.slice(1)), cardName);
        return r.unknown.length === 0 && r.targets.length === 0 ? r.effects : null;
      };
      const yes = read(m[1]!);
      // « …, then ~ deals damage to that player … » : la suite (coupée en phrase) appartient à la même branche.
      const more = sentences[sentences.indexOf(sentence) + 2] ?? "";
      const tail = /\b(?:that player|those cards)\b/i.test(more) ? more.replace(/\.$/, "") : "";
      const noText = `${mx2[1]!}${tail ? `. ${tail}` : ""}`.replace(/\bthat player\b/gi, "~TARGET~").replace(/^(.*\bmill\b.*)\bthe total mana value of those cards\b/i, "$1the total mana value of the cards milled this way");
      const no = (() => {
        const r = parseSpellEffects(`${noText.charAt(0).toUpperCase()}${noText.slice(1)}.`.replace(/~TARGET~/g, "target opponent"), cardName);
        return r.unknown.length === 0 && r.targets.length <= 1 && r.targets.every((t) => t.player && t.opponent) ? r.effects : null;
      })();
      if (yes && no) {
        const t = target({ label: "adversaire", player: true, opponent: true });
        const index = result.effects.length;
        const remap = (e: Effect): Effect => JSON.parse(JSON.stringify(e), (k, v) => (k === "target" && v === 0 ? t : v));
        result.effects.push({ type: "villainousChoice", facing: { target: t }, labels: [`you ${m[1]!}`, `${mx2[1]!}${tail ? `, then ${tail}` : ""}`], notVillainous: true });
        for (const e of yes) result.effects.push({ ...e, villain: { index, option: 0 } });
        for (const e of no) result.effects.push({ ...remap(e), villain: { index, option: 1 } });
        followUps.push(new RegExp(`^${escapeRe(mx2[0].replace(/\.$/, ""))}$`, "i"));
        if (tail) followUps.push(new RegExp(`^${escapeRe(tail)}$`, "i"));
        continue;
      }
    }
    // « For each of them, that creature's controller faces a villainous choice — That creature becomes …, or you create a token that's a copy of it. » :
    // un choix par cible, fait par son contrôleur ; « that creature » / « it » = cette cible.
    if ((m = /^for each of them, that creature's controller faces a villainous choice — (.+)$/i.exec(s)) && chosenGroup.length > 0) {
      const asTarget = m[1]!.replace(/\bthat creature\b/gi, "target creature").replace(/\bcopy of it\b/gi, "copy of target creature");
      const cuts = [...asTarget.matchAll(/, or /gi)].map((x) => x.index!);
      const read = (t: string) => {
        const r = parseSpellEffects(`${t.charAt(0).toUpperCase()}${t.slice(1).replace(/^you create\b/i, "create")}.`, cardName);
        return r.unknown.length === 0 && r.targets.length === 1 && r.effects.length > 0 ? r.effects : null;
      };
      const split = cuts.map((at) => [read(asTarget.slice(0, at)), read(asTarget.slice(at + 5).replace(/^you create\b/i, "create"))] as const).find(([a, b]) => a && b);
      if (split) {
        const labels: [string, string] = [m[1]!.slice(0, cuts[0]), m[1]!.slice(cuts[0]! + 5)];
        const remap = (e: Effect, t: number): Effect => JSON.parse(JSON.stringify(e), (k, v) => (k === "target" && v === 0 ? t : v));
        for (const t of chosenGroup) {
          const index = result.effects.length;
          result.effects.push({ type: "villainousChoice", facing: { controllerOf: t }, labels });
          for (const [k, opt] of split.entries()) for (const e of opt!) result.effects.push({ ...remap(e, t), villain: { index, option: k } });
        }
        continue;
      }
    }
    // The Curse of Fenric : « Target nontoken creature becomes a 6/6 legendary Horror creature named Fenric and loses all abilities. » (pour toujours, 611.2).
    if ((m = /^target (.+?) becomes an? (\d+)\/(\d+) (legendary )?([A-Z][a-z]+) creature named ([A-Z][\w' -]*) and loses all abilities$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
      const filter = parsePermanentFilter(m[1]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter });
      result.effects.push({ type: "animate", target: t, power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), subtypes: [m[5]!], keywords: [], forever: true, setTypes: true, loseAbilities: true, name: m[6]!, ...(m[4] ? { legendary: true } : {}) });
      continue;
    }
    // Hunted by The Family : « Target creature becomes a 1/1 white Human creature and loses all abilities » (sans durée : pour toujours, 611.2).
    if ((m = /^target creature becomes an? (\d+)\/(\d+) (white|blue|black|red|green) ([A-Z][a-z]+) creature and loses all abilities$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
      const letters: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
      const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } });
      result.effects.push({ type: "animate", target: t, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), colors: [letters[m[3]!]!], subtypes: [m[4]!], keywords: [], forever: true, setTypes: true, loseAbilities: true });
      continue;
    }
    // Calamity, Galloping Inferno : « choose a nonlegendary creature that saddled it this turn and create a tapped and attacking token that's a copy of it.
    // Sacrifice that token at the beginning of the next end step. Repeat this process once. »
    if (/^choose a nonlegendary creature that saddled (?:it|~) this turn and create a tapped and attacking token that's a copy of it$/i.test(s) && /^sacrifice that token at the beginning of the next end step\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      const repeat = /^repeat this process once\.?$/i.test(sentences[sentences.indexOf(sentence) + 2]?.trim() ?? "");
      result.effects.push({ type: "copySaddler", times: repeat ? 2 : 1 });
      followUps.push(/^sacrifice that token at the beginning of the next end step$/i);
      if (repeat) followUps.push(/^repeat this process once$/i);
      continue;
    }
    // Wyll's Reversal : « Choose target spell or ability with one or more targets » ; Radiant Performer : « … that targets only a single permanent or player ».
    if ((m = /^choose target (.+? (?:spell|ability)) (with one or more targets|that targets only a single permanent or player)$/i.exec(s)) && stackObjectSpec(m[1]!)) {
      const spec = stackObjectSpec(m[1]!)!;
      target({ ...spec, ...(/^with/i.test(m[2]!) ? { withTargets: true } : { onlyPermanentOrPlayer: true }) });
      continue;
    }
    // Wyll's Reversal : « You may choose new targets for that spell or ability » (la cible de la phrase « Choose target … », 115.7).
    if (/^you may choose new targets for that spell or ability$/i.test(s) && result.targets.at(-1)?.stackAbility) {
      result.effects.push({ type: "changeTargets", target: result.targets.length - 1 });
      continue;
    }
    // Wyll's Reversal : « Then copy it. You may choose new targets for the copy. » (l'objet dont les cibles viennent de changer).
    if (/^(?:then )?copy it$/i.test(s) && result.effects.at(-1)?.type === "changeTargets") {
      result.effects.push({ type: "copyStackSpell", target: (result.effects.at(-1) as Extract<Effect, { type: "changeTargets" }>).target, times: 1 });
      continue;
    }
    // Radiant Performer : « Copy that spell or ability for each other permanent or player the spell or ability could target.
    // Each copy targets a different one of those permanents and players. »
    if (/^copy that spell or ability for each other permanent or player the spell or ability could target$/i.test(s) && result.targets.at(-1)?.onlyPermanentOrPlayer) {
      result.effects.push({ type: "copyForEachOtherTarget", target: result.targets.length - 1 });
      followUps.push(/^each copy targets a different one of those permanents and players$/i);
      continue;
    }
    if ((m = /^choose target (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        target({ label: permanentLabel(filter), permanent: filter });
        continue;
      }
    }
    // Subterfuge : « target creature gains flying and "Whenever this creature deals combat damage…" until end of turn ».
    if ((m = /^target creature gains ([a-z ]+?) and "((?:When|Whenever) .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
      const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } });
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[1]!) }, { type: "grantTrigger", target: t, text: `${m[2]!}.` });
      continue;
    }
    // Improvisation Capstone.
    if ((m = /^exile cards from the top of your library until you exile cards with total mana value (\d+) or greater$/i.exec(s))) {
      result.effects.push({ type: "exileUntilTotalMv", mv: parseInt(m[1]!, 10) });
      continue;
    }
    if (/^you may cast any number of spells from among them without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "exileUntilTotalMv") {
      result.effects.push({ type: "castAmongExiled" });
      continue;
    }
    // Paradigme : « Then exile this spell. After you first resolve a spell with this name, you may cast a copy of it from exile … » (texte de rappel retiré).
    if (/^paradigm$/i.test(s)) {
      result.paradigm = true;
      result.exileSelf = true;
      continue;
    }
    if (/^(?:you may )?cast a copy of that card without paying its mana cost$/i.test(s) && result.effects.length === 0) {
      result.effects.push({ type: "castCopyEventCard" });
      continue;
    }
    // Dissipate : « If that spell is countered this way, exile it instead of putting it into its owner's graveyard. » ; Hinder : « …put it on top of its owner's library instead of into that player's graveyard. »
    if ((m = /^if that spell is countered this way, (exile it instead of putting it into its owner's graveyard|put it (?:on top of its owner's library|into its owner's library on top) instead of (?:putting it )?into (?:its owner's|that player's) graveyard)$/i.exec(s))) {
      const last = result.effects.at(-1);
      if (last?.type === "counter") {
        last.instead = /^exile/i.test(m[1]!) ? "exile" : "libraryTop";
        continue;
      }
    }
    // Fiery Temper-like, Kolaghan's Command-like : « If that creature would die this turn, exile it instead. » (la cible de l'effet précédent, 614.1a).
    if (/^if (?:that|target) (?:creature|creature or planeswalker|permanent|planeswalker) would die this turn, exile it instead$|^if a (?:creature|permanent) dealt damage (?:this way|by ~) would die this turn, exile it instead$/i.test(s)) {
      const last = result.effects.at(-1);
      // Anger of the Gods, Underworld Fires : chaque créature blessée par les blessures de groupe qui précèdent.
      if (last?.type === "damageGroup" && /dealt damage/i.test(s)) {
        last.exileIfDies = true;
        continue;
      }
      // « dealt damage this way » : chaque cible blessée par les effets qui précèdent (Serpentine Spike, Torch the Tower).
      if (/dealt damage/i.test(s)) {
        const hurt = [...new Set(result.effects.flatMap((e) => (e.type === "damage" && typeof e.target === "number" ? [e.target] : [])))];
        if (hurt.length > 0) {
          for (const target of hurt) result.effects.push({ type: "exileIfDies", target, ifDealt: true });
          continue;
        }
      }
      // « that creature » : la cible du plus récent effet ciblé (Narset's Rebuke : « Add {U}{R}{W} » entre les deux).
      const aimed = [...result.effects].reverse().find((e) => "target" in e && typeof e.target === "number");
      if (!/dealt damage/i.test(s) && aimed && "target" in aimed && typeof aimed.target === "number") {
        result.effects.push({ type: "exileIfDies", target: aimed.target });
        continue;
      }
    }
    // 614.1a jusqu'à la fin du tour : « If a source you control would deal damage this turn, it deals double that damage instead » (Insult, Goblin Goliath, The Flame of Keld III).
    {
      const dm = /^if /i.test(s) ? parseDamageModify(s) : null;
      if (dm?.turn && !dm.mod.source.self && !dm.mod.source.attached && !dm.mod.to?.card?.self && !dm.mod.to?.card?.attached && dm.mod.to?.player !== "enchanted") {
        result.effects.push({ type: "damageModifyTurn", mod: dm.mod });
        continue;
      }
    }
    // 614.11 « The next time you would draw a card this turn, you gain 5 life / create a 2/2 green Bear creature token instead » (Words of
    // Worship, Words of Wilding) : seulement des effets sans cible ni choix (exécutés pendant la pioche, 614.11a).
    if ((m = /^the next time you would draw a card this turn, (?:instead (.+)|(.+) instead)$/i.exec(s))) {
      const inner = parseSpellEffects(`${m[1] ?? m[2]}.`, cardName);
      if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0 && inner.effects.every((e) => DRAW_SHIELD_SAFE.has(e.type))) {
        result.effects.push({ type: "drawShield", effects: inner.effects, label: drawShieldLabel(inner.effects) });
        continue;
      }
    }
    // Gather Specimens : remplacement d'arrivée jusqu'à la fin du tour, appliqué par `entryReplacement` (616.1b).
    if (/^if a creature would enter the battlefield under an opponent's control this turn, it enters under your control instead$/i.test(s)) {
      result.effects.push({ type: "enterControlTurn" });
      continue;
    }
    // « If a creature an opponent controls would die this turn, exile it instead » (Malicious Eclipse) ; Nexus of Fate : « If ~ would be put
    // into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead » (remplacement de soi-même lu par `moveCardTo`).
    {
      const gr = /^if /i.test(s) ? parseGraveyardReplace(s) : null;
      if (gr?.turn && !gr.rep.self && !gr.rep.damagedBy) {
        result.effects.push({ type: "graveyardReplaceTurn", rep: gr.rep });
        continue;
      }
      if (gr && !gr.turn && gr.rep.self && gr.rep.anywhere) continue;
    }
    // Power Pack : « exile target instant or sorcery card from your graveyard chosen at random ».
    if ((m = /^exile target (instant or sorcery|instant|sorcery) card from your graveyard chosen at random$/i.exec(s))) {
      const types = m[1]!.toLowerCase().split(" or ");
      const t = target({ label: `carte ${types.map((x) => (x === "instant" ? "d'éphémère" : "de rituel")).join(" ou ")} de ton cimetière (au hasard)`, graveyard: { types, whose: "you" }, random: true });
      result.effects.push({ type: "exileGraveyardCard", target: t });
      continue;
    }
    // Gallifrey Stands : « Then if you control thirteen or more Doctors, you win the game. » (la condition « if you control … » est lue plus haut, `ifControls`).
    if (/^you win the game$/i.test(s) && pendingIf && pendingIf.from === result.effects.length) {
      result.effects.push({ type: "winIf", always: true });
      continue;
    }
    // Trial of a Time Lord : « If guilty gets more votes, the owner of each card exiled with this Saga puts that card on the bottom of their library. » (après le vote, `ifVote`).
    if (/^the owner of each card exiled with (?:~|this saga|this enchantment|this artifact|this creature) puts that card on the bottom of their library$/i.test(s)) {
      result.effects.push({ type: "exiledWithToBottom" });
      continue;
    }
    // The Sea Devils : « Until end of turn, whenever a Salamander deals combat damage to a player, it deals that much damage to target creature that player controls. »
    // (capacité déclenchée retardée valable ce tour, 603.7c ; ses cibles sont choisies quand elle se déclenche).
    if ((m = /^until end of turn, (whenever .+?), (.+)$/i.exec(s)) && !/\b(?:~|he|she|you activate|a player taps)\b/i.test(m[1]!)) {
      const text = `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}, ${m[2]!}.`;
      const ability = parsePermanentAbilities(text, cardName);
      if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0) {
        result.effects.push({ type: "delayedTrigger", text, once: false });
        continue;
      }
    }
    // Capacités retardées jusqu'à la fin du tour (603.7c) : « When that creature dies this turn, … » (la créature ciblée), « Whenever a creature dies this turn, … ».
    if ((m = /^(When|Whenever) (that creature|an? (?:[\w-]+ )*creature(?: you control| an opponent controls)?) dies this turn, (.+)$/i.exec(s))) {
      const that = /^that creature$/i.test(m[2]!);
      const targetIndex = result.targets.length - 1;
      const spec = result.targets[targetIndex];
      const text = `Whenever ${that ? "a creature" : m[2]!.replace(/^A/, "a")} dies, ${m[3]!}.`;
      const ability = parsePermanentAbilities(text, cardName);
      if ((!that || spec?.permanent) && ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.condition.on === "dies") {
        result.effects.push({ type: "delayedTrigger", text, once: m[1]!.toLowerCase() === "when", ...(that ? { target: targetIndex } : {}) });
        continue;
      }
    }
    // Great Train Heist : « Choose target opponent. Whenever a creature you control deals combat damage to that player this turn, create a tapped Treasure token. »
    if (/^choose target opponent$/i.test(s)) {
      const next = (sentences[sentences.indexOf(sentence) + 1] ?? "").trim();
      const dm = /^(Whenever) (a creature you control) deals combat damage to that player this turn, (.+?)\.?$/i.exec(next);
      if (dm) {
        const text = `Whenever ${dm[2]!} deals combat damage to a player, ${dm[3]!}.`;
        const ability = parsePermanentAbilities(text, cardName);
        if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
          const t = target(playerTarget("target opponent"));
          result.effects.push({ type: "delayedTrigger", text, once: false, targetPlayer: t });
          followUps.push(/^whenever a creature you control deals combat damage to that player this turn, .+$/i);
          continue;
        }
      }
    }
    // 603.7c, forme générale : « Whenever a creature you control deals combat damage to a player this turn, time travel » (The Girl in the Fireplace).
    if ((m = /^(When|Whenever) ((?:an?|one or more) [^,]+?) this turn, (.+)$/i.exec(s)) && !/\b(?:that|those|it|its)\b/i.test(m[2]!)) {
      const text = `${m[1]!} ${m[2]!}, ${m[3]!}.`;
      const ability = parsePermanentAbilities(text, cardName);
      if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
        result.effects.push({ type: "delayedTrigger", text, once: m[1]!.toLowerCase() === "when" });
        continue;
      }
    }
    // Animate Dead : « it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with ~."
    // Return enchanted creature card to the battlefield under your control and attach ~ to it. »
    // Necromancy : « it becomes an Aura with "enchant creature put onto the battlefield with ~." Put target creature card from a graveyard
    // onto the battlefield under your control and attach ~ to it. »
    {
      // (la phrase citée garde son point : les deux phrases arrivent ensemble, ou séparées selon le découpage)
      const joined = /^it (loses "enchant creature card in a graveyard" and gains|becomes an Aura with) "enchant creature put onto the battlefield with ~\.?"\.?(?: (.+))?$/i.exec(s);
      const restText = joined ? (joined[2] ?? sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/^"\s*/, "").replace(/\.$/, "") : "";
      const becomeAura = !!joined && /^becomes/i.test(joined[1]!);
      let mm: RegExpExecArray | null;
      if (joined && !becomeAura && /^return enchanted creature card to the battlefield under your control and attach ~ to it$/i.test(restText)) {
        result.effects.push({ type: "reanimateAttach" });
        if (!joined[2]) followUps.push(/^"?\s*return enchanted creature card to the battlefield under your control and attach ~ to it$/i);
        continue;
      }
      const gy = joined && becomeAura && (mm = /^put (target .+? card from a graveyard) onto the battlefield under your control and attach ~ to it$/i.exec(restText)) ? parseGraveyardTarget(mm[1]!) : null;
      if (gy) {
        const t = target({ label: graveyardLabel(gy), graveyard: gy });
        result.effects.push({ type: "reanimateAttach", target: t, becomeAura: true });
        if (!joined![2]) followUps.push(/^"?\s*put target .+? card from a graveyard onto the battlefield under your control and attach ~ to it$/i);
        continue;
      }
    }
    if (/^the controller of the creature put onto the battlefield with ~ sacrifices it$/i.test(s)) {
      result.effects.push({ type: "sacrificeReanimated" });
      continue;
    }
    // Mana Drain : « At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value. » (capacité retardée, 603.7 ;
    // la valeur de mana du sort ciblé est lue au début de la résolution, X compris, 202.3e).
    if ((m = /^at the beginning of your next main phase, add an amount of \{([WUBRGC])\} equal to that spell's mana value$/i.exec(s)) && result.targets.at(-1)?.spell) {
      result.effects.push({ type: "delayedManaNextMain", mana: m[1]!.toUpperCase(), amount: { q: { manaValueOf: result.targets.length - 1 } } });
      continue;
    }
    // Archangel Avacyn : « transform ~ at the beginning of the next upkeep » (capacité retardée, 603.7 : au prochain entretien, quel qu'en soit le joueur actif).
    if (/^transform ~ at the beginning of the next upkeep$/i.test(s)) {
      result.effects.push({ type: "delayedNextUpkeep", who: "you", body: "transform ~" });
      continue;
    }
    // Arcane Denial : « Its controller may draw up to two cards at the beginning of the next turn's upkeep. » / « You draw a card at the beginning of … ».
    if ((m = /^(its controller|you) (.+) at the beginning of the next turn's upkeep$/i.exec(s)) && (/^you$/i.test(m[1]!) || result.targets.length > 0)) {
      const you = /^you$/i.test(m[1]!);
      // « may draw up to N » : « up to » laisse déjà le choix de 0 carte.
      const body = `${you ? "you" : "that player"} ${m[2]!.replace(/^may draw up to /i, you ? "draw up to " : "draws up to ")}`;
      const ability = parsePermanentAbilities(`At the beginning of your upkeep, ${body}.`, cardName);
      if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0) {
        result.effects.push({ type: "delayedNextUpkeep", who: you ? "you" : { controllerOf: result.targets.length - 1 }, body });
        continue;
      }
    }
    if (/^at the beginning of your next upkeep, you may cast that card without paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "exileGraveyardCard") {
      result.effects.push({ type: "delayedCastExiled", target: (result.effects.at(-1) as Extract<Effect, { type: "exileGraveyardCard" }>).target });
      continue;
    }
    // Jace, Telepath Unbound : « You may cast target instant or sorcery card from your graveyard this turn. »
    if ((m = /^you may cast (target .+? card) from your graveyard this turn$/i.exec(s)) && parseGraveyardTarget(`${m[1]!} from your graveyard`)) {
      const filter = parseGraveyardTarget(`${m[1]!} from your graveyard`)!;
      result.effects.push({ type: "castFromGraveyardTurn", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      continue;
    }
    // Diluvian Primordial : « for each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost ».
    if ((m = /^for each opponent, you may cast up to one target (.+? card) from that player's graveyard without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(`target ${m[1]!} from an opponent's graveyard`)) {
      const filter = parseGraveyardTarget(`target ${m[1]!} from an opponent's graveyard`)!;
      result.effects.push({ type: "castGraveyardFree", target: target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, perOpponent: true }), each: true });
      continue;
    }
    // Torrential Gearhulk : « You may cast target instant card from your graveyard without paying its mana cost. » (lancé pendant la résolution).
    if ((m = /^(?:you may )?cast (target .+) without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
      const filter = parseGraveyardTarget(m[1]!)!;
      if (!filter.types.includes("land") || filter.types.length > 1) {
        result.effects.push({ type: "castGraveyardFree", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
        continue;
      }
    }
    if (/^if (?:that spell|a spell cast this way) would be put into (?:your|a|their|its owner.s) graveyard, exile it instead$/i.test(s)) {
      const last = result.effects.at(-1);
      if (last?.type === "delayedCastExiled" || last?.type === "castEventCardFree" || last?.type === "castGraveyardFree" || last?.type === "castFromGraveyardTurn") {
        last.exileInstead = true;
        continue;
      }
    }
    // Chandra, Torch of Defiance : « Exile the top card of your library. You may cast that card. If you don't, Chandra deals 2 damage to each opponent. »
    // Lancée pendant la résolution (608.2g, en payant ses coûts) ; la phrase suivante s'applique si le joueur y renonce.
    if (/^you may cast that card$/i.test(s) && result.effects.at(-1)?.type === "exileTop" && /^if you don't, (.+)$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "")) {
      const rest = /^if you don't, (.+)$/i.exec(sentences[sentences.indexOf(sentence) + 1]!.trim().replace(/\.$/, ""))![1]!;
      const alt = parseSpellEffects(`${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`, "~");
      if (alt.unknown.length === 0 && alt.targets.length === 0 && alt.effects.length > 0) {
        result.effects.push({ type: "castThatExiledFree", paying: true, ifNotCast: alt.effects });
        followUps.push(/^if you don't, .+$/i);
        continue;
      }
    }
    if (/^(?:you may )?cast that card without paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "revealUntil" && (result.effects.at(-1) as { to?: string }).to === "exile") {
      result.effects.push({ type: "castThatExiledFree" });
      continue;
    }
    // Amped Raptor : « You may cast that card by paying an amount of {E} equal to its mana value rather than paying its mana cost. » (coût alternatif, 118.9).
    if (/^(?:you may )?cast that card by paying an amount of \{E\} equal to its mana value rather than paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "revealUntil" && (result.effects.at(-1) as { to?: string }).to === "exile") {
      result.effects.push({ type: "castThatExiledFree", energyForMv: true });
      continue;
    }
    if (/^(?:you may )?cast that card without paying its mana cost$/i.test(s) && result.effects.length === 0) {
      result.effects.push({ type: "castEventCardFree" });
      continue;
    }
    // Human Torch : « until end of turn, whenever he deals combat damage to an opponent, he deals that much damage to each other opponent ».
    if (/^until end of turn, whenever (?:he|she|it|~) deals combat damage to an opponent, (?:he|she|it|~) deals that much damage to each other opponent$/i.test(s)) {
      result.effects.push({ type: "grantTriggerSelf", text: "Whenever ~ deals combat damage to an opponent, ~ deals that much damage to each other opponent." });
      continue;
    }
    // Glimpse of Nature : « Whenever you cast a creature spell this turn, draw a card. »
    if ((m = /^whenever you cast an? (creature|artifact|enchantment|instant|sorcery|planeswalker) spell this turn, (.+)$/i.exec(s))) {
      const body = parseSpellEffects(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), "~");
      if (body.unknown.length === 0 && body.targets.length === 0 && body.effects.length > 0) {
        result.effects.push({ type: "castTriggerThisTurn", types: [m[1]!.toLowerCase()], text: `Whenever you cast ${/^[aeiou]/i.test(m[1]!) ? "an" : "a"} ${m[1]!.toLowerCase()} spell, ${m[2]!}.` });
        continue;
      }
    }
    // Okoye : « Whenever that creature attacks the monarch this turn, it gains double strike and trample until end of turn. »
    if ((m = /^whenever that creature attacks the monarch this turn, (?:it|that creature) (.+)$/i.exec(s)) && result.targets.length > 0) {
      result.effects.push({ type: "grantTrigger", target: result.targets.length - 1, text: `Whenever ~ attacks the monarch, ~ ${m[1]!}.` });
      continue;
    }
    // Strength of Will, Supernatural Stamina : « Until end of turn, target creature [you control] gets +2/+0 and gains deathtouch and "When ~ dies, return it to the battlefield…" »
    // (bonus numérique et mots-clés facultatifs, puis une capacité déclenchée donnée entre guillemets, ou seulement des mots-clés).
    if ((m = /^until end of turn, target creature( you control)? (.+?)(?: and)?(?: "((?:When|Whenever) [^"]+?)\.?")?\.?$/i.exec(sentence.trim())) && (m[3] || /^gets /i.test(m[2]!))) {
      const mod = /^(?:gets ([+-]\d+)\/([+-]\d+))?(?:,? and |, )?(?:gains (.+))?$/i.exec(m[2]!.replace(/(?: and)? gains$/i, "").trim());
      const kws = mod?.[3] ? keywordList(mod[3]) : [];
      const plainKeywords = kws.every((k) => /^[a-z]+(?: strike)?$/.test(k) && !/^(?:all|the|its|your)$/.test(k));
      if (mod && (mod[1] || kws.length > 0 || m[3]) && plainKeywords) {
        const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [], ...(m[1] ? { controller: "you" as const } : {}) } });
        result.effects.push({ type: "pumpTarget", target: t, power: mod[1] ? parseInt(mod[1], 10) : 0, toughness: mod[2] ? parseInt(mod[2], 10) : 0, keywords: kws });
        if (m[3]) result.effects.push({ type: "grantTrigger", target: t, text: `${m[3]}.` });
        continue;
      }
    }
    // Time Reaper : « put target face-up card they own in exile on the bottom of their library. If you do, you gain 3 life. »
    if (/^put target face-up card (?:they|that player) owns? in exile on the bottom of (?:their|its owner's) library$/i.test(s)) {
      const gain = /^if you do, you gain (\d+) life\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "");
      result.effects.push({ type: "exiledToBottom", target: target({ label: "carte face visible en exil de ce joueur", exiledOfEvent: true }), ...(gain ? { gainLife: parseInt(gain[1]!, 10) } : {}) });
      if (gain) followUps.push(/^if you do, you gain \d+ life$/i);
      continue;
    }
    // Vislor Turlough : « You may have an opponent gain control of it. If you do, it's goaded for as long as they control it. » (701.15 :
    // provoquée par son ancien contrôleur tant que l'adversaire choisi la contrôle).
    if (/^(?:you may )?have an opponent gain control of (?:it|~)$/i.test(s) && /^if you do, (?:it's|~ is) goaded for as long as they control (?:it|~)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      result.effects.push({ type: "donateSelfGoaded" });
      followUps.push(/^if you do, (?:it's|~ is) goaded for as long as they control /i);
      continue;
    }
    // Lavaclaw Reaches : « Until end of turn, ~ becomes a 2/2 black and red Elemental creature with "{X}: This creature gets +X/+0 until end of turn."
    // It's still a land. » : l'animation, puis la capacité entre guillemets donnée jusqu'à la fin du tour (couche 6).
    if ((m = /^(until end of turn, ~ becomes an? .+? creature) with "([^"]+?)\.?"\s*(it's still a land\.?)?$/i.exec(sentence.trim()))) {
      const base = parseSpellEffects(`${m[1]!}.${m[3] ? " It's still a land." : ""}`, cardName);
      const text = `${m[2]!.replace(/(^|: )~/g, "$1This creature").replace(/~/g, "this creature")}.`;
      const granted = parsePermanentAbilities(text, cardName);
      const one = granted.unknown.length === 0 && granted.statics.length === 0 && granted.triggers.length + granted.activated.length === 1 && [...granted.triggers, ...granted.activated].every((a) => a.effects.unknown.length === 0);
      if (one && base.unknown.length === 0 && base.targets.length === 0 && base.effects.length === 1 && base.effects[0]!.type === "animate") {
        result.effects.push(base.effects[0]!, { type: "grantTriggerSelf", text });
        continue;
      }
    }
    // Summon: Primal Odin : « This creature gains "Whenever this creature deals combat damage to a player, that player loses the game." » (sans durée).
    if ((m = /^~ gains "((?:When(?:ever)?|At) .+?)\.?"\.?$/i.exec(sentence.trim()))) {
      const granted = parsePermanentAbilities(`${m[1]!}.`, cardName);
      if (granted.triggers.length === 1 && granted.unknown.length === 0 && granted.triggers[0]!.effects.unknown.length === 0) {
        result.effects.push({ type: "grantTriggerSelf", text: `${m[1]!}.`, forever: true });
        continue;
      }
    }
    if ((m = /^until end of turn, (.+? you control) gain "(When(?:ever)? .+?)\.?"\.?$/i.exec(sentence.trim()) ?? /^(.+? you control) gain "(When(?:ever)? .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
      const filter = parsePermanentFilter(m[1]!);
      const text = selfToTilde(`${m[2]!}.`, cardName);
      const granted = parsePermanentAbilities(text, cardName);
      if (filter && granted.triggers.length === 1 && granted.unknown.length === 0 && granted.triggers[0]!.effects.unknown.length === 0) {
        result.effects.push({ type: "grantTriggerAll", filter, text });
        continue;
      }
    }
    // Time Lord Regeneration : « Until end of turn, target Time Lord you control gains "When ~ dies, …" » (filtre quelconque, durée avant ou après).
    if ((m = /^until end of turn, (that creature|target [^"]+?) gains "(When(?:ever)? .+?)\.?"\.?$/i.exec(sentence.trim()) ?? /^(target [^"]+?) gains "(When(?:ever)? .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
      const tf = /^target (.+)$/i.exec(m[1]!);
      const filter = tf ? (/^creature$/i.test(tf[1]!) ? { types: ["creature"], notTypes: [] } : parsePermanentFilter(tf[1]!)) : undefined;
      const t = tf ? (filter ? target({ label: permanentLabel(filter), permanent: filter }) : -1) : result.targets.length - 1;
      if (t >= 0) {
        result.effects.push({ type: "grantTrigger", target: t, text: `${m[2]!}.` });
        continue;
      }
    }
    // The Seventh Doctor : « choose a card in your hand. Defending player guesses whether that card's mana value is greater than the number of
    // artifacts you control. If they guessed wrong, you may cast it without paying its mana cost. If you don't cast a spell this way, investigate. »
    if (/^choose a card in your hand$/i.test(s)) {
      const i = sentences.indexOf(sentence);
      const guess = /^defending player guesses whether that card's mana value is greater than the number of (.+?)\.?$/i.exec(sentences[i + 1]?.trim() ?? "");
      const wrong = /^if they guessed wrong, you may cast it without paying its mana cost\.?$/i.test(sentences[i + 2]?.trim() ?? "");
      const els = /^if you don't cast a spell this way, (.+?)\.?$/i.exec(sentences[i + 3]?.trim() ?? "");
      const filter = guess ? parsePermanentFilter(guess[1]!) : null;
      const rest = els ? parseSpellEffects(`${els[1]!.charAt(0).toUpperCase()}${els[1]!.slice(1)}.`, cardName) : null;
      if (filter && wrong && rest && rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
        result.effects.push({ type: "guessHandCard", count: filter, ifNotCast: rest.effects });
        followUps.push(/^defending player guesses whether that card's mana value is greater than the number of .+$/i, /^if they guessed wrong, you may cast it without paying its mana cost$/i, /^if you don't cast a spell this way, .+$/i);
        continue;
      }
    }
    // Sandstone Oracle : « choose an opponent. If that player has more cards in hand than you, draw cards equal to the difference. »
    if (/^choose an opponent$/i.test(s) && /^if that player has more cards in hand than you, draw cards equal to the difference\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      const t = target({ label: "adversaire", player: true, opponent: true, choice: true });
      result.effects.push({ type: "draw", who: "you", count: { q: { handDifference: t } } });
      followUps.push(/^if that player has more cards in hand than you, draw cards equal to the difference$/i);
      continue;
    }
    if ((m = new RegExp(`^an opponent draws ${NUM} cards?$`, "i").exec(s))) {
      const who = { target: target({ label: "adversaire qui pioche", player: true, opponent: true, choice: true }) };
      result.effects.push({ type: "draw", who, count: amount(m[1]!) });
      continue;
    }

    const additional = /^as an additional cost to cast ~, sacrifice (?:a|an) (.+)$/i.exec(s);
    const sacrificed = additional && parsePermanentFilter(additional[1]!);
    if (sacrificed) {
      result.sacrifice = { ...sacrificed, controller: "you" };
      continue;
    }
    // Poison the Cup : « If this spell was foretold, scry 2 » (placé en tête : le regard se fait avant les autres effets, sans conséquence ici).
    if ((m = new RegExp(`^if (?:this spell|~) was foretold, scry ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
      result.effects.unshift({ type: "scry", count: amount(m[1]!) as number, ifForetold: true });
      continue;
    }
    // Ponder : « Look at the top three cards of your library, then put them back in any order. You may shuffle. »
    if (
      (m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) &&
      result.effects.length === 0 &&
      typeof amount(m[1]!) === "number" &&
      /^put them back in any order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      result.effects.push({ type: "scry", count: amount(m[1]!) as number, topOnly: true });
      followUps.push(/^put them back in any order$/i);
      continue;
    }
    // Perplexing Chimera : « exchange control of ~ and that spell. If you do, you may choose new targets for the spell. »
    if (/^exchange control of ~ and that spell$/i.test(s)) {
      result.effects.push({ type: "exchangeWithEventSpell" });
      continue;
    }
    const swapped = result.effects.at(-1);
    if (/^(?:if you do, )?you may choose new targets for the spell$/i.test(s) && swapped?.type === "exchangeWithEventSpell" && !swapped.newTargets) {
      swapped.newTargets = true;
      continue;
    }
    const given = result.effects.at(-1);
    // Coveted Falcon : « Draw a card for each one they gained control of this way. »
    if (/^draw a card for each one they gained control of this way$/i.test(s) && given?.type === "gainControl" && given.fromIndex && !given.drawPer) {
      given.drawPer = true;
      continue;
    }
    const looked = result.effects.at(-1);
    if (/^you may shuffle$/i.test(s) && looked?.type === "scry" && looked.topOnly && !looked.mayShuffle) {
      looked.mayShuffle = true;
      continue;
    }
    // Surveillance (701.25) : Consider « Surveil 1. Draw a card. » (avant le reste), Price of Fame « Destroy target creature. Surveil 2. » (après).
    if ((m = new RegExp(`^surveil ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
      const n = amount(m[1]!) as number;
      result.effects.push({ type: "scry", count: n, surveil: true, ...(result.effects.length > 0 ? { after: true } : {}) });
      continue;
    }
    // Thassa's Oracle : « look at the top X cards of your library, where X is your devotion to blue. Put up to one of them on top of your library
    // and the rest on the bottom of your library in a random order. If X is greater than or equal to the number of cards in your library, you win the game. »
    if (
      (m = /^look at the top X cards of your library, where X is (.+)$/i.exec(s)) &&
      result.effects.length === 0 &&
      quantityOf(m[1]!, -1) &&
      /^put up to one of them on top of your library and the rest on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const x = quantityOf(m[1]!, -1)!;
      result.effects.push({ type: "scry", count: 0, countOf: x, keepOne: true });
      followUps.push(/^put up to one of them on top of your library and the rest on the bottom of your library in a random order$/i);
      if (/^if X is greater than or equal to the number of cards in your library, you win the game\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
        result.effects.push({ type: "winIfLibraryAtMost", amount: x });
        followUps.push(/^if X is greater than or equal to the number of cards in your library, you win the game$/i);
      }
      continue;
    }
    // Oath of Jace : « Scry X, where X is the number of planeswalkers you control. »
    if ((m = /^scry X, where X is (.+)$/i.exec(s)) && result.effects.length === 0 && quantityOf(m[1]!, -1)) {
      result.effects.push({ type: "scry", count: 0, countOf: quantityOf(m[1]!, -1)! });
      continue;
    }
    if ((m = new RegExp(`^scry ${NUM}$`, "i").exec(s))) {
      // Le regard n'est géré qu'avant les autres effets (la résolution attend le choix du joueur).
      const n = amount(m[1]!);
      // En dernier (ou dans une table de dé dont toutes les lignes suivent) : la résolution s'arrête à la fin pour le regard.
      const rest = sentences.slice(sentences.indexOf(sentence) + 1);
      const atEnd = rest.length === 0 || (rollRow !== null && rest.every((x) => /^\d+(?:\s*[—–-]\s*\d+|\+)? \| /.test(x)));
      if (result.effects.length === 0 && typeof n === "number") result.effects.push({ type: "scry", count: n });
      else if (atEnd && typeof n === "number") result.effects.push({ type: "scry", count: n, after: true });
      else if (result.effects.length === 1 && result.effects[0]!.type === "shuffleEventCard" && typeof n === "number") result.effects = [{ type: "scry", count: n, shuffleEventFirst: true }];
      else result.unknown.push(sentence);
      continue;
    }
    // Veil of Summer.
    if (/^spells you control can't be countered this turn$/i.test(s)) {
      result.effects.push({ type: "spellsUncounterable" });
      continue;
    }
    // Praetor's Counsel, Enter the Infinite.
    if ((m = /^you have no maximum hand size (for the rest of the game|until your next turn)$/i.exec(s))) {
      result.effects.push({ type: "noMaxHandSize", duration: /game/i.test(m[1]!) ? "game" : "nextTurn" });
      continue;
    }
    if ((m = /^you and permanents you control gain hexproof from (\w+)(?: and from (\w+))? until end of turn$/i.exec(s))) {
      const colors = [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COPY_COLORS[c.toLowerCase()]);
      if (colors.every(Boolean)) {
        result.effects.push({ type: "hexproofFromColors", colors: colors as string[] });
        continue;
      }
    }
    if ((m = /^draw a card if an opponent has cast an? (\w+)(?: or (\w+))? spell this turn$/i.exec(s))) {
      const colors = [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COPY_COLORS[c.toLowerCase()]);
      if (colors.every(Boolean)) {
        result.effects.push({ type: "draw", who: "you", count: 1, ifOpponentCast: { colors: colors as string[] } });
        continue;
      }
    }
    if ((m = /^(?:(each player|you) )?shuffles? (?:their|your) (?:hand and graveyard|graveyard and hand) into (?:their|your) library$/i.exec(s))) {
      result.effects.push({ type: "shuffleHandGraveyard", who: /^each/i.test(m[1] ?? "") ? "all" : "you" });
      continue;
    }
    if ((m = new RegExp(`^draws? ${NUM} cards?$`, "i").exec(s)) && result.effects.at(-1)?.type === "shuffleHandGraveyard") {
      result.effects.push({ type: "draw", who: (result.effects.at(-1) as Extract<Effect, { type: "shuffleHandGraveyard" }>).who, count: amount(m[1]!) });
      continue;
    }
    if (/^(?:that player|each player) puts the cards in (?:their|his or her) hand on the bottom of (?:their|his or her) library in any order$/i.test(s)) {
      wheel = /^each/i.test(s) ? "all" : "event";
      continue;
    }
    if (wheel && /^(?:they |that player )?draws? that many cards$/i.test(s)) {
      result.effects.push({ type: "wheelHand", who: wheel });
      wheel = null;
      continue;
    }
    if (wheel) {
      result.unknown.push("puts the cards in their hand on the bottom of their library");
      wheel = null;
    }
    // Rust Elemental : « If you can't, tap ~ and you lose 4 life. » (après « sacrifice another artifact »).
    const prev = result.effects.at(-1);
    // Fading (702.32a) : « Remove a fade counter from ~. If you can't, sacrifice it. »
    if (/^if you can't, sacrifice (?:it|~)$/i.test(s) && prev?.type === "counterSelf" && prev.count < 0) {
      prev.orSacrifice = true;
      continue;
    }
    if ((m = /^if you can't, (.+)$/i.exec(s)) && prev?.type === "sacrifice" && !prev.orElse) {
      const parts = (splitPropositions(m[1]!) ?? [m[1]!]).map((p) => parseSpellEffects(p.charAt(0).toUpperCase() + p.slice(1), "~"));
      if (parts.every((p) => p.unknown.length === 0 && p.targets.length === 0 && p.effects.length > 0)) {
        prev.orElse = parts.flatMap((p) => p.effects);
        continue;
      }
    }
    // Heroic Sacrifice (capacité donnée) : « put its counters on up to one target creature you control and draw a card ».
    // Star Pupil, Hei Bai : « When this creature dies, put its counters on target creature you control. » (les marqueurs de la dernière information connue).
    if ((m = /^put its counters on (up to one )?target (creature you control)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) });
      result.effects.push({ type: "counterEventTo", target: t });
      continue;
    }
    // Scarlet Witch : « Look at the top two cards of your library, then exile them face down. » (les cartes restent liées à la source).
    if ((m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && /^exile them face down\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "exileTop", who: "you", count: amount(m[1]!) as number, faceDown: true, linked: true });
      followUps.push(/^exile them face down$/i);
      continue;
    }
    if ((m = /^(?:then )?you may cast an? (.+?) spells? from among cards exiled with ~ without paying (?:its|their) mana costs?$/i.exec(s))) {
      const types = m[1]!.split(/,? or /i).map((t) => t.trim().toLowerCase()).filter(Boolean);
      if (types.length > 0 && types.every((t) => /^[a-z]+$/.test(t))) {
        // Les cartes du dessus sont exilées avant le choix du sort (elles doivent déjà être exilées pour être proposées).
        const prev = result.effects.at(-1);
        const exileFirst = prev?.type === "exileTop" && prev.linked && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
        if (exileFirst !== undefined) result.effects.pop();
        result.effects.push({ type: "castExiledWithFree", types, ...(exileFirst !== undefined ? { exileFirst } : {}) });
        continue;
      }
    }
    // Serpent's Soul-Jar : « Until end of turn, you may cast a creature spell from among cards exiled with this artifact. »
    if ((m = /^until end of turn, you may cast an? ([a-z]+) spells? from among cards exiled with ~$/i.exec(s))) {
      result.effects.push({ type: "castExiledWith", types: [m[1]!.toLowerCase()] });
      continue;
    }
    // Tyvar, Jubilant Brawler : « you may return a creature card with mana value 2 or less from your graveyard to the battlefield. »
    if ((m = /^you may return an? ([a-z]+) card with mana value (\d+) or less from your graveyard to the battlefield$/i.exec(s)) && CARD_TYPES.includes(m[1]!.toLowerCase())) {
      result.effects.push({ type: "returnChoose", kinds: [{ type: m[1]!.toLowerCase() }], to: "battlefield", maxMv: parseInt(m[2]!, 10), optional: true });
      continue;
    }
    // Roots of Wisdom : « return a land card or Elf card from your graveyard to your hand » (au choix, sans cible).
    if ((m = /^(you may )?return an? (.+?) card from your graveyard to your hand$/i.exec(s))) {
      const kinds = m[2]!.split(/ card or (?:an? )?| or /i).map((w) => (CARD_TYPES.includes(w.toLowerCase()) ? { type: w.toLowerCase() } : { subtype: w.charAt(0).toUpperCase() + w.slice(1) }));
      if (kinds.every((k) => k.type || /^[A-Za-z]+$/.test(k.subtype!))) {
        result.effects.push({ type: "returnChoose", kinds, ...(m[1] ? { optional: true } : {}) });
        continue;
      }
    }
    if (/^if you can't, draw a card$/i.test(s) && prev?.type === "returnChoose") {
      prev.orDraw = true;
      continue;
    }
    // Kappa Cannoneer : « put a +1/+1 counter on ~. It can't be blocked this turn. » (sans cible : la source).
    if (/^it can't be blocked this turn$/i.test(s) && result.targets.length === 0 && prev) {
      result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
      continue;
    }
    // Armed and Armored : « Choose a Dwarf you control. » puis « Attach any number of Equipment you control to it. »
    if ((m = /^choose an? ([A-Za-z]+) you control$/i.exec(s)) && parsePermanentFilter(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} you control`)) {
      const filter = parsePermanentFilter(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} you control`)!;
      target({ label: permanentLabel(filter), permanent: filter, choice: true, upTo: true });
      continue;
    }
    // Fusion (701.42) : « If you both own and control ~ and a creature named Bruna, the Fading Light, exile them, then meld them into Brisela, Voice of Nightmares. »
    if ((m = /^if you both own and control ~ and (?:a|an) (creature|land|artifact) named (.+?), exile them, then meld them into (.+?)(?:\. it enters tapped and attacking)?$/i.exec(s))) {
      result.effects.push({ type: "meld", partner: m[2]!, partnerType: m[1]!.toLowerCase(), into: m[3]! });
      continue;
    }
    // Reconfigurer (702.151a) : « Attach this permanent to another target creature you control. » / « Unattach this permanent. »
    if (/^attach ~ to another target creature you control$/i.test(s)) {
      const filter = { types: ["creature"], notTypes: [], controller: "you" as const };
      result.effects.push({ type: "attach", target: target({ label: "autre créature que vous contrôlez", permanent: filter, another: true }) });
      continue;
    }
    if (/^unattach ~$/i.test(s)) {
      result.effects.push({ type: "unattachSelf" });
      continue;
    }
    if (/^attach any number of equipment you control to it$/i.test(s) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.choice) {
      result.effects.push({ type: "attachAllEquipment", target: result.targets.length - 1 });
      continue;
    }
    // Artificer Class : « Reveal cards from the top of your library until you reveal an artifact card. »
    // Ecstatic Beauty, The Parting of the Ways : des marqueurs de temps sur les cartes exilées par l'effet précédent.
    if ((m = /^put (\w+) time counters on each of those cards that has suspend$/i.exec(s)) && (prev?.type === "exileTop" || (prev?.type === "playExiledThisTurn" && result.effects.at(-2)?.type === "exileTop"))) {
      const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
      if (Number.isFinite(n)) {
        result.effects.push({ type: "timeCountersExiled", count: n, onlySuspend: true });
        continue;
      }
    }
    if (/^for each nonland card exiled this way, put a number of time counters on that card equal to its mana value$/i.test(s) && prev?.type === "exileTop") {
      result.effects.push({ type: "timeCountersExiled", count: "mv", nonland: true });
      continue;
    }
    if (/^if it doesn't have suspend, it gains suspend$/i.test(s) && (prev?.type === "timeCountersExiled" || prev?.type === "exileFromHandTime")) {
      prev.gainSuspend = true;
      continue;
    }
    // RMS Titanic : « sacrifice it and create that many Treasure tokens » (« it » : la source, aucune cible ni effet avant).
    if ((m = /^sacrifice it and (.+)$/i.exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
      const rest = parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), cardName);
      if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
        result.effects.push({ type: "sacrificeSelf" }, ...rest.effects);
        continue;
      }
    }
    // Rory Williams (capacité de lancement) : « exile it with three time counters on it. It gains suspend. »
    if ((m = /^exile it with (\w+) time counters on it$/i.exec(s)) && result.targets.length === 0 && result.effects.length === 0 && cardName === "~") {
      const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
      if (Number.isFinite(n)) {
        result.effects.push({ type: "exileEventSpell", timeCounters: n });
        continue;
      }
    }
    if (/^it gains suspend$/i.test(s) && prev?.type === "exileEventSpell") {
      prev.gainSuspend = true;
      continue;
    }
    // The Wedding of River Song, The Eleventh Doctor : exiler une carte de sa main avec autant de marqueurs de temps que sa valeur de mana.
    if ((m = /^(?:then )?(?:you may )?exile an? (nonland )?card from your hand with a number of time counters on it equal to its mana value$/i.exec(s))) {
      result.effects.push({ type: "exileFromHandTime", who: "you", ...(m[1] ? { nonland: true } : {}) });
      continue;
    }
    if (/^then target opponent does the same$/i.test(s) && prev?.type === "exileFromHandTime" && prev.who === "you") {
      result.effects.push({ ...prev, who: { target: target(playerTarget("opponent")) } });
      continue;
    }
    if (/^cards exiled this way that don't have suspend gain suspend$/i.test(s) && prev?.type === "exileFromHandTime") {
      for (const e of result.effects) if (e.type === "exileFromHandTime") e.gainSuspend = true;
      continue;
    }
    // The Tenth Doctor : « Exile cards from the top of your library until you exile a nonland card » (les autres restent exilées) ;
    // Sibylline Soothsayer : « … until you reveal a nonland card with mana value 3 or greater » ; The Day of the Doctor : « … a legendary card ».
    if ((m = /^(?:(they|that player) )?(reveal|exile)s? cards from the top of (your|their) library until (?:you|they) (?:reveal|exile) an? (non)?((?:artifact|creature|land|enchantment|planeswalker|instant|sorcery|legendary)(?: or (?:artifact|creature|land|enchantment|planeswalker|instant|sorcery))?) card(?: with mana value (\d+) or greater)?$/i.exec(s)) && !m[1] === (m[3]!.toLowerCase() === "your") && !(m[4] && / or /i.test(m[5]!))) {
      const exile = m[2]!.toLowerCase() === "exile";
      // Esika, God of the Tree : « until you reveal a creature or planeswalker card » (l'un ou l'autre type).
      result.effects.push({ type: "revealUntil", types: m[5]!.toLowerCase().split(" or "), ...(m[4] ? { not: true } : {}), to: exile ? "exile" : "hand", ...(exile ? { restExile: true } : {}), ...(m[6] ? { minMv: parseInt(m[6], 10) } : {}), ...(m[1] ? { libraryOf: "event" as const } : {}) });
      continue;
    }
    // Time Lord Regeneration : « … until you reveal a Time Lord creature card » ; Gallifrey Council… : « a Doctor card » ;
    // An Unearthly Child : « … until you reveal a Doctor card, a card with doctor's companion, or a Vehicle card ».
    if ((m = /^reveal cards from the top of your library until you reveal (an? (?:Time Lord|[A-Z][a-z]+)(?: (?:creature|artifact|enchantment))? card(?:(?:,| or|, or) an? (?:card with [a-z' ]+?|(?:Time Lord|[A-Z][a-z]+) card))*)$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
      const parts = m[1]!.split(/, or |, | or /).map((p) => p.replace(/^an? /, "").trim());
      const subtypes: string[] = [];
      let keyword: string | undefined;
      let types: string[] = [];
      let ok = true;
      for (const p of parts) {
        let pm: RegExpExecArray | null;
        if ((pm = /^card with ([a-z' ]+)$/.exec(p))) keyword = pm[1]!;
        else if ((pm = /^(Time Lord|[A-Z][a-z]+)(?: (creature|artifact|enchantment))? card$/.exec(p)) && !/^(Artifact|Creature|Land|Enchantment|Planeswalker|Instant|Sorcery|Legendary|Battle)$/.test(pm[1]!)) {
          subtypes.push(pm[1]!);
          if (pm[2]) types = [pm[2]];
        } else ok = false;
      }
      if (ok && subtypes.length > 0) {
        const union = parts.length > 1;
        result.effects.push(union ? { type: "revealUntil", types: [], anyOf: { subtypes, ...(keyword ? { keyword } : {}) }, to: "hand" } : { type: "revealUntil", types, subtype: subtypes[0]!, to: "hand" });
        continue;
      }
    }
    // Plargg, Dean of Chaos : « Reveal cards from the top of your library until you reveal a nonlegendary, nonland card with mana value 3 or less.
    // You may cast that card without paying its mana cost. Put all revealed cards not cast this way on the bottom of your library in a random order. »
    if ((m = /^reveal cards from the top of your library until you reveal an? ((?:non[a-z]+, )*non[a-z]+) card with mana value (\d+) or less$/i.exec(s)) && /^you may cast that card without paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") && /^put all revealed cards not cast this way on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
      result.effects.push({ type: "revealUntil", types: [], notTypes: m[1]!.split(/,\s*/).map((w) => w.slice(3).toLowerCase()), maxMv: parseInt(m[2]!, 10), to: "cast" });
      followUps.push(/^you may cast that card without paying its mana cost$/i, /^put all revealed cards not cast this way on the bottom of your library in a random order$/i);
      continue;
    }
    if (prev?.type === "revealUntil" && (m = /^(?:put (\w+) time counters on it|exile that card with (\w+) time counters on it)$/i.exec(s))) {
      const n = NUMBER_WORDS[(m[1] ?? m[2])!.toLowerCase()] ?? parseInt((m[1] ?? m[2])!, 10);
      if (Number.isFinite(n) && (m[2] || prev.to === "exile")) {
        prev.to = "exile";
        prev.timeCounters = n;
        continue;
      }
    }
    if (prev?.type === "revealUntil" && prev.to === "exile" && /^if it doesn't have suspend, it gains suspend$/i.test(s)) {
      prev.gainSuspend = true;
      continue;
    }
    if (prev?.type === "revealUntil" && /^put the rest of (?:the revealed cards|those exiled cards) on the bottom of your library in a random order$/i.test(s)) {
      delete prev.restExile;
      continue;
    }
    if (prev?.type === "revealUntil" && prev.to === "exile" && /^you may play that card for as long as (?:~|this saga) remains on the battlefield$/i.test(s)) {
      prev.playWhileSource = true;
      continue;
    }
    // Aspiring Champion : « Put that card onto the battlefield, then shuffle the rest into your library. »
    if (/^put that card onto the battlefield$/i.test(s) && prev?.type === "revealUntil" && /^shuffle the rest into your library\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      prev.to = "battlefield";
      prev.shuffleRest = true;
      followUps.push(/^shuffle the rest into your library$/i);
      continue;
    }
    // Wild Magic Surge : « Its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent.
    // They put that card onto the battlefield and the rest on the bottom of their library in a random order. »
    if (
      /^its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent$/i.test(s) &&
      /^they put that card onto the battlefield and the rest on the bottom of their library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      (prev?.type === "destroy" || prev?.type === "exile")
    ) {
      result.effects.push({ type: "revealUntil", types: [], to: "battlefield", sharesTypeWith: prev.target, libraryOf: { controllerOf: prev.target } });
      followUps.push(/^they put that card onto the battlefield and the rest on the bottom of their library in a random order$/i);
      continue;
    }
    if ((m = /^put that card (into your hand|onto the battlefield) and the rest on the bottom of your library in a random order$/i.exec(s)) && prev?.type === "revealUntil") {
      prev.to = /hand/i.test(m[1]!) ? "hand" : "battlefield";
      continue;
    }
    // Brudiclad, Telchor Engineer : « Then you may choose a token you control. If you do, each other token you control becomes a copy of that token. »
    let mb: RegExpExecArray | null;
    if ((m = /^(?:then )?you may choose an? (.+?)$/i.exec(s)) && (mb = /^if you do, each other (.+?) becomes a copy of that (\w+)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
      const chosen = parsePermanentFilter(m[1]!);
      const others = parsePermanentFilter(mb[1]!);
      if (chosen && others) {
        result.effects.push({ type: "othersBecomeCopy", target: -1, chosen, others, forever: true });
        followUps.push(new RegExp(`^${escapeRe(mb[0].replace(/\.$/, ""))}$`, "i"));
        continue;
      }
    }
    if ((m = /^each other creature becomes a copy of that creature until end of turn(?:, except (.+))?$/i.exec(s)) && result.targets.length > 0 && result.targets.at(-1)!.permanent) {
      const except = m[1] ? parseCopyExcept(m[1]) : undefined;
      if (except !== null) {
        result.effects.push({ type: "othersBecomeCopy", target: result.targets.length - 1, ...(except ? { except } : {}) });
        continue;
      }
    }
    // The Toymaker's Trap : nombre secret, deviné par un adversaire.
    if ((m = /^secretly choose a number between 1 and (\d+) that hasn't been chosen$/i.exec(s))) {
      const rest = sentences.slice(sentences.indexOf(sentence) + 1, sentences.indexOf(sentence) + 5).map((x) => x.trim()).join(" ");
      if (/^If you do, an opponent guesses which number you chose,? (?:then )?you reveal the number you chose\. If they guessed wrong, they lose life equal to the number they guessed and you draw a card\. If they guessed right, sacrifice (?:~|this enchantment)\.?$/i.test(rest)) {
        result.effects.push({ type: "secretNumberGuess", max: parseInt(m[1]!, 10) });
        followUps.push(/^if you do, an opponent guesses which number you chose/i, /^(?:then )?you reveal the number you chose$/i, /^if they guessed wrong, they lose life equal to the number they guessed and you draw a card$/i, /^if they guessed right, sacrifice /i);
        continue;
      }
    }
    // Don't Blink : remplacement jusqu'à la fin du tour (614.1a).
    if (/^until end of turn, if one or more creatures would enter from exile or after being cast from exile, their owners shuffle them into their libraries instead$/i.test(s)) {
      result.effects.push({ type: "enterFromExileShuffleTurn" });
      continue;
    }
    // Zygon Infiltrator : « This creature becomes a copy of that creature for as long as that creature remains tapped. »
    if (/^~ becomes a copy of (?:that creature|it) for as long as (?:that creature|it) remains tapped$/i.test(s) && result.targets.at(-1)?.permanent) {
      result.effects.push({ type: "becomeCopy", target: result.targets.length - 1, whileTapped: true });
      continue;
    }
    // Mirage Mirror : « ~ becomes a copy of target artifact, creature, enchantment, or land until end of turn. »
    // Mindlink Mech : « until end of turn, ~ becomes a copy of target nonlegendary creature that crewed it this turn, except it's 4/3, … ».
    // Aurora Shifter : « this creature becomes a copy of another target creature you control, except it has this ability and "…" ».
    if ((m = /^(until end of turn, )?~ becomes a copy of (another )?target (.+?)( that crewed it this turn)?( until end of turn)?(?:, except (.+))?$/i.exec(s))) {
      const filter = parsePermanentFilter(m[3]!);
      const except = m[6] ? parseCopyExcept(m[6]) : undefined;
      if (filter && except !== null) {
        const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[4] ? { crewedIt: true } : {}), ...(m[2] ? { another: true } : {}) });
        result.effects.push({ type: "becomeCopy", target: t, ...(except ? { except } : {}), ...(!m[1] && !m[5] ? { forever: true } : {}) });
        continue;
      }
    }
    // Saheeli, Sublime Artificer : « Target artifact you control becomes a copy of another target artifact or creature you control until end of turn, except … »
    if ((m = /^target (.+?) becomes a copy of another target (.+?) until end of turn(?:, except (.+))?$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
      const except = m[3] ? parseCopyExcept(m[3]) : undefined;
      if (except !== null) {
        const a = parsePermanentFilter(m[1]!)!;
        const b = parsePermanentFilter(m[2]!)!;
        const who = target({ label: permanentLabel(a), permanent: a, distinct: true });
        const t = target({ label: permanentLabel(b), permanent: b, distinct: true });
        result.effects.push({ type: "becomeCopy", target: t, who, ...(except ? { except } : {}) });
        continue;
      }
    }
    // Reverse the Polarity : « Counter all other spells. »
    if (/^counter all other spells$/i.test(s)) {
      result.effects.push({ type: "counterAllSpells" });
      continue;
    }
    // Reverse the Polarity : « Switch each creature's power and toughness until end of turn. »
    if ((m = /^switch each (.+?)'s power and toughness until end of turn$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
      result.effects.push({ type: "switchPT", filter: parsePermanentFilter(m[1]!)! });
      continue;
    }
    // Reverse the Polarity : « Creatures can't be blocked this turn. » (toutes les créatures, sans cible).
    if ((m = /^(creatures(?: you control| your opponents control)?|(?:nontoken |attacking )?creatures you control) can't be blocked this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "grantAll", filter: parsePermanentFilter(m[1]!)!, keywords: [CANT_BE_BLOCKED] });
      continue;
    }
    // Twisted Image, Inside Out : « Switch target creature's power and toughness until end of turn. »
    if ((m = /^switch (?:~'s|target (.+?)'s) power and toughness until end of turn$/i.exec(s)) && m[1]) {
      const filter = parsePermanentFilter(m[1]);
      if (filter) {
        result.effects.push({ type: "switchPT", target: target({ label: permanentLabel(filter), permanent: filter }) });
        continue;
      }
    }
    // Myr Battlesphere : « this creature gets +X/+0 until end of turn and deals X damage to the player or planeswalker it's attacking ».
    if (/^~ gets \+X\/\+0 until end of turn and deals X damage to the player or planeswalker it's attacking$/i.test(s) && result.effects.some((e) => e.type === "tapUntappedX")) {
      const x = { q: { tappedThisWay: true as const } };
      result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, x: { amount: x, power: true, toughness: false } }, { type: "damageAttacked", amount: x });
      continue;
    }
    // Overclocked Electromancer : « double its power until end of turn » (701.10d : il gagne +X/+0, X étant sa force à la résolution).
    if (/^double (?:its|~'s) power until end of turn$/i.test(s) && result.targets.length === 0) {
      result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, x: { amount: { q: { stat: "power", of: "self" } }, power: true, toughness: false } });
      continue;
    }
    // Skyclave Apparition : « the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card ».
    if ((m = /^the exiled card's owner creates an (X\/X .+? creature token), where X is the mana value of the exiled card$/i.exec(s))) {
      const token = parseToken(m[1]!);
      if (token) {
        result.effects.push({ type: "token", count: 1, token, tapped: false, exiledOwner: true });
        continue;
      }
    }
    // Bident of Thassa : « Creatures your opponents control attack this turn if able » (les créatures présentes à la résolution, 611.2c).
    if ((m = /^creatures (.+?) attack this turn if able$/i.exec(s))) {
      const filter = parsePermanentFilter(`creatures ${m[1]!}`) ?? parsePermanentFilter(`creature ${m[1]!}`);
      if (filter) {
        result.effects.push({ type: "grantAll", filter, keywords: [ATTACKS_EACH_COMBAT] });
        continue;
      }
    }
    // Bespoke Battlewagon : « This Vehicle becomes an artifact creature until end of turn » (sa force et son endurance imprimées, comme équipé, 301.7b).
    if (/^~ becomes an artifact creature until end of turn$/i.test(s)) {
      result.effects.push({ type: "animate", self: true, keywords: [], types: ["Artifact"] });
      continue;
    }
    // Katsumasa, Tezzeret : « If it's not a Vehicle, it has base power and toughness 1/1 [until end of turn]. »
    if ((m = /^if it(?:'s not| isn't) a vehicle, it has base power and toughness (\d+)\/(\d+)(?: until end of turn)?$/i.exec(s)) && prev?.type === "animate") {
      prev.power = parseInt(m[1]!, 10);
      prev.toughness = parseInt(m[2]!, 10);
      prev.unlessVehicle = true;
      continue;
    }
    // Coward : « Target creature can't block this turn and becomes a Coward in addition to its other types until end of turn » (le nom de la
    // carte, remplacé par « ~ » à la lecture, est ici un sous-type).
    if ((m = /^target (.+?) (can't block this turn and )?becomes an? (~|[A-Z][a-z]+) in addition to its other (?:creature )?types until end of turn$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
      const filter = parsePermanentFilter(m[1]!);
      const subtype = m[3] === "~" ? cardName : m[3]!;
      if (filter?.types.includes("creature") && /^[A-Z][a-z]+$/.test(subtype)) {
        const t = target({ label: permanentLabel(filter), permanent: filter });
        if (m[2]) result.effects.push(...(parsePumpSentence("Target creature can't block this turn", () => t, () => t) ?? []));
        result.effects.push({ type: "animate", target: t, keywords: [], subtypes: [subtype] });
        continue;
      }
    }
    // Butch DeLoria : « Put a menace counter on another target creature. It becomes a Rogue in addition to its other types. » (sans durée : pour toujours, 611.2a).
    if ((m = /^(?:it|that creature) becomes an? ([A-Z][a-z]+) in addition to its other (?:creature )?types$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && result.targets.at(-1)?.permanent?.types.includes("creature")) {
      result.effects.push({ type: "animate", target: result.targets.length - 1, keywords: [], subtypes: [m[1]!], forever: true });
      continue;
    }
    // Zur, Eternal Schemer : « Target non-Aura enchantment you control becomes a creature in addition to its other types and has base power and base toughness each equal to its mana value. »
    if ((m = /^target (.+?) becomes a creature in addition to its other types and has base power and base toughness each equal to its mana value$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter }), keywords: [], forever: true, ptMv: true });
        continue;
      }
    }
    // « Target Vehicle becomes an artifact creature until end of turn » (Mech Hangar, Peacewalker Colossus, Mobilizer Mech),
    // « Until end of turn, target noncreature artifact you control becomes an artifact creature and gains flying » (Katsumasa).
    if (
      (m = /^(?:until end of turn, )?((?:up to one other |up to one |another )?)target (.+?) becomes an? (artifact creature|creature)( until end of turn)?(?: and gains (.+?))?(?: until end of turn)?$/i.exec(s)) &&
      keywordList(m[5] ?? "").every((k) => KEYWORD_HELP[k])
    ) {
      const filter = parsePermanentFilter(m[2]!);
      if (filter) {
        const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1]!) ? { upTo: true } : {}), ...(/another|other/i.test(m[1]!) ? { another: true } : {}) });
        result.effects.push({ type: "animate", target: t, keywords: m[5] ? keywordList(m[5]) : [], ...(/until end of turn/i.test(s) ? {} : { forever: true }) });
        continue;
      }
    }
    // Inspiring Call : « Draw a card for each creature you control with a +1/+1 counter on it. Those creatures gain indestructible until end of turn. »
    if ((m = /^those creatures (gains? .+|gets? .+)$/i.exec(s)) && prev && "count" in prev && typeof prev.count === "object" && "perPermanent" in prev.count && !prev.count.all) {
      const filter = prev.count.perPermanent;
      const inner = parseSpellEffects(`Creatures you control ${m[1]!}.`, cardName).effects;
      if (inner.length === 1 && inner[0]!.type === "grantAll" && filter.controller === "you") {
        result.effects.push({ ...inner[0]!, filter });
        continue;
      }
    }
    // Emeria Shepherd : « If that land is a Plains, you may return that nonland permanent card to the battlefield instead. »
    if ((m = /^[Ii]f that land is an? (Plains|Island|Swamp|Mountain|Forest), you may return (?:that [a-z -]+? card|it) to the battlefield instead$/.exec(s)) && prev?.type === "fromGraveyard" && prev.to === "hand" && !prev.battlefieldIfEvent) {
      prev.battlefieldIfEvent = m[1]!;
      continue;
    }
    // « It's still a land. » après une animation lue par un autre chemin (Obuun : « where X is … », lu par `parseFactoredQuantity`).
    if (/^(?:it's still a land|they're still lands)$/i.test(s) && prev?.type === "animate") continue;
    // Inkmoth Nexus, terrains-créatures : « ~ becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn. It's still a land. »
    // Needle Spires : « Until end of turn, ~ becomes a 2/1 red and white Elemental creature with double strike. » ; Obuun : « up to one target land you
    // control becomes an X/X Elemental creature with trample and haste until end of turn, where X is Obuun's power » (X lu par `parseFactoredQuantity`) ;
    // Embodiment of Insight : « you may have target land you control become a 3/3 Elemental creature with haste until end of turn » ;
    // Waker of the Wilds, éveil : « That land becomes a 0/0 Elemental creature with haste » (sans durée : pour toujours, 611.2a).
    if (
      (m = /^(?:[Uu]ntil end of turn, )?(?:[Hh]ave )?(~|[Tt]hat land|(?:[Uu]p to one |[Aa]nother )?target (.+?)) becom(?:es|e) an? (\d+|X)\/(\d+|X) ((?:(?:white|blue|black|red|green)(?:,? and (?:white|blue|black|red|green))* )?)((?:[A-Z][a-z]+ )*)(artifact )?creature(?: with ([a-z ,]+?))?( until end of turn)?$/.exec(s)) &&
      keywordList(m[8] ?? "").every((k) => KEYWORD_HELP[k]) &&
      (m[3] === m[4] || (m[3] !== "X" && m[4] !== "X"))
    ) {
      const timed = /^until end of turn, /i.test(s) || !!m[9];
      const who = m[1]!;
      const filter = m[2] ? parsePermanentFilter(m[2]) : null;
      const lastTarget = result.targets.length - 1;
      const ok = who === "~" ? timed && !/^have /i.test(s.replace(/^until end of turn, /i, "")) : /^that land$/i.test(who) ? lastTarget >= 0 && !timed : !!filter;
      if (ok) {
        const colors = (m[5] ?? "").trim().split(/,? and |, /).filter(Boolean).map((c) => COLORS[c]!);
        const subtypes = (m[6] ?? "").trim().split(" ").filter(Boolean);
        const pt = m[3] === "X" ? { power: 0, toughness: 0, ptX: true as const } : { power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) };
        const on =
          who === "~"
            ? { self: true }
            : /^that land$/i.test(who)
              ? { target: lastTarget }
              : { target: target({ label: permanentLabel(filter!), permanent: filter!, ...(/^up to one/i.test(who) ? { upTo: true } : {}), ...(/^another/i.test(who) ? { another: true } : {}) }) };
        result.effects.push({
          type: "animate",
          ...on,
          ...pt,
          keywords: keywordList(m[8] ?? ""),
          ...(m[7] ? { types: ["Artifact"] } : {}),
          ...(subtypes.length > 0 ? { subtypes } : {}),
          ...(colors.length > 0 ? { colors } : {}),
          ...(timed ? {} : { forever: true }),
        });
        if (/^it's still a land\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) followUps.push(/^it's still a land$/i);
        continue;
      }
    }
    // Animations plus riches : Sarkhan the Masterless (« each planeswalker you control becomes a 4/4 red Dragon creature and gains flying »),
    // Gideon Jura (« ~ becomes a 6/6 Human Soldier creature that's still a planeswalker »), Vronos (« … and gains vigilance, indestructible,
    // and "This creature can't be blocked." »), Sparkshaper Visionary (« they become 3/3 blue Bird creatures with flying, hexproof, and "…" »).
    {
      // Gideon, Battle-Forged : « becomes a 4/4 Human Soldier creature with indestructible that's still a planeswalker » (même sens que l'ordre inverse).
      const sa = s.replace(/ creature with ([a-z ,]+?) (that's still an? (?:planeswalker|land))$/, " creature $2 with $1");
      const am = /^((?:[Uu]ntil end of turn, )?)(~|[Tt]hey|[Ee]ach (.+?)|(?:[Uu]p to one )?[Tt]arget (.+?)) becomes? (?:an? )?(\d+)\/(\d+) ((?:(?:white|blue|black|red|green)(?:,? and (?:white|blue|black|red|green))* )?)((?:[A-Z][a-z]+ )*)(artifact )?creatures?( that's still an? (?:planeswalker|land))?(?: with (.+?))?(?: and gains? (.+?))?( until end of turn)?$/.exec(sa);
      const split = (t: string | undefined): { keywords: string[]; abilities: string[] } | null => {
        if (!t) return { keywords: [], abilities: [] };
        const abilities = [...t.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/~/g, "this creature"));
        const rest = t.replace(/,? (?:and )?"[^"]+"/g, "").replace(/,?\s*and\s*$/, "").trim();
        const keywords = rest ? keywordList(rest) : [];
        if (rest && (keywords.length === 0 || !keywords.every((k) => KEYWORD_HELP[k]))) return null;
        return { keywords, abilities };
      };
      const withPart = am ? split(am[11]) : null;
      const gainsPart = am ? split(am[12]) : null;
      const who = am?.[2] ?? "";
      // Nissa, Sage Animist : « Untap up to six target lands. They become 6/6 Elemental creatures. » : la série de cibles identiques qui précède.
      let runStart = result.targets.length - 1;
      const sameSpec = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
      while (runStart > 0 && sameSpec(result.targets[runStart - 1], result.targets.at(-1))) runStart--;
      const series = result.targets.length > 1 && runStart < result.targets.length - 1 && runStart >= 0;
      const lastAny = result.targets.length > 0 && (result.targets.at(-1)!.anyNumber || series);
      const filter = am?.[3] ? parsePermanentFilter(am[3]) : am?.[4] ? parsePermanentFilter(am[4]) : null;
      const timed = !!am && (!!am[1] || !!am[13]);
      const okSubject = who === "~" ? timed : /^they$/i.test(who) ? lastAny : !!filter;
      // Seulement les formes que la branche précédente ne lit pas (pluriel, « each », « that's still », « and gains », capacité entre guillemets).
      const richer = !!am && (/^they$|^each /i.test(who) || !!am[10] || !!am[12] || /"/.test(am[11] ?? ""));
      if (am && withPart && gainsPart && okSubject && richer) {
        const colors = (am[7] ?? "").trim().split(/,? and |, /).filter(Boolean).map((c) => COLORS[c]!);
        const subtypes = (am[8] ?? "").trim().split(" ").filter(Boolean);
        const on =
          who === "~"
            ? { self: true }
            : /^they$/i.test(who)
              ? { target: series ? runStart : result.targets.length - 1, each: true }
              : /^each /i.test(who)
                ? { filter: filter! }
                : { target: target({ label: permanentLabel(filter!), permanent: filter!, ...(/^up to one/i.test(who) ? { upTo: true } : {}) }) };
        const abilities = [...withPart.abilities, ...gainsPart.abilities];
        result.effects.push({
          type: "animate",
          ...on,
          power: parseInt(am[5]!, 10),
          toughness: parseInt(am[6]!, 10),
          keywords: [...withPart.keywords, ...gainsPart.keywords],
          ...(am[9] ? { types: ["Artifact"] } : {}),
          ...(subtypes.length > 0 ? { subtypes } : {}),
          ...(colors.length > 0 ? { colors } : {}),
          ...(abilities.length > 0 ? { abilities } : {}),
          ...(timed ? {} : { forever: true }),
        });
        continue;
      }
    }
    // Sparkshaper Visionary : « choose any number of target planeswalkers you control » (les cibles, que la phrase suivante reprend par « they »).
    if ((m = /^choose any number of target (.+?)$/i.exec(s)) && /^(?:until end of turn, )?they /i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      const filter = parsePermanentFilter(m[1]!.replace(/s( you control)?$/i, "$1").replace(/s$/i, ""));
      if (filter) {
        target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true });
        continue;
      }
    }
    // Scale Up : « Until end of turn, target creature you control becomes a green Wurm with base power and toughness 6/4. » (surcharge : « each creature you control »).
    if ((m = /^[Uu]ntil end of turn, (?:target (.+?)|each (.+?)) becomes an? ((?:white|blue|black|red|green) )?([A-Z][a-z]+) with base power and toughness (\d+)\/(\d+)$/.exec(s))) {
      const filter = parsePermanentFilter(m[1] ?? m[2]!);
      if (filter && filter.types.includes("creature")) {
        const common = {
          keywords: [],
          power: parseInt(m[5]!, 10),
          toughness: parseInt(m[6]!, 10),
          subtypes: [m[4]!],
          replaceCreatureTypes: true,
          ...(m[3] ? { colors: [COLORS[m[3].trim().toLowerCase()]!] } : {}),
        };
        if (m[1]) result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter }), ...common });
        else result.effects.push({ type: "animate", filter, ...common });
        continue;
      }
    }
    // Zimone, All-Questioning : « create Primo, the Indivisible, a legendary 0/0 green and blue Fractal creature token, then … » (jeton nommé en tête).
    if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*(?:, the [A-Z][\w'-]*)?), (an? (?:legendary )?\d+\/\d+ [a-z ]+?(?: [A-Z][a-z]+)+ creature token)(, then .+)?$/.exec(s))) {
      s = `Create ${m[2]!} named ${m[1]!}${m[3] ?? ""}`;
    }
    // Commander's Insight : « Target player draws X cards plus an additional card for each time they've cast a commander from the command zone this game. »
    if (/^target player draws X cards plus an additional card for each time they've cast a commander from the command zone this game$/i.test(s)) {
      const t = target({ label: "joueur", player: true });
      result.effects.push({ type: "draw", who: { target: t }, count: { q: { commanderCasts: t, plusX: true } } });
      continue;
    }
    // Expansion Algorithm : « Proliferate X times. »
    if ((m = /^proliferate (X|two|three|four|five) times$|^proliferate twice$/i.exec(s))) {
      result.effects.push({ type: "proliferate", times: m[1] ? amount(m[1]) : 2 });
      continue;
    }
    // Open the Way : « X can't be greater than the number of players in the game. »
    if (/^X can't be greater than the number of players in the game$/i.test(s)) {
      result.maxXPlayers = true;
      continue;
    }
    // Open the Way : « Reveal cards from the top of your library until you reveal X land cards. Put those land cards onto the battlefield tapped and the rest
    // on the bottom of your library in a random order. »
    if (
      (m = new RegExp(`^reveal cards from the top of your library until you reveal ${NUM} (land|creature|artifact|enchantment|nonland) cards$`, "i").exec(s)) &&
      (mb = /^put those (?:land|creature|artifact|enchantment|nonland) cards (onto the battlefield( tapped)?|into your hand) and the rest on the bottom of your library in a random order\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))
    ) {
      const kind = m[2]!.toLowerCase();
      result.effects.push({ type: "revealUntil", types: [kind === "nonland" ? "land" : kind], ...(kind === "nonland" ? { not: true } : {}), to: /hand/i.test(mb[1]!) ? "hand" : "battlefield", count: amount(m[1]!), ...(mb[2] ? { tapped: true } : {}) });
      followUps.push(/^put those (?:land|creature|artifact|enchantment|nonland) cards (?:onto the battlefield|into your hand)/i);
      continue;
    }
    // Animist's Awakening : « untap those lands » (ceux que l'effet précédent a mis sur le champ de bataille).
    if (/^untap those lands$/i.test(s) && result.effects.at(-1)?.type === "digPicks") {
      result.effects.push({ type: "untapThisWay" });
      continue;
    }
    // Oversimplify (après « Exile all creatures. »).
    if ((m = /^each player creates an? (.+?) and puts a number of (\+1\/\+1) counters on it equal to the total power of creatures they controlled that were exiled this way$/i.exec(s)) && parseToken(m[1]!) && result.effects.at(-1)?.type === "exileAll") {
      result.effects.push({ type: "eachPlayerTokenExiledPower", token: parseToken(m[1]!)!, kind: m[2]! });
      continue;
    }
    // Nexus Mentality : « Move all counters from target nonland permanent you control onto another target nonland permanent you control. »
    if ((m = /^move all counters from target (.+?) onto another target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
      const a = parsePermanentFilter(m[1]!)!;
      const b = parsePermanentFilter(m[2]!)!;
      const from = target({ label: permanentLabel(a), permanent: a });
      result.effects.push({ type: "moveAllCounters", from, to: target({ label: permanentLabel(b), permanent: b, distinct: true }) });
      result.targets[from]!.distinct = true;
      continue;
    }
    // Nexus Mentality : « Remove all counters from target nonland permanent you control. Draw a card for each counter removed this way. »
    if ((m = /^remove all counters from target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      const f = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "removeAllCounters", target: target({ label: permanentLabel(f), permanent: f }) });
      continue;
    }
    if (/^draw a card for each counter removed this way$/i.test(s) && result.effects.at(-1)?.type === "removeAllCounters") {
      result.effects.push({ type: "draw", who: "you", count: { q: { countersRemoved: true } } });
      continue;
    }
    // Zimone's Hypothesis : « You may put a +1/+1 counter on a creature. » (aucune cible : choisie à la résolution).
    if ((m = /^(you may )?put an? (\+1\/\+1|-1\/-1) counter on an? (creature|creature you control|permanent you control|artifact or creature you control)$/i.exec(s)) && parsePermanentFilter(m[3]!)) {
      result.effects.push({ type: "counterChosen", filter: parsePermanentFilter(m[3]!)!, kind: m[2]!, count: 1, ...(m[1] ? { optional: true } : {}) });
      continue;
    }
    // Zimone's Hypothesis : « Then choose odd or even. Return each creature with power of the chosen quality to its owner's hand. »
    if (/^(?:then )?choose odd or even$/i.test(s) && (m = /^return each (creature|nonland permanent) with power of the chosen quality to its owner's hand\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
      const at = result.effects.length;
      result.effects.push({ type: "chooseParity" }, { type: "bounceAll", filter: parsePermanentFilter(m[1]!)!, parityOf: at });
      followUps.push(/^return each (?:creature|nonland permanent) with power of the chosen quality to its owner's hand$/i);
      continue;
    }
    // Lifeblood Hydra : « you gain life and draw cards equal to its power » (une même quantité pour les deux).
    if ((m = /^you gain life and draw cards equal to (.+)$/i.exec(s))) {
      const q = quantityOf(m[1]!, result.targets.length - 1);
      if (q) {
        result.effects.push({ type: "life", who: "you", amount: q }, { type: "draw", who: "you", count: q });
        continue;
      }
    }
    // Hydroid Krasis : « you gain half X life and draw half X cards. Round down each time. » (107.1a).
    if (/^you gain half X life and draw half X cards$/i.test(s) && /^round down each time\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      const half = { q: { xPaid: true as const }, half: "down" as const };
      result.effects.push({ type: "life", who: "you", amount: half }, { type: "draw", who: "you", count: half });
      followUps.push(/^round down each time$/i);
      continue;
    }
    // The Goose Mother : « create half X Food tokens, rounded up ».
    if ((m = /^create half X (Food|Treasure|Clue|Blood|Map) tokens, rounded (up|down)$/i.exec(s))) {
      result.effects.push({ type: "namedToken", name: m[1]!, count: { q: { xPaid: true }, half: m[2]!.toLowerCase() as "up" | "down" }, tapped: false });
      continue;
    }
    // Quandrix Charm : « Target creature has base power and toughness 5/5 until end of turn. » ; Biomass Mutation : « Creatures you control have
    // base power and toughness X/X until end of turn. » (613.4b, couche 7b).
    if ((m = /^(target (.+?) has|(.+?) have) base power and toughness (\d+|X)\/(\d+|X) until end of turn$/i.exec(s))) {
      const filter = parsePermanentFilter((m[2] ?? m[3])!);
      if (filter && filter.types.includes("creature")) {
        const pt = (v: string) => (v === "X" ? ("X" as const) : parseInt(v, 10));
        if (m[2]) result.effects.push({ type: "setBasePT", target: target({ label: permanentLabel(filter), permanent: filter }), power: pt(m[4]!), toughness: pt(m[5]!) });
        else result.effects.push({ type: "setBasePT", filter, power: pt(m[4]!), toughness: pt(m[5]!) });
        continue;
      }
    }
    // Tanazir Quandrix : « you may have the base power and toughness of other creatures you control become equal to ~'s power and toughness until end of turn ».
    if ((m = /^(?:you may )?have the base power and toughness of (other )?(.+?) become equal to ~'s power and toughness until end of turn$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
      result.effects.push({ type: "setBasePT", filter: parsePermanentFilter(m[2]!)!, fromSource: true, ...(m[1] ? { exceptSelf: true } : {}) });
      continue;
    }
    // Allosaurus Shepherd : « Until end of turn, each Elf creature you control has base power and toughness 5/5 and becomes a Dinosaur in addition to its other creature types. »
    if ((m = /^until end of turn, each (.+?) has base power and toughness (\d+)\/(\d+) and becomes an? ([A-Z][a-z]+) in addition to its other creature types$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter && filter.types.includes("creature") && filter.controller === "you") {
        result.effects.push({ type: "animate", filter, keywords: [], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), subtypes: [m[4]!] });
        continue;
      }
    }
    // « Vehicles you control become artifact creatures until end of turn », « each noncreature artifact you control becomes a 4/4 artifact creature until end of turn ».
    if ((m = /^(?:each |all )?(.+?) becomes? (?:an? (\d+)\/(\d+) )?artifact creatures? until end of turn$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter && filter.controller === "you") {
        result.effects.push({ type: "animate", filter, keywords: [], ...(m[2] ? { power: parseInt(m[2], 10), toughness: parseInt(m[3]!, 10) } : {}) });
        continue;
      }
    }
    // Coveted Jewel : « … gains control of ~. Untap it. »
    // Westvale Abbey : « Transform this land, then untap it. » (le même objet, 712.18).
    if (/^untap (?:it|~)$/i.test(s) && ((prev?.type === "gainControl" && prev.permanent === "self") || prev?.type === "transformSelf")) {
      result.effects.push({ type: "untapSelf" });
      continue;
    }
    // « When you cast this spell, copy it [for each time you've cast your commander from the command zone this game]. »
    // Mister Fantastic : « Copy target triggered ability you control twice. »
    if ((m = /^copy target triggered ability you control( twice| three times)?$/i.exec(s))) {
      const times = /twice/i.test(m[1] ?? "") ? 2 : /three/i.test(m[1] ?? "") ? 3 : 1;
      result.effects.push({ type: "copyTriggered", target: target({ label: "capacité déclenchée que tu contrôles", triggeredAbility: true }), times });
      continue;
    }
    // Rampage N (702.23a).
    if ((m = /^(?:~|it) gets \+(\d+)\/\+\1 until end of turn for each creature blocking it beyond the first$/i.exec(s))) {
      result.effects.push({ type: "rampage", n: parseInt(m[1]!, 10) });
      continue;
    }
    // Renommée (702.112a) : « put N +1/+1 counters on it and it becomes renowned ».
    if ((m = /^put (a|an|one|two|three|four|five|\d+) \+1\/\+1 counters? on (?:it|~) and (?:it|~) becomes renowned$/i.exec(s))) {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
      result.effects.push({ type: "counterSelf", kind: "+1/+1", count: words[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) }, { type: "becomeRenowned" });
      continue;
    }
    // Greffe (702.58a).
    // Gatewatch Beacon : « move a loyalty counter from this artifact onto that planeswalker ».
    if ((m = /^move an? (\+1\/\+1|loyalty|[a-z]+) counter from ~ onto (?:that creature|that planeswalker|that permanent|it)$/i.exec(s))) {
      result.effects.push({ type: "moveCounterToEvent", kind: m[1]!.toLowerCase() });
      continue;
    }
    // Channel : « Until end of turn, any time you could activate a mana ability, you may pay 1 life. If you do, add {C}. »
    if (/^until end of turn, any time you could activate a mana ability, you may pay 1 life$/i.test(s) && /^if you do, add \{C\}\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "lifeForMana" });
      followUps.push(/^if you do, add \{C\}$/i);
      continue;
    }
    if (/^double the value of X$/i.test(s)) {
      result.effects.push({ type: "doubleEventX" });
      continue;
    }
    if ((m = /^copy that ability( twice)?$/i.exec(s))) {
      result.effects.push({ type: "copyEventAbility", ...(m[1] ? { times: 2 } : {}) });
      continue;
    }
    // Jaya's Phoenix : « copy the next loyalty ability you activate this turn when you activate it ».
    if (/^copy the next loyalty ability you activate this turn when you activate it$/i.test(s)) {
      const fresh = /^you may choose (?:a )?new targets? for the copy\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
      result.effects.push({ type: "delayedCopyTriggers", texts: [`Whenever you activate a loyalty ability, copy that ability.${fresh ? " You may choose new targets for the copy." : ""}`] });
      if (fresh) followUps.push(/^you may choose (?:a )?new targets? for the copy$/i);
      continue;
    }
    // Repeated Reverberation : « When you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn, copy that spell or ability twice. »
    if (/^when you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn, copy that spell or ability twice$/i.test(s)) {
      const fresh = /^you may choose new targets for the copies\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
      const tail = fresh ? " You may choose new targets for the copies." : "";
      result.effects.push({ type: "delayedCopyTriggers", texts: [`Whenever you cast an instant or sorcery spell, copy that spell twice.${tail}`, `Whenever you activate a loyalty ability, copy that ability twice.${tail}`] });
      if (fresh) followUps.push(/^you may choose new targets for the copies$/i);
      continue;
    }
    // Leori : « choose a planeswalker type. Until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability. »
    if (/^choose a planeswalker type$/i.test(s) && /^until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      const fresh = /^you may choose new targets for the copies\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "");
      result.effects.push({ type: "delayedCopyTriggers", texts: [`Whenever you activate an ability of a {TYPE} planeswalker, copy that ability.${fresh ? " You may choose new targets for the copies." : ""}`], repeat: true, chooseType: true });
      followUps.push(/^until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability$/i);
      if (fresh) followUps.push(/^you may choose new targets for the copies$/i);
      continue;
    }
    // Return the Favor : « Copy target instant spell, sorcery spell, activated ability, or triggered ability. » (707.10)
    if ((m = /^copy target (.+? (?:spell|ability)(?:,? (?:or )?.+? (?:spell|ability))+)$/i.exec(s)) && stackObjectSpec(m[1]!)?.stackAbility) {
      result.effects.push({ type: "copyStackSpell", target: target(stackObjectSpec(m[1]!)!), times: 1 });
      continue;
    }
    // Lithoform Engine : « Copy target activated or triggered ability you control. » (707.10)
    if ((m = /^copy target (activated or triggered|activated|triggered) ability( you control)?( twice)?$/i.exec(s))) {
      const kinds = m[1]!.toLowerCase();
      const label = `capacité ${kinds === "activated" ? "activée" : kinds === "triggered" ? "déclenchée" : "activée ou déclenchée"}${m[2] ? " que tu contrôles" : ""}`;
      result.effects.push({ type: "copyTriggered", target: target({ label, stackAbility: { activated: kinds !== "triggered", triggered: kinds !== "activated", ...(m[2] ? { youControl: true } : {}) } }), times: m[3] ? 2 : 1 });
      continue;
    }
    // Twincast, Reverberate, Lithoform Engine : « Copy target instant or sorcery spell [you control] [twice]. »
    if ((m = /^copy target (?:(.+?) )?spell( you control)?( twice)?$/i.exec(s))) {
      const spell = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
      if (spell) {
        if (m[2]) spell.youControl = true;
        result.effects.push({ type: "copyStackSpell", target: target({ label: `${spellLabel(spell)}${m[2] ? " que tu contrôles" : ""}`, spell }), times: m[3] ? 2 : 1 });
        continue;
      }
    }
    if (/^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i.test(s) && (prev?.type === "copyTriggered" || prev?.type === "copyStackSpell" || prev?.type === "copyEventAbility")) {
      prev.newTargets = true;
      continue;
    }
    // Galvanic Iteration : « When you next cast an instant or sorcery spell this turn, copy that spell. »
    if ((m = /^when you next cast an? (instant or sorcery) spell this turn, copy that spell$/i.exec(s))) {
      result.effects.push({ type: "delayedCopyCast", types: ["instant", "sorcery"] });
      continue;
    }
    if (/^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i.test(s) && prev?.type === "delayedCopyCast") {
      prev.newTargets = true;
      continue;
    }
    // Repeated Reverberation (capacité retardée) : « copy that spell twice ».
    if (/^copy that spell twice$/i.test(s)) {
      result.effects.push({ type: "copySpell", times: 2 });
      continue;
    }
    // Cosmic Crucible : « Do this only once each turn. »
    if (/^do this only once each turn$/i.test(s) && prev?.type === "copySpell") {
      prev.once = true;
      continue;
    }
    if ((m = /^copy (?:it|~|this spell|that spell)( for each time you've cast your commander from the command zone this game| for each spell cast before it this turn)?(?:, except (.+))?$/i.exec(s))) {
      const except = m[2] ? parseCopyExcept(m[2].replace(/^the copy\b/i, "it")) : undefined;
      if (except !== null) {
        result.effects.push({ type: "copySpell", ...(m[1] ? (/commander/.test(m[1]) ? { perCommanderCast: true } : { perSpellCast: true }) : {}), ...(except ? { except } : {}) });
        continue;
      }
    }
    if (/^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i.test(s) && prev?.type === "copySpell") {
      prev.newTargets = true;
      continue;
    }
    // Ashling : « create a token that's a copy of it. The token gains haste until end of turn.
    // At the beginning of your next end step, sacrifice it unless you pay {W}{U}{B}{R}{G}. »
    if (/^create a token that's a copy of it$/i.test(s)) {
      result.effects.push({ type: "copyEventCard" });
      continue;
    }
    // Ratadrabik : « create a token that's a copy of that creature, except it's not legendary and it's a 2/2 black Zombie… ».
    if ((m = /^create a token that's a copy of (?:it|that creature)(?:, except (.+))?$/i.exec(s))) {
      const except = m[1] ? parseCopyExcept(m[1]) : {};
      if (except) {
        result.effects.push({ type: "copyEventCard", ...(m[1] ? { except } : {}) });
        continue;
      }
    }
    if (/^each player other than its controller creates a token that's a copy of it$/i.test(s) && prev?.type === "exile") {
      result.effects.push({ type: "copyExiledForOthers" });
      continue;
    }
    // Valakut Awakening : « Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one. »
    if ((m = new RegExp(`^put any number of cards from your hand on the bottom of your library, then draw that many cards plus ${NUM}$`, "i").exec(s))) {
      result.effects.push({ type: "handToBottomDraw", plus: amount(m[1]!) as number });
      continue;
    }
    // Rhys the Redeemed : « For each creature token you control, create a token that's a copy of that creature. »
    if ((m = /^for each (.+?), create a token that's a copy of that (creature|permanent|artifact|enchantment|land)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "copyEach", filter: parsePermanentFilter(m[1]!)! });
      continue;
    }
    // Council of Reeds : « create a token that's a copy of ~ ».
    if ((m = /^create a token that's a copy of ~(?:, except (.+))?$/i.exec(s))) {
      const except = m[1] ? parseCopyExcept(m[1]) : {};
      if (except) {
        result.effects.push({ type: "copySelf", ...(m[1] ? { except } : {}) });
        continue;
      }
    }
    if ((m = /^create a token that's a copy of equipped creature(, except the token isn't legendary)?$/i.exec(s))) {
      result.effects.push({ type: "copyEquipped", nonLegendary: !!m[1] });
      continue;
    }
    // Sokenzan : « Create two 1/1 colorless Spirit creature tokens. They gain haste until end of turn. »
    if (/^(?:they|it|(?:the|those|that) tokens?) gains? haste until end of turn$/i.test(s) && prev?.type === "token" && !prev.hasteEOT) {
      prev.hasteEOT = true;
      continue;
    }
    if (/^(?:the|that) token gains haste(?: until end of turn)?$/i.test(s) && prev?.type === "copyEquipped") {
      prev.haste = true;
      continue;
    }
    if (/^(?:the|that) token gains haste(?: until end of turn)?$/i.test(s) && prev?.type === "copyEventCard") {
      prev.haste = true;
      continue;
    }
    if ((m = /^at the beginning of your next end step, sacrifice it unless you pay ((?:\{[^}]+\})+)$/i.exec(s)) && prev?.type === "copyEventCard") {
      prev.endStepUnless = m[1]!;
      continue;
    }
    // Cadric, Soul Kindler : « Sacrifice it at the beginning of the next end step. »
    if (/^sacrifice it at the beginning of the next end step$/i.test(s) && prev?.type === "copyEventCard" && !prev.endStepUnless) {
      prev.sacrificeAtEnd = true;
      continue;
    }
    // Condemn : « Put target attacking creature on the bottom of its owner's library. » ; Griptide : « Put target creature on top of its owner's library. »
    if ((m = /^put (up to one )?target (.+?) on (?:the )?(top|bottom) of its owner's library$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!);
      if (filter) {
        result.effects.push({ type: "permanentToLibrary", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }), position: m[3]!.toLowerCase() as "top" | "bottom" });
        continue;
      }
    }
    // Chaos Warp.
    // Ominous Cemetery : « Target creature's owner shuffles it into their library. » ; « Shuffle target creature into its owner's library. »
    if ((m = /^(?:the owner of target (.+?) shuffles it into their library|target (.+?)'s owner shuffles it into their library|shuffle target (.+?) into its owner's library)$/i.exec(s))) {
      m[1] = m[1] ?? m[2] ?? m[3]!;
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        result.effects.push({ type: "shuffleIntoLibrary", target: target({ label: permanentLabel(filter), permanent: filter }) });
        continue;
      }
    }
    if (/^reveals the top card of their library$/i.test(s) && prev?.type === "shuffleIntoLibrary" && !prev.revealPermanent) {
      revealing = prev;
      continue;
    }
    if (/^if it's a permanent card, they put it onto the battlefield$/i.test(s) && revealing) {
      revealing.revealPermanent = true;
      revealing = null;
      continue;
    }
    // Approach of the Second Sun.
    if (/^if ~ was cast from your hand and you've cast another spell named ~ this game, you win the game$/i.test(s)) {
      approach = true;
      continue;
    }
    if (approach && (m = new RegExp(`^otherwise, put ~ into its owner's library seventh from the top and you gain ${NUM} life$`, "i").exec(s))) {
      result.effects.push({ type: "approach", position: 7, life: amount(m[1]!) as number });
      approach = false;
      continue;
    }
    // The Eternal Wanderer : « Return that card to the battlefield under its owner's control at the beginning of that player's next end step. »
    if (/^return that card to the battlefield under its owner's control at the beginning of that player's next end step$/i.test(s) && prev?.type === "exile" && !prev.returnAtEnd) {
      prev.returnAtEnd = true;
      continue;
    }
    // Prévention jusqu'à la fin du tour (615) : « Prevent all combat damage that would be dealt this turn. », « Prevent the next 1 damage that would be dealt to any target this turn. »,
    // « Prevent all damage that would be dealt to creatures you control this turn. », « Prevent all combat damage that would be dealt to and dealt by target creature this turn. »
    // Gideon Jura : « Prevent all damage that would be dealt to him this turn » (le pronom désigne la source qui vient de s'animer).
    if (/^prevent all damage that would be dealt to (?:him|her) this turn$/i.test(s) && prev?.type === "animate" && prev.self) s = "Prevent all damage that would be dealt to ~ this turn";
    if ((m = new RegExp(`^prevent (all|the next ${NUM}) (combat |noncombat )?damage that would be dealt(.*)$`, "i").exec(s)) || (m = new RegExp(`^prevent all (combat |noncombat )?damage (target .+?) would deal this turn$`, "i").exec(s))) {
      const direct = /^prevent all (?:combat |noncombat )?damage target/i.test(s);
      const parsed = direct ? parsePreventionByTarget(m[2]!, m[1]) : parsePrevention(m[1]!, m[2], m[3], m[4]!);
      if (parsed) {
        result.effects.push(parsed);
        continue;
      }
    }
    // 614.9 : redirection jusqu'à la fin du tour (en-Kor, Kor Chant, Mirror Strike, Beacon of Destiny, Harm's Way, Saving Grace…).
    if (/\bdamage\b.*\binstead$/i.test(s)) {
      const rd = parseDamageRedirect(s, { filter: parsePermanentFilter, target: damageTarget });
      if (rd?.turn) {
        const ids = rd.targets.map((spec) => target(spec));
        const remap = <T extends RedirectVictims | RedirectBy | RedirectDest | undefined>(o: T): T => (o && o.target !== undefined ? { ...o, target: ids[o.target]! } : o);
        const { to, by, dest, ...rest } = rd.spec;
        result.effects.push({ type: "redirectDamage", spec: { ...rest, ...(to ? { to: remap(to) } : {}), ...(by ? { by: remap(by) } : {}), dest: remap(dest) } });
        continue;
      }
    }
    // 615.8 : « The next time a source of your choice would deal damage to you this turn, prevent that damage. » (Circle of Protection: Red),
    // « The next time target creature would deal damage this turn, prevent that damage. » (Awe Strike) ; 609.7 : « Prevent all damage a source of your choice would deal [to you] this turn. »
    if ((m = /^the next time (.+?) would deal (combat )?damage(?: to (.+?))? this turn, prevent that damage$/i.exec(s)) || (m = /^prevent all (combat )?damage (an? .+? of your choice) would deal(?: to (.+?))? this turn$/i.exec(s))) {
      const once = /^the next time/i.test(s);
      const [srcText, kind, toText] = once ? [m[1]!, m[2], m[3]] : [m[2]!, m[1], m[3]];
      const src = preventSource(srcText.replace(/^this creature$/i, "~"));
      const to = toText ? preventRecipient(toText) : undefined;
      if (src && (!toText || to) && !(src.spec && to?.spec)) {
        const eff: Extract<Effect, { type: "preventDamage" }> = { type: "preventDamage", ...(kind ? { combat: true } : {}), ...(once ? { once: true } : {}), by: src.by, ...(to ? { to: to.to } : {}) };
        const spec = src.spec ?? to?.spec;
        if (spec) {
          const idx = target(spec);
          if (eff.by?.target === -1) eff.by = { ...eff.by, target: idx };
          if (eff.to?.target === -1) eff.to = { ...eff.to, target: idx };
        }
        result.effects.push(eff);
        continue;
      }
    }
    // Spirit-Sister's Call : la carte visée revient si l'on sacrifie un permanent qui partage un type de carte avec elle.
    if (
      (m = /^choose target (.+? card) in your graveyard$/i.exec(s)) &&
      parseGraveyardTarget(`target ${m[1]!} from your graveyard`) &&
      /^you may sacrifice a permanent that shares a card type with the chosen card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const then = /^if you do, return the chosen card from your graveyard to the battlefield( and it gains "if (?:this permanent|~|it) would leave the battlefield, exile it instead of putting it anywhere else\.?")?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 2] ?? "");
      if (then) {
        const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`)!;
        result.effects.push({ type: "sacrificeSharedReturn", target: target({ label: graveyardLabel(filter), graveyard: filter }), exileIfLeaves: !!then[1] });
        followUps.push(/^you may sacrifice a permanent that shares a card type with the chosen card$/i, /^if you do, return the chosen card from your graveyard to the battlefield.*$/i);
        continue;
      }
    }
    // Unearth (702.84a), réanimation temporaire : « It gains haste. », « If it would leave the battlefield, exile it instead of putting it anywhere else. »
    const reanimated = prev && (prev.type === "returnSelfToBattlefield" || (prev.type === "fromGraveyard" && prev.to === "battlefield")) ? prev : null;
    if (reanimated && /^it gains haste$/i.test(s)) {
      reanimated.haste = true;
      continue;
    }
    // Nahiri, the Harbinger : la carte cherchée et mise sur le champ de bataille (puis mélange) « gains haste ».
    if (/^it gains haste$/i.test(s)) {
      const found = result.effects.filter((e) => e.type !== "shuffle").at(-1);
      if (found?.type === "search" && found.to === "battlefield") {
        found.haste = true;
        continue;
      }
    }
    if (/^if it would leave the battlefield, exile it instead of putting it anywhere else$/i.test(s) && (reanimated || result.effects.at(-2)?.type === "returnSelfToBattlefield" || result.effects.at(-2)?.type === "fromGraveyard")) {
      const r = reanimated ?? (result.effects.at(-2) as Extract<Effect, { type: "returnSelfToBattlefield" | "fromGraveyard" }>);
      r.exileIfLeaves = true;
      continue;
    }
    // Capacité retardée sur les objets de l'effet précédent (603.7) : « Exile them at the beginning of the next end step »,
    // « Return that card to the battlefield under its owner's control at the beginning of the next end step » (Flickerwisp, Chandra).
    if ((m = /^(?:(at the beginning of the next end step), )?(return|exile|sacrifice) (it|them|that card|those cards|that token|those tokens|that creature|those creatures|each of them)( to the battlefield( tapped)?(?: under (?:its|their) owner(?:'s|s') control)?| to (?:its|their) owner's hand| to your hand)?(?: (at the beginning of (?:the next end step|your next upkeep)))?$/i.exec(s)) && !!m[1] !== !!m[6]) {
      const atUpkeep = /upkeep/i.test(m[6] ?? "");
      const verb = m[2]!.toLowerCase();
      const destination = m[4]?.toLowerCase() ?? "";
      const action = verb === "return" ? (/^ to the battlefield/.test(destination) ? "returnBattlefield" : /^ to (?:(?:its|their) owner's|your) hand$/.test(destination) ? "returnHand" : null) : destination ? null : (verb as "exile" | "sacrifice");
      const from = verb === "return" ? ["exile", "exileTargets"] : ["token", "copyTarget", "returnSelfToBattlefield", "fromGraveyard"];
      // Nahiri, the Harbinger : « Return it to your hand at the beginning of the next end step » (la carte cherchée, mise sur le champ de bataille).
      const found = result.effects.filter((e) => e.type !== "shuffle").at(-1);
      if (action === "returnHand" && found?.type === "search" && found.to === "battlefield") {
        result.effects.push({ type: "delayedAtEnd", action });
        continue;
      }
      if (action && prev && from.includes(prev.type)) {
        result.effects.push({ type: "delayedAtEnd", action, ...(m[5] ? { tapped: true } : {}), ...(atUpkeep ? { atUpkeep: true } : {}) });
        continue;
      }
    }
    // Semester's End : « Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker. »
    if (/^each of them enters with an additional \+1\/\+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker$/i.test(s) && prev?.type === "delayedAtEnd" && prev.action === "returnBattlefield") {
      prev.extraCounters = true;
      continue;
    }
    // Semester's End : « Exile any number of target creatures and/or planeswalkers you control. »
    if ((m = /^exile any number of target (.+?)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }), draw: false });
      continue;
    }
    // Vronos, Masked Inquisitor : « Up to two other target planeswalkers you control phase out at the beginning of the next end step. »
    if ((m = /^up to (two|three|four) (other )?target (.+?) phase out at the beginning of the next end step$/i.exec(s)) && parsePermanentFilter(m[3]!.replace(/s( you control)?$/i, "$1"))) {
      const filter = parsePermanentFilter(m[3]!.replace(/s( you control)?$/i, "$1"))!;
      const first = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, max: NUMBER_WORDS[m[1]!.toLowerCase()]!, distinct: true, ...(m[2] ? { another: true } : {}) });
      result.effects.push({ type: "delayedAtEnd", action: "phaseOut", of: { targetsFrom: first } });
      continue;
    }
    // « It gains haste. Sacrifice it at the beginning of the next end step. » : « it » est le jeton créé juste avant (la pompe n'a pas d'objets propres).
    if (/^sacrifice it at the beginning of the next end step$/i.test(s) && prev?.type === "pumpTarget" && ["token", "copyTarget", "returnSelfToBattlefield", "fromGraveyard"].includes(result.effects.at(-2)?.type ?? "")) {
      result.effects.push({ type: "delayedAtEnd", action: "sacrifice" });
      continue;
    }
    // Deathknell Kami : « ~ gets +1/+1 until end of turn. Sacrifice it at the beginning of the next end step. » (la source).
    if (/^sacrifice it at the beginning of the next end step$/i.test(s) && prev?.type === "pumpSelf") {
      result.effects.push({ type: "delayedAtEnd", action: "sacrifice", of: "self" });
      continue;
    }
    // Slave of Bolas, Krovikan Elementalist : « Gain control of target creature. It gains haste. Sacrifice it at the beginning of the next end step. » (la cible).
    if (/^sacrifice it at the beginning of the next end step$/i.test(s) && prev?.type === "pumpTarget") {
      const ctl = result.effects.at(-2);
      const target = ctl?.type === "takeControl" && ctl.target !== undefined ? ctl.target : prev.target;
      result.effects.push({ type: "delayedAtEnd", action: "sacrifice", of: { target } });
      continue;
    }
    // Agitator Ant, Orzhov Advokist : « each player may put two +1/+1 counters on a creature they control » ; Promise of Loyalty : « … and sacrifices the rest ».
    if ((m = new RegExp(`^(each player|each opponent) (may put|puts) ${NUM} ([a-z+/0-9-]+) counters? on a creature they control( and sacrifices the rest)?$`, "i").exec(s))) {
      const n = amount(m[3]!);
      if (typeof n === "number") {
        result.effects.push({ type: "eachPutCounter", who: /player/i.test(m[1]!) ? "all" : "opponents", kind: m[4]!.toLowerCase(), count: n, optional: /may/i.test(m[2]!), ...(m[5] ? { sacrificeRest: true } : {}) });
        continue;
      }
    }
    // The Second Doctor : « each player may draw a card. Each opponent who does can't attack you or permanents you control during their next turn. »
    // Approximation : l'interdiction dure jusqu'au prochain tour du contrôleur (le prochain tour de l'adversaire vient avant, sauf tour supplémentaire).
    if (/^each player may draw a card$/i.test(s)) {
      result.effects.push({ type: "drawUpTo", who: "all", max: 1 });
      continue;
    }
    if (/^each opponent who does can't attack you or permanents you control during their next turn$/i.test(s) && result.effects.at(-1)?.type === "drawUpTo") {
      result.effects.push({ type: "banAttackThisWay", fromDrew: true });
      continue;
    }
    if (/^if a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn$/i.test(s) && result.effects.some((e) => e.type === "eachPutCounter")) {
      result.effects.push({ type: "banAttackThisWay" });
      continue;
    }
    // Immortal Obligation : « For as long as that creature has a duty counter on it, it is goaded, can't attack you or a permanent you control, and can't block creatures you control. »
    if ((m = /^for as long as that creature has an? ([a-z]+) counter on it, it is goaded, can't attack you or (?:a permanent|planeswalkers) you control, and can't block creatures you control$/i.exec(s)) && result.effects.some((e) => e.type === "fromGraveyard" && e.counters)) {
      result.effects.push({ type: "cantAttackYouWhileCounter", kind: m[1]!.toLowerCase(), goaded: true, cantBlockYours: true });
      continue;
    }
    if ((m = /^each of those creatures can't attack you or planeswalkers you control for as long as it has an? ([a-z]+) counter on it$/i.exec(s)) && result.effects.some((e) => e.type === "eachPutCounter")) {
      result.effects.push({ type: "cantAttackYouWhileCounter", kind: m[1]!.toLowerCase() });
      continue;
    }
    // Curse of Opulence, Curse of Verbosity : « Each opponent attacking that player does the same. »
    if (/^each opponent attacking that player does the same$/i.test(s) && result.effects.length > 0 && result.targets.length === 0 && !result.effects.some((e) => e.type === "attackerDoesSame")) {
      result.effects.push({ type: "attackerDoesSame", effects: structuredClone(result.effects) });
      continue;
    }
    // Cataclysm, Cataclysmic Gearhulk, Planetary Annihilation, Covetous Elegy : « each player chooses … they control, then sacrifices the rest ».
    if ((m = /^(each player|each opponent|that player) chooses (?:from among the (nonland permanents|permanents) they control )?(.+?)(?: from among the (nonland permanents|permanents) they control| they control)?,? then sacrifices the rest$/i.exec(s))) {
      const keep = parseKeepGroups(m[3]!, m[2] ?? m[4]);
      if (keep) {
        result.effects.push({ type: "sacrificeKeep", who: /^each player/i.test(m[1]!) ? "all" : /^each opponent/i.test(m[1]!) ? "opponents" : "event", ...keep });
        continue;
      }
    }
    if ((m = /^during (target opponent|target player)'s next turn, creatures that player controls attack ~ if able$/i.exec(s))) {
      result.effects.push({ type: "forceAttackSelf", target: target(playerTarget(m[1]!)) });
      continue;
    }
    if ((m = /^(up to one )?target (creature(?: an opponent controls)?) attacks ~ during its controller's next turn if able$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!);
      if (filter) {
        result.effects.push({ type: "forceAttackSelf", creature: true, target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
        continue;
      }
    }
    if (/^for each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none of its loyalty abilities have been activated this turn$/i.test(s)) {
      result.effects.push({ type: "extraLoyaltyEach" });
      continue;
    }
    // Jace, Architect of Thought −8.
    if ((m = /^for each player, search that player's library for an? (nonland|creature|artifact|instant|sorcery|enchantment|planeswalker) card and exile it(, then that player shuffles)?$/i.exec(s))) {
      result.effects.push({ type: "searchEachExile", types: [m[1]!.toLowerCase()] });
      if (!m[2]) followUps.push(/^(?:then )?that player shuffles$/i);
      continue;
    }
    if (/^you may cast those cards without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "searchEachExile") {
      (result.effects.at(-1) as Extract<Effect, { type: "searchEachExile" }>).castFree = true;
      continue;
    }
    if (/^for each player, choose a creature that player controls$/i.test(s)) {
      keepOne = true;
      continue;
    }
    // Tragic Arrogance : un artefact, une créature, un enchantement et un planeswalker par joueur, choisis par le lanceur ; les autres permanents non-terrain sont sacrifiés.
    if (/^for each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker$/i.test(s)) {
      keepAll = true;
      continue;
    }
    if (keepAll && /^then each player sacrifices all other nonland permanents they control$/i.test(s)) {
      result.effects.push({ type: "keepOnePerPlayer", types: ["artifact", "creature", "enchantment", "planeswalker"], allNonland: true });
      keepAll = false;
      continue;
    }
    if (keepOne && /^each player sacrifices all creatures they control not chosen this way$/i.test(s)) {
      result.effects.push({ type: "keepOnePerPlayer" });
      keepOne = false;
      continue;
    }
    // Bronze Bombshell : « If the player does, ~ deals 7 damage to the player. »
    if ((m = /^if the player does, ~ deals (\d+) damage to the player$/i.exec(s)) && prev?.type === "sacrificeSelf" && !prev.thenDamage) {
      prev.thenDamage = parseInt(m[1]!, 10);
      continue;
    }
    // Jinxed Choker : « Put a charge counter on ~ or remove one from it. »
    if ((m = /^put an? (\w+) counter on ~ or remove one from it$/i.exec(s)) && result.effects.length === 0 && !result.modes) {
      const kind = counterKind(m[1]!);
      result.modes = {
        min: 1,
        max: 1,
        list: [
          { label: `Ajouter un marqueur ${counterLabel(kind)}`, effects: [{ type: "counterSelf", kind, count: 1 }] },
          { label: `Retirer un marqueur ${counterLabel(kind)}`, effects: [{ type: "counterSelf", kind, count: -1 }] },
        ],
      };
      continue;
    }
    // Winter Soldier : « If a Hero enters this way, it enters with an additional +1/+1 counter on it » complète la phrase précédente.
    const extra = /^if an? ([a-z]+) enters this way, it enters with an additional (\+1\/\+1|-1\/-1) counter on it$/i.exec(s);
    if (extra && result.effects.at(-1)?.type === "fromGraveyard") {
      (result.effects.at(-1) as Extract<Effect, { type: "fromGraveyard" }>).extraCounter = { subtype: extra[1]!.charAt(0).toUpperCase() + extra[1]!.slice(1).toLowerCase(), kind: extra[2]! };
      continue;
    }
    // Snow Day : « Tap up to two target creatures. Those creatures don't untap during their controller's next untap step. » : chaque cible engagée juste avant.
    const those = /^those (?:creatures|permanents|lands) don't untap during (?:their controllers'|their controller's) next untap steps?$/i.test(s);
    if (those) {
      const taps = [];
      for (let i = result.effects.length - 1; i >= 0 && result.effects[i]!.type === "tap"; i--) taps.unshift(result.effects[i] as Extract<Effect, { type: "tap" }>);
      if (taps.length > 0) {
        result.effects.push(...taps.map((t) => ({ type: "noUntap" as const, on: { target: t.target } })));
        continue;
      }
    }
    const triggered = parseTriggerSentence(s, target, () => result.targets.length - 1);
    if (triggered) {
      if (pumpSelfX && triggered[0]?.type === "pumpSelf") triggered[0] = { ...triggered[0], x: pumpSelfX };
      result.effects.push(...triggered);
      continue;
    }
    const variable = parseVariableSentence(s, target, () => result.targets.length - 1);
    if (variable) {
      result.effects.push(...variable);
      continue;
    }
    // Toxic Deluge : « As an additional cost to cast this spell, pay X life. »
    if (/^as an additional cost to cast ~, discard a card$/i.test(s)) {
      result.discardCost = true;
      continue;
    }
    if (/^as an additional cost to cast ~, pay X life$/i.test(s)) {
      result.payLifeX = true;
      continue;
    }
    // Coûts supplémentaires : « exile a creature card from your graveyard », « discard two cards », « sacrifice a creature or pay {2} », « reveal a Dinosaur card from your hand or pay {1} »…
    if ((m = /^as an additional cost to cast ~, (.+)$/i.exec(s))) {
      const cost = parseAdditionalCost(m[1]!);
      if (cost) {
        (result.additionalCosts ??= []).push(cost);
        continue;
      }
    }
    // V.A.T.S. : « Choose any number of target creatures with equal toughness. Destroy the chosen creatures. »
    if ((m = /^choose any number of target (.+?)s with equal toughness$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
      const filter = parsePermanentFilter(m[1]!)!;
      const i = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, sameToughness: true });
      if (/^destroy the chosen (?:creatures|permanents)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
        result.effects.push({ type: "destroy", target: i, fromIndex: true });
        followUps.push(/^destroy the chosen (?:creatures|permanents)$/i);
      } else result.unknown.push(sentence);
      continue;
    }
    // The Nipton Lottery : « Choose a creature at random. You gain control of that creature until end of turn. … Then destroy all
    // other creatures. » (700.2-like : tirage parmi les permanents ; « that creature » et « all other » renvoient au permanent tiré).
    if ((m = /^choose an? (.+?) at random$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "chooseRandomPermanent", filter: parsePermanentFilter(m[1]!)! });
      continue;
    }
    if ((m = /^(?:you )?gain control of that (creature|permanent)( until end of turn)?$/i.exec(s)) && result.effects.some((e) => e.type === "chooseRandomPermanent")) {
      result.effects.push({ type: "takeControl", chosen: true, ...(m[2] ? { untilEndOfTurn: true } : {}) });
      continue;
    }
    if ((m = /^(?:then )?destroy all other (.+)$/i.exec(s)) && result.effects.some((e) => e.type === "chooseRandomPermanent") && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[1]!)!, exceptChosen: true });
      continue;
    }
    // Martial Coup : « If X is 5 or more, destroy all other creatures. » (les jetons créés par le sort survivent)
    if ((m = /^if X is (\d+) or more, destroy all other (creatures)$/i.exec(s))) {
      result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[2]!)!, exceptCreated: true, ifXAtLeast: parseInt(m[1]!, 10) });
      continue;
    }
    // Overwhelming Stampede : « Until end of turn, creatures you control gain trample and get +X/+X, where X is the greatest power among creatures you control. »
    // Craterhoof Behemoth : « creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control. »
    if ((m = /^(?:until end of turn, )?(creatures you control) gain ([a-z ]+?) and get \+X\/\+X(?: until end of turn)?, where X is (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      const q = quantityOf(m[3]!, -1);
      if (filter && q) {
        result.effects.push({ type: "grantAll", filter, keywords: keywordList(m[2]!), power: "X", toughness: "X", xFrom: q });
        continue;
      }
    }
    // « All creatures get -X/-X until end of turn. »
    if ((m = /^all (.+?) get ([+-](?:\d+|X))\/([+-](?:\d+|X)) until end of turn$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      const pt = (v: string): number | "X" | "-X" => (/x$/i.test(v) ? (v.startsWith("-") ? "-X" : "X") : parseInt(v, 10));
      if (filter && filter.types.includes("creature")) {
        result.effects.push({ type: "grantAll", filter, keywords: [], power: pt(m[2]!), toughness: pt(m[3]!) });
        continue;
      }
    }
    if ((m = new RegExp(`^(you |target player )?draws? ${NUM} cards? and (?:you )?loses? ${NUM} life$`, "i").exec(s))) {
      // « You draw two cards and you lose 2 life. », « Target player draws X cards and loses X life. »
      const targeted = /target/i.test(m[1] ?? "");
      if (targeted !== /draws/i.test(s)) {
        result.unknown.push(sentence);
        continue;
      }
      const who = targeted ? { target: target({ label: "joueur", player: true }) } : ("you" as const);
      const lose = amount(m[3]!);
      result.effects.push({ type: "draw", who, count: amount(m[2]!) });
      result.effects.push({ type: "life", who, amount: lose === "X" ? "-X" : -(lose as number) });
    } else if ((m = /^add (two|three|four|five|six|seven|eight|nine|ten) (\{[WUBRGC]\})$/i.exec(s))) {
      // Castle Garenbrig : « Add six {G}. »
      result.effects.push({ type: "mana", mana: Array(NUMBER_WORDS[m[1]!.toLowerCase()]!).fill(m[2]!.toUpperCase().charAt(1)) });
    } else if ((m = /^add ((?:\{[WUBRGC]\})+)$/i.exec(s))) {
      result.effects.push({ type: "mana", mana: [...m[1]!.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!) });
    } else if ((m = /^add ((?:\{[WUBRGC]\})+) and you gain (\d+) life$/i.exec(s))) {
      // Colossal Plow : « add {W}{W}{W} and you gain 3 life ».
      result.effects.push({ type: "mana", mana: [...m[1]!.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!) });
      result.effects.push({ type: "life", who: "you", amount: parseInt(m[2]!, 10) });
    } else if (/^until end of turn, you don't lose this mana as steps and phases end$/i.test(s)) {
      const last = [...result.effects].reverse().find((e) => e.type === "mana" || e.type === "manaCombo");
      if (!last || (last.type !== "mana" && last.type !== "manaCombo")) result.unknown.push(sentence);
      else last.persist = true;
    } else if ((m = new RegExp(`^(?:you )?draw ${NUM} cards?$`, "i").exec(s))) {
      result.effects.push({ type: "draw", who: "you", count: amount(m[1]!) });
    } else if ((m = new RegExp(`^you and (target opponent|target player|the controller of those creatures|that player) each draw (${NUM.slice(1, -1)}|that many) cards?$`, "i").exec(s))) {
      // Loran of the Third Path : « You and target opponent each draw a card » ; Nelly Borca : « you and the controller of those creatures » ;
      // Sergeant John Benton : « you and that player each draw that many cards » (les blessures de l'événement).
      const other: Who = /^target/i.test(m[1]!) ? { target: target(playerTarget(m[1]!)) } : "event";
      const n: Amount = /^that many$/i.test(m[2]!) ? "event" : amount(m[2]!);
      result.effects.push({ type: "draw", who: "you", count: n }, { type: "draw", who: other, count: n });
    } else if ((m = new RegExp(`^two target players each draw ${NUM} cards?$`, "i").exec(s))) {
      // Huddle Up : deux joueurs ciblés différents (115.3) piochent chacun.
      for (let i = 0; i < 2; i++) result.effects.push({ type: "draw", who: { target: target({ label: `joueur (${i + 1}/2)`, player: true }) }, count: amount(m[1]!) });
    } else if (/^exile up to two target cards from a single graveyard$/i.test(s)) {
      // Unlicensed Hearse : deux cartes au plus, gardées « avec » la source (elles servent à sa force et son endurance).
      for (let i = 0; i < 2; i++) {
        const t = target({ label: "carte d'un cimetière", graveyard: { types: [], whose: "any" }, upTo: true });
        result.effects.push({ type: "exile", target: t, withSource: true });
      }
    } else if ((m = /^destroy target (.+?) and target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
      // Hull Breach : « Destroy target artifact and target enchantment. » (deux cibles distinctes, toutes deux détruites).
      for (const part of [m[1]!, m[2]!]) {
        const filter = parsePermanentFilter(part)!;
        result.effects.push({ type: "destroy", target: target({ label: permanentLabel(filter), permanent: filter }) });
      }
    } else if ((m = /^(destroy|exile) (up to one )?(other |another )?target (.+)$/i.exec(s))) {
      // Palace Jailer : « exile target creature an opponent controls until an opponent becomes the monarch ».
      const untilMonarch = /^exile/i.test(m[1]!) && / until an opponent becomes the monarch$/i.test(m[4]!);
      // Mysterious Limousine : « exile up to one other target creature until ~ leaves the battlefield ».
      const untilLeaves = /^exile/i.test(m[1]!) && / until ~ leaves the battlefield$/i.test(m[4]!);
      // The Spear of Bashenga : « destroy target tapped nonland permanent that player controls » (le joueur attaqué).
      const eventPlayer = / that (?:player|opponent) controls$/i.test(m[4]!);
      const filter = parsePermanentFilter(m[4]!.replace(/ until an opponent becomes the monarch$/i, "").replace(/ until ~ leaves the battlefield$/i, "").replace(/ that (?:player|opponent) controls$/i, ""));
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { upTo: true } : {}), ...(m[3] ? { another: true } : {}), ...(eventPlayer ? { eventPlayer: true } : {}) });
      result.effects.push(m[1]!.toLowerCase() === "destroy" ? { type: "destroy", target: t } : { type: "exile", target: t, ...(untilMonarch ? { untilMonarch: true } : {}), ...(untilLeaves ? { untilLeaves: true } : {}) });
    } else if ((m = /^(?:return all cards|put each (permanent )?card) exiled with (?:~|it) (?:to|onto) the battlefield under (?:their owners' control|the control of that card's owner|its owner's control)$/i.exec(s))) {
      // Admonition Angel, Trove Warden.
      result.effects.push({ type: "returnAllExiledWith", ...(m[1] ? { permanentsOnly: true } : {}) });
    } else if (/^if a creature is put into exile this way, return each other card exiled with ~ to the battlefield under its owner's control$/i.test(s)) {
      // Mysterious Limousine : les autres cartes exilées par cette source reviennent si une créature vient d'être exilée.
      result.effects.push({ type: "returnExiledWith" });
    } else if (
      // Ajani's Presence-like, Crusade of the Dawn : « Up to two target creatures each get +1/+1 and gain lifelink until end of turn. » (une cible facultative par exemplaire, toutes différentes).
      (m = new RegExp(`^up to ${NUM} target (.+?) each get ([+-]\\d+)/([+-]\\d+)(?: and gain (.+?))? until end of turn$`, "i").exec(s)) &&
      typeof amount(m[1]!) === "number" &&
      parsePermanentFilter(m[2]!.replace(/s$/i, ""))?.types.includes("creature") &&
      keywordList(m[5] ?? "").every((k) => KEYWORD_HELP[k])
    ) {
      const filter = parsePermanentFilter(m[2]!.replace(/s$/i, ""))!;
      for (let i = 0; i < (amount(m[1]!) as number); i++) {
        const t = target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true });
        result.effects.push({ type: "pumpTarget", target: t, power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10), keywords: m[5] ? keywordList(m[5]) : [] });
      }
    } else if (
      (m = new RegExp(`^up to ${NUM} target (.+?) (?:each )?gains? (.+?) until end of turn$`, "i").exec(s)) &&
      typeof amount(m[1]!) === "number" &&
      parsePermanentFilter(m[2]!) &&
      keywordList(m[3]!).length > 0 &&
      keywordList(m[3]!).every((k) => KEYWORD_HELP[k])
    ) {
      // Invisible Force Field : « Up to four target permanents you control gain indestructible until end of turn. » (autant de cibles facultatives, toutes différentes).
      const filter = parsePermanentFilter(m[2]!.replace(/^(permanent|creature|artifact|enchantment|land)s\b/i, "$1"))!;
      for (let i = 0; i < (amount(m[1]!) as number); i++) {
        const t = target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true });
        result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[3]!) });
      }
    } else if (
      (m = /^(up to one |another )?target (.+?) (?:gets ([+-]\d+)\/([+-]\d+)(?: and gains (.+?))?|gains (.+?)) until (end of turn|your next turn)$/i.exec(s)) &&
      keywordList(m[5] ?? m[6] ?? "").every((k) => KEYWORD_HELP[k]) &&
      // Un bonus de force ne va qu'à une créature ; des mots-clés seuls, à tout permanent (Tamiyo's Safekeeping).
      (m[3] ? parsePermanentFilter(m[2]!)?.types.includes("creature") : !!parsePermanentFilter(m[2]!))
    ) {
      const filter = parsePermanentFilter(m[2]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1] ?? "") ? { upTo: true } : {}), ...(/another/i.test(m[1] ?? "") ? { another: true } : {}) });
      result.effects.push({
        type: "pumpTarget",
        target: t,
        power: m[3] ? parseInt(m[3], 10) : 0,
        toughness: m[4] ? parseInt(m[4], 10) : 0,
        keywords: m[5] ?? m[6] ? keywordList(m[5] ?? m[6]!) : [],
        ...(/next turn/i.test(m[7]!) ? { untilNextTurn: true } : {}),
        ...(pumpX ? { x: pumpX } : {}),
      });
    } else if (
      (m = /^(up to one |another )?target (.+?) (?:gets ([+-]\d+)\/([+-]\d+) and )?can't be blocked this turn$/i.exec(s)) &&
      parsePermanentFilter(m[2]!)?.types.includes("creature")
    ) {
      // « Target creature can't be blocked this turn », « Target creature with power 2 or less gets +1/+0 and can't be blocked this turn ».
      const filter = parsePermanentFilter(m[2]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1] ?? "") ? { upTo: true } : {}), ...(/another/i.test(m[1] ?? "") ? { another: true } : {}) });
      result.effects.push({ type: "pumpTarget", target: t, power: m[3] ? parseInt(m[3], 10) : 0, toughness: m[4] ? parseInt(m[4], 10) : 0, keywords: [CANT_BE_BLOCKED], ...(pumpX ? { x: pumpX } : {}) });
    } else if ((m = new RegExp(`^you gain ${NUM} life and draw ${NUM} cards?$`, "i").exec(s))) {
      result.effects.push({ type: "life", who: "you", amount: amount(m[1]!) }, { type: "draw", who: "you", count: amount(m[2]!) });
    } else if ((m = new RegExp(`^put ${NUM} cards? from your hand on top of your library(?: in any order)?$`, "i").exec(s))) {
      // « Draw three cards, then put two cards… » : la pioche se fait avant le choix.
      const prev = result.effects.at(-1);
      if (prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number") {
        result.effects.pop();
        result.effects.push({ type: "handToTop", count: amount(m[1]!) as number, drawFirst: prev.count });
      } else result.effects.push({ type: "handToTop", count: amount(m[1]!) as number });
    } else if (/^shuffle it into its owner's library$/i.test(s)) {
      result.effects.push({ type: "shuffleEventCard" });
    } else if ((m = /^(?:you may )?put (an?|any number of) (?:(\w+) )?creature cards? (with lesser power )?from your hand onto the battlefield( tapped and attacking)?$/i.exec(s))) {
      // Soulstoke (« an Elemental creature card »), Last March (« any number of creature cards »), Shadowfax (« with lesser power … tapped and attacking »).
      const any = /^any/i.test(m[1]!);
      const prev = result.effects.at(-1);
      // Last March : « Draw cards equal to …, then put any number … » : la pioche se fait avant le choix.
      const drawFirst = any && prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({
        type: "putFromHand",
        ...(m[2] ? { subtype: m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() } : {}),
        ...(drawFirst !== undefined ? { drawFirst } : {}),
        haste: false,
        sacrificeAtEnd: false,
        ...(any ? { any: true } : {}),
        ...(m[3] ? { lesserPower: true } : {}),
        ...(m[4] ? { attacking: true } : {}),
      });
    } else if ((m = new RegExp(`^each (.+? you control) deals ${NUM} damage to that creature$`, "i").exec(s)) && parsePermanentFilter(m[1]!) && typeof amount(m[2]!) === "number" && result.targets.length === 0) {
      // Sarkhan the Masterless : chaque Dragon blesse la créature qui attaque.
      result.effects.push({ type: "eachDealsDamage", filter: parsePermanentFilter(m[1]!)!, amount: amount(m[2]!) as number, to: "eventCreature" });
    } else if ((m = new RegExp(`^each (.+? you control) deals ${NUM} damage to (that opponent|that player|target opponent|target player)$`, "i").exec(s)) && parsePermanentFilter(m[1]!) && typeof amount(m[2]!) === "number") {
      // Missy : chaque créature inflige ses propres blessures (contact mortel, lien de vie, 120.3).
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "eachDealsDamage", filter, amount: amount(m[2]!) as number, to: /^that/i.test(m[3]!) ? "event" : target(playerTarget(m[3]!) as TargetSpec) });
    } else if (/^you may cast a spell from your hand without paying its mana cost$/i.test(s)) {
      // Great Intelligence's Plan : n'importe quel sort de sa main (choix scélérat).
      result.effects.push({ type: "castFromHandFree" });
    } else if ((m = /^you may cast a spell with mana value (\w+) or less from your hand without paying its mana cost$/i.exec(s)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
      // Rishkar's Expertise : la pioche se fait avant le choix (les cartes piochées peuvent être lancées).
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({ type: "castFromHandFree", maxMv: amount(m[1]!) as number, ...(drawFirst !== undefined ? { drawFirst } : {}) });
    } else if (
      /^choose any number of permanents you control that had a counter put on them this way$/i.test(s) &&
      result.effects.at(-1)?.type === "proliferate" &&
      /^those permanents phase out\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      result.effects.push({ type: "phaseOutProliferated" });
      followUps.push(/^those permanents phase out$/i);
    } else if (/^(?:that|its) (?:creature|permanent)'s controller gains life equal to its power$/i.test(s) && result.targets.length > 0) {
      // Captain Marvel, Shooting Star : « Exile up to one target creature. That creature's controller gains life equal to its power. »
      const t = result.targets.length - 1;
      result.effects.push({ type: "life", who: { controllerOf: t }, amount: { q: { stat: "power", of: t } } });
    } else if (/^you gain life equal to its power$/i.test(s) && result.targets.length === 0) {
      // Captain Marvel, Shooting Star : « Whenever a creature other than ~ is exiled from the battlefield, you gain life equal to its power. »
      result.effects.push({ type: "life", who: "you", amount: { q: { stat: "power", of: "event" } } });
    } else if ((m = /^if X is (\d+) or more, you may cast an? ([A-Z][a-z]+) spell from your hand without paying its mana cost$/i.exec(s))) {
      // West Coast Expansion : la pioche de X cartes se fait avant le choix.
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({ type: "castFromHandFree", subtype: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), ifX: parseInt(m[1]!, 10), ...(drawFirst !== undefined ? { drawFirst } : {}) });
    } else if (/^you may put a land card from your hand onto the battlefield$/i.test(s)) {
      // Growth Spiral : la pioche se fait avant le choix du terrain.
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({ type: "putFromHand", land: true, ...(drawFirst !== undefined ? { drawFirst } : {}), haste: false, sacrificeAtEnd: false });
    } else if ((m = /^(?:you may )?put an? (.+?) card with mana value X or less from your hand onto the battlefield( tapped and attacking| tapped)?, where X is ~'s power$/i.exec(s)) && putHandFilter(m[1]!)) {
      // Paladin Elizabeth Taggerdy : « … a creature card with mana value X or less … tapped and attacking, where X is ~'s power » (force de la source au moment du choix).
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({
        type: "putFromHand",
        filter: putHandFilter(m[1]!)!,
        maxMvSelfPower: true,
        ...(/attacking/i.test(m[2] ?? "") ? { attacking: true } : m[2] ? { tapped: true } : {}),
        ...(drawFirst !== undefined ? { drawFirst } : {}),
        haste: false,
        sacrificeAtEnd: false,
      });
    } else if (
      (m = /^(?:you may )?put an? (.+?) card(?: (with .+?))? from your hand onto the battlefield( tapped)?$/i.exec(s)) &&
      (putHandFilter(m[1]!, m[2]) ?? null)
    ) {
      // Elvish Pioneer, Curzon Dax, Goblin Lackey : une carte de la main filtrée (terrain de base, créature de valeur de mana ≤ 3, « Goblin permanent »…), facultative.
      // Jefferies Tube : « Draw a card. You may put a land card… » : la pioche se fait avant le choix (comme Growth Spiral).
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({
        type: "putFromHand",
        filter: putHandFilter(m[1]!, m[2])!,
        ...(m[3] ? { tapped: true } : {}),
        ...(drawFirst !== undefined ? { drawFirst } : {}),
        haste: false,
        sacrificeAtEnd: false,
      });
    } else if ((m = /^you may play (an|one|two|three) additional lands? this turn$/i.exec(s))) {
      result.effects.push({ type: "extraLand", count: m[1]!.toLowerCase() === "an" ? 1 : (NUMBER_WORDS[m[1]!.toLowerCase()] ?? 1) });
    } else if (/^that (?:creature|artifact|permanent) gains haste(?: until end of turn)?$/i.test(s) && result.effects.at(-1)?.type === "putFromHand") {
      (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).haste = true;
    } else if (/^at the beginning of the next end step, sacrifice that token unless you pay an amount of \{E\} equal to its mana value$/i.test(s) && ["copyTarget", "token"].includes(result.effects.at(-1)?.type ?? "") || (/^at the beginning of the next end step, sacrifice that token unless you pay an amount of \{E\} equal to its mana value$/i.test(s) && result.effects.at(-1)?.type === "playerCounters" && ["copyTarget", "token"].includes(result.effects.at(-2)?.type ?? ""))) {
      // Satya : « You get {E}{E}. At the beginning of the next end step, sacrifice that token unless you pay … » (le jeton créé plus haut).
      result.effects.push({ type: "delayedAtEnd", action: "sacrifice", unlessEnergyMv: true });
    } else if (/^(?:sacrifice (?:it|that (?:creature|artifact|permanent)) at the beginning of the next end step|at the beginning of the next end step, sacrifice (?:it|that (?:creature|artifact|permanent)))$/i.test(s) && result.effects.at(-1)?.type === "putFromHand") {
      (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).sacrificeAtEnd = true;
    } else if (
      (m = /^choose (target .+ card in your graveyard)$/i.exec(s)) &&
      parseGraveyardTarget(m[1]!) &&
      /^if you haven't cast a spell this turn, you may cast that card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      /^if you do, you can't cast additional spells this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
    ) {
      // Conduit of Worlds : la carte se lance (en payant son coût) si aucun sort n'a été lancé ce tour, et ce sera le seul.
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "castFromGraveyardAlone", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      followUps.push(/^if you haven't cast a spell this turn, you may cast that card$/i, /^if you do, you can't cast additional spells this turn$/i);
    } else if (
      // Night Nurse : « choose target permanent card in your graveyard that was put there from anywhere this turn. Return it to your hand. »
      (m = /^choose (target .+ card in your graveyard that was put there from anywhere this turn)$/i.exec(s)) &&
      parseGraveyardTarget(m[1]!) &&
      /^return it to your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }), to: "hand" });
      followUps.push(/^return it to your hand$/i);
    } else if (
      (m = /^choose (target .+ card in your graveyard)$/i.exec(s)) &&
      parseGraveyardTarget(m[1]!) &&
      /^you may cast that card this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "castFromGraveyardTurn", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      followUps.push(/^you may cast that card this turn$/i);
    } else if ((m = /^you may play (target \w+ card from your graveyard) without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "playFromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
    } else if ((m = /^until end of turn, each (legendary )?((?:creature|artifact|enchantment|land|planeswalker|instant|sorcery) )?card in your graveyard gains "you may (play|cast) ~ from your graveyard\.?"$/i.exec(s))) {
      const filter: GraveyardFilter = { types: m[2] ? [m[2].trim().toLowerCase()] : [], whose: "you", ...(m[1] ? { legendary: true } : {}) };
      result.effects.push({ type: "graveyardPlayable", filter, lands: m[3]!.toLowerCase() === "play" });
    } else if (/^put a \+1\/\+1 counter on ~ for each permanent destroyed this way$/i.test(s) && result.effects.at(-1)?.type === "destroyAll") {
      (result.effects.at(-1) as Extract<Effect, { type: "destroyAll" }>).countersOnSelf = true;
    } else if (
      /^you may sacrifice a creature$/i.test(s) &&
      (m = new RegExp(`^if you do, return that card to the battlefield under its owner's control with ${NUM} \\+1/\\+1 counters on it( and you become the monarch)?\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))
    ) {
      result.effects.push({ type: "sacrificeReturn", counters: amount(m[1]!) as number, monarch: !!m[2] });
      followUps.push(/^if you do, return that card to the battlefield under its owner's control with .+$/i);
    } else if (/^search your library for a creature card that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value$/i.test(s)) {
      result.effects.push({ type: "searchSharingType", mvPlus: 1 });
      followUps.push(/^put that card onto the battlefield$/i, /^shuffle$/i);
    } else if (/^choose a creature type$/i.test(s) && sentences.indexOf(sentence) === 0) {
      // Haunting Voyage : le type est choisi en lançant le sort (`chosenType`).
    } else if ((m = new RegExp(`^return (up to )?${NUM} creature cards of that type from your graveyard to the battlefield$`, "i").exec(s))) {
      result.effects.push({ type: "returnCards", count: amount(m[2]!) as number, chosenType: true });
      if (/^if (?:this spell|~) was foretold, return all creature cards of that type from your graveyard to the battlefield instead\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
        (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).allIfForetold = true;
        followUps.push(/^if (?:this spell|~) was foretold, return all creature cards of that type from your graveyard to the battlefield instead$/i);
      }
    } else if (/^target player draws X cards and loses X life, where X is the number of creatures they control of the chosen type$/i.test(s)) {
      // Pact of the Serpent : le type est choisi en lançant le sort.
      const t = target({ label: "joueur", player: true });
      const x = { q: { chosenTypeOf: t } } as const;
      result.effects.push({ type: "draw", who: { target: t }, count: x }, { type: "life", who: { target: t }, amount: { ...x, negative: true } });
    } else if ((m = /^you may cast (.+?) this turn as though they had flash$/i.exec(s)) && parseFlashClasses(m[1]!)) {
      // Alchemist's Refuge, Winding Canyons, Complete the Circuit : tous les sorts (ou ceux de cette catégorie) ce tour.
      result.effects.push({ type: "flashGrant", classes: parseFlashClasses(m[1]!)!, next: false });
    } else if ((m = /^the next (?:(.+?) )?spell you cast this turn can be cast as though it had flash$/i.exec(s)) && parseFlashClasses(m[1] ?? "")) {
      // Savage Summoning : le prochain sort de cette catégorie seulement.
      result.effects.push({ type: "flashGrant", classes: parseFlashClasses(m[1] ?? "")!, next: true });
    } else if (/^at the beginning of the next end step, destroy that creature if it attacked this turn$/i.test(s) && result.targets.length > 0) {
      result.effects.push({ type: "delayedDestroyTarget", target: result.targets.length - 1, ifAttacked: true });
    } else if ((m = /^(?:that creature|it) can't be the target of spells or abilities your opponents control this turn$/i.exec(s)) && result.targets.length > 0) {
      result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [OPPONENT_UNTARGETABLE] });
    } else if ((m = /^target (.+?) can't be the target of spells or abilities your opponents control this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Vines of Vastwood : seuls le lanceur et ses coéquipiers peuvent encore la cibler (« your opponents » : ceux du lanceur).
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "pumpTarget", target: target({ label: permanentLabel(filter), permanent: filter }), power: 0, toughness: 0, keywords: [OPPONENT_UNTARGETABLE] });
    } else if (/^return up to X target artifact and\/or non-Aura enchantment cards each with mana value X or less from your graveyard to the battlefield$/i.test(s)) {
      // Dance of the Manse : les cartes sont choisies à la résolution.
      result.effects.push({ type: "returnCards", count: "X", permanents: true, upTo: true });
    } else if (/^if X is 6 or more, those permanents are 4\/4 creatures in addition to their other types$/i.test(s) && result.effects.at(-1)?.type === "returnCards") {
      (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).bigX = true;
    } else if (/^return X target creature cards from your graveyard to the battlefield$/i.test(s)) {
      // Wake the Dead : les X cartes sont choisies à la résolution.
      result.effects.push({ type: "returnCards", count: "X" });
    } else if (/^sacrifice those creatures at the beginning of the next end step$/i.test(s) && result.effects.at(-1)?.type === "returnCards") {
      (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).sacrificeAtEnd = true;
    } else if (/^each player exiles all creature cards from their graveyard$/i.test(s)) {
      result.effects.push({ type: "livingDeath" });
      followUps.push(/^sacrifices all creatures they control$/i, /^puts all cards they exiled this way onto the battlefield$/i);
    } else if ((m = /^(up to one )?target player puts all the cards from their graveyard on the bottom of their library in a random order$/i.exec(s))) {
      result.effects.push({ type: "graveyardToBottom", who: { target: target({ label: "joueur", player: true, ...(m[1] ? { upTo: true } : {}) }) } });
    } else if ((m = /^its controller creates (.+)$/i.exec(s)) && parseToken(m[1]!.replace(/^an? /i, "")) && result.targets.length > 0) {
      result.effects.push({ type: "tokenForController", target: result.targets.length - 1, token: parseToken(m[1]!.replace(/^an? /i, ""))! });
    } else if (
      (m = new RegExp(`^(?:then )?(look at|reveal) the top ${NUM} cards of your library(?:, where x is the number of (\\w+) counters on ~)?$`, "i").exec(s)) &&
      (typeof amount(m[2]!) === "number" || amount(m[2]!) === "X") &&
      (picked = parseDigPicks(sentences.slice(sentences.indexOf(sentence) + 1)))
    ) {
      // Ingenious Smith, Wakanda Forever! : des prises facultatives d'un type donné, le reste dessous ou au cimetière.
      // Wilfred Mott : « look at the top X cards of your library, where X is the number of time counters on ~ ».
      const digX = amount(m[2]!) === "X" && !m[3];
      result.effects.push({ type: "digPicks", count: m[3] || digX ? 0 : (amount(m[2]!) as number), ...(m[3] ? { countersOnSelf: m[3].toLowerCase() } : {}), ...(digX ? { countX: true } : {}), reveal: /^reveal/i.test(m[1]!), picks: picked.picks, rest: picked.rest, ...(picked.randomOrder ? { randomOrder: true } : {}) });
      for (const used of sentences.slice(sentences.indexOf(sentence) + 1, sentences.indexOf(sentence) + 1 + picked.used)) {
        followUps.push(new RegExp(`^${escapeRe(used.replace(/\.$/, ""))}$`, "i"));
      }
    } else if (
      (m = new RegExp(`^you may put an? ${CARD_TYPE_LIST} card from among the milled cards into your hand$`, "i").exec(s)) &&
      result.effects.at(-1)?.type === "mill"
    ) {
      // T'Chaka : « mill three cards, then you may put an artifact or land card from among the milled cards into your hand ».
      result.effects.push({ type: "takeMilled", types: cardTypeList(m[1]!) });
    } else if (
      (m = new RegExp(`^(look at|reveal) the top ${NUM} cards of your library$`, "i").exec(s)) &&
      (dig = new RegExp(`^put (${NUM}|any number) of (them|those cards|legendary cards from among them) into your hand and (?:the rest|the other) (on the bottom of your library in (?:any|a random) order|on top of your library in any order|into your graveyard)\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))
    ) {
      // Stock Up, Dihada −3 : regarder les N cartes du dessus, en prendre quelques-unes, le reste dessous ou au cimetière.
      const count = amount(m[2]!);
      const take = /^any number$/i.test(dig[1]!) ? "any" : amount(dig[1]!);
      if (typeof count !== "number" || (take !== "any" && typeof take !== "number")) {
        result.unknown.push(sentence);
        continue;
      }
      // (NUM a sa propre parenthèse : dig[2])
      const rest = /graveyard/i.test(dig[4]!) ? "graveyard" : /^on top/i.test(dig[4]!) ? "top" : "bottom";
      result.effects.push({ type: "digTop", count, take, reveal: /^reveal/i.test(m[1]!), rest, ...(/legendary/i.test(dig[3]!) ? { legendary: true } : {}), ...(/random/i.test(dig[4]!) ? { randomOrder: true } : {}) });
      followUps.push(/^put (?:.+) into your hand and (?:the rest|the other) (?:on the bottom of your library in (?:any|a random) order|on top of your library in any order|into your graveyard)$/i);
    } else if (
      (m = /^look at the top (three|\d+) cards of your library$/i.exec(s)) &&
      /^put one of them into your hand, put one of them on the bottom of your library, and exile one of them\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      // Expressive Iteration : une carte en main, une dessous, une exilée.
      result.effects.push({ type: "lookSplit", count: amount(m[1]!) as number });
      followUps.push(/^put one of them into your hand, put one of them on the bottom of your library, and exile one of them$/i);
    } else if (
      (m = /^if there is an? (instant|sorcery|creature|land|artifact|enchantment) card and an? (instant|sorcery|creature|land|artifact|enchantment) card in your graveyard, instead put two of them into your hand and the rest on the bottom of your library in any order$/i.exec(s)) &&
      result.effects.at(-1)?.type === "digTop"
    ) {
      (result.effects.at(-1) as Extract<Effect, { type: "digTop" }>).takeIf = { types: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], take: 2 };
    } else if (/^create a treasure token for each card put into your graveyard this way$/i.test(s) && result.effects.at(-1)?.type === "digTop") {
      (result.effects.at(-1) as Extract<Effect, { type: "digTop" }>).treasurePerRest = true;
    } else if ((m = new RegExp(`^reveal the top ${NUM} cards of your library$`, "i").exec(s)) && /^put a land card from among them onto the battlefield and the rest into your graveyard\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "revealLandRestGraveyard", count: amount(m[1]!) as number });
      followUps.push(/^put a land card from among them onto the battlefield and the rest into your graveyard$/i);
    } else if (/^target opponent chooses a permanent they control at random and sacrifices it$/i.test(s)) {
      result.effects.push({ type: "randomSacrificeLoop", player: target({ label: "adversaire", player: true, opponent: true }) });
      followUps.push(/^if a nonland permanent is sacrificed this way, repeat this process$/i);
    } else if (
      (m = /^(target (.+? you control)|it) deals damage equal to (twice |three times )?its power to (another )?(target .+|any target)$/i.exec(s)) &&
      (m[1]!.toLowerCase() === "it" || parsePermanentFilter(m[2]!)) &&
      damageTarget(m[5]!) &&
      (m[1]!.toLowerCase() !== "it" || lastFightable() >= 0)
    ) {
      // Rabid Bite, Nature's Way, Ram Through : la créature inflige des blessures égales à sa force, sans riposte.
      // Flesh // Blood (« any target »), Punishing Punch (« twice its power »), Fall of the Hammer (« another target creature »).
      const bSpec = damageTarget(m[5]!)!;
      let a: number;
      if (m[1]!.toLowerCase() === "it") a = lastFightable();
      else {
        const fa = parsePermanentFilter(m[2]!)!;
        a = target({ label: permanentLabel(fa), permanent: fa, ...(m[4] ? { distinct: true } : {}) });
      }
      const times = m[3] ? (/twice/i.test(m[3]) ? 2 : 3) : undefined;
      result.effects.push({ type: "bite", a, b: target({ ...bSpec, ...(m[4] ? { distinct: true } : {}) }), ...(times ? { times } : {}) });
    } else if (/^if the creature you control has trample, excess damage is dealt to that creature's controller instead$/i.test(s) && result.effects.at(-1)?.type === "bite") {
      (result.effects.at(-1) as Extract<Effect, { type: "bite" }>).trampleExcess = true;
    } else if ((m = /^(another )?target ([^,]+? you control) fights (up to one )?target (creature .+)$/i.exec(s)) && parsePermanentFilter(m[2]!) && parsePermanentFilter(m[4]!)) {
      // Smell Fear : « Target creature you control fights up to one target creature you don't control. »
      // Tovolar's Huntmaster : « Another target Wolf or Werewolf you control fights target creature you don't control. »
      m = [m[0], m[2], m[3], m[4], m[1]] as unknown as RegExpExecArray;
      const fa = parsePermanentFilter(m[1]!)!;
      const fb = parsePermanentFilter(m[3]!)!;
      const a = target({ label: permanentLabel(fa), permanent: fa, ...(m[4] ? { another: true } : {}) });
      result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(fb), permanent: fb, ...(m[2] ? { upTo: true } : {}) }) });
    } else if ((m = /^target (.+?) fights another target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)?.types.includes("creature")) {
      // The Curse of Fenric : « Target Mutant fights another target creature named Fenric. » (deux objets différents, 115.3).
      const fa = parsePermanentFilter(m[1]!)!;
      const fb = parsePermanentFilter(m[2]!)!;
      const a = target({ label: permanentLabel(fa), permanent: fa, distinct: true });
      result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(fb), permanent: fb, distinct: true }) });
    } else if (
      (m = /^(?:target (.+?) (must be blocked) this turn if able|all creatures able to block target (.+?) this turn do so|target (.+?) (blocks) this turn if able)$/i.exec(s)) &&
      parsePermanentFilter(m[1] ?? m[3] ?? m[4]!)?.types.includes("creature")
    ) {
      // Irresistible Prey : « Target creature must be blocked this turn if able » ; « All creatures able to block target creature this turn do so ».
      const filter = parsePermanentFilter(m[1] ?? m[3] ?? m[4]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter });
      const keyword = m[2] ? MUST_BE_BLOCKED : m[3] ? ALL_MUST_BLOCK : BLOCKS_EACH_COMBAT;
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: [keyword] });
    } else if ((m = /^target (creature) blocks ~ this turn if able$/i.exec(s))) {
      // Tangle Angler : une exigence de blocage (509.1c).
      const f = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "forceBlock", target: target({ label: permanentLabel(f), permanent: f }) });
    } else if ((m = /^~ fights (another |up to one )?target (creature.*)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
      // Brash Taunter : « This creature fights another target creature » (la source de la capacité, 701.12).
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({ type: "fightSelf", b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] === "another " ? { another: true } : m[1] ? { upTo: true } : {}) }) });
    } else if ((m = /^(?:then )?it fights (up to one )?target (creature.*)$/i.exec(s)) && lastFightable() < 0 && result.effects.at(-1)?.type === "counterSelf" && parsePermanentFilter(m[2]!)) {
      // Ace, Fearless Rebel : « put a +1/+1 counter on ~, then it fights up to one target creature defending player controls » (« it » : la source).
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({ type: "fightSelf", b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    } else if ((m = /^(?:then )?it fights (up to one )?target (creature.*)$/i.exec(s)) && lastFightable() >= 0 && parsePermanentFilter(m[2]!)) {
      // Primal Might : « Then it fights up to one target creature you don't control. » (cible facultative).
      const filter = parsePermanentFilter(m[2]!)!;
      const a = lastFightable();
      result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    } else if ((m = /^when the creature an opponent controls dies this turn,( if you control your commander,)? you become the monarch$/i.exec(s)) && result.effects.at(-1)?.type === "fight") {
      result.effects.push({ type: "monarchIfDies", target: (result.effects.at(-1) as Extract<Effect, { type: "fight" }>).b, ifCommander: !!m[1] });
    } else if ((m = /^for each opponent, goad up to one target (.+?) that (?:player|opponent) controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Sontaran General : une cible par adversaire ; « Those creatures can't block this turn » : les mêmes cibles.
      const filter: PermanentFilter = { ...parsePermanentFilter(m[1]!)!, controller: "notYou" };
      const first = target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true });
      result.effects.push({ type: "goad", targets: [first], fromIndex: true });
      if (/^those creatures can't block this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
        result.effects.push({ type: "pumpTarget", target: first, power: 0, toughness: 0, keywords: [CANT_BLOCK], each: true });
        followUps.push(/^those creatures can't block this turn$/i);
      }
    } else if ((m = /^for each opponent, (exile|destroy) up to one target (.+?) that player controls( with mana value \d+ or (?:greater|less))?( until ~ leaves the battlefield)?$/i.exec(s)) && parsePermanentFilter(m[2]! + (m[3] ?? "")) && !(m[4] && /destroy/i.test(m[1]!))) {
      // King Solomon's Frogs ; Grasp of Fate (« … until ~ leaves the battlefield ») ; The Parting of the Ways (« destroy up to one target artifact »).
      const destroy = /destroy/i.test(m[1]!);
      const draw = !destroy && /^for each permanent exiled this way, its controller draws a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
      const filter: PermanentFilter = { ...parsePermanentFilter(m[2]! + (m[3] ?? ""))!, controller: "notYou" };
      result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), draw, ...(destroy ? { destroy: true } : {}), ...(m[4] ? { untilLeaves: true } : {}) });
      if (draw) followUps.push(/^for each permanent exiled this way, its controller draws a card$/i);
    } else if ((m = /^exile X target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Curse of the Swine : « Exile X target creatures. For each creature exiled this way, its controller creates a 2/2 green Boar creature token. »
      const filter = parsePermanentFilter(m[1]!)!;
      const first = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true, exactX: true });
      const next = /^for each (?:creature|permanent) exiled this way, its controller creates (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
      const token = next ? parseToken(next[1]!.replace(/^an? /i, "")) : null;
      result.effects.push({ type: "exileTargets", first, draw: false, ...(token ? { tokenForController: token } : {}) });
      if (token) followUps.push(/^for each (?:creature|permanent) exiled this way, its controller creates /i);
    } else if (/^exile (?:~|her|him), then return (?:her|him) to the battlefield transformed under (?:her|his|its) owner's control$/i.test(s)) {
      // Liliana, Heretical Healer, Jace, Vryn's Prodigy : la source s'exile et revient transformée (712.14a), un nouvel objet.
      result.effects.push({ type: "blinkSelf", transformed: true });
    } else if (/^exile ~$/i.test(s) && /^return it to the battlefield under its owner's control\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      // Kimoyo Beads : la source s'exile puis revient (un nouvel objet).
      result.effects.push({ type: "blinkSelf" });
      followUps.push(/^return it to the battlefield under its owner's control$/i);
    } else if (/^exile ~$/i.test(s)) {
      result.exileSelf = true;
      // Sur une capacité de permanent (corps lu avec le nom « ~ »), la source quitte le champ de bataille ; un sort est exilé par `exileSelf` en se résolvant.
      if (cardName === "~") result.effects.push({ type: "exileSelfPermanent" });
    } else if ((m = new RegExp(`^exile ~ with ${NUM} (${COUNTER_KIND_WORDS}) counters? on it$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
      result.exileSelf = true;
      result.exileSelfCounters = { kind: counterKind(m[2]!), n: amount(m[1]!) as number };
    } else if (
      // Astral Cornucopia : « Choose a color. Add one mana of that color for each charge counter on ~. » (la couleur est choisie à l'activation).
      /^choose a color$/i.test(s) &&
      (m = /^add one mana of that color for each (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "")) &&
      countOf(m[1]!)
    ) {
      result.effects.push({ type: "manaPer", mana: "any", amount: countOf(m[1]!)! });
      followUps.push(/^add one mana of that color for each /i);
    } else if (
      // Nykthos : « Choose a color. Add an amount of mana of that color equal to your devotion to that color. » (la couleur est choisie à l'activation).
      /^choose a color$/i.test(s) &&
      /^add an amount of mana of that color equal to your devotion to that color\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      result.effects.push({ type: "manaPer", mana: "any", amount: { q: { devotionToChosen: true } } });
      followUps.push(/^add an amount of mana of that color equal to your devotion to that color$/i);
    } else if ((m = /^until your next turn, (.+)$/i.exec(s)) && m[1]!.split(/,? and |, /).every((p) => /^(your life total can't change|you gain protection from (?:everything|each opponent))$/i.test(p.trim()))) {
      result.effects.push({
        type: "playerUntilNextTurn",
        lifeCantChange: /life total can't change/i.test(m[1]!),
        protection: /protection from everything/i.test(m[1]!),
        ...(/protection from each opponent/i.test(m[1]!) ? { protectionFromOpponents: true } : {}),
      });
    } else if ((m = /^(?:all|each) (.+?) phases? out$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "phaseOutAll", filter });
    } else if ((m = /^any number of target (.+?) phase out$/i.exec(s))) {
      // Clever Concealment : « Any number of target nonland permanents you control phase out. » (choisies en lançant le sort, 601.2c).
      const filter = parsePermanentFilter(m[1]!.replace(/^(permanent|creature|artifact|enchantment)s\b/i, "$1").replace(/^(nonland permanent)s\b/i, "$1"));
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }), fromIndex: true });
    } else if (/^~ phases out$/i.test(s)) {
      result.effects.push({ type: "phaseOutSelf" });
    } else if (/^~ isn't a creature until end of turn$/i.test(s)) {
      // Weeping Angel : « this creature isn't a creature until end of turn » (couche 4, perd le type et ses sous-types de créature).
      result.effects.push({ type: "selfNotCreatureTurn" });
    } else if ((m = /^(up to one )?target (.+?) phases out$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    } else if ((m = /^gain control of (target|all) (.+?)( until end of turn| for as long as you control ~)?$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({
        type: "takeControl",
        ...(m[1]!.toLowerCase() === "target" ? { target: target({ label: permanentLabel(filter), permanent: filter }) } : { filter }),
        ...(m[3] && /end of turn/i.test(m[3]) ? { untilEndOfTurn: true } : m[3] ? { whileControlSource: true } : {}),
      });
    } else if ((m = /^untap target (.+?) and gain control of it until end of turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Word of Seizing, Threaten.
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "takeControl", target: target({ label: permanentLabel(filter), permanent: filter }), untilEndOfTurn: true, untap: true });
    } else if (/^untap (?:them|it|that creature|that permanent|those permanents|those creatures)$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
      (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).untap = true;
    } else if (/^(?:they|it|that creature) gains? haste until end of turn$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
      (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).haste = true;
    } else if (
      // Captain America : « it gains vigilance and haste until end of turn » (la créature de l'événement, sans cible).
      (m = /^(?:it|that creature|that [A-Z][a-z]+) gains (.+?) until end of turn$/i.exec(s)) &&
      result.targets.length === 0 &&
      keywordList(m[1]!).length > 0 &&
      keywordList(m[1]!).every((k) => KEYWORD_HELP[k])
    ) {
      result.effects.push({ type: "pumpEvent", power: 0, toughness: 0, keywords: keywordList(m[1]!) });
    } else if ((m = /^(destroy|exile) (?:all|each) (.+)$/i.exec(s))) {
      // Nevinyrral's Disk : « all artifacts, creatures, and enchantments » (liste de types à virgules).
      const filter = parsePermanentFilter(m[2]!.replace(/^(\w+) and (\w+)$/, "$1 or $2").replace(/^((?:\w+, )+)and (\w+)$/, "$1or $2"));
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: m[1]!.toLowerCase() === "destroy" ? "destroyAll" : "exileAll", filter });
    } else if ((m = /^put (?:each|all) (.+?) on (?:the )?(top|bottom) of (?:its|their) owners?'s? librar(?:y|ies)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Terminus : « Put all creatures on the bottom of their owners' libraries. »
      result.effects.push({ type: "allToLibrary", filter: parsePermanentFilter(m[1]!)!, position: m[2]!.toLowerCase() as "top" | "bottom" });
    } else if ((m = /^return (?:each|all) (other )?(.+?) to (?:its|their) owners?'s? hands?$/i.exec(s))) {
      // Aethersquall Ancient : « Return all other creatures to their owners' hands » (pas la source).
      const filter = parsePermanentFilter(m[2]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "bounceAll", filter, ...(m[1] ? { exceptSelf: true } : {}) });
    } else if ((m = /^return an? (.+?) you control to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "bounceOwnChoose", filter: { ...parsePermanentFilter(m[1]!)!, controller: "you" } });
    } else if ((m = /^for each opponent, return up to one target (.+?) that player controls to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Vronos, Masked Inquisitor −2 : une cible par adversaire.
      const filter: PermanentFilter = { ...parsePermanentFilter(m[1]!)!, controller: "notYou" };
      result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), fromIndex: true });
    } else if ((m = /^return up to one (other )?target (.+?) to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[2]!.replace(/ or /g, " or "))) {
      // Rescue : « return up to one other target artifact or creature you control to its owner's hand ».
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, ...(m[1] ? { another: true } : {}) }) });
    } else if ((m = /^if it was an? (artifact|creature|land|enchantment) ?, put an? (\+1\/\+1|-1\/-1) counter on ~$/i.exec(s)) && result.effects.at(-1)?.type === "bounce") {
      result.effects.push({ type: "counterSelf", kind: m[2]!, count: 1, ifTargetType: { target: (result.effects.at(-1) as Extract<Effect, { type: "bounce" }>).target, type: m[1]!.toLowerCase() } });
    } else if ((m = /^return target (.+?) to its owner's hand$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter }) });
    } else if ((m = new RegExp(`^~ deals ${NUM} damage to each creature target player controls$`, "i").exec(s))) {
      result.effects.push({ type: "damageCreaturesOf", target: target({ label: "joueur", player: true }), amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to each (.+?)$`, "i").exec(s)) && parseDamageGroup(m[2]!)) {
      // Blessures de zone (120.2 : infligées en même temps). « … and you gain 2 life » : découpage en propositions.
      const group = parseDamageGroup(m[2]!)!;
      result.effects.push({ type: "damageGroup", amount: amount(m[1]!), ...group });
    } else if ((m = new RegExp(`^~ deals ${NUM} damage to each (opponent|player|creature)$`, "i").exec(s))) {
      const who = ({ opponent: "opponents", player: "players", creature: "creatures" } as const)[
        m[2]!.toLowerCase() as "opponent" | "player" | "creature"
      ];
      result.effects.push({ type: "damageEach", who, amount: amount(m[1]!) });
    } else if ((m = /^(?:~|it) deals that much damage to target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Questing Beast : « it deals that much damage to target planeswalker that player controls » (le joueur blessé, autant que les blessures de l'événement).
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "damage", target: target({ label: permanentLabel(filter), permanent: filter, eventPlayer: true }), amount: "event" });
    } else if (/^target creature deals damage to itself equal to its power$/i.test(s)) {
      // Repentance, Justice Strike : la créature ciblée est la source de ses propres blessures.
      result.effects.push({ type: "damageSelf", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }) });
    } else if ((m = /^each ((?:tapped |untapped )?creature) deals damage to itself equal to its power$/i.exec(s))) {
      // Solar Blaze, Wave of Reckoning, The Akroan War : toutes en même temps (120.2).
      result.effects.push({ type: "damageSelf", each: parsePermanentFilter(m[1]!)! });
    } else if (
      ((pendingKicked !== null && pendingKicked === result.effects.length) || (pendingDesignation && pendingDesignation.from === result.effects.length)) &&
      (m = new RegExp(`^(?:~|it|this \\w+) deals ${NUM} damage(?: to that (?:creature|permanent|player))?$`, "i").exec(s)) &&
      result.effects.slice(previousStart, sentenceStart).some((e) => e.type === "damage" && (typeof e.target === "number" || e.target === "you"))
    ) {
      // Burst Lightning, Roil Eruption : « If ~ was kicked, it deals 4 damage instead » : mêmes victimes que la phrase remplacée.
      const old = result.effects.slice(previousStart, sentenceStart).find((e) => e.type === "damage")! as Extract<Effect, { type: "damage" }>;
      result.effects.push({ type: "damage", target: old.target, amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^it deals ${NUM} damage to its controller$`, "i").exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
      // Vengeful Ancestor : « Whenever a goaded creature attacks, it deals 1 damage to its controller » : la créature de l'événement blesse son contrôleur.
      result.effects.push({ type: "damageEventController", amount: amount(m[1]!), fromEvent: true });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to that (?:creature|permanent)'s controller$`, "i").exec(s)) && result.targets.length === 0) {
      // Heat of Battle, Dingus Staff, Lust for War : le contrôleur de la créature de l'événement (dernière information connue si elle a quitté le champ de bataille).
      result.effects.push({ type: "damageEventController", amount: amount(m[1]!) });
    } else if ((m = /^(?:~|it) deals damage to (target (?:player|opponent)) equal to the number of cards in (?:that player's|their) hand$/i.exec(s))) {
      // Runeflare Trap, Sudden Impact, Gaze of Adamaro : les cartes de la main du joueur visé, comptées à la résolution.
      const idx = target(damageTarget(m[1]!)!);
      result.effects.push({ type: "damage", target: idx, amount: { q: { handOf: idx } } });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to that creature$`, "i").exec(s)) && result.targets.length === 0) {
      // Somberwald Vigilante, Inferno Elemental : « ~ deals 1 damage to that creature » (la créature de l'événement).
      result.effects.push({ type: "damage", target: "eventCard", amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^(?:then )?~ deals ${NUM} damage to that creature$`, "i").exec(s)) && result.targets.at(-1)?.permanent && result.effects.length > 0) {
      // Embrose, Dean of Shadow : « Put a +1/+1 counter on another target creature, then Embrose deals 2 damage to that creature » (la dernière cible).
      result.effects.push({ type: "damage", target: result.targets.length - 1, amount: amount(m[1]!) });
    } else if ((m = /^(?:~|it) deals that much damage to (any target|target .+)$/i.exec(s)) && damageTarget(m[1]!)) {
      // Boros Reckoner : « it deals that much damage to any target » (autant que les blessures subies, `eventAmount`).
      result.effects.push({ type: "damage", target: target(damageTarget(m[1]!)!), amount: "event" });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (.+?) and ${NUM} damage to (.+)$`, "i").exec(s)) && damageRecipients(m[2]!, m[4]!)) {
      // Lunge : « ~ deals 2 damage to target creature and 2 damage to target player or planeswalker. », Chandra's Outrage : « … and 2 damage to that creature's controller. »,
      // Psionic Blast : « … to any target and 2 damage to you. », Boulder Dash : « … to any target and 2 damage to any other target. »
      const parts = damageRecipients(m[2]!, m[4]!)!;
      let first = -1;
      ([[m[1]!, parts[0]], [m[3]!, parts[1]]] as [string, DamageRecipient][]).forEach(([n, r], i) => {
        const amt = amount(n);
        if (r.you) result.effects.push({ type: "damage", target: "you", amount: amt });
        else if (r.controllerOfPrev) result.effects.push({ type: "damageControllerOf", target: first, amount: amt });
        else {
          const idx = target(r.spec!);
          if (i === 0) first = idx;
          result.effects.push({ type: "damage", target: idx, amount: amt });
        }
      });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (?:that|its) (?:creature|permanent|land|spell|planeswalker|artifact|player or planeswalker)'s controller$`, "i").exec(s)) && result.targets.length > 0 && (result.targets.at(-1)!.permanent || result.targets.at(-1)!.spell)) {
      // Melt Terrain, Ionize : « ~ deals 2 damage to that land's controller. » (la dernière cible lue).
      result.effects.push({ type: "damageControllerOf", target: result.targets.length - 1, amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^distribute ${NUM} (\\+1/\\+1|-1/-1) counters among (.+)$`, "i").exec(s)) && dividedTargets(amount(m[1]!), m[3]!)) {
      // Grove's Bounty : « Distribute X +1/+1 counters among any number of target creatures you control. » (601.2d, un emplacement par marqueur ; au plus X).
      const d = dividedTargets(amount(m[1]!), m[3]!)!;
      const from = result.targets.length;
      const isX = amount(m[1]!) === "X";
      for (let i = 0; i < d.slots; i++) target(d.anyNumber ? { ...d.spec, anyNumber: true, repeatable: true, ...(isX ? { maxX: true } : {}) } : d.spec);
      result.effects.push({ type: "countersDivided", from, amount: amount(m[1]!), kind: m[2]! });
    } else if (
      (m = /^(?:~|it) deals X damage divided as you choose among up to (two|three) (target .+)$/i.exec(s)) &&
      damageTarget(m[2]!.replace(/ and\/or /g, " or ").replace(/\b(creature|planeswalker|player|permanent)s\b/g, "$1"))
    ) {
      // Shatterskull Smashing : X blessures réparties entre au plus deux objets ; « If X is 6 or more, ~ deals twice X damage divided … instead ».
      const spec = damageTarget(m[2]!.replace(/ and\/or /g, " or ").replace(/\b(creature|planeswalker|player|permanent)s\b/g, "$1"))!;
      const from = result.targets.length;
      target({ ...spec, anyNumber: true, repeatable: true, maxX: true, maxDistinct: NUMBER_WORDS[m[1]!.toLowerCase()] ?? 2 });
      result.effects.push({ type: "damageDivided", from, amount: "X" });
    } else if (/^if X is (\w+) or more, ~ deals twice X damage divided as you choose among them instead$/i.test(s) && result.effects.at(-1)?.type === "damageDivided") {
      const n = amount(/^if X is (\w+)/i.exec(s)![1]!);
      if (typeof n === "number") (result.effects.at(-1) as Extract<Effect, { type: "damageDivided" }>).doubleIfXAtLeast = n;
      else result.unknown.push(sentence);
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage divided as you choose among (.+)$`, "i").exec(s)) && dividedTargets(amount(m[1]!), m[2]!)) {
      // Fire Covenant, Electrolyze, Arc Lightning : blessures réparties (601.2d), un emplacement de cible par blessure.
      const d = dividedTargets(amount(m[1]!), m[2]!)!;
      const from = result.targets.length;
      for (let i = 0; i < d.slots; i++) target(d.anyNumber ? { ...d.spec, anyNumber: true, repeatable: true } : d.spec);
      result.effects.push({ type: "damageDivided", from, amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to each of (up to )?(${NUM}) (?:other )?(targets|target .+)$`, "i").exec(s)) && eachOfTargets(m[3]!, m[5]!)) {
      // Meteor Blast (sans X), Cast into the Fire : « ~ deals 2 damage to each of up to three target creatures. » : autant de cibles distinctes.
      const specs = eachOfTargets(m[3]!, m[5]!)!;
      for (let i = 0; i < specs.count; i++) {
        result.effects.push({ type: "damage", target: target({ ...specs.spec, distinct: true, ...(m[2] ? { upTo: true } : {}) }), amount: amount(m[1]!) });
      }
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (.+?)$`, "i").exec(s))) {
      // Eiganjo (canalisation) : « It deals 4 damage to target attacking or blocking creature » (« it » : la carte défaussée).
      const spec = damageTarget(m[2]!);
      if (!spec) {
        result.unknown.push(sentence);
        continue;
      }
      // Dread Presence : « ~ deals 2 damage to any target and you gain 2 life » : découpage en propositions.
      result.effects.push({ type: "damage", target: target(spec), amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^(?:you )?lose ${NUM} life$`, "i").exec(s))) {
      const n = amount(m[1]!);
      result.effects.push({ type: "life", who: "you", amount: n === "X" ? "-X" : -(n as number) });
    } else if (
      (m = /^(?:you )?create an? ((?:white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?) Aura enchantment token named ([A-Z][^.]+?) attached to (.+)$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) &&
      (mm2 = /^that token has enchant creature and "(Enchanted creature [^"]+?)\.?"\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) &&
      parsePermanentAbilities(`${mm2[1]!}.`, m[2]!).statics.length === 1 &&
      parsePermanentAbilities(`${mm2[1]!}.`, m[2]!).unknown.length === 0 &&
      (roleH = roleHost(m[3]!))
    ) {
      // The Rani : « create a red Aura enchantment token named Mark of the Rani attached to another target creature. That token has enchant
      // creature and "Enchanted creature gets +2/+2 and is goaded." » (jeton Aura nommé, comme un Rôle sans le sous-type).
      const colors = m[1]!.split(" and ").map((c) => COLORS[c]!);
      result.effects.push({ type: "roleToken", role: m[2]!, host: roleH, custom: { colors, text: `Enchant creature\n${mm2[1]!}.` } });
      followUps.push(/^that token has enchant creature and "/i);
    } else if ((m = /^(?:you )?create an? (Cursed|Monster|Royal|Sorcerer|Virtuous|Wicked|Young Hero) Role token attached to (.+)$/i.exec(s)) && (roleH = roleHost(m[2]!))) {
      // Witch's Mark, Cursed Courtier : un jeton Aura « Role » attaché à une créature (111.10j-r).
      result.effects.push({ type: "roleToken", role: m[1]!.replace(/\b\w/g, (ch) => ch.toUpperCase()), host: roleH });
    } else if ((m = /^for each (creature .+?), create an? (Cursed|Monster|Royal|Sorcerer|Virtuous|Wicked|Young Hero) Role token attached to that creature$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Asinine Antics : un jeton Rôle par créature adverse.
      result.effects.push({ type: "roleToken", role: m[2]!.replace(/\b\w/g, (ch) => ch.toUpperCase()), host: { each: parsePermanentFilter(m[1]!)! } });
    } else if ((m = /^create a tapped and attacking token that's a copy of that creature(?:, except (.+))?$/i.exec(s)) && result.targets.at(-1)?.permanent && (!m[1] || parseCopyExcept(m[1]) !== null)) {
      // Delina, Wild Mage : « choose target creature you control, then roll a d20. 1—14 | Create a tapped and attacking token that's a copy of that creature, except … ».
      const except = m[1] ? parseCopyExcept(m[1]) : undefined;
      result.effects.push({ type: "copyTarget", target: result.targets.length - 1, ...(except ? { except } : {}), attacking: true });
    } else if (/^create one of those tokens$/i.test(s) && [...result.effects].reverse().find((e) => e.type === "copyTarget" || e.type === "token")?.type === "copyTarget") {
      // Delina : « 15—20 | Create one of those tokens » : le même jeton copie que la ligne précédente de la table.
      const last = [...result.effects].reverse().find((e) => e.type === "copyTarget")!;
      const { ifRoll: _row, ...copy } = last;
      result.effects.push(structuredClone(copy) as Effect);
    } else if ((m = /^create (a tapped and attacking |a tapped )?(?:a )?token that's a copy of (up to one )?(another |other )?target (.+?)(?:, except (.+))?$/i.exec(s.replace(/^create a tapped and attacking token/i, "create a tapped and attacking a token").replace(/^create a tapped token/i, "create a tapped a token"))) && parsePermanentFilter(m[4]!) && (!m[5] || parseCopyExcept(m[5]) !== null)) {
      // Quantum Misalignment : « …, except it isn't legendary » ; Extravagant Replication : « another target nonland permanent you control ».
      // Satya : « create a tapped and attacking token that's a copy of up to one other target nontoken creature you control ».
      const filter = parsePermanentFilter(m[4]!)!;
      const except = m[5] ? parseCopyExcept(m[5]) : undefined;
      // Romana II : « Create a tapped token that's a copy of target token that entered this turn. »
      result.effects.push({ type: "copyTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[3] ? { another: true } : {}), ...(m[2] ? { upTo: true } : {}) }), ...(except ? { except } : {}), ...(m[1] && /attacking/i.test(m[1]) ? { attacking: true } : m[1] ? { tapped: true } : {}) });
    } else if (/^put a shield counter on a creature you control$/i.test(s)) {
      result.effects.push({ type: "shieldCounter" });
    } else if ((m = new RegExp(`^(?:you )?create (?:a|an|one) (tapped )?(${NAMED_TOKEN_RE}) tokens? and (?:a|an) (.+? tokens?(?: with .+)?)$`, "i").exec(s)) && parseToken(m[3]!)) {
      // Reckoner Bankbuster : « create a Treasure token and a 1/1 colorless Pilot creature token with "…" ».
      const name = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name, count: 1, tapped: !!m[1] }, { type: "token", count: 1, token: parseToken(m[3]!)!, tapped: false });
    } else if ((m = new RegExp(`^(?:you )?create your choice of (?:a|an) (${NAMED_TOKEN_RE}) token, (?:a|an) (${NAMED_TOKEN_RE}) token,? or (?:a|an) (${NAMED_TOKEN_RE}) token$`, "i").exec(s))) {
      // The Third Doctor : « create your choice of a Clue token, a Food token, or a Treasure token » (choix à la résolution).
      const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name: cap(m[1]!), orNames: [cap(m[2]!), cap(m[3]!)], count: 1, tapped: false });
    } else if ((m = new RegExp(`^(?:you )?create (?:a|an) (${NAMED_TOKEN_RE}) token or (?:a|an) (${NAMED_TOKEN_RE}) token$`, "i").exec(s))) {
      // Tireless Provisioner : « create a Food token or a Treasure token » (choix à la résolution).
      const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name: cap(m[1]!), orName: cap(m[2]!), count: 1, tapped: false });
    } else if ((m = new RegExp(`^(?:you )?create ${NUM} (tapped )?(${NAMED_TOKEN_RE}) tokens?$`, "i").exec(s))) {
      const name = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name, count: amount(m[1]!), tapped: !!m[2] });
    } else if ((m = /^create (?:a|an|one) (tapped )?(X\/X .+? tokens?(?: with .+?)?), where X is (.+)$/i.exec(s)) && parseToken(m[2]!) && quantityOf(m[3]!, -1)) {
      // Shark Typhoon : « create an X/X blue Shark creature token with flying, where X is that spell's mana value ».
      result.effects.push({ type: "token", count: 1, token: parseToken(m[2]!)!, tapped: !!m[1], sizeX: quantityOf(m[3]!, -1)! });
    } else if ((m = /^create (?:a|an|one) (tapped )?(.+? tokens?) for each (.+)$/i.exec(s)) && parseToken(m[2]!) && parsePermanentFilter(m[3]!)) {
      result.effects.push({ type: "token", count: { perPermanent: parsePermanentFilter(m[3]!)! }, token: parseToken(m[2]!)!, tapped: !!m[1] });
    } else if ((m = /^(?:~|it) deals damage to (.+?) equal to (?:(twice|three times) )?the number of (.+)$/i.exec(s)) && damageTarget(m[1]!) && parsePermanentFilter(m[3]!)) {
      // Surgehacker Mech : « it deals damage equal to twice the number of Vehicles you control to target creature … ».
      result.effects.push({ type: "damage", target: target(damageTarget(m[1]!)!), amount: { perPermanent: parsePermanentFilter(m[3]!)!, ...(m[2] ? { times: /twice/i.test(m[2]) ? 2 : 3 } : {}) } });
    } else if ((m = /^(?:~|it) deals damage equal to (twice|three times) the number of (.+?) to (target .+)$/i.exec(s)) && damageTarget(m[3]!) && parsePermanentFilter(m[2]!)) {
      result.effects.push({ type: "damage", target: target(damageTarget(m[3]!)!), amount: { perPermanent: parsePermanentFilter(m[2]!)!, times: /twice/i.test(m[1]!) ? 2 : 3 } });
    } else if ((m = /^(?:~|it) deals damage equal to the number of (.+?) to (target .+)$/i.exec(s)) && damageTarget(m[2]!) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "damage", target: target(damageTarget(m[2]!)!), amount: { perPermanent: parsePermanentFilter(m[1]!)! } });
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each of up to X target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[3]!) && typeof amount(m[1]!) === "number") {
      // Silkguard, Run the Play : « put a +1/+1 counter on each of up to X target creatures (you control) » : au plus X cibles (choisies au lancement).
      const filter = parsePermanentFilter(m[3]!)!;
      result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true }), kind: m[2]!, count: amount(m[1]!) as number, each: true });
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1|${COUNTER_KIND_WORDS}) counters? on each of up to ${NUM} target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && typeof amount(m[3]!) === "number") {
      // Katsumasa : « put a +1/+1 counter on each of up to three target noncreature artifacts » : autant de cibles facultatives.
      // The Caves of Androzani : « Put two stun counters on each of up to two target tapped creatures. »
      const filter = parsePermanentFilter(m[4]!)!;
      for (let i = 0; i < (amount(m[3]!) as number); i++) {
        result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true }), kind: m[2]!, count: amount(m[1]!) as number });
      }
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each (.+?) (target (?:player|opponent)) controls$`, "i").exec(s)) && parsePermanentFilter(m[3]!) && typeof amount(m[1]!) === "number") {
      // Collective Effort : « Put a +1/+1 counter on each creature target player controls. »
      const filter = parsePermanentFilter(m[3]!)!;
      result.effects.push({ type: "counterAll", filter, kind: m[2]!, count: amount(m[1]!) as number, player: target(playerTarget(m[4]!)) });
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on (target|each) (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!)) {
      const filter = parsePermanentFilter(m[4]!)!;
      const count = amount(m[1]!) as number;
      if (m[3]!.toLowerCase() === "each") result.effects.push({ type: "counterAll", filter, kind: m[2]!, count });
      else result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter }), kind: m[2]!, count });
    } else if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each of them$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && eachOfThem(result.effects).length > 0) {
      // Succumb to the Cold, Donatello : « Tap one or two target creatures. Put a stun counter on each of them. » : une pose par cible de la phrase précédente.
      for (const t of eachOfThem(result.effects)) result.effects.push({ type: "counterTarget", target: t, kind: counterKind(m[2]!), count: amount(m[1]!) as number });
    } else if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on (?:up to ${NUM} )?(other |another )?target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[5]!) && typeof amount(m[1]!) === "number") {
      // « put a flying counter on target creature », « put three +1/+1 counters on up to one target creature », « put a +1/+1 counter on another target creature » :
      // le nombre de cibles (« up to two target creatures »), « another / other » et les marqueurs de mot-clé se lisent ici, une seule fois.
      const filter = parsePermanentFilter(m[5]!)!;
      const upTo = /^put \S+ .+? counters? on up to /i.test(s);
      const targetsCount = m[3] ? (amount(m[3]) as number) : 1;
      if (typeof targetsCount !== "number" || Number.isNaN(targetsCount)) {
        result.unknown.push(sentence);
        continue;
      }
      for (let i = 0; i < targetsCount; i++) {
        result.effects.push({
          type: "counterTarget",
          target: target({ label: permanentLabel(filter), permanent: filter, ...(upTo ? { upTo: true } : {}), ...(m[4] ? { another: true } : {}) }),
          kind: m[2]!.toLowerCase(),
          count: amount(m[1]!) as number,
        });
      }
    } else if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each (other )?(.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && typeof amount(m[1]!) === "number") {
      // « put a +1/+1 counter on each other creature you control » (Cathars' Crusade) : la source ne reçoit rien.
      result.effects.push({ type: "counterAll", filter: parsePermanentFilter(m[4]!)!, kind: m[2]!.toLowerCase(), count: amount(m[1]!) as number, ...(m[3] ? { other: true } : {}) });
    } else if ((m = /^[Cc]reate (?:a|an|one) (\d+\/\d+) ([A-Z][a-z]+) creature token that's all colors$/.exec(s)) && parseToken(`${m[1]!} white ${m[2]!} creature token`)) {
      // Planewide Celebration : « Create a 2/2 Citizen creature token that's all colors. »
      result.effects.push({ type: "token", count: 1, token: { ...parseToken(`${m[1]!} white ${m[2]!} creature token`)!, allColors: true, colors: ["W", "U", "B", "R", "G"] }, tapped: false });
    } else if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*(?:, the(?: [A-Z][\w'-]*)+)?), an? (legendary )?(.+ creature token(?: with .+)?) that's all colors$/.exec(s)) && parseToken(m[3]!)) {
      // Mechtitan Core : « create Mechtitan, a legendary 10/10 Construct artifact creature token with flying, … that's all colors ».
      result.effects.push({ type: "token", count: 1, token: { ...parseToken(m[3]!)!, name: m[1]!, allColors: true, colors: ["W", "U", "B", "R", "G"], ...(m[2] ? { legendary: true } : {}) }, tapped: false });
    } else if (
      /^when that token leaves the battlefield, return all cards exiled with ~ except ~ to the battlefield tapped under their owners' control$/i.test(s) &&
      result.effects.at(-1)?.type === "token"
    ) {
      const token = (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token;
      token.linkExile = true;
      token.abilities = [...(token.abilities ?? []), "When ~ leaves the battlefield, return all cards exiled with the permanent that created ~ to the battlefield tapped under their owners' control."];
    } else if (/^return all cards exiled with the permanent that created ~ to the battlefield tapped under their owners' control$/i.test(s)) {
      result.effects.push({ type: "returnLinkedExile" });
    } else if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*(?:, the(?: [A-Z][\w'-]*)+)?), an? (legendary )?(.+ creature token(?: with .+)?)$/.exec(s)) && parseToken(m[3]!)) {
      // Kari Zev : « create Ragavan, a legendary 2/1 red Monkey creature token » ; Nissa : « Create Ashaya, the Awoken World, a legendary 4/4 … ».
      result.effects.push({ type: "token", count: 1, token: { ...parseToken(m[3]!)!, name: m[1]!, ...(m[2] ? { legendary: true } : {}) }, tapped: false });
    } else if (
      (m = /^(.+?) (?:enters|enter|enter the battlefield|enters the battlefield) tapped and attacking$/i.exec(s)) &&
      result.effects.at(-1)?.type === "token" &&
      (/^(it|they|that token|those tokens)$/i.test(m[1]!) || (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token.name === m[1])
    ) {
      const last = result.effects.at(-1) as Extract<Effect, { type: "token" }>;
      last.tapped = true;
      last.attacking = true;
    } else if (
      (m = /^(?:it has|they have|that token has|those tokens have) (.+)$/i.exec(s)) &&
      result.effects.at(-1)?.type === "token" &&
      tokenGrant(m[1]!)
    ) {
      // Incubator Drone : « Create a 1/1 colorless Eldrazi Scion creature token. It has "Sacrifice this token: Add {C}." » : la capacité s'ajoute au jeton qui vient d'être créé.
      const token = (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token;
      const grant = tokenGrant(m[1]!)!;
      token.keywords = [...token.keywords, ...grant.keywords];
      if (grant.abilities.length > 0) token.abilities = [...(token.abilities ?? []), ...grant.abilities];
    } else if (/^exile (?:that token|those tokens|it|them) at end of combat$/i.test(s) && result.effects.at(-1)?.type === "token") {
      (result.effects.at(-1) as Extract<Effect, { type: "token" }>).exileEndOfCombat = true;
    } else if ((m = new RegExp(`^create ${NUM} (tapped )?(.+?)( that(?:'s| are) tapped and attacking( that player)?)?$`, "i").exec(s))) {
      const token = parseToken(m[3]!);
      if (!token) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "token", count: amount(m[1]!), token, tapped: !!m[2] || !!m[4], ...(m[4] ? { attacking: true } : {}), ...(m[5] ? { attackingEvent: true } : {}) });
    } else if ((m = /^(change the target of|you may choose new targets for|change a target of) target (?:(.+?) )?spell( or ability)?( with a single target)?( to ~)?$/i.exec(s)) && (!m[5] || /^change a target/i.test(m[1]!))) {
      // Redirect, Misdirection, Deflecting Swat (115.7) : les nouvelles cibles sont choisies par le lanceur ;
      // Spellskite : « change a target of target spell or ability to this creature » (la source devient une des cibles).
      const spell = m[2] ? parseSpellFilter(m[2]) : { types: [], notTypes: [] };
      if (!spell) {
        result.unknown.push(sentence);
        continue;
      }
      const label = `${spellLabel(spell)}${m[3] ? " ou capacité" : ""}${m[4] ? " à cible unique" : ""}`;
      const spec = { label, spell, ...(m[3] ? { stackAbility: { activated: true, triggered: true } } : {}), ...(m[4] ? { singleTarget: true } : {}) };
      result.effects.push({ type: "changeTargets", target: target(spec), ...(m[5] ? { toSelf: true } : {}), ...(/^change the target/i.test(m[1]!) ? { mustChange: true } : {}) });
    } else if ((m = /^counter target ((?:[a-z]+ )*?(?:spell|activated ability|triggered ability|activated or triggered ability)(?:(?:,| or|, or) (?:[a-z]+ )*?(?:spell|activated ability|triggered ability))*)$/i.exec(s)) && /ability/i.test(m[1]!)) {
      // Stifle, Disallow, Tale's End, Consign to Memory : contrer une capacité (et/ou un sort).
      const stackAbility: { activated?: boolean; triggered?: boolean } = {};
      let spell: ReturnType<typeof parseSpellFilter> | undefined;
      let ok = true;
      for (const part of m[1]!.replace(/,? or /g, ",").split(/,\s*/).filter(Boolean)) {
        if (/^activated ability$/i.test(part)) stackAbility.activated = true;
        else if (/^triggered ability$/i.test(part)) stackAbility.triggered = true;
        else if (/^activated$/i.test(part)) stackAbility.activated = true;
        else if (/^spell$/i.test(part)) spell = { types: [], notTypes: [] };
        else if (/ spell$/i.test(part)) {
          spell = parseSpellFilter(part.replace(/ spell$/i, "")) ?? undefined;
          if (!spell) ok = false;
        }
        else ok = false;
      }
      if (!ok) {
        result.unknown.push(sentence);
        continue;
      }
      const label = [stackAbility.activated && stackAbility.triggered ? "capacité activée ou déclenchée" : stackAbility.activated ? "capacité activée" : stackAbility.triggered ? "capacité déclenchée" : "", spell ? `sort ${spellLabel(spell)}`.trim() : ""].filter(Boolean).join(" ou ");
      result.effects.push({ type: "counter", target: target({ label, stackAbility, ...(spell ? { spell } : {}) }) });
    } else if ((m = /^counter target (?:(.+) )?spell(?: unless its controller pays (?:((?:\{[^}]+\})+)(?: plus an additional \{(\d+)\} for each (.+))?|\{(\d+)\} for each (.+?)|\{X\}, where X is (.+?)))?$/i.exec(s))) {
      const spec = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
      if (!spec) {
        result.unknown.push(sentence);
        continue;
      }
      const t = target({ label: spellLabel(spec), spell: spec });
      // Montant variable (Oppressive Will, Spell Rupture) : « {1} for each card in your hand », « {X}, where X is the greatest power among creatures you control ».
      const per: { amount: Amount; each: number } | null | undefined = m[4]
        ? payPer(m[4], parseInt(m[3]!, 10))
        : m[6]
          ? payPer(m[6], parseInt(m[5]!, 10))
          : m[7]
            ? ((a) => (a ? { amount: a, each: 1 } : null))(quantityOf(m[7], t))
            : undefined;
      if (per === null) {
        result.targets.pop();
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "counter", target: t, ...(m[2] ? { unlessPay: m[2] } : {}), ...(per ? { unlessPayPer: per } : {}) });
    } else {
      // Dernier recours : sujet joueur normalisé (« each player gains 3 life », « target opponent draws two cards »…).
      const lastPlayer = () => {
        for (let i = result.targets.length - 1; i >= 0; i--) if (result.targets[i]!.player && !result.targets[i]!.permanent) return i;
        return -1;
      };
      const player = parsePlayerSentence(s, target, () => result.targets.length - 1, lastPlayer) ?? parseElidedVerb(s, result.effects.at(-1), () => result.targets.length - 1) ?? parseGroupSentence(s) ?? parsePumpSentence(s, target, () => result.targets.length - 1);
      // Quantité en facteur (effects-quantities.ts) : « … for each … », « …, where X is … » : la phrase relue sans sa quantité.
      readAfterOther = index > 0;
      const factored = player ? null : parseFactoredQuantity(s, readAlone);
      if (player) result.effects.push(...player);
      else if (factored) {
        result.targets.push(...factored.targets);
        result.effects.push(...factored.effects);
      } else result.unknown.push(sentence);
    }
  }
  flushIf();
  // Une surveillance au milieu des effets (ni la première, ni la dernière) : le moteur ne sait pas interrompre la résolution à cet endroit.
  for (let i = result.effects.length - 2; i >= 0; i--) {
    const e = result.effects[i]!;
    // Table de dé : les lignes suivantes s'excluent, le regard reste le dernier effet réellement appliqué.
    const exclusiveAfter = !!e.ifRoll && result.effects.slice(i + 1).every((f) => f.ifRoll && (f.ifRoll.min > e.ifRoll!.max || f.ifRoll.max < e.ifRoll!.min));
    if (e.type === "scry" && e.after && !exclusiveAfter) {
      result.effects.splice(i, 1);
      result.unknown.push(`${e.surveil ? "Surveil" : "Scry"} ${e.count}.`);
    }
  }
  if (wheel) result.unknown.push("puts the cards in their hand on the bottom of their library");
  // « Draw …, then discard three cards » : la pioche se fait avant le choix des cartes à défausser.
  for (let i = result.effects.length - 1; i > 0; i--) {
    const e = result.effects[i]!;
    const prev = result.effects[i - 1]!;
    if (e.type === "discardChoose" && prev.type === "draw" && prev.who === "you" && !prev.ifControls) {
      e.drawFirst = prev.count;
      result.effects.splice(i - 1, 1);
    }
  }
  for (const i of oneOrTwo) {
    const first = result.targets[i];
    const second = result.targets[i + 1];
    if (first?.upTo && second?.upTo && first.label === second.label) delete first.upTo;
  }
  return result;
}

/** Filtre d'une carte de la main : « land », « basic land », « creature » + « with mana value 3 or less », « Goblin permanent » (sous-type + permanent). */
function putHandFilter(head: string, tail?: string): PermanentFilter | null {
  const sub = /^([A-Z][a-z]+) permanent$/.exec(head.trim());
  if (sub && !tail) return { types: [], notTypes: [], subtype: sub[1]! };
  return parsePermanentFilter(tail ? `${head} ${tail}` : head);
}
