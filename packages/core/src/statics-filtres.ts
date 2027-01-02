import { blockMoreKeyword, CANT_BE_SACRIFICED, CAN_BLOCK_ANY, extraBlocksOf, ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, CAN_ATTACK_DESPITE_DEFENDER, CANT_ATTACK, CANT_ATTACK_SOURCE_CONTROLLER, CANT_ATTACK_SOURCE_CONTROLLER_ONLY, CANT_BE_BLOCKED, CANT_BLOCK, GOADED, MUST_BE_BLOCKED, mustBeBlockedBy, mustBeBlockedBySubtype, CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, keywordList, keywordReminderLines, NUMBER_WORDS } from "./text.js";
import { CANT_CREW, estRestriction, restrictionKeyword } from "./restrictions-combat.js";
import { estInterditObjet, interditObjetKeyword } from "./interdits-objet.js";
import { type BlockerMatch, type CountSpec, type PermFilter, type StaticAbility } from "./statics-types.js";
import { numberOf, parseStaticCondition } from "./statics-conditions.js";
import { typeLineHasCreatureType } from "./statics-couts.js";
import { RE_CARTES_EN_MAIN, RE_CREATURES_DU_GROUPE, RE_SUR_LE_CHAMP, RE_CARTES_PIOCHEES_CE_TOUR, RE_LE_NOMBRE_DE } from "./motifs-quantites.js";
import { parseDecompte, parseNombre, parseValeur, parseChez } from "./statics-decomptes.js";
import { RE_SEPARATEUR_LISTE } from "./motifs-phrases.js";

export const COLOR_WORDS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

export const PERMANENT_TYPES = ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"];

/** Pluriels irréguliers des types de créature. */
const IRREGULAR_PLURALS: Record<string, string> = { heroes: "Hero", elves: "Elf", dwarves: "Dwarf", wolves: "Wolf", werewolves: "Werewolf", fungi: "Fungus", homunculi: "Homunculus", mice: "Mouse", octopi: "Octopus", pegasi: "Pegasus", cacti: "Cactus", aurochs: "Aurochs", allies: "Ally", kavus: "Kavu", caribous: "Caribou", oxen: "Ox", lammasus: "Lammasu" };


export function capitalize(w: string): string {
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}


/** « Zombies » → « Zombie », « Elves » → « Elf », « Sphinxes » → « Sphinx ». */
export function singularSubtype(word: string): string {
  const low = word.toLowerCase();
  if (IRREGULAR_PLURALS[low]) return IRREGULAR_PLURALS[low]!;
  if (/(x|ch|sh|us)es$/.test(low)) return capitalize(low.slice(0, -2));
  // « Harpies » → « Harpy », mais « Zombies », « Faeries » ; « Plains », « Pegasus », « Cyclops » sont déjà au singulier.
  if (/ies$/.test(low) && !/^(?:zombies|faeries)$/.test(low)) return capitalize(`${low.slice(0, -3)}y`);
  if (/uss$/.test(low)) return capitalize(low.slice(0, -1));
  if (/us$|^(?:plains|cyclops|astartes|thalakos)$/.test(low)) return capitalize(low);
  if (/s$/.test(low) && !/ss$/.test(low)) return capitalize(low.slice(0, -1));
  return capitalize(low);
}


/** Un mot qui ne peut pas être un type de créature : on renonce plutôt que de deviner. */
export const NOT_SUBTYPES = /^(attacking|unblocked|blocking|tapped|untapped|enchanted|equipped|modified|multicolored|colorless|monocolored|face-down|cards?|spells?|players?|opponents?|this|that|with|without|each|all|another|target)$/i;


/**
 * « other legendary creatures », « Horses », « nonland permanents », « creature token » :
 * le groupe nominal devant « you control ». `whose` est fixé par l'appelant.
 */
export function parsePermanentGroup(text: string, whose: PermFilter["whose"]): PermFilter | null {
  // Goblin Mutant : « untapped creature with power 3 or greater ».
  const stat = / with (power|toughness) (\d+) or (greater|less)$/i.exec(text.trim());
  if (stat) {
    const base = parsePermanentGroup(text.trim().slice(0, stat.index), whose);
    return base && !base.stat ? { ...base, stat: { stat: stat[1]!.toLowerCase() as "power" | "toughness", cmp: stat[3]!.toLowerCase() === "greater" ? "ge" : "le", n: parseInt(stat[2]!, 10) } } : null;
  }
  // Tsabo's Web : « land with an activated ability that isn't a mana ability ».
  const activee = / with an activated ability that isn't a mana ability$/i.exec(text.trim());
  if (activee) {
    const base = parsePermanentGroup(text.trim().slice(0, activee.index), whose);
    return base ? { ...base, withNonManaActivated: true } : null;
  }
  let words = text.trim().split(/\s+/);
  const filter: PermFilter = { types: [], whose };
  if (words[0] && /^(other|another)$/i.test(words[0])) {
    filter.others = true;
    words = words.slice(1);
  }
  if (words.length === 0) return null;
  const noun = words[words.length - 1]!;
  const low = noun.toLowerCase();
  const nounType = low.replace(/s$/, "");
  if (PERMANENT_TYPES.includes(nounType)) filter.types.push(nounType);
  else if (low === "permanents" || low === "permanent") {
    /* tout permanent */
  } else if (low === "tokens" || low === "token") filter.token = true;
  else if (/^ring-bearers?$/.test(low)) filter.ringBearer = true;
  else if (low === "outlaws") filter.anySubtype = ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"];
  else if (/^[A-Z]/.test(noun) && !NOT_SUBTYPES.test(noun)) filter.subtype = singularSubtype(noun);
  else return null;
  for (const w of words.slice(0, -1)) {
    const lw = w.toLowerCase();
    if (lw === "legendary") filter.legendary = true;
    else if (lw === "nonlegendary") filter.nonlegendary = true;
    else if (lw === "nontoken") filter.nontoken = true;
    else if (lw === "nonbasic") filter.nonbasic = true;
    else if (lw === "snow") filter.snow = true;
    else if (lw === "nonsnow") filter.nonsnow = true;
    else if (lw === "basic") filter.basic = true;
    else if (/^non-[a-z]/i.test(w) && !filter.notSubtype) filter.notSubtype = capitalize(w.slice(4));
    else if (lw === "token") filter.token = true;
    else if (lw === "commander") filter.commander = true;
    else if (lw === "modified") filter.modified = true;
    // « Enchanted creatures you control » : un groupe (au pluriel) ; au singulier, c'est l'hôte de l'Aura.
    else if ((lw === "enchanted" || lw === "equipped") && low.endsWith("s")) filter[lw] = true;
    else if (lw === "multicolored") filter.multicolored = true;
    else if (lw === "colorless") filter.colorless = true;
    else if (lw === "monocolored") filter.monocolored = true;
    else if (lw === "goaded") filter.goaded = true;
    else if (lw === "historic") filter.historic = true;
    else if (lw === "face-down") filter.faceDown = true;
    else if (lw === "face-up") filter.faceDown = false;
    else if (lw === "attacking") filter.attacking = true;
    else if (lw === "unblocked") filter.unblocked = true;
    else if (lw === "blocking") filter.blocking = true;
    else if (lw === "transformed") filter.transforme = true;
    else if (lw === "tapped") filter.tapped = true;
    else if (lw === "untapped") filter.untapped = true;
    else if (COLOR_WORDS[lw]) (filter.colors ??= []).push(COLOR_WORDS[lw]!);
    else if (lw.startsWith("non") && COLOR_WORDS[lw.slice(3)]) (filter.notColors ??= []).push(COLOR_WORDS[lw.slice(3)]!);
    else if (PERMANENT_TYPES.includes(lw)) filter.types.push(lw);
    else if (lw.startsWith("non") && PERMANENT_TYPES.includes(lw.slice(3))) (filter.notTypes ??= []).push(lw.slice(3));
    else if (/^[A-Z]/.test(w) && !NOT_SUBTYPES.test(w) && !filter.subtype) filter.subtype = capitalize(w);
    else return null;
  }
  return filter;
}


/** « artifact creatures », « Walls », « creatures with flying or reach », « black creatures » : le bloqueur visé, ou `null` si on ne sait pas le lire. */
export function parseBlockerMatch(text: string): BlockerMatch | null {
  // « black and/or red creatures » : l'une ou l'autre couleur.
  const t = text.trim().replace(/\b(white|blue|black|red|green) (?:and\/or|or|and) (?=(?:white|blue|black|red|green) creatures\b)/gi, "$1 ");
  const seul = parseUnBlockerMatch(t);
  if (seul) return seul;
  // Doorman, Skirk Shaman, Serpent of Yawning Depths : « Walls and/or creatures with flying », « Knights or Walls », « Krakens, Leviathans, and Serpents ».
  const parts = t.split(/,? and\/or |,? or (?!greater\b|less\b|reach\b)|, (?:and )?| and /i).filter(Boolean);
  if (parts.length < 2) return null;
  const lus = parts.map(parseUnBlockerMatch);
  return lus.every((x): x is BlockerMatch => !!x) ? { ou: lus } : null;
}

function parseUnBlockerMatch(t: string): BlockerMatch | null {
  const kw = /^(?:non-?\w+ )?creatures with ([a-z]+)(?: or ([a-z]+))?$/i.exec(t);
  if (kw) {
    const keywords = [kw[1]!, kw[2]].filter((k): k is string => !!k).map(capitalize);
    return keywords.every((k) => ["Flying", "Reach", "Defender", "Menace", "Haste", "Trample", "Vigilance", "Deathtouch", "Lifelink", "Shadow", "Horsemanship"].includes(k)) ? { filter: { types: ["creature"], whose: "all" }, keywords } : null;
  }
  if (/^creatures with greater power$/i.test(t)) return { filter: { types: ["creature"], whose: "all" }, plusForte: true };
  // Pompous Gadabout : « creatures that don't have a name » : les créatures face cachée (708.2a).
  if (/^creatures that don't have a name$/i.test(t)) return { filter: { types: ["creature"], whose: "all", faceDown: true } };
  // Kor Castigator : « Eldrazi Scions » (les deux types à la fois).
  const deux = /^([A-Z][a-z]+) ([A-Z][a-z]+)s$/.exec(t);
  if (deux) return { filter: { types: [], whose: "all", subtype: deux[2]!, aussiSousType: deux[1]! } };
  if (/^creatures the monarch controls$/i.test(t)) return { filter: { types: ["creature"], whose: "all", monarchControls: true } };
  const filter = parsePermanentGroup(t, "all");
  if (!filter || !(filter.types.includes("creature") || filter.subtype || filter.token)) return null;
  return { filter };
}

/**
 * Les créatures d'une restriction de groupe : « Creatures », « White creatures and blue creatures », « Creatures without flying or islandwalk »,
 * « Creatures with bribery counters on them », « Creatures that are enchanted », « Boars you control », « Creatures you control with power or toughness 1 or less ».
 */
export function parseSujetsCombat(text: string): PermFilter[] | null {
  const t = text.trim().replace(/^(?:each|all) /i, "").replace(/^(creatures?)((?: .+)?) that(?:'s| are) (enchanted|equipped)$/i, (_m, c: string, ctl: string, e: string) => `${capitalize(e)} creatures${c ? ctl : ""}`);
  const stats = /^(.+) with power or toughness (\d+ or (?:greater|less))$/i.exec(t);
  if (stats) {
    const a = parseSujetsCombat(`${stats[1]!} with power ${stats[2]!}`);
    const b = parseSujetsCombat(`${stats[1]!} with toughness ${stats[2]!}`);
    return a && b ? [...a, ...b] : null;
  }
  const un = (x: string): PermFilter | null => {
    const direct = parsePermanentSubject(x);
    if (direct) return direct;
    const m = /^(.+?)( with(?:out)? .+)?$/i.exec(x)!;
    return /\b(?:control|controls|own|battlefield)\b/i.test(x) ? null : parsePermanentSubject(`${m[1]!} on the battlefield${m[2] ?? ""}`);
  };
  const estCreature = (f: PermFilter | null): f is PermFilter => !!f && (f.types.includes("creature") || !!f.subtype || !!f.commander);
  const seul = un(t);
  if (estCreature(seul)) return [seul];
  const ctl = /^(.+?) (you control|your opponents control)$/i.exec(t);
  const parts = (ctl ? ctl[1]! : t).split(/, (?:and )?| and /).filter(Boolean);
  if (parts.length < 2) return null;
  const lus = parts.map((p) => un(ctl ? `${p} ${ctl[2]!}` : p));
  return lus.every(estCreature) ? lus : null;
}


/** « creatures you control », « Zombies your opponents control », « creatures on the battlefield », « all creatures ». */
export function parsePermanentSubject(text: string): PermFilter | null {
  let m: RegExpExecArray | null;
  let t = text.trim().replace(/^each (?=.+ (?:you control|your opponents control|an opponent controls)\b)/i, "").replace(/^(non[a-z]+), (?=non)/i, "$1 ");
  // Case of the Stashed Skeleton : « suspected Skeletons you control ».
  const suspect = /^suspected (.+)$/i.exec(t);
  if (suspect) {
    const base = parsePermanentSubject(suspect[1]!);
    return base && { ...base, suspecte: true };
  }
  // Combadge : « creatures you control with a Communicator attached to them ».
  const porte = /^(.+) with an? ([A-Z][a-z]+) attached to (?:it|them)$/.exec(t);
  if (porte) {
    const base = parsePermanentSubject(porte[1]!);
    return base && !base.porte ? { ...base, porte: porte[2]! } : null;
  }
  // Thunderclap Wyvern : « creatures you control with flying », « creatures you control without flying or reach ».
  // Lovestruck Beast : « a 1/1 creature » (force et endurance exactes).
  const exactPT = /^(?:(an?|one) )?(\d+)\/(\d+) (.+)$/i.exec(t);
  if (exactPT) {
    const base = parsePermanentSubject(exactPT[4]!);
    const p = parseInt(exactPT[2]!, 10);
    const th = parseInt(exactPT[3]!, 10);
    return base && !base.exactPT ? { ...base, exactPT: { power: p, toughness: th } } : null;
  }
  // Chameleon Spirit, Lurebound Scarecrow : « permanents of the chosen color your opponents control » (« you control of the chosen color » : plus bas).
  const deCouleur = /^(.+?) of the chosen color (you control|your opponents control|on the battlefield)$/i.exec(t);
  if (deCouleur) {
    const base = parsePermanentSubject(`${deCouleur[1]!} ${deCouleur[2]!}`);
    return base && !base.chosenColor ? { ...base, chosenColor: true } : null;
  }
  // Shared Triumph, Plague Engineer : « [all] creatures of the chosen type [your opponents control] ».
  const duType = /^(?:(?:all|each) )?(.+?)(?: (your opponents control|on the battlefield))? of the chosen (?:creature )?type(?: (your opponents control|on the battlefield))?$/i.exec(t);
  if (duType && !/\byou (?:control|own)$/i.test(duType[1]!)) {
    const base = parsePermanentSubject(`${duType[1]!} ${duType[2] ?? duType[3] ?? "on the battlefield"}`);
    return base && !base.chosenType ? { ...base, chosenType: true } : null;
  }
  // Archangel of Strife : « creatures controlled by players who chose war » (choix fait pendant l'arrivée de la source, 607.2d).
  if ((m = /^(.+?) controlled by players who chose ([a-z]+)$/i.exec(t))) {
    const base = parsePermanentSubject(`${m[1]!} on the battlefield`);
    return base && !base.joueurAChoisi ? { ...base, joueurAChoisi: m[2]!.toLowerCase() } : null;
  }
  // « Commanders you control have protection from everything » (903.3).
  if (/^commanders you control$/i.test(t)) return { types: [], commander: true, whose: "you" };
  // Blast-Furnace Hellkite : « creatures attacking your opponents » (un joueur adverse, pas un planeswalker).
  if ((m = /^(.+?) attacking (?:your opponents|one of your opponents)$/i.exec(t))) {
    const base = parsePermanentSubject(`attacking ${m[1]!} on the battlefield`);
    return base && !base.attackingOpponents ? { ...base, attackingOpponents: true } : null;
  }
  // « Creatures with flying your opponents control » : le mot-clé avant le contrôleur.
  if ((m = /^(.+?) (with(?:out)? [a-z ]+?) (you control|your opponents control)$/i.exec(t)) && !/counter/i.test(m[2]!)) t = `${m[1]!} ${m[3]!} ${m[2]!}`;
  const statSuffix = / with (power|toughness) (\d+) or (greater|less)$/i.exec(t);
  if (statSuffix) {
    const base = parsePermanentSubject(t.slice(0, statSuffix.index));
    return base && !base.stat ? { ...base, stat: { stat: statSuffix[1]!.toLowerCase() as "power" | "toughness", cmp: statSuffix[3]!.toLowerCase() === "greater" ? "ge" : "le", n: parseInt(statSuffix[2]!, 10) } } : null;
  }
  const kwFilter = / (with|without) ((?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate|decayed|toxic|infect|flanking|wither|(?:island|swamp|forest|mountain|plains)walk)(?:(?:,| or|,? or) (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate|decayed|toxic|(?:island|swamp|forest|mountain|plains)walk))*)$/i.exec(t);
  if (kwFilter) {
    const base = parsePermanentSubject(t.slice(0, kwFilter.index));
    const keywords = kwFilter[2]!.toLowerCase().split(/,? or |, /).filter(Boolean);
    return base && !base.withKeyword ? { ...base, withKeyword: { keywords, ...(kwFilter[1]!.toLowerCase() === "without" ? { without: true } : {}) } } : null;
  }
  // Deathleaper, Terror Weapon : « creatures you control that entered this turn ».
  const enteredThisTurn = / that entered(?: the battlefield)?(?: under your control)? this turn$/i.exec(t);
  if (enteredThisTurn) {
    const base = parsePermanentSubject(t.slice(0, enteredThisTurn.index));
    return base && !base.enteredThisTurn ? { ...base, enteredThisTurn: true, ...(/under your control this turn$/i.test(t) ? { enteredUnder: true } : {}) } : null;
  }
  // « creatures you control with a +1/+1 counter on it ».
  const anyCounter = / with (an? counter|one or more counters|no counters|counters) on (?:it|them)$/i.exec(t);
  if (anyCounter) {
    const base = parsePermanentSubject(t.slice(0, anyCounter.index));
    return base ? { ...base, counters: /^no/i.test(anyCounter[1]!) ? "none" : "any" } : null;
  }
  const withCounter = / with (?:an? )?(\+1\/\+1|-1\/-1|[a-z]+) counters? on (?:it|them)$/i.exec(t);
  if (withCounter) {
    const base = parsePermanentSubject(t.slice(0, withCounter.index));
    return base ? { ...base, withCounter: withCounter[1]!.toLowerCase() } : null;
  }
  // Hero of the Dunes, Bello : « creatures you control with mana value 3 or less ».
  const valeur = / with mana value (\d+) or (greater|less)$/i.exec(t);
  if (valeur) {
    const base = parsePermanentSubject(t.slice(0, valeur.index));
    return base && !base.valeur ? { ...base, valeur: { cmp: /greater/i.test(valeur[2]!) ? "ge" : "le", n: parseInt(valeur[1]!, 10) } } : null;
  }
  if ((m = /^(.+?) with the greatest mana value$/i.exec(t.replace(/ on the battlefield (with the greatest mana value)$/i, " $1")))) {
    const base = parsePermanentSubject(`${m[1]!} on the battlefield`);
    return base ? { ...base, plusGrandeValeur: true } : null;
  }
  // Muraganda Petroglyphs : « Creatures with no abilities ».
  if (/^(?:all )?creatures(?: on the battlefield)? with no abilities$/i.test(t)) return { types: ["creature"], whose: "all", sansCapacite: true };
  // Ruxa : « Creatures you control with no abilities ».
  if (/^creatures you control with no abilities$/i.test(t)) return { types: ["creature"], whose: "you", sansCapacite: true };
  // Zinnia, Bess, Duskana : force et endurance de base (208.4b).
  if ((m = /^(.+?) with base (?:power (\d+)|power and toughness (\d+)\/(\d+))$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f && !f.base ? { ...f, base: m[2] !== undefined ? { power: parseInt(m[2], 10) } : { power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) } } : null;
  }
  // Boarded Window, Watchdog, Triarch Stalker : « Creatures attacking you », « Creatures attacking the last chosen player ».
  if ((m = /^(?:all )?creatures attacking (you|the last chosen player)$/i.exec(t))) return { types: ["creature"], whose: "all", attaque: /^you$/i.test(m[1]!) ? "source" : "choisi" };
  // Khorvath Brightflame : « Knights your team controls ».
  if ((m = /^(.+?) your team controls$/i.exec(t))) return parsePermanentGroup(m[1]!, "equipe");
  const sansMarqueur = / without an? (\+1\/\+1|-1\/-1|[a-z]+) counters? on (?:it|them)$/i.exec(t);
  if (sansMarqueur) {
    const base = parsePermanentSubject(t.slice(0, sansMarqueur.index));
    return base ? { ...base, sansMarqueur: sansMarqueur[1]!.toLowerCase() } : null;
  }
  // Folk Hero : « Commander creatures you own ».
  if (/^commander creatures you own$/i.test(t)) return { types: ["creature"], commander: true, owned: true, whose: "all" };
  // My Champion Stands Supreme : « Your commander has ward {2} » (903.3 : le commandant dont on est le propriétaire, quel que soit son contrôleur).
  if (/^(?:your commanders?|commanders you own)$/i.test(t)) return { types: [], commander: true, owned: true, whose: "all" };
  // Don Andres, the Renegade : « Each creature you control but don't own » (contrôlée, mais d'un autre propriétaire, 108.3).
  if ((m = /^(.+?) you control but don't own$/i.exec(t))) {
    const f = parsePermanentGroup(m[1]!, "you");
    return f ? { ...f, notOwned: true } : null;
  }
  if ((m = /^(.+?) you control( of the chosen type| of the chosen color)?$/i.exec(t))) {
    const f = parsePermanentGroup(m[1]!, "you");
    if (f && m[2]) { if (/color/i.test(m[2])) f.chosenColor = true; else f.chosenType = true; }
    return f;
  }
  if ((m = /^(.+?) (?:your opponents control|an opponent controls)$/i.exec(t))) return parsePermanentGroup(m[1]!, "opponents");
  if ((m = /^(.+?) enchanted player controls$/i.exec(t))) return parsePermanentGroup(m[1]!, "enchante");
  if ((m = RE_SUR_LE_CHAMP.exec(t))) return parsePermanentGroup(m[1]!, "all");
  if ((m = /^(?:all|each) (.+)$/i.exec(t))) return parsePermanentGroup(m[1]!, "all");
  // « Nonbasic lands », « Non-Archon creatures » : un groupe sans « you control » parle de tous les permanents.
  if (/^non-?[a-z]+ [a-z]+s$/i.test(t)) return parsePermanentGroup(t, "all");
  return null;
}


/**
 * La valeur de X : « the number of … », « the greatest power among creatures you control »,
 * « the total power of creatures you control ».
 */
export function parseXValue(text: string): CountSpec | null {
  return parseXValueDeBase(text) ?? parseValeur(text);
}

function parseXValueDeBase(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/\.$/, "");
  if ((m = RE_LE_NOMBRE_DE.exec(t))) return parseCount(m[1]!);
  if ((m = /^the (greatest|total) (power|toughness) (?:among|of) (.+)$/i.exec(t))) {
    const counted = /^other attacking creatures$/i.test(m[3]!) ? parseCount(m[3]!) : null;
    const f = counted?.kind === "permanents" ? counted.filter : parsePermanentSubject(m[3]!);
    if (!f || f.types.join() !== "creature") return null;
    return { kind: "power", filter: f, total: m[1]!.toLowerCase() === "total", ...(m[2]!.toLowerCase() === "toughness" ? { toughness: true } : {}) };
  }
  // Tangleweave Armor : « … among your commanders » (903.3e : où qu'ils soient, pas seulement sur le champ de bataille).
  if (/^the greatest mana value among your commanders$/i.test(t)) return { kind: "commanderManaValue" };
  // Sunderflock : « the greatest mana value among Elementals you control ».
  if ((m = /^the greatest mana value among (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { kind: "greatestManaValue", permanents: f } : null;
  }
  if ((m = /^the total mana value of (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { kind: "manaValue", filter: f } : null;
  }
  return null;
}


/** Ce que l'on compte : « artifact you control », « color among permanents you control », « card in your hand ». */
export function parseCount(text: string): CountSpec | null {
  return parseCountDeBase(text) ?? parseDecompte(text);
}

function parseCountDeBase(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/\.$/, "");
  // Boneyard Mycodrax : « other creature cards in your graveyard » (la source exclue si elle y est).
  if ((m = /^other (.+ cards? in (?:your|all) graveyards?)$/i.exec(t))) {
    const c = parseCount(m[1]!);
    if (c?.kind === "graveyard") return { ...c, other: true };
  }
  // Whiplash, Captain America : « Equipment attached to him / her » = « attached to ~ ».
  if (/ attached to (?:him|her)$/i.test(t)) return parseCount(t.replace(/ attached to (?:him|her)$/i, " attached to ~"));
  // Sewer Nemesis : « cards in the chosen player's graveyard ».
  if (/^cards? in the chosen player's graveyard$/i.test(t)) return { kind: "graveyard", types: [], whose: "chosen" };
  if (RE_CARTES_EN_MAIN.test(t)) return { kind: "hand" };
  // Verazol : « for each mana spent to cast it » ; Clay Champion : « for each {G}{G} spent to cast it » (107.4).
  if (/^mana spent to cast (?:it|~|this creature)$/i.test(t)) return { kind: "manaSpentOnSelf" };
  if ((m = /^((?:\{[WUBRG]\})+) spent to cast (?:it|~|this creature)$/i.exec(t))) return { kind: "manaSpentOnSelf", symbols: [...m[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join("") };
  if (/^cards? exiled with (?:~|it)$/i.test(t)) return { kind: "exiledWith" };
  if (/^(?:the )?greatest mana value among cards in exile$/i.test(t)) return { kind: "greatestExileMv" };
  // Jirina Kudro : « time you've cast a commander from the command zone this game ».
  if (/^times? you've cast (?:your|a) commander from the command zone this game$/i.test(t)) return { kind: "commanderCasts" };
  if (/^suspended cards? you own$/i.test(t)) return { kind: "suspended" };
  if (/^counters? among players and permanents$/i.test(t)) return { kind: "countersEverywhere" };
  // Maester Seymour : « the number of counters among creatures you control » (tous les genres de marqueurs : `*`).
  if ((m = /^(?:the number of )?(?:([a-z]+|\+1\/\+1|-1\/-1) )?counters among (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[2]!);
    if (f) return { kind: "countersAmong", counter: (m[1] ?? "*").toLowerCase(), filter: f };
  }
  if ((m = /^([a-z]+|\+1\/\+1|-1\/-1) counters? on (?:~|it|him|her|this [a-z]+)$/i.exec(t))) return { kind: "selfCounters", counter: m[1]!.toLowerCase() };
  // Hancock, Ghoulish Mayor : « the number of counters on ~ » (tous les genres de marqueurs).
  if (/^counters? on (?:~|it|him|her|this [a-z]+)$/i.test(t)) return { kind: "selfCounters", counter: "*" };
  if (/^kinds? of counters? on (?:~|it|him|her|this [a-z]+)$/i.test(t)) return { kind: "selfCounterKinds" };
  // Toxrill : « for each slime counter on them » (chaque permanent touché compte ses propres marqueurs).
  if ((m = /^([a-z]+) counters? on (?:them|each of them)$/i.exec(t))) return { kind: "ownCounters", counter: m[1]!.toLowerCase() };
  // Born to Drive : « for each creature and/or Vehicle you control ».
  // Butch DeLoria : « for each other Rogue and/or Snake you control ».
  if ((m = /^((?:other )?[a-z]+|(?:other )?[A-Z][a-z]+) and\/or ([A-Z][a-z]+) you control$/.exec(t))) {
    const f = parsePermanentSubject(`${m[1]!} you control`);
    return f ? { kind: "permanents", filter: { ...f, orSubtype: m[2]! } } : null;
  }
  // Multani, Yavimaya's Avatar : « for each land you control and each land card in your graveyard ».
  const andEach = /^(.+?) and each (.+)$/i.exec(t);
  if (andEach) {
    const parts = [parseCount(andEach[1]!), parseCount(andEach[2]!)];
    if (parts.every((p): p is CountSpec => !!p)) return { kind: "sum", parts };
  }
  // « the number of Elves you control plus the number of Elf cards in your graveyard ».
  const plus = /^(.+?) plus (?:the number of )?(.+)$/i.exec(t);
  if (plus) {
    const parts = [parseCount(plus[1]!), parseCount(plus[2]!)];
    return parts.every((p): p is CountSpec => !!p) ? { kind: "sum", parts } : null;
  }
  if ((m = /^([A-Z][a-z]+) cards? in (your|all) graveyards?$/.exec(t)) && !/^(Creature|Artifact|Enchantment|Land|Instant|Sorcery|Planeswalker)$/.test(m[1]!)) {
    return { kind: "graveyard", types: [], whose: m[2]!.toLowerCase() === "your" ? "you" : "all", subtype: m[1]! };
  }
  // Tomb Tyrant : « Zombie creature cards in your graveyard » (un sous-type et un type de carte).
  if ((m = /^([A-Z][a-z]+) (creature|artifact|enchantment|land) cards? in (your|all) graveyards?$/.exec(t)) && !/^(Creature|Artifact|Enchantment|Land|Instant|Sorcery|Planeswalker|Legendary|Token)$/.test(m[1]!)) {
    return { kind: "graveyard", types: [m[2]!], whose: m[3]!.toLowerCase() === "your" ? "you" : "all", subtype: m[1]! };
  }
  // Bedlam Reveler : « instant and sorcery cards in your graveyard » ; Ghalta-like : « noncreature, nonland cards in your graveyard ».
  if ((m = /^(instant|sorcery|creature|artifact|enchantment|land|planeswalker) (?:and|or|and\/or) (instant|sorcery|creature|artifact|enchantment|land|planeswalker) cards? in your graveyard$/i.exec(t))) {
    return { kind: "graveyard", types: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], whose: "you", anyOf: true };
  }
  if ((m = /^non(creature|land|artifact|enchantment)(?:, | and )non(creature|land|artifact|enchantment) cards? in your graveyard$/i.exec(t))) {
    return { kind: "graveyard", types: [], whose: "you", notTypes: [m[1]!.toLowerCase(), m[2]!.toLowerCase()] };
  }
  if (/^different mana values? among cards in your graveyard$/i.test(t)) return { kind: "graveyardManaValues" };
  // Eris, Roar of the Storm : « different mana value among instant and sorcery cards in your graveyard ».
  if ((m = /^different mana values? among ([a-z]+)(?: (?:and|or|and\/or) ([a-z]+))? cards in your graveyard$/i.exec(t)) && [m[1], m[2]].filter(Boolean).every((x) => ["creature", "artifact", "enchantment", "land", "instant", "sorcery", "planeswalker"].includes(x!.toLowerCase()))) {
    return { kind: "graveyardManaValues", types: [m[1]!, m[2]].filter((x): x is string => !!x).map((x) => x.toLowerCase()) };
  }
  // Sentry Bot : « creature attacking you ».
  if (/^creatures? attacking you$/i.test(t)) return { kind: "attackingYou" };
  // Cavern-Hoard Dragon : « the greatest number of artifacts an opponent controls ».
  if ((m = /^(?:the )?greatest number of (.+?) an opponent controls$/i.exec(t))) {
    const f = parsePermanentSubject(`${m[1]!} you control`);
    if (f) return { kind: "opponentMostPermanents", filter: f };
  }
  if (RE_CREATURES_DU_GROUPE.test(t)) return { kind: "party" };
  if ((m = /^([a-z]+) counters? (you|your opponents) have$/i.exec(t)) && !/^(?:\+1|-1)/.test(m[1]!)) {
    return { kind: "playerCounters", counter: m[1]!.toLowerCase(), whose: /^you$/i.test(m[2]!) ? "you" : "opponents" };
  }
  if (/^(?:the amount of life|1 life) you(?:'ve| have)? gained this turn$/i.test(t)) return { kind: "lifeGainedThisTurn" };
  // Abaddon the Despoiler : « the total amount of life your opponents have lost this turn ».
  if (/^the total (?:amount of )?life your opponents (?:have )?lost this turn$/i.test(t)) return { kind: "lifeLostBy", whose: "opponents" };
  if (/^the (?:amount of )?life you(?:'ve| have)? lost this turn$/i.test(t)) return { kind: "lifeLostThisTurn" };
  if (/^\{E\} you(?:'ve| have)? paid or lost this turn$/i.test(t)) return { kind: "energySpentThisTurn" };
  if (/^your life total$/i.test(t)) return { kind: "lifeTotal" };
  if (/^your commander's mana value$/i.test(t)) return { kind: "commanderManaValue" };
  if ((m = /^the (lowest|highest) life total among your opponents$/i.exec(t))) return { kind: "opponentLife", which: m[1]!.toLowerCase() as "lowest" | "highest" };
  if ((m = /^your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))?$/i.exec(t))) {
    const letter: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return { kind: "devotion", colors: [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => letter[c.toLowerCase()]!) };
  }
  if (/^the greatest amount of damage dealt by a source to a permanent or player this turn$/i.test(t)) return { kind: "plusGrandesBlessures" };
  if (/^differently named lands you control$/i.test(t)) return { kind: "namedLands" };
  if (RE_CARTES_PIOCHEES_CE_TOUR.test(t)) return { kind: "drawnThisTurn" };
  if ((m = /^(Auras?|Equipment)(?: and (Auras?|Equipment))? attached to (?:it|~)$/.exec(t))) {
    return { kind: "attached", subtypes: [m[1]!, m[2]].filter((s): s is string => !!s).map((s) => s.replace(/s$/, "")) };
  }
  if ((m = /^(the total power of )?(creatures?|[A-Z][a-z]+) that died (?:under (your|your opponents') control )?this turn$/.exec(t))) {
    const sub = /^creatures?$/.test(m[2]!) ? undefined : m[2]!.replace(/s$/, "");
    return { kind: "diedThisTurn", ...(m[3] ? { whose: m[3] === "your" ? "you" : "opponents" } : {}), ...(sub ? { subtype: sub } : {}), ...(m[1] ? { totalPower: true } : {}) };
  }
  if ((m = /^opponents? who (lost life|(?:was|were) dealt damage) this turn$/i.exec(t))) return { kind: "opponentsHurt", how: /^lost/i.test(m[1]!) ? "lostLife" : "dealtDamage" };
  // Strefan, Maurer Progenitor : « player who lost life this turn » ; Vivien's Stampede, Tymna the Weaver : « … dealt combat damage this turn ».
  if ((m = /^(players?|opponents?|your opponents) (?:who|that) (lost life|(?:was|were) dealt combat damage) this turn$/i.exec(t))) {
    return { kind: "playersHurt", how: /^lost/i.test(m[2]!) ? "lostLife" : "combatDamage", ...(/^players?$/i.test(m[1]!) ? {} : { opponents: true }) };
  }
  // Rampant Frogantua : « player who has lost the game ».
  if (/^players? who (?:has|have) lost the game$/i.test(t)) return { kind: "playersLost" };
  // Aetherflux Reservoir, Volcanic Torrent, Murmuration : « spell you've cast this turn ».
  if (/^spells? you(?:'ve| have) cast this turn$/i.test(t)) return { kind: "spellsCastThisTurn" };
  // Impending Flux : « spells you've cast from anywhere other than your hand this turn » (lancés depuis le cimetière, l'exil, le dessus de la bibliothèque…).
  if (/^spells? you(?:'ve| have) cast from anywhere other than your hand this turn$/i.test(t)) return { kind: "spellsCastThisTurn", notFromHand: true };
  // Altar of the Goyf, Deluge of Doom : « card types among cards in all graveyards / your graveyard » (205.2a).
  if ((m = /^card types? among cards in (your graveyard|all graveyards|your opponents' graveyards)$/i.exec(t))) return { kind: "graveyardTypes", ...(/^all/i.test(m[1]!) ? { all: true } : /opponents/i.test(m[1]!) ? { opponents: true } : {}) };
  // Golden Ratio, Celebrate the Harvest : « different power(s) among creatures you control ».
  if ((m = /^different powers? among (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f && f.types.join() === "creature" ? { kind: "distinctPowers", filter: f } : null;
  }
  // Gadrak : « nontoken creature that died this turn » ; Fresh Meat, Caller of the Claw : « (nontoken) creature put into your graveyard from the battlefield this turn ».
  if ((m = /^(nontoken )?creatures? (?:that died|(put) into your graveyard from the battlefield) this turn$/i.exec(t))) {
    return { kind: "diedThisTurn", ...(m[1] ? { nontoken: true } : {}), ...(m[2] ? { owned: true } : {}) };
  }
  // Wight of Precinct Six : « creature card in your opponents' graveyards ».
  if ((m = /^(creature|artifact|enchantment|land|instant|sorcery|planeswalker)? ?cards? in (?:your )?opponents' graveyards$/i.exec(t))) return { kind: "opponentsGraveyards", types: m[1] ? [m[1].toLowerCase()] : [] };
  // Wolfcaller's Howl : « your opponents with four or more cards in hand ».
  if ((m = /^(?:your )?opponents? with (\w+) or more cards in (?:their )?hand$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "opponentsHandAtLeast", min: numberOf(m[1]!)! };
  // Gimbal, Gremlin Prodigy : « differently named artifact tokens you control ».
  if ((m = /^differently named (.+)$/i.exec(t)) && !/^lands you control$/i.test(m[1]!)) {
    const f = parsePermanentSubject(m[1]!);
    if (f) return { kind: "namedPermanents", filter: f };
  }
  if (/^basic land types? among lands you control$/i.test(t)) return { kind: "domain" };
  if (/^opponents?(?: you have)?$/i.test(t)) return { kind: "opponents" };
  // Benediction of Moons : « for each player » (les joueurs encore en jeu).
  if (/^players?$/i.test(t)) return { kind: "joueurs" };
  // Melee (702.121a) : « opponent you attacked with a creature this combat » (combat en cours seulement).
  // Custodi Soulcaller : « players you attacked this combat » (on n'attaque que ses adversaires).
  if (/^(?:opponents?|players?) you attacked(?: with a creature)? this combat$/i.test(t)) return { kind: "opponents", attackedThisCombat: true };
  if (/^opponents? you attacked(?: this turn)?$/i.test(t)) return { kind: "opponents", attacked: true };
  if ((m = /^opponents? who (drew (\w+) or more cards|had (\w+) or more lands enter the battlefield under their control) this turn$/i.exec(t))) {
    const n = numberOf((m[2] ?? m[3])!);
    if (n !== undefined) return m[2] ? { kind: "opponents", drewAtLeast: n } : { kind: "opponents", landsAtLeast: n };
  }
  if (/^opponents? whose life totals? (?:is|are) less than half their starting life totals?$/i.test(t)) return { kind: "opponents", belowHalfStarting: true };
  if (/^creatures? that attacked this turn$/i.test(t)) return { kind: "permanents", filter: { types: ["creature"], whose: "all", attackedThisTurn: true } };
  if (/^attacking creatures?$/i.test(t)) return { kind: "permanents", filter: { types: ["creature"], whose: "all", attacking: true } };
  // Ghalta and Mavren : « the number of other attacking creatures » (sans la source).
  if (/^other attacking creatures?$/i.test(t)) return { kind: "permanents", filter: { types: ["creature"], whose: "all", attacking: true, others: true } };
  if ((m = /^((?:creature|artifact|enchantment|land|instant|sorcery|planeswalker) )?cards? in (your|all) graveyards?$/i.exec(t))) {
    return { kind: "graveyard", types: m[1] ? [m[1].trim().toLowerCase()] : [], whose: m[2]!.toLowerCase() === "your" ? "you" : "all" };
  }
  // Descend (Basking Capybara) : « four or more permanent cards in your graveyard » (carte de permanent : artefact, créature, enchantement, terrain, planeswalker ou bataille).
  if ((m = /^permanent cards? in (your|all) graveyards?$/i.exec(t))) {
    return { kind: "graveyard", types: ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"], whose: m[1]!.toLowerCase() === "your" ? "you" : "all", anyOf: true };
  }
  if ((m = /^colors? among (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { kind: "colors", filter: f } : null;
  }
  const f = parsePermanentSubject(t);
  return f ? { kind: "permanents", filter: f } : null;
}

const SPELL_TYPES = ["creature", "artifact", "enchantment", "instant", "sorcery", "planeswalker", "battle"];


/** « +1 », « -1 », « +X » (X vaut 1 : multiplié ensuite par le nombre compté). */
function ptValue(v: string): number {
  return /x$/i.test(v) ? (v.startsWith("-") ? -1 : 1) : parseInt(v, 10) || 0;
}


/**
 * Les capacités entre guillemets en fin de phrase : « has "A" », « has "A" and "B" », « gets +1/+1 and has flying and "A" ».
 * Rend le reste (« gets +1/+1 and has flying », vide si seulement des guillemets) et les textes, ou `null`.
 */
export function quotedGrants(text: string): { rest: string; quotes: string[] } | null {
  const quotes: string[] = [];
  let rest = text.trim();
  let q: RegExpExecArray | null;
  while ((q = /^(.*?)(?:,? and |, | )"([^"]+)"$/i.exec(rest))) {
    quotes.unshift(q[2]!);
    rest = q[1]!.trim();
  }
  if (quotes.length === 0 || rest.includes('"')) return null;
  // Ichormoon Gauntlet : les coûts de loyauté d'une capacité donnée s'écrivent entre crochets (« [0]: Proliferate », « [−12]: … ») : on les lit comme un coût de loyauté ordinaire.
  for (const [i, q] of quotes.entries()) quotes[i] = q.replace(/^\[([+−-]?(?:\d+|X))\]:/, "$1:");
  rest = rest.replace(/^ha(?:s|ve)$/i, "").replace(/,?(?: and)? ha(?:s|ve)$/i, "").trim();
  return { rest, quotes };
}


/** La dernière interdiction d'une phrase (« … and can't be enchanted by other Auras »). */
const INTERDIT_FINAL = /(?:^|,?(?: and)? )((?:can't (?:be the targets? of|be enchanted|be equipped|be turned face up|have|become untapped|phase out|transform)\b(?:(?! and can't ).)*|(?:its|their) activated abilities with \{T\} in their costs can't be activated))$/i;

/**
 * « gets +1/+1 », « has flying », « gets +1/+1 and has flying », « gets +1/+1 for each artifact you control »,
 * « get +X/+X, where X is the number of legendary creatures you control ».
 */
export function grant(text: string, allowLose = false, allowBase = allowLose): { keywords: string[]; power: number; toughness: number; perCount?: CountSpec; addTypes?: string[]; grantText?: string[]; lose?: string[]; basePT?: { power: number; toughness: number }; loseAll?: true } | null {
  let power = 0;
  let lose: string[] | undefined;
  let toughness = 0;
  let keywords: string[] = [];
  let perCount: CountSpec | undefined;
  // « gets an additional +1/+1 » (Divine Sacrament, Patriarch's Desire) : le bonus s'ajoute de toute façon (613.4c).
  let rest = text.trim().replace(/\ban additional (?=[+-]\d)/i, "");
  // Rope, Kithkin Armor, Aether Web : « …, has reach, and can't be blocked by more than one creature », « can block creatures with shadow as though … » (509.1b).
  rest = rest.replace(/,? and (?:it|they) (?=can't )/i, " and ").replace(/\battack each combat if able\b/i, "attacks each combat if able");
  // Spectral Shield, Blossombind, Serra Bestiary : « gets +0/+2 and can't be the target of spells », « can't become untapped and can't have counters put on it » (`interdits-objet.ts`).
  for (let q: RegExpExecArray | null; (q = INTERDIT_FINAL.exec(rest)); ) {
    const k = interditObjetKeyword(q[1]!);
    if (!k) break;
    keywords.push(k);
    rest = rest.slice(0, q.index).trim();
  }
  const restriction = /(?:^|,?(?: and)? )(can't be blocked (?:except )?by .+|can block (?:only|creatures) .+|can't attack alone|can't block (?!creatures you control)[^,]+)$/i.exec(rest);
  const restrictionKw = restriction ? restrictionKeyword(restriction[1]!) : null;
  if (restriction && restrictionKw) {
    keywords.push(restrictionKw);
    rest = rest.slice(0, restriction.index).trim().replace(/^(gets? [+-][^,]*), (ha(?:s|ve) [^,]+)$/i, "$1 and $2");
  }
  // Gigantiform, Stasis Field, Kasmina's Transmutation (hôte seulement, `allowLose`) : « [loses all abilities and] has base power and toughness 8/8 [and has trample] [, and loses all other abilities] » (couches 6 et 7b).
  let basePT: { power: number; toughness: number } | undefined;
  let loseAll = false;
  if (allowBase) {
    const bp = /^(loses all abilities and )?has base power and toughness (\d+)\/(\d+)(?:,? and (?=ha(?:s|ve) )|, (?=ha(?:s|ve) )|$)(.*)$/i.exec(rest);
    if (bp) {
      basePT = { power: parseInt(bp[2]!, 10), toughness: parseInt(bp[3]!, 10) };
      loseAll = !!bp[1];
      rest = bp[4]!.trim();
      const lost = /,?(?: and)? loses all other abilities$/i.exec(rest);
      if (lost) {
        loseAll = true;
        rest = rest.slice(0, lost.index).trim();
      }
    }
  }
  // Quantum Reduction : « gets -5/-0 and loses all abilities » (couches 6 et 7c).
  const perdTout = allowBase ? /,?(?: and)? loses all abilities$/i.exec(rest) : null;
  if (perdTout && !loseAll) {
    loseAll = true;
    rest = rest.slice(0, perdTout.index).trim();
  }
  // Revoke Privileges, Bound in Gold : « can't attack, block, or crew Vehicles » (702.122a).
  const equipage = /^can't attack, block, or crew vehicles$/i;
  // Faith's Fetters, Gelid Shackles : « …, and its activated abilities can't be activated (unless they're mana abilities) » (fin de phrase).
  const noActivate = /,?(?: and)? its activated abilities can't be activated( unless they're mana abilities)?$/i.exec(rest);
  if (noActivate) {
    keywords.push(noActivate[1] ? CANT_ACTIVATE_NONMANA : CANT_ACTIVATE);
    rest = rest.slice(0, noActivate.index).trim();
  }
  if (equipage.test(rest)) {
    keywords.push(CANT_CREW);
    rest = "can't attack or block";
  }
  // Provocation (701.15) : « Enchanted creature gets +2/+2 and is goaded » : provoquée par le contrôleur de la source.
  // The Sound of Drums : « Enchanted creature is goaded » (seul).
  const goaded = /(?:^|,?(?: and)? )(?:is|are) goaded$/i.exec(rest);
  if (goaded) {
    keywords.push(GOADED);
    rest = rest.slice(0, goaded.index).trim();
  }
  // Starforged Sword, Magebane Armor : « Equipped creature gets +2/+2 and loses flying » (couche 6, 613.1f).
  const loses = allowLose ? /,?(?: and)? loses? (flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible)$/i.exec(rest) : null;
  if (loses) {
    lose = [loses[1]!.toLowerCase()];
    rest = rest.slice(0, loses.index).trim();
  }
  // Vow of Duty : « gets +2/+2, has vigilance, and can't attack you or planeswalkers you control » (« you » : le contrôleur de l'Aura).
  // Assault Suit : « …, and can't be sacrificed » ; Commander's Plate : la protection contre les couleurs hors de l'identité du commandant.
  const intouchable = /,?(?: and)? can't be sacrificed$/i.exec(rest);
  if (intouchable) {
    keywords.push(CANT_BE_SACRIFICED);
    rest = rest.slice(0, intouchable.index).trim();
  }
  const horsIdentite = /,?(?: and)? has (protection from each color that's not in your commander's color identity)$/i.exec(rest);
  if (horsIdentite) {
    keywords.push(horsIdentite[1]!.toLowerCase());
    rest = rest.slice(0, horsIdentite.index).trim();
  }
  const cantYou = /,?(?: and)? can't attack you or planeswalkers you control$/i.exec(rest);
  if (cantYou) {
    keywords.push(CANT_ATTACK_SOURCE_CONTROLLER);
    rest = rest.slice(0, cantYou.index).trim().replace(/^(gets? [+-][^,]*), (ha(?:s|ve) [^,]+)$/i, "$1 and $2");
  }
  // Fealty to the Realm : « attacks each combat if able and can't attack you » (le joueur seul : ses planeswalkers restent attaquables).
  const cantYouOnly = /,?(?: and)? can't attack you$/i.exec(rest);
  if (cantYouOnly) {
    keywords.push(CANT_ATTACK_SOURCE_CONTROLLER_ONLY);
    rest = rest.slice(0, cantYouOnly.index).trim();
  }
  // Ace's Baseball Bat : « it has first strike and must be blocked by a Dalek if able ».
  const mustBlockedBy = /,?(?: and)? must be blocked by an? ([A-Z][\w-]*) if able$/.exec(rest);
  if (mustBlockedBy) {
    keywords.push(mustBeBlockedBy(mustBlockedBy[1]!));
    rest = rest.slice(0, mustBlockedBy.index).trim();
  }
  // Indrik Umbra : « gets +4/+4 and has first strike, and all creatures able to block it do so » ; Spirespine : « gets +4/+1 and blocks each combat if able ».
  const obligation = /(?:^|,?(?: and)? )(all creatures able to block it do so|blocks each combat if able)$/i.exec(rest);
  if (obligation) {
    keywords.push(/^all/i.test(obligation[1]!) ? ALL_MUST_BLOCK : BLOCKS_EACH_COMBAT);
    rest = rest.slice(0, obligation.index).trim();
  }
  // Colossus of Akros, Expedition Lookout, Infectious Bloodlust, Brotherhood Regalia : la restriction ou la permission en fin de phrase, après « has … ».
  const fin = /^((?:gets? |ha(?:s|ve) |can attack ).+?),? and (can attack as though (?:it|they) didn't have defender|attacks each combat if able|can't be blocked)$/i.exec(rest);
  if (fin) {
    keywords.push(/^can attack/i.test(fin[2]!) ? CAN_ATTACK_DESPITE_DEFENDER : /^attacks/i.test(fin[2]!) ? ATTACKS_EACH_COMBAT : CANT_BE_BLOCKED);
    rest = fin[1]!.trim().replace(/^(gets? [+-][^,]*), (ha(?:s|ve) [^,]+)$/i, "$1 and $2");
  }
  // High Ground, Iona's Blessing : « [gets +2/+2, has vigilance, and] can block an additional creature each combat » (509.1a, `blockLimit`).
  const blockMore = /(?:^|,?(?: and)? )(can block (?:an additional (?:[a-z-]+ )?creatures?|any number of creatures))(?: each combat)?$/i.exec(rest);
  const blockMoreKw = blockMore ? blockMoreKeyword(blockMore[1]!) : null;
  if (blockMore && blockMoreKw) {
    keywords.push(blockMoreKw);
    rest = rest.slice(0, blockMore.index).trim().replace(/^(gets? [+-][^,]*), (ha(?:s|ve) [^,]+)$/i, "$1 and $2");
  }
  // Predatory Impetus : « gets +3/+3, must be blocked if able, and is goaded ».
  const mustBlocked = /,?(?: and)? must be blocked if able$/i.exec(rest);
  if (mustBlocked) {
    keywords.push(MUST_BE_BLOCKED);
    rest = rest.slice(0, mustBlocked.index).trim();
  }
  // Raven Wings : « …, has flying, and is a Bird in addition to its other types » (couche 4 : un type de créature en plus).
  let addTypes: string[] | undefined;
  const addType = /,?(?: and)? (?:is|are) an? ([A-Z][a-z]+) in addition to its other types$/.exec(rest);
  if (addType) {
    addTypes = [addType[1]!];
    rest = rest.slice(0, addType.index).replace(/^(gets? [+-][^,]*), (ha(?:s|ve) )/i, "$1 and $2");
  }
  // « …, where X is the number of … » : à la fin de la phrase.
  const where = /^(.*), where X is (.+)$/i.exec(rest);
  if (where) {
    if (!/[+-]X\b/i.test(where[1]!)) return null;
    // Hedron Matrix : « Equipped creature gets +X/+X, where X is its mana value » (l'hôte ; 202.3).
    const c: CountSpec | null = allowLose && /^its mana value$/i.test(where[2]!) ? { kind: "valeurDe", objet: "hote", stat: "manaValue" }
      // Death's Approach : « … in its controller's graveyard » : le contrôleur de la créature enchantée.
      : allowLose && /\bits controller's\b/i.test(where[2]!) ? parseChez(where[2]!, "controleurHote") : parseNombre(where[2]!);
    // Un bonus de force égal à une force se lirait lui-même (couche 7c) : pas lu.
    if (!c || (c.kind === "valeurDe" && c.objet !== "exilee" && c.stat !== "manaValue")) return null;
    perCount = c;
    rest = where[1]!;
  }
  const pt = /^gets? ([+-](?:\d+|X))\/([+-](?:\d+|X))(?: for each (.+?))?(?: and ((?:ha(?:s|ve)|can't|can attack|attacks) .+))?$/i.exec(rest);
  if (pt) {
    if (/x/i.test(pt[1]! + pt[2]!) !== !!where) return null;
    power = ptValue(pt[1]!);
    toughness = ptValue(pt[2]!);
    if (pt[3]) {
      if (perCount) return null;
      // Knight of New Alara : « gets +1/+1 for each of its colors » (chaque permanent touché compte les siennes).
      const c: CountSpec | null = /^of its colors$/i.test(pt[3]) ? { kind: "ownColors" } : /^of its creature types, to a maximum of \d+$/i.test(pt[3]) ? { kind: "typesDeLObjet", max: parseInt(/\d+$/.exec(pt[3])![0], 10) } : parseCount(pt[3]);
      if (!c) return null;
      perCount = c;
    }
    rest = pt[4] ?? "";
  } else if (where) return null;
  // Whispersilk Cloak : « Equipped creature can't be blocked and has shroud. »
  const unblockable = /^can't be blocked(?: and (.+))?$/i.exec(rest);
  if (unblockable) {
    keywords.push(CANT_BE_BLOCKED);
    rest = unblockable[1] ?? "";
  }
  // Rolling Stones : « Wall creatures can attack as though they didn't have defender » (702.3b : le défenseur reste, il n'empêche plus d'attaquer).
  const despiteDefender = /^can attack as though (?:it|they) didn't have defender(?: and (.+))?$/i.exec(rest);
  if (despiteDefender) {
    keywords.push(CAN_ATTACK_DESPITE_DEFENDER);
    rest = despiteDefender[1] ?? "";
  }
  // Pacifism, Arrest… : « Enchanted creature can't attack or block », « gets +2/+2 and can't block », « attacks each combat if able ».
  const duty = /^(?:can't (attack|block)(?: or (attack|block))?|(attacks each combat if able))(?: and (.+))?$/i.exec(rest);
  if (duty) {
    if (duty[3]) keywords.push(ATTACKS_EACH_COMBAT);
    for (const w of [duty[1], duty[2]]) if (w) keywords.push(w.toLowerCase() === "attack" ? CANT_ATTACK : CANT_BLOCK);
    rest = duty[4] ?? "";
  }
  // Royal Role : « Enchanted creature gets +1/+1 and has ward {1} » : le Ward est une capacité donnée en texte (couche 6).
  let grantText: string[] | undefined;
  const equipGrant = /^(?:has|have) equip ((?:\{[^}]+\})+)$/i.exec(rest);
  if (equipGrant) {
    // Astor, Puresteel Paladin : « Equipment you control have equip {1} » : une capacité d'équipement donnée en texte (couche 6), en plus des siennes.
    grantText = [`Equip ${equipGrant[1]!}`];
    rest = "";
  }
  const ward = /^(?:has|have) ward ((?:\{[^}]+\})+)$/i.exec(rest);
  if (ward) {
    grantText = [`Ward ${ward[1]!}`];
    rest = "";
  }
  // Eldrazi Conscription : « Enchanted creature gets +10/+10 and has trample and annihilator 2 » : l'annihilateur est une capacité déclenchée donnée en texte (couche 6).
  const annihilator = /^(?:has|have) (?:(.+?)(?:,? and |, ))?annihilator (\d+)$/i.exec(rest);
  if (annihilator) {
    grantText = [...(grantText ?? []), `Annihilator ${annihilator[2]!}`];
    rest = annihilator[1] ? `has ${annihilator[1]}` : "";
  }
  if (rest) {
    const has = /^(?:has|have) (.+)$/i.exec(rest);
    if (!has) return null;
    // Sword of Truth and Justice : « has protection from white and from blue » = deux mots-clés de protection (702.16).
    const COLOR = "white|blue|black|red|green";
    keywords = [...keywords, ...keywordList(has[1]!.replace(new RegExp(`protection from (${COLOR}) and (?:from )?(${COLOR})`, "gi"), "protection from $1, protection from $2"))];
    if (keywords.some((k) => ![CANT_BE_SACRIFICED, CAN_ATTACK_DESPITE_DEFENDER, CANT_BE_BLOCKED, CANT_ATTACK, CANT_BLOCK, ATTACKS_EACH_COMBAT, CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, CANT_ATTACK_SOURCE_CONTROLLER, CANT_ATTACK_SOURCE_CONTROLLER_ONLY].includes(k) && !mustBeBlockedBySubtype(k) && k !== CAN_BLOCK_ANY && !extraBlocksOf(k) && !estRestriction(k) && !estInterditObjet(k) && k !== ALL_MUST_BLOCK && k !== BLOCKS_EACH_COMBAT && k !== MUST_BE_BLOCKED && k !== GOADED && !/^[a-z]+( [a-z]+)?$/.test(k) && !/^toxic \d+$/.test(k) && !/^protection from (?:white|blue|black|red|green|creatures|colorless|multicolored|monocolored|each color|the chosen color|the chosen card type|creatures of the chosen type|ring-bearers|everything|mana value \d+ or (?:less|greater)|each mana value among artifacts you control)$/.test(k) && !/^protection from [a-z]+s$/.test(k) && !new RegExp(`^hexproof from (?:${COLOR}|each of its colors)$`).test(k))) return null;
  }
  return { keywords, power, toughness, ...(perCount ? { perCount } : {}), ...(addTypes ? { addTypes } : {}), ...(grantText ? { grantText } : {}), ...(lose ? { lose } : {}), ...(basePT ? { basePT } : {}), ...(loseAll ? { loseAll: true as const } : {}) };
}


/**
 * Seigneurs : « Legendary creatures you control get +X/+X… », « Horses you control have haste »,
 * « You, planeswalkers you control, and other creatures you control have hexproof ».
 */
export function parseAnthem(line: string, noQuoted = false): StaticAbility | null {
  // Curse of Death's Hold : « Creatures enchanted player controls get -1/-1 » = celles du champ de bataille, puis de ce joueur.
  const maudites = /^([^"]+?) enchanted player controls (.+)$/i.exec(line);
  if (maudites) {
    const lu = parseAnthem(`${maudites[1]!} on the battlefield ${maudites[2]!}`, noQuoted);
    return lu?.kind === "anthem" && lu.filters.every((f) => f.whose === "all") ? { ...lu, filters: lu.filters.map((f) => ({ ...f, whose: "enchante" as const })) } : null;
  }
  // Jetmir, Nexus of Revels : « Creatures you control also get +1/+0 and have trample as long as … » (même effet sans « also »).
  line = line.replace(/^(.+? (?:you control|your opponents control)) also (gets? |ha(?:s|ve) )/i, "$1 $2");
  // Kaheera, the Orphanguard : « Each other creature you control that's a Cat, Elemental, or Beast gets … » = « Other Cats, Elementals, and Beasts you control get … ».
  // Auriok Steelshaper : « each creature you control that's a Soldier or a Knight gets +1/+1 » (sans « other »).
  const thatsA = /^[Ee]ach (other )?creature you control that's an? ([A-Z][a-z]+(?:, (?:or )?[A-Z][a-z]+)*(?:,? or (?:an? )?[A-Z][a-z]+)?) (gets? .+|ha(?:s|ve) .+)$/.exec(line);
  if (thatsA) {
    const names = thatsA[2]!.split(/,? or (?:an? )?|, /).filter(Boolean);
    if (names.length > 1) return parseAnthem(`${thatsA[1] ? "Other " : ""}${names.map((n) => `${n}s`).join(", ")} you control ${thatsA[3]!.replace(/^gets?/, "get").replace(/^has\b/, "have")}`, noQuoted);
  }
  // Silver-Fur Master : « Other Ninja and Rogue creatures you control get +1/+1 » = « Other Ninjas, Rogues you control get +1/+1 ».
  const etCreatures = /^(Other )?([A-Z][a-z]+) and ([A-Z][a-z]+) creatures you control (gets? .+|ha(?:s|ve) .+)$/.exec(line);
  if (etCreatures) return parseAnthem(`${etCreatures[1] ?? ""}${etCreatures[2]!}s, ${etCreatures[3]!}s you control ${etCreatures[4]!.replace(/^gets?/, "get").replace(/^has\b/, "have")}`, noQuoted);
  const horsTour = /^During turns other than yours, (.+)$/i.exec(line);
  if (horsTour) return parseAnthem(`${horsTour[1]!.replace(/\.$/, "")} as long as it's not your turn`, noQuoted);
  // « Creatures you control that are enchanted get +1/+1 » = « Enchanted creatures you control get +1/+1 ».
  line = line.replace(/^(creatures|permanents) you control that are (enchanted|equipped) /i, (_m, n: string, e: string) => `${e.charAt(0).toUpperCase()}${e.slice(1).toLowerCase()} ${n.toLowerCase()} you control `);
  // Prava of the Steel Legion : « During your turn, creature tokens you control get +1/+4 » (condition « c'est ton tour »).
  const duringTurn = /^During your turn, (.+)$/i.exec(line);
  if (duringTurn) return parseAnthem(`${duringTurn[1]!.replace(/\.$/, "")} as long as it's your turn`, noQuoted);
  // My Champion Stands Supreme : « Your commander has ward {2} » (verbe au pluriel pour la lecture commune ; sujet lu par `parsePermanentSubject`).
  line = line.replace(/^Your commander gets /, "Commanders you own get ").replace(/^Your commander has /, "Commanders you own have ");
  // Toxrill : « Creatures you don't control » (sans équipes : les permanents des adversaires).
  line = line.replace(/\b(creatures|permanents|artifacts|enchantments|lands) you don't control\b/i, "$1 your opponents control");
  // Coat of Arms : « Each creature gets … » = « Creatures get … » ; Lifecraft Engine : « Each creature you control of the chosen type other than ~ gets … ».
  line = line.replace(/^Each creature gets /, "Creatures on the battlefield get ").replace(/^Each (creature you control of the chosen type) other than (?:~|this [A-Za-z]+) gets /, "Other creatures you control of the chosen type get ");
  // Shared Triumph, Engineered Plague, Plague Engineer : « [All] creatures of the chosen type [your opponents control] get … » (sans contrôleur : tout le champ de bataille).
  const duType = /^(?:all )?((?:other )?creatures) of the chosen type( your opponents control)? ((?:gets?|ha(?:s|ve)) .+)$/i.exec(line);
  if (duType) return parseAnthem(`${duType[1]!}${duType[2] ?? " on the battlefield"} of the chosen type ${duType[3]!}`, noQuoted);
  // Gravitational Shift, Crovax : « Creatures with flying get +1/+1 », « Other white creatures get +1/+1 » (tous les permanents du champ de bataille).
  const bare = /^((?:other )?(?:(?:white|blue|black|red|green|non[a-z]+) )?(?:creatures|lands|artifacts|enchantments))( with(?:out)? (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|defender))? (gets? .+|ha(?:s|ve) .+|can attack as though .+)$/i.exec(line);
  if (bare) return parseAnthem(`${bare[1]!} on the battlefield${bare[2] ?? ""} ${bare[3]!}`, noQuoted);
  // Lord of the Undead, Zombie Master : « Other Zombie creatures get +1/+1 », « Other Zombies have "…" » (un sous-type, tous les contrôleurs).
  const bareSubtype = /^((?:Other )?[A-Z][a-z]+(?: creatures|s)) (gets? .+|ha(?:s|ve) .+|can attack as though .+)$/.exec(line);
  if (bareSubtype && !/^(?:Other )?(?:All|Each|Enchanted|Equipped|Creatures|Lands|Artifacts|Enchantments|Players|Permanents)\b/.test(bareSubtype[1]!)) {
    const read = parseAnthem(`${bareSubtype[1]!} on the battlefield ${bareSubtype[2]!}`, noQuoted);
    if (read) return read;
  }
  // Sylvan Advocate : « As long as you control six or more lands, … land creatures you control get +2/+2 » : la condition en tête.
  const lead = /^as long as ([^,]+), (.+)$/i.exec(line);
  if (lead) return parseAnthem(`${lead[2]!} as long as ${lead[1]!}`, noQuoted);
  // Nadaar, Voracious Hunter… : « Other creatures you control get +1/+1 as long as <condition> » (condition autre qu'un nombre de permanents).
  const general = /^(.+?) as long as (.+)$/i.exec(line);
  if (general && !/^you control (?:\w+) or more /i.test(general[2]!)) {
    const when = parseStaticCondition(general[2]!);
    const base = when ? parseAnthemBase(general[1]!, noQuoted) : null;
    if (when && base && base.kind === "anthem") return { ...base, when };
  }
  // Métal : « Artifacts you control have shroud as long as you control three or more artifacts ».
  const cond = /^(.+?) as long as you control (\w+) or more (.+)$/i.exec(line);
  let condition: { count: CountSpec; min: number } | undefined;
  let l = line;
  if (cond) {
    const min = NUMBER_WORDS[cond[2]!.toLowerCase()] ?? parseInt(cond[2]!, 10);
    const f = parsePermanentSubject(`${cond[3]!} you control`);
    if (!Number.isFinite(min) || !f) return null;
    condition = { count: { kind: "permanents", filter: f }, min };
    l = cond[1]!;
  }
  const out = parseAnthemBase(l, noQuoted);
  return out && condition && out.kind === "anthem" ? { ...out, condition } : condition ? null : out;
}


function parseAnthemBase(l: string, noQuoted = false): StaticAbility | null {
  const m = /^(.+? (?:you control but don't own|you control|you own|your opponents control|an opponent controls|on the battlefield|attacking your opponents)(?: of the chosen type| of the chosen color| with (?:an? )?(?:\+1\/\+1 |-1\/-1 |[a-z]+ )?counters? on (?:it|them)| with counters on them| that entered (?:the battlefield )?(?:under your control )?this turn| with(?:out)? (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate|toxic)(?:(?:,| or|,? or) (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate|toxic))*)?|you|all [a-z-]+(?: [a-z-]+)?) (gets? .+|ha(?:s|ve) .+|can't be blocked|can attack as though .+|can block .+)$/i.exec(l);
  if (!m) return null;
  // « All Slivers have "{2}, Sacrifice this permanent: Draw a card." », « Creatures you control get +1/+0 and have "Whenever …" » :
  // capacités données entre guillemets (couche 6), vérifiées par `parsePermanentAbilities`.
  const quoted = !noQuoted && /"$/.test(m[2]!) ? quotedGrants(m[2]!) : null;
  if (quoted) {
    const filters = m[1]!.split(RE_SEPARATEUR_LISTE).filter(Boolean).map((part) => parsePermanentSubject(part.replace(/^each /i, "")));
    const g = quoted.rest ? grant(quoted.rest) : { keywords: [], power: 0, toughness: 0 };
    if (!g || g.addTypes || filters.length === 0 || !filters.every((f): f is PermFilter => !!f)) return null;
    return { kind: "anthem", filters, ...g, grantText: [...(g.grantText ?? []), ...quoted.quotes] };
  }
  // Matt Murdock : « Each creature you control with a counter on it has ward {1} » ; Danny Pink, Folk Hero : « Creatures you control have "Whenever …" ».
  // Cyberman Patrol : « Artifact creatures you control have afflict 3 » : mot-clé défini par son rappel (capacités déclenchées
  // seulement) ; le rappel est donné en texte (couche 6).
  const reminder = /^ha(?:s|ve) ([a-z]+(?: [a-z]+)?(?: \d+)?)$/i.exec(m[2]!);
  const reminderLines = reminder ? keywordReminderLines(reminder[1]!) : null;
  if (reminderLines?.length && reminderLines.every((r) => /^(?:When|Whenever|At) /.test(r) && !/^When this \w+ (?:enters|dies)/.test(r))) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (!filter) return null;
    return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, grantText: reminderLines };
  }
  // Cayth, Famed Mechanist : « Other nontoken creatures you control have fabricate 1 » (capacité déclenchée d'arrivée, 702.123a : elle se déclenche
  // pour une créature qui arrive pendant que l'effet s'applique, 603.6d).
  const fabricate = /^ha(?:s|ve) fabricate (\d+)$/i.exec(m[2]!);
  if (fabricate) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (!filter) return null;
    return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, grantText: [`Fabricate ${fabricate[1]!}`] };
  }
  // Giant Ankheg : « Other creatures you control have trample and ward {2} » : mots-clés simples, puis le Ward donné en texte (couche 6).
  const kwWard = /^ha(?:s|ve) ([a-z]+(?:,? (?:and )?[a-z]+)*?),? and ward ((?:\{[^}]+\})+)$/i.exec(m[2]!);
  if (kwWard) {
    const kws = grant(`have ${kwWard[1]!}`);
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (filter && kws && kws.keywords.length > 0 && !kws.addTypes && !kws.perCount) return { kind: "anthem", filters: [filter], keywords: kws.keywords, power: kws.power, toughness: kws.toughness, grantText: [`Ward ${kwWard[2]!}`] };
  }
  // Kasmina, Enigma Sage : « Each other planeswalker you control has the loyalty abilities of ~. »
  if (/^ha(?:s|ve) the loyalty abilities of (?:~|this planeswalker)$/i.test(m[2]!)) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (filter) return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, loyautesDeSource: true };
  }
  const text = /^ha(?:s|ve) (?:"((?:When|Whenever|At) .+)"|(ward (?:\{[^}]+\})+))$/i.exec(m[2]!);
  if (text) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (!filter) return null;
    const granted = text[1] ?? text[2]!.replace(/^ward/i, "Ward");
    return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, grantText: [granted] };
  }
  // Narfi, Betrayer King : « Other snow and Zombie creatures you control » = « other snow creatures » ou « other Zombie creatures » (union de deux groupes).
  const subject = m[1]!.replace(/^([Oo]ther )?snow and ([A-Z][a-z]+) (creatures .+)$/, "$1snow $3, $1$2 $3");
  // Raphael, Fiendish Savior : « Other Demons, Devils, Imps, and Tieflings you control » = une union de sous-types, chacun avec « you control ».
  const typeList = /^([Oo]ther )?((?:[A-Z][a-z]+s|Mice|Treefolk|Merfolk)(?:,? (?:and |or )?(?:[A-Z][a-z]+s|Mice|Treefolk|Merfolk))+) (you control|your opponents control)$/.exec(subject)
    // « Creatures and lands you control » : deux types de permanent, le même contrôleur.
    ?? /^([Oo]ther )?((?:[Cc]reatures|[Aa]rtifacts|[Ll]ands|[Ee]nchantments|[Pp]laneswalkers) and (?:creatures|artifacts|lands|enchantments|planeswalkers)) (you control|your opponents control)$/.exec(subject);
  const expanded = typeList ? typeList[2]!.split(/,? and |,? or |, /).map((t) => `${typeList[1] ?? ""}${t} ${typeList[3]!}`).join(", ") : subject;
  const parts = expanded.split(RE_SEPARATEUR_LISTE).filter(Boolean);
  const filters: PermFilter[] = [];
  let you = false;
  for (const part of parts) {
    if (/^you$/i.test(part)) {
      you = true;
      continue;
    }
    // Sylvan Advocate : « this creature and land creatures you control » (la source et les autres, chacune une seule fois).
    if (/^~$/.test(part) && parts.length > 1) {
      filters.push({ types: [], whose: "all", self: true });
      continue;
    }
    const f = parsePermanentSubject(part);
    if (!f) return null;
    filters.push(f);
  }
  const g = grant(m[2]!);
  if (!g) return null;
  if (you) {
    // Seuls la défense talismanique et le linceul ont un sens pour un joueur ici.
    if (g.power || g.toughness || g.keywords.some((k) => k !== "hexproof" && k !== "shroud")) return null;
    return { kind: "anthem", filters, keywords: g.keywords, power: 0, toughness: 0, player: g.keywords };
  }
  return { kind: "anthem", filters, ...g };
}


export type SpellClass = { colors: string[]; types: string[]; notTypes: string[]; legendary?: boolean; subtypes?: string[]; colorless?: boolean; multicolored?: boolean; faceDown?: boolean; /** The Twelfth Doctor's Elda : « nonlegendary creature ». */ nonlegendary?: boolean };


/**
 * Les sorts concernés par une réduction : « Black creature », « Legendary », « Instant and sorcery »,
 * « Aura and Equipment », « Angel spells and Human », « Dragon », « Colorless », « Noncreature », ou rien.
 */
export function parseSpellClass(text: string): SpellClass | null {
  const out: SpellClass = { colors: [], types: [], notTypes: [] };
  const t = text.replace(/ spells (and|or) /gi, " $1 ").trim();
  if (!t) return out;
  const parts = t.split(/,\s*(?:and |or )?|\s+(?:and|or)\s+/).filter(Boolean);
  if (parts.length > 1) {
    // Une alternative : des types de carte, ou des sous-types.
    for (const p of parts) {
      const low = p.toLowerCase();
      if (SPELL_TYPES.includes(low)) out.types.push(low);
      else if (/^[A-Z][a-z]+$/.test(p) && !NOT_SUBTYPES.test(p)) (out.subtypes ??= []).push(p);
      else return null;
    }
    return out.types.length > 0 && out.subtypes ? null : out;
  }
  const words = t.split(/\s+/);
  for (const [i, w] of words.entries()) {
    const low = w.toLowerCase();
    if (COLOR_WORDS[low] && out.colors.length === 0) out.colors.push(COLOR_WORDS[low]!);
    else if (low === "colorless") out.colorless = true;
    else if (low === "multicolored") out.multicolored = true;
    else if (low === "face-down") out.faceDown = true;
    else if (low === "legendary") out.legendary = true;
    else if (SPELL_TYPES.includes(low) && out.types.length === 0) out.types.push(low);
    else if (low.startsWith("non") && SPELL_TYPES.includes(low.slice(3))) out.notTypes.push(low.slice(3));
    else if (i === words.length - 1 && /^[A-Z][a-z]+$/.test(w) && !NOT_SUBTYPES.test(w)) out.subtypes = [w];
    else return null;
  }
  return out;
}



/** « Spirit spells », « creature and enchantment spells », « sorcery spells and Dragon spells », « spells » (aucune restriction : liste vide) ; `null` si le groupe n'est pas lu. */
export function parseFlashClasses(text: string): SpellClass[] | null {
  const t = text.trim().replace(/\s*\bspells?$/i, "").trim();
  if (!t) return [];
  const out: SpellClass[] = [];
  for (const part of t.split(/\s+spells\s+(?:and|or)\s+/i)) {
    const c = parseSpellClass(part);
    if (!c || (c.colors.length === 0 && c.types.length === 0 && c.notTypes.length === 0 && !c.legendary && !c.subtypes && !c.colorless && !c.multicolored)) return null;
    out.push(c);
  }
  return out;
}


/** Ce sort (face lancée) fait-il partie de cette catégorie ? Même lecture que les réductions de coût. */
export function spellClassMatches(c: SpellClass, spell: { typeLine: string; colors: string[]; oracleText?: string }): boolean {
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  if (c.colors.length > 0 && !c.colors.some((x) => spell.colors.includes(x))) return false;
  if (c.colorless && spell.colors.length > 0) return false;
  if (c.multicolored && spell.colors.length < 2) return false;
  if (c.types.length > 0 && !c.types.some(has)) return false;
  if (c.notTypes.some(has)) return false;
  if (c.legendary && !has("legendary")) return false;
  if (c.nonlegendary && has("legendary")) return false;
  if (c.subtypes && !c.subtypes.some((t) => typeLineHasCreatureType(spell.typeLine, spell.oracleText ?? "", t))) return false;
  return true;
}
