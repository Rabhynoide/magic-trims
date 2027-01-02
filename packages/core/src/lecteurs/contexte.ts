/**
 * Contexte de lecture d'un sort (`parseSpellEffects`) : le résultat en cours, les aides qui créent des cibles,
 * et l'état porté d'une phrase à l'autre (conditions en attente « If you do, … », « If ~ was kicked, … », table de dé…).
 * Les lecteurs (`lecteurs/*.ts`) reçoivent ce contexte `c` et lisent la phrase `c.s`.
 * Déplacement pur du code de `effects.ts` (issue #465) : aucun changement de lecture.
 */
import { chosenSourceOf } from "../damage-redirect.js";
import { amount, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { damageTarget } from "../effects-helpers.js";
import { offsetTargets, parseSpellFilter, spellLabel } from "../effects-match.js";
import type { Amount, ChosenSource, Effect, PreventBy, PreventTo, SpellEffects, TargetSpec, ThisWay } from "../effects-types.js";
import type { CastAltKind } from "../effects-types-condition.js";
import type { ConditionDessus } from "../effects-types-effets-9.js";
import { parseSpellEffects } from "../effects.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS, selfToTilde, NUM } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";
import { normaliserVotesEtDes } from "./votes-des-salles.js";
import { splitSentencesOutsideQuotes, villainSplit } from "./outils.js";

/** Le destinataire d'un morceau de « deals N damage to … and N damage to … » ; `null` si un morceau n'est pas compris. */
export type DamageRecipient = { spec?: TargetSpec; you?: boolean; controllerOfPrev?: boolean };
// Phrase non reconnue : elle est relue découpée en propositions (effects-clauses.ts), à la suite et dans le même contexte
// (cibles, condition de tête portée par toutes les propositions). Si l'une n'est pas lue, l'état d'avant la phrase est rétabli
// et la phrase entière reste « non reconnue » : jamais d'effet ni de cible partiels. L'état est copié, car une proposition peut
// compléter un effet déjà lu (« untap it » après « gain control of target creature »).
type Snapshot = { index: number; sentence: string; effects: Effect[]; targets: TargetSpec[]; unknown: number; followUps: RegExp[] };

/** État mutable de la lecture, partagé par tous les lecteurs. */
interface EtatLecture {
  roleH: Extract<Effect, { type: "roleToken" }>["host"] | null;
  mm2: RegExpExecArray | null;
  wheel: "event" | "all" | null;
  revealing: Extract<Effect, { type: "shuffleIntoLibrary" }> | null;
  approach: boolean;
  /** Lecture en cours d'une prévention « until your next turn » (relue comme « this turn ») : pas de seconde réécriture. */
  untilNextTurnPrevention?: boolean;
  keepOne: boolean;
  keepAll: boolean;
  repeatProcessX: boolean;
  pendingIf: { from: number; cond: NonNullable<Effect["ifControls"]> } | null;
  pendingGraveyard: { from: number; cond: NonNullable<Effect["ifGraveyard"]> } | null;
  pendingMainPhase: number | null;
  /** Might of Old Krosa : « If you cast this spell during your main phase, … instead » : les effets de la phrase d'avant, à n'appliquer que hors de la phase principale (si la phrase est lue). */
  pendingMainPhaseInstead: { from: number; to: number } | null;
  /** Beza : « Create a Treasure token if an opponent controls more lands than you » : condition lue par `parseStaticCondition`, vérifiée à la résolution (`ifCond`). */
  pendingCond: { from: number; cond: NonNullable<Effect["ifCond"]> } | null;
  pendingDesignation: { from: number; cond: NonNullable<Effect["ifDesignation"]> } | null;
  pendingKicked: number | null;
  pendingKickedWith: { with?: string; times?: number; /** « if it wasn't kicked ». */ not?: boolean };
  pendingGift: { from: number; not: boolean } | null;
  /** Coût supplémentaire facultatif payé (`ifExtra`) : « If this spell's additional cost was paid, … » (`not` : « … unless … »). */
  pendingExtra: { from: number; not: boolean } | null;
  pendingPaid: number | null;
  pendingFromHand: number | null;
  /** Delayed Blast Fireball : « If this spell was cast from exile, … » (`ifCastFromExile`). */
  pendingFromExile: number | null;
  /** Moment of Glory, Ruthless Negotiation : « If ~ was cast from a graveyard, … » (`ifCastFromGraveyard`). */
  pendingFromGraveyard: number | null;
  /** Adamant, Opus, « if {W} was spent to cast ~ » (`ifManaSpent`). */
  pendingManaSpent: { from: number; cond: NonNullable<Effect["ifManaSpent"]> } | null;
  pendingCastAlt: { from: number; kind: CastAltKind; /** « … cost was paid this turn ». */ ceTour?: boolean } | null;
  /** « If excess damage was dealt this way, … » : l'effet lu à partir de `from` (`ifExces`). */
  pendingExces: { from: number } | null;
  pendingFlip: { from: number; result: "win" | "lose"; /** Fiery Gambit : « If you win two or more flips » (au moins N tirages gagnés, aucun perdu). */ minWins?: number } | null;
  pendingPrevented: { from: number; prevention: Extract<Effect, { type: "preventDamage" }>; from_?: ChosenSource } | null;
  pendingClash: { from: number; result: "win" | "lose" } | null;
  pendingVote: { from: number; option: string; tie: boolean } | null;
  pendingMostLife: boolean;
  chosenGroup: number[];
  pendingPerVote: { from: number; option: string; sentence: string } | null;
  rollRow: { from: number; min: number; max: number; /** « If the result is 3 or less, … » : cette phrase seulement. */ seule?: true } | null;
  pendingNoCounters: { from: number; kind: string } | null;
  pendingSelfCounters: { from: number; kind: string; atLeast: number; event?: boolean } | null;
  pendingXAtLeast: { from: number; n: number } | null;
  pendingTargetIs: { from: number; cond: NonNullable<Effect["ifTargetIs"]> } | null;
  pendingThisWay: { from: number; way: ThisWay } | null;
  sentenceStart: number;
  previousStart: number;
  beforePreviousStart: number;
  current: Snapshot | null;
  group: (Snapshot & { end: number }) | null;
  readAfterOther: boolean;
  /** Phrase en cours (après retrait du point final et du mot de capacité), relue par les lecteurs ; un lecteur qui la réécrit met aussi à jour `c.s`. */
  s: string;
  /** Phrase en cours, telle que découpée (pour `result.unknown`). */
  sentence: string;
  /** Rang de la phrase en cours dans `sentences`. */
  index: number;
  pumpSelfX: { amount: Amount; power: boolean; toughness: boolean } | null;
  pumpX: { amount: Amount; power: boolean; toughness: boolean } | null;
  prev: Effect | undefined;
  /** Brique « dessus de la bibliothèque » : la condition de la phrase précédente, pour le morceau qui suit « then ». */
  condDessus?: { index: number; cond: ConditionDessus; sujet?: string };
}

export type Lecture = ReturnType<typeof nouvelleLecture>;
/** Un lecteur : vrai si la phrase en cours est lue (ou signalée non reconnue) et que la suivante peut commencer. */
export type Lecteur = (c: Lecture) => boolean;

export function nouvelleLecture(oracleText: string, cardName: string, options: { alternative?: boolean; dessus?: boolean }) {
  const c: EtatLecture = {
    roleH: null,
    mm2: null,
    wheel: null,
    revealing: null,
    approach: false,
    keepOne: false,
    keepAll: false,
    repeatProcessX: false,
    pendingIf: null,
    pendingGraveyard: null,
    pendingMainPhase: null,
    pendingMainPhaseInstead: null,
    pendingCond: null,
    pendingDesignation: null,
    pendingKicked: null,
    pendingKickedWith: {},
    pendingGift: null,
    pendingExtra: null,
    pendingPaid: null,
    pendingFromHand: null,
    pendingFromExile: null,
    pendingFromGraveyard: null,
    pendingManaSpent: null,
    pendingCastAlt: null,
    pendingExces: null,
    pendingFlip: null,
    pendingPrevented: null,
    pendingClash: null,
    pendingVote: null,
    pendingMostLife: false,
    chosenGroup: [],
    pendingPerVote: null,
    rollRow: null,
    pendingNoCounters: null,
    pendingSelfCounters: null,
    pendingXAtLeast: null,
    pendingTargetIs: null,
    pendingThisWay: null,
    sentenceStart: 0,
    previousStart: 0,
    beforePreviousStart: 0,
    current: null,
    group: null,
    readAfterOther: false,
    s: "",
    sentence: "",
    index: 0,
    pumpSelfX: null,
    pumpX: null,
    prev: undefined,
  };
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
  /** « up to two target creatures » (Redeem), « X target creatures » (Serene Sunset) : un seul mot « target », plusieurs cibles différentes. */
  const ciblesMultiples = (t: string): TargetSpec | null => {
    const mm = /^(up to (two|three|four)|X) target (.+?)s$/i.exec(t);
    const filter = mm ? parsePermanentFilter(mm[3]!) : null;
    if (!mm || !filter) return null;
    return { label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, ...(mm[2] ? { max: NUMBER_WORDS[mm[2].toLowerCase()]! } : { maxX: true, exactX: true }) };
  };
  /** Le destinataire d'une prévention (« you », « creatures you control », « target creature », « this creature ») : `null` si non compris. Ne crée aucune cible. */
  const preventRecipient = (text: string): { to: PreventTo; spec?: TargetSpec } | null => {
    const t = text.trim();
    let mm: RegExpExecArray | null;
    if (/^you$/i.test(t)) return { to: { you: true } };
    if (/^you and planeswalkers you control$/i.test(t)) return { to: { you: true, planeswalkers: true } };
    if (/^players$/i.test(t)) return { to: { players: true } };
    if (/^(?:~|it)$/i.test(t)) return { to: { self: true } };
    // Mutational Advantage : « those permanents » : le groupe de l'effet précédent (« Permanents you control with counters on them gain … »).
    if (/^those (?:permanents|creatures)$/i.test(t) && result.effects.at(-1)?.type === "grantAll") return { to: { thoseGranted: true } };
    // Maze of Ith : « that creature » : la dernière cible lue.
    if (/^that (?:creature|permanent)$/i.test(t) && result.targets.length > 0) return { to: { target: result.targets.length - 1 } };
    if ((mm = /^you and(?:\/or)? (.+? you control)$/i.exec(t)) && parsePermanentFilter(mm[1]!)) return { to: { you: true, creatures: parsePermanentFilter(mm[1]!)! } };
    // Fylgja, Kithkin Armor : la créature qu'enchante la source.
    if (/^enchanted creature$/i.test(t)) return { to: { attached: true } };
    // Energy Arc : « those creatures » : toutes les créatures ciblées par la phrase d'avant.
    if (/^those creatures$/i.test(t) && result.targets.at(-1)?.anyNumber) return { to: { target: result.targets.length - 1, eachTarget: true } };
    // Wojek Apothecary (irradiation).
    if (/^target creature and each other creature that shares a color with it$/i.test(t)) return { to: { target: -1, radiance: true }, spec: { label: "créature", permanent: { types: ["creature"], notTypes: [] } } };
    // Samite Censer-Bearer, Kitsune Palliator : un bouclier par objet.
    if ((mm = /^each (creature(?: you control)?)( and each player)?$/i.exec(t))) return { to: { each: true, creatures: parsePermanentFilter(mm[1]!)!, ...(mm[2] ? { players: true } : {}) } };
    // Cautery Sliver : « target player, planeswalker, or Sliver creature ».
    if ((mm = /^target player, planeswalker, or (.+)$/i.exec(t))) {
      const filter = parsePermanentFilter(mm[1]!);
      return filter ? { to: { target: -1 }, spec: { label: `joueur, planeswalker ou ${permanentLabel(filter)}`, player: true, permanent: { types: [...new Set(["planeswalker", ...filter.types])], notTypes: [], anyOf: [{ types: ["planeswalker"], notTypes: [] }, filter] } } } : null;
    }
    const plusieurs = ciblesMultiples(t);
    if (plusieurs) return { to: { target: -1, eachTarget: true }, spec: plusieurs };
    if (/^(?:any target|target .+)$/i.test(t)) {
      const spec = damageTarget(t);
      return spec ? { to: { target: -1 }, spec } : null;
    }
    // Avacyn, Guardian Angel : « another target creature » (pas la source elle-même).
    if ((mm = /^another (target .+)$/i.exec(t))) {
      const spec = damageTarget(mm[1]!);
      return spec?.permanent ? { to: { target: -1 }, spec: { ...spec, another: true } } : null;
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
    if (/^those creatures$/i.test(t) && result.targets.at(-1)?.anyNumber) return { by: { target: result.targets.length - 1, eachTarget: true } };
    // Dromoka's Command, Hallow : « target [instant or sorcery] spell ».
    if ((mm = /^target (?:(.+) )?spell$/i.exec(t))) {
      const spell = mm[1] ? parseSpellFilter(mm[1]) : { types: [], notTypes: [] };
      return spell ? { by: { target: -1, spell: true }, spec: { label: mm[1] ? spellLabel(spell) : "sort", spell } } : null;
    }
    const plusieurs = ciblesMultiples(t);
    if (plusieurs) return { by: { target: -1, eachTarget: true }, spec: plusieurs };
    if (/^target .+$/i.test(t)) {
      const spec = damageTarget(t);
      return spec ? { by: { target: -1 }, spec } : null;
    }
    // Encircling Fissure, Terrifying Presence, Haze Frog, Moonmist.
    if (/^creatures target opponent controls$/i.test(t)) return { by: { creatures: { player: -1 } }, spec: playerTarget("target opponent") };
    if (/^creatures other than target creature$/i.test(t)) return { by: { creatures: { except: { target: -1 } } }, spec: { label: "créature", permanent: { types: ["creature"], notTypes: [] } } };
    if (/^other creatures$/i.test(t)) return { by: { creatures: { others: true } } };
    // Lithomancer's Focus, Repel the Abominable : toute source, sorts et permanents non-créatures compris.
    if (/^colorless sources$/i.test(t)) return { by: { sources: { colorless: true } } };
    if ((mm = /^non-([A-Z][a-z]+) sources$/.exec(t))) return { by: { sources: { notType: mm[1]! } } };
    // Forcefield, Circle of Protection: Shadow : la créature choisie doit être non bloquée, avoir ce mot-clé (609.7b : revérifié aux blessures).
    if (/^an unblocked creature of your choice$/i.test(t)) return { by: { chosen: { types: ["Creature"], filter: parsePermanentFilter("unblocked creature")! } } };
    if ((mm = /^a creature of your choice (with .+)$/i.exec(t))) {
      const filter = parsePermanentFilter(`creature ${mm[1]!}`);
      return filter ? { by: { chosen: { types: ["Creature"], filter } } } : null;
    }
    if (/^creatures$/i.test(t)) return { by: { creatures: {} } };
    // Comeuppance : « by sources you don't control ».
    if (/^sources you don't control$/i.test(t)) return { by: { notYours: true } };
    // Surge of Salvation : « black and/or red sources ».
    if ((mm = /^(white|blue|black|red|green)(?:(?:,? and\/or|,? or) (white|blue|black|red|green))? sources$/i.exec(t))) {
      const COLOR: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
      return { by: { colors: [mm[1]!, mm[2]].filter((w): w is string => !!w).map((w) => COLOR[w.toLowerCase()]!) } };
    }
    // Prismatic Strands, Avacyn : « sources of the color of your choice » (couleur choisie à la résolution).
    if (/^sources of the color of your choice$/i.test(t)) return { by: { colorOfChoice: true } };
    const chosen = chosenSource(t);
    if (chosen) return { by: { chosen } };
    if ((mm = /^non-([A-Za-z]+) creatures$/i.exec(t))) return { by: { creatures: { notType: mm[1]!.charAt(0).toUpperCase() + mm[1]!.slice(1).toLowerCase() } } };
    if (/^creatures your opponents control$/i.test(t)) return { by: { creatures: { opponents: true } } };
    const filter = parsePermanentFilter(t);
    return filter && filter.types.includes("creature") ? { by: { creatures: { filter } } } : null;
  };
  const parsePrevention = (what: string, nextWord: string | undefined, kind: string | undefined, tailRaw: string): Extract<Effect, { type: "preventDamage" }> | null => {
    // Samite Pilgrim, Battlefield Medic, Acolyte's Reward : « the next X damage …, where X is … ».
    const ou = nextWord === "X" ? /^(.+), where X is (.+)$/i.exec(tailRaw) : null;
    const combien = ou ? quantityOf(ou[2]!, -1) : undefined;
    if (combien === null) return null;
    if (ou) tailRaw = ou[1]!;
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
      ...(combien !== undefined ? { next: combien } : typeof next === "number" || next === "X" ? { next } : {}),
      ...(both ? { both: true } : {}),
      ...(to ? { to: to.to } : {}),
      ...(by ? { by: by.by } : {}),
    };
    // « each creature » : seulement pour un bouclier de N blessures (sans nombre, la lecture de groupe suffit).
    if (eff.to?.each && eff.next === undefined) return null;
    if (spec) {
      const idx = target(spec);
      if (eff.to?.target === -1) eff.to = { ...eff.to, target: idx };
      if (eff.by?.target === -1) eff.by = { ...eff.by, target: idx };
      const cr = eff.by?.creatures;
      if (cr?.player === -1) eff.by = { creatures: { ...cr, player: idx } };
      if (cr?.except) eff.by = { creatures: { ...cr, except: { target: idx } } };
    }
    return eff;
  };
  /** « Prevent all combat damage target creature would deal this turn » (Restrain : « that would be dealt by target attacking creature » passe par `parsePrevention`). */
  const parsePreventionByTarget = (specText: string, kind: string | undefined): Extract<Effect, { type: "preventDamage" }> | null => {
    const src = preventSource(specText);
    if (!src?.spec) return null;
    const idx = target(src.spec);
    return { type: "preventDamage", ...(/^combat/i.test(kind ?? "") ? { combat: true } : {}), ...(/^noncombat/i.test(kind ?? "") ? { noncombat: true } : {}), by: { ...src.by, target: idx } };
  };
  const damageRecipient = (text: string, second: boolean): DamageRecipient | null => {
    const t = text.trim();
    if (/^you$/i.test(t)) return { you: true };
    if (second && /^(?:(?:that|its) (?:creature|permanent|land|spell|planeswalker|artifact|enchantment)'s controller|its controller)$/i.test(t)) return { controllerOfPrev: true };
    const up = /^up to one (target .+)$/i.exec(t);
    const other = /^any other target$/i.test(t);
    const spec = damageTarget(other ? "any target" : up ? up[1]! : t);
    return spec ? { spec: { ...spec, ...(up ? { upTo: true } : {}), ...(other || second ? { distinct: true } : {}), ...(/^another target\b/i.test(t) ? { otherThanPrevious: true } : {}) } } : null;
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
    // Dragonlord Atarka : « target creatures and/or planeswalkers your opponents control » (« your opponents control » reste au pluriel).
    const plural = (t: string) => t.replace(/\b(creature|planeswalker|player|artifact|enchantment|permanent|battle|opponent)s\b(?! control)/g, "$1");
    const spec = (rest: string) => (/^targets$/i.test(rest) ? damageTarget("any target") : /^target /i.test(rest) ? damageTarget(plural(rest).replace(/ and\/or /g, " or ")) : null);
    let m: RegExpExecArray | null;
    if ((m = /^any number of (other )?(targets|target .+)$/i.exec(what))) {
      const sp = spec(m[2]!);
      // 601.2d : chaque cible reçoit au moins 1, donc au plus `total` emplacements.
      // Broodlord : « any number of other target creatures you control » (pas la source).
      return sp ? { spec: { ...sp, ...(m[1] ? { another: true } : {}), ...(typeof total === "number" ? { max: total } : {}) }, slots: 1, anyNumber: true } : null;
    }
    // Blaster Hulk : « 8 damage divided as you choose among up to eight targets ».
    if ((m = new RegExp(`^up to ${NUM} (other )?(targets|target .+)$`, "i").exec(what))) {
      const max = amount(m[1]!);
      const sp = spec(m[3]!);
      return sp && typeof max === "number" && max === total && max >= 1 && max <= 10 ? { spec: { ...sp, upTo: true, repeatable: true, ...(m[2] ? { another: true } : {}) }, slots: max, anyNumber: false } : null;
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
  // Ugin's Binding : « Whenever you cast …, you may exile this card from your graveyard. When you do, … » : une capacité déclenchée qui ne fonctionne que
  // depuis le cimetière (`fromGraveyard`), jamais celle du sort lui-même : lue par triggers.ts, pas par la lecture du sort.
  const isCastTrigger = (line: string) =>
    /^(?:storm|gravestorm|demonstrate|haunt|ripple \d+|recover\b.+|when the creature ~ haunts dies, .+)$/i.test(line.trim()) ||
    // Mangara's Blessing, Edgar's Awakening : « When [a spell or ability an opponent controls causes] you [to] discard this card, … » : une capacité déclenchée du cimetière, toute la ligne.
    /^When (?:you discard|a spell or ability an opponent controls causes you to discard) (?:this card|~)[ ,]/i.test(line.trim()) ||
    /^(?:[A-Z][\w' ]* — )?When you cast ~[ ,]/i.test(line.trim()) && parsePermanentAbilities(line.trim(), cardName).triggers.some((t) => t.condition.on === "cast" && t.condition.self) ||
    (/^(?:When(?:ever)?|At the beginning of) /i.test(line.trim()) && /\bfrom your graveyard\b/i.test(line) && ((r) => r.unknown.length === 0 && r.triggers.length === 1 && !!r.triggers[0]!.fromGraveyard)(parsePermanentAbilities(line.trim(), cardName)));
  const text = normaliserVotesEtDes(selfToTilde(oracleText, cardName))
    .split("\n")
    .filter((line) => !isCastTrigger(line))
    .join("\n");
  /** Les morceaux qui suivent « , then » dans leur phrase (« If you do, A, then B » : « B »). */
  const suitesDePhrase = new Set<string>();
  const noterSuites = (morceaux: string[]) => {
    for (const x of morceaux.slice(1)) suitesDePhrase.add(x.trim());
    return morceaux;
  };
  const sentences = text
    .split("\n")
    .flatMap((line) => splitSentencesOutsideQuotes(line))
    // « Scry 2, then draw two cards. »
    // La fusion (« exile them, then meld them into … ») reste une seule phrase.
    // « exile ~, then return her to the battlefield transformed under her owner's control » (Liliana, Heretical Healer) : une seule action.
    // Jace, Cunning Castaway : « Whenever … this turn, draw a card, then discard a card. » : tout le corps appartient à la capacité retardée (603.7a).
    .flatMap((s) => (/then meld them into|^whenever [^,"]+ this turn, [^"]+$|, then (?:sacrifices|destroys) the rest\.?$|shuffles? the cards from (?:their|your) hand into (?:their|your) library, then draws? that many cards\.?$|^any number of target opponents each discard their hands?, then draw \w+ cards?\.?$|^put any number of cards from your hand on the bottom of your library, then draw that many cards plus \w+\.?$|^(?:.*, )?exile (?:~|her|him), then return (?:her|him) to the battlefield transformed under (?:her|his|its) owner's control\.?$/i.test(s) ? [s] : villainSplit(s) ?? noterSuites(seuilPartout(splitThenOutsideQuotes(s)))))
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
      const fixed = s.replace(/^((?:then )?put .+? counters? on) (?:him|her)(\.?)$/i, "$1 ~$2").replace(/^(prevent all (?:combat )?damage that would be dealt to) (?:him|her) /i, "$1 ~ ");
      const afterHim = i > 0 && /^put .+? counters? on (?:him|her)\.?$/i.test(all[i - 1]!);
      return afterHim ? fixed.replace(/^(?:he|she) (gains|gets|has|can) /i, "~ $1 ") : fixed;
    })
    .map((s) => s.trim())
    .filter(Boolean);
  // La cible précédente d'un « it fights … » : la dernière cible de créature.
  const lastFightable = () => result.targets.length - 1;
  // Torment of Hailfire : la phrase « Repeat the following process X times » s'applique à la suivante.
  // Les phrases qui complètent un effet déjà lu (Living Death, Cavalier of Thorns, Tyrant of Discord).
  const followUps: RegExp[] = [];
  // Cadeau (702.174) : « If the gift was promised, … » (`not` : « If the gift wasn't promised, … »).
  // « If you do, … » après « you may pay … {E} ».
  // 615.5 : la suite d'une prévention (« If damage is prevented this way, ~ deals that much damage to any target ») : les effets lus à partir de `from` passent dans `prevention.then`.
  // Hunted by The Family : les cibles de « Choose up to four target creatures … » (« For each of them, … »).
  // Dilemme du conseil : « … for each sprout vote » : les quantités lues sont multipliées par le nombre de votes.
  // Table de dé : la ligne en cours s'applique à toutes les phrases suivantes jusqu'à la ligne suivante.
  // « If a land card was milled this way, … » : les cartes déplacées par un effet précédent.
  const flushIf = () => {
    if (c.pendingPrevented) {
      const moved = result.effects.splice(c.pendingPrevented.from);
      if (moved.length > 0) {
        c.pendingPrevented.prevention.then = [...(c.pendingPrevented.prevention.then ?? []), ...moved];
        if (c.pendingPrevented.from_) c.pendingPrevented.prevention.thenFrom = c.pendingPrevented.from_;
      }
    }
    c.pendingPrevented = null;
    if (c.pendingThisWay) for (const e of result.effects.slice(c.pendingThisWay.from)) e.ifThisWay = c.pendingThisWay.way;
    c.pendingThisWay = null;
    if (c.pendingTargetIs) for (const e of result.effects.slice(c.pendingTargetIs.from)) e.ifTargetIs = c.pendingTargetIs.cond;
    c.pendingTargetIs = null;
    if (c.pendingIf) for (const e of result.effects.slice(c.pendingIf.from)) e.ifControls = c.pendingIf.cond;
    if (c.pendingGraveyard) for (const e of result.effects.slice(c.pendingGraveyard.from)) e.ifGraveyard = c.pendingGraveyard.cond;
    c.pendingGraveyard = null;
    if (c.pendingMainPhase !== null) for (const e of result.effects.slice(c.pendingMainPhase)) e.ifMainPhase = true;
    if (c.pendingMainPhaseInstead && c.pendingMainPhase !== null && result.effects.length > c.pendingMainPhase) {
      for (const e of result.effects.slice(c.pendingMainPhaseInstead.from, c.pendingMainPhaseInstead.to)) e.ifMainPhase = false;
    }
    c.pendingMainPhaseInstead = null;
    if (c.pendingNoCounters) for (const e of result.effects.slice(c.pendingNoCounters.from)) e.ifSelfNoCounters = c.pendingNoCounters.kind;
    c.pendingNoCounters = null;
    if (c.pendingSelfCounters) for (const e of result.effects.slice(c.pendingSelfCounters.from)) e.ifSelfCounters = { kind: c.pendingSelfCounters.kind, atLeast: c.pendingSelfCounters.atLeast, ...(c.pendingSelfCounters.event ? { event: true } : {}) };
    c.pendingSelfCounters = null;
    if (c.pendingXAtLeast) for (const e of result.effects.slice(c.pendingXAtLeast.from)) e.ifXAtLeast = c.pendingXAtLeast.n;
    c.pendingXAtLeast = null;
    c.pendingIf = null;
    c.pendingMainPhase = null;
    if (c.pendingCond) for (const e of result.effects.slice(c.pendingCond.from)) e.ifCond = c.pendingCond.cond;
    c.pendingCond = null;
    if (c.pendingDesignation) for (const e of result.effects.slice(c.pendingDesignation.from)) e.ifDesignation = c.pendingDesignation.cond;
    c.pendingDesignation = null;
    if (c.pendingKicked !== null)
      for (const e of result.effects.slice(c.pendingKicked)) {
        e.ifKicked = !c.pendingKickedWith.not;
        if (c.pendingKickedWith.with) e.ifKickedWith = c.pendingKickedWith.with;
        if (c.pendingKickedWith.times) e.ifKickedTimes = c.pendingKickedWith.times;
      }
    c.pendingKicked = null;
    c.pendingKickedWith = {};
    if (c.pendingGift) for (const e of result.effects.slice(c.pendingGift.from)) e.ifGift = !c.pendingGift.not;
    c.pendingGift = null;
    if (c.pendingExtra) for (const e of result.effects.slice(c.pendingExtra.from)) e.ifExtra = !c.pendingExtra.not;
    c.pendingExtra = null;
    if (c.pendingPaid !== null) for (const e of result.effects.slice(c.pendingPaid)) e.ifPaid = true;
    c.pendingPaid = null;
    if (c.pendingFromHand !== null) for (const e of result.effects.slice(c.pendingFromHand)) e.ifCastFromHand = true;
    c.pendingFromHand = null;
    if (c.pendingFromExile !== null) for (const e of result.effects.slice(c.pendingFromExile)) e.ifCastFromExile = true;
    c.pendingFromExile = null;
    if (c.pendingFromGraveyard !== null) for (const e of result.effects.slice(c.pendingFromGraveyard)) e.ifCastFromGraveyard = true;
    c.pendingFromGraveyard = null;
    if (c.pendingManaSpent) for (const e of result.effects.slice(c.pendingManaSpent.from)) e.ifManaSpent = c.pendingManaSpent.cond;
    c.pendingManaSpent = null;
    if (c.pendingCastAlt) for (const e of result.effects.slice(c.pendingCastAlt.from)) {
      e.ifCastAlt = c.pendingCastAlt.kind;
      if (c.pendingCastAlt.ceTour) e.ifCastAltThisTurn = true;
    }
    c.pendingCastAlt = null;
    if (c.pendingExces) for (const e of result.effects.slice(c.pendingExces.from)) e.ifExces = true;
    c.pendingExces = null;
    if (c.pendingFlip) for (const e of result.effects.slice(c.pendingFlip.from)) { if (c.pendingFlip.minWins !== undefined) e.ifFlipsWon = c.pendingFlip.minWins; else e.ifFlip = c.pendingFlip.result; }
    c.pendingFlip = null;
    if (c.pendingClash) for (const e of result.effects.slice(c.pendingClash.from)) e.ifClash = c.pendingClash.result;
    c.pendingClash = null;
    if (c.pendingVote) for (const e of result.effects.slice(c.pendingVote.from)) e.ifVote = { option: c.pendingVote.option, ...(c.pendingVote.tie ? { tie: true } : {}) };
    c.pendingVote = null;
    if (c.pendingPerVote) {
      const added = result.effects.slice(c.pendingPerVote.from);
      const q = { votes: c.pendingPerVote.option };
      const scale = (n: unknown) => (typeof n === "number" && n > 0 ? { q, times: n } : null);
      const ok =
        added.length > 0 &&
        added.every((e) => {
          if ((e.type === "draw" || e.type === "token" || e.type === "namedToken" || e.type === "investigate" || e.type === "mill" || e.type === "exileTop" || e.type === "counterAll") && scale(e.count)) return (e.count = scale(e.count)!), true;
          if ((e.type === "life" || (e.type === "damageGroup" && e.permanents.length === 0)) && scale(e.amount)) return (e.amount = scale(e.amount)!), true;
          if (e.type === "counterSelf" && e.times === undefined) return (e.times = { q }), true;
          return false;
        });
      if (!ok) {
        // Une phrase intérieure non reconnue est déjà signalée.
        if (added.length > 0) result.effects.splice(c.pendingPerVote.from);
        if (!result.unknown.includes(c.pendingPerVote.sentence)) result.unknown.push(c.pendingPerVote.sentence);
      }
    }
    c.pendingPerVote = null;
    if (c.rollRow) for (const e of result.effects.slice(c.rollRow.from)) e.ifRoll = { min: c.rollRow.min, max: c.rollRow.max };
  };
  // Début des effets de la phrase courante et de la précédente (« If ~ was kicked, … instead » remplace la phrase d'avant).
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
    c.pendingIf = c.pendingGraveyard = c.pendingTargetIs = c.pendingNoCounters = c.pendingSelfCounters = c.pendingXAtLeast = c.pendingCastAlt = c.pendingExces = c.pendingFlip = c.pendingClash = c.pendingVote = c.pendingPerVote = c.pendingThisWay = null;
    c.pendingPrevented = null;
    c.pendingMainPhaseInstead = null;
    c.pendingMainPhase = c.pendingCond = c.pendingKicked = c.pendingDesignation = c.pendingGift = c.pendingExtra = c.pendingPaid = c.pendingFromHand = c.pendingFromExile = c.pendingFromGraveyard = c.pendingManaSpent = null;
    c.pendingKickedWith = {};
  };
  // Quantité en facteur (effects-quantities.ts) : une phrase relue sans sa quantité, hors contexte (même carte, contexte neuf).
  // `readAfterOther` : la phrase n'est pas la première du texte.
  const relireSeule = (inner: string, shiftTargets = false) => {
    const read = parseSpellEffects(`${inner.charAt(0).toUpperCase()}${inner.slice(1)}.`, cardName);
    const extra = Object.keys(read).filter((k) => !["targets", "effects", "unknown"].includes(k));
    if (read.unknown.length > 0 || read.effects.length === 0 || extra.length > 0) return null;
    // Seulement si la carte n'a pas encore de cible (numéros des cibles, pronoms « it », « that creature »).
    // Exception (Malanthrope : « Exile target player's graveyard. Put a +1/+1 counter on ~ for each creature card exiled this way ») : une phrase
    // d'après, sans cible ni pronom (gardés par le contrôle plus bas), ne dépend d'aucun numéro de cible.
    // Dark Salvation (`shiftTargets`) : « up to one target creature gets -1/-1 … for each Zombie that player controls » après « Target player creates … » :
    // les cibles de la phrase viennent après celles déjà lues, leurs numéros sont décalés.
    if (shiftTargets && c.readAfterOther && result.targets.length > 0 && read.targets.length > 0) {
      const off = result.targets.length;
      return { effects: read.effects.map((e) => offsetTargets(e, off)), targets: read.targets };
    }
    if (result.targets.length > 0 && (read.targets.length > 0 || !c.readAfterOther)) return null;
    // Après une autre phrase, un pronom renvoie à ce qu'elle a désigné (« Destroy all creatures target player controls. For each
    // creature that died this way, that player creates … ») : relue seule, la phrase le lirait autrement.
    // « then it deals X damage » (Rolling Hamsphere) garde sa lecture : les blessures viennent de la source de la capacité.
    if (c.readAfterOther && /\b(?:that player|that creature|that card|those|they|them|their|its controller|its owner|it)\b/i.test(inner.replace(/^it deals\b/i, ""))) return null;
    return { effects: read.effects, targets: read.targets };
  };
  const readAlone = Object.assign(relireSeule, { base: () => result.targets.length });
  return Object.assign(c, { oracleText, cardName, options, result, target, roleHost, preventRecipient, chosenSource, preventSource, suitesDePhrase, parsePrevention, parsePreventionByTarget, damageRecipient, damageRecipients, eachOfTargets, dividedTargets, isCastTrigger, text, sentences, lastFightable, followUps, flushIf, snapshot, oneOrTwo, restore, readAlone });
}

/** « A, then B » coupé en deux phrases, sauf à l'intérieur d'un texte entre guillemets (Tezzeret, Artifice Master : l'emblème « …, search your library for a permanent card, put it onto the battlefield, then shuffle »). */
/** Kirtar's Wrath : « If there are seven or more cards in your graveyard, instead destroy …, then create … » : le seuil vaut pour toute la phrase, donc pour chaque morceau (sauf un simple mélange, qui suit sa recherche). */
function seuilPartout(morceaux: string[]): string[] {
  const seuil = morceaux.length > 1 ? /^(?:[a-z]+(?: [a-z]+)? — )?(?:then )?(if there are \w+ or more [^,"]*\bin your graveyard), /i.exec(morceaux[0]!) : null;
  return seuil ? morceaux.map((x, i) => (i > 0 && !/^(?:that player )?shuffles?\.?$/i.test(x) ? `${seuil[1]!.charAt(0).toUpperCase()}${seuil[1]!.slice(1)}, ${x}` : x)) : morceaux;
}

function splitThenOutsideQuotes(s: string): string[] {
  if (!s.includes('"')) return s.split(/,\s*then\s+/i);
  const parts: string[] = [];
  let start = 0;
  const re = /,\s*then\s+/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if ((s.slice(0, m.index).match(/"/g) ?? []).length % 2 === 1) continue;
    parts.push(s.slice(start, m.index));
    start = m.index + m[0].length;
  }
  parts.push(s.slice(start));
  return parts;
}
