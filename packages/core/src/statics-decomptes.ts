import { staticsOfData } from "./statics-acces.js";
import { symbolesDepenses } from "./mana.js";
/**
 * Décomptes lus sur l'état de la partie, partagés par les statiques et les effets : `parseCount` et `parseXValue` s'y replient quand
 * leurs propres motifs ne lisent pas la quantité. Cartes de plusieurs zones, calculs (« plus », « minus », « half »), joueurs comparés,
 * historique du tour, sorts lancés, symboles de mana. Lecture (`parseDecompte`, `parseValeur`) puis valeur (`valeurDecompte`).
 */
import { creatureStats } from "./combat.js";
import { RE_RECYCLAGE } from "./motifs-types.js";
import { stateTypeLine } from "./layers.js";
import { areTeammates } from "./modes.js";
import type { CardInstance, GameState, PlayerId, PlayerState } from "./types.js";
import type { CardCount, CountSpec, PermFilter } from "./statics-types.js";
import { countValue, matchesFilter, stateOf, NOMBRE_DE_TYPES_DE_CREATURE, partagentUnType, plusGrandGroupeDuMemeType, typesDeCreature, stateHasKeyword } from "./statics-comptage.js";
import { hasCreatureType } from "./statics-couts.js";
import { battlefield } from "./statics-acces.js";
import { comptJournal, filtreDuJournal } from "./statics-conditions-tour.js";
import { numberOf } from "./statics-conditions.js";
import { COLOR_WORDS, PERMANENT_TYPES, NOT_SUBTYPES, parseCount, parsePermanentGroup, parsePermanentSubject, parseXValue, singularSubtype } from "./statics-filtres.js";

const CARD_TYPE_WORDS = ["creature", "artifact", "enchantment", "land", "planeswalker", "battle", "instant", "sorcery"];
/** « A, B, and/or C » : les éléments d'une liste, quel que soit son lien. */
const RE_LISTE = /,? and\/or |, and |, or |, | and | or /i;

// ---------------------------------------------------------------------------------------------
// Lecture

/** Un nombre lu dans un texte : « the number of … », « the greatest … », « your life total », « 2 plus … », « three ». */
export function parseNombre(text: string): CountSpec | null {
  const t = text.trim().replace(/\.$/, "");
  return parseXValue(t) ?? (/^the number of /i.test(t) ? null : parseCount(t));
}

/** Un terme d'un calcul : un nombre écrit (« 4 », « one ») ou une quantité. */
function parseTerme(text: string): CountSpec | null {
  const n = numberOf(text.trim());
  return n !== undefined ? { kind: "fixed", n } : parseNombre(text);
}

/** Quantité écrite avec un article (« the greatest … », « the total … ») ou un calcul (107.1). */
export function parseValeur(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/\.$/, "");
  if (/^the total number of /i.test(t)) return parseNombre(t.replace(/^the total number of /i, "the number of "));
  // Prophet of the Scarab : « A or B, whichever is greater ».
  if ((m = /^(.+?) or (.+), whichever is greater$/i.exec(t))) {
    const parts = [parseTerme(m[1]!), parseTerme(m[2]!)];
    return parts.every((p): p is CountSpec => !!p) ? { kind: "max", parts } : null;
  }
  // « half the highest life total among your opponents, rounded up » (107.1a : l'arrondi est dit par le texte).
  if ((m = /^half (.+?), rounded (up|down)$/i.exec(t))) {
    const of = parseNombre(m[1]!);
    return of ? { kind: "half", of, ...(m[2]!.toLowerCase() === "up" ? { up: true } : {}) } : null;
  }
  if ((m = /^(twice|three times) (.+)$/i.exec(t))) {
    const c = parseNombre(m[2]!);
    return c ? { kind: "sum", parts: /^twice$/i.test(m[1]!) ? [c, c] : [c, c, c] } : null;
  }
  // Viseling : « the number of cards in their hand minus 4 » ; Rackling : « 3 minus the number of cards in their hand ».
  if ((m = /^(.+?) minus (.+)$/i.exec(t))) {
    const [a, b] = [parseTerme(m[1]!), parseTerme(m[2]!)];
    return a && b && !(a.kind === "fixed" && b.kind === "fixed") ? { kind: "minus", a, b } : null;
  }
  // Flame Burst : « 2 plus the number of cards named ~ in all graveyards » ; Sea Gate Restoration : « … plus one ».
  if ((m = /^(.+?) plus (.+)$/i.exec(t))) {
    const parts = [parseTerme(m[1]!), parseTerme(m[2]!)];
    return parts.every((p): p is CountSpec => !!p) && !parts.every((p) => p.kind === "fixed") ? { kind: "sum", parts } : null;
  }
  if (/^your speed$/i.test(t)) return { kind: "speed" };
  // Golden-Tail Trainer : « ~'s power » ; Glamdring : « equipped creature's power ».
  if ((m = /^(~|this creature|equipped creature|enchanted creature)'s (power|toughness|mana value)$/i.exec(t))) {
    const stat = m[2]!.toLowerCase();
    return { kind: "valeurDe", objet: /^(?:equipped|enchanted)/i.test(m[1]!) ? "hote" : "source", stat: stat === "mana value" ? "manaValue" : (stat as "power" | "toughness") };
  }
  // Drach'Nyen : « the exiled card's power » (la carte liée à la source).
  if ((m = /^the exiled (?:creature )?card's (power|toughness|mana value)$/i.exec(t))) return { kind: "valeurDe", objet: "exilee", stat: /^mana/i.test(m[1]!) ? "manaValue" : (m[1]!.toLowerCase() as "power" | "toughness") };
  // Elturel Survivors, Animus of Night's Reach : « lands defending player controls ».
  if (/\bdefending player\b/i.test(t)) return parseChez(t, "defenseur");
  if (/^the total amount of noncombat damage dealt to your opponents this turn$/i.test(t)) return { kind: "blessuresHorsCombat" };
  if ((m = /^the highest life total among (?:all )?(players|your opponents)$/i.exec(t))) return { kind: "most", stat: "life", ...(/opp/i.test(m[1]!) ? { opponents: true } : {}) };
  if (/^the greatest number of stored results on (?:it|~) of the same value$/i.test(t)) return { kind: "desGardesPareils" };
  if (/^the number of cards in the hand of the opponent with the most cards in hand$/i.test(t)) return { kind: "most", stat: "hand", opponents: true };
  if (/^the greatest number of cards an opponent has drawn this turn$/i.test(t)) return { kind: "most", stat: "drawn", opponents: true };
  // Investigator's Journal : « the greatest number of creatures a player controls ».
  if ((m = /^the greatest number of (.+?) a player controls$/i.exec(t))) {
    const filter = parseFiltreDecompte(`${m[1]!} you control`);
    return filter ? { kind: "most", stat: "permanents", filter } : null;
  }
  if ((m = /^the total (?:life lost by|amount of life) (all players|your opponents)(?: (?:have )?lost)? this turn$/i.exec(t))) return { kind: "lifeLostBy", whose: /^all/i.test(m[1]!) ? "all" : "opponents" };
  if (/^the (?:amount of )?damage dealt to you this turn$/i.test(t)) return { kind: "turnCount", what: "damageTaken" };
  if (/^the (?:(?:amount of )?damage dealt to your opponents|total damage your opponents have been dealt) this turn$/i.test(t)) return { kind: "turnCount", what: "damageTaken", adversaires: true };
  // Kurbis : « the amount of mana spent to cast it » (107.4 ; 0 si le permanent n'a pas été lancé).
  if (/^(?:the amount of )?mana spent to cast (?:it|~|this creature|this spell)$/i.test(t)) return { kind: "manaSpentOnSelf" };
  // Clay Champion : « for each {G}{G} spent to cast it ».
  if ((m = /^((?:\{[WUBRG]\})+) spent to cast (?:it|~|this creature|this spell)$/i.exec(t))) return { kind: "manaSpentOnSelf", symbols: [...m[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join("") };
  // Stinging Study, Cloudkill : « a commander you own on the battlefield or in the command zone » (le joueur choisit s'il en a deux : `context.ts`).
  if ((m = /^the (greatest )?mana value of a commander you own on the battlefield or in the command zone$/i.exec(t))) return { kind: "commanderManaValue", visible: true, ...(m[1] ? {} : { choose: true }) };
  // Call Forth the Tempest : « the total mana value of other spells you've cast this turn » ; Rootha : « the greatest mana value among instant and sorcery spells you've cast this turn ».
  if ((m = /^the (total mana value of|greatest mana value among) (.+ this turn)$/i.exec(t))) {
    const spells = parseSortsLances(m[2]!);
    return spells ? { ...spells, ...(/^total/i.test(m[1]!) ? { totalMv: true } : { greatestMv: true }) } : null;
  }
  // Freelance Muscle : « the greatest power and/or toughness among other creatures you control ».
  if ((m = /^the greatest power and\/or toughness among (.+)$/i.exec(t))) {
    const parts = [parseValeur(`the greatest power among ${m[1]!}`), parseValeur(`the greatest toughness among ${m[1]!}`)];
    return parts.every((p): p is CountSpec => !!p) ? { kind: "max", parts } : null;
  }
  // « the greatest power among other creatures you control », « … and creature cards in your graveyard », « the total toughness of … ».
  if ((m = /^the (greatest|total) (power|toughness|mana value) (?:among|of) (.+)$/i.exec(t))) {
    const total = /^total$/i.test(m[1]!);
    const stat = m[2]!.toLowerCase() as "power" | "toughness" | "mana value";
    const whole = groupeMesure(m[3]!, stat, total);
    if (whole) return whole;
    const parts = m[3]!.split(/ and /i);
    if (parts.length !== 2) return null;
    const both = parts.map((p) => groupeMesure(p, stat, total));
    return both.every((p): p is CountSpec => !!p) ? { kind: total ? "sum" : "max", parts: both } : null;
  }
  return null;
}

/** « lands defending player controls » ; pour une Aura seulement (« its » : l'hôte), « creature cards in its controller's graveyard ». */
export function parseChez(t: string, joueur: "defenseur" | "controleurHote"): CountSpec | null {
  if (/\b(?:you|your)\b/i.test(t)) return null;
  const chezToi = joueur === "defenseur" ? t.replace(/\bdefending player controls\b/i, "you control").replace(/\bdefending player's\b/i, "your") : t.replace(/\bits controller's (?=graveyard|hand|library)/i, "your ");
  const de = chezToi === t ? null : parseNombre(chezToi);
  return de ? { kind: "chez", joueur, de } : null;
}

/** La force, l'endurance ou la valeur de mana (la plus grande, ou la somme) d'un groupe de permanents ou de cartes. */
function groupeMesure(text: string, stat: "power" | "toughness" | "mana value", total: boolean): CountSpec | null {
  const cards = parseCartes(text);
  if (cards) return stat === "toughness" ? null : { ...cards, measure: stat === "mana value" ? (total ? "totalMv" : "greatestMv") : total ? "totalPower" : "greatestPower" };
  const filter = parseFiltreDecompte(text);
  if (!filter) return null;
  if (stat === "mana value") return total ? { kind: "manaValue", filter } : { kind: "greatestManaValue", permanents: filter };
  return { kind: "power", filter, total, ...(stat === "toughness" ? { toughness: true } : {}) };
}

/** Ce que l'on compte après « the number of » ou « for each ». */
export function parseDecompte(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/\.$/, "");
  // Thundering Raiju : « modified creatures you control other than ~ » = « other modified creatures you control ».
  if ((m = /^(?!other )(.+ you control) other than (?:~|this creature)$/i.exec(t))) return parseCount(`other ${m[1]!}`);
  const cards = parseCartes(t);
  if (cards) return cards;
  // Kinbinding : « creatures that entered (the battlefield) under your control this turn » ; Ellyn Harbreeze : « tokens you created this turn » (111.2).
  if ((m = /^(.+?) that (?:have )?entered(?: the battlefield)? under your control this turn$/i.exec(t) ?? /^(.*?\btokens?) you(?:'ve| have)? created this turn$/i.exec(t))) {
    const filtre = filtreDuJournal(m[1]!);
    return filtre ? { kind: "arrivesCeTour", filtre } : null;
  }
  if ((m = /^planeswalker types? among (planeswalkers you control)$/i.exec(t))) return { kind: "typesPlaneswalker", filter: parsePermanentSubject(m[1]!)! };
  if ((m = /^abilities from among (.+?) found among (.+)$/i.exec(t))) {
    const filter = parseFiltreDecompte(m[2]!);
    return filter ? { kind: "motsClesParmi", mots: m[1]!.toLowerCase().split(/, and |, | and /), filter } : null;
  }
  if ((m = /^(?:your )?opponents? who (?:has|have) (\w+) or more poison counters$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "opponents", poisonAtLeast: numberOf(m[1]!)! };
  if (/^unlocked doors among Rooms you control$/i.test(t)) return { kind: "portesOuvertes" };
  if (/^different names among unlocked doors of Rooms you control$/i.test(t)) return { kind: "portesOuvertes", noms: true };
  const spells = parseSortsLances(t);
  if (spells) return spells;
  // Sudden Insight : « different mana value among nonland cards in your graveyard » ; Lunar Insight : « … among nonland permanents you control ».
  if ((m = /^different mana values? among (.+)$/i.exec(t))) {
    const inGraveyard = parseCartes(m[1]!);
    if (inGraveyard) return { ...inGraveyard, measure: "distinctMv" };
    const filter = parseFiltreDecompte(m[1]!);
    return filter ? { kind: "distinctManaValues", filter } : null;
  }
  // Perrie : « different kinds of counters among permanents you control ».
  if ((m = /^(?:different )?kinds? of counters? among (.+)$/i.exec(t))) {
    const filter = parseFiltreDecompte(m[1]!);
    return filter ? { kind: "counterKinds", filter } : null;
  }
  // Toph : « +1/+1 counters on lands you control » ; Ascendant Acolyte : « +1/+1 counter among other creatures you control ».
  if ((m = /^(?:([a-z]+|\+1\/\+1|-1\/-1) )?counters? (?:on|among) (.+ (?:you control|on the battlefield))$/i.exec(t))) {
    const filter = parseFiltreDecompte(m[2]!);
    return filter ? { kind: "countersAmong", counter: (m[1] ?? "*").toLowerCase(), filter } : null;
  }
  // Loot, the Key to Everything : « card types among other nonland permanents you control » (205.2a).
  if ((m = /^card types? among (.+)$/i.exec(t))) {
    const filter = parseFiltreDecompte(m[1]!);
    return filter ? { kind: "typesAmong", filter } : null;
  }
  // Saavik, Stoic Student : « creature types among non-Borg creatures you control ».
  if ((m = /^creature types? among (.+)$/i.exec(t))) {
    const filter = parseFiltreDecompte(m[1]!.replace(/ already control$/i, " control"));
    return filter ? { kind: "typesCreatureParmi", filter } : null;
  }
  // Coat of Arms, Alpha Status, Stoneforge Masterwork : « other creature you control that shares a creature type with it ».
  if ((m = /^other (creatures? (?:on the battlefield|you control)) that shares? (?:a|at least one) creature type with it$/i.exec(t))) {
    const filter = parseFiltreDecompte(m[1]!);
    return filter ? { kind: "partageurs", filter } : null;
  }
  // Chroma : « red mana symbols in the mana costs of permanents you control » (hybrides compris).
  if ((m = /^(white|blue|black|red|green) mana symbols? in the mana costs of (permanents you control|cards in your graveyard)$/i.exec(t))) {
    return { kind: "manaSymbols", color: COLOR_WORDS[m[1]!.toLowerCase()]!, in: /^perm/i.test(m[2]!) ? "permanents" : "graveyard" };
  }
  // Joueurs comparés : « opponent who controls fewer creatures than you », « players who control at least two more lands than you », « opponent who has less life than you ».
  if ((m = /^(?:your )?(opponents?|players?) who (?:controls?|has|have) (?:at least (\w+) )?(more|fewer|less) (.+?) than you$/i.exec(t))) {
    const by = m[2] ? numberOf(m[2]) : undefined;
    if (m[2] && by === undefined) return null;
    const what = m[4]!.toLowerCase();
    const filter = what === "life" || what === "cards in hand" ? undefined : parseFiltreDecompte(`${m[4]!} you control`);
    if (filter === null) return null;
    return { kind: "playersCompared", ...(/^opp/i.test(m[1]!) ? { opponents: true } : {}), stat: filter ? "permanents" : what === "life" ? "life" : "hand", ...(filter ? { filter } : {}), cmp: /^more$/i.test(m[3]!) ? "more" : "fewer", ...(by !== undefined ? { by } : {}) };
  }
  // Summon: Yojimbo : « opponents who control a creature with power 4 or greater ».
  if ((m = /^(?:your )?(opponents?|players?) who controls? an? ([^,]+?)( with .+)?$/i.exec(t))) {
    const filter = parseFiltreDecompte(`${m[2]!} you control${m[3] ?? ""}`);
    return filter ? { kind: "playersControlling", ...(/^opp/i.test(m[1]!) ? { opponents: true } : {}), filter } : null;
  }
  if (/^opponents? you're attacking$/i.test(t)) return { kind: "opponents", attackedThisCombat: true };
  if (/^players? being attacked$/i.test(t)) return { kind: "playersAttacked" };
  if ((m = /^graveyards? with (\w+) or more cards in (?:it|them)$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "graveyardsAtLeast", min: numberOf(m[1]!)! };
  // Historique du tour.
  if ((m = /^1 life (your opponents|all players) (?:have )?lost this turn$/i.exec(t))) return { kind: "lifeLostBy", whose: /^all/i.test(m[1]!) ? "all" : "opponents" };
  // Hollow One : une carte recyclée a été défaussée (702.29a) : « cycled or discarded » ne la compte qu'une fois.
  if (/^cards? you(?:'ve| have) (?:cycled or )?discarded this turn$/i.test(t)) return { kind: "turnCount", what: "discarded" };
  if (/^permanents? you(?:'ve| have) sacrificed this turn$/i.test(t)) return { kind: "turnCount", what: "sacrificed" };
  if (/^permanents? sacrificed this turn$/i.test(t)) return { kind: "turnCount", what: "sacrificed", all: true };
  if (/^card types? among permanents you(?:'ve| have) sacrificed this turn$/i.test(t)) return { kind: "turnCount", what: "sacrificedTypes" };
  // Welcome the Dead : « cards that were put into your graveyard from your hand or library this turn ».
  if (/^cards? that (?:was|were) put into your graveyard from your hand or library this turn$/i.test(t)) return { kind: "turnCount", what: "handOrLibraryToGraveyard" };
  // Estinien : « your opponents who were dealt combat damage by ~ or a Dragon this turn ».
  if ((m = /^(?:your )?opponents? who (?:was|were) dealt combat damage by ~ or an? ([A-Z][a-z]+) this turn$/.exec(t))) return { kind: "opponentsCombatDamagedBy", orSubtype: m[1]! };
  if (/^times? you(?:'ve| have)? descended this turn$/i.test(t)) return { kind: "turnCount", what: "descended" };
  if ((m = /^(.+?) that (?:was|were) exiled under your opponents' control this turn$/i.exec(t))) {
    const filtre = filtreDuJournal(m[1]!);
    return filtre ? { kind: "exilesCeTour", filtre } : null;
  }
  if (/^creatures? you attacked with this turn$/i.test(t)) return { kind: "turnCount", what: "attackedWith" };
  if (/^nontoken creatures? you had enter the battlefield under your control this turn$/i.test(t)) return { kind: "turnCount", what: "nontokenCreaturesEntered" };
  // Vile Redeemer : « nontoken creature that died under your control this turn » ; Tobias : « nontoken creature you controlled that died this turn ».
  if (/^nontoken creatures? (?:that died under your control|you controlled that died) this turn$/i.test(t)) return { kind: "diedThisTurn", whose: "you", nontoken: true };
  const filter = parseFiltreDecompte(t);
  return filter ? { kind: "permanents", filter } : null;
}

/** Sorts lancés ce tour : « other spell you've cast this turn », « noncreature spells you've cast this turn », « spell your opponents have cast this turn ». */
function parseSortsLances(t: string): Extract<CountSpec, { kind: "spellsCast" }> | null {
  const m = /^(other )?(?:(instant and sorcery|noncreature|creature|artifact|enchantment|instant|sorcery) )?spells? (you(?:'ve| have) cast|your opponents have cast|cast) (from anywhere other than your hand )?this turn$/i.exec(t) ?? /^(other )?(?:(instant and sorcery|noncreature|creature) )?spells? (you(?:'ve| have) cast) this turn( from anywhere other than your hand)$/i.exec(t);
  if (!m) return null;
  const w = m[2]?.toLowerCase();
  return {
    kind: "spellsCast",
    whose: /^you(?:'ve| have)/i.test(m[3]!) ? "you" : /^your opp/i.test(m[3]!) ? "opponents" : "all",
    ...(m[1] ? { others: true } : {}),
    ...(w === "noncreature" ? { notTypes: ["creature"] } : w ? { types: w.split(" and ") } : {}),
    ...(m[4] ? { notFromHand: true } : {}),
  };
}

/** Zones comptées : « in your graveyard », « in all graveyards », « in all players' hands », « you own in exile (and in your graveyard) ». */
const ZONES: [RegExp, Pick<Extract<CountSpec, { kind: "cards" }>, "zones" | "whose">][] = [
  [/^in your (graveyard|library|hand)$/i, { zones: [], whose: "you" }],
  [/^in (?:all graveyards|each graveyard)$/i, { zones: ["graveyard"], whose: "all" }],
  [/^in your opponents' hands$/i, { zones: ["hand"], whose: "opponents" }],
  [/^in all players' hands$/i, { zones: ["hand"], whose: "all" }],
  // Ketramose : « seven or more cards in exile » (toutes les exils, de tous les joueurs).
  [/^in exile$/i, { zones: ["exile"], whose: "all" }],
  [/^you own in exile$/i, { zones: ["exile"], whose: "you" }],
  [/^you own in exile and in your graveyard$/i, { zones: ["exile", "graveyard"], whose: "you" }],
];

/** « black creature cards in your graveyard », « cards named ~ in all graveyards », « instant and sorcery cards you own in exile and in your graveyard ». */
function parseCartes(text: string): Extract<CountSpec, { kind: "cards" }> | null {
  const m = /^(other )?(?:(.+?) )?cards?(?: (named .+?|with (?:a )?cycling(?: ability)?))? (you own in exile and in your graveyard|you own in exile|in (?:your graveyard|your library|your hand|all graveyards|each graveyard|your opponents' hands|all players' hands|exile))(?: that(?:'s| are) (.+))?$/i.exec(text.trim());
  if (!m) return null;
  const zone = ZONES.find(([re]) => re.test(m[4]!))!;
  const own = /^in your (\w+)$/i.exec(m[4]!);
  const card = parseGenreCarte(m[2] ?? "");
  if (!card) return null;
  if (m[1]) card.other = true;
  if (m[3]) {
    if (/^named /i.test(m[3])) card.named = m[3].slice(6);
    else card.cycling = true;
  }
  const typeOuNom = m[5] && !m[2] ? /^([A-Z][a-z]+) or are named ~$/.exec(m[5]) : null;
  if (typeOuNom) {
    card.subtype = singularSubtype(typeOuNom[1]!);
    card.named = "~";
    card.ouNommee = true;
  } else if (m[5]) {
    // Frantic Firebolt : « that are instant cards, sorcery cards, and/or have an Adventure » (715.2 : la carte d'aventure).
    if (!/^(?:an )?instant cards?, (?:are |a )?sorcery cards?, (?:and\/or have|or a card that has) an Adventure$/i.test(m[5]) || m[2]) return null;
    card.anyTypes = ["instant", "sorcery"];
    card.orAdventure = true;
  }
  return { kind: "cards", zones: own ? [own[1]!.toLowerCase() as "graveyard"] : zone[1].zones, whose: zone[1].whose, card };
}

/** Le genre de carte devant « cards » : « black creature », « instant and sorcery », « nonland », « permanent », « Dragon ». */
export function parseGenreCarte(text: string): CardCount | null {
  const t = text.trim();
  if (!t) return {};
  if (/^permanent$/i.test(t)) return { anyTypes: [...PERMANENT_TYPES] };
  const list = t.toLowerCase().split(RE_LISTE);
  if (list.length > 1) return list.every((w) => CARD_TYPE_WORDS.includes(w)) ? { anyTypes: list } : null;
  const out: CardCount = {};
  for (const w of t.split(/\s+/)) {
    const lw = w.toLowerCase();
    if (CARD_TYPE_WORDS.includes(lw)) (out.types ??= []).push(lw);
    else if (lw.startsWith("non") && CARD_TYPE_WORDS.includes(lw.slice(3))) (out.notTypes ??= []).push(lw.slice(3));
    else if (COLOR_WORDS[lw]) out.color = COLOR_WORDS[lw]!;
    else if (/^[A-Z][a-z]+$/.test(w) && !NOT_SUBTYPES.test(w) && !/^(?:Legendary|Token|Basic|Snow|Historic|Colorless|Multicolored)$/.test(w) && !out.subtype) out.subtype = w;
    else return null;
  }
  return out;
}

/** Un groupe de permanents pour un décompte : `parsePermanentSubject`, puis les listes (« Squirrels, Bats, Lizards, and Rats »), les noms et les attaquants. */
export function parseFiltreDecompte(text: string): PermFilter | null {
  const t = text.trim();
  let m: RegExpExecArray | null;
  const base = parsePermanentSubject(t);
  if (base) return base;
  if (/^commanders? you control$/i.test(t)) return { types: [], commander: true, whose: "you" };
  // Goblin Piledriver : « other attacking Goblin » (de tous les joueurs).
  if ((m = /^((?:other )?attacking [\w-]+)$/i.exec(t))) return parsePermanentGroup(m[1]!, "all");
  // Márton Stromgald : « attacking creature other than ~ », « blocking creature other than ~ » ; Worf, Still Not Merry : « attacking non-Faerie creature ».
  if ((m = /^(attacking|blocking) (?:(non-?[A-Z][a-z]+) )?creatures?(?: other than ~)?$/i.exec(t))) {
    const autre = / other than ~$/i.test(t);
    const non = m[2] ? singularSubtype(m[2].replace(/^non-?/i, "")) : undefined;
    if (!autre && !non) return null;
    const attaque = /^attacking/i.test(m[1]!);
    return { types: ["creature"], whose: "all", ...(attaque ? { attacking: true } : { blocking: true }), ...(autre ? { others: true } : {}), ...(non ? { notSubtype: non } : {}) };
  }
  // Sage's Reverie : « Aura you control that's attached to a creature ».
  if ((m = /^(.+ you control) that(?:'s| are) attached to (?:a creature|creatures)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { ...f, attachedToCreature: true } : null;
  }
  // Sword of the Squeak : « creature you control with base power or toughness 1 ».
  if ((m = /^(.+ you control) with base power or toughness (\d+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { ...f, basePTIs: parseInt(m[2]!, 10) } : null;
  }
  // Giada : « Angel you already control ».
  if ((m = /^(.+) you already control$/i.exec(t))) return parsePermanentSubject(`${m[1]!} you control`);
  // Relentless Rats : « other creature on the battlefield named ~ » ; Strata Scythe : « land on the battlefield with the same name as the exiled card ».
  if ((m = /^(.+?) on the battlefield named (.+)$/i.exec(t))) return parseFiltreDecompte(`${m[1]!} named ${m[2]!} on the battlefield`);
  if ((m = /^(.+?) with the same name as the exiled card$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f && { ...f, nomExile: true };
  }
  // Timberpack Wolf : « other creature you control named ~ », « creatures named ~ on the battlefield ».
  if ((m = /^(.+?)( you control)? named (.+?)( you control| on the battlefield)?$/i.exec(t)) && (m[2] || m[4])) {
    const f = parsePermanentSubject(`${m[1]!}${(m[2] ?? m[4])!}`);
    return f ? { ...f, named: m[3]! } : null;
  }
  // The Mycotyrant : « creatures you control that are Fungi and/or Saprolings » ; Hollowhenge Overlord : « … that's a Wolf or a Werewolf ».
  if ((m = /^(.+ you control) that(?:'s| are) (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    const anyOf = unionDe(m[2]!);
    return f && anyOf ? { ...f, anyOf } : null;
  }
  // « white and/or blue permanents you control ».
  if ((m = /^(white|blue|black|red|green) and\/or (white|blue|black|red|green) (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[3]!);
    return f && !f.colors ? { ...f, colors: [COLOR_WORDS[m[1]!.toLowerCase()]!, COLOR_WORDS[m[2]!.toLowerCase()]!] } : null;
  }
  // « artifact and/or enchantment you control », « other Squirrels, Bats, Lizards, and Rats you control », « untapped artifacts, creatures, and lands you control ».
  if ((m = /^(other )?(tapped |untapped )?(.+?) (you control|your opponents control|on the battlefield)$/i.exec(t))) {
    const anyOf = unionDe(m[3]!);
    if (!anyOf) return null;
    return { types: [], anyOf, whose: /^you control$/i.test(m[4]!) ? "you" : /^your/i.test(m[4]!) ? "opponents" : "all", ...(m[1] ? { others: true } : {}), ...(m[2] ? (/^un/i.test(m[2]) ? { untapped: true } : { tapped: true }) : {}) };
  }
  return null;
}

/** Une liste d'au moins deux groupes simples : un type (« creatures ») ou un sous-type (« Saprolings »), sans autre mot. */
function unionDe(text: string): PermFilter[] | null {
  const items = text.split(RE_LISTE).map((x) => x.trim().replace(/^an? /i, ""));
  if (items.length < 2) return null;
  const out: PermFilter[] = [];
  for (const x of items) {
    const type = x.toLowerCase().replace(/s$/, "");
    if (PERMANENT_TYPES.includes(type)) out.push({ types: [type], whose: "all" });
    else if (/^[A-Z][a-z]+$/.test(x) && !NOT_SUBTYPES.test(x)) out.push({ types: [], subtype: singularSubtype(x), whose: "all" });
    else return null;
  }
  return out;
}

/** Un verbe ou un possessif d'un autre joueur que « you ». */
const RE_AUTRE_JOUEUR = /\b(?:they|their|them|that (?:player|opponent)(?:'s)?)\b/i;

/**
 * Quantité lue chez un autre joueur (« the number of artifacts they control », « the life that player lost this turn », « cards in their hand
 * minus 4 ») : le même décompte écrit pour « you », à évaluer avec ce joueur pour contrôleur. `null` s'il parle aussi de « you » ou n'est pas lu.
 */
export function parseChezJoueur(text: string): CountSpec | null {
  if (!RE_AUTRE_JOUEUR.test(text) || /\b(?:you|your|you've)\b/i.test(text)) return null;
  const mine = text
    .replace(/ of the chosen color (?:they|that player|that opponent) controls?\b/gi, " you control of the chosen color")
    .replace(/\b(?:they|that player|that opponent) controls?\b/gi, "you control")
    .replace(/\b(?:their|that player's|that opponent's) (hand|graveyard|library|life total)\b/gi, "your $1")
    .replace(/\b(?:they've|they have|that (?:player|opponent) has)\b/gi, "you've")
    .replace(/\b(?:they|that player) lost\b/gi, "you lost")
    .replace(/\battacking (?:them|that player)\b/gi, "attacking you")
    .replace(/\bdealt to (?:them|that player)\b/gi, "dealt to you")
    .replace(/\bthe damage already dealt to you\b/gi, "the damage dealt to you");
  if (RE_AUTRE_JOUEUR.test(mine)) return null;
  return parseNombre(mine);
}

/** 614.1c : le décompte d'un permanent qui arrive est lu avant qu'il n'arrive : il ne se compte jamais lui-même. */
export function sansLaSource(spec: CountSpec): CountSpec {
  if ("parts" in spec) return { ...spec, parts: spec.parts.map(sansLaSource) };
  if (spec.kind === "minus") return { ...spec, a: sansLaSource(spec.a), b: sansLaSource(spec.b) };
  if (spec.kind === "half") return { ...spec, of: sansLaSource(spec.of) };
  if (spec.kind === "greatestManaValue") return { ...spec, permanents: { ...spec.permanents, others: true } };
  if ("filter" in spec && spec.filter) return { ...spec, filter: { ...spec.filter, others: true } };
  return spec;
}

// ---------------------------------------------------------------------------------------------
// Valeur

type Decompte = Extract<CountSpec, { kind: "chez" | "valeurDe" | "arrivesCeTour" | "exilesCeTour" | "typesPlaneswalker" | "motsClesParmi" | "blessuresHorsCombat" | "cards" | "max" | "half" | "minus" | "speed" | "most" | "lifeLostBy" | "turnCount" | "manaSpentOnSelf" | "spellsCast" | "distinctManaValues" | "counterKinds" | "typesAmong" | "typesCreatureParmi" | "memeType" | "memeNom" | "partageurs" | "typesDeLObjet" | "portesOuvertes" | "manaSymbols" | "playersCompared" | "playersControlling" | "playersAttacked" | "opponentsCombatDamagedBy" | "graveyardsAtLeast" }>;

const nomDe = (g: GameState, c: CardInstance) => g.cardData[c.cardId]?.faces?.[c.faceIndex]?.name ?? g.cardData[c.cardId]?.name;

/** Le nom d'un permanent (« named ~ » : celui de la source). */
export function porteLeNom(g: GameState, card: CardInstance, named: string, sourceId: string, current?: string): boolean {
  const src = g.cards[sourceId];
  const wanted = named === "~" ? (src ? nomDe(g, src) : undefined) : named;
  return !!wanted && !card.faceDown && (current ?? nomDe(g, card)) === wanted;
}

export function carteCorrespond(g: GameState, card: CardInstance, f: CardCount, source: CardInstance): boolean {
  if (f.other && card.instanceId === source.instanceId) return false;
  const plain = Object.keys(f).every((k) => k === "other");
  if (plain) return true;
  // 406.3 : une carte exilée face cachée n'a pas de caractéristiques.
  if (card.faceDown) return false;
  const data = g.cardData[card.cardId];
  // 709.4, 712.8a, 715.4 : ailleurs que sur le champ de bataille et la pile, une carte à deux moitiés les a toutes les deux ;
  // une carte à double face ou d'aventure n'a que les caractéristiques de sa face principale.
  const faces = data?.faces ?? [];
  const typeLine = faces.length > 0 && !faces.every((x) => /\b(?:Instant|Sorcery)\b/.test(x.typeLine)) ? faces[0]!.typeLine : (data?.typeLine ?? "");
  const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(typeLine);
  if (f.types && !f.types.every(has)) return false;
  if (f.notTypes?.some(has)) return false;
  if (f.anyTypes && !f.anyTypes.some(has) && !(f.orAdventure && data?.faces?.some((x) => /\bAdventure\b/.test(x.typeLine)))) return false;
  if (f.ouNommee && f.subtype && (has(f.subtype) || hasCreatureType(g, card, f.subtype))) return true;
  if (f.subtype && !f.ouNommee && !has(f.subtype) && !hasCreatureType(g, card, f.subtype)) return false;
  if (f.color && !(data?.colors ?? data?.faces?.[0]?.colors ?? []).includes(f.color)) return false;
  if (f.named) {
    const src = nomDe(g, source);
    const wanted = f.named === "~" ? src : f.named;
    // Diligent Farmhand : « effects from spells named X count it as a card named X » (dans un cimetière).
    const comptee = card.zone === "graveyard" && !!wanted && src === wanted && staticsOfData(data, card.faceIndex).some((s) => s.kind === "compteeCommeNommee" && s.named === wanted);
    if (!wanted || (!comptee && data?.name !== wanted && data?.faces?.[0]?.name !== wanted)) return false;
  }
  if (f.cycling && !RE_RECYCLAGE.test(data?.oracleText ?? "")) return false;
  return true;
}

/** La valeur d'un décompte de ce module, vue depuis le contrôleur de la source. Un « minus » peut être négatif (107.1b) : l'appelant borne à 0 s'il le faut. */
export function valeurDecompte(g: GameState, spec: Decompte, source: CardInstance): number {
  const me = g.players[source.controllerId]!;
  const cur = (rec: { turn: number } | undefined) => rec?.turn === g.turn.number;
  const enJeu = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
  const adversaires = enJeu.filter((p) => p.id !== me.id && !areTeammates(g, p.id, me.id));
  const permanents = (f: PermFilter) => battlefield(g).filter((c) => matchesFilter(g, c, f, source));
  const nombreChez = (id: PlayerId, f: PermFilter) => countValue(g, { kind: "permanents", filter: f }, { ...source, controllerId: id });
  const plusGrand = (l: number[]) => (l.length === 0 ? 0 : Math.max(...l));
  switch (spec.kind) {
    case "chez": {
      // 506.2 : le joueur défenseur est celui qu'attaque la source.
      const hote = source.attachedTo ? g.cards[source.attachedTo] : undefined;
      const id = spec.joueur === "defenseur" ? g.combat?.attackers[source.instanceId] : hote?.controllerId;
      return id ? countValue(g, spec.de, { ...source, controllerId: id }) : 0;
    }
    case "valeurDe": {
      if (spec.objet === "exilee") {
        // 607.3 : plusieurs cartes liées : la somme. 400.7, 208.2 : les valeurs imprimées de la carte exilée.
        return Object.values(g.cards).filter((c) => c.zone === "exile" && !c.faceDown && c.exiledWith === source.instanceId).reduce((n, c) => {
          const data = g.cardData[c.cardId];
          return n + (spec.stat === "manaValue" ? (data?.manaValue ?? 0) : Math.max(0, parseInt((data?.faces?.[0] ?? data)?.[spec.stat] ?? data?.[spec.stat] ?? "0", 10) || 0));
        }, 0);
      }
      const objet = spec.objet === "source" ? source : source.attachedTo ? g.cards[source.attachedTo] : undefined;
      if (!objet) return 0;
      if (spec.stat === "manaValue") return objet.faceDown ? 0 : (g.cardData[objet.cardId]?.manaValue ?? 0);
      return Math.max(0, creatureStats(g, objet)[spec.stat]);
    }
    case "arrivesCeTour":
      return comptJournal(g, { kind: "journal", fait: "arrive", qui: "you", filtre: spec.filtre }, source);
    case "exilesCeTour":
      return comptJournal(g, { kind: "journal", fait: "part", qui: "opponent", vers: "exile", filtre: spec.filtre }, source);
    case "typesPlaneswalker":
      return new Set(permanents(spec.filter).flatMap((c) => (stateTypeLine(stateOf(g, c)).split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean))).size;
    case "motsClesParmi": {
      const troupe = permanents(spec.filter);
      return spec.mots.filter((mot) => troupe.some((c) => stateHasKeyword(g, c, stateOf(g, c), mot))).length;
    }
    case "blessuresHorsCombat":
      return adversaires.reduce((n, p) => n + (cur(p.damageTakenThisTurn) ? p.damageTakenThisTurn!.total - (p.damageTakenThisTurn!.combat ?? 0) : 0), 0);
    case "portesOuvertes": {
      const noms = battlefield(g).filter((c) => c.controllerId === me.id && !c.faceDown).flatMap((c) => {
        const faces = g.cardData[g.cardData[c.cardId]?.salle ?? c.cardId]?.faces ?? [];
        return [0, 1].filter((d) => c.unlocked?.[d]).map((d) => faces[d]?.name ?? "");
      });
      return spec.noms ? new Set(noms).size : noms.length;
    }
    case "cards": {
      const players = spec.whose === "you" ? [me] : spec.whose === "opponents" ? adversaires : enJeu;
      const cards = players.flatMap((p) => spec.zones.flatMap((z) => (z === "exile" ? Object.values(g.cards).filter((c) => c.zone === "exile" && c.ownerId === p.id) : p.zones[z].map((id) => g.cards[id]!)))).filter((c) => carteCorrespond(g, c, spec.card, source));
      if (!spec.measure) return cards.length;
      const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
      if (spec.measure === "distinctMv") return new Set(cards.map(mv)).size;
      const values = cards.map((c) => (spec.measure === "totalMv" || spec.measure === "greatestMv" ? mv(c) : Math.max(0, stateOf(g, c).power || 0)));
      return spec.measure === "totalMv" || spec.measure === "totalPower" ? values.reduce((a, b) => a + b, 0) : plusGrand(values);
    }
    case "max":
      return Math.max(...spec.parts.map((p) => countValue(g, p, source)));
    case "half": {
      const n = countValue(g, spec.of, source) / 2;
      return spec.up ? Math.ceil(n) : Math.floor(n);
    }
    case "minus":
      return countValue(g, spec.a, source) - countValue(g, spec.b, source);
    case "speed":
      return me.speed ?? 0;
    case "most": {
      const players = spec.opponents ? adversaires : enJeu;
      if (spec.stat === "life" && players.length > 0) return Math.max(...players.map((p) => p.life));
      return plusGrand(players.map((p) => (spec.stat === "hand" ? p.zones.hand.length : spec.stat === "drawn" ? (cur(p.drawsThisTurn) ? p.drawsThisTurn!.count : 0) : nombreChez(p.id, spec.filter!))));
    }
    case "lifeLostBy":
      return (spec.whose === "all" ? enJeu : adversaires).reduce((n, p) => n + (cur(p.lifeLost) ? p.lifeLost!.amount : 0), 0);
    case "turnCount": {
      const de = (p: PlayerState): number => {
        if (spec.what === "damageTaken") return cur(p.damageTakenThisTurn) ? p.damageTakenThisTurn!.total : 0;
        if (spec.what === "descended") return cur(p.descendedThisTurn) ? p.descendedThisTurn!.count : 0;
        if (spec.what === "attackedWith") return cur(p.attackedPlayersTurn) ? (p.attackedPlayersTurn!.creatures ?? 0) : 0;
        const done = cur(p.turnCounts) ? p.turnCounts! : undefined;
        if (spec.what === "sacrificedTypes") return done?.sacrificedTypes?.length ?? 0;
        return done?.[spec.what] ?? 0;
      };
      if (spec.adversaires) return adversaires.reduce((n, p) => n + de(p), 0);
      return spec.all ? g.turnOrder.reduce((n, id) => n + de(g.players[id]!), 0) : de(me);
    }
    case "manaSpentOnSelf":
      return spec.symbols ? symbolesDepenses(source.manaSpentCast, spec.symbols) : (source.manaSpentCast?.length ?? 0);
    case "spellsCast": {
      const players = spec.whose === "you" ? [me] : spec.whose === "opponents" ? adversaires : g.turnOrder.map((id) => g.players[id]!);
      const spells = players
        .flatMap((p) => (cur(p.castHistory) ? p.castHistory!.spells : []))
        .filter((r) => (!spec.others || r.cardId !== source.instanceId) && (!spec.notFromHand || !r.fromHand))
        .filter((r) => {
          const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(r.typeLine);
          return (!spec.types || spec.types.some(has)) && !spec.notTypes?.some(has);
        });
      if (spec.greatestMv) return plusGrand(spells.map((r) => r.manaValue));
      return spec.totalMv ? spells.reduce((n, r) => n + r.manaValue, 0) : spells.length;
    }
    case "distinctManaValues":
      return new Set(permanents(spec.filter).map((c) => (c.faceDown ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)))).size;
    case "counterKinds":
      return new Set(permanents(spec.filter).flatMap((c) => Object.entries(c.counters).filter(([, n]) => (n ?? 0) > 0).map(([k]) => k))).size;
    case "typesAmong": {
      const types = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];
      const lines = permanents(spec.filter).map((c) => stateTypeLine(stateOf(g, c)));
      return types.filter((t) => lines.some((l) => new RegExp(`\\b${t}\\b`).test(l))).length;
    }
    case "typesCreatureParmi": {
      const types = new Set(permanents(spec.filter).flatMap((c) => typesDeCreature(g, c)));
      return types.has("*") ? NOMBRE_DE_TYPES_DE_CREATURE : types.size;
    }
    case "memeNom": {
      const noms = new Map<string, number>();
      for (const c of permanents(spec.filter)) { const n = nomDe(g, c) ?? ""; noms.set(n, (noms.get(n) ?? 0) + 1); }
      return Math.max(0, ...noms.values());
    }
    case "memeType":
      return plusGrandGroupeDuMemeType(permanents(spec.filter).map((c) => typesDeCreature(g, c)));
    // Titan of Littjara : dans une capacité, « it » est la source ; dans une statique, la créature touchée est comptée dans la couche 7c (`layers.ts`).
    case "partageurs": {
      const src = g.cards[source.instanceId];
      const siens = src?.zone === "battlefield" ? typesDeCreature(g, src) : (src?.lastKnown?.typesCreature ?? []);
      return permanents(spec.filter).filter((c) => c.instanceId !== source.instanceId && partagentUnType(siens, typesDeCreature(g, c))).length;
    }
    case "typesDeLObjet":
      return 0;
    case "manaSymbols": {
      const cards = spec.in === "graveyard" ? me.zones.graveyard.map((id) => g.cards[id]!) : battlefield(g).filter((c) => c.controllerId === me.id && !c.faceDown);
      return cards.reduce((n, c) => {
        const data = g.cardData[c.cardId];
        const cost = data?.faces?.[c.faceIndex]?.manaCost || data?.manaCost || "";
        return n + [...cost.matchAll(/\{([^}]+)\}/g)].filter((s) => s[1]!.toUpperCase().split("/").includes(spec.color)).length;
      }, 0);
    }
    case "playersCompared": {
      const stat = (p: PlayerState) => (spec.stat === "life" ? p.life : spec.stat === "hand" ? p.zones.hand.length : nombreChez(p.id, spec.filter!));
      const mine = stat(me);
      return (spec.opponents ? adversaires : enJeu).filter((p) => p.id !== me.id && (spec.cmp === "more" ? stat(p) - mine : mine - stat(p)) >= (spec.by ?? 1)).length;
    }
    case "playersControlling":
      return (spec.opponents ? adversaires : enJeu).filter((p) => nombreChez(p.id, spec.filter) > 0).length;
    case "opponentsCombatDamagedBy":
      return adversaires.filter((p) => cur(p.combatDamagedBy) && p.combatDamagedBy!.sources.some((s) => s.id === source.instanceId || s.subtypes.includes(spec.orSubtype) || s.subtypes.includes("*"))).length;
    case "playersAttacked":
      return new Set(Object.entries(g.combat?.attackers ?? {}).filter(([a]) => !g.combat?.attackTargets?.[a]).map(([, p]) => p)).size;
    case "graveyardsAtLeast":
      return enJeu.filter((p) => p.zones.graveyard.length >= spec.min).length;
  }
}
