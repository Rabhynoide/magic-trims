/**
 * Préconstruits, lot 3 : statiques de combat, de couches et de règles du tour que rien d'autre ne lit (dernier recours de
 * `lireStatiquesEnDernier`, après `statiques-rares.ts`). Une phrase est dite avec des statiques existants quand c'est possible.
 */
import { parseStaticCondition } from "../statics-conditions.js";
import { parsePermanentSubject } from "../statics-filtres.js";
import { CANT_ATTACK_YOU_ANY } from "../statics-types.js";
import type { StaticAbility, StaticCondition } from "../statics-types.js";
import { ALL_MUST_BLOCK } from "../text.js";
import { CANT_BE_BLOCKED_SAUF_PROPRIETAIRE } from "../restrictions-combat.js";

type Lire = (ligne: string) => StaticAbility | null;
const TOUS_TERRAINS = ["Cave", "Desert", "Forest", "Gate", "Island", "Lair", "Locus", "Mine", "Mountain", "Plains", "Planet", "Power-Plant", "Sphere", "Swamp", "Tower", "Town", "Urza's"];
const TYPES_DE_SORT = /^(?:artifact|battle|creature|enchantment|instant|kindred|planeswalker|sorcery)$/i;
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();

export function lireStatiquePreconsLot3(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Master Biomancer : les marqueurs (la force de la source au moment de l'arrivée), puis le type en plus.
  if ((m = /^(each other creature you control) enters with a number of additional \+1\/\+1 counters on it equal to (~'s power) and as an? ([A-Z][a-z]+) in addition to its other types$/i.exec(l))) {
    const marqueurs = lire(`${m[1]!} enters with X additional +1/+1 counters on it, where X is ${m[2]!}`);
    return marqueurs?.kind === "othersEnterWithCounters" ? [marqueurs, { kind: "othersEnterAs", filter: marqueurs.filter, subtypes: [m[3]!] }] : null;
  }
  // Noble Quarry : la créature elle-même, ou l'objet qu'elle enchante grâce à la grâce (702.103).
  if (/^all creatures able to block ~ or enchanted creature do so$/i.test(l)) {
    const soi = lire("All creatures able to block ~ do so");
    return soi && [soi, { kind: "attached", keywords: [ALL_MUST_BLOCK], power: 0, toughness: 0 }];
  }
  if (/^~ has protection from the chosen player$/i.test(l)) return [{ kind: "protectionJoueurChoisi" }];
  // Mirri, Archelos : un statique qui tient tant que la source est engagée (ou dégagée).
  if ((m = /^as long as (~ is (?:un)?tapped), (.+)$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    const st = lire(m[2]!) ?? lireStatiquePreconsLot3(m[2]!, lire)?.[0];
    return when && (st?.kind === "maxAttacksYou" || st?.kind === "othersEnterTapped" || st?.kind === "othersEnterUntapped") ? [{ ...st, when }] : null;
  }
  if ((m = /^(other permanents) enter (un)?tapped$/i.exec(l))) return m[2] ? [{ kind: "othersEnterUntapped", filter: { types: [], whose: "all", others: true } }] : [{ kind: "othersEnterTapped", filters: [{ types: [], whose: "all", others: true }] }];
  // Ruxa.
  if ((m = /^for each creature you control with no abilities, you may have that creature assign its combat damage as though it weren't blocked$/i.exec(l))) return [{ kind: "assignAsUnblocked", groupe: { types: ["creature"], whose: "you", sansCapacite: true } }];
  // Kosei : trois états à la fois.
  if ((m = /^as long as (~ is enchanted), equipped, and has a counter on it, (~ (?:has|gets) .+)$/i.exec(l))) {
    const st = lire(`As long as ${m[1]!}, ${m[2]!}`);
    const autres = ["~ is equipped", "~ has a counter on it"].map((c) => parseStaticCondition(c));
    return st?.kind === "conditionalSelf" && autres.every((c): c is StaticCondition => !!c) ? [{ ...st, condition: { kind: "all", conds: [st.condition, ...autres] } }] : null;
  }
  // Mari : le même don à plusieurs types de créature.
  if ((m = /^([A-Z][a-z]+(?:, [A-Z][a-z]+)+, and [A-Z][a-z]+) (you control have .+)$/.exec(l))) {
    const lus = m[1]!.split(/, and |, /).map((t) => lire(`${t} ${m![2]!}`));
    const premier = lus[0];
    if (premier?.kind !== "anthem" || !lus.every((x) => x?.kind === "anthem")) return null;
    return [{ ...premier, filters: lus.flatMap((x) => (x as Extract<StaticAbility, { kind: "anthem" }>).filters) }];
  }
  // Omo (205.3i : tous les types de terrain).
  if ((m = /^(each land .*?|lands .*?) (?:is|are) every land type in addition to (?:its|their) other types$/i.exec(l))) {
    const st = lire(`${m[1]!} is an Island in addition to its other types`);
    return st?.kind === "layered" ? [{ ...st, addSubtypes: TOUS_TERRAINS }] : null;
  }
  // Combat Calligrapher.
  if ((m = /^([A-Z][a-z]+s) can't attack you( or planeswalkers you control)?$/.exec(l))) {
    const filter = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`${m[1]!} on the battlefield`);
    return filter && [{ kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY, filter, ...(m[2] ? { planeswalkers: true as const } : {}) }];
  }
  // Baeloth : provoquées tant que leur force reste inférieure à celle de la source (701.15).
  if (/^creatures your opponents control with power less than ~'s power are goaded$/i.test(l))
    return [{ kind: "groupDuty", duty: "attacks each combat if able", goad: true, filter: { types: ["creature"], whose: "opponents", forceSousLaSource: true } }];
  // Mocking Doppelganger (capacité ajoutée à la copie, 707.9a).
  if (/^other creatures with the same name as ~ are goaded$/i.test(l))
    return [{ kind: "groupDuty", duty: "attacks each combat if able", goad: true, filter: { types: ["creature"], whose: "all", others: true, memeNomQueLaSource: true } }];
  // Twins of Discord : soif de sang (702.54a) donnée à un groupe, un remplacement d'arrivée.
  if ((m = /^(each other .+? you control) has bloodthirst (\d+)$/i.exec(l))) {
    const st = lire(`${m[1]!} enters with an additional +1/+1 counter on it`);
    return st?.kind === "othersEnterWithCounters" ? [{ ...st, count: parseInt(m[2]!, 10), soifDeSang: true }] : null;
  }
  // Archon of Valor's Reach.
  if ((m = /^as ~ enters, choose ((?:[a-z]+, )+or [a-z]+)$/i.exec(l))) {
    const options = m[1]!.split(/, or |, /).map(cap);
    return options.every((o) => TYPES_DE_SORT.test(o)) ? [{ kind: "chooseType", what: "option", options }] : null;
  }
  if (/^players can't cast spells of the chosen type$/i.test(l)) return [{ kind: "interdit", qui: "players", quoi: [{ quoi: "lancer", sort: { classes: [], typeChoisi: true } }] }];
  // Xantcha (508.1c).
  if (/^~ attacks each combat if able and can't attack its owner or planeswalkers its owner controls$/i.test(l)) {
    const devoir = lire("~ attacks each combat if able");
    return devoir && [devoir, { kind: "pasAttaquerProprietaire" }];
  }
  // Curse of Conformity.
  if ((m = /^(.+ have base power and toughness \d+\/\d+) and lose all creature types$/i.exec(l))) {
    const st = lire(m[1]!);
    return st?.kind === "layered" ? [{ ...st, perdTypesDeCreature: true }] : null;
  }
  // Seeker of Slaanesh (508.1d).
  if ((m = /^(?:[A-Z][A-Za-z' ]+ — )?each opponent must attack with at least one creature each combat if able$/i.exec(l))) return [{ kind: "adversairesDoiventAttaquer" }];
  // Dancer's Chakrams : le « tu » de la capacité donnée est le contrôleur de la créature équipée, « other » ne la compte pas.
  if ((m = /^(equipped creature gets [+-]\d+\/[+-]\d+, has lifelink) and "other commanders you control get ([+-]\d+)\/([+-]\d+) and have lifelink,?" and is an? ([A-Z][a-z]+) in addition to its other types$/i.exec(l))) {
    const st = lire(m[1]!.replace(", has", " and has"));
    return st?.kind === "attached" ? [{ ...st, addTypes: [m[4]!] }, { kind: "anthem", parHote: true, filters: [{ types: [], commander: true, whose: "you", others: true }], keywords: ["lifelink"], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) }] : null;
  }
  // Astrologian's Planisphere, Nerd Rage : un type en plus ou une règle de main, puis la capacité donnée.
  if ((m = /^equipped creature is an? ([A-Z][a-z]+) in addition to its other types and has ("whenever .+ and whenever .+")$/i.exec(l))) {
    const st = lire(`Equipped creature has "${m[2]!.replace(/^"whenever (.+?) and whenever (.+?), (.+)"$/i, (_, a: string, b: string, e: string) => `Whenever ${a}, ${e}" and "Whenever ${b}, ${e}`)}"`);
    return st?.kind === "attached" && st.grantText?.length === 2 ? [{ ...st, addTypes: [m[1]!] }] : null;
  }
  if ((m = /^(enchanted creature has) "you have no maximum hand size\.?" and (".+")$/i.exec(l))) {
    const st = lire(`${m[1]!} ${m[2]!}`);
    return st ? [{ kind: "noMaxHandSize", hote: true }, st] : null;
  }
  // Fallaji Wayfarer : l'identité couleur ne se joue pas en partie (903.4).
  if ((m = /^(~ is all colors)\. this ability doesn't affect its color identity$/i.exec(l))) {
    const st = lire(m[1]!);
    return st && [st];
  }
  // Zinnia : « gains offspring » en le lançant (702.175a) : un mot-clé donné au sort.
  if ((m = /^creature spells you cast gain offspring ((?:\{[^}]+\})+) as you cast them$/i.exec(l))) return [{ kind: "grantSpellKeyword", keyword: `Offspring ${m[1]!}`, types: ["creature"], notTypes: [] }];
  // Soulflayer (702.66).
  if ((m = /^if a creature card with flying was exiled with ~'s delve ability, ~ has flying\. the same is true for (.+)$/i.exec(l)))
    return [{ kind: "motsClesDe", de: { zone: "fouillees" }, motsCles: ["flying", ...m[1]!.toLowerCase().split(/, and |, /).map((k) => k.trim())] }];
  // Manascape Refractor.
  if (/^~ has all activated abilities of all lands on the battlefield$/i.test(l)) return [{ kind: "imprintAbilities", activees: { zone: "terrains" } }];
  if (/^you may spend mana as though it were mana of any color to pay the activation costs of ~'s abilities$/i.test(l)) return [{ kind: "activationsToutesCouleurs" }];
  // Hazel's Brewmaster.
  if ((m = /^([A-Z][a-z]+s) you control have all activated abilities of all creature cards exiled with ~$/i.exec(l))) {
    const pour = parsePermanentSubject(`${m[1]!} you control`);
    return pour && [{ kind: "imprintAbilities", activees: { zone: "exileAvecElle", type: "creature" }, pour }];
  }
  // Rex, Mairsil : les cartes en exil qui portent un marqueur donné.
  if ((m = /^~ has all activated abilities of all cards (you own )?in exile with ([a-z]+) counters on them(\. you may activate each of those abilities only once each turn)?$/i.exec(l)))
    return [{ kind: "imprintAbilities", activees: { zone: "exilMarque", marqueur: m[2]!, ...(m[1] ? { aToi: true as const } : {}) }, ...(m[3] ? { uneFoisParTour: true as const } : {}) }];
  // Become the Pilot.
  if ((m = /^(enchanted creature gets [+-]\d+\/[+-]\d+) and can't be blocked unless it's attacking its owner or a permanent its owner controls$/i.exec(l))) {
    const st = lire(m[1]!);
    return st?.kind === "attached" ? [{ ...st, keywords: [...st.keywords, CANT_BE_BLOCKED_SAUF_PROPRIETAIRE] }] : null;
  }
  // Mystic Barrier.
  if (/^each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent$/i.test(l)) return [{ kind: "attaqueDansLaDirection" }];
  return null;
}
