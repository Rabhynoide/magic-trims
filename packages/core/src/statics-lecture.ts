import { rewriteLineForced } from "./effects-synonyms.js";
import { counterKey } from "./counters.js";
import { parseDamageModify, parseDamagePrevent } from "./damage-modify.js";
import { parseDamageRedirect } from "./damage-redirect.js";
import { parseDrawReplace, parseLifeGainReplace } from "./life-draw-replace.js";
import { marquerLeDonneur } from "./donneur.js";
import { COND_EXTRA, blockMoreKeyword, capaciteNommantLEquipement, extraBlocksOf, ASSIGNS_TOUGHNESS, ASSIGNS_TOUGHNESS_IF_GREATER, CAN_ATTACK_DESPITE_DEFENDER, ALL_MUST_BLOCK, MUST_BE_BLOCKED_BY_ONE, CANT_ATTACK, CANT_BE_BLOCKED, CANT_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, MUST_BE_BLOCKED, expandKeywordReminders, keywordList, NUMBER_WORDS, oracleLines, selfToTilde, stripAbilityWord } from "./text.js";
import { CANT_ATTACK_YOU_ANY, type CountSpec, type PermFilter, type StaticAbility, type StaticCondition, filterHooks, parseCopyExceptHook, parseGraveyardReplace, parsePermanentFilter } from "./statics-types.js";
import { parseStaticCondition } from "./statics-conditions.js";
import { COLOR_WORDS, NOT_SUBTYPES, PERMANENT_TYPES, capitalize, grant, parseAnthem, parseBlockerMatch, parseCount, parseFlashClasses, parsePermanentGroup, parsePermanentSubject, parseSpellClass, parseSujetsCombat, parseXValue, quotedGrants, singularSubtype } from "./statics-filtres.js";
import { restrictionKeyword } from "./restrictions-combat.js";
import { parseNombre } from "./statics-decomptes.js";
import { enteringWith } from "./statics-mots-cles.js";
import { isCreatureSubtype } from "./statics-couts.js";
import { parseCoutDonne } from "./statics-couts-donnes.js";
import { parseAbilityCostMod, parseAbilityCostModPair } from "./statics-lecture-couts-capacites.js";
import { parseAltKeywordGrant } from "./statics-lecture-mots-cles-cout.js";
import { parseStatiqueEnPlus } from "./statics-en-plus.js";
import { parseLigneInterdit } from "./statics-interdits.js";
import { lireRemplacement } from "./statics-remplacements.js";
import { parseStatiqueCouleur, parseTraverseeParType } from "./statics-couleurs.js";
import { lireStatiqueNom } from "./statics-noms.js";
import { lirePermissionAinsi } from "./statics-permission-ainsi.js";
import { lireStatiquesEnDernier, sousCondition } from "./statics-directes.js";
import { remplacementDonne } from "./lecteurs/statiques-manquantes-o1.js";
import { RE_TANT_QUE_SI } from "./motifs-phrases.js";
import type { Effect, SpellEffects } from "./effects-types.js";
import { conditionManaDepense, origineDe } from "./lecteurs/mana-depense.js";

const BEFORE_COMBAT_STEPS = ["untap", "upkeep", "draw", "main1", "beginCombat"];

export const COMBAT_STEPS = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];

/** Phrases de « Cast ~ only … » qui désignent des étapes : [texte anglais, étapes, libellé français]. */
const CAST_STEP_PHRASES: [RegExp, string[], string][] = [
  [/^during combat before blockers are declared$/i, ["beginCombat", "declareAttackers"], "pendant le combat, avant la déclaration des bloqueurs"],
  [/^during combat after blockers are declared$/i, ["declareBlockers", "combatDamage", "endCombat"], "pendant le combat, après la déclaration des bloqueurs"],
  [/^during combat$/i, COMBAT_STEPS, "pendant le combat"],
  [/^during the declare attackers step$/i, ["declareAttackers"], "pendant l'étape de déclaration des attaquants"],
  [/^during the declare blockers step$/i, ["declareBlockers"], "pendant l'étape de déclaration des bloqueurs"],
  [/^(?:before combat or during combat )?before blockers are declared$/i, ["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers"], "avant la déclaration des bloqueurs"],
  [/^before the combat damage step$/i, ["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers", "declareBlockers"], "avant l'étape des blessures de combat"],
  [/^during your end step$/i, ["end"], "pendant ta étape de fin de tour"],
  [/^during an opponent's upkeep$/i, ["upkeep"], "pendant l'entretien d'un adversaire"],
  [/^during your declare attackers step$/i, ["declareAttackers"], "pendant ton étape de déclaration des attaquants"],
  [/^before attackers are declared$/i, BEFORE_COMBAT_STEPS, "avant la déclaration des attaquants"],
  [/^after combat$/i, ["main2", "end", "cleanup"], "après le combat"],
  [/^during an opponent's turn, before attackers are declared$/i, BEFORE_COMBAT_STEPS, "avant la déclaration des attaquants"],
  [/^during an opponent's turn after their upkeep step$/i, ["draw", "main1", "beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat", "main2", "end", "cleanup"], "après l'entretien"],
  // Capacités activées (602.5b) : Dwarven Armory, Desert, Dwarven Sea Clan, Maddening Imp, Ebon Praetor.
  [/^during any upkeep step$/i, ["upkeep"], "pendant une étape d'entretien"],
  [/^during your upkeep$/i, ["upkeep"], "pendant ton entretien"],
  [/^during the end of combat step$/i, ["endCombat"], "pendant l'étape de fin de combat"],
  [/^before the end of combat step$/i, ["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers", "declareBlockers", "combatDamage"], "avant l'étape de fin de combat"],
  [/^before combat$/i, ["untap", "upkeep", "draw", "main1"], "avant le combat"],
];


/** Le reste d'un « Cast ~ only … » ou « Activate only … » : étapes, tour, condition (plusieurs morceaux reliés par « and only »). */
export function parseCastWhen(rest: string): StaticAbility | null {
  const out: { steps?: string[]; turn?: "you" | "opponent"; attacked?: boolean; when?: StaticCondition; labels: string[] } = { labels: [] };
  for (const raw of rest.split(/ and only /i)) {
    const part = raw.trim();
    let m: RegExpExecArray | null;
    if ((m = /^if (.+)$/i.exec(part))) {
      if (/^you(?:'ve| have) been attacked this step$/i.test(m[1]!)) {
        out.attacked = true;
        out.labels.push("si tu es attaqué");
      } else {
        const when = parseStaticCondition(m[1]!);
        if (!when || out.when) return null;
        out.when = when;
        out.labels.push("si la condition est remplie");
      }
      continue;
    }
    if (/^during your turn$/i.test(part)) {
      out.turn = "you";
      out.labels.push("pendant ton tour");
      continue;
    }
    if (/^during an opponent's turn$/i.test(part)) {
      out.turn = "opponent";
      out.labels.push("pendant le tour d'un adversaire");
      continue;
    }
    let ok = false;
    for (const [re, steps, fr] of CAST_STEP_PHRASES) {
      const on = /^(.+?) on (an opponent's|your) turn(?:( before blockers are declared))?$/i.exec(part);
      const onPart = on ? (on[1]! + (on[3] ?? "")).trim() : "";
      const target = on && re.test(onPart) ? onPart : part;
      if (!re.test(target)) continue;
      if (out.steps) return null;
      out.steps = steps;
      out.labels.push(fr);
      if (on && target === onPart) {
        out.turn = /^your$/i.test(on[2]!) ? "you" : "opponent";
        out.labels.push(out.turn === "you" ? "pendant ton tour" : "au tour d'un adversaire");
      } else if ((m = /^during (your|an opponent's) /i.exec(part))) {
        // Festival, Siren's Call, Trade Caravan : l'étape d'un joueur donné, pas de n'importe quel tour.
        out.turn = /^your$/i.test(m[1]!) ? "you" : "opponent";
      }
      ok = true;
      break;
    }
    if (!ok) return null;
  }
  if (!out.steps && !out.turn && !out.attacked && !out.when) return null;
  return { kind: "castWhen", ...(out.steps ? { steps: out.steps } : {}), ...(out.turn ? { turn: out.turn } : {}), ...(out.attacked ? { attacked: true } : {}), ...(out.when ? { when: out.when } : {}), label: out.labels.join(", ") };
}


/**
 * Une ligne qui porte deux effets statiques : Inkfathom Infiltrator « ~ can't block and can't be blocked. »,
 * Sneaky Homunculus « ~ can't block or be blocked by creatures with power 2 or greater. » ; `null` si la ligne n'est pas de ce genre.
 */
export function parseStaticPair(line: string): StaticAbility[] | null {
  const l = line.replace(/\.$/, "").trim();
  const traversees = parseTraverseeParType(l);
  if (traversees) return traversees;
  let m: RegExpExecArray | null;
  // Varchild : « Survivors your opponents control can't block, and they can't attack you or planeswalkers you control. » : deux statiques.
  if ((m = /^(.+?) can't block, and they can't attack you or planeswalkers you control$/i.exec(l))) {
    const deux = [parseStaticLine(`${m[1]!} can't block`), parseStaticLine(`${m[1]!} can't attack you or planeswalkers you control`)];
    if (deux.every((s): s is StaticAbility => !!s)) return deux;
  }
  // Thryx, Cunning Nightbonder : « Spells … you cast … cost {1} less to cast and can't be countered ».
  if ((m = /^(.*\bspells\b.*) (cost \{\d+\} less to cast) and (can't be countered)$/i.exec(l))) {
    const deux = [parseStaticLine(`${m[1]!} ${m[2]!}`), parseStaticLine(`${m[1]!} ${m[3]!}`)];
    if (deux.every((s): s is StaticAbility => !!s)) return deux;
  }
  const plusieurs = (...lignes: string[]): StaticAbility[] | null => {
    const lus = lignes.map((x) => parseStaticLine(x));
    return lus.every((s): s is StaticAbility => !!s && !Array.isArray(s)) ? lus : null;
  };
  // Runechanter's Pike : « Equipped creature has first strike and gets +X/+0, where X is … » ; Katilda : « Enchanted creature has flying, …, and it gets +X/+X, where X is … ».
  if ((m = /^((?:enchanted|equipped) creature) (has [^"]+?),? and (?:it )?(gets [+-](?:X|\d+)\/[+-](?:X|\d+), where X is .+)$/i.exec(l))) {
    const deux = plusieurs(`${m[1]!} ${m[2]!}`, `${m[1]!} ${m[3]!}`);
    if (deux) return deux;
  }
  // Aspect of Wolf : « gets +X/+Y, where X is … and Y is … » ; Phyrexian Ingester : « … the exiled creature card's power and Y is its toughness ».
  if ((m = /^(.+? gets) \+X\/\+Y, where X is (.+?),? and Y is (.+)$/i.exec(l))) {
    const y = /^its (?:power|toughness)$/i.test(m[3]!) && /'s (?:power|toughness)$/i.test(m[2]!) ? m[2]!.replace(/'s \w+$/, `'s ${m[3]!.slice(4)}`) : m[3]!;
    const deux = plusieurs(`${m[1]!} +X/+0, where X is ${m[2]!}`, `${m[1]!} +0/+X, where X is ${y}`);
    if (deux) return deux;
  }
  // Criminal Past : « Commander creatures you own have menace and "…" » : le mot-clé, puis la capacité donnée.
  if ((m = /^(commander creatures you own) have ([a-z ]+?) and ("[^"]+")$/i.exec(l))) {
    const deux = plusieurs(`${m[1]!} have ${m[2]!}`, `${m[1]!} have ${m[3]!}`);
    if (deux) return deux;
  }
  // Nighthowler : « ~ and enchanted creature each get +X/+X, where X is … ».
  if ((m = /^~ and ((?:enchanted|equipped) creature) each get (.+)$/i.exec(l))) {
    const deux = plusieurs(`~ gets ${m[2]!}`, `${m[1]!} gets ${m[2]!}`);
    if (deux) return deux;
  }
  // Visions of Dominance : « Flashback {8}{G}{G}. ~ costs {X} less to cast this way, where X is … » (601.2f ; la réduction ne vaut que depuis le cimetière).
  if ((m = /^flashback (?:\{[^}]+\})+\. (?:~|this spell) costs \{X\} less to cast this way, where X is (.+)$/i.exec(l))) {
    const x = parseNombre(m[1]!);
    if (x) return [{ kind: "selfCost", amount: 1, x, duCimetiere: true }];
  }
  const coutCapacites = parseAbilityCostModPair(l, (x) => parseStaticLine(x));
  if (coutCapacites) return coutCapacites;
  // Incarnations (Wonder) : « As long as this card is in your graveyard and you control an Island, creatures you control have flying. »
  if ((m = /^as long as ~ is in your graveyard(?: and (.+?))?, ((?:creatures|lands) you control (?:have|get) .+)$/i.exec(l))) {
    const st = parseStaticLine(m[1] ? `As long as ${m[1]}, ${m[2]!}` : m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1));
    if (st?.kind === "anthem") return [{ ...st, fromGraveyard: true }];
  }
  // Terrains « Thriving » : « This land enters tapped. As it enters, choose a color other than red. »
  // Mirage Mesa, Big Apple, 3 a.m. : « This land enters tapped. As it enters, choose a color. »
  if (/^~ enters tapped\. as it enters, choose a color$/i.test(l)) return [{ kind: "entersTapped" }, { kind: "chooseType", what: "color" }];
  if ((m = /^~ enters tapped\. as it enters, choose a color other than (white|blue|black|red|green)$/i.exec(l))) return [{ kind: "entersTapped" }, { kind: "chooseType", what: "color", options: colorsOtherThan(m[1]!) }];
  // Hold for Questioning, Encrust, Stuck in Summoner's Sanctum : « Enchanted permanent doesn't untap during its controller's untap step and its activated abilities can't be activated. »
  if ((m = /^((?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker)) doesn't untap during its controller's untap step and its activated abilities can't be activated$/i.exec(l))) {
    const a = parseStaticLine(`${m[1]!} doesn't untap during its controller's untap step`);
    const b = parseStaticLine(`${m[1]!} gets +0/+0 and its activated abilities can't be activated`);
    if (a && b) return [a, b];
  }
  // Enchanted River's Grasp, Stop Cold : « Enchanted permanent loses all abilities and doesn't untap during its controller's untap step. »
  if ((m = /^((?:enchanted|equipped) \w+) (.+?) and (doesn't untap during its controller's untap step)$/i.exec(l))) {
    const deux = [parseStaticLine(`${m[1]!} ${m[2]!}`), parseStaticLine(`${m[1]!} ${m[3]!}`)];
    if (deux.every((x): x is StaticAbility => !!x)) return deux;
  }
  // De-evolve, Fog on the Barrow-Downs : « Enchanted creature gets -4/-0, can't block, and is a Salamander », « … is a Spirit and can't attack or block » : le type remplace ses types de créature (205.1a).
  if ((m = /^enchanted creature (?:(gets [+-]\d+\/[+-]\d+), )?(can't (?:attack or block|attack|block)),? and is an? ([A-Z][a-z]+)$/i.exec(l)) || (m = /^enchanted creature ()is an? ([A-Z][a-z]+) and (can't (?:attack or block|attack|block))$/i.exec(l))) {
    const [verbe, type] = /^can't/i.test(m[2]!) ? [m[2]!, m[3]!] : [m[3]!, m[2]!];
    const st = isCreatureSubtype(type) ? parseStaticLine(`Enchanted creature ${m[1] || "gets +0/+0"} and ${verbe}`) : null;
    if (st?.kind === "attached") return [{ ...st, addTypes: [type], remplaceTypesCreature: true }];
  }
  // Retro-Mutation : « Enchanted creature is a Turtle with base power and toughness 0/1. It can't attack and loses all abilities. »
  if ((m = /^(enchanted creature is an? \w+ with base power and toughness \d+\/\d+)\. it (can't (?:attack or block|attack|block)) and loses all abilities$/i.exec(l))) {
    const a = parseStaticLine(`${m[1]!} and loses all abilities`);
    const b = parseStaticLine(`Enchanted creature ${m[2]!}`);
    if (a && b) return [a, b];
  }
  // Dance of the Dead : « Enchanted creature gets +1/+1 and doesn't untap during its controller's untap step. »
  if ((m = /^((?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker)) gets ([+-]\d+\/[+-]\d+) and doesn't untap during its controller's untap step$/i.exec(l))) {
    const a = parseStaticLine(`${m[1]!} gets ${m[2]!}`);
    const b = parseStaticLine(`${m[1]!} doesn't untap during its controller's untap step`);
    if (a && b) return [a, b];
  }
  // « Enchanted creature gets +2/+2 as long as it's a Vampire. Otherwise, it gets -2/-2. » : deux effets, la condition et sa négation.
  if ((m = /^(enchanted|equipped) creature (gets [+-]\d+\/[+-]\d+(?: and has [a-z ]+)?) as long as it's (an? [A-Za-z]+|white|blue|black|red|green|legendary)\. otherwise, it (gets [+-]\d+\/[+-]\d+(?: and has [a-z ]+)?)$/i.exec(l))) {
    const mot = m[3]!.replace(/^an? /i, "");
    const low = mot.toLowerCase();
    const cond = COLOR_WORDS[low] ? { color: COLOR_WORDS[low]! } : low === "legendary" ? { supertype: "Legendary" } : ["artifact", "enchantment", "creature", "land"].includes(low) ? { type: low } : isCreatureSubtype(mot) ? { subtype: mot } : null;
    const a = grant(m[2]!);
    const b = grant(m[4]!);
    if (cond && a && b && !a.perCount && !b.perCount) return [{ kind: "attached", ...a, ifHost: cond }, { kind: "attached", ...b, ifHost: { ...cond, not: true } }];
  }
  // Armament of Nyx : « Enchanted creature has double strike as long as it's an enchantment. Otherwise, prevent all damage that would be dealt by enchanted creature. »
  if ((m = /^(enchanted|equipped) creature (.+?) as long as it's (an? [A-Za-z]+)\. otherwise, (prevent all (?:combat )?damage that would be dealt (?:to|by|to and dealt by) (?:enchanted|equipped) creature)$/i.exec(l))) {
    const a = parseStaticLine(`${m[1]!} creature ${m[2]!} as long as it's ${m[3]!}`);
    const b = parseStaticLine(m[4]!);
    const type = m[3]!.replace(/^an? /i, "").toLowerCase();
    if (a?.kind === "attached" && a.ifHost && b?.kind === "preventDamageAttached" && PERMANENT_TYPES.includes(type)) return [a, { ...b, saufHoteType: type }];
  }
  // Caduceus, Staff of Hermes : « As long as C, equipped creature gets +5/+5 and has indestructible and "Prevent all damage that would be dealt to this creature." »
  if ((m = /^as long as ([^,]+), ((?:enchanted|equipped) creature) ([^"]+?) and "prevent all (combat )?damage that would be dealt to (?:~|this creature)\."?"?$/i.exec(l))) {
    const a = parseStaticLine(`As long as ${m[1]!}, ${m[2]!} ${m[3]!}`);
    const when = parseStaticCondition(m[1]!);
    if (a?.kind === "attached" && when) return [a, { kind: "preventDamageAttached", to: true, when, ...(m[4] ? { combat: true } : {}) }];
  }
  // Protections données par une Aura qui ne la retire pas (702.16n) : « Enchanted creature has protection from white. This effect doesn't remove this Aura. »
  if ((m = /^(.+)\. this effect doesn't remove (this aura|~|auras)$/i.exec(l))) {
    const st = parseStaticLine(m[1]!);
    if (st?.kind === "attached") return [{ ...st, keepsAttached: /^auras/i.test(m[2]!) ? "auras" : "self" }];
  }
  // Woolly Razorback : « As long as ~ has an ice counter on it, prevent all combat damage it would deal and it has defender. »
  if ((m = /^as long as ([^,]+), prevent all (combat )?damage it would deal and it has ([a-z ]+)$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    const b = parseStaticLine(`As long as ${m[1]!}, ~ has ${m[3]!}`);
    if (when && b) return [{ kind: "preventDamage", bySelf: true, ...(m[2] ? { combat: true } : {}), when }, b];
  }
  // Radiant Destiny : « Creatures you control of the chosen type get +1/+1. As long as you have the city's blessing, they also have vigilance. »
  if ((m = /^(.+? of the chosen type) (get [+-]\d+\/[+-]\d+)\. as long as ([^,]+), they also (have .+)$/i.exec(l))) {
    const a = parseStaticLine(`${m[1]!} ${m[2]!}`);
    const b = parseStaticLine(`${m[1]!} ${m[4]!} as long as ${m[3]!}`);
    if (a && b) return [a, b];
  }
  // Banner of Kinship : « As ~ enters, choose a creature type. ~ enters with a fellowship counter on it for each creature you control of the chosen type. »
  if ((m = /^(as ~ enters, choose a creature type)\. (~ enters with .+)$/i.exec(l))) {
    const a = parseStaticLine(m[1]!);
    const b = parseStaticLine(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1));
    if (a && b) return [a, b];
  }
  // Mephidross Vampire : « Each creature you control is a Vampire in addition to its other creature types and has "Whenever …". »
  if ((m = /^(.+?) ((?:is|are) an? [A-Z][a-z]+|are [A-Z][a-z]+s) (in addition to (?:its|their) other creature types) and (?:has|have) (".+"|[a-z ]+)$/.exec(l))) {
    const a = parseStaticLine(`${m[1]!} ${m[2]!} ${m[3]!}`);
    const b = parseStaticLine(`${m[1]!.replace(/^Each creature\b/, "Creatures")} have ${m[4]!}`);
    if (a?.kind === "layered" && b?.kind === "anthem") return [a, b];
  }
  if (/^~ can't block and can't be blocked$/i.test(l)) return [{ kind: "restriction", block: true }, { kind: "cantBeBlocked" }];
  // Lieutenant (Thunderfoot Baloth) : « As long as you control your commander, ~ gets +2/+2 and other creatures you control get +2/+2 and have trample. » ; (Angelic Field Marshal) « … and creatures you control have vigilance. »
  if ((m = /^(?:[A-Z][a-z]+ — )?as long as (.+?), ~ (gets [+-]\d+\/[+-]\d+(?: and has [a-z ]+)?) and ((?:other )?[a-z ]+? you control (?:gets? [+-]\d+\/[+-]\d+(?: and ha(?:s|ve) [a-z ]+)?|ha(?:s|ve) [a-z ]+))$/i.exec(l))) {
    const a = parseStaticLine(`As long as ${m[1]!}, ~ ${m[2]!}`);
    const b = parseStaticLine(`As long as ${m[1]!}, ${m[3]!}`);
    if (a && b) return [a, b];
  }
  if ((m = /^~ can't block or be blocked by creatures with power (\d+) or (greater|less)$/i.exec(l))) {
    const greater = m[2]!.toLowerCase() === "greater";
    const n = parseInt(m[1]!, 10);
    return [{ kind: "cantBlockMatch", power: { cmp: greater ? "ge" : "le", n } }, { kind: "cantBeBlocked", by: { stat: "power", cmp: greater ? "ge" : "le", n } }];
  }
  return null;
}


const COLOR_WORD_LETTER: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

/** Les quatre autres couleurs, en lettres (« a color other than red »). */
function colorsOtherThan(word: string): string[] {
  const not = COLOR_WORD_LETTER[word.toLowerCase()];
  return ["W", "U", "B", "R", "G"].filter((c) => c !== not);
}


/**
 * Les restrictions de combat posées par un permanent sur des groupes de créatures (508.1c, 509.1b) : « Beasts can't block », « Black creatures can't
 * attack or block », « Creatures with flying can block only creatures with flying », « Slivers can't be blocked except by Slivers »…
 */
function parseRestrictionDeGroupe(l: string): StaticAbility | null {
  let m: RegExpExecArray | null;
  if ((m = /^creatures with (plains|island|swamp|mountain|forest)walk can be blocked as though they didn't have \1walk$/i.exec(l))) return { kind: "ignoreLandwalk", walk: `${capitalize(m[1]!)}walk` };
  if (/^creatures with landwalk abilities can be blocked as though they didn't have those abilities$/i.test(l)) return { kind: "ignoreLandwalk", walk: "*" };
  // Aetherflame Wall, Heartwood Dryad : « ~ can block creatures with shadow as though it had shadow » (702.28b).
  if ((m = /^~ (can block creatures with .+ as though .+)$/i.exec(l))) {
    const k = restrictionKeyword(m[1]!);
    return k ? { kind: "groupRestriction", filters: [{ types: [], whose: "all", self: true }], keywords: [k] } : null;
  }
  // Thieves' Tools, Hobble, Gutter Shortcut : « Equipped creature can't be blocked as long as its power is 3 or less », « … as long as it's attacking alone ».
  if ((m = /^(?:enchanted|equipped) creature (can't be blocked|can't block|can't attack) (?:as long as|if) (it(?:'s|s) .+)$/i.exec(l)) || (m = /^as long as (?:enchanted|equipped) creature (is attacking alone), it (can't be blocked)$/i.exec(l))) {
    const [verbe, cond] = /^is /i.test(m[1]!) ? [m[2]!, `it's ${m[1]!.slice(3)}`] : [m[1]!, m[2]!];
    const couleur = /^it's (white|blue|black|red|green)$/i.exec(cond)?.[1];
    if (couleur) return / if /i.test(l) ? parseStaticLine(l.replace(/ if /i, " as long as ")) : null;
    const when = parseStaticCondition(cond);
    return when && { kind: "groupRestriction", filters: [], hote: true, keywords: [/blocked/i.test(verbe) ? CANT_BE_BLOCKED : /block/i.test(verbe) ? CANT_BLOCK : CANT_ATTACK], when };
  }
  // Medomai the Ageless : « ~ can't attack during extra turns » ; Giant Turtle, Halls of Mist : ce qui a attaqué au dernier tour de son contrôleur.
  if (/^~ can't attack during extra turns$/i.test(l)) return { kind: "groupRestriction", filters: [{ types: [], whose: "all", self: true }], keywords: [CANT_ATTACK], when: { kind: "self", state: "tourSupplementaire" } };
  if (/^~ can't attack if (?:it|he|she) attacked during your last turn$/i.test(l)) return { kind: "groupRestriction", filters: [{ types: [], whose: "all", self: true, attaqueAuDernierTour: true }], keywords: [CANT_ATTACK] };
  if (/^creatures that attacked during their controller's last turn can't attack$/i.test(l)) return { kind: "groupRestriction", filters: [{ types: ["creature"], whose: "all", attaqueAuDernierTour: true }], keywords: [CANT_ATTACK] };
  // Animate Wall : « Enchanted Wall can attack … » ; Warmonger's Chariot : la condition « has defender » n'ajoute rien (702.3b).
  if (/^(?:enchanted Wall|as long as equipped creature has defender, it) can attack as though it didn't have defender$/i.test(l)) return { kind: "attached", keywords: [CAN_ATTACK_DESPITE_DEFENDER], power: 0, toughness: 0 };
  // Karsus Depthguard : « As long as ~'s power is 5 or greater, it can attack as though it didn't have defender » (la force : au combat, hors des couches).
  if ((m = /^as long as (~'s power is [^,]+), (?:~|it) can attack as though it didn't have defender$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    return when && { kind: "groupRestriction", filters: [{ types: [], whose: "all", self: true }], keywords: [CAN_ATTACK_DESPITE_DEFENDER], when };
  }
  if (/^(?:~|it|this|enchanted|equipped|as long as|you|players?|if|during|except)\b/i.test(l) || /"|\bunless\b|\bas long as\b/i.test(l)) return null;
  // Silumgar Assassin : « Creatures with power greater than ~'s power can't block it. »
  if (/^creatures with power greater than ~'s power can't block (?:it|~)$/i.test(l)) return { kind: "cantBeBlocked", by: { stat: "power", cmp: "gtSelf" } };
  // Bower Passage : « Creatures with flying can't block creatures you control. »
  if ((m = /^(.+?) can't block creatures you control$/i.exec(l))) {
    const f = parseSujetsCombat(m[1]!);
    return f?.length === 1 ? { kind: "cantBlockMatch", subject: f[0]!, yours: true } : null;
  }
  // Form of the Dragon, Teferi's Moat : « Creatures (of the chosen color) without flying can't attack you. »
  if ((m = /^(creatures(?: of the chosen color)?(?: with(?:out)? .+)?) can't attack you$/i.exec(l)) && !/ with power /i.test(m[1]!) && /^creatures ./i.test(m[1]!)) {
    const couleur = / of the chosen color/i.test(m[1]!);
    const f = parseSujetsCombat(m[1]!.replace(/ of the chosen color/i, ""));
    return f?.length === 1 ? { kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY, filter: { ...f[0]!, ...(couleur ? { chosenColor: true } : {}) } } : null;
  }
  if (!(m = /^(.+?) (can't attack or block|can't attack|can't be blocked(?: (?:except )?by .+)?|can't block(?: .+)?|can block only .+)$/i.exec(l))) return null;
  const verbe = m[2]!.toLowerCase();
  // Ensnaring Bridge, Kraken of the Straits : la force comparée à un décompte du contrôleur de la source.
  const seuil = /^(creatures) with (power|toughness) (greater|less) than (the number of .+)$/i.exec(m[1]!);
  const count = seuil ? parseXValue(seuil[4]!) : null;
  if (seuil && !count) return null;
  const filters = parseSujetsCombat(seuil ? seuil[1]! : m[1]!);
  const keywords = verbe === "can't attack or block" ? [CANT_ATTACK, CANT_BLOCK] : verbe === "can't attack" ? [CANT_ATTACK] : verbe === "can't block" || (seuil && verbe === "can't block ~") ? [CANT_BLOCK] : verbe === "can't be blocked" ? [CANT_BE_BLOCKED] : [restrictionKeyword(m[2]!)];
  if (!filters || !keywords.every((k): k is string => !!k)) return null;
  return {
    kind: "groupRestriction",
    filters,
    keywords,
    ...(seuil ? { seuil: { stat: seuil[2]!.toLowerCase() as "power" | "toughness", cmp: seuil[3]!.toLowerCase() === "greater" ? "gt" as const : "lt" as const, count: count! } } : {}),
    ...(verbe === "can't block ~" ? { contre: "source" as const } : {}),
  };
}

/** Lit une ligne d'effet statique (le nom de la carte déjà remplacé par « ~ »). */
/** `noQuoted` : sans la lecture des capacités données entre guillemets (quand l'une d'elles n'est pas lue). */
/** « This effect reduces only the amount of colored mana you pay » (Morophon, Edgewalker) : la réduction colorée ne touche jamais le générique. */
function onlyColoredMana(line: string): boolean {
  return /reduces only the amount of colored mana you pay|reducing only the amount of colored mana you pay/i.test(line);
}

/** Runed Stalactite, Undercover Skrull : « … gets +1/+1 and is every creature type » : la ligne sans ce morceau, plus tous les types (couche 4). */
function tousLesTypes(line: string, opts: { noQuoted?: boolean }): StaticAbility | null {
  const m = /^(.+?),? and is (?:every|all) creature types?\.?$/i.exec(line.trim());
  if (!m) return null;
  const st = parseStaticLineRaw(m[1]!.replace(/, ha(s|ve) /i, " and ha$1 "), opts);
  return st && (st.kind === "attached" || st.kind === "conditionalSelf") ? { ...st, everyCreatureType: true } : null;
}

export function parseStaticLine(line: string, opts: { noQuoted?: boolean } = {}): StaticAbility | null {
  // « protection from the last chosen color » (Sanctuary Blade) : la couleur retenue est la dernière choisie.
  line = line.replace(/ from the last chosen color(?=\.?$)/i, " from the chosen color");
  // Razorkin Needlehead : « This creature has first strike during your turn. » = « During your turn, this creature has first strike. » (même condition « pendant ton tour »).
  const during = /^(~|this (?:creature|permanent|artifact|enchantment)) (has|gets) ([^,."]+?) during your turn\.?$/i.exec(line.trim());
  if (during) line = `During your turn, ${during[1]!.toLowerCase()} ${during[2]!.toLowerCase()} ${during[3]!}`;
  // Brightcap Badger, Great Divide Guide : « Each Fungus and Saproling you control has … » = chacun des deux groupes.
  line = line.replace(/^Each ([A-Za-z]+) and ([A-Za-z]+) you control (?=has |gets )/, "Each $1 you control and each $2 you control ");
  const read = parseStaticLineRaw(line, opts) ?? tousLesTypes(line, opts);
  if (read) return read;
  const enPlus = parseStatiqueEnPlus(line);
  if (enPlus) return enPlus;
  const interdit = parseLigneInterdit(line, (x) => parseStaticLine(x, opts));
  if (interdit) return interdit;
  const remplace = lireRemplacement(line);
  if (remplace) return remplace;
  const nom = lireStatiqueNom(line, (x) => parseStaticLine(x, opts));
  if (nom) return nom;
  const couleur = parseStatiqueCouleur(line, (x) => parseStaticLine(x, opts));
  if (couleur) return couleur;
  // Barbara Wright : « History Teacher — Sagas you control have read ahead. » : un mot de capacité (207.2c) sans effet de jeu, quel que soit le texte qui suit.
  const word = /^(?!Revolt\b|Metalcraft\b|Max speed\b)[A-Z][A-Za-z'!?,.]*(?: [A-Za-z'!?,.]+)* — (.+)$/.exec(line);
  return word ? parseStaticLineRaw(word[1]!, opts) : null;
}


/**
 * 615.5 : la suite d'une prévention statique. « that many » compte les blessures de l'événement, même si elles ne peuvent pas être prévenues
 * (615.12 : les effets en plus ont lieu, `always`) ; « prevented this way » compte les blessures vraiment prévenues. La cible n° 0 de la suite est
 * le permanent touché. `null` : une phrase n'est pas lue.
 */
function preventionTail(tail: string): { then?: Effect[]; always?: true; times?: number } | null {
  const text = tail.replace(/^(?:[.,]| and)\s*/i, "").trim();
  if (!text) return {};
  const always = !/\bprevented this way\b/i.test(text);
  const then: Effect[] = [];
  let times: number | undefined;
  for (const part of text.split(/, and |, then |, |\. | and (?=(?:remove|put|create|mill|exile|you|each) )/i)) {
    let p = part.trim().replace(/\bthis (?:creature|enchantment|artifact)\b/gi, "~");
    let m: RegExpExecArray | null;
    if ((m = /^remove (that many|an?) (\S+) counters? from (?:it|him|her|~)$/i.exec(p))) {
      then.push({ type: "counterSelf", kind: counterKey(m[2]!), count: -1, ...(/^that/i.test(m[1]!) ? { times: "event" as const } : {}) });
      continue;
    }
    if ((m = /^put an? (\S+) counter on (~|that creature) for each 1 damage prevented this way$/i.exec(p))) {
      then.push(m[2] === "~" ? { type: "counterSelf", kind: counterKey(m[1]!), count: 1, times: "event" } : { type: "counterTarget", target: 0, kind: counterKey(m[1]!), count: 1, x: "event" });
      continue;
    }
    if (/^the source's controller draws cards equal to the damage prevented this way$/i.test(p)) {
      then.push({ type: "draw", who: "event", count: "event" });
      continue;
    }
    if ((m = /^(each opponent mills|mill) (twice )?that many cards$/i.exec(p))) {
      then.push({ type: "mill", who: /^each/i.test(m[1]!) ? "opponents" : "you", count: "event" });
      if (m[2]) times = 2;
      continue;
    }
    // 603.12, 615.13 : « When damage is prevented this way, ~ deals that much damage to any other target » (Phyrexian Vindicator) : capacité déclenchée, sur la pile.
    if ((m = /^when damage is prevented this way$/i.exec(p)) && !then.length) {
      const body = text.slice(text.search(/when damage is prevented this way, /i) + "when damage is prevented this way, ".length).replace(/\bthis creature\b/gi, "~");
      const other = /\bany other target\b/i.test(body);
      const read = filterHooks.parseSpell?.(`${body.charAt(0).toUpperCase()}${body.slice(1).replace(/\bany other target\b/i, "any target")}.`) as SpellEffects | undefined;
      if (!read || read.unknown.length > 0 || read.effects.length === 0) return null;
      return { then: [{ type: "reflexive", effects: { targets: read.targets.map((t) => (other ? { ...t, another: true } : t)), effects: read.effects, unknown: [] } }] };
    }
    if (/^you gain life equal to the damage prevented this way$/i.test(p)) p = "you gain that much life";
    else if ((m = /^create an? (.+? token)( with .+?)? for each 1 damage prevented this way$/i.exec(p))) p = `create that many ${m[1]!}s${m[2] ?? ""}`;
    else p = p.replace(/^(put .+ counters? on) (?:it|him|her)$/i, "$1 ~");
    const read = filterHooks.parseSpell?.(`${p.charAt(0).toUpperCase()}${p.slice(1)}.`);
    if (!read || read.unknown.length > 0 || read.targets.length > 0 || read.effects.length === 0) return null;
    then.push(...(read.effects as Effect[]));
  }
  // Un seul multiplicateur vaut pour toute la suite : pas de mélange « twice that many » / « that many ».
  if (times && then.length > 1) return null;
  return { then, ...(always ? { always: true as const } : {}), ...(times ? { times } : {}) };
}

function parseStaticLineRaw(line: string, opts: { noQuoted?: boolean } = {}): StaticAbility | null {
  // Âme liée (702.95) : « As long as ~ is paired with another creature, both creatures have reach / each of those creatures has "…" / gets +2/+2 » :
  // un seigneur sur la source et sa créature appariée (filtre `paired`), lu comme « Creatures you control … ».
  const bond = /^As long as (?:~|this creature) is paired with another creature, (?:both creatures|each of those creatures) (ha(?:s|ve)|gets?) (.+)$/i.exec(line.trim());
  if (bond) {
    const read = parseStaticLineRaw(`Creatures you control ${/^ha/i.test(bond[1]!) ? "have" : "get"} ${bond[2]!}`, opts);
    return read?.kind === "anthem" && !read.condition && !read.when && !read.perCount && !read.player && read.filters.length === 1 ? { ...read, filters: [{ ...read.filters[0]!, paired: true }] } : null;
  }
  // 615 préventions conditionnelles : « As long as an artifact creature you control is attacking, prevent all damage that would be dealt to ~ » (Sanwell),
  // « During your turn, prevent all damage that would be dealt to you » (Personal Sanctuary) : la prévention imprimée, vérifiée au moment des blessures.
  // Thunderstaff : « As long as ~ is untapped, if a creature would deal combat damage to you, prevent 1 of that damage ».
  // Gideon Blackblade : « Prevent all damage that would be dealt to ~ during your turn » : la même durée, en fin de phrase.
  const condPrevent = /^(?:as long as ([^,]+)|(during your turn)), (prevent .+|if [^,]+ would (?:deal|be dealt) [^,]*, prevent .+)$/i.exec(line.trim().replace(/^(prevent all (?:combat |noncombat )?damage that would be dealt to .+?) during your turn\.?$/i, "During your turn, $1"));
  if (condPrevent) {
    const when = condPrevent[2] ? ({ kind: "self", state: "yourTurn" } as const) : parseStaticCondition(condPrevent[1]!);
    const inner = when ? parseStaticLineRaw(condPrevent[3]!.charAt(0).toUpperCase() + condPrevent[3]!.slice(1), opts) : null;
    if (when && inner && (inner.kind === "preventDamage" || inner.kind === "preventDamageGroup" || inner.kind === "preventDamageAttached" || inner.kind === "preventToYou" || inner.kind === "damagePrevent") && !inner.when) return { ...inner, when };
  }
  // Skeleton Crew : « Each other creature you control that's a Skeleton or Pirate gets +1/+1. » = « Other Skeletons you control and other Pirates you control get +1/+1. » (liste de sujets = « ou »).
  const orType = /^Each other creature you control that's an? ([A-Z][a-z]+) or ([A-Z][a-z]+) (gets? .+|ha(?:s|ve) .+)$/.exec(line.trim());
  if (orType) return parseStaticLineRaw(`Other ${orType[1]}s you control and other ${orType[2]}s you control ${orType[3]}`, opts);
  // Karn, the Great Creator : « Activated abilities of artifacts your opponents control can't be activated. » ; Stony Silence, Collector Ouphe
  // (« of artifacts ») : un seigneur qui interdit d'activer (mana comprises, 602.5a) les capacités du groupe, lu comme « Artifacts … get +0/+0 and its
  // activated abilities can't be activated ».
  const noAct = /^Activated abilities of ([a-z][a-z ,-]*?s(?: [a-z ]+? controls?)?) can't be activated( unless they're mana abilities)?\.?$/i.exec(line.trim());
  if (noAct) {
    const read = parseStaticLineRaw(`${noAct[1]!.charAt(0).toUpperCase()}${noAct[1]!.slice(1)} get +0/+0 and its activated abilities can't be activated${noAct[2] ?? ""}`, opts);
    if (read?.kind === "anthem" && read.power === 0 && read.toughness === 0) return read;
  }
  // Mot de capacité sans effet de jeu (Khârn : « Berzerker — ~ attacks … », « The Betrayer — If damage … ») ; « Revolt — » reste (Narnam Renegade).
  let l = line.replace(/^metalcraft — /i, "").replace(/^(?!Revolt\b)[A-Z][a-z]+(?: [A-Za-z]+)* — (?=If\b|~ |As long as\b)/, "").replace(/\.$/, "").replace(/\. this effect reduces only the amount of colored mana you pay$/i, "").trim();
  let m: RegExpExecArray | null;
  // Jubilant Skybonder : « Creatures you control with flying have "Spells your opponents cast that target this creature cost {2} more to cast." » :
  // chaque créature du groupe a la capacité, donc le surcoût se paie pour chacune d'elles qui est ciblée (113.2c).
  if ((m = /^(.+? you control(?: with [a-z ]+)?) have "spells your opponents cast that target (?:this creature|~) cost \{(\d+)\} more to cast\.?"$/i.exec(l))) {
    const filtre = parsePermanentFilter(m[1]!);
    if (filtre) return { kind: "costReduction", amount: -parseInt(m[2]!, 10), colors: [], types: [], notTypes: [], everyone: true, opponents: true, targetsFilter: filtre, parCible: true };
  }
  // Valentin, Dean of the Vein : « … would die, exile it instead. When you do, … » : le remplacement (la capacité réflexe est lue par `parsePermanentAbilities`).
  {
    const refl = /^(if .+? would die, exile it instead)\. When you do, /i.exec(l);
    if (refl) {
      const st = parseStaticLine(refl[1]!, opts);
      if (st?.kind === "graveyardReplace") return st;
    }
  }
  if (/^you have no maximum hand size$/i.test(l)) return { kind: "noMaxHandSize" };
  // Library of Leng : « If an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard. » (614.1a, 701.9 : pas pour une défausse payée en coût ni pour la taille maximale de main).
  if (/^if an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard$/i.test(l)) return { kind: "discardToLibraryTop" };
  // Loxodon Smiter, Wilt-Leaf Liege, Dodecapod ; Nephalia Academy : remplacements d'une défausse causée par un adversaire.
  if ((m = /^if a spell or ability an opponent controls causes you to discard (?:this card|~), put it onto the battlefield(?: with (two|three|four) (\+1\/\+1) counters on it)? instead of putting it into your graveyard$/i.exec(l))) {
    return { kind: "defausseeArrive", ...(m[1] ? { marqueurs: { genre: m[2]!, nombre: NUMBER_WORDS[m[1].toLowerCase()]! } } : {}) };
  }
  if (/^if a spell or ability an opponent controls causes you to discard a card, you may reveal that card and put it on top of your library instead of putting it anywhere else$/i.test(l)) return { kind: "defausseeSurBibliotheque" };
  if (/^you draw cards from the bottom of your library rather than the top$/i.test(l)) return { kind: "drawFromBottom" };
  if ((m = /^(as long as you're the monarch, )?damage doesn't cause you to lose life$/i.exec(l))) return { kind: "damageNoLifeLoss", ...(m[1] ? { monarch: true } : {}) };
  if (/^if an opponent would face a villainous choice, they face that choice an additional time$/i.test(l)) return { kind: "villainExtra" };
  if (/^while voting, you may vote an additional time$/i.test(l)) return { kind: "extraVote" };
  if (/^while voting, you get an additional vote$/i.test(l)) return { kind: "extraVote", oblige: true };
  const handWord = (w: string): number | undefined => NUMBER_WORDS[w.toLowerCase()] ?? ({ eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 } as Record<string, number>)[w.toLowerCase()];
  // Taille maximale de main (402.2) : « Your maximum hand size is increased by one », « Each opponent's maximum hand size is reduced by seven », « Your maximum hand size is eight ».
  if ((m = /^(your|each opponent's) maximum hand size is (increased|reduced) by (\w+)$/i.exec(l)) && handWord(m[3]!) !== undefined) {
    const n = handWord(m[3]!)!;
    return { kind: "maxHandSize", who: /^your$/i.test(m[1]!) ? "you" : "opponents", delta: /^reduced$/i.test(m[2]!) ? -n : n };
  }
  if ((m = /^your maximum hand size is (\w+)$/i.exec(l)) && handWord(m[1]!) !== undefined) return { kind: "maxHandSize", who: "you", set: handWord(m[1]!)! };
  if (/^improvise$/i.test(l)) return { kind: "improvise" };
  if (/^ascend$/i.test(l)) return { kind: "ascend" };
  if (/^storied$/i.test(l)) return { kind: "storied" };
  if (/^as (?:~|this \w+) enters, note your life total$/i.test(l)) return { kind: "noteLifeOnEnter" };
  // Omniscience, One with the Multiverse, Demon of Fate's Design : coûts alternatifs donnés (`grantedAltCosts`).
  if (/^you may cast spells from your hand without paying their mana costs$/i.test(l)) return { kind: "castAltGrant", cost: "free", zones: ["hand"] };
  if (/^once during each of your turns, you may cast a spell from your hand or the top of your library without paying its mana cost$/i.test(l)) {
    return { kind: "castAltGrant", cost: "free", zones: ["hand", "top"], oncePerTurn: true };
  }
  // As Foretold : « Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast with mana value X or less, where X is the number of time counters on ~ ».
  if ((m = /^once each turn, you may pay \{0\} rather than pay the mana cost for a spell you cast with mana value x or less, where x is the number of (\w+) counters on ~$/i.exec(l))) {
    return { kind: "castAltGrant", cost: "free", zones: "any", oncePerTurn: true, anyTurn: true, maxMvCounters: m[1]!.toLowerCase() };
  }
  // Rooftop Storm : « You may pay {0} rather than pay the mana cost for Zombie creature spells you cast. » (118.9 : coût alternatif de {0}).
  if ((m = /^you may pay \{0\} rather than pay the mana cost for ([a-z]+) creature spells you cast$/i.exec(l))) {
    return { kind: "castAltGrant", cost: "free", zones: "any", spellTypes: ["creature"], spellSubtype: capitalize(m[1]!) };
  }
  // Tlincalli Hunter : « Once each turn, you may pay {0} rather than pay the mana cost for a creature spell you cast from exile. »
  if (/^once each turn, you may pay \{0\} rather than pay the mana cost for an? (artifact|creature|enchantment|instant|sorcery|planeswalker) spell you cast from exile$/i.test(l)) {
    const t = /(artifact|creature|enchantment|instant|sorcery|planeswalker)/i.exec(l)![1]!.toLowerCase();
    return { kind: "castAltGrant", cost: "free", zones: ["exile"], spellTypes: [t], oncePerTurn: true, anyTurn: true };
  }
  // Darksteel Monolith : « Once each turn, you may pay {0} rather than pay the mana cost for a colorless spell you cast from your hand. »
  if (/^once each turn, you may pay \{0\} rather than pay the mana cost for a colorless spell you cast from your hand$/i.test(l)) {
    return { kind: "castAltGrant", cost: "free", zones: ["hand"], oncePerTurn: true, anyTurn: true, colorless: true };
  }
  if ((m = /^once during each of your turns, you may cast an? (artifact|creature|enchantment|instant|sorcery|planeswalker) spell by paying life equal to its mana value rather than paying its mana cost$/i.exec(l))) {
    return { kind: "castAltGrant", cost: "lifeForMv", zones: "any", spellTypes: [m[1]!.toLowerCase()], oncePerTurn: true };
  }
  // Fist of Suns, Jodah, Nissa, Kentaro, Gavi, Thick-Skinned Goblin… : tout autre coût alternatif donné (`statics-couts-donnes.ts`).
  if (/\brather than pay\b/i.test(l)) {
    const donne = parseCoutDonne(l);
    if (donne) return donne;
  }
  // Zhulodok, Void Gorger : « Colorless spells you cast from your hand with mana value 7 or greater have "Cascade, cascade." »
  if ((m = /^colorless spells you cast from your hand with mana value (\d+) or greater have "(cascade(?:, cascade)*)\.?"$/i.exec(l))) {
    return { kind: "grantSpellKeyword", keyword: m[2]!.replace(/^c/, "C"), types: [], notTypes: [], colorless: true, minManaValue: parseInt(m[1]!, 10), fromHand: true };
  }
  // Ashad, the Lone Cyberman ; Rassilon, the War President : mots-clés de sort donnés (victime, conspiration).
  if ((m = /^(the first|each) ((?:non)?legendary )?((?:non)?(?:artifact|creature|enchantment|instant|sorcery|planeswalker) )?spell you cast (from exile )?(each turn )?has (casualty \d+|conspire|cascade)$/i.exec(l)) && (m[1]!.toLowerCase() === "each") === !m[5]) {
    const type = m[3]?.trim().toLowerCase();
    return {
      kind: "grantSpellKeyword",
      keyword: m[6]!.replace(/^\w/, (c) => c.toUpperCase()),
      types: type && !type.startsWith("non") ? [type] : [],
      notTypes: type?.startsWith("non") ? [type.slice(3)] : [],
      ...(m[2]?.toLowerCase().startsWith("non") ? { nonlegendary: true } : {}),
      ...(m[4] ? { fromExile: true } : {}),
      ...(m[5] ? { firstEachTurn: true } : {}),
    };
  }
  // Peri Brown : « The first historic spell you cast each turn has convoke » ; Ian Chesterton : « Each Saga spell you cast has replicate. The replicate cost is equal to its mana cost. »
  if ((m = /^(the first|each) (historic|[A-Z][a-z]+) spell you cast (each turn )?has (convoke|replicate)(\. the replicate cost is equal to its mana cost)?$/i.exec(l)) && (m[1]!.toLowerCase() === "each") === !m[3] && (m[4]!.toLowerCase() === "replicate") === !!m[5]) {
    const historic = m[2]!.toLowerCase() === "historic";
    if (!historic && !/^[A-Z]/.test(m[2]!)) return null;
    return { kind: "grantSpellKeyword", keyword: m[4]!.charAt(0).toUpperCase() + m[4]!.slice(1).toLowerCase(), types: [], notTypes: [], ...(historic ? { historic: true } : { subtype: m[2]! }), ...(m[3] ? { firstEachTurn: true } : {}) };
  }
  // Silverquill Lecturer : « Creature spells you cast have demonstrate » ; Eirdu : « Creature spells you cast have convoke » (702.144a, capacité déclenchée du sort).
  if ((m = /^((?:non)?(?:artifact|creature|enchantment|instant|sorcery|planeswalker) )?spells you cast have (demonstrate|convoke)$/i.exec(l))) {
    const type = m[1]?.trim().toLowerCase();
    return { kind: "grantSpellKeyword", keyword: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), types: type && !type.startsWith("non") ? [type] : [], notTypes: type?.startsWith("non") ? [type.slice(3)] : [] };
  }
  if (/^sagas you control have read ahead$/i.test(l)) return { kind: "sagasReadAhead" };
  // Jo Grant : « Each historic card in your hand has cycling {2}{W}. »
  if ((m = /^each (historic|artifact|creature|enchantment|instant|sorcery|planeswalker|land) card in your hand has ((?:[a-z]+)?cycling (?:\{[^}]+\})+)$/i.exec(l))) {
    const w = m[1]!.toLowerCase();
    return { kind: "handGrant", text: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), ...(w === "historic" ? { historic: true } : { types: [w] }) };
  }
  // Aminatou, Veil Piercer : le coût de miracle est lu par `miracleCostFor` à la pioche.
  if ((m = /^each (artifact|creature|enchantment|instant|sorcery|planeswalker|nonland) card in your hand has miracle\. its miracle cost is equal to its mana cost reduced by \{(\d+)\}$/i.exec(l))) {
    return { kind: "grantMiracle", type: m[1]!.toLowerCase(), reduce: parseInt(m[2]!, 10) };
  }
  // Molecule Man : « Nonland cards in your hand have miracle {0}. »
  if ((m = /^(artifact|creature|enchantment|instant|sorcery|planeswalker|nonland) cards in your hand have miracle ((?:\{[^}]+\})+)$/i.exec(l))) return { kind: "grantMiracle", type: m[1]!.toLowerCase(), reduce: 0, mana: m[2]! };
  // Ezio, Amazing Spider-Man, Green Goblin, Ninja Teen : un mot-clé à coût alternatif donné à des sorts ou à des cartes du cimetière.
  const altGrant = parseAltKeywordGrant(l);
  if (altGrant) return altGrant;
  // Underworld Breach : le coût d'échappée est lu par `escapeGranted` au lancement.
  // Lier, Disciple of the Drowned ; Return the Past (« During your turn, … Its flashback cost is equal to its mana cost »).
  if ((m = /^(during your turn, )?each (instant and sorcery|instant|sorcery) card in your graveyard has flashback\. (?:the|its) flashback cost is equal to (?:its|that card's) mana cost$/i.exec(l))) {
    return { kind: "graveyardFlashback", types: m[2]!.toLowerCase().split(" and "), ...(m[1] ? { yourTurn: true } : {}) };
  }
  // Six : « During your turn, nonland permanent cards in your graveyard have retrace. » (cast depuis le cimetière en défaussant un terrain, 702.81a).
  if ((m = /^(during your turn, )?(nonland permanent|permanent|nonland) cards in your graveyard have retrace$/i.exec(l))) {
    return { kind: "graveyardRetrace", what: m[2]!.toLowerCase() as "nonland permanent" | "permanent" | "nonland", ...(m[1] ? { yourTurn: true } : {}) };
  }
  // Young Deathclaws : « Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana cost. »
  if ((m = /^each (creature|artifact|enchantment) card in your graveyard has scavenge\. the scavenge cost is equal to its mana cost$/i.exec(l))) return { kind: "graveyardScavenge", types: [m[1]!.toLowerCase()] };
  // Solemn Doomguide : « Each creature card in your graveyard that's a Cleric, Rogue, Warrior, and/or Wizard has unearth {1}{B}. »
  if ((m = /^each creature card in your graveyard that's (?:a|an) ([A-Z][a-z]+(?:(?:, |,? and\/or )[A-Z][a-z]+)*) has unearth ((?:\{[^}]+\})+)$/i.exec(l))) return { kind: "graveyardUnearth", cost: m[2]!, subtypes: m[1]!.split(/, (?:and\/or )?| and\/or /) };
  if (/^each artifact creature card in your graveyard has encore\. its encore cost is equal to its mana cost$/i.test(l)) return { kind: "graveyardEncore", artefact: true };
  if ((m = /^each ([A-Z][a-z]+) creature card you own that isn't on the battlefield has madness\. the madness cost is equal to its mana cost$/i.exec(l))) return { kind: "madnessGrant", subtype: m[1]! };
  // Jurassic Park : « Each Dinosaur card … » : un sous-type (sa majuscule le distingue).
  if ((m = /^each (nonland|artifact|creature|enchantment|instant|sorcery|instant and sorcery|permanent|[a-z]+) card in your graveyard has escape\. the escape cost is equal to the card's mana cost plus exile (\w+) other cards from your graveyard$/i.exec(l)) && NUMBER_WORDS[m[2]!.toLowerCase()] && (/^(?:nonland|artifact|creature|enchantment|instant|sorcery|instant and sorcery|permanent)$/i.test(m[1]!) || /^[A-Z]/.test(m[1]!))) {
    return { kind: "grantEscape", count: NUMBER_WORDS[m[2]!.toLowerCase()]!, type: m[1]!.toLowerCase() };
  }
  // Forensic Gadgeteer : « Activated abilities of artifacts you control cost {1} less to activate. This effect can't reduce the mana in that cost to less than one mana. »
  if ((m = /^activated abilities of (artifact|creature|land|enchantment|planeswalker)s you control cost \{(\d+)\} less to activate(?:\. this effect can't reduce the mana in that cost to less than one mana)?$/i.exec(l))) {
    return { kind: "abilityCostReduction", type: m[1]!.toLowerCase(), amount: parseInt(m[2]!, 10), each: true };
  }
  if ((m = /^the first activated ability of an? (artifact|creature|land|enchantment|planeswalker) you activate each turn costs \{(\d+)\} less to activate$/i.exec(l))) {
    return { kind: "abilityCostReduction", type: m[1]!.toLowerCase(), amount: parseInt(m[2]!, 10) };
  }
  if ((m = /^equip (?:abilities you activate|costs you pay) cost \{(\d+)\} less(?: to activate)?$/i.exec(l))) return { kind: "equipCost", reduce: parseInt(m[1]!, 10) };
  if ((m = /^you may pay \{0\} rather than pay the equip cost of the first equip ability you activate (during each of your turns|each turn)$/i.exec(l))) return { kind: "equipCost", firstFree: true, ...(/your turns/i.test(m[1]!) ? { yourTurnOnly: true } : {}) };
  if (/^during your turn, you may activate equip abilities any time you could cast an instant$/i.test(l)) return { kind: "equipCost", instant: true };
  // Leonin Shikari : à tout moment, même au tour d'un autre joueur.
  if (/^you may activate equip abilities any time you could cast an instant$/i.test(l)) return { kind: "equipCost", instant: true, anyTurn: true };
  // Heartstone, Zirda, Fluctuator, Suppression Field, Eidolon of Obstruction, Tithe Taker : le coût des capacités activées (601.2f).
  if (/ to activate\b/i.test(l) && !/^~ |^this ability /i.test(l)) {
    const mod = parseAbilityCostMod(l);
    if (mod) return mod;
  }
  if (/^no more than one creature can attack ~ each combat$/i.test(l)) return { kind: "attackLimitSelf" };
  if ((m = /^(\w+) permanent spells you cast from your hand gain evoke ((?:\{[^}]+\})+) as you cast them$/i.exec(l))) {
    return { kind: "grantEvoke", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), mana: m[2]! };
  }
  if (/^players have no maximum hand size$/i.test(l)) return { kind: "noMaxHandSizeAll" };
  if (/^~ enters tapped$/i.test(l)) return { kind: "entersTapped" };
  if ((m = /^you may have ~ enter tapped\. if you do, you get (a|one|two|three|four|five|\d+) rad counters?$/i.exec(l))) return { kind: "entersTappedForRad", count: /^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : m[1]!.toLowerCase() === "a" ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()]! };
  // Spider-Woman (Authority of the Consuls, Blind Hunter) : « Artifacts and creatures your opponents control enter tapped. »
  if ((m = /^(.+?) enter tapped$/i.exec(l)) && !/~|\bthey\b|\bit\b/i.test(m[1]!)) {
    // Orb of Dreams : « Permanents enter tapped. » (tous les joueurs, la source comprise : 614.12).
    const whose = / your opponents control$/i.test(m[1]!) ? "opponents" : / you control$/i.test(m[1]!) ? "you" : /^(?:permanents|creatures|artifacts|lands|nonland permanents)$/i.test(m[1]!) ? "all" : null;
    const nouns = m[1]!.replace(/ (?:your opponents|you) control$/i, "").split(/,? and |, /i);
    if (whose) {
      const filters = nouns.map((n) => parsePermanentGroup(n, whose));
      if (filters.every((f): f is PermFilter => !!f)) return { kind: "othersEnterTapped", filters };
    }
  }
  // Oath of Gideon : « Each planeswalker you control enters with an additional loyalty counter on it. » ; « Each other creature you control enters with an additional +1/+1 counter on it. »
  // Curator Beastie : « Colorless creatures you control enter with two additional +1/+1 counters on them. »
  // Gorma, the Gullet : « … enter with an additional +1/+1 counter on them for each creature that died under your control this turn » (décompte lu avant l'arrivée, 614.1c).
  if ((m = /^(?:each )?(.+?) you control( of the chosen type)? enters? with (an|one|two|three) additional (\+1\/\+1|loyalty|[a-z]+) counters? on (?:it|them)(?: for each (.+))?$/i.exec(l))) {
    const filter = parsePermanentGroup(m[1]!, "you");
    const n = { an: 1, one: 1, two: 2, three: 3 }[m[3]!.toLowerCase()]!;
    // Kalain, Coin of Mastery : « … for each mana from a Treasure / an artifact source spent to cast it » (le mana dépensé pour lancer le permanent qui arrive, 601.2h).
    const origin = m[5] ? /^mana from (?:an? )?(treasure|artifact source|artifact) spent to cast (?:it|them)$/i.exec(m[5]) : null;
    if (filter && origin) return { kind: "othersEnterWithCounters", filter: m[2] ? { ...filter, chosenType: true } : filter, counter: counterKey(m[4]!), count: n, originSpent: origineDe(origin[1]!) };
    const per = m[5] ? parseCount(m[5]) : undefined;
    if (filter && (!m[5] || per)) return { kind: "othersEnterWithCounters", filter: m[2] ? { ...filter, chosenType: true } : filter, counter: counterKey(m[4]!), count: n, ...(per ? { per } : {}) };
  }
  // Bloodspore Thrinax : « Each other creature you control enters with an additional X +1/+1 counters on it, where X is the number of +1/+1 counters on ~ ».
  if ((m = /^(?:each )?(.+?) you control enters? with (?:an additional X|X additional) (\+1\/\+1|loyalty|[a-z]+) counters on (?:it|them), where X is (.+)$/i.exec(l))) {
    const filter = parsePermanentGroup(m[1]!, "you");
    const per = parseNombre(m[3]!);
    if (filter && per) return { kind: "othersEnterWithCounters", filter, counter: counterKey(m[2]!), count: 1, per };
  }
  // Displaced Dinosaurs : « As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types. »
  if ((m = /^as an? (.+?) you control enters, it becomes an? (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)creature in addition to its other types$/.exec(l.charAt(0).toLowerCase() + l.slice(1)))) {
    const filter = parsePermanentGroup(m[1]!, "you");
    if (filter) return { kind: "othersEnterAs", filter, power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), subtypes: m[4]!.trim().split(" ").filter(Boolean) };
  }
  // Primo, the Unbounded : « ~ enters with twice X +1/+1 counters on it. »
  if ((m = /^~ enters with twice x (\+1\/\+1) counters on it$/i.exec(l))) return { kind: "entersWithCounters", counter: counterKey(m[1]!), count: "X", each: 2 };
  if ((m = /^~ enters( tapped)?(?: and)? with (a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\d+) (\+\d+\/\+\d+|-\d+\/-\d+|first strike|double strike|[a-z]+) counters? on (?:it|her|him)$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const w = m[2]!.toLowerCase();
    return { kind: "entersWithCounters", ...(m[1] ? { tapped: true } : {}), counter: counterKey(m[3]!), count: w === "x" ? "X" : (words[w] ?? parseInt(w, 10)) };
  }
  // Neverwinter Hydra : « As ~ enters, roll X d6. It enters with a number of +1/+1 counters on it equal to the total of those results. » (706.2, 614.1c)
  if ((m = /^as ~ enters, roll x d(\d+)\. (?:~|it) enters with a number of (\+1\/\+1|[a-z]+) counters on it equal to the total of those results$/i.exec(l))) return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: "X", des: parseInt(m[1]!, 10) };
  // Ral, Leyline Prodigy : « ~ enters with an additional loyalty counter on him for each instant and sorcery spell you've cast this turn. »
  if ((m = /^~ enters with an additional (loyalty|\+1\/\+1) counter on (?:it|her|him) for each (.+)$/i.exec(l))) {
    const per = parseCount(m[2]!);
    if (per) return { kind: "entersWithCounters", counter: counterKey(m[1]!), count: 1, per };
  }
  // Vorace (Ravenous, Tyranid Swarm) : « This creature enters with X +1/+1 counters on it. If X is 5 or more, draw a card when it enters. » (la pioche : déclencheur, `triggers-permanents.ts`).
  if (/^ravenous$/i.test(l)) return { kind: "entersWithCounters", counter: "+1/+1", count: "X" };
  // Sunburst (702.44a) : marqueurs +1/+1 pour une créature, charge sinon, un par couleur de mana dépensée pour le lancer.
  if (/^sunburst$/i.test(l)) return { kind: "entersWithCounters", counter: "sunburst", count: "colorsSpent" };
  // Converge (Sawtooth Thresher n'en est pas : Wildgrowth Walker…) : « ~ enters with a +1/+1 counter on it for each color of mana spent to cast it. »
  if ((m = /^~ enters with (a|an|one|two) (\+1\/\+1|[a-z]+) counters? on it for each color of mana spent to cast it$/i.exec(l))) {
    return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: "colorsSpent", ...(/^two$/i.test(m[1]!) ? { each: 2 } : {}) };
  }
  // Adamant (Vantress Paladin) : « If at least three blue mana was spent to cast this spell, this creature enters with a +1/+1 counter on it. »
  // Verazol : « ~ enters with a +1/+1 counter on it for each mana spent to cast it » (le décompte du mana dépensé, 107.4).
  if ((m = /^(?:adamant — )?if (.+?), ~ enters with (a|an|one|two|three) (\+1\/\+1|-1\/-1|[a-z]+) counters? on it$/i.exec(l))) {
    const manaSpent = conditionManaDepense(m[1]!);
    if (manaSpent && !manaSpent.of) return { kind: "entersWithCounters", counter: counterKey(m[3]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[2]!.toLowerCase()]!, manaSpent };
  }
  // Freestrider Commando : « … if it wasn't cast or no mana was spent to cast it » (un permanent mis sur le champ de bataille n'a coûté aucun mana).
  if ((m = /^~ enters with (a|an|one|two|three) (\+1\/\+1|-1\/-1|[a-z]+) counters? on it if it wasn't cast or no mana was spent to cast it$/i.exec(l))) {
    return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!, manaSpent: { none: true }, ouPasLance: true };
  }
  // Steel Exemplar : « ~ enters with two +1/+1 counters on it unless two or more colors of mana were spent to cast it » (la condition niée).
  if ((m = /^~ enters with (a|an|one|two|three) (\+1\/\+1|-1\/-1|[a-z]+) counters? on it unless (.+)$/i.exec(l))) {
    const manaSpent = conditionManaDepense(m[3]!.replace(/ it$/, " ~"));
    if (manaSpent && !manaSpent.of && !manaSpent.not) return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!, manaSpent: { ...manaSpent, not: true } };
  }
  // Hotheaded Giant : « ~ enters with two -1/-1 counters on it unless you've cast another red spell this turn ».
  if ((m = /^~ enters with (a|an|one|two|three|four|five) (\+1\/\+1|-1\/-1|[a-z]+) counters? on it unless (.+)$/i.exec(l))) {
    const cond = parseStaticCondition(m[3]!);
    if (cond) return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]!.toLowerCase()]!, when: { kind: "not", cond } };
  }
  // Raid (Cruel Administrator) : « ~ enters with a +1/+1 counter on it if you attacked this turn. » ; autres conditions d'état lues de même.
  if ((m = /^~ enters with (a|an|one|two|three|four|five|\d+) (\+1\/\+1|-1\/-1|[a-z]+) counters? on it if (.+)$/i.exec(l)) && !/^you cast it from your hand$/i.test(m[3]!)) {
    const when = parseStaticCondition(m[3]!);
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    if (when) return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: words[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10), when };
  }
  // Myojin of Night's Reach : « ~ enters with a divinity counter on it if you cast it from your hand. »
  if ((m = /^~ enters with (an?|one|two|three) (\+1\/\+1|-1\/-1|[a-z]+) counters? on it if you cast it from your hand$/i.exec(l))) {
    return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!, condition: "castFromHand" };
  }
  // Golgari Grave-Troll : « ~ enters with a +1/+1 counter on it for each creature card in your graveyard » ;
  // Stag Beetle : « ~ enters with X +1/+1 counters on it, where X is the number of other creatures on the battlefield » ;
  // Bone Devourer : « ~ enters with a number of +1/+1 counters on it equal to the number of creatures that died this turn ».
  {
    const KIND = "(\\+1\\/\\+1|-1\\/-1|[a-z]+)";
    const per =
      new RegExp(`^~ enters with (a|an|one|two|three|four|five) ${KIND} counters? on it for each (.+)$`, "i").exec(l) ??
      new RegExp(`^~ enters with (X) ${KIND} counters on it, where X is the number of (.+)$`, "i").exec(l) ??
      new RegExp(`^~ enters with (a number of) ${KIND} counters on it equal to the number of (.+)$`, "i").exec(l) ??
      new RegExp(`^~ enters with (a number of) ${KIND} counters on it equal to the (greatest mana value among cards in exile)$`, "i").exec(l);
    if (per && !/\btime (?:it|~) was kicked\b/i.test(per[3]!)) {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, x: 1, "a number of": 1 };
      const spec = parseCount(per[3]!);
      if (spec) return { kind: "entersWithCounters", counter: counterKey(per[2]!), count: words[per[1]!.toLowerCase()] ?? 1, per: spec };
    }
    // Prime Speaker Zegana : « … where X is the greatest power among other creatures you control » ; Kurbis : « … equal to the amount of mana spent to cast it ».
    const valeur = new RegExp(`^~ enters with (?:X ${KIND} counters on it, where X is|a number of ${KIND} counters on it equal to) (.+)$`, "i").exec(l);
    const nombreLu = valeur ? parseNombre(valeur[3]!) : null;
    if (valeur && nombreLu) return { kind: "entersWithCounters", counter: counterKey((valeur[1] ?? valeur[2])!), count: 1, per: nombreLu };
    // Ulasht : « … with a +1/+1 counter on it for each other red creature you control and a +1/+1 counter on it for each other green creature you control ».
    const deux = new RegExp(`^~ enters with an? ${KIND} counter on it for each (.+?) and an? \\1 counter on it for each (.+)$`, "i").exec(l);
    const parts = deux ? [parseCount(deux[2]!), parseCount(deux[3]!)] : [];
    if (deux && parts.every((p): p is CountSpec => !!p)) return { kind: "entersWithCounters", counter: counterKey(deux[1]!), count: 1, per: { kind: "sum", parts } };
  }
  // Déchaîner (702.98a), émeute (702.136a) : le contrôleur choisit en arrivant ; sans le marqueur, l'émeute donne la célérité.
  if ((m = /^you may have ~ enter with a \+1\/\+1 counter on it(\. if you don't, it gains haste)?$/i.exec(l))) {
    return { kind: "entersWithCounters", counter: "+1/+1", count: 1, condition: m[1] ? "riot" : "chosen" };
  }
  // Multikicker (Batroc, Everflowing Chalice, Joraga Warcaller) : « ~ enters with a +1/+1 counter on it for each time it was kicked. »
  if ((m = /^~ enters with (a|an|one|two|three) (\+1\/\+1|-1\/-1|charge|time|fade|level|shield|stun|oil|ice|quest) counters? on (?:it|him|her|them) for each time (?:it|he|she|~) was kicked$/i.exec(l))) {
    const each = ({ a: 1, an: 1, one: 1, two: 2, three: 3 } as Record<string, number>)[m[1]!.toLowerCase()]!;
    return { kind: "entersWithCounters", counter: m[2]!.toLowerCase(), count: "kicks", ...(each > 1 ? { each } : {}) };
  }
  // Plusieurs kickers (702.33b, Anavolver, Cetavolver) : « If ~ was kicked with its {1}{U} kicker, it enters with two +1/+1 counters on it and with flying. »
  if ((m = /^if ~ was kicked with its ((?:\{[^}]+\})+) kicker, it enters with (a|an|one|two|three|four|five|\d+) (\+1\/\+1) counters? on it(?: and with (.+))?$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    const w = m[2]!.toLowerCase();
    const extra = m[4] ? enteringWith(m[4]) : {};
    if (extra) return { kind: "entersWithCounters", counter: m[3]!, count: words[w] ?? parseInt(w, 10), condition: "kicked", kickedWith: m[1]!.toUpperCase(), ...extra };
  }
  // Untamed Kavu : « If ~ was kicked, it enters with three +1/+1 counters on it. » ; Kavu Titan, Duskwalker : « … and with trample » ;
  // Ravaging Riftwurm : « three additional time counters » (disparition : en plus de ceux de la capacité).
  if ((m = /^if ~ was kicked, it enters with (a|an|one|two|three|four|five|six|\d+) (\+1\/\+1|-1\/-1|additional time) counters? on it(?: and with (.+))?$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const w = m[1]!.toLowerCase();
    const extra = m[3] ? enteringWith(m[3]) : {};
    if (extra) return { kind: "entersWithCounters", counter: m[2]!.replace(/^additional /i, "").toLowerCase(), count: words[w] ?? parseInt(w, 10), condition: "kicked", ...extra };
  }
  // Myriad Construct : « If ~ was kicked, it enters with a +1/+1 counter on it for each nonbasic land your opponents control. »
  if ((m = /^if ~ was kicked, it enters with an? (\+1\/\+1) counter on it for each (.+)$/i.exec(l))) {
    const spec = parseCount(m[2]!);
    if (spec) return { kind: "entersWithCounters", counter: m[1]!, count: 1, per: spec, condition: "kicked" };
  }
  // Scaleguard Sentinels : « ~ enters with a +1/+1 counter on it if you revealed a Dragon card or controlled a Dragon as you cast this spell » (coût supplémentaire facultatif payé).
  if ((m = new RegExp(`^~ enters with (a|an|one|two|three|four|five|\\d+) (\\+1/\\+1) counters? on it if ${COND_EXTRA}$`, "i").exec(l))) {
    return { kind: "entersWithCounters", counter: m[2]!, count: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10), condition: "extraPaid" };
  }
  // Soif de sang (702.54) : « If an opponent was dealt damage this turn, ~ enters with N +1/+1 counters on it. »
  if ((m = /^if an opponent was dealt damage this turn, ~ enters with (a|an|one|two|three|four|five|six|\d+) (\+1\/\+1) counters? on it$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "bloodthirst" };
  }
  // Échappée (702.138c) : « This creature escapes with a +1/+1 counter on it. »
  if ((m = /^~ escapes with (a|an|one|two|three|four|five|six|\d+) (\+1\/\+1) counters? on it$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "escaped" };
  }
  // Scarlet Spider, Ben Reilly : « If ~ was cast using web-slinging, he enters with X +1/+1 counters on him, where X is the mana value of the returned creature. »
  if ((m = /^(?:[^—]+ — )?if ~ was cast using web-slinging, (?:he|she|it|they) enters? with X (\+1\/\+1) counters on (?:him|her|it|them), where X is the mana value of the returned creature$/i.exec(l))) return { kind: "entersWithCounters", counter: m[1]!, count: "returnedMv", ifCastAlt: "web-slinging" };
  if ((m = /^toxic (\d+)$/i.exec(l))) return { kind: "toxic", n: parseInt(m[1]!, 10) };
  if ((m = /^~ can't block as long as it has an? (\+1\/\+1) counter on it$/i.exec(l))) return { kind: "restriction", block: true, whileCounter: m[1]! };
  // Narnam Renegade : « Revolt — ~ enters with a +1/+1 counter on it if a permanent left the battlefield under your control this turn. »
  if ((m = /^revolt\s*[—–-]\s*~ enters with (a|an|one|two|three|\d+) (\+1\/\+1|-1\/-1) counters? on it if a permanent left the battlefield under your control this turn$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "revolt" };
  }
  // Bender's Waterskin, Victory Chimes, Endbringer, Thousand Moons Infantry : « Untap this artifact / creature during each other player's untap step. »
  if (/^untap (?:this (?:artifact|creature|land|permanent)|~) during each other player's untap step$/i.test(l)) return { kind: "untapEachOtherTurn", filter: { types: [], whose: "you", self: true } };
  if ((m = /^untap (?:all|each) (.+?) during each (other player|opponent)'s untap step$/i.exec(l))) {
    // Dazzling Theater : « Untap each creature you control during each other player's untap step. » ; I Know All, I See All : « … during each opponent's untap step ».
    const filter = parsePermanentSubject(m[1]!);
    if (filter && filter.whose === "you") return { kind: "untapEachOtherTurn", filter, ...(m[2]!.toLowerCase() === "opponent" ? { opponentsOnly: true } : {}) };
  }
  // Winter Orb, Static Orb : « As long as this artifact is untapped, players can't untap more than one land during their untap steps. »
  if ((m = /^(as long as ~ is untapped, )?(players|you) can't untap more than (one|two|three) (.+?) during (?:their|your) untap steps?$/i.exec(l))) {
    // Smoke, Damping Field, Winter Moon, Static Orb (« two permanents »), Mungha Wurm (« You can't … »).
    const filter = parsePermanentGroup(/^one$/i.test(m[3]!) ? `${m[4]!}s` : m[4]!, "all");
    if (filter) return { kind: "untapOnlyOne", filter, max: NUMBER_WORDS[m[3]!.toLowerCase()]!, ...(m[1] ? { sourceUntapped: true } : {}), ...(/^you$/i.test(m[2]!) ? { you: true as const } : {}) };
  }
  if ((m = /^~ (enters tapped and )?doesn't untap during your untap step$/i.exec(l))) return { kind: "doesntUntap", ...(m[1] ? { entersTapped: true } : {}) };
  // Veldt : « This land doesn't untap during your untap step if it has a depletion counter on it. » ; Walking Dream : « …if an opponent controls two or more creatures ».
  if ((m = /^~ doesn't untap during your untap step if (.+)$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    if (when) return { kind: "doesntUntap", when };
  }
  // Bombur : « ~ doesn't untap during your untap step unless you have an enduring story ».
  if ((m = /^~ doesn't untap during your untap step unless (.+)$/i.exec(l))) {
    const cond = parseStaticCondition(m[1]!);
    if (cond) return { kind: "doesntUntap", when: { kind: "not", cond } };
  }
  if (/^(?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker) doesn't untap during its controller's untap step$/i.test(l)) {
    return { kind: "doesntUntap", attached: true };
  }
  // Fall from Favor : « Enchanted creature doesn't untap during its controller's untap step unless that player is the monarch. » (724)
  if (/^(?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker) doesn't untap during its controller's untap step unless that player is the monarch$/i.test(l)) {
    return { kind: "doesntUntap", attached: true, unlessControllerMonarch: true };
  }
  // Winter's Rest : « As long as you control another snow permanent, enchanted creature doesn't untap during its controller's untap step. »
  if ((m = /^as long as (.+?), (?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker) doesn't untap during its controller's untap step$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    if (when) return { kind: "doesntUntap", attached: true, when };
  }
  // Imprison This Insolent Wretch : « Permanents the chosen player controls don't untap during their untap step. »
  if ((m = /^(.+?) the chosen player controls don't untap during their untap steps?$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`all ${m[1]!}`);
    if (filter) return { kind: "noUntapGroup", filter, chosenPlayer: true };
  }
  // Meekstone, Hokori, Intruder Alarm, Back to Basics, Choke : « Lands don't untap during their controllers' untap steps. »
  if ((m = /^(.+?) (?:don't|doesn't) untap during (?:their controllers'|its controller's) untap steps?$/i.exec(l)) && !/^(?:~|enchanted|equipped|this|it|that|those|they|players)\b/i.test(m[1]!)) {
    const filter = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`all ${m[1]!}`);
    if (filter) return { kind: "noUntapGroup", filter };
  }
  if ((m = /^~ enters tapped unless you control (\w+) or more basic lands$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "entersTapped", unlessBasics: n };
  }
  // Agna Qel'a, Abandoned Air Temple : « This land enters tapped unless you control a basic land. » (« Basic » est un supertype de la ligne de types).
  if (/^~ enters tapped unless you control a basic land$/i.test(l)) return { kind: "entersTapped", unlessControl: ["Basic"] };
  if ((m = /^~ enters tapped unless you control an? (\w+)(?:,? or (?:an? )?(\w+))?$/i.exec(l)) && !/^(?:land|creature|permanent)$/i.test(m[1]!)) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return { kind: "entersTapped", unlessControl: [m[1]!, m[2]].filter((w): w is string => !!w).map(cap) };
  }
  // Mox Diamond, Lake of the Dead : le coût (défausser une carte de terrain, sacrifier un Marais) remplace l'arrivée, sinon la carte va au cimetière.
  // Scorched Ruins, Lotus Vale : « sacrifice two untapped lands instead » ; Soldevi Excavations : « an untapped Island ».
  if ((m = /^if ~ would enter, (you may )?(?:discard an? (land|creature|artifact|enchantment|instant|sorcery) card|sacrifice (an?|two|three) (untapped )?(Plains|Islands?|Swamps?|Mountains?|Forests?|lands?)) instead\. if you do, put ~ onto the battlefield\. if you don't, put it into its owner's graveyard$/i.exec(l))) {
    if (m[2]) return { kind: "entersInstead", optional: !!m[1], pay: { discard: m[2].toLowerCase() } };
    const count = /^an?$/i.test(m[3]!) ? 1 : NUMBER_WORDS[m[3]!.toLowerCase()]!;
    const type = m[5]!.replace(/(?<!Plain)s$/i, "");
    const sacrifice = type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
    return { kind: "entersInstead", optional: !!m[1], pay: { sacrifice, ...(count > 1 ? { count } : {}), ...(m[4] ? { untapped: true } : {}) } };
  }
  // Witch's Cottage : « This land enters tapped unless you control three or more other Swamps. »
  if ((m = /^~ enters tapped unless you control (\w+) or more other (Plains|Island|Swamp|Mountain|Forest)s?$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    if (n !== undefined) return { kind: "entersTapped", unlessOthersOfType: { type: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), atLeast: n } };
  }
  // Den of the Bugbear : « If you control two or more other lands, this land enters tapped. » = détapé si on en contrôle au plus un autre.
  if ((m = /^if you control (\w+) or more other lands, ~ enters tapped$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n) && n > 0) return { kind: "entersTapped", unlessLandsAtMost: n - 1 };
  }
  if ((m = /^~ enters tapped unless you control (\w+) or (fewer|more) other lands$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return m[2]!.toLowerCase() === "fewer" ? { kind: "entersTapped", unlessLandsAtMost: n } : { kind: "entersTapped", unlessLandsAtLeast: n };
  }
  if ((m = /^each player may play (an|one|two) additional lands? (?:on|during) each of their turns$/i.exec(l))) {
    return { kind: "extraLandPlays", count: m[1]!.toLowerCase() === "two" ? 2 : 1, everyone: true };
  }
  if ((m = /^you may play (an|one|two|three) additional lands? on each of your turns$/i.exec(l))) {
    const n = m[1]!.toLowerCase() === "an" ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()];
    if (n) return { kind: "extraLandPlays", count: n };
  }
  if ((m = /^as ~ enters, you may reveal an? (\w+) or (\w+) card from your hand\. if you don't, (?:~|it) enters tapped$/i.exec(l))) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return { kind: "entersTapped", unlessRevealLand: [cap(m[1]!), cap(m[2]!)] };
  }
  if ((m = /^~ enters tapped unless you have (\w+) or more opponents$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "entersTapped", unlessOpponents: n };
  }
  // Abandoned Campground : « This land enters tapped unless a player has 13 or less life. »
  if ((m = /^~ enters tapped unless a player has (\d+) or less life$/i.exec(l))) return { kind: "entersTapped", unlessAnyLifeAtMost: parseInt(m[1]!, 10) };
  // Rivendell, Argoth, Chocobo Camp : « enters tapped unless you control a legendary creature » ; Horned Loch-Whale : « unless it's your turn » (condition générale, évaluée à l'arrivée).
  if ((m = /^~ enters tapped unless (.+)$/i.exec(l)) && !/\bor (?:fewer|more|less)\b/i.test(m[1]!)) {
    const cond = parseStaticCondition(m[1]!);
    if (cond) return { kind: "entersTapped", unlessCond: cond };
  }
  // 103.6a : Leylines.
  // Gemstone Caverns : « … and you're not the starting player, you may begin the game with ~ on the battlefield with a luck counter on it. If you do, exile a card from your hand. »
  if ((m = /^if (?:~|this card) is in your opening hand( and you're not the starting player)?, you may begin the game with (?:it|~) on the battlefield(?: with an? ([a-z]+) counter on it)?(?:\. if you do, (exile a card from your hand))?$/i.exec(l))) {
    return { kind: "openingHandBattlefield", ...(m[1] ? { notStarting: true } : {}), ...(m[2] ? { counter: m[2].toLowerCase() } : {}), ...(m[3] ? { exileFromHand: true } : {}) };
  }
  // 722.3a : « This creature enters prepared. »
  if (/^~ enters prepared$/i.test(l)) return { kind: "entersPrepared" };
  if ((m = /^~ enters tapped unless your opponents control (\w+) or more lands$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "entersTapped", unlessOpponentLands: n };
  }
  // Temple of the Dragon Queen : « As this land enters, you may reveal a Dragon card from your hand. This land enters tapped unless you revealed
  // a Dragon card this way or you control a Dragon. » : dégagé si l'on contrôle un Dragon, sinon si l'on en révèle un.
  if ((m = /^as ~ enters, you may reveal an? (\w+) card from your hand\. ~ enters tapped unless you revealed an? (\w+) card this way or you control an? (\w+)$/i.exec(l)) && m[1]!.toLowerCase() === m[2]!.toLowerCase() && m[1]!.toLowerCase() === m[3]!.toLowerCase()) {
    const t = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
    return { kind: "entersTapped", unlessReveal: t, unlessControl: [t] };
  }
  if ((m = /^as ~ enters, you may reveal an? (\w+) card from your hand\. if you don't, (?:~|it) enters tapped$/i.exec(l))) {
    return { kind: "entersTapped", unlessReveal: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() };
  }
  if ((m = /^as ~ enters, you may pay (\d+) life\. if you don't, (?:~|it) enters tapped$/i.exec(l))) {
    return { kind: "entersTapped", unlessLife: parseInt(m[1]!, 10) };
  }
  if (/^you can't play lands$/i.test(l)) return { kind: "cantPlayLands" };
  // Enhanced Surveillance : « You may look at an additional two cards each time you surveil. » (701.25a : la surveillance regarde N + 2 cartes).
  if ((m = /^you may look at an additional (\w+) cards? each time you surveil$/i.exec(l))) {
    const n = m[1]!.toLowerCase() === "a" ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()];
    if (n) return { kind: "surveilExtra", count: n };
  }
  if (/^you may play lands from your graveyard$/i.test(l)) return { kind: "landsFromGraveyard" };
  if ((m = /^you may cast (historic|artifact|creature|enchantment|noncreature|sorcery|planeswalker|legendary) spells as though they had flash$/i.exec(l))) {
    const w = m[1]!.toLowerCase();
    return w === "historic" ? { kind: "flashFor", types: [], historic: true } : { kind: "flashFor", types: [w] };
  }
  // Teferi, Mage of Zhalfir : ses créatures (hors du champ de bataille) ont le flash.
  if (/^creature cards you own that aren't on the battlefield have flash$/i.test(l)) return { kind: "flashFor", types: ["creature"] };
  // Quicksilver, Captain Mar-Vell : « As long as …, you may cast spells as though they had flash. »
  if ((m = /^as long as (~ is tapped|an opponent has cast a spell this turn), you may cast spells as though they had flash$/i.exec(l))) {
    return { kind: "flashFor", types: [], ...(/tapped/i.test(m[1]!) ? { whileTapped: true } : { afterOpponentCast: true }) };
  }
  // Asinine Antics, Hungering Yeti, Silver Scrutiny : le sort lui-même se lance comme s'il avait le flash (depuis la main).
  if ((m = /^you may cast (?:~|this spell) as though it had flash if you pay ((?:\{[^}]+\})+) more to cast it$/i.exec(l))) return { kind: "selfFlash", extraCost: m[1]! };
  if (/^you may cast (?:~|this spell) as though it had flash if it's cast using teamwork$/i.test(l)) return { kind: "selfFlash", ifExtra: true };
  if (/^you may cast (?:~|this spell) as though it had flash$/i.test(l)) return { kind: "selfFlash" };
  if ((m = /^you may cast (?:~|this spell) as though it had flash by tapping (\w+) untapped creatures you control with flying in addition to paying its other costs$/i.exec(l)) && NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined) {
    const filter = parsePermanentFilter("creature you control with flying");
    return filter ? { kind: "selfFlash", engager: { filter, count: NUMBER_WORDS[m[1]!.toLowerCase()]! } } : null;
  }
  if (/^you may cast (?:~|this spell) as though it had flash\. if you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step$/i.test(l)) return { kind: "selfFlash", sacrificeOffTiming: true };
  if ((m = /^you may cast (?:~|this spell) as though it had flash if x is (\w+) or less$/i.exec(l)) && (NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined || /^\d+$/.test(m[1]!))) {
    return { kind: "selfFlash", maxX: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) };
  }
  if ((m = /^you may cast (?:~|this spell) as though it had flash if (.+)$/i.exec(l)) || (m = /^(?:if|as long as) (.+?), you may cast (?:~|this spell) as though it had flash$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    return when ? { kind: "selfFlash", when } : null;
  }
  if ((m = /^~ has flash as long as (.+)$/i.exec(l)) && !/^(?:it|~)\b/i.test(m[1]!)) {
    const when = parseStaticCondition(m[1]!);
    if (when) return { kind: "selfFlash", when };
  }
  // « Cast ~ only during combat », « Cast this spell only if you've cast another spell this turn » (Angelic Favor, Illusory Angel).
  if ((m = /^cast (?:~|this spell) only (.+)$/i.exec(l))) return parseCastWhen(m[1]!);
  // Serra Avenger : « You can't cast ~ during your first, second, or third turns of the game. »
  if ((m = /^you can't cast (?:~|this spell) during your (first(?:(?:,| or) second)?(?:, or third)?) turns? of the game$/i.exec(l))) {
    const cond = parseStaticCondition(`it's your ${m[1]!} turn of the game`);
    return cond ? { kind: "castWhen", when: { kind: "not", cond }, label: "en dehors de tes premiers tours de la partie" } : null;
  }
  // Rakdos, Lord of Riots : « You can't cast ~ unless an opponent lost life this turn. » (même garde que « Cast ~ only if … »).
  if ((m = /^you can't cast (?:~|this spell) unless (.+)$/i.exec(l))) return parseCastWhen(`if ${m[1]!}`);
  // Teferi, Mage of Zhalfir ; Dosan the Falling Leaf.
  if (/^each opponent can cast spells only any time they could cast a sorcery$/i.test(l)) return { kind: "castTiming", who: "opponents", mode: "sorcery" };
  if (/^players can cast spells only during their own turns$/i.test(l)) return { kind: "castTiming", who: "players", mode: "ownTurn" };
  // Spirit spells, « creature and enchantment spells », « sorcery spells and Dragon spells », « Any player may cast … » : plusieurs catégories de sorts.
  if ((m = /^(you|any player) may cast (.+?) as though (?:they|it) had flash$/i.exec(l)) && !/^(?:~|this spell|it)$/i.test(m[2]!)) {
    const classes = parseFlashClasses(m[2]!);
    if (classes) return { kind: "flashFor", types: [], ...(classes.length > 0 ? { classes } : {}), ...(/^any/i.test(m[1]!) ? { everyone: true } : {}) };
  }
  if ((m = /^as long as (.+?), you may cast (.+?) as though (?:they|it) had flash$/i.exec(l)) && !/^(?:~|this spell|it)$/i.test(m[2]!)) {
    const when = parseStaticCondition(m[1]!);
    const classes = parseFlashClasses(m[2]!);
    if (when && classes) return { kind: "flashFor", types: [], ...(classes.length > 0 ? { classes } : {}), when };
  }
  // Shadow the Hedgehog : « Each spell you cast has split second if mana from an artifact was spent to cast it. »
  if ((m = /^each spell you cast has split second if mana from (?:an? )?(treasure|artifact source|artifact|creature|desert|cave) was spent to cast it$/i.exec(l))) return { kind: "spellsHaveSplitSecond", origin: origineDe(m[1]!) };
  if (/^you can't cast more than one spell each turn$/i.test(l)) return { kind: "oneSpellPerTurn" };
  if (/^(?:each opponent|your opponents) can't cast more than one spell each turn$/i.test(l)) return { kind: "oneSpellPerTurn", opponents: true };
  // Voice of Victory : « Your opponents can't cast spells during your turn. »
  if ((m = /^during your turn, your opponents can't cast spells or activate abilities of ((?:artifacts|creatures|enchantments|lands|planeswalkers)(?:, (?:or )?| or )?(?:(?:artifacts|creatures|enchantments|lands|planeswalkers)(?:, (?:or )?| or )?)*)$/i.exec(l))) {
    return { kind: "opponentsCantCastOnYourTurn", abilitiesOf: m[1]!.toLowerCase().split(/,? or |, /).map((t) => t.trim().replace(/s$/, "")).filter(Boolean) };
  }
  if (/^your opponents can't cast spells during your turn$/i.test(l)) return { kind: "opponentsCantCastOnYourTurn" };
  // Damping Engine : « A player who controls more permanents than each other player can't play lands or cast artifact, creature, or enchantment spells. That player may sacrifice … to ignore this effect until end of turn. »
  if ((m = /^a player who controls more permanents than each other player can't (play lands)?(?: or )?(?:cast ([a-z, ]+?) spells)?(\. that player may sacrifice a permanent of their choice for that player to ignore this effect until end of turn)?$/i.exec(l)) && (m[1] || m[2])) {
    return { kind: "cantWhileMostPermanents", land: !!m[1], spells: (m[2] ?? "").split(/,? (?:or|and) |, /i).map((t) => t.trim().toLowerCase()).filter(Boolean), sacrificeToIgnore: !!m[3] };
  }
  // Angelic Arbiter : « Each opponent who cast a spell this turn can't attack with creatures. » ; « Each opponent who attacked with a creature this turn can't cast spells. »
  if ((m = /^each (opponent|player) who (cast a spell|attacked with a creature) this turn can't (attack with creatures|cast spells)$/i.exec(l))) {
    return { kind: "cantAfterDoing", who: m[1]!.toLowerCase() === "opponent" ? "opponents" : "all", did: /^cast/i.test(m[2]!) ? "cast" : "attack", cant: /^attack/i.test(m[3]!) ? "attack" : "cast" };
  }
  // Ethersworn Canonist : « Each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells. »
  if (/^each player who has cast a nonartifact spell this turn can't cast additional nonartifact spells$/i.test(l)) return { kind: "oneNonartifactSpellPerTurn" };
  // Grafdigger's Cage, Weathered Runestone, Soulless Jailer, Kunoros : « (Creature | Permanent | Nonland permanent) cards in graveyards (and libraries) can't enter the battlefield. »
  if ((m = /^(creature|permanent|nonland permanent) cards in graveyards(?: and libraries)? can't enter the battlefield$/i.exec(l))) {
    const t = m[1]!.toLowerCase();
    return { kind: "noEnterFrom", zones: /and libraries/i.test(l) ? ["graveyard", "library"] : ["graveyard"], types: t === "creature" ? ["creature"] : [], notTypes: t === "nonland permanent" ? ["land"] : [] };
  }
  // Grafdigger's Cage, Kunoros, Soulless Jailer : « Players can't cast (noncreature) spells from graveyards (or libraries | or exile). »
  if ((m = /^players can't cast (noncreature )?spells from graveyards(?: or (libraries|exile))?$/i.exec(l))) {
    return { kind: "noCastFrom", zones: m[2] ? ["graveyard", m[2].toLowerCase() === "libraries" ? "library" : "exile"] : ["graveyard"], types: [], notTypes: m[1] ? ["creature"] : [] };
  }
  // Weathered Runestone : « Players can't cast spells from graveyards or libraries. » (déjà couvert) ; Ashes of the Abhorrent : voir l'activation.
  if ((m = /^you can't cast (creature|noncreature|artifact|enchantment|instant|sorcery) spells$/i.exec(l))) return { kind: "cantCast", types: [m[1]!.toLowerCase()] };
  // Ghostly Prison, Propaganda, Elephant Grass, Collective Restraint, Archangel of Tithes, Nils, Sivitri : « (Nonblack) creatures can't attack you unless their controller pays {2} for each … » (508.1h).
  {
    const taxe = readTax(l);
    if (taxe) return taxe;
  }
  // Archangel of Tithes, Heat Wave : « creatures can't block unless their controller pays … for each (of those|blocking) creature(s) ».
  if ((m = /^(?:as long as (.+?), )?((?:non)?[a-z]+ creatures|creatures) can't block(?: creatures you control)? unless their controller pays (\{(\d+)\}|(\d+) life) for each (?:of those creatures|blocking creature they control)$/i.exec(l))) {
    const yours = /can't block creatures you control/i.test(l);
    const when = m[1] ? parseStaticCondition(m[1]!.replace(/^(?:~|this creature)\b/i, "it")) : undefined;
    const filter = /^creatures$/i.test(m[2]!) ? undefined : parsePermanentSubject(`all ${m[2]!}`);
    if ((m[1] && !when) || (filter === null)) return null;
    return { kind: "blockTax", amount: m[4] ? parseInt(m[4], 10) : 0, ...(m[5] ? { life: parseInt(m[5], 10) } : {}), ...(filter ? { filter } : {}), ...(yours ? { yours: true } : {}), ...(when ? { when } : {}) };
  }
  // Heat Wave : « Blue creatures can't block creatures you control. »
  if ((m = /^((?:non)?(?:white|blue|black|red|green) creatures) can't block creatures you control$/i.exec(l))) {
    const subject = parsePermanentSubject(`all ${m[1]!}`);
    if (subject) return { kind: "cantBlockMatch", subject, yours: true };
  }
  // Qal Sisma Behemoth, Phyrexian Marauder, Myr Prototype, Brainwash, Oppressive Rays, Cowed by Wisdom : « ~ / enchanted creature can't attack (or block) unless you / its controller pays … » (508.1h, 509.1d).
  if ((m = /^(~|this creature|enchanted creature) can't (attack|block)(?: or (attack|block))? unless (?:you|its controller) pays? \{(\d+)\}(?: for each (\+1\/\+1 counter on it|card in your hand))?$/i.exec(l))) {
    const what = [m[2]!, m[3] ?? ""].map((w) => w.toLowerCase());
    return {
      kind: "combatTax",
      on: /^enchanted/i.test(m[1]!) ? "enchanted" : "self",
      ...(what.includes("attack") ? { attack: true } : {}),
      ...(what.includes("block") ? { block: true } : {}),
      amount: parseInt(m[4]!, 10),
      ...(m[5] ? { per: /counter/i.test(m[5]) ? ("plusCounters" as const) : ("hand" as const) } : {}),
    };
  }
  // Whipgrass Entangler : « … unless its controller pays {1} for each Cleric on the battlefield ».
  if ((m = /^(~|this creature|enchanted creature) can't (attack|block)(?: or (attack|block))? unless (?:you|its controller) pays? \{(\d+)\} for each (.+)$/i.exec(l))) {
    const parCompte = parseCount(m[5]!);
    const what = [m[2]!, m[3] ?? ""].map((w) => w.toLowerCase());
    if (parCompte) return { kind: "combatTax", on: /^enchanted/i.test(m[1]!) ? "enchanted" : "self", ...(what.includes("attack") ? { attack: true } : {}), ...(what.includes("block") ? { block: true } : {}), amount: parseInt(m[4]!, 10), parCompte };
  }
  // Exalted Dragon, Floodtide Serpent : « ~ can't attack unless you sacrifice a land / return an enchantment you control to its owner's hand » (508.1h : un coût, payé à la déclaration).
  if ((m = /^~ can't (attack|block) unless you ((?:sacrifice|return|exile) .+)$/i.exec(l))) {
    const couts = filterHooks.lireCouts?.(m[2]!);
    if (couts?.length === 1) return { kind: "combatTax", on: "self", [m[1]!.toLowerCase()]: true, amount: 0, cout: couts[0]! } as StaticAbility;
  }
  // Reclamation, Flooded Woodlands : « Black creatures can't attack unless their controller sacrifices a land of their choice for each black creature they control that's attacking. »
  if ((m = /^((?:white|blue|black|red|green) creatures) can't attack unless their controller (sacrifices an? .+? of their choice) for each (?:white|blue|black|red|green) creature they control that's attacking$/i.exec(l))) {
    const filter = parsePermanentSubject(`all ${m[1]!}`);
    const couts = filterHooks.lireCouts?.(m[2]!);
    if (filter && couts?.length === 1) return { kind: "combatTax", on: "all", attack: true, amount: 0, cout: couts[0]!, filter };
  }
  // Hipparion : « ~ can't block creatures with power 3 or greater unless you pay {1} ».
  if ((m = /^~ can't block (creatures with power \d+ or greater) unless you pay \{(\d+)\}$/i.exec(l))) {
    const contre = parsePermanentSubject(`all ${m[1]!}`);
    if (contre) return { kind: "combatTax", on: "self", block: true, amount: parseInt(m[2]!, 10), contre };
  }
  // Awesome Presence : « Enchanted creature can't be blocked unless defending player pays {3} for each creature they control that's blocking it. »
  if ((m = /^enchanted creature can't be blocked unless defending player pays \{(\d+)\} for each creature they control that's blocking it$/i.exec(l))) return { kind: "combatTax", on: "bloquerHote", block: true, amount: parseInt(m[1]!, 10) };
  // Elephant Grass : « Black creatures can't attack you. »
  if ((m = /^((?:non)?(?:white|blue|black|red|green) creatures) can't attack you$/i.exec(l))) {
    const filter = parsePermanentSubject(`all ${m[1]!}`);
    if (filter) return { kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY, filter };
  }
  if (/^your opponents can't gain life$/i.test(l)) return { kind: "opponentsCantGainLife" };
  if (/^players can't gain life$/i.test(l)) return { kind: "playersCantGainLife" };
  // Angel of Jubilation : les coûts de lancer et d'activation qui ne peuvent plus être payés (118.3).
  if ((m = /^players can't (pay life|sacrifice creatures)(?: or (pay life|sacrifice creatures))? to cast spells or activate abilities$/i.exec(l))) {
    const mots = [m[1]!, m[2] ?? ""].map((x) => x.toLowerCase());
    return { kind: "cantPayCosts", life: mots.includes("pay life"), sacrificeCreatures: mots.includes("sacrifice creatures") };
  }
  if (/^damage can't be prevented$/i.test(l)) return { kind: "allDamageUnpreventable" };
  if (/^combat damage can't be prevented$/i.test(l)) return { kind: "allDamageUnpreventable", combat: true };
  if (/^each opponent can't draw more than one card each turn$/i.test(l)) return { kind: "opponentsDrawOne" };
  // Spirit of the Labyrinth : tous les joueurs.
  if (/^each player can't draw more than one card each turn$/i.test(l)) return { kind: "opponentsDrawOne", tous: true };
  // Platinum Emperion (119.7, 119.8).
  if (/^your life total can't change$/i.test(l)) return { kind: "pvFiges" };
  if (/^players can't get counters$/i.test(l)) return { kind: "playersNoCounters" };
  if (/^you don't lose the game for having 0 or less life$/i.test(l)) return { kind: "noLoseAtZeroLife" };
  if (/^you can't win the game and your opponents can't lose the game$/i.test(l)) return { kind: "gameShield", persecuteur: true };
  if ((m = /^(you can't lose the game)?(?: and )?(your opponents can't win the game)?$/i.exec(l)) && (m[1] || m[2])) return { kind: "gameShield", ...(m[1] ? { lose: true } : {}), ...(m[2] ? { opponentsCantWin: true } : {}) };
  if (/^if a player would begin an extra turn, that player skips that turn instead$/i.test(l)) return { kind: "allSkipExtraTurns" };
  if (/^if an opponent would begin an extra turn, that player skips that turn instead$/i.test(l)) return { kind: "opponentsSkipExtraTurns" };
  if ((m = /^counters can't be put on ((?:(?:artifacts|creatures|enchantments|lands|planeswalkers|battles)(?:, (?:or )?| or )?)+)$/i.exec(l))) {
    return { kind: "noCountersOn", types: m[1]!.split(/, or |, | or /).map((t) => t.toLowerCase().replace(/s$/, "")) };
  }
  if ((m = /^(players|your opponents) can't search libraries$/i.exec(l))) return { kind: "cantSearch", who: /^players/i.test(m[1]!) ? "all" : "opponents" };
  if (/^if you would copy a spell one or more times, instead copy it that many times plus an additional time\. you may choose new targets for the additional copy$/i.test(l)) return { kind: "copieEnPlus" };
  if (/^spells and abilities your opponents control can't cause their controller to search their library$/i.test(l)) return { kind: "cantSearchCaused" };
  if (/^if an opponent would search a library, that player searches the top four cards of that library instead$/i.test(l)) return { kind: "searchOnlyTop", count: 4 };
  if (/^you control your opponents while they're searching their libraries$/i.test(l)) return { kind: "searchHijack" };
  if (/^while an opponent is searching their library, they exile each card they find\. you may play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any color to cast them$/i.test(l)) return { kind: "searchHijack" };
  if (/^if an opponent would lose life during your turn, they lose twice that much life instead$/i.test(l)) return { kind: "opponentsLoseDoubleLife" };
  if (/^(?:~|this (?:enchantment|artifact|creature|permanent)) enters under the control of an opponent of your choice$/i.test(l)) return { kind: "entersUnderOpponent" };
  if (/^if you would flip a coin, instead flip two coins and ignore one$/i.test(l)) return { kind: "extraCoin" };
  if (/^if you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll$/i.test(l)) return { kind: "extraDie" };
  if ((m = /^after you roll a die, you may (?:remove a (\+1\/\+1) counter from ~|pay (\d+) life)\. if you do, increase or decrease the result by 1(\. do this only once each turn)?$/i.exec(l))) return { kind: "modifieDe", ...(m[1] ? { marqueur: m[1] } : { pv: parseInt(m[2]!, 10) }), ...(m[3] ? { uneFois: true } : {}) };
  if (/^the first time you flip one or more coins each turn, those coins come up heads and you win those flips$/i.test(l)) return { kind: "piecesGagnees" };
  if ((m = /^as ~ enters, flip a coin\. if the coin comes up heads, (?:~|it) enters as an? (\d+)\/(\d+) creature with ([a-z ]+)\. if it comes up tails, (?:~|it) enters as an? (\d+)\/(\d+) creature with ([a-z ]+)$/i.exec(l))) {
    const forme = (p: string, t: string, k: string) => ({ power: parseInt(p, 10), toughness: parseInt(t, 10), keywords: [k.toLowerCase()] });
    return { kind: "arriveeTiree", pile: forme(m[1]!, m[2]!, m[3]!), face: forme(m[4]!, m[5]!, m[6]!) };
  }
  if ((m = /^if another source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus (\d+) instead$/i.exec(l))) return { kind: "otherSourceDamageBonus", amount: parseInt(m[1]!, 10) };
  if (/^if a source would deal damage to you, it deals double that damage to you instead$/i.test(l)) return { kind: "doubleDamage", self: false };
  if (/^if a source would deal damage to ~, it deals double that damage to ~ instead$/i.test(l)) return { kind: "doubleDamage", self: true };
  if (/^prevent all damage that would be dealt to you$/i.test(l)) return { kind: "preventToYou" };
  if (/^if a source would deal damage to you or a permanent you control, prevent half that damage, rounded up$/i.test(l)) return { kind: "preventHalfToYours" };
  // Temple Altisaur : « If a source would deal damage to another Dinosaur you control, prevent all but 1 of that damage. » (615.1a)
  if ((m = /^if a source would deal damage to (another |other )?(.+? you control), prevent all but (\d+|one|two|three) of that damage$/i.exec(l))) {
    const filter = parsePermanentFilter(m[2]!);
    const n = /^\d+$/.test(m[3]!) ? parseInt(m[3]!, 10) : ({ one: 1, two: 2, three: 3 } as Record<string, number>)[m[3]!.toLowerCase()]!;
    if (filter) return { kind: "preventDamageGroup", filter, allBut: n, ...(m[1] ? { others: true } : {}) };
  }
  // Djeru, With Eyes Open : « If a source would deal damage to a planeswalker you control, prevent 1 of that damage. » (615.7, chaque fois qu'une source lui en inflige)
  if ((m = /^if a source would deal damage to (?:an? )?(another |other )?(.+? you control), prevent (\d+|one|two|three) of that damage$/i.exec(l))) {
    const filter = parsePermanentFilter(m[2]!);
    const n = /^\d+$/.test(m[3]!) ? parseInt(m[3]!, 10) : ({ one: 1, two: 2, three: 3 } as Record<string, number>)[m[3]!.toLowerCase()]!;
    if (filter) return { kind: "preventDamageGroup", filter, amount: n, ...(m[1] ? { others: true } : {}) };
  }
  if ((m = /^if a source would deal damage to you, prevent that damage and put an? (\w+) counter on ~$/i.exec(l))) return { kind: "preventToYou", counter: m[1]!.toLowerCase() };
  // Hundred-Handed One : « …, it has reach and can block an additional ninety-nine creatures each combat ».
  if ((m = /^as long as ~ is monstrous, it (has .+ and can (?:block|attack) .+)$/i.exec(l))) {
    const gr = grant(m[1]!);
    if (gr && gr.keywords.length > 1 && !gr.power && !gr.toughness && !gr.grantText && !gr.addTypes) return { kind: "monstrousKeywords", keywords: gr.keywords.map((k) => k.toLowerCase()) };
  }
  if ((m = /^as long as ~ is monstrous, it has ((?:[a-z]+)(?:(?:,| and|, and) [a-z]+)*)$/i.exec(l))) return { kind: "monstrousKeywords", keywords: keywordList(m[1]!).map((k) => k.toLowerCase()) };
  if ((m = /^if a source an opponent controls would deal damage to you, prevent (\d+) of that damage$/i.exec(l))) return { kind: "preventSome", amount: parseInt(m[1]!, 10) };
  if (/^if equipped creature would be dealt damage, prevent that damage and put that many \+1\/\+1 counters on it$/i.test(l)) return { kind: "damageToCounters" };
  // Anti-Venom, Horrifying Healer : « If damage would be dealt to ~, prevent that damage and put that many +1/+1 counters on him. » (sur lui-même).
  if (/^if damage would be dealt to ~, prevent that damage and put that many \+1\/\+1 counters on (?:it|him|her|~)$/i.test(l)) return { kind: "damageToCounters", self: true };
  // Undead Alchemist : « If a Zombie you control would deal combat damage to a player, instead that player mills that many cards. »
  if ((m = /^if an? (.+? you control) would deal combat damage to a player, instead that player mills that many cards$/i.exec(l))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return { kind: "combatDamageToMill", filter };
  }
  if (/^if you would draw a card while your library has no cards in it, you win the game instead$/i.test(l)) return { kind: "drawEmptyWins" };
  if (/^if you would proliferate, proliferate twice instead$/i.test(l)) return { kind: "proliferateTwice" };
  if (/^if an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card$/i.test(l)) return { kind: "stealDraws" };
  if (/^you gain life rather than lose life from radiation$/i.test(l)) return { kind: "radiationGains" };
  {
    const lg = parseLifeGainReplace(l);
    const when = lg?.cond ? parseStaticCondition(lg.cond) : undefined;
    if (lg && when !== null) return { kind: "lifeGainReplace", rep: lg.rep, ...(when ? { when } : {}) };
    const dr = parseDrawReplace(l);
    const dwhen = dr?.cond ? parseStaticCondition(dr.cond) : undefined;
    if (dr && dwhen !== null) return { kind: "drawReplace", rep: dr.rep, ...(dwhen ? { when: dwhen } : {}) };
  }
  if (/^if (?:an effect would create one or more tokens under your control, it creates|one or more tokens would be created under your control,) twice that many of those tokens(?: are created)? instead$/i.test(l)) return { kind: "tokenDouble" };
  if ((m = /^if one or more \+1\/\+1 counters would be put on (a creature|a permanent|another creature|an artifact or creature) you control, (that many plus one|twice that many) \+1\/\+1 counters are put on (?:it|that creature|that permanent) instead$/i.exec(l)))
    return {
      kind: "counterModify",
      counter: "+1/+1",
      creature: /creature$/i.test(m[1]!) && !/artifact/i.test(m[1]!),
      plusOne: m[2] === "that many plus one",
      ...(/artifact/i.test(m[1]!) ? { anyTypes: ["artifact", "creature"] } : {}),
      ...(/^another/i.test(m[1]!) ? { other: true } : {}),
    };
  // Vorinclex, Monstrous Raider (614.1a) : selon le joueur qui met les marqueurs, sur un permanent ou un joueur.
  if (/^if you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead$/i.test(l)) return { kind: "counterActorModify", actor: "you", half: false };
  if (/^if an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down$/i.test(l)) return { kind: "counterActorModify", actor: "opponents", half: true };
  if (/^if an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead$/i.test(l)) return { kind: "counterModify", creature: false, plusOne: false, effectOnly: true };
  if ((m = /^if you would get one or more \{E\}\s*, you get (twice that many|that many plus one) \{E\} instead$/i.exec(l))) return { kind: "energyModify", plusOne: /plus one/i.test(m[1]!) };
  // Winding Constrictor : « If one or more counters would be put on an artifact or creature you control, that many plus one of each of those kinds of counters are put on that permanent instead. »
  if ((m = /^if one or more counters would be put on (a creature|a permanent|an artifact or creature) you control, (that many plus one|twice that many) of each of those kinds of counters are put on (?:it|that creature|that permanent) instead$/i.exec(l)))
    return { kind: "counterModify", creature: m[1] === "a creature", plusOne: m[2] === "that many plus one", ...(/artifact/i.test(m[1]!) ? { anyTypes: ["artifact", "creature"] } : {}) };
  // Winding Constrictor : « If you would get one or more counters, you get that many plus one of each of those kinds of counters instead. »
  if ((m = /^if you would get one or more counters, you get (that many plus one|twice that many) of each of those kinds of counters instead$/i.exec(l))) return { kind: "energyModify", plusOne: m[1] === "that many plus one", allKinds: true };
  // Jinnie Fay, Jetmir's Second : « If you would create one or more tokens, you may instead create that many 2/2 green Cat creature tokens with haste or that many 3/1 green Dog creature tokens with vigilance. »
  // (Forme stricte des jetons, lue ensuite par `parseToken` : « 2/2 green Cat creature tokens with haste ».)
  {
    const TOKEN = String.raw`\d+\/\d+ (?:white|blue|black|red|green|colorless)(?: and (?:white|blue|black|red|green))? (?:[A-Z][a-z]+ )+creature tokens(?: with [a-z]+(?:,? and [a-z]+|, [a-z]+)*)?`;
    if ((m = new RegExp(`^if you would create one or more tokens, you may instead create that many (${TOKEN}) or that many (${TOKEN})$`).exec(l.charAt(0).toLowerCase() + l.slice(1)))) return { kind: "tokenSubstitute", tokens: [m[1]!, m[2]!] };
  }
  // Worldwalker Helm : « If you would create one or more artifact tokens, instead create those tokens plus an additional Map token. » ;
  // Stridehangar Automaton : « If one or more artifact tokens would be created under your control, those tokens plus an additional 1/1 colorless Thopter
  // artifact creature token with flying are created instead. »
  if ((m = /^if (?:you would create one or more (artifact|[A-Z][a-z]+) tokens, instead create those tokens plus an additional (.+? token(?: with .+)?)|one or more (artifact|[A-Z][a-z]+) tokens would be created under your control, those tokens plus an additional (.+? token(?: with .+)?) are created instead)$/.exec(l.charAt(0).toLowerCase() + l.slice(1)))) {
    const of = m[1] ?? m[3]!;
    const text = (m[2] ?? m[4])!;
    const named = /^([A-Z][a-z]+) token$/.exec(text)?.[1];
    // Jetons prédéfinis (111.10, liste de `NAMED_TOKEN_RE`) ; un autre jeton se lit à la création (`parseToken`), sa forme est vérifiée ici.
    const known = (n: string) => /^(?:Treasure|Food|Clue|Blood|Vibranium|Gold|Powerstone|Map|Junk|Lander|Mutagen|Shard|Heartwood)$/.test(n);
    if ((of === "artifact" || known(of)) && (named ? known(named) : /^\d+\/\d+ .+ token(?: with .+)?$/.test(text))) return { kind: "tokenExtra", of, token: named ?? text, ...(named ? { named: true } : {}) };
  }
  // Chatterfang, Squirrel General : « If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead. »
  if ((m = /^if one or more tokens would be created under your control, those tokens plus that many (\d+\/\d+ (?:white|blue|black|red|green|colorless) [A-Z][a-z]+ creature tokens?(?: with .+)?) are created instead$/i.exec(l))) return { kind: "tokenExtra", of: "any", token: m[1]!.replace(/tokens\b/, "token"), perToken: true };
  if ((m = /^if one or more creature tokens would be created under your control, that many (.+ creature tokens?(?: with .+)?) are created instead$/i.exec(l))) return { kind: "tokenReplace", token: m[1]! };
  if (/^prevent all combat damage that would be dealt to and dealt by creatures you control$/i.test(l)) return { kind: "preventCombatCreatures" };
  if (/^if ~ would deal combat damage to a creature, prevent that damage and that creature's owner shuffles it into their library$/i.test(l)) return { kind: "preventDamage", combat: true, bySelf: true, toCreatures: true, shuffleTarget: true };
  if (/^prevent all combat damage that would be dealt to and dealt by ~$/i.test(l)) return { kind: "preventDamage", combat: true, toSelf: true, bySelf: true };
  if (/^prevent all combat damage that would be dealt to ~$/i.test(l)) return { kind: "preventDamage", combat: true, toSelf: true };
  if (/^prevent all damage that would be dealt to ~$/i.test(l)) return { kind: "preventDamage", toSelf: true };
  // Bloatfly Swarm : « If damage would be dealt to this creature while it has a +1/+1 counter on it, prevent that damage, remove that many +1/+1 counters
  // from it, then give each player a rad counter for each +1/+1 counter removed this way. » (615.5 : la suite suit les blessures prévenues.)
  if ((m = /^if damage would be dealt to ~ while (it has an? .+? counters? on it), prevent that damage, remove that many (\+1\/\+1|-1\/-1|[a-z]+) counters from (?:it|~)(?:, then give each player an? ([a-z]+) counter for each (?:\+1\/\+1|-1\/-1|[a-z]+) counter removed this way)?$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    if (when) {
      const then: Effect[] = [{ type: "counterSelf", kind: counterKey(m[2]!), count: -1, times: "event" }];
      if (m[3]) then.push({ type: "playerCounters", who: "all", kind: m[3].toLowerCase(), count: { q: { countersRemoved: true } } });
      return { kind: "preventDamage", toSelf: true, when, then };
    }
  }
  // Phantom Nantuko, Phantom Centaur : « If damage would be dealt to this creature, prevent that damage. Remove a +1/+1 counter from this creature. »
  if ((m = /^if damage would be dealt to ~, prevent that damage\. remove an? (\+1\/\+1|-1\/-1|[a-z]+) counter from ~$/i.exec(l))) return { kind: "preventDamage", toSelf: true, removeCounter: counterKey(m[1]!) };
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt to ~ by creatures$/i.exec(l))) {
    return { kind: "preventDamage", toSelf: true, fromCreatures: true, ...(m[1]?.startsWith("combat") ? { combat: true } : {}), ...(m[1]?.startsWith("noncombat") ? { noncombat: true } : {}) };
  }
  if ((m = /^prevent all noncombat damage that would be dealt to ~$/i.exec(l))) return { kind: "preventDamage", toSelf: true, noncombat: true };
  if ((m = /^prevent all (combat )?damage that would be dealt (to and dealt by|to|by) (?:enchanted|equipped) (?:creature|land|permanent|artifact)$/i.exec(l))) {
    return { kind: "preventDamageAttached", ...(m[2] !== "by" ? { to: true } : {}), ...(m[2] !== "to" ? { by: true } : {}), ...(m[1] ? { combat: true } : {}) };
  }
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt to (you and )?(other )?(.+? you control)$/i.exec(l)) && (m[2] || /^(?:creature|attacking|[A-Za-z]+ token|artifact|permanent|[A-Z])/.test(m[4]!))) {
    // Emmara Tandris : « creature tokens you control » (un jeton, pas une carte).
    const tokens = /^(.+?) tokens (you control)$/i.exec(m[4]!);
    const filter = tokens ? (parsePermanentFilter(`${tokens[1]!.replace(/^creature$/i, "creatures")} ${tokens[2]!}`) ? { ...parsePermanentFilter(`${tokens[1]!.replace(/^creature$/i, "creatures")} ${tokens[2]!}`)!, token: true } : null) : parsePermanentFilter(m[4]!);
    if (filter) {
      return { kind: "preventDamageGroup", filter, ...(m[2] ? { you: true } : {}), ...(m[3] ? { others: true } : {}), ...(m[1]?.startsWith("combat") ? { combat: true } : {}), ...(m[1]?.startsWith("noncombat") ? { noncombat: true } : {}) };
    }
  }
  if (/^combat damage that would be dealt by creatures you control can't be prevented$/i.test(l)) return { kind: "combatDamageUnpreventable" };
  if (/^you may have (?:~|this creature) assign (?:its|his|her) combat damage as though (?:it|he|she) weren't blocked$/i.test(l)) return { kind: "assignAsUnblocked" };
  if (/^enchanted creature's controller may have it assign its combat damage as though it weren't blocked$/i.test(l)) return { kind: "assignAsUnblocked", hote: true };
  // Proud Wildbonder : la permission que chacune de ces créatures aurait, dite pour toutes.
  if ((m = /^creatures (you control with [a-z ]+) have "you may have this creature assign its combat damage as though it weren't blocked\.?"$/i.exec(l))) {
    const filter = parsePermanentFilter(`creature ${m[1]!}`);
    if (filter) return { kind: "assignAsUnblocked", filter };
  }
  if ((m = /^(as long as ~ is attacking, )?for each (.+?), you may have that creature assign its combat damage as though it weren't blocked$/i.exec(l))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter?.types.includes("creature")) return { kind: "assignAsUnblocked", filter, ...(m[1] ? { siAttaque: true as const } : {}) };
  }
  if (/^damage that would be dealt by (?:~|this creature) can't be prevented$/i.test(l)) return { kind: "selfDamageUnpreventable" };
  if ((m = /^if an instant or sorcery source you control would deal damage to a permanent or player, it deals that much damage plus (\d+) to that permanent or player instead$/i.exec(l))) {
    return { kind: "spellDamageBonus", amount: parseInt(m[1]!, 10) };
  }
  if ((m = /^if a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals that much damage plus (\d+) instead$/i.exec(l))) {
    return { kind: "noncombatDamageBonus", amount: parseInt(m[1]!, 10) };
  }
  // 614.1a forme générale (après les formes particulières ci-dessus, pour ne pas changer leurs lectures) ; sans « this turn » (effet résolu).
  {
    const cond = RE_TANT_QUE_SI.exec(l) ?? /^(if .+ instead) as long as (.+)$/i.exec(l);
    const [body, condText] = cond ? (/^as long as/i.test(l) ? [cond[2]!, cond[1]!] : [cond[1]!, cond[2]!]) : [l, undefined];
    const dm = parseDamageModify(body);
    const when = condText ? parseStaticCondition(condText) : undefined;
    if (dm && !dm.turn && when !== null) return { kind: "damageModify", mod: dm.mod, ...(when ? { when } : {}) };
  }
  {
    const cond = /^as long as ([^,]+), (all .+ instead)$/i.exec(l);
    const body = cond ? cond[2]! : l;
    const rd = /^(?:all|if an instant or sorcery spell of the chosen color) .+ instead$/i.test(body) ? parseDamageRedirect(body, { filter: parsePermanentFilter, target: null }) : null;
    const when = cond ? parseStaticCondition(cond[1]!.replace(/^(?:~|this creature) is /i, "it is ")) : undefined;
    if (rd && !rd.turn && when !== null) return { kind: "damageRedirect", spec: rd.spec, ...(when ? { when } : {}) };
  }
  // 615 forme générale des préventions statiques, après les formes particulières ci-dessus (dont elle ne change pas la lecture).
  {
    const dp = parseDamagePrevent(l, { filter: parsePermanentFilter, count: parseCount });
    const when = dp?.whenText ? parseStaticCondition(dp.whenText) : undefined;
    const suite = dp ? preventionTail(dp.tail) : null;
    if (dp && suite && when !== null) return { kind: "damagePrevent", spec: dp.spec, ...(when ? { when } : {}), ...suite };
  }
  if (/^your devotion to each color and each combination of colors is increased by one$/i.test(l)) return { kind: "devotionBonus", amount: 1 };
  if ((m = /^as ~ enters, you get an emblem with "(.+?)\.?"$/i.exec(l))) {
    const inner = m[1]!.replace(/\.$/, "");
    if (parseStaticLine(inner)) return { kind: "enterEmblem", text: `${inner}.` };
  }
  // Sephiroth, Fabled SOLDIER : « Super Nova — As this creature transforms into Sephiroth, One-Winged Angel, you get an emblem with "…" ».
  if ((m = /^(?:super nova — )?as (?:~|this creature) transforms into ~, you get an emblem with "(.+?)\.?"$/i.exec(l))) {
    // Le texte de l'emblème est lu comme celui d'un permanent à sa création (`giveEmblem`) ; ici seulement une capacité déclenchée ou statique entre guillemets.
    const inner = m[1]!.replace(/\.$/, "");
    if (/^(?:when|whenever|at) /i.test(inner) || parseStaticLine(inner)) return { kind: "transformEmblem", text: `${inner}.` };
  }
  if ((m = /^you may cast spells from among cards in exile your opponents own with ([a-z]+) counters on them(, and you may spend mana from snow sources as though it were mana of any color to cast those spells)?$/i.exec(l))) return { kind: "castExiledCounter", counter: m[1]!.toLowerCase(), snowAnyColor: !!m[2] };
  if ((m = /^you may (play lands and )?cast (noncreature )?spells from among cards you exiled that have ([a-z]+) counters on them(, and you may spend mana as though it were mana of any color to cast those spells)?$/i.exec(l)))
    return { kind: "castExiledCounter", counter: m[3]!.toLowerCase(), snowAnyColor: false, exiledByYou: true, ...(m[1] ? { lands: true } : {}), ...(m[2] ? { nonCreature: true } : {}), ...(m[4] ? { anyColor: true } : {}) };
  if (/^during your turn, you may play cards exiled with ~\. if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost$/i.test(l)) return { kind: "playExiledLinked", anyColor: false, yourTurn: true, lifeForMv: true };
  // The Temporal Anchor, Theater of Horrors, Evendo Brushrazer : « During your turn[, if / as long as …], you may play [lands and cast spells from among] cards exiled with ~. »
  if ((m = /^during your turn, (?:(?:if|as long as) (.+?), )?you may play (?:lands and cast spells from among )?cards exiled with ~$/i.exec(l))) {
    const cond = m[1] ? parseStaticCondition(m[1]) : undefined;
    if (cond !== null) return { kind: "playExiledLinked", anyColor: false, yourTurn: true, ...(cond ? { cond } : {}) };
  }
  // Rona, Disciple of Gix : « You may cast spells from among cards exiled with ~. » ; Kheru Mind-Eater : « You may look at cards exiled with ~, and you may play lands and cast spells from among those cards. »
  if (/^you may cast spells from among cards exiled with ~$/i.test(l)) return { kind: "playExiledLinked", anyColor: false, castOnly: true };
  if (/^you may look at cards exiled with ~, and you may play lands and cast spells from among those cards$/i.test(l)) return { kind: "playExiledLinked", anyColor: false, faceDown: true };
  // Pick Up the Pace : « You may play cards exiled with ~ as long as you attacked this turn. »
  if ((m = /^you may play cards exiled with ((?:(?! (?:as long as|if|during|until) ).)+?) (?:as long as|if) ([^,]+)$/i.exec(l))) {
    const cond = parseStaticCondition(m[2]!);
    return cond ? { kind: "playExiledLinked", anyColor: false, cond } : null;
  }
  if ((m = /^you may play cards exiled with (?:~|(?:(?! (?:as long as|if|during|until|this turn) ).)+?)(, and you may spend mana as though it were mana of any color to cast those spells)?$/i.exec(l))) return { kind: "playExiledLinked", anyColor: !!m[1] };
  if ((m = /^as ~ transforms into ~, it becomes a copy of a creature card exiled with it, except (.+?)\. Put a number of (\+1\/\+1) counters on ~ equal to the number of creature cards exiled with it$/i.exec(l))) {
    const except = parseCopyExceptHook(m[1]!);
    if (except) return { kind: "transformCopyExiled", except, counters: m[2]! };
  }
  if ((m = /^when there are (\w+) or more (\w+) counters on ~, exile it$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isFinite(n)) return { kind: "exileAtCounters", counter: m[2]!.toLowerCase(), count: n };
  }
  if (/^you have shroud$/i.test(l)) return { kind: "playerShroud" };
  // Thrun, Breaker of Silence : « ~ can't be the target of nongreen spells your opponents control or abilities from nongreen sources your opponents control. »
  if ((m = /^~ can't be the target of non(white|blue|black|red|green) spells your opponents control or abilities from non\1 sources your opponents control$/i.exec(l))) return { kind: "targetOnlyByColor", color: ({ white: "W", blue: "U", black: "B", red: "R", green: "G" } as Record<string, string>)[m[1]!.toLowerCase()]! };
  if (/^spells and abilities your opponents control can't cause you to sacrifice permanents$/i.test(l)) return { kind: "noOpponentSacrifice" };
  if (/^cards in graveyards can't be the targets of spells or abilities$/i.test(l)) return { kind: "graveyardUntargetable" };
  if (/^if ~ would be put into a graveyard from anywhere, exile it instead$/i.test(l)) return { kind: "exileInsteadOfGraveyard" };
  {
    const gr = /^if /i.test(l) ? parseGraveyardReplace(l) : null;
    if (gr && !gr.turn) return { kind: "graveyardReplace", rep: gr.rep };
  }
  // Gaea's Herald, Root Sliver, Spellbreaker Behemoth, Cunning Nightbonder, Thryx, Spider-Punk.
  if (/^spells and abilities can't be countered$/i.test(l)) return { kind: "uncounterable", noncreature: false, all: true, capacites: true };
  if ((m = /^(.*?spells)(?: (you (?:control|cast)))?(?: with (power|mana value) (\d+) or greater| (with flash))?(?: (you (?:control|cast)))? can't be countered$/i.exec(l)) && !(m[2] && m[6]) && (m[5] || m[3] || (!m[2] && !m[6]))) {
    const classes = parseFlashClasses(m[1]!);
    if (classes && (classes.length > 0 || m[3] || m[5]) && (m[2] || m[6] || classes.length > 0)) {
      const n = m[4] ? parseInt(m[4], 10) : 0;
      return { kind: "uncounterable", noncreature: false, ...(m[2] || m[6] ? {} : { all: true }), ...(classes.length > 0 ? { classes } : {}), ...(m[3] ? (/power/i.test(m[3]) ? { forceMin: n } : { mvMin: n }) : {}), ...(m[5] ? { flash: true as const } : {}) };
    }
  }
  // Taigam : « Instant, sorcery, and Dragon spells you control can't be countered. »
  if ((m = /^instant, sorcery, and ([a-z]+) spells you control can't be countered$/i.exec(l))) return { kind: "uncounterable", noncreature: false, types: ["Instant", "Sorcery", m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()] };
  if (/^spells can't be countered$/i.test(l)) return { kind: "uncounterable", noncreature: false, all: true };
  // Destiny Spinner : « Creature and enchantment spells you control can't be countered. »
  if ((m = /^((?:artifact|creature|enchantment|instant|sorcery|planeswalker|battle)(?:(?:, | and | or |, and |, or )(?:artifact|creature|enchantment|instant|sorcery|planeswalker|battle))+) spells you control can't be countered$/i.exec(l))) {
    return { kind: "uncounterable", noncreature: false, types: m[1]!.split(/,? (?:and|or) |, /i).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) };
  }
  if ((m = /^(noncreature |creature |white |blue |black |red |green )?spells you control can't be countered$/i.exec(l))) {
    const color = /^(white|blue|black|red|green) $/i.test(m[1] ?? "") ? { W: "white", U: "blue", B: "black", R: "red", G: "green" } : null;
    const letter = color ? Object.entries(color).find(([, w]) => w === m![1]!.trim().toLowerCase())![0] : undefined;
    return { kind: "uncounterable", noncreature: /^noncreature/i.test(m[1] ?? ""), ...(/^creature/i.test(m[1] ?? "") ? { creature: true } : {}), ...(letter ? { color: letter } : {}) };
  }
  // Hithlain Rope : « This artifact can't be sacrificed. »
  if (/^(?:~|this artifact) can't be sacrificed$/i.test(l)) return { kind: "insacrifiable" };
  // Myth Unbound : la taxe de commandant diminue.
  if (/^your commander costs \{1\} less to cast for each time it's been cast from the command zone this game$/i.test(l)) return { kind: "commanderTaxLess" };
  // Final-Word Phantom : le flash pendant l'étape de fin de chaque adversaire.
  if (/^during each opponent's end step, you may cast spells as though they had flash$/i.test(l)) return { kind: "flashFor", types: [], finTourAdverse: true };
  // Valiant Changeling : réduction par type de créature, plafonnée.
  if ((m = /^(?:~|this spell) costs \{1\} less to cast for each creature type among creatures you control\. this effect can't reduce the amount of mana (?:~|this spell) costs by more than \{(\d+)\}$/i.exec(l))) {
    const per = parseCount("creature types among creatures you control");
    return per ? { kind: "selfCost", amount: 1, per, plafond: parseInt(m[1]!, 10) } : null;
  }
  // Righteous Authority : +1/+1 par carte de la main du contrôleur de la créature enchantée.
  if (/^enchanted creature gets \+1\/\+1 for each card in its controller's hand$/i.test(l)) return { kind: "attached", keywords: [], power: 1, toughness: 1, perCount: { kind: "chez", joueur: "controleurHote", de: { kind: "cards", zones: ["hand"], whose: "you", card: {} } } };
  // Ranar : le premier présage du tour est gratuit.
  if (/^the first card you foretell each turn costs \{0\} to foretell$/i.test(l)) return { kind: "foretellPremierGratuit" };
  // Omnath, Locus of the Void : +1/+1 par mana de la réserve.
  if (/^(?:~|this creature) gets \+1\/\+1 for each unspent mana you have$/i.test(l)) return { kind: "conditionalSelf", perCount: { kind: "manaFlottant" }, condition: { kind: "self", state: "onBattlefield" }, power: 1, toughness: 1, keywords: [] };
  if (/^you may activate abilities of creatures you control as though those creatures had haste$/i.test(l)) return { kind: "abilitiesAsHaste" };
  if (/^you may look at the top card of your library any time$/i.test(l)) return { kind: "lookTop" };
  if (/^play with the top card of your library revealed$/i.test(l)) return { kind: "topRevealed" };
  if ((m = /^each nonland card in your hand without foretell has foretell\. its foretell cost is equal to its mana cost reduced by \{(\d+)\}$/i.exec(l))) return { kind: "grantForetell", reduction: parseInt(m[1]!, 10) };
  if (/^you may play lands and cast spells from the top of your library\. if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost$/i.test(l)) {
    return { kind: "playFromTop", lands: true, lifeForMv: true };
  }
  if (/^you may cast creature spells of the chosen type from the top of your library$/i.test(l)) return { kind: "playFromTop", lands: false, chosenType: true };
  // One with the Multiverse, Future Sight : « You may play lands and cast spells from the top of your library » ; Verge Rangers : « As long as …, you may play lands … ».
  {
    const cond = /^as long as ([^,]+), (you may .+)$/i.exec(l);
    const when = cond ? parseStaticCondition(cond[1]!) : undefined;
    const body = cond ? cond[2]! : l;
    if (!cond || when) {
      const w = when ? { when } : {};
      if (/^you may play lands and cast spells from the top of your library$/i.test(body)) return { kind: "playFromTop", lands: true, ...w };
      if (/^you may play lands from the top of your library$/i.test(body)) return { kind: "playFromTop", lands: true, noSpells: true, ...w };
      if (/^you may cast spells from the top of your library$/i.test(body)) return { kind: "playFromTop", lands: false, ...w };
      const typed = /^you may cast ((?:artifact|creature|enchantment|instant|sorcery|planeswalker|noncreature|colorless)(?: and (?:artifact|creature|enchantment|instant|sorcery|planeswalker|colorless))?) spells(?: and (colorless) spells)? from the top of your library$/i.exec(body);
      if (typed) return { kind: "playFromTop", lands: false, spellTypes: [...typed[1]!.toLowerCase().split(" and "), ...(typed[2] ? ["colorless"] : [])], ...w };
      // Traveling Chocobo : « You may play lands and cast Bird spells from the top of your library. »
      const sub = /^you may (play lands and )?cast ([A-Z][a-z]+) spells from the top of your library$/.exec(body.charAt(0).toLowerCase() + body.slice(1));
      if (sub && isCreatureSubtype(sub[2]!)) return { kind: "playFromTop", lands: !!sub[1], spellSubtype: sub[2]!, ...w };
    }
  }
  const ainsi = lirePermissionAinsi(l);
  if (ainsi) return ainsi;
  // Primitive Etchings, Keranos, Inquisitor Eisenhorn : la révélation ; « Whenever you reveal … this way » est un déclencheur à part.
  if ((m = /^(you may )?reveal the first card you draw (each turn|on each of your turns)( as you draw it)?$/i.exec(l))) return { kind: "revelePremiere", ...(m[1] ? { facultatif: true } : {}), ...(/your turns/i.test(m[2]!) ? { tonTour: true } : {}) };
  // Assemble the Players : « Once each turn, you may cast a creature spell with power 2 or less from the top of your library. »
  if ((m = /^once (each turn|during each of your turns), you may cast an? creature spell with power (\d+) or less from the top of your library$/i.exec(l))) {
    return { kind: "playFromTop", lands: false, spellTypes: ["creature"], once: /your turns/i.test(m[1]!) ? "yourTurn" : "turn", maxPower: parseInt(m[2]!, 10) };
  }
  // The Fourth Doctor : « Once each turn, you may play a historic land or cast a historic spell from the top of your library. When you do, create a Food token. »
  // The Eighth Doctor : « Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If this permanent would leave the battlefield, exile it instead of putting it anywhere else." »
  if ((m = /^once (each turn|during each of your turns), you may play an? historic land or cast an? historic (permanent )?spell from (the top of your library|your graveyard)(?:\. (when you do, .+?|if you do, it gains "if (?:this permanent|~) would leave the battlefield, exile it instead of putting it anywhere else\.?"))?$/i.exec(l))) {
    const once = /your turns/i.test(m[1]!) ? ("yourTurn" as const) : ("turn");
    const rider = m[4];
    if (/top/i.test(m[3]!)) {
      if (m[2] || (rider && !/^when you do, /i.test(rider))) return null;
      const body = rider ? rider.replace(/^when you do, /i, "") : undefined;
      const text = body ? `${body.charAt(0).toUpperCase()}${body.slice(1)}.` : undefined;
      if (text) {
        const parsed = filterHooks.parseSpell?.(text);
        if (!parsed || parsed.unknown.length > 0 || parsed.effects.length === 0 || parsed.targets.length > 0) return null;
      }
      return { kind: "playFromTop", lands: true, historic: true, once, ...(text ? { whenYouDo: text } : {}) };
    }
    if (rider && /^when you do/i.test(rider)) return null;
    return { kind: "playFromGraveyard", historic: true, permanentOnly: !!m[2], once, exileIfLeaves: !!rider };
  }
  // Haakon, Stromgald Scourge : « As long as ~ is on the battlefield, you may cast Knight spells from your graveyard. » (sorts seulement, sans limite).
  if ((m = /^(?:as long as ~ is on the battlefield, )?you may cast ([A-Z][a-z]+) spells from your graveyard$/i.exec(l)) && isCreatureSubtype(m[1]!)) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: false, once: "always", exileIfLeaves: false, spellTypes: [], spellSubtype: m[1]! };
  }
  // Raul, Trouble Shooter : « Once during each of your turns, you may cast a spell from among cards in your graveyard that were milled this turn. »
  if (/^once during each of your turns, you may cast a spell from among cards in your graveyard that were milled this turn$/i.test(l)) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: false, once: "yourTurn", exileIfLeaves: false, milledThisTurn: true };
  }
  // Gisa and Geralf : « Once during each of your turns, you may cast a Zombie creature spell from your graveyard. »
  if ((m = /^once during each of your turns, you may cast an? (?:(?!artifact|creature|enchantment|planeswalker)([a-z]+) )?(artifact|creature|enchantment|planeswalker) spell from your graveyard$/i.exec(l))) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: false, once: "yourTurn", exileIfLeaves: false, spellTypes: [m[2]!.toLowerCase()], ...(m[1] ? { spellSubtype: m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() } : {}) };
  }
  // Kess, Dissident Mage : « Once during each of your turns, you may cast an instant or sorcery spell from your graveyard. If a spell cast this way would be put into your graveyard, exile it instead. » (614.1a : remplacement sur le sort lancé ainsi).
  if ((m = /^once during each of your turns, you may cast an? (instant or sorcery|instant|sorcery) spell from your graveyard(\. if a spell cast this way would be put into your graveyard, exile it instead)?$/i.exec(l))) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: false, once: "yourTurn", exileIfLeaves: false, spellTypes: m[1]!.toLowerCase().split(" or "), spellTypesAny: true, ...(m[2] ? { exileSpell: true } : {}) };
  }
  // Defiler of Faith : « As an additional cost to cast white permanent spells, you may pay 2 life. Those spells cost {W} less to cast if you paid life this way. This effect reduces only the amount of white mana you pay. »
  if ((m = /^as an additional cost to cast (white|blue|black|red|green) permanent spells, you may pay (\d+) life\. those spells cost \{([WUBRG])\} less to cast if you paid life this way\. this effect reduces only the amount of (white|blue|black|red|green) mana you pay$/i.exec(line.replace(/\.$/, "").trim())) && COLOR_WORDS[m[1]!.toLowerCase()] === m[3]!.toUpperCase() && m[1]!.toLowerCase() === m[4]!.toLowerCase()) {
    return { kind: "optionalLifeCost", color: m[3]!.toUpperCase(), life: parseInt(m[2]!, 10) };
  }
  // Chorus of the Conclave.
  if (/^as an additional cost to cast creature spells, you may pay any amount of mana\. if you do, that creature enters with that many additional \+1\/\+1 counters on it$/i.test(l)) return { kind: "manaEnPlusCreature" };
  // Lurrus of the Dream-Den : « Once during each of your turns, you may cast a permanent spell with mana value 2 or less from your graveyard. »
  if ((m = /^once during each of your turns, you may cast a permanent spell with mana value (\d+) or less from your graveyard$/i.exec(l))) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: true, once: "yourTurn", exileIfLeaves: false, maxManaValue: parseInt(m[1]!, 10) };
  }
  // Serra Paragon : « Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life." »
  if ((m = /^once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value (\d+) or less from your graveyard(?:\. if you do, it gains "(.+?)\.?")?$/i.exec(l))) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: true, once: "yourTurn", exileIfLeaves: false, maxManaValue: parseInt(m[1]!, 10), orLand: true, ...(m[2] ? { gift: m[2].endsWith(".") ? m[2] : `${m[2]}.` } : {}) };
  }
  // Muldrotha : « During each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard. »
  if (/^during each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard$/i.test(l)) {
    return { kind: "playFromGraveyard", historic: false, permanentOnly: true, once: "yourTurn", exileIfLeaves: false, perType: true };
  }
  // Susan Foreman : « If you would planeswalk, instead look at the top two cards of your planar deck, put one on the bottom of your planar deck and the other on top, then planeswalk. »
  if ((m = /^if you would planeswalk, instead look at the top (two|three) cards of your planar deck, put one on the bottom of your planar deck and the other on top, then planeswalk$/i.exec(l)) && m[1]!.toLowerCase() === "two") return { kind: "planeswalkLook", count: 2 };
  // Sakashima (permanents), Cadric (tokens), Council of Reeds (creatures).
  // Sliver Gravemother : « The "legend rule" doesn't apply to Slivers you control. »
  if ((m = /^[Tt]he "legend rule" doesn't apply to ([A-Z][a-z]+)s you control$/.exec(l)) && !/^(?:Permanent|Token|Creature)$/.test(m[1]!)) return { kind: "noLegendRule", tokensOnly: false, subtype: m[1]! };
  if ((m = /^each ([A-Z][a-z]+) creature card in your graveyard has encore \{X\}, where X is its mana value$/i.exec(l))) return { kind: "graveyardEncore", subtype: m[1]! };
  if ((m = /^the "legend rule" doesn't apply to (permanents|tokens|creatures|creature tokens) you control$/i.exec(l))) {
    const what = m[1]!.toLowerCase();
    return { kind: "noLegendRule", tokensOnly: what.endsWith("tokens"), ...(what.startsWith("creature") ? { creaturesOnly: true } : {}) };
  }
  if (/^triggered abilities you control can't cause you to sacrifice or exile creature tokens you control$/i.test(l)) return { kind: "triggersSpareTokens" };
  // Protean Raider : « Raid — If you attacked this turn, you may have ~ enter as a copy of … » (condition sur le choix) ; Superior Spider-Man : « Mind Swap — You may have ~ enter as … » (mot de capacité).
  let lc = l.replace(/^[A-Z][A-Za-z' ]*[a-z] — (?=you may have )/i, "");
  let whenCopy: StaticCondition | undefined;
  const raidCopie = /^(?:raid — )?if (you attacked this turn), (you may have .+)$/i.exec(l);
  if (raidCopie && (whenCopy = parseStaticCondition(raidCopie[1]!) ?? undefined)) lc = raidCopie[2]!;
  // Undercover Operative : « except it enters with a shield counter on it if you control that creature » ; Dominion Saboteur : « If you do, it enters with additional counters on it equal to the same number
  // and kinds of counters the copied permanent has on it » ; Hulking Metamorph : « its power and toughness are equal to this creature's power and toughness » (les siennes, imprimées).
  const copieExtra: { embaume?: true; shieldIfControl?: true; copyCounters?: true; ptDeSoi?: true; gelerCopie?: true } = {};
  if (/^you may have .+ enter as a copy of /i.test(lc)) {
    lc = lc
      .replace(/, except if (?:~|this creature) was embalmed, the token has no mana cost, it's white, and it's a zombie in addition to its other types$/i, () => ((copieExtra.embaume = true), ""))
      .replace(/, except it enters with a shield counter on it if you control that creature$/i, () => ((copieExtra.shieldIfControl = true), ""))
      .replace(/\. if you do, it enters with additional counters on it equal to the same number and kinds of counters the copied permanent has on it$/i, () => ((copieExtra.copyCounters = true), ""))
      .replace(/\. when you do, tap the copied creature and it doesn't untap during its controller's untap step for as long as you control (?:~|this creature)$/i, () => ((copieExtra.gelerCopie = true), ""))
      .replace(/,? and its power and toughness are equal to (?:this creature's|~'s) power and toughness$/i, () => ((copieExtra.ptDeSoi = true), ""));
  }
  const extraCopie = Object.keys(copieExtra).length > 0 ? { extra: copieExtra } : {};
  if ((m = /^you may have (?:~|[A-Z][\w-]*) enter as a copy of (any creature on the battlefield|another creature you control|a creature you control|a creature an opponent controls)(, except it has (?:~|[A-Z][\w-]*)'s other abilities|, except it's a vehicle artifact with crew (\d+) and it loses all other card types)?$/i.exec(lc))) {
    return {
      kind: "enterAsCopy",
      yours: /you control/i.test(m[1]!),
      keepOthers: !!m[2] && !m[3],
      ...(/opponent/i.test(m[1]!) ? { opponents: true } : {}),
      ...(m[3] ? { vehicleCrew: parseInt(m[3], 10) } : {}),
      ...(whenCopy ? { when: whenCopy } : {}),
      ...extraCopie,
    };
  }
  // Cursed Mirror : « As this artifact enters, you may have it become a copy of any creature on the battlefield until end of turn, except it has haste. » (614.1c)
  if ((m = /^as ~ enters, you may have it become a copy of any creature on the battlefield until end of turn(?:, except (.+))?$/i.exec(l))) {
    const except = m[1] ? parseCopyExceptHook(m[1]) : undefined;
    if (except !== null) {
      // La célérité fait partie des valeurs copiables (707.9b) : écrite dans les données de la copie.
      const ex = except?.haste ? { ...except, haste: undefined, keywords: [...(except.keywords ?? []), "haste"] } : except;
      return { kind: "enterAsCopy", yours: false, keepOthers: false, untilEndOfTurn: true, ...(ex ? { except: ex } : {}) };
    }
  }
  if ((m = /^(nontoken )?creatures you control enter as a copy of (~|this creature|enchanted creature)$/i.exec(l))) {
    return { kind: "othersEnterAsCopy", of: /enchanted/i.test(m[2]!) ? "enchanted" : "self", nontoken: !!m[1] };
  }
  // The Mimeoplasm : « As ~ enters, you may exile two creature cards from graveyards. If you do, it enters as a copy of one of those cards with a number of
  // additional +1/+1 counters on it equal to the power of the other card. » (614.1c : remplacement d'arrivée, l'exil en fait partie).
  if (/^as ~ enters, you may exile two creature cards from graveyards\. if you do, it enters as a copy of one of those cards with a number of additional \+1\/\+1 counters on it equal to the power of the other card$/i.test(l)) {
    return { kind: "enterAsCopy", yours: false, keepOthers: false, graveyardPair: true };
  }
  // The Master, Formed Anew : « You may have The Master enter as a copy of a creature card in exile with a takeover counter on it. »
  if ((m = /^you may have (?:~|[A-Z][\w-]*(?: [A-Z][\w-]*)*) enter as a copy of a creature card in exile with an? ([a-z]+) counter on it$/.exec(l.charAt(0).toLowerCase() + l.slice(1)))) {
    return { kind: "enterAsCopy", yours: false, keepOthers: false, exileCounter: m[1]! };
  }
  // Body Double, Echoing Deeps, Activated Sleeper : « … as a copy of any creature card in a graveyard [that was put there from the battlefield this turn][, except …] ».
  if ((m = /^you may have (?:~|[A-Z][\w-]*) enter( tapped)? as a copy of an?y? (creature|land|artifact|enchantment) card in (a|your) graveyard( that was put there from the battlefield this turn)?(?:, except (.+?))?(\. when you do, exile that card)?$/i.exec(lc))) {
    const except = m[5] ? parseCopyExceptHook(m[5]) : undefined;
    if (except !== null) {
      const type = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
      return { kind: "enterAsCopy", yours: false, keepOthers: false, cimetiere: { type, ...(/^your$/i.test(m[3]!) ? { own: true as const } : {}), ...(m[4] ? { mortCeTour: true as const } : {}) }, ...(except ? { except } : {}), ...(m[1] ? { tapped: true } : {}), ...(m[6] ? { exileCopied: true as const } : {}), ...(whenCopy ? { when: whenCopy } : {}), ...extraCopie };
    }
  }
  // Phyrexian Metamorph, Copy Artifact, Vesuva, Mercurial Pretender : toute autre copie à l'arrivée (un filtre de permanent, des exceptions).
  if ((m = /^you may have (?:~|[A-Z][\w-]*) enter( tapped)? as a copy of (any|another|an?) (.+?) (on the battlefield|you control|an opponent controls|that entered this turn)( with (?:(?:power|toughness|mana value) \d+ or (?:less|greater)|mana value less than or equal to the amount of mana spent to cast (?:~|this creature)))?(?:, except (.+))?$/i.exec(lc))) {
    // Mockingbird : « with mana value less than or equal to the amount of mana spent to cast this creature » (seuil lu sur la carte qui arrive, 0 si elle n'a pas été lancée).
    const base = /^equipment$/i.test(m[3]!) ? { types: ["artifact"], notTypes: [], subtype: "Equipment" } : parsePermanentFilter(`${m[3]!}${/entered/.test(m[4]!) ? ` ${m[4]!}` : ""}${m[5] ?? ""}`);
    const except = m[6] ? parseCopyExceptHook(m[6]) : undefined;
    // Moritte of the Frost : « a permanent you control » (tout permanent : pas de type exigé).
    // Clever Impersonator : « any nonland permanent » (aucun type exigé, un type exclu).
    if (base && (base.types.length > 0 || (base.notTypes?.length ?? 0) > 0 || /^permanent$/i.test(m[3]!)) && except !== null) {
      const yours = /you control/i.test(m[4]!);
      const opponents = /opponent/i.test(m[4]!);
      return {
        kind: "enterAsCopy",
        yours,
        keepOthers: false,
        ...(opponents ? { opponents: true } : {}),
        filter: { ...base, ...(yours ? { controller: "you" as const } : opponents ? { controller: "opponent" as const } : {}) },
        ...(except ? { except } : {}),
        ...(m[1] ? { tapped: true } : {}),
        ...(whenCopy ? { when: whenCopy } : {}),
        ...extraCopie,
      };
    }
  }
  if (/^skip your draw step$/i.test(l)) return { kind: "skipDraw" };
  // Stasis, Eon Hub, Gibbering Descent : une étape sautée à chaque tour (500.11).
  if ((m = /^(?:(players) skip their (untap|upkeep) steps|skip your (untap|upkeep) step(?: if (.+))?)$/i.exec(l))) {
    const when = m[4] ? parseStaticCondition(m[4]) : null;
    if (!m[4] || when) return { kind: "sauteEtape", etape: (m[2] ?? m[3])!.toLowerCase() as "untap" | "upkeep", ...(m[1] ? { tous: true } : {}), ...(when ? { when } : {}) };
  }
  if (/^creatures you control can't attack$/i.test(l)) return { kind: "creaturesCantAttack" };
  if ((m = /^no more than (one|two|three|four|five) creatures? can attack you each combat$/i.exec(l))) return { kind: "maxAttacksYou", count: NUMBER_WORDS[m[1]!.toLowerCase()] ?? 1 };
  if (/^you may choose not to untap ~ during your untap step$/i.test(l)) return { kind: "mayStayTapped" };
  if (/^you may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once$/i.test(l)) return { kind: "loyaltyTwice" };
  if ((m = /^planeswalkers' loyalty abilities you activate cost an additional \[\+(\d+)\] to activate$/i.exec(l))) return { kind: "loyaltyExtraCost", amount: parseInt(m[1]!, 10) };
  if (/^as long as ~ entered this turn, you may activate (?:her|his|its|their) loyalty abilities any time you could cast an instant$/i.test(l)) return { kind: "loyaltyAtInstant", ifEntered: true };
  if (/^you may activate loyalty abilities of planeswalkers you control on any player's turn any time you could cast an instant$/i.test(l)) return { kind: "loyaltyAtInstant", all: true };
  // Teferi, Master of Time : « You may activate loyalty abilities of Teferi on any player's turn any time you could cast an instant. »
  if (/^you may activate loyalty abilities of ~ on any player's turn any time you could cast an instant$/i.test(l)) return { kind: "loyaltyAtInstant", self: true };
  if (/^as (?:~|this equipment) becomes attached to a creature, choose a creature card name and a creature type$/i.test(l)) return { kind: "chooseNameTypeOnAttach" };
  if (/^as (?:~|this equipment) becomes attached to a creature, choose a colou?r$/i.test(l)) return { kind: "chooseColorOnAttach" };
  if (/^auras attached to permanents you control have umbra armor$/i.test(l)) return { kind: "umbraAuras" };
  if ((m = /^equipped creature has ward (\{[^}]+\}), it can't be blocked, and its name and creature type are the last chosen name and creature type$/i.exec(l))) {
    return { kind: "attached", keywords: ["can't be blocked"], power: 0, toughness: 0, grantText: [`Ward ${m[1]!}`], chosenNameType: true };
  }
  if (/^~ has all loyalty abilities of all other planeswalkers on the battlefield$/i.test(l)) return { kind: "imprintAbilities", loyaltyOfOthers: true };
  if ((m = /^~ has all activated and triggered abilities of the exiled card( and gets \+x\/\+x, where x is the exiled card's mana value)?$/i.exec(l))) return { kind: "imprintAbilities", ...(m[1] ? { ptMv: true } : {}) };
  if ((m = /^no more than one creature can (attack|block) each combat$/i.exec(l))) return { kind: "maxOne", attack: m[1]!.toLowerCase() === "attack" };
  // Deep-Sea Terror : « ~ can't attack unless there are seven or more cards in your graveyard ».
  if ((m = /^~ can't (attack|block)(?: or (attack|block))?(?: unless (?:you control (\w+) or more (.+)|there are (\w+) or more (.+? in your graveyard)))?$/i.exec(l))) {
    const what = [m[1]!, m[2] ?? ""].map((w) => w.toLowerCase());
    const out: StaticAbility = { kind: "restriction", ...(what.includes("attack") ? { attack: true } : {}), ...(what.includes("block") ? { block: true } : {}) };
    if (!m[3] && !m[5]) return out;
    const word = (m[3] ?? m[5])!;
    const min = NUMBER_WORDS[word.toLowerCase()] ?? parseInt(word, 10);
    const count = parseCount(m[3] ? `${m[4]!} you control` : m[6]!);
    return count && Number.isInteger(min) ? { ...out, unless: { count, min } } : null;
  }
  // Yuan Shao, Challenger Troll : « Each creature you control (with power 4 or greater) can't be blocked by more than one creature. »
  if ((m = /^(?:each )?(creatures? you control(?: with .+)?) can't be blocked by more than (one|two|three) creatures?$/i.exec(l))) {
    const subject = parsePermanentSubject(m[1]!.replace(/^creature /i, "creatures "));
    if (subject) return { kind: "maxBlockers", n: NUMBER_WORDS[m[2]!.toLowerCase()]!, subject };
  }
  // Steelclad Serpent, Veteran Brawlers, Relic Golem : « ~ can't attack unless you control another artifact », « ~ can't block if you control an untapped land ».
  if ((m = /^~ can't (attack|block)(?: or (attack|block))? (unless|if) (.+)$/i.exec(l)) && !/\b(?:defending|attacking) player\b/i.test(m[4]!)) {
    const cond = parseStaticCondition(m[4]!);
    if (cond) {
      const what = [m[1]!, m[2] ?? ""].map((w) => w.toLowerCase());
      return { kind: "restriction", ...(what.includes("attack") ? { attack: true } : {}), ...(what.includes("block") ? { block: true } : {}), ...(m[3]!.toLowerCase() === "unless" ? { unlessCond: cond } : { ifCond: cond }) };
    }
  }
  // Mogg Toady : « ~ can't attack unless you control more creatures than defending player » (comparé au joueur attaqué ; au blocage, à l'attaquant).
  if ((m = /^~ can't (attack|block) unless you control more creatures than (?:defending|attacking) player$/i.exec(l))) {
    return { kind: "restriction", [m[1]!.toLowerCase()]: true, unlessMoreCreatures: true } as StaticAbility;
  }
  // Scarred Puma : « ~ can't attack unless a black or green creature also attacks ».
  if ((m = /^~ can't attack unless an? (.+) also attacks$/i.exec(l))) {
    const avec = parseSujetsCombat(m[1]!.replace(/creature\b/i, "creatures").replace(/^(\w+) or (\w+) (creatures)$/i, "$1 $3 and $2 $3"));
    if (avec) return { kind: "attackAlone", avec };
  }
  // Loyal Pegasus : « ~ can't attack or block alone. »
  if ((m = /^~ can't (attack|block)(?: or (attack|block))? alone$/i.exec(l))) {
    const what = [m[1]!, m[2] ?? ""].map((w) => w.toLowerCase());
    if (what.includes("attack")) return { kind: "attackAlone", ...(what.includes("block") ? { block: true } : {}) };
    return { kind: "blockAlone" };
  }
  // Goblin Mutant, Cyclops Tyrant, Spitfire Handler : « ~ can't block creatures with power 4 or greater / with power greater than this creature's power ».
  // Gibbering Hyenas, Hinterland Drake, Orcish Veteran : « ~ can't block black creatures / artifact creatures / white creatures with power 2 or greater ».
  if ((m = /^~ can't block ((?!creatures with )[a-z]+ creatures(?: with .+)?)$/i.exec(l))) {
    const match = parseBlockerMatch(m[1]!);
    if (match) return { kind: "cantBlockMatch", match };
  }
  if ((m = /^~ can't block creatures with power (?:(\d+) or (greater|less)|greater than (?:this creature's|~'s) power)$/i.exec(l))) {
    return { kind: "cantBlockMatch", power: m[1] ? { cmp: m[2]!.toLowerCase() === "greater" ? "ge" : "le", n: parseInt(m[1], 10) } : { cmp: "gtSelf", n: 0 } };
  }
  // Hunted Ghoul, Kargan Intimidator : « ~ can't block Humans », « Cowards can't block Warriors ».
  if ((m = /^(~|[A-Z][a-z]+s) can't block ([A-Z][a-z]+s)$/.exec(l))) {
    const match = parseBlockerMatch(m[2]!);
    const subject = m[1] === "~" ? undefined : parsePermanentGroup(m[1]!, "all");
    if (match && (m[1] === "~" || subject)) return { kind: "cantBlockMatch", match, ...(subject ? { subject } : {}) };
  }
  // Bouncing Beebles, Scrapdiver Serpent : « ~ can't be blocked as long as defending player controls an artifact » ; Dream Prowler : « … as long as it's attacking alone ».
  if ((m = /^~ can't be blocked (?:as long as|if) (.+)$/i.exec(l))) {
    // Ayesha Tanaka : « … defending player controls three or more artifacts ».
    const defN = /^defending player controls (two|three|four|five) or more (.+)$/i.exec(m[1]!);
    const parN = defN ? parsePermanentGroup(defN[2]!, "all") : null;
    if (defN) return parN ? { kind: "cantBeBlocked", defenderControls: parN, defenderMin: NUMBER_WORDS[defN[1]!.toLowerCase()]! } : null;
    if (/^defending player controls the most creatures or is tied for the most$/i.test(m[1]!)) return { kind: "cantBeBlocked", defenderMostCreatures: true };
    const def = /^defending player controls an? (.+)$/i.exec(m[1]!);
    const defCounter = /^defending player has an? (rad|poison|experience|energy) counter$/i.exec(m[1]!);
    if (defCounter) return { kind: "cantBeBlocked", defenderCounter: defCounter[1]!.toLowerCase() };
    if (def) {
      const filter = parsePermanentGroup(def[1]!, "all");
      if (filter) return { kind: "cantBeBlocked", defenderControls: filter };
    } else {
      const cond = parseStaticCondition(m[1]!);
      if (cond) return { kind: "cantBeBlocked", when: cond };
    }
  }
  // Graxiplon : « ~ can't be blocked unless defending player controls three or more creatures that share a creature type ».
  if ((m = /^~ can't be blocked unless defending player controls (two|three|four|five) or more creatures that share a creature type$/i.exec(l))) return { kind: "cantBeBlocked", unlessDefenderShares: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  // Tromokratis : « ~ can't be blocked unless all creatures defending player controls block it ».
  if (/^~ can't be blocked unless all creatures defending player controls block it$/i.test(l)) return { kind: "minBlockers", n: 1, toutes: true };
  // Tanglewalker : « Each creature you control can't be blocked as long as defending player controls an artifact land ».
  if ((m = /^((?:each|all) .+?|.*?creatures you control) can't be blocked as long as defending player controls an? (.+)$/i.exec(l))) {
    const filters = parseSujetsCombat(m[1]!.replace(/^each creature you control$/i, "creatures you control"));
    const defenderControls = parsePermanentGroup(m[2]!, "all");
    if (filters && defenderControls) return { kind: "groupRestriction", filters, keywords: [CANT_BE_BLOCKED], defenderControls };
  }
  // Tadeas, Tromokratis : « ~ has hexproof unless it's attacking » = tant qu'il n'attaque pas.
  if ((m = /^~ (has [a-z, ]+|gets [+-]\d+\/[+-]\d+(?: and has [a-z, ]+)?) unless ([^,]+)$/i.exec(l))) {
    const cond = parseStaticCondition(m[2]!);
    const gr = grant(m[1]!, false, true);
    if (cond && gr && !gr.perCount && !gr.addTypes && !("loseAll" in gr)) return { kind: "conditionalSelf", condition: { kind: "not", cond }, power: gr.power, toughness: gr.toughness, keywords: gr.keywords };
  }
  // Futurist Operative : « As long as ~ is tapped, it's a Human Citizen with base power and toughness 1/1 and can't be blocked » (205.1a : les types de créature sont remplacés).
  if ((m = /^as long as (~ is [^,]+), it's an? ((?:[A-Z][a-z]+ ?)+)with base power and toughness (\d+)\/(\d+)(?: and (has [a-z ]+|can't be blocked))?$/.exec(l.replace(/^As/, "as")))) {
    const cond = parseStaticCondition(m[1]!) ?? parseStaticCondition(m[1]!.replace(/^~ is/, "it's"));
    const gr = m[5] ? (/^can't/.test(m[5]) ? { keywords: [CANT_BE_BLOCKED] } : grant(m[5], false, true)) : { keywords: [] as string[] };
    if (cond && gr) return { kind: "conditionalSelf", condition: cond, power: 0, toughness: 0, keywords: gr.keywords, basePT: { power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) }, setTypes: { types: ["Creature"], subtypes: m[2]!.trim().split(/\s+/) } };
  }
  // Steel of the Godhead : « As long as enchanted creature is white, it gets +1/+1 and has lifelink » = « Enchanted creature gets … as long as it's white ».
  if ((m = /^as long as (enchanted|equipped) creature is (white|blue|black|red|green), it (.+)$/i.exec(l))) {
    const st = parseStaticLine(`${capitalize(m[1]!)} creature ${m[3]!} as long as it's ${m[2]!}`, opts);
    if (st) return st;
  }
  // Arctic Foxes : « ~ can't be blocked by creatures with power 2 or greater as long as defending player controls a snow land ».
  if ((m = /^(~ can't be blocked by .+?) as long as defending player controls an? (.+)$/i.exec(l))) {
    const base = parseStaticLine(m[1]!);
    const filter = parsePermanentGroup(m[2]!, "all");
    if (base?.kind === "cantBeBlocked" && filter) return { ...base, defenderControls: filter };
  }
  // Reckless Cohort : « ~ attacks each combat if able unless you control another Ally » (508.1d).
  if ((m = /^~ attacks each combat if able unless (.+)$/i.exec(l))) {
    const cond = parseStaticCondition(m[1]!);
    if (cond) return { kind: "conditionalSelf", condition: { kind: "not", cond }, power: 0, toughness: 0, keywords: [ATTACKS_EACH_COMBAT] };
  }
  // Stone-Tongue Basilisk, Frodo Baggins : « As long as …, all creatures able to block ~ do so / it must be blocked if able » (509.1c).
  if ((m = /^as long as ([^,]+), (all creatures able to block (?:~|it|(enchanted creature)) do so|(?:~|it) must be blocked if able)$/i.exec(l))) {
    const cond = parseStaticCondition(m[1]!);
    const keywords = [/^all/i.test(m[2]!) ? ALL_MUST_BLOCK : MUST_BE_BLOCKED];
    if (cond) return m[3] ? { kind: "attached", keywords, power: 0, toughness: 0, ifHost: { cond } } : { kind: "conditionalSelf", condition: cond, power: 0, toughness: 0, keywords };
  }
  // Kardur, Doomscourge : « Creatures your opponents control attack each combat if able and attack a player other than you if able. » (comme provoquées, 701.15).
  if ((m = /^(.+?) attacks? each combat if able and attacks? a player other than you if able$/i.exec(l))) {
    const filter = /^(?:all creatures|each creature)$/i.test(m[1]!) ? ({ types: ["creature"], whose: "all" } as PermFilter) : parsePermanentSubject(m[1]!);
    if (filter && filter.types.includes("creature")) return { kind: "groupDuty", duty: ATTACKS_EACH_COMBAT, filter, goad: true };
  }
  // Grand Melee, Warmonger Hellkite, Angler Turtle : « All creatures attack each combat if able. », « Creatures your opponents control attack each combat if able. »
  if ((m = /^(.+?) (attack|block) each combat if able$/i.exec(l)) && !/^(?:~|it|this|enchanted|equipped)\b/i.test(m[1]!)) {
    const filter = /^all creatures$/i.test(m[1]!) ? ({ types: ["creature"], whose: "all" } as PermFilter) : (parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`${m[1]!} on the battlefield`));
    if (filter && (filter.types.includes("creature") || (filter.subtype && isCreatureSubtype(filter.subtype)))) return { kind: "groupDuty", duty: m[2]!.toLowerCase() === "attack" ? ATTACKS_EACH_COMBAT : BLOCKS_EACH_COMBAT, filter };
  }
  // Moat, Evil Eye of Orms-by-Gore : « Creatures without flying can't attack. », « Non-Eye creatures you control can't attack. »
  if ((m = /^((?:non-?[A-Za-z]+ )?creatures(?: you control)?(?: without (?:flying|reach|defender|haste))?) can't attack$/i.exec(l)) && !/^creatures you control$/i.test(m[1]!)) {
    const filter = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`all ${m[1]!}`);
    if (filter && filter.types.includes("creature")) return { kind: "groupCantAttack", filter };
  }
  const groupe = parseRestrictionDeGroupe(l);
  if (groupe) return groupe;
  // Ant-Man : « can't be blocked by creatures with greater power » (plus de force que la créature elle-même).
  if (/^~ can't be blocked by creatures with greater power$/i.test(l)) return { kind: "cantBeBlocked", by: { stat: "power", cmp: "gtSelf" } };
  if (/^creatures with power less than (?:this creature's|~'s) power can't block (?:it|~)$/i.test(l)) return { kind: "cantBeBlocked", by: { stat: "power", cmp: "ltSelf" } };
  if ((m = /^~ can't be blocked by more than (one|two|three) creatures?$/i.exec(l))) return { kind: "maxBlockers", n: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  if ((m = /^~ can't be blocked except by (\w+) or more creatures$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "minBlockers", n };
  }
  if ((m = /^~ can't be blocked (by|except by) (.+)$/i.exec(l)) && !/^(?:creatures with )?(?:power|toughness) \d/i.test(m[2]!)) {
    const match = parseBlockerMatch(m[2]!);
    if (match) return { kind: "cantBeBlocked", by: { match, ...(/^except/i.test(m[1]!) ? { except: true } : {}) } };
  }
  if ((m = /^~ can block only (.+)$/i.exec(l))) {
    const match = parseBlockerMatch(m[1]!);
    if (match) return { kind: "blocksOnly", match };
  }
  if (/^~ can't attack alone$/i.test(l)) return { kind: "attackAlone" };
  if ((m = /^~ can't attack alone unless (.+)$/i.exec(l))) {
    const unlessCond = parseStaticCondition(m[1]!.replace(/^(?:s?he) (has .+ on )(?:him|her)$/i, "it $1it"));
    if (unlessCond) return { kind: "attackAlone", unlessCond };
  }
  if (/^~ can only attack alone$/i.test(l)) return { kind: "onlyAttackAlone" };
  // Chained Throatseeker, Crown-Hunter Hireling, Vantress Gargoyle : l'état du joueur défenseur.
  if ((m = /^~ can't attack unless defending player (is poisoned|is the monarch|has (\w+) or more cards in their graveyard)$/i.exec(l))) {
    if (/poisoned/i.test(m[1]!)) return { kind: "attackDefenderState", state: "poisoned" };
    if (/monarch/i.test(m[1]!)) return { kind: "attackDefenderState", state: "monarch" };
    const n = NUMBER_WORDS[m[2]!.toLowerCase()] ?? parseInt(m[2]!, 10);
    if (Number.isInteger(n)) return { kind: "attackDefenderState", state: "graveyard", min: n };
  }
  // Lurking Green Dragon : « … unless defending player controls a creature with flying » (le sujet « creatures with flying » vaut pour tous les joueurs).
  if ((m = /^~ can't attack (unless|if) defending player controls an? ([a-z]+) with ([a-z ]+)$/i.exec(l))) {
    const f = parsePermanentSubject(`${m[2]!}s you control with ${m[3]!}`);
    if (f && f.withKeyword) return { kind: "attackDefender", filter: { ...f, whose: "all" }, unless: m[1]!.toLowerCase() === "unless" };
  }
  // Godhunter Octopus : « … controls an enchantment or an enchanted permanent ».
  if ((m = /^~ can't attack unless defending player controls an? ([a-z ]+) or an? ([a-z ]+)$/i.exec(l))) {
    const a = parsePermanentGroup(m[1]!, "all");
    const b = /^enchanted permanent$/i.test(m[2]!) ? { types: [], whose: "all" as const, enchanted: true } : parsePermanentGroup(m[2]!, "all");
    if (a && b) return { kind: "attackDefender", filter: a, ou: b, unless: true };
  }
  if ((m = /^~ can't attack (unless|if) defending player controls an? (.+)$/i.exec(l))) {
    const filter = parsePermanentGroup(m[2]!, "all");
    if (filter) return { kind: "attackDefender", filter, unless: m[1]!.toLowerCase() === "unless" };
  }
  if ((m = /^~ can't be blocked(?: by creatures with (power|toughness) (\d+) or (less|greater))?$/i.exec(l))) {
    return m[1] ? { kind: "cantBeBlocked", by: { stat: m[1].toLowerCase() as "power" | "toughness", cmp: m[3]!.toLowerCase() === "less" ? "le" : "ge", n: parseInt(m[2]!, 10) } } : { kind: "cantBeBlocked" };
  }
  if (/^creatures with power less than (?:this creature's|~'s) power can't block creatures you control$/i.test(l)) return { kind: "cantBlockYoursWeaker" };
  if (/^(?:~|this creature) can't attack a player it has already attacked this turn$/i.test(l)) return { kind: "cantAttackAgain" };
  if ((m = /^creatures named ([A-Z][\w' ,-]+) can't attack you or planeswalkers you control$/.exec(l.replace(/^Creatures/, "creatures")))) return { kind: "cantAttackYouNamed", name: m[1]! };
  if ((m = /^creatures with (flying|trample|menace|haste|deathtouch|reach) can't attack you or planeswalkers you control$/i.exec(l))) return { kind: "cantAttackYouWith", keyword: m[1]!.toLowerCase() };
  // Varchild : « Survivors your opponents control can't attack you or planeswalkers you control » (on n'attaque de toute façon pas son coéquipier ni soi-même).
  if ((m = /^([a-z]+s) your opponents control can't attack you or planeswalkers you control$/i.exec(l))) {
    const filter = parsePermanentSubject(`${m[1]!} your opponents control`);
    return filter?.subtype ? { kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY, filter: { types: filter.types, subtype: filter.subtype, whose: "all" }, planeswalkers: true } : null;
  }
  // Bow to My Command : le joueur choisi en mettant la machination en marche (607.2d).
  if (/^creatures the chosen player controls can't attack you or planeswalkers you control$/i.test(l)) return { kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY, chosenPlayer: true };
  // Eriette of the Charmed Apple : « Each creature that's enchanted by an Aura you control can't attack you or planeswalkers you control ».
  if (/^each creature that's enchanted by an aura you control can't attack you or planeswalkers you control$/i.test(l)) return { kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY, filter: { types: ["creature"], whose: "all", enchantedByYou: true }, planeswalkers: true };
  // Chronomantic Escape (« Until your next turn, creatures can't attack you », par un emblème temporaire) : toute force.
  if (/^creatures can't attack you$/i.test(l)) return { kind: "cantAttackYou", maxPower: CANT_ATTACK_YOU_ANY };
  if ((m = /^(as long as you're the monarch, )?creatures with power (\d+) or less can't attack you$/i.exec(l))) {
    return { kind: "cantAttackYou", maxPower: parseInt(m[2]!, 10), ...(m[1] ? { monarch: true } : {}) };
  }
  // Fervent Champion… : « During your turn, ~ has first strike. », « During your turn, ~ gets +2/+0 and has trample. » (conditionnel à son contrôleur actif).
  if ((m = /^during (your turn|each opponent's turn|an opponent's turn), ~ (gets [+-]\d+\/[+-]\d+(?: and has .+)?|has .+)$/i.exec(l))) {
    const gr = grant(m[2]!, false, true);
    if (gr && !gr.perCount && !gr.addTypes && !gr.loseAll) {
      return { kind: "conditionalSelf", condition: { kind: "self", state: /^your/i.test(m[1]!) ? "yourTurn" : "opponentTurn" }, power: gr.power, toughness: gr.toughness, keywords: gr.keywords, ...(gr.basePT ? { basePT: gr.basePT } : {}) };
    }
  }
  // Kaito : « During your turn, as long as ~ has one or more loyalty counters on him, he's a 3/4 Ninja creature and has hexproof. » (205.1a : les types sont remplacés).
  if ((m = /^([Dd]uring your turn, )?[Aa]s long as ([^,]+), (?:~|he|she|it)(?:'s| is) an? (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)creature(?: and (has .+))?$/.exec(l))) {
    const cond = parseStaticCondition(m[2]!.replace(/^~ has\b/i, "it has"));
    const gr = m[6] ? grant(m[6], false, true) : null;
    if (cond && (!m[6] || (gr && !gr.perCount && !gr.addTypes && !gr.loseAll))) {
      const condition = m[1] ? { kind: "all" as const, conds: [{ kind: "self" as const, state: "yourTurn" as const }, cond] } : cond;
      return { kind: "conditionalSelf", condition, power: 0, toughness: 0, keywords: gr?.keywords ?? [], basePT: { power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) }, setTypes: { types: ["Creature"], subtypes: m[5]!.trim().split(/\s+/).filter(Boolean) } };
    }
  }
  // Imminence (702.176a) : « As long as this permanent's impending cost was paid and it has a time counter on it, it's not a creature. »
  if (/^impending \d+\s*[—–-]\s*(?:\{[^}]+\})+$/i.test(l)) {
    return { kind: "conditionalSelf", condition: { kind: "all", conds: [{ kind: "self", state: "impendingPaid" }, { kind: "selfCounters", counter: "time", min: 1 }] }, power: 0, toughness: 0, keywords: [], notCreature: true };
  }
  // Arixmethes, Slumbering Isle : « As long as ~ has a slumber counter on it, it's a land. » (le rappel « It's not a creature » est retiré).
  if ((m = /^as long as ([^,]+), it's a land$/i.exec(l))) {
    const condition = parseStaticCondition(m[1]!.replace(/^~ has\b/i, "it has"));
    return condition ? { kind: "conditionalSelf", condition, power: 0, toughness: 0, keywords: [], notCreature: true, asLand: true } : null;
  }
  // Dieux de Theros : « As long as your devotion to white and black is less than seven, ~ isn't a creature. »
  if ((m = /^as long as ([^,]+), ~ isn't a creature$/i.exec(l)) || (m = /^~ isn't a creature as long as (.+)$/i.exec(l))) {
    const condition = parseStaticCondition(m[1]!);
    return condition ? { kind: "conditionalSelf", condition, power: 0, toughness: 0, keywords: [], notCreature: true } : null;
  }
  // Possessed Aven, Repentant Vampire : « As long as there are seven or more cards in your graveyard, this creature gets +1/+1, is black, and has "…" » (couche 5 pour la couleur).
  if ((m = /^as long as ([^,]+), (?:~|it) (?:(gets [+-]\d+\/[+-]\d+)(?:,| and) )?is (white|blue|black|red|green)(?:,? and (has .+))?$/i.exec(l))) {
    const condition = parseStaticCondition(m[1]!);
    const reste = [m[2], m[4]].filter(Boolean).join(" and ");
    const inner = !condition ? null : reste ? parseStaticLine(`as long as ${m[1]!}, ~ ${reste}`, opts) : ({ kind: "conditionalSelf" as const, condition, power: 0, toughness: 0, keywords: [] as string[] });
    if (inner?.kind === "conditionalSelf") return { ...inner, colors: [COLOR_WORDS[m[3]!.toLowerCase()]!] };
  }
  // Akawalli, Dragon's Rage Channeler : « gets an additional +2/+2 and … », « gets +2/+2, has flying, and attacks each combat if able ».
  if (/^as long as /i.test(l)) l = l.replace(/, (~|it) gets an additional (?=[+-]\d)/i, ", $1 gets ").replace(/, (~|it) (gets [+-]\d+\/[+-]\d+), (has [a-z ]+), and (attacks each combat if able)$/i, ", $1 $2 and $3 and $4");
  // Clawing Torment : « As long as enchanted permanent is a creature, it gets -1/-1 and can't block » (613.4c : un bonus ne touche qu'une créature).
  if ((m = /^as long as enchanted permanent is a creature, it (gets .+)$/i.exec(l))) return parseStaticLine(`Enchanted creature ${m[1]!}`, opts);
  // Krosan Beast, Mire Kavu, Vedalken Infiltrator, Kor Scythemaster : « ~ gets +1/+1 (and has flying) as long as … », « ~ has first strike as long as … ».
  if ((m = /^~ (gets [+-]\d+\/[+-]\d+(?: and (?:(?:has|can't) .+?|attacks each combat if able))?|has .+?|can attack as though it didn't have defender|can block .+? each combat|can't (?:attack|block)(?: or (?:attack|block))?) as long as (.+)$/i.exec(l)) || (m = /^as long as (?!(?:equipped|enchanted) )([^,]+), (?:~|it) (gets [+-]\d+\/[+-]\d+(?: and (?:(?:has|can't|can attack) .+|attacks each combat if able))?|has .+|can attack as though it didn't have defender(?: and (?:it )?can't be blocked)?|can't (?:attack|block)(?: or (?:attack|block))?)$/i.exec(l))) {
    const [grantText, condText] = /^as long as/i.test(l) ? [m[2]!, m[1]!] : [m[1]!, m[2]!];
    const condition = parseStaticCondition(condText);
    const q = /"$/.test(grantText) ? quotedGrants(grantText) : null;
    const gr = q ? (q.rest ? grant(q.rest) : { keywords: [], power: 0, toughness: 0 }) : grant(grantText, false, true);
    if (condition && gr && !gr.perCount && !("loseAll" in gr)) return { kind: "conditionalSelf", condition, power: gr.power, toughness: gr.toughness, keywords: gr.keywords, ...("basePT" in gr && gr.basePT ? { basePT: gr.basePT } : {}), ...(gr.addTypes ? { addTypes: gr.addTypes } : {}), ...(q || gr.grantText ? { grantText: [...(gr.grantText ?? []), ...(q?.quotes ?? [])] } : {}) };
    return null;
  }
  // Caractéristique définie (604.3, 7a) : « ~'s power and toughness are each equal to … », « ~'s power is equal to … » (Serra Avatar : « your life total » ;
  // Majestic Myriarch : « twice the number of … » ; Nighthawk Scavenger : « 1 plus the number of … » ; Lhurgoyf : « … and its toughness is equal to that number plus 1 »).
  if ((m = /^~'s (power and toughness are each|power is|toughness is) equal to (.+?)(?: and its toughness is equal to that number plus (\w+))?$/i.exec(l))) {
    const count = cdaCount(m[2]!);
    const plus = m[3] ? nombre(m[3]) : undefined;
    const only = /^power and/i.test(m[1]!) ? undefined : (m[1]!.split(" ")[0]!.toLowerCase() as "power" | "toughness");
    if (count && (m[3] === undefined || (plus !== undefined && only === "power"))) return { kind: "ptEquals", count, ...(only ? { only } : {}), ...(plus !== undefined ? { toughnessPlus: plus } : {}) };
  }
  if ((m = /^~'s power and toughness are each equal to the number of (.+)$/i.exec(l))) {
    const count = parseCount(m[1]!);
    return count ? { kind: "ptEquals", count } : null;
  }
  // Karn, Legacy Reforged : « ~'s power and toughness are each equal to the greatest mana value among artifacts you control » (CDA, 604.3).
  if ((m = /^~'s power and toughness are each equal to (the greatest (?:mana value|power|toughness) among .+)$/i.exec(l))) {
    const count = parseXValue(m[1]!);
    if (count) return { kind: "ptEquals", count };
  }
  // Sharpshooter Elf : « ~'s power is equal to the number of creatures you control » ; Treefolk Seedlings : « ~'s toughness is equal to … » (604.3, 7a).
  if (/^~'s power is equal to the greatest number noted for it this turn$/i.test(l)) return { kind: "ptEquals", only: "power", count: { kind: "notedExileMv" } };
  if (/^note the mana value of each card as it's put into exile$/i.test(l)) return { kind: "noteExiledMv" };
  if ((m = /^~'s (power|toughness) is equal to (the number of .+)$/i.exec(l))) {
    const count = parseXValue(m[2]!);
    if (count) return { kind: "ptEquals", count, only: m[1]!.toLowerCase() as "power" | "toughness" };
  }
  // Pyrogoyf, Tarmogoyf : « ~'s power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1 ».
  if (/^~'s power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1$/i.test(l)) {
    return { kind: "ptEquals", only: "power", toughnessPlus: 1, count: { kind: "graveyardTypes", all: true } };
  }
  // Dragon Man : « ~'s power is equal to the greatest mana value among noncreature permanents you control and noncreature cards in your graveyard ».
  if ((m = /^~'s power is equal to the greatest mana value among (.+ permanents you control) and non(creature|land|artifact|enchantment) cards in your graveyard$/i.exec(l))) {
    const permanents = parsePermanentSubject(m[1]!);
    if (permanents) return { kind: "ptEquals", only: "power", count: { kind: "greatestManaValue", permanents, graveyardNotTypes: [m[2]!.toLowerCase()] } };
  }
  if ((m = /^~ gets ([+-]\d+)\/([+-]\d+) for each (.+)$/i.exec(l))) {
    const count = parseCount(m[3]!);
    return count ? { kind: "selfPump", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), count } : null;
  }
  // Emissary Escort, Carrion Grub : « ~ gets +X/+0, where X is … ».
  if ((m = /^~ gets ([+-](?:X|0))\/([+-](?:X|0)), where X is (.+)$/i.exec(l)) && /X/i.test(m[1]! + m[2]!)) {
    const count = parseNombre(m[3]!);
    const signe = (v: string): number => (/X/i.test(v) ? (v.startsWith("-") ? -1 : 1) : 0);
    return count && !(count.kind === "valeurDe" && count.objet !== "exilee" && count.stat !== "manaValue") ? { kind: "selfPump", power: signe(m[1]!), toughness: signe(m[2]!), count } : null;
  }
  // Koll, the Forgemaster : « Creature tokens you control that are enchanted or equipped get +1/+1 » : l'un ou l'autre, une seule fois.
  if ((m = /^(.+? you control) that are enchanted or equipped (get|have) (.+)$/i.exec(l))) {
    const st = parseStaticLine(`${m[1]!} ${m[2]!} ${m[3]!}`);
    if (st?.kind === "anthem" && st.filters.length > 0) return { ...st, filters: st.filters.flatMap((f) => [{ ...f, enchanted: true as const }, { ...f, equipped: true as const }]) };
  }
  // Wizard's Staff, Cloud (603.2d) : les capacités de l'hôte, ou de la source et de ses Équipements.
  if (/^if a triggered ability of equipped creature triggers, that ability triggers an additional time$/i.test(l)) return { kind: "triggerDoubler", hote: true };
  if (/^(?:as long as ~ is equipped, )?if a triggered ability of ~ or an equipment attached to it triggers, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", soiEtEquipements: true, ...(/^as long as/i.test(l) ? { when: { kind: "self" as const, state: "equipped" as const } } : {}) };
  }
  // Hama Pashar, Ruin Seeker : « Room abilities of dungeons you own trigger an additional time. » (309.4c, 603.2d).
  if (/^room abilities of dungeons you own trigger an additional time$/i.test(l)) return { kind: "triggerDoubler", roomAbilities: true };
  // Roaming Throne : « If a triggered ability of another creature you control of the chosen type triggers, it triggers an additional time. » (603.2d).
  if (/^if a triggered ability of another creature you control of the chosen type triggers, it triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", chosenCreatureType: true };
  }
  if ((m = /^if a triggered ability of another (\w+) you control triggers, it triggers an additional time$/i.exec(l))) {
    return { kind: "triggerDoubler", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() };
  }
  // Echoes of Eternity : « If a triggered ability of a colorless spell you control or another colorless permanent you control triggers, that ability triggers an additional time. »
  if (/^if a triggered ability of a colorless spell you control or another colorless permanent you control triggers, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", colorlessSpellOrOther: true };
  }
  // Annie Joins Up : « If a triggered ability of a legendary creature you control triggers, that ability triggers an additional time. »
  if (/^if a triggered ability of a legendary creature you control triggers, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", legendaryCreature: true };
  }
  // Felix Five-Boots : « If a creature you control dealing combat damage to a player causes a triggered ability of a permanent you control to trigger, … » (603.2d).
  if (/^if a creature you control dealing combat damage to a player causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", combatDamageToPlayer: true };
  }
  // Isshin, Two Heavens as One : « If a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time. » (603.2d).
  if (/^if a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", attacking: true };
  }
  // Teysa Karlov : « If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time. » (603.2d, 700.4).
  if (/^if a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", dying: true };
  }
  if (/^if a permanent entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", entering: true };
  }
  // Panharmonicon : « If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time. »
  // Traveling Chocobo : « If a land or Bird you control entering the battlefield causes … » (seulement les permanents de son contrôleur).
  if ((m = /^if an? ([a-z]+(?: or [a-z]+)*)( you control)? entering(?: the battlefield)? causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.exec(l))) {
    return { kind: "triggerDoubler", entering: true, enteringTypes: m[1]!.toLowerCase().split(" or "), ...(m[2] ? { enteringYours: true } : {}) };
  }
  // Harmonic Prodigy : « If a triggered ability of a Shaman or another Wizard you control triggers, that ability triggers an additional time. »
  if ((m = /^if a triggered ability of (an?|another) (\w+)(?: or (an?|another) (\w+))? you control triggers, that ability triggers an additional time$/i.exec(l))) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    const subtypes = [{ subtype: cap(m[2]!), other: m[1]!.toLowerCase() === "another" }];
    if (m[4]) subtypes.push({ subtype: cap(m[4]), other: m[3]!.toLowerCase() === "another" });
    return { kind: "triggerDoubler", subtypes };
  }
  if (/^as you set ~ in motion, choose an opponent$/i.test(l)) return { kind: "choosePlayers", count: 1, opponents: true, onSet: true };
  if (/^as ~ enters, choose two players$/i.test(l)) return { kind: "choosePlayers", count: 2 };
  // Saskia the Unyielding.
  if (/^as ~ enters, choose a player$/i.test(l)) return { kind: "choosePlayers", count: 1 };
  if (/^as ~ enters, choose a creature type$/i.test(l)) return { kind: "chooseType", what: "creature" };
  // Mirrodin Besieged : « As ~ enters, choose Mirran or Phyrexian. • Mirran — … • Phyrexian — … » (les lignes des modes sont lues à part).
  // Flycatcher Giraffid, Boot Nipper, Denry Klin : « ~ enters with your choice of a reach counter or a vigilance counter on it. »
  if ((m = /^~ enters with your choice of (.+?) on it$/i.exec(l)) && /counters?$/i.test(m[1]!)) {
    const options = m[1]!.split(/,? or |, /i).map((o) => counterKey(o.trim().replace(/^an?\s+/i, "").replace(/\s+counters?$/i, "")));
    if (options.length >= 2 && options.every((o) => /^(\+\d+\/\+\d+|-\d+\/-\d+|[a-z]+(?: strike)?)$/.test(o))) return { kind: "chooseType", what: "option", options, counterOption: true };
  }
  // Battle of Hoover Dam : « choose NCR or Legion » (un nom en capitales).
  if ((m = /^As ~ enters, choose ([A-Z][A-Za-z]+) or ([A-Z][A-Za-z]+)\.?(?: •.*)?$/.exec(l))) return { kind: "chooseType", what: "option", options: [m[1]!, m[2]!] };
  // Eclipsed Realms : « As this land enters, choose Elemental, Elf, Faerie, Giant, Goblin, Kithkin, Merfolk, or Treefolk. » (un type de créature parmi une liste).
  if ((m = /^As ~ enters, choose ([A-Z][A-Za-z]+(?:, [A-Z][A-Za-z]+)+,? or [A-Z][A-Za-z]+)$/.exec(l))) {
    return { kind: "chooseType", what: "option", options: m[1]!.split(/,? or |, /).map((o) => o.trim()) };
  }
  if (/^as ~ enters, choose artifact, creature, enchantment, instant, or sorcery$/i.test(l)) return { kind: "chooseType", what: "card" };
  // Chancellor of the Annex : « You may reveal this card from your opening hand. If you do, when each opponent casts their first spell of the game, counter that spell unless that player pays {1}. »
  if ((m = /^you may reveal (?:~|this card) from your opening hand\. if you do, (?:at the beginning of (the|your) first upkeep, (.+)|(.+) at the beginning of (your) first upkeep)$/i.exec(l))) {
    const corps = m[2] ?? m[3]!;
    const lu = filterHooks.parseSpell?.(`${corps.charAt(0).toUpperCase()}${corps.slice(1)}.`);
    if (lu && lu.unknown.length === 0 && lu.effects.length > 0 && lu.targets.length === 0) return { kind: "openingHandUpkeep", corps, ...(/^your$/i.test(m[1] ?? m[4]!) ? { tien: true as const } : {}) };
  }
  if ((m = /^you may reveal (?:~|this card) from your opening hand\. if you do, when each opponent casts their first spell of the game, counter that spell unless that player pays (\{[^}]+\}(?:\{[^}]+\})*)$/i.exec(l))) return { kind: "openingHandReveal", unlessMana: m[1]! };
  // Nevermore, Phyrexian Revoker : « As this enchantment enters, choose a nonland card name. »
  if (/^as ~ enters, choose a nonland card name$/i.test(l)) return { kind: "chooseType", what: "name" };
  if (/^spells with the chosen name can't be cast$/i.test(l)) return { kind: "cantCastChosenName" };
  if (/^activated abilities of sources with the chosen name can't be activated$/i.test(l)) return { kind: "cantActivateChosenName" };
  if (/^as ~ enters, choose a color$/i.test(l)) return { kind: "chooseType", what: "color" };
  if ((m = /^as (?:~|it) enters, choose a color other than (white|blue|black|red|green)$/i.exec(l))) return { kind: "chooseType", what: "color", options: colorsOtherThan(m[1]!) };
  if ((m = /^whenever enchanted (?:land|forest|plains|island|swamp|mountain) is tapped for mana, its controller adds an additional one mana of (the chosen color|any color)$/i.exec(l))) {
    return { kind: "auraManaBonus", color: /chosen/i.test(m[1]!) ? "chosen" : "any" };
  }
  // Wild Growth : « …adds an additional {G} » (un mana de couleur précise).
  if ((m = /^whenever enchanted (?:land|forest|plains|island|swamp|mountain) is tapped for mana, its controller adds an additional \{([WUBRG])\}$/i.exec(l))) {
    return { kind: "auraManaBonus", color: m[1]!.toUpperCase() as "W" | "U" | "B" | "R" | "G" };
  }
  // Overgrowth : « …adds an additional {G}{G} » (deux mana de la même couleur).
  if ((m = /^whenever enchanted (?:land|forest|plains|island|swamp|mountain) is tapped for mana, its controller adds an additional \{([WUBRG])\}\{\1\}$/i.exec(l))) {
    return { kind: "auraManaBonus", color: m[1]!.toUpperCase() as "W" | "U" | "B" | "R" | "G", count: 2 };
  }
  // Semblance Anvil : « Spells you cast that share a card type with the exiled card cost {2} less to cast. »
  if ((m = /^spells you cast that share a card type with the exiled card cost \{(\d+)\} less to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[1]!, 10), colors: [], types: [], notTypes: [], sharesTypeWithImprint: true };
  }
  // Herald's Horn, Urza's Incubator, Cloud Key, Morophon : le type choisi.
  if ((m = /^(creature )?spells (?:you cast )?of the chosen type (?:you cast )?cost (\{\d+\}|(?:\{[WUBRG]\})+) less to cast$/i.exec(l))) {
    const everyone = !/you cast/i.test(l);
    const colored = /^\{\d+\}$/.test(m[2]!) ? undefined : m[2]!;
    return {
      kind: "costReduction",
      amount: colored ? 0 : parseInt(m[2]!.slice(1, -1), 10),
      colors: [],
      types: m[1] ? ["creature"] : [],
      notTypes: [],
      chosenType: true,
      ...(everyone ? { everyone } : {}),
      ...(colored ? { colored } : {}),
      ...(colored && !onlyColoredMana(line) ? { coloredToGeneric: true } : {}),
    };
  }
  // Gran-Gran, Racers' Scoreboard : « Noncreature spells you cast cost {1} less to cast as long as … » ; Centaur Omenreader : « As long as this creature is tapped, creature spells you cast cost {2} less to cast ».
  if (!/^(?:~|this spell|it also) /i.test(l)) {
    const COST = "cost (?:\\{\\d+\\}|(?:\\{[WUBRG]\\})+) (?:less|more)(?: to cast)?";
    const suffix = new RegExp(`^(.+? ${COST}) as long as (.+)$`, "i").exec(l);
    const prefix = new RegExp(`^as long as (.+?), (.+? ${COST})$`, "i").exec(l);
    const [spells, cond] = suffix ? [suffix[1]!, suffix[2]!] : prefix ? [prefix[2]!, prefix[1]!] : [];
    if (spells && cond) {
      const inner = parseStaticLine(spells, opts);
      const when = parseStaticCondition(cond);
      if (inner?.kind === "costReduction" && !inner.when && when) return { ...inner, when };
      return null;
    }
  }
  // Rakdos, Lord of Riots : « Creature spells you cast cost {1} less to cast for each 1 life your opponents have lost this turn. »
  if ((m = /^(creature )?spells you cast cost \{(\d+)\} less to cast for each 1 life your opponents have lost this turn$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[2]!, 10), colors: [], types: m[1] ? ["creature"] : [], notTypes: [], perOpponentLifeLost: true };
  }
  // Animar : « Creature spells you cast cost {1} less to cast for each +1/+1 counter on ~. »
  if ((m = /^(creature )?spells you cast cost \{(\d+)\} less to cast for each (\+1\/\+1) counter on ~$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[2]!, 10), colors: [], types: m[1] ? ["creature"] : [], notTypes: [], perCounter: m[3]! };
  }
  // Hamza, Magnus the Red, Mizzix, Herald of War : « <sorts> you cast cost {1} less to cast for each … » (la réduction lue sans le décompte, puis multipliée).
  if ((m = /^((?!~ |this spell ).+? you cast(?: [^,]+?)?) cost \{(\d+)\} less to cast for each (.+)$/i.exec(l))) {
    const base = parseStaticLine(`${m[1]!} cost {${m[2]!}} less to cast`, opts);
    const per = parseCount(m[3]!);
    if (base && !Array.isArray(base) && base.kind === "costReduction" && !base.colored && per) return { ...base, per };
  }
  // Ezzaroot Channeler : « Creature spells you cast cost {X} less to cast, where X is the amount of life you gained this turn. »
  if ((m = /^((?!~ |this spell ).+? you cast(?: [^,]+?)?) cost \{X\} less to cast, where X is (.+)$/i.exec(l))) {
    const base = parseStaticLine(`${m[1]!} cost {1} less to cast`, opts);
    const per = parseXValue(m[2]!) ?? parseCount(m[2]!.replace(/^the number of /i, ""));
    if (base && !Array.isArray(base) && base.kind === "costReduction" && !base.colored && per) return { ...base, per };
  }
  if (/^this effect reduces only the amount of colored mana you pay$/i.test(l)) return { kind: "restriction" };
  if ((m = /^([a-z]+) counters can't be removed from (permanents your opponents control|permanents you control|permanents)$/i.exec(l))) {
    return { kind: "countersLocked", counter: m[1]!.toLowerCase(), whose: /opponents/i.test(m[2]!) ? "opponents" : /you control/i.test(m[2]!) ? "you" : "all" };
  }
  if ((m = /^unlock costs you pay cost \{(\d+)\} less$/i.exec(l))) return { kind: "unlockReduction", amount: parseInt(m[1]!, 10) };
  // Ancient Cellarspawn : « Each spell you cast that's a Demon, Horror, or Nightmare costs {1} less to cast. » (= « Demon, Horror, and Nightmare spells you cast … »).
  if ((m = /^each spell you cast that's an? ([A-Z][a-z]+(?:, [A-Z][a-z]+)*,? or [A-Z][a-z]+) costs (\{\d+\}) (less|more) to cast$/.exec(l.replace(/^E/, "e")))) {
    return parseStaticLine(`${m[1]!.replace(/,? or /, ", and ")} spells you cast cost ${m[2]!} ${m[3]!} to cast`, opts);
  }
  // Defense Grid : « Each spell costs {3} more to cast except during its controller's turn. » (pendant les tours des autres joueurs, 601.2f).
  if ((m = /^each spell costs \{(\d+)\} more to cast except during its controller's turn$/i.exec(l))) {
    return { kind: "costReduction", amount: -parseInt(m[1]!, 10), colors: [], types: [], notTypes: [], everyone: true, turn: "others" };
  }
  // High Seas, Irini Sengir : « Red creature spells and green creature spells cost {1} more to cast. » (deux couleurs, un même type).
  if ((m = /^(white|blue|black|red|green) (creature|artifact|enchantment|instant|sorcery|planeswalker|battle) spells and (white|blue|black|red|green) \2 spells (you cast )?cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[5]!, 10) * (m[6]!.toLowerCase() === "more" ? -1 : 1), colors: [COLOR_WORDS[m[1]!.toLowerCase()]!, COLOR_WORDS[m[3]!.toLowerCase()]!], types: [m[2]!.toLowerCase()], notTypes: [], ...(m[4] ? {} : { everyone: true }) };
  }
  // Les Leech (Planar Chaos) : « Black spells you cast cost {B} more to cast. » (un mana coloré en plus, 601.2f).
  if ((m = /^(.*?)spells (you cast |your opponents cast )?cost ((?:\{[WUBRG]\})+) more to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    const who = m[2]?.trim().toLowerCase();
    return { kind: "costReduction", amount: 0, ...filter, extraColored: m[3]!.toUpperCase(), ...(who === undefined ? { everyone: true } : who === "your opponents cast" ? { everyone: true, opponents: true } : {}) };
  }
  // Mistform Warchief : « Creature spells you cast that share a creature type with this creature cost {1} less to cast. »
  if ((m = /^creature spells you cast that share a creature type with (?:this creature|~) cost \{(\d+)\} less to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[1]!, 10), colors: [], types: ["creature"], notTypes: [], sharesTypeWithSource: true };
  }
  // Nightscape Familiar : « Blue spells and red spells you cast cost {1} less to cast. » (même lecture que « each spell you cast that's blue or red »).
  if ((m = /^(white|blue|black|red|green) spells and (white|blue|black|red|green) spells you cast cost \{(\d+)\} less to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[3]!, 10), colors: [COLOR_WORDS[m[1]!.toLowerCase()]!, COLOR_WORDS[m[2]!.toLowerCase()]!], types: [], notTypes: [] };
  }
  // Goblin Anarchomancer : « Each spell you cast that's red or green costs {1} less to cast. »
  if ((m = /^each spell you cast that's (white|blue|black|red|green) or (white|blue|black|red|green) costs \{(\d+)\} less to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[3]!, 10), colors: [COLOR_WORDS[m[1]!.toLowerCase()]!, COLOR_WORDS[m[2]!.toLowerCase()]!], types: [], notTypes: [] };
  }
  if (/^at the beginning of your upkeep, look at the top card of your library\. if it's a creature card of the chosen type, you may reveal it and put it into your hand$/i.test(l)) {
    return { kind: "heraldsHorn" };
  }
  // « Affinity for artifacts » : {1} de moins par artefact que l'on contrôle.
  // Banish to Another Universe : « Affinity for historic permanents » (702.41a).
  if ((m = /^affinity for ((?:historic |snow |artifact )?\w+)$/i.exec(l))) {
    const filter = parsePermanentSubject(`${m[1]!} you control`);
    return filter ? { kind: "selfCost", amount: 1, per: { kind: "permanents", filter } } : null;
  }
  // Witherbloom, the Balancer : « Instant and sorcery spells you cast have affinity for creatures. » : chaque sort de ces types coûte {1} de moins par créature
  // que l'on contrôle (702.41a : l'affinité réduit le coût total ; le sort la possède tant qu'il est lancé).
  if ((m = /^((?:artifact|creature|enchantment|instant|sorcery|planeswalker|land)(?:,? (?:and|or) (?:artifact|creature|enchantment|instant|sorcery|planeswalker))*) spells you cast have affinity for ((?:historic |snow )?\w+)$/i.exec(l))) {
    const filter = parsePermanentSubject(`${m[2]!} you control`);
    const types = m[1]!.toLowerCase().split(/,? (?:and|or) /);
    return filter ? { kind: "costReduction", amount: 1, colors: [], types, notTypes: [], per: { kind: "permanents", filter } } : null;
  }
  // Strive (702.xx) : « costs {2}{B} more to cast for each target beyond the first » (avant le « for each » général).
  if ((m = /^(?:strive — )?~ costs ((?:\{[^}]+\})+) more to cast for each target beyond the first$/i.exec(l))) return { kind: "striveCost", cost: m[1]! };
  if ((m = /^(?:~|this spell) costs (?:\{(\d+)\} (less|more)|\{([WUBRG])\} (less)) to cast for each (.+)$/i.exec(l))) {
    const per = parseCount(m[5]!);
    if (!per) return null;
    // Khalni Hydra : « costs {G} less to cast for each green creature you control » : un mana coloré par décompte (118.7).
    if (m[3]) return { kind: "selfCost", amount: 0, per, colored: `{${m[3].toUpperCase()}}` };
    return { kind: "selfCost", amount: parseInt(m[1]!, 10) * (m[2]!.toLowerCase() === "more" ? -1 : 1), per };
  }
  // Cactarantula, Avatar of Will : « This spell costs {1} less to cast if you control a Desert. », « If an opponent has no cards in hand, this spell costs {6} less to cast. »
  // Mage Duel, Moonrager's Slash, Closing Statement, Gwaihir : « ~ costs {2} less to cast if / as long as … », « … during your turn / your end step » ; Johann's Stopgap : « if it's bargained ».
  // Brush Off, Even the Score, Discontinuity : plusieurs symboles d'un coup (« {1}{U} less ») : le générique, puis les couleurs (118.7).
  if ((m = /^(?:~|this spell) costs ((?:\{(?:\d+|[WUBRG])\}){2,}) less to cast (?:if (.+)|(during your turn))$/i.exec(l)) || (m = /^((?:during your turn)), (?:~|this spell) costs ((?:\{(?:\d+|[WUBRG])\})+) less to cast$/i.exec(l))) {
    const tete = /^during/i.test(m[1]!);
    const symboles = tete ? m[2]! : m[1]!;
    const when = parseStaticCondition(tete || m[3] ? "it's your turn" : m[2]!);
    const couleurs = symboles.replace(/\{\d+\}/g, "");
    return when ? { kind: "selfCost", amount: parseInt(/\{(\d+)\}/.exec(symboles)?.[1] ?? "0", 10), ...(couleurs ? { colored: couleurs } : {}), when } : null;
  }
  // Hurkyl's Final Meditation.
  if ((m = /^during turns other than yours, (?:~|this spell) costs \{(\d+)\} more to cast$/i.exec(l))) {
    const when = parseStaticCondition("it's not your turn");
    return when ? { kind: "selfCost", amount: -parseInt(m[1]!, 10), when } : null;
  }
  {
    const sc = /^(?:~|this spell|it also) costs \{(\d+|[WUBRG])\} (less|more)(?: to cast)? (?:(?:if|as long as) (.+)|during (your turn|your end step))$/i.exec(l) ?? /^(?:if|as long as) (.+), (?:~|this spell) costs \{(\d+|[WUBRG])\} (less|more) to cast$/i.exec(l);
    if (sc) {
      const lead = /^(?:if|as long as) /i.test(l);
      const [n, dir, cond] = lead ? [sc[2]!, sc[3]!, sc[1]!] : [sc[1]!, sc[2]!, sc[3] ?? `it's ${sc[4]!.toLowerCase()}`];
      // Ertai's Scorn : « costs {U} less to cast » : un mana coloré en moins (une hausse colorée du sort lui-même n'est pas lue).
      if (/^[WUBRG]$/i.test(n) && dir.toLowerCase() === "more") return null;
      const amount = /^[WUBRG]$/i.test(n) ? 0 : parseInt(n, 10) * (dir.toLowerCase() === "more" ? -1 : 1);
      const colored = /^[WUBRG]$/i.test(n) ? { colored: `{${n.toUpperCase()}}` } : {};
      if (/^it(?:'s| is) bargained$/i.test(cond)) return { kind: "selfCost", amount, ...colored, bargained: true };
      const when = parseStaticCondition(cond);
      return when ? { kind: "selfCost", amount, ...colored, when } : null;
    }
  }
  // Visions of Dominance : « ~ costs {X} less to cast this way, where X is … », après « Flashback {8}{G}{G}. » (`parseStaticPair`).
  if ((m = /^(?:~|this spell) costs \{X\} less to cast this way, where X is (.+)$/i.exec(l))) {
    const x = parseNombre(m[1]!);
    return x ? { kind: "selfCost", amount: 1, x, duCimetiere: true } : null;
  }
  if ((m = /^(?:~|this spell) costs \{X\} less to cast, where X is (.+)$/i.exec(l))) {
    // Sproutback Trudge : « the amount of life you gained this turn » ; Cavern-Hoard Dragon : « the greatest number of artifacts an opponent controls ».
    const x = parseXValue(m[1]!) ?? parseCount(m[1]!);
    return x ? { kind: "selfCost", amount: 1, x } : null;
  }
  // Zimone, Infinite Analyst : « The first spell you cast with {X} in its mana cost each turn costs {1} less to cast for each +1/+1 counter on ~. »
  if ((m = /^the first spell you cast with \{X\} in its mana cost each turn costs \{(\d+)\} less to cast for each (\+1\/\+1|[a-z]+) counter on ~$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[1]!, 10), colors: [], types: [], notTypes: [], perCounter: m[2]!.toLowerCase(), firstEachTurn: true, withX: true };
  }
  if ((m = /^the first (.+?) spell you cast each turn costs \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    return { kind: "costReduction", amount: parseInt(m[2]!, 10) * (m[3]!.toLowerCase() === "more" ? -1 : 1), ...filter, firstEachTurn: true };
  }
  // Dualcast, Primal Wellspring : « The second spell you cast each turn costs {2} less to cast. »
  if ((m = /^the (second|third)(?: (.+?))? spell you cast each turn costs \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass((m[2] ?? "").trim());
    if (!filter) return null;
    return { kind: "costReduction", amount: parseInt(m[3]!, 10) * (m[4]!.toLowerCase() === "more" ? -1 : 1), ...filter, nthEachTurn: m[1]!.toLowerCase() === "second" ? 2 : 3 };
  }
  // It That Heralds the End : « Colorless spells you cast with mana value 7 or greater cost {1} less to cast. »
  if ((m = /^(.*?spells you cast) with mana value (\d+) or greater (cost \{\d+\} (?:less|more) to cast)$/i.exec(l))) {
    const inner = parseStaticLine(`${m[1]!} ${m[3]!}`, opts);
    return inner && inner.kind === "costReduction" ? { ...inner, minManaValue: parseInt(m[2]!, 10) } : null;
  }
  // Goreclaw, Terror of Qal Sisma : « Creature spells you cast with power 4 or greater cost {2} less to cast. »
  if ((m = /^(creature spells you cast) with power (\d+) or greater (cost \{\d+\} (?:less|more) to cast)$/i.exec(l))) {
    const inner = parseStaticLine(`${m[1]!} ${m[3]!}`, opts);
    return inner && inner.kind === "costReduction" ? { ...inner, minPower: parseInt(m[2]!, 10) } : null;
  }
  // Fortune Teller's Talent : « Spells you cast from anywhere other than your hand cost {1} less to cast. » ; Gravebreaker Lamia : « … from your graveyard … ».
  // Doc Aurlock, Grizzled Genius : « Spells you cast from your graveyard or from exile cost {2} less to cast. » ; « … from exile … ».
  if ((m = /^(.*?)spells you cast (from your graveyard or from exile|from your graveyard|from exile|from anywhere other than your hand) cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    const where = m[2]!.toLowerCase();
    return { kind: "costReduction", amount: parseInt(m[3]!, 10) * (m[4]!.toLowerCase() === "more" ? -1 : 1), ...filter, fromZone: where === "from your graveyard or from exile" ? "graveyardOrExile" : where === "from exile" ? "exile" : /graveyard/.test(where) ? "graveyard" : "notHand" };
  }
  // Gonti, Canny Acquisitor : « Spells you cast but don't own cost {1} less to cast. » (108.3 : le propriétaire de la carte n'est pas le lanceur).
  if ((m = /^(.*?)spells you cast but don't own cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    return { kind: "costReduction", amount: parseInt(m[2]!, 10) * (m[3]!.toLowerCase() === "more" ? -1 : 1), ...filter, notOwned: true };
  }
  // Doc Aurlock, Grizzled Genius : « Plotting cards from your hand costs {2} less. » (le coût de l'action spéciale, 702.170).
  if ((m = /^plotting cards from your hand costs \{(\d+)\} less$/i.exec(l))) return { kind: "plotCostReduction", amount: parseInt(m[1]!, 10) };
  // Watcher of the Spheres : « Creature spells with flying you cast cost {1} less to cast. »
  if ((m = /^(.*?)spells with (flying|reach|haste|trample|flash|vigilance|menace|deathtouch|lifelink|first strike) (you cast |your opponents cast )?cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    const who = m[3]?.trim().toLowerCase();
    return { kind: "costReduction", amount: parseInt(m[4]!, 10) * (m[5]!.toLowerCase() === "more" ? -1 : 1), ...filter, keyword: m[2]!.replace(/^./, (c) => c.toUpperCase()), ...(who === undefined ? { everyone: true } : who === "your opponents cast" ? { everyone: true, opponents: true } : {}) };
  }
  // Naiad of Hidden Coves : « During turns other than yours, spells you cast cost {1} less to cast. » (aussi « During your turn, … »).
  if ((m = /^during (your turn|turns other than yours), (.+)$/i.exec(l))) {
    const inner = /spells you cast cost/i.test(m[2]!) ? parseStaticLine(m[2]!, opts) : null;
    if (inner && inner.kind === "costReduction") return { ...inner, turn: /^your/i.test(m[1]!) ? "yours" : "others" };
  }
  // Pursued Whale, Syr Elenora : « Spells your opponents cast that target this creature cost {3} more to cast » ; Elderwood Scion : « Spells you cast that target this creature cost {2} less ».
  if ((m = /^spells (you|your opponents) cast that target (?:this creature|~) cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const opp = /opponents/i.test(m[1]!);
    return { kind: "costReduction", amount: parseInt(m[2]!, 10) * (/more/i.test(m[3]!) ? -1 : 1), colors: [], types: [], notTypes: [], ...(opp ? { everyone: true, opponents: true } : {}), targetsSource: true };
  }
  // Strong Back : « Aura spells you cast that target enchanted creature cost {3} less to cast. »
  if ((m = /^aura spells you cast that target enchanted creature cost \{(\d+)\} less to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[1]!, 10), colors: [], types: [], notTypes: [], subtypes: ["Aura"], targetsHost: true };
  }
  // Terror of the Peaks : « Spells your opponents cast that target this creature cost an additional 3 life to cast. » (PV payés avec le coût, 601.2f).
  if ((m = /^spells (you|your opponents) cast that target (?:this creature|~) cost an additional (\d+) life to cast$/i.exec(l))) {
    const opp = /opponents/i.test(m[1]!);
    return { kind: "costReduction", amount: 0, colors: [], types: [], notTypes: [], ...(opp ? { everyone: true, opponents: true } : {}), targetsSource: true, extraLife: parseInt(m[2]!, 10) };
  }
  // Kasmina, Enigmatic Mentor : « Spells your opponents cast that target a creature or planeswalker you control cost {2} more to cast. »
  if ((m = /^spells your opponents cast that target an? (creature|planeswalker|artifact|enchantment|land)(?: or (creature|planeswalker|artifact|enchantment|land))? you control cost \{(\d+)\} more to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: -parseInt(m[3]!, 10), colors: [], types: [], notTypes: [], everyone: true, opponents: true, targetsYours: [m[1]!.toLowerCase(), ...(m[2] ? [m[2].toLowerCase()] : [])] };
  }
  // Spellwild Ouphe : « Spells that target this creature cost {2} less to cast » (les sorts de tous les joueurs).
  if ((m = /^spells that target (?:this creature|~) cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[1]!, 10) * (/more/i.test(m[2]!) ? -1 : 1), colors: [], types: [], notTypes: [], everyone: true, targetsSource: true };
  }
  // Killian, Ink Duelist : « Spells you cast that target a creature cost {2} less to cast. » ; Esior, Wardwing Familiar : « Spells your opponents cast that target one or more commanders you control cost {3} more to cast. »
  if ((m = /^spells (you cast|your opponents cast) that target (?:an? |one or more )?(.+?) cost \{(\d+)\} (less|more) to cast$/i.exec(l)) && !/^(?:this creature|~)$/i.test(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!.replace(/\bcommanders\b/i, "commander"));
    if (!filter || /\bspell\b/i.test(m[2]!)) return null;
    const opp = /opponents/i.test(m[1]!);
    return { kind: "costReduction", amount: parseInt(m[3]!, 10) * (/more/i.test(m[4]!) ? -1 : 1), colors: [], types: [], notTypes: [], ...(opp ? { everyone: true, opponents: true } : {}), targetsFilter: filter };
  }
  // Edgewalker : « Cleric spells you cast cost {W}{B} less to cast. This effect reduces only the amount of colored mana you pay. » ;
  // sans cette phrase (Aang, Master of Elements), la réduction colorée réduit le générique à défaut (118.7b).
  if ((m = /^(.*?)spells (you cast )?cost ((?:\{[WUBRG]\})+) less to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    return { kind: "costReduction", amount: 0, ...filter, colored: m[3]!.toUpperCase(), ...(onlyColoredMana(line) ? {} : { coloredToGeneric: true }), ...(m[2] ? {} : { everyone: true }) };
  }
  if ((m = /^(.*?)spells (you cast |your opponents cast )?cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    const who = m[2]?.trim().toLowerCase();
    const amount = parseInt(m[3]!, 10) * (m[4]!.toLowerCase() === "more" ? -1 : 1);
    return { kind: "costReduction", amount, ...filter, ...(who === undefined ? { everyone: true } : who === "your opponents cast" ? { everyone: true, opponents: true } : {}) };
  }
  // Imprisoned in the Moon : « Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities. »
  if ((m = /^enchanted (?:permanent|creature) is a colorless land with "([^"]+)" and loses all other card types and abilities$/i.exec(l))) {
    return { kind: "becomes", typeLine: "Land", power: "", toughness: "", keywords: [], colors: [], grantText: [m[1]!] };
  }
  // Minimus Containment : « Enchanted permanent is a Treasure artifact with "…," and it loses all other abilities. » (111.10 ; perd aussi ses autres types, 205.1a).
  if ((m = /^enchanted permanent is a treasure artifact with "([^"]+?),?" and it loses all other abilities$/i.exec(l))) {
    return { kind: "becomes", typeLine: "Artifact — Treasure", power: "", toughness: "", keywords: [], grantText: [m[1]!] };
  }
  // Swift Reconfiguration : « Enchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types. »
  if ((m = /^enchanted (?:permanent|creature) is a vehicle artifact with crew (\d+) and it loses all other card types$/i.exec(l))) {
    return { kind: "becomes", typeLine: "Artifact — Vehicle", power: "", toughness: "", keywords: [], vehicleCrew: parseInt(m[1]!, 10) };
  }
  // Born to Drive : « As long as enchanted permanent is a creature, it gets +1/+1 for each creature and/or Vehicle you control. »
  if ((m = /^as long as enchanted permanent is a creature, it gets ([+-]\d+)\/([+-]\d+) for each (.+)$/i.exec(l))) {
    const count = parseCount(m[3]!);
    if (count) return { kind: "attached", keywords: [], power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), perCount: count, ifCreature: true };
  }
  // Ichthyomorphosis, Noggle the Mind : « Enchanted creature loses all abilities and is a blue Fish with base power and toughness 0/1. » (sans « creature » : seuls ses types de créature changent).
  if ((m = /^enchanted creature (?:loses all abilities and )?is an? (?:(white|blue|black|red|green|colorless)(?: and (white|blue|black|red|green))? )?(\w+) (artifact )?(creature )?with base power and toughness (\d+)\/(\d+)(?: named (.+?))?(?: and has (\w+))?(, and it loses all other abilities, card types, and creature types)?$/i.exec(l))) {
    if (!/loses all abilities/i.test(l) && !m[10]) return null;
    if (!m[5] && (m[4] || !/loses all abilities/i.test(l))) return null;
    const subtype = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
    const keyword = m[9] ? m[9].charAt(0).toUpperCase() + m[9].slice(1).toLowerCase() : null;
    return {
      kind: "becomes",
      typeLine: `${m[4] ? "Artifact " : ""}Creature — ${subtype}`,
      power: m[6]!,
      toughness: m[7]!,
      keywords: keyword ? [keyword] : [],
      ...(!m[5] ? { keepTypes: true } : {}),
      ...(m[1] ? { colors: /^colorless$/i.test(m[1]) ? [] : [COLOR_WORDS[m[1].toLowerCase()]!, ...(m[2] ? [COLOR_WORDS[m[2].toLowerCase()]!] : [])] } : {}),
      ...(m[8] ? { name: m[8] } : {}),
    };
  }
  // Tezzeret's Touch, Mightstone's Animation, Puppet Crafting : « Enchanted artifact is a [Construct] creature with base power and toughness 5/5 in addition to its other types. » (couches 4 et 7b).
  if ((m = /^enchanted (?:artifact|permanent) is an? (?:([A-Za-z]+) )?creature with base power and toughness (\d+)\/(\d+) in addition to its other types$/i.exec(l))) {
    return { kind: "attached", keywords: [], power: 0, toughness: 0, basePT: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) }, addCardTypes: ["Creature"], ...(m[1] ? { addTypes: [capitalize(m[1])] } : {}) };
  }
  // Cursed Role (111.10j) : « Enchanted creature has base power and toughness 1/1. »
  if ((m = /^enchanted creature has base power and toughness (\d+)\/(\d+)$/i.exec(l))) {
    return { kind: "attached", keywords: [], power: 0, toughness: 0, basePT: { power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) } };
  }
  // Lignify : « Enchanted creature is a Treefolk with base power and toughness 0/4 and loses all abilities. »
  if ((m = /^enchanted creature is an? (\w+) with base power and toughness (\d+)\/(\d+) and loses all abilities$/i.exec(l))) {
    return { kind: "becomes", typeLine: `Creature — ${capitalize(m[1]!)}`, power: m[2]!, toughness: m[3]!, keywords: [], keepTypes: true };
  }
  // Baldin, Doran, Bark of Doran : « [During your turn,] each creature [you control] assigns combat damage equal to its toughness rather than its power » (510.1a).
  const byToughness = /^(?:(during your turn), )?each creature( you control)?( with toughness greater than its power)? assigns combat damage equal to its toughness rather than its power$/i.exec(l);
  if (byToughness) {
    const filter = parsePermanentSubject(byToughness[2] ? "creatures you control" : "creatures on the battlefield");
    if (filter) return { kind: "anthem", filters: [filter], keywords: [byToughness[3] ? ASSIGNS_TOUGHNESS_IF_GREATER : ASSIGNS_TOUGHNESS], power: 0, toughness: 0, ...(byToughness[1] ? { when: { kind: "self", state: "yourTurn" } as const } : {}) };
  }
  if (/^as long as (?:equipped|enchanted) creature's toughness is greater than its power, it assigns combat damage equal to its toughness rather than its power$/i.test(l)) return { kind: "attached", keywords: [ASSIGNS_TOUGHNESS_IF_GREATER], power: 0, toughness: 0 };
  if (/^(?:equipped|enchanted) creature assigns combat damage equal to its toughness rather than its power$/i.test(l)) return { kind: "attached", keywords: [ASSIGNS_TOUGHNESS], power: 0, toughness: 0 };
  // Gauntlets of Light, Treefolk Umbra : « Enchanted creature gets +0/+2 and assigns combat damage equal to its toughness rather than its power » (510.1a).
  if ((m = /^(?:equipped|enchanted) creature gets ([+-]\d+)\/([+-]\d+) and assigns combat damage equal to its toughness rather than its power$/i.exec(l))) return { kind: "attached", keywords: [ASSIGNS_TOUGHNESS], power: Number(m[1]), toughness: Number(m[2]) };
  // Streetwise Negotiator : « This creature assigns combat damage equal to its toughness rather than its power ».
  if (/^(?:~|this creature) assigns combat damage equal to its toughness rather than its power$/i.test(l)) return { kind: "anthem", filters: [{ types: [], whose: "all", self: true }], keywords: [ASSIGNS_TOUGHNESS], power: 0, toughness: 0 };
  // Arcades, the Strategist : « Each creature you control with defender assigns combat damage equal to its toughness rather than its power and can attack as though it didn't have defender ».
  if ((m = /^each creature you control with defender assigns combat damage equal to its toughness rather than its power and can attack as though it didn't have defender$/i.exec(l))) {
    const filter = parsePermanentSubject("creatures you control with defender");
    if (filter) return { kind: "anthem", filters: [filter], keywords: [ASSIGNS_TOUGHNESS, CAN_ATTACK_DESPITE_DEFENDER], power: 0, toughness: 0 };
  }
  // Palace Guard, Night Market Guard : « ~ can block any number of creatures », « ~ can block an additional creature each combat » (509.1a, `blockLimit`).
  // Foriysian Totem : « As long as ~ is a creature, it can block … » : seule une créature bloque, la condition est toujours remplie.
  if ((m = /^(?:~|as long as ~ is a creature, it) (can block (?:an additional (?:[a-z-]+ )?creatures?|any number of creatures))(?: each combat)?$/i.exec(l))) {
    const k = blockMoreKeyword(m[1]!);
    if (k) return { kind: "anthem", filters: [{ types: [], whose: "all", self: true }], keywords: [k], power: 0, toughness: 0 };
  }
  // Kemba's Legion : « … for each Equipment attached to this creature ».
  if ((m = /^~ (can block an additional (?:[a-z-]+ )?creatures?) each combat for each (.+)$/i.exec(l))) {
    const n = extraBlocksOf(blockMoreKeyword(m[1]!) ?? "");
    const per = parseCount(m[2]!);
    if (n && per) return { kind: "extraBlocks", n, per };
  }
  const layered = parseLayered(l);
  if (layered) return layered;
  if (/^(?:equipped|enchanted) creature can attack as though it had haste$/i.test(l)) return { kind: "attackAsHaste" };
  if (/^you control enchanted (?:creature|permanent|artifact|land|planeswalker|enchantment|equipment|artifact creature)$/i.test(l)) return { kind: "controlAttached" };
  // Fealty to the Realm : « The monarch controls enchanted creature » (couche 2 : le contrôleur suit le monarque).
  if (/^the monarch controls enchanted (?:creature|permanent)$/i.test(l)) return { kind: "controlAttached", monarch: true };
  // Obligations de blocage (509.1c) : Lure (« All creatures able to block enchanted creature do so »), « ~ must be blocked if able ».
  if (/^all creatures able to block (?:equipped|enchanted) creature do so$/i.test(l)) return { kind: "attached", keywords: [ALL_MUST_BLOCK], power: 0, toughness: 0 };
  if (/^(?:equipped|enchanted) creature must be blocked (?:each combat )?if able$/i.test(l)) return { kind: "attached", keywords: [MUST_BE_BLOCKED], power: 0, toughness: 0 };
  if (/^(?:equipped|enchanted) creature blocks each combat if able$/i.test(l)) return { kind: "attached", keywords: [BLOCKS_EACH_COMBAT], power: 0, toughness: 0 };
  if (/^all creatures able to block ~ do so$/i.test(l)) return { kind: "combatDuty", duty: ALL_MUST_BLOCK };
  if (/^~ must be blocked (?:each combat )?if able$/i.test(l)) return { kind: "combatDuty", duty: MUST_BE_BLOCKED };
  if (/^~ must be blocked by exactly one creature if able$/i.test(l)) return { kind: "combatDuty", duty: MUST_BE_BLOCKED_BY_ONE };
  if (/^~ blocks each combat if able$/i.test(l)) return { kind: "combatDuty", duty: BLOCKS_EACH_COMBAT };
  if (/^~ attacks each combat if able$/i.test(l)) return { kind: "combatDuty", duty: ATTACKS_EACH_COMBAT };
  if (/^~ attacks or blocks each combat if able$/i.test(l)) return { kind: "attacksOrBlocks" };
  if (/^if damage would be dealt to ~, prevent that damage and an opponent of your choice gains control of it$/i.test(l)) return { kind: "preventSelfGiveControl" };
  // Capacités données entre guillemets (613.1f, couche 6) : « Enchanted creature has "{T}: Draw a card." », « Enchanted land has "{T}: …" »,
  // « Equipped creature gets +1/+1 and has flying and "…" ». La capacité est celle du permanent qui la reçoit (« this creature » : lui) ;
  // `parsePermanentAbilities` vérifie qu'elle est lue (sinon la ligne reste non gérée).
  if (!opts.noQuoted && (m = /^(?:equipped|enchanted) (creature|land|permanent|artifact) (.+")$/i.exec(l))) {
    const q = quotedGrants(m[2]!);
    if (q) {
      const g = q.rest ? grant(q.rest) : { keywords: [], power: 0, toughness: 0 };
      // Un terrain ou un artefact enchanté : seulement des capacités (pas de bonus de force, ni de mot-clé de créature).
      if (g && !g.perCount && !g.addTypes && (/^creature$/i.test(m[1]!) || (!g.power && !g.toughness && g.keywords.length === 0))) {
        return { kind: "attached", keywords: g.keywords, power: g.power, toughness: g.toughness, grantText: [...(g.grantText ?? []), ...q.quotes] };
      }
    }
  }
  // Javelin of Lightning, Quick-Draw Katana : « During your turn, equipped creature gets +2/+0 and has first strike. »
  if ((m = /^during your turn, ((?:equipped|enchanted) creature .+)$/i.exec(l))) {
    const inner = parseStaticLine(m[1]!, opts);
    return inner && inner.kind === "attached" && !inner.ifHost ? { ...inner, ifHost: { yourTurn: true } } : null;
  }
  // Caduceus : « As long as you have 30 or more life, equipped creature gets +5/+5 … » ; Abzan Runemark : « Enchanted creature has vigilance as long as you
  // control a black or green permanent » ; Favorable Destiny : « … as long as it's white » (l'hôte). Le pronom « it » ne désigne que l'hôte.
  {
    const devant = /^as long as ([^,]+), ((?:equipped|enchanted) creature (?:gets?|has|can't be blocked|can't block|can't attack)\b.*)$/i.exec(l);
    const derriere = devant ? null : /^((?:equipped|enchanted) creature (?:gets?|has|can't be blocked|can't block|can't attack)\b[^."]*?) as long as ([^."]+)$/i.exec(l);
    const [corps, texte] = devant ? [devant[2]!, devant[1]!] : derriere ? [derriere[1]!, derriere[2]!] : [undefined, ""];
    const hote = !devant ? /^it's (attacking|legendary|white|blue|black|red|green|an? (?:artifact|enchantment))$/i.exec(texte)?.[1]?.toLowerCase().replace(/^an? /, "") : undefined;
    const partie = !hote && /^(?:you|an opponent|~|this (?:equipment|aura)|there (?:are|is)) /i.test(texte) && !/\b(?:its?|equipped|enchanted)\b/i.test(texte) ? parseStaticCondition(texte.replace(/^this (?:equipment|aura)\b/i, "~")) : null;
    const ifHost = partie ? { cond: partie } : !hote ? null : hote === "attacking" ? { attacking: true } : hote === "legendary" ? { supertype: "Legendary" } : COLOR_WORDS[hote] ? { color: COLOR_WORDS[hote]! } : { type: hote };
    const inner = corps && ifHost ? parseStaticLine(corps, opts) : null;
    if (inner?.kind === "attached" && ifHost && !inner.ifHost && !inner.perCount) return { ...inner, ifHost };
  }
  // Ace's Baseball Bat : « As long as equipped creature is attacking, it has first strike and must be blocked by a Dalek if able. »
  if ((m = /^as long as (?:equipped|enchanted) creature is attacking, it (.+)$/i.exec(l))) {
    const g = grant(m[1]!);
    if (g) return { kind: "attached", ...g, ifHost: { attacking: true } };
  }
  // Combat Research : « As long as enchanted creature is legendary, it gets +1/+1 and has ward {1}. »
  if ((m = /^as long as (?:equipped|enchanted) creature is (legendary|an? ([A-Z][a-z]+)), it (.+)$/.exec(l.replace(/^As long/, "as long")))) {
    const g = grant(m[3]!.replace(/\bgets an additional /i, "gets "));
    if (g) return { kind: "attached", ...g, ifHost: m[2] ? { subtype: m[2] } : { supertype: "Legendary" } };
  }
  // Faith's Fetters, Silken Strength : « Enchanted permanent can't attack or block … » : la même lecture que pour une créature (613.4c ne touche que les créatures).
  if ((m = /^(?:equipped|enchanted) (?:creature|permanent|artifact(?= can't attack or block\b)) (.+)$/i.exec(l))) {
    // Enchanted River's Grasp : « Enchanted creature loses all abilities. » (613.1f)
    if (/^loses all abilities$/i.test(m[1]!)) return { kind: "attached", keywords: [], power: 0, toughness: 0, loseAll: true };
    // La capacité déclenchée donnée (« and "Whenever this creature … " ») est lue comme une capacité de l'équipement (voir triggers.ts).
    const g = grant(m[1]!.replace(/(?: and|,) "(?:When|Whenever|At) (?:this creature|~) [^"]+"\.?$/i, ""), true);
    return g ? { kind: "attached", ...g } : null;
  }
  // Kotori : « Vehicles you control have crew 2. »
  if ((m = /^(.+? you control) have crew (\d+)$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    if (filter) return { kind: "grantCrew", filter, crew: parseInt(m[2]!, 10) };
  }
  // Jeton Pilote : « This token crews Vehicles as though its power were 2 greater. »
  if ((m = /^(?:~|this token) (saddles mounts and )?crews vehicles as though its power were (\d+) greater$/i.exec(l))) return { kind: "crewBonus", amount: parseInt(m[2]!, 10), ...(m[1] ? { saddle: true } : {}) };
  return parseAnthem(l, opts.noQuoted);
}


export const BASIC_LAND_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"];


/** « Forest lands », « a Swamp », « artifacts » : les types de carte et les sous-types cités. */
function parseTypeWords(text: string): { types: string[]; subtypes: string[] } | null {
  const types: string[] = [];
  const subtypes: string[] = [];
  for (const raw of text.trim().split(/\s+/)) {
    const w = raw.toLowerCase();
    if (/^(an?|the)$/.test(w)) continue;
    const singular = w.replace(/s$/, "");
    if (PERMANENT_TYPES.includes(singular)) types.push(capitalize(singular));
    else if (/^[A-Z]/.test(raw) && !NOT_SUBTYPES.test(raw)) subtypes.push(singularSubtype(raw));
    else return null;
  }
  return { types, subtypes };
}


/** Les effets continus de types et de force et d'endurance de base sur un groupe (voir `layered`). */
function parseLayered(l: string): StaticAbility | null {
  let m: RegExpExecArray | null;
  // Humility : « All creatures lose all abilities and have base power and toughness 1/1. »
  if ((m = /^(.+?) lose all abilities and have base power and toughness (\d+)\/(\d+)$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], loseAbilities: true, basePT: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) } } : null;
  }
  // Toxicrene : « All lands have "{T}: Add one mana of any color" and lose all other abilities. »
  if ((m = /^(.+?) ha(?:s|ve) "(\{T\}: Add [^"]+?)\.?" and lose all other abilities$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], loseAbilities: true, grantText: [`${m[2]!}.`] } : null;
  }
  // Gemcutter Buccaneer : « Treasures you control are Equipment in addition to their other types and have "Equipped creature gets +2/+0," equip Pirate {1}, and equip {3}. »
  if ((m = /^(.+? you control) are Equipment in addition to their other types and have "(Equipped creature gets [+-]\d+\/[+-]\d+),?",? (equip [^,]+?(?: \{[^}]+\})+), and (equip (?:\{[^}]+\})+)$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, addTypes: ["Equipment"], grantText: [`${m[2]!}.`, m[3]!.replace(/^equip/, "Equip"), m[4]!.replace(/^equip/, "Equip")] } : null;
  }
  // Secret Arcade : « Nonland permanents you control and permanent spells you control are enchantments in addition to their other types. »
  if ((m = /^(.+?) and permanent spells you control are (artifacts|enchantments) in addition to their other types$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], addTypes: [/^artifacts$/i.test(m[2]!) ? "Artifact" : "Enchantment"], spellsToo: true } : null;
  }
  // Archetype of Finality, Archetype of Courage… : « Creatures your opponents control lose deathtouch and can't have or gain deathtouch. »
  if ((m = /^(.+?) lose ([a-z ]+?) and can't have or gain ([a-z ]+)$/i.exec(l)) && m[2]!.toLowerCase() === m[3]!.toLowerCase() && /^(?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate|flash)$/i.test(m[2]!)) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], loseKeywords: [m[2]!.toLowerCase()], forbid: true } : null;
  }
  // Opalescence, Starfield of Nyx : « [As long as …, ] each other non-Aura enchantment is a creature in addition to its other types and has base power and base toughness each equal to its mana value ».
  if ((m = /^(?:as long as ([^,]+), )?(.+?) (?:are|is) ((?:an? )?(?:artifact )?creatures?) in addition to (?:their|its) other types and (?:has|have) base power and base toughness each equal to (?:its|their) mana value$/i.exec(l))) {
    const when = m[1] ? parseStaticCondition(m[1]) : undefined;
    const filter = parsePermanentSubject(m[2]!);
    if (!filter || when === null) return null;
    return { kind: "layered", filters: [filter], addTypes: /artifact/i.test(m[3]!) ? ["Artifact", "Creature"] : ["Creature"], basePT: "manaValue", ...(when ? { when } : {}) };
  }
  // Maskwood Nexus : « Creatures you control are every creature type. The same is true for creature spells you control and creature cards you own
  // that aren't on the battlefield. » (couche 4 : Changelin ; sorts lancés : `everyCreatureTypeSpells`).
  if ((m = /^(.+?) are every creature type(\. The same is true for creature spells you control and creature cards you own that aren't on the battlefield)?\.?$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], everyCreatureType: true, ...(m[2] ? { sortsAussi: true } : {}) } : null;
  }
  // Mistform Ultimus : hors du champ de bataille, `RE_CHANGELIN` (604.3).
  if (/^~ is every creature type$/i.test(l)) return { kind: "layered", filters: [{ types: [], whose: "all", self: true }], everyCreatureType: true };
  // Arcane Adaptation : « Creatures you control are the chosen type in addition to their other types. The same is true for creature spells you control and creature
  // cards you own that aren't on the battlefield. » ; Conspiracy : sans « in addition », ce type remplace les autres (205.1a, 205.1b).
  if ((m = /^(.+?) are the chosen (?:creature )?type( in addition to their other (?:creature )?types)?(\. The same is true for creature spells you control and creature cards you own that aren't on the battlefield)?$/i.exec(l)) && (m[3] || !m[2] || /creature type/i.test(l))) {
    const filters = m[1]!.split(/ and (?=nontoken )/i).map((x) => parsePermanentSubject(x));
    if (!filters.every((x): x is PermFilter => !!x)) return null;
    return { kind: "layered", filters, addSubtypes: "chosen", ...(m[2] ? {} : { remplaceTypesCreature: true }), ...(m[3] ? { sortsAussi: true } : {}) };
  }
  // Dune Chanter : aussi les cartes de terrain que tu possèdes hors du champ de bataille.
  if ((m = /^lands you control and land cards you own that aren't on the battlefield are ([A-Z][a-z]+s) in addition to their other types$/i.exec(l))) {
    const words = parseTypeWords(m[1]!);
    const filter = parsePermanentSubject("lands you control");
    return words && filter && words.types.length === 0 && words.subtypes.length > 0 ? { kind: "layered", filters: [filter], addSubtypes: words.subtypes, cartesDeTerrainAussi: true } : null;
  }
  // « … are Forest lands in addition to their other types », « Each land is a Swamp in addition to its other land types ».
  if ((m = /^(?!.* base power and toughness )(.+?) (?:are|is) (.+?) in addition to (?:their|its) other (?:(?:land|creature) )?types$/i.exec(l))) {
    // Roaming Throne : « This creature is the chosen type in addition to its other types » (la source seule, couche 4).
    const filter: PermFilter | null = /^~$/.test(m[1]!) ? { types: [], whose: "all", self: true } : parsePermanentSubject(m[1]!);
    if (!filter) return null;
    if (/^every basic land type$/i.test(m[2]!)) return { kind: "layered", filters: [filter], addSubtypes: "basicLandTypes" };
    if (/^the chosen type$/i.test(m[2]!)) return { kind: "layered", filters: [filter], addSubtypes: "chosen" };
    const words = parseTypeWords(m[2]!);
    if (!words || words.types.length + words.subtypes.length === 0) return null;
    return { kind: "layered", filters: [filter], ...(words.types.length > 0 ? { addTypes: words.types } : {}), ...(words.subtypes.length > 0 ? { addSubtypes: words.subtypes } : {}) };
  }
  // « Non-Archon creatures have base power and toughness 3/3 (and are Juggernauts in addition to their other creature types) ».
  if ((m = /^(.+?) have base power and toughness (\d+)\/(\d+)(?: and are (.+?) in addition to their other (?:creature )?types)?$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    if (!filter) return null;
    const words = m[4] ? parseTypeWords(m[4]) : { types: [], subtypes: [] };
    if (!words) return null;
    return { kind: "layered", filters: [filter], basePT: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) }, ...(words.subtypes.length > 0 ? { addSubtypes: words.subtypes } : {}) };
  }
  // Blood Moon : « Nonbasic lands are Mountains. »
  if ((m = /^(.+?) are (Plains|Islands|Swamps|Mountains|Forests)$/.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], setSubtypes: [singularSubtype(m[2]!)] } : null;
  }
  return null;
}


export const cache = new Map<string, StaticAbility[]>();


/** Les effets statiques reconnus d'une face. */
export function parseStatics(oracleText: string, cardName: string): StaticAbility[] {
  const key = `${cardName}\u0000${oracleText}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const result: StaticAbility[] = [];
  const sansNommees = oracleText.includes('"') ? oracleText.split("\n").map((l) => marquerLeDonneur(l, cardName)).map((l) => capaciteNommantLEquipement(l, cardName)?.[0] ?? l).join("\n") : oracleText;
  // Une ligne que ses synonymes réécrivent d'office (Relic Axe : « If it's a Warrior, it gets +2/+1 instead ») : les capacités statiques de la forme réécrite, comme `parsePermanentAbilities`.
  const lignes = oracleLines(selfToTilde(expandKeywordReminders(sansNommees), cardName)).flatMap((l) => rewriteLineForced(l) ?? [l]);
  for (const line of lignes) {
    // 719.3c : « Solved — X » ne vaut que pour une Affaire résolue.
    const resolue = /^Solved\s*[—–-]\s*(.+)$/i.exec(line);
    if (resolue) {
      result.push(...(sousCondition(parseStatics(resolue[1]!, cardName), { kind: "self", state: "solved" }) ?? []));
      continue;
    }
    if (/^To solve\s*[—–-]/i.test(line)) continue;
    const stripped = stripAbilityWord(line);
    const pair = parseStaticPair(stripped);
    if (pair) { result.push(...pair); continue; }
    const s = remplacementDonne(stripped, (x) => parseStaticLine(x)) ?? parseStaticLine(stripped);
    const tantQue = s ? null : lireStatiquesEnDernier(stripped, (x) => parseStaticLine(x));
    if (tantQue) { result.push(...tantQue); continue; }
    if (s) result.push(s);
    // Liste de mots-clés où le toxique (702.164) est un élément : « Trample, toxic 1 » (Contaminant Grafter), « Menace, toxic 1 » (Vishgraz).
    const toxicInList = !s ? /^(?:[a-z]+(?: [a-z]+)?, )+(?:and )?toxic (\d+)$/i.exec(stripped) : null;
    if (toxicInList) result.push({ kind: "toxic", n: parseInt(toxicInList[1]!, 10) });
    // Windcrag Siege : « As ~ enters, choose Mardu or Jeskai. • Mardu — <doubleur> • Jeskai — … » : le doubleur de déclenchement
    // d'une option ne compte que si elle a été choisie en arrivant (`onlyChosen`, comparé au `chosenType` du permanent).
    const choice = /^As .+? enters, choose [A-Z][A-Za-z]+ or [A-Z][A-Za-z]+\.\s*(•.+)$/.exec(stripped);
    if (choice) {
      for (const bullet of choice[1]!.split("•").map((b) => b.trim()).filter(Boolean)) {
        const opt = /^([A-Z][A-Za-z]+) — (.+)$/.exec(bullet);
        const st = opt ? parseStaticLine(opt[2]!.trim()) : null;
        if (st?.kind === "triggerDoubler") result.push({ ...st, onlyChosen: opt![1]! });
      }
    }
  }
  cache.set(key, result);
  return result;
}

/** Un nombre écrit en chiffres ou en lettres (« 1 », « one »). */
function nombre(w: string): number | undefined {
  return /^\d+$/.test(w) ? parseInt(w, 10) : NUMBER_WORDS[w.toLowerCase()];
}

/** Valeur d'une caractéristique définie : « the number of … », « your life total », « twice … », « 1 plus … », « the greatest mana value among … ». */
function cdaCount(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/^the total number of /i, "the number of ");
  if ((m = /^twice (.+)$/i.exec(t))) {
    const c = cdaCount(m[1]!);
    return c ? { kind: "sum", parts: [c, c] } : null;
  }
  if ((m = /^(\w+) plus (the number of .+)$/i.exec(t)) && nombre(m[1]!) !== undefined) {
    const c = cdaCount(m[2]!);
    return c ? { kind: "sum", parts: [{ kind: "fixed", n: nombre(m[1]!)! }, c] } : null;
  }
  return parseNombre(t);
}


/**
 * Taxe d'attaque d'un défenseur (508.1h) : « [As long as …, ] [Domain — ] (nonblack) creatures can't attack you [or planeswalkers you control] unless their
 * controller pays {2} | 2 life for each creature they control that's attacking you | for each of those creatures[, where X is …] ».
 */
function readTax(l: string): StaticAbility | null {
  const m =
    /^(?:[A-Z][a-z]+ — )?(?:as long as (.+?), )?(?:each )?((?:non)?[a-z]+ creatures?|creatures?(?: with .+?)?) can't attack (you|you or planeswalkers you control|planeswalkers you control) unless (?:their|its) controller pays (\{(\d+|X|[WUBRG]\/P)\}|(\d+) life)(?: for each (?:creature they control that's attacking (?:you|a planeswalker you control)|of those creatures))?(?:, where X is (the number of (?:enchantments you control|basic land types among lands you control|counters on that creature)))?$/i.exec(
      l,
    );
  if (!m || !(/ for each /i.test(l) || m[7])) return null;
  const when = m[1] ? parseStaticCondition(m[1].replace(/^(?:~|this creature)\b/i, "it")) : undefined;
  if (m[1] && !when) return null;
  const subject = /^creatures$/i.test(m[2]!) ? undefined : parsePermanentSubject(`all ${m[2]!.replace(/^creature /i, "creatures ")}`);
  if (subject === null) return null;
  const scope = /^you$/i.test(m[3]!) ? "player" : /^you or/i.test(m[3]!) ? "both" : "planeswalkers";
  const extra = { scope, ...(subject ? { filter: subject } : {}), ...(when ? { when } : {}) } as const;
  if (m[6]) return { kind: "attackTax", amount: 0, life: parseInt(m[6], 10), ...extra };
  const sym = m[5]!.toUpperCase();
  if (sym === "X") {
    const x = m[7]?.toLowerCase();
    const amount = x?.includes("enchantments") ? "enchantments" : x?.includes("basic land types") ? "domain" : x?.includes("counters") ? "counters" : null;
    return amount ? { kind: "attackTax", amount, ...extra } : null;
  }
  if (/\/P$/.test(sym)) return { kind: "attackTax", amount: 0, mana: `{${sym}}`, ...extra };
  return { kind: "attackTax", amount: parseInt(sym, 10), ...extra };
}
