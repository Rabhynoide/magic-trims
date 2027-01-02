import { isModified } from "./statics-comptage.js";
import { lireConditionNom } from "./statics-noms.js";
import { conditionActivationHolds, parseConditionFait } from "./conditions-activation.js";
import { conditionFinDeTourHolds, parseConditionFinDeTour } from "./conditions-fin-de-tour.js";
import { conditionEntretienHolds, parseConditionEntretien } from "./conditions-entretien.js";
import { areTeammates, teamOf, isActivePlayer } from "./modes.js";
import { NUMBER_WORDS } from "./text.js";
import { colorsOf, creatureStats, isCreature } from "./combat.js";
import { basePT } from "./layers.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";
import { type CountSpec, type StaticCondition, filterHooks, matchesPermanent, parsePermanentFilter } from "./statics-types.js";
import { COLOR_WORDS, parseCount, parsePermanentSubject } from "./statics-filtres.js";
import { countValue, stateHasCreatureType, stateOf } from "./statics-comptage.js";
import { isCreatureSubtype } from "./statics-couts.js";
import { isPrime } from "./statics-divers.js";
import { isSuspended } from "./statics-mots-cles.js";
import { conditionTourHolds, parseConditionTour, sansLeSortDeLaSource } from "./statics-conditions-tour.js";
import { conditionEnPlusHolds, parseConditionEnPlus } from "./statics-conditions-en-plus.js";

/** Les types de carte (205.2a) comptés par le délire. */
export const CARD_TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];


const PREMIERS_TOURS = /^it(?:'s| is) your first(?:(?:,| or)( second))?(?:, or( third))? turn of the game$/i;
const COUNT_WORDS: Record<string, number> = { ...NUMBER_WORDS, a: 1, an: 1, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };

export const numberOf = (w: string): number | undefined => (/^\d+$/.test(w) ? parseInt(w, 10) : COUNT_WORDS[w.toLowerCase()]);

const pluralize = (np: string): string => /^(.+?)( with (?:power|toughness) \d+ or (?:greater|less))$/i.test(np) ? np.replace(/^(.+?)( with .+)$/i, (_, n, rest) => `${pluralize(n)}${rest}`) : np.replace(/(\S+)$/, (w) => (/y$/.test(w) && !/[aeiou]y$/.test(w) ? w.replace(/y$/, "ies") : /s$/.test(w) ? w : `${w}s`));


/**
 * « there are seven or more cards in your graveyard », « you control a Swamp », « you control three or more artifacts »,
 * « you have no cards in hand », « it's attacking » : la condition d'un « as long as », ou `null` si on ne la lit pas.
 */
export function parseStaticCondition(text: string): StaticCondition | null {
  const t = text.trim().replace(/\.$/, "").replace(/\s+/g, " ");
  return lireCondition(text) ?? parseConditionEnPlus(t, parseStaticCondition) ?? parseConditionFait(t, parseStaticCondition) ?? parseConditionFinDeTour(t, parseStaticCondition) ?? lireConditionNom(t, parseStaticCondition) ?? parseConditionEntretien(t, parseStaticCondition);
}

function lireCondition(text: string): StaticCondition | null {
  const t = text.trim().replace(/\.$/, "").replace(/\s+/g, " ");
  let m: RegExpExecArray | null;
  // Littjara Kinseekers, Synchronized Eviction : « you control at least two creatures that share a creature type ».
  if ((m = /^you control (?:at least (\w+)|(\w+) or more) creatures that share a creature type$/i.exec(t)) && numberOf((m[1] ?? m[2])!) !== undefined) {
    return { kind: "count", count: { kind: "memeType", filter: { types: ["creature"], whose: "you" } }, min: numberOf((m[1] ?? m[2])!)! };
  }
  // Endless Atlas : « you control three or more lands with the same name ».
  if ((m = /^you control (?:at least (\w+)|(\w+) or more) (.+?) with the same name(?: as one another)?$/i.exec(t)) && numberOf((m[1] ?? m[2])!) !== undefined) {
    const sujet = parseCount(`${m[3]!} you control`);
    if (sujet?.kind === "permanents") return { kind: "count", count: { kind: "memeNom", filter: sujet.filter }, min: numberOf((m[1] ?? m[2])!)! };
  }
  // White Glove Gourmand : « another Human died under your control this turn » (la source, sur le champ de bataille, n'est pas morte ce tour : tout Human mort compte).
  if ((m = /^(?:another|an?) ([A-Z][a-z]+|creature) died under (your|an opponent's) control this turn$/.exec(t))) {
    const sub = m[1] === "creature" ? undefined : m[1]!;
    return { kind: "count", count: { kind: "diedThisTurn", whose: m[2] === "your" ? "you" : "opponents", ...(sub ? { subtype: sub } : {}) }, min: 1 };
  }
  // Dark Wings Bring Your Downfall : « two or more creatures died under your control this turn ».
  if ((m = /^(\w+) or more creatures died under (your|an opponent's) control this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "diedThisTurn", whose: m[2]!.toLowerCase() === "your" ? "you" : "opponents" }, min: numberOf(m[1]!)! };
  }
  // Nothing Can Stop Me Now : « you've been dealt 5 or more damage this turn ».
  if ((m = /^you(?:'ve| have) been dealt (\w+) or more damage this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "damageTakenThisTurn", min: numberOf(m[1]!)! };
  // Mine Is the Only Truth : « you drew a card last turn » (le tour précédent, quel qu'en soit le joueur actif).
  if (/^you drew a card last turn$/i.test(t)) return { kind: "player", whose: "you", stat: "drewLastTurn", min: 1 };
  // I Know All, I See All : « three or more cards were put into your graveyard this turn from anywhere ».
  if ((m = /^(\w+) or more cards were put into your graveyard (?:from anywhere this turn|this turn from anywhere)$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "cardsToGraveyardThisTurn", min: numberOf(m[1]!)! };
  // Archenemy, au tour de l'équipe adverse : « they cast four or more spells this turn » (l'équipe adverse ensemble ; le joueur actif seul en Supervillain Rumble) ; « that player has less than half their starting life total » (le joueur actif).
  if ((m = /^they cast (\w+) or more spells this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "activeTeam", stat: "castThisTurn", min: numberOf(m[1]!)! };
  if (/^that player has less than half their starting life total$/i.test(t)) return { kind: "player", whose: "active", stat: "belowHalfStartingLife", min: 1 };
  // ED-E, Lonesome Eyebot : « the number of attacking creatures is greater than the number of quest counters on ~ ».
  if ((m = /^the number of (.+?) is greater than the number of (.+)$/i.exec(t))) {
    const a = parseCount(m[1]!);
    const b = parseCount(m[2]!);
    if (a && b) return { kind: "compare", a, b };
  }
  // Temple of Power : « red sources you controlled dealt 4 or more noncombat damage this turn ».
  if ((m = /^(white|blue|black|red|green) sources you controlled dealt (\d+) or more noncombat damage this turn$/i.exec(t))) return { kind: "player", whose: "you", stat: "colorNoncombatDamageThisTurn", color: ({ white: "W", blue: "U", black: "B", red: "R", green: "G" } as Record<string, string>)[m[1]!.toLowerCase()]!, min: parseInt(m[2]!, 10) };
  // Spinerock Knoll : « an opponent was dealt 7 or more damage this turn ».
  // Sidequest: Play Blitzball : « a player was dealt 6 or more combat damage this turn ».
  if ((m = /^(a player|an opponent) (?:was|has been) dealt (\w+) or more combat damage this turn$/i.exec(t)) && numberOf(m[2]!) !== undefined) return { kind: "player", whose: /^a /i.test(m[1]!) ? "someone" : "opponent", stat: "combatDamageTakenThisTurn", min: numberOf(m[2]!)! };
  if ((m = /^an opponent (?:was|has been) dealt (?:(\d+) or more )?damage this turn$/i.exec(t))) return { kind: "player", whose: "opponent", stat: "damageTakenThisTurn", min: m[1] ? parseInt(m[1], 10) : 1 };
  // Goblin Cohort, Silburlind Snapper : « you've cast a creature spell this turn », « … a noncreature spell this turn ».
  if ((m = /^you(?:'ve| have) cast an? ((?:non)?creature|artifact|enchantment|instant|sorcery|historic) spell this turn$/i.exec(t))) {
    const count = parseCount(`${m[1]!.toLowerCase()} spells you've cast this turn`);
    if (count) return { kind: "count", count, min: 1 };
  }
  // Lupine Prototype : « a player has no cards in hand » (un joueur suffit).
  if (/^a player has no cards in hand$/i.test(t)) return { kind: "player", whose: "someone", stat: "hand", max: 0 };
  // Hazoret, Godseeker : « you have max speed » (702.179f : vitesse 4).
  if (/^you have max speed$/i.test(t)) return { kind: "player", whose: "you", stat: "speed", min: 4 };
  // Ketramose, the New Dawn : « there are seven or more cards in exile » (tous les joueurs).
  if ((m = /^there are (\w+) or more (unlocked doors among Rooms you control|different names among unlocked doors of Rooms you control)$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "portesOuvertes", ...(/^different/i.test(m[2]!) ? { noms: true as const } : {}) }, min: numberOf(m[1]!)! };
  }
  if ((m = /^there are (\w+) or more cards in exile$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const count = parseCount("cards in exile");
    if (count) return { kind: "count", count, min: numberOf(m[1]!)! };
  }
  // Dreadlight Monstrosity : « you own a card in exile ».
  if (/^you own an? card in exile$/i.test(t)) {
    const count = parseCount("cards you own in exile");
    if (count) return { kind: "count", count, min: 1 };
  }
  // Glacial Crasher : « there is a Mountain on the battlefield » (au moins un).
  if ((m = /^there (?:is|are) an? (.+?) on the battlefield$/i.exec(t))) {
    const count = parseCount(`${pluralize(m[1]!)} on the battlefield`);
    if (count) return { kind: "count", count, min: 1 };
  }
  // War Falcon, Olog-hai Crusher, Howlpack Wolf : « you control a Knight or a Soldier », « another Wolf or Werewolf » (deux types de créature au choix).
  if ((m = /^you control (an?|another) ([A-Z][a-z]+) or (?:an? )?([A-Z][a-z]+)$/.exec(t)) && isCreatureSubtype(m[2]!) && isCreatureSubtype(m[3]!)) {
    const filter = parsePermanentSubject(`${m[1] === "another" ? "other " : ""}${pluralize(m[2]!)} you control`);
    if (filter) return { kind: "count", count: { kind: "permanents", filter: { ...filter, orSubtype: m[3]! } }, min: 1 };
  }
  if (/^you have an enduring story$/i.test(t)) return { kind: "designation", which: "enduringStory" };
  if (/^you have the city's blessing$/i.test(t)) return { kind: "designation", which: "citysBlessing" };
  // Sanwell, Avenger Ace : « an artifact creature you control is attacking » = « you control an attacking artifact creature ».
  if ((m = /^an? (.+?) you control is attacking$/i.exec(t))) return parseStaticCondition(`you control an attacking ${m[1]!}`);
  // Smirking Spelljacker : « if a card is exiled with it » (au moins une carte exilée avec la source, 607.2a).
  if (/^(?:a card is|there is a card|there are cards) exiled with (?:it|~|this (?:creature|artifact|enchantment|permanent))$/i.test(t)) return { kind: "count", count: { kind: "exiledWith" }, min: 1 };
  // River Song's Diary : « if there are four or more cards exiled with this artifact » (607.2a).
  if ((m = /^there are (\w+) or more (?:(creature|artifact|land) )?cards exiled with (?:it|~|this (?:creature|artifact|enchantment|permanent))$/i.exec(t))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isFinite(n)) return { kind: "count", count: { kind: "exiledWith", ...(m[2] ? { type: m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() } : {}) }, min: n };
  }
  // Groupe (700.8) : « you have a full party » (un Clerc, un Voleur, un Guerrier et un Magicien).
  if (/^you have a full party$/i.test(t)) return { kind: "count", count: { kind: "party" }, min: 4 };

  // Lieutenant (Thunderfoot Baloth) : « you control your commander » (un commandant dont vous êtes le propriétaire, 903.3).
  if (/^you control your commander$/i.test(t)) return { kind: "count", count: { kind: "permanents", filter: { types: [], whose: "you", commander: true, owned: true } }, min: 1 };
  // Zimone, All-Questioning : « a land entered the battlefield under your control this turn and you control a prime number of lands ».
  { const ce = /^(?:two|three) or more creatures entered the battlefield under your control this turn$/i.exec(t); if (ce) return { kind: "player", whose: "you", stat: "creaturesEnteredThisTurn", min: /^two/i.test(t) ? 2 : 3 }; }
  // Gargoyle Flock : « a creature entered the battlefield under your control this turn » ; Lictor : « … under an opponent's control this turn ».
  if (/^an? creature entered the battlefield under your control this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "creaturesEnteredThisTurn", min: 1 };
  if (/^an? creature entered the battlefield under an opponent's control this turn$/i.test(t)) return { kind: "player", whose: "opponent", stat: "creaturesEnteredThisTurn", min: 1 };
  // Raphael, Fiendish Savior : « a creature card was put into your graveyard from anywhere this turn ».
  if (/^a creature card was put into your graveyard from anywhere this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "creatureCardsToGraveyardThisTurn", min: 1 };
  // Enterprising Scallywag : « you descended this turn » (700.11 : une carte de permanent est allée dans votre cimetière ce tour).
  if (/^you descended this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "descendedThisTurn", min: 1 };
  if (/^an? land entered the battlefield under your control this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "landsEnteredThisTurn", min: 1 };
  if ((m = /^you control a prime number of (.+)$/i.exec(t))) {
    const count = parseCount(`${m[1]!} you control`);
    if (count) return { kind: "count", count, prime: true };
  }
  if ((m = /^(.+?) and (you control .+|an? land entered .+)$/i.exec(t))) {
    const a = parseStaticCondition(m[1]!);
    const b = parseStaticCondition(m[2]!);
    if (a && b) return { kind: "all", conds: [a, b] };
  }
  if (/^an? creature died this turn$/i.test(t)) return { kind: "creatureDied" };
  if (/^you control three or more creatures with different powers$/i.test(t)) return { kind: "coven" };
  // Mosswort Bridge, Ferocity : « creatures you control have total power 10 or greater ».
  if ((m = /^creatures you control have total power (\d+) or greater$/i.exec(t))) return { kind: "count", count: { kind: "power", filter: { types: ["creature"], whose: "you" }, total: true }, min: parseInt(m[1]!, 10) };
  // Orysa, Tide Choreographer : « creatures you control have total toughness 10 or greater ».
  if ((m = /^creatures you control have total toughness (\d+) or greater$/i.exec(t))) return { kind: "count", count: { kind: "power", filter: { types: ["creature"], whose: "you" }, total: true, toughness: true }, min: parseInt(m[1]!, 10) };
  // Lashwhip Predator : « your opponents control three or more creatures » (le total chez tous les adversaires).
  if ((m = /^your opponents control (\w+ or more|no) (.+)$/i.exec(t))) {
    const filter = parsePermanentSubject(`${m[2]!.replace(/\b(white|blue|black|red|green) or (?=(?:white|blue|black|red|green)\b)/gi, "$1 ")} your opponents control`);
    const n = /^no$/i.test(m[1]!) ? 0 : numberOf(m[1]!.split(" ")[0]!.toLowerCase());
    if (filter && n !== undefined) return /^no$/i.test(m[1]!) ? { kind: "count", count: { kind: "permanents", filter }, max: 0 } : { kind: "count", count: { kind: "permanents", filter }, min: n };
  }
  // Of One Mind : « you control a Human creature and a non-Human creature » (deux permanents distincts : « and » sépare deux conditions « you control »).
  if ((m = /^you control (an? [^,]+?) and (an? [^,]+)$/i.exec(t)) && !/ with | or /i.test(t)) {
    const a = parseStaticCondition(`you control ${m[1]!}`);
    const b = parseStaticCondition(`you control ${m[2]!}`);
    if (a && b) return { kind: "all", conds: [a, b] };
  }
  // Moonrager's Slash : « it's night » / « it's day » (702.145) ; Closing Statement : « it's your end step ».
  if ((m = /^it(?:'s| is) (night|day)$/i.exec(t))) return { kind: "self", state: m[1]!.toLowerCase() === "night" ? "night" : "day" };
  if (/^it(?:'s| is) your end step$/i.test(t)) return { kind: "self", state: "yourEndStep" };
  if (/^you(?:'ve| have) cast another spell this turn$/i.test(t)) return { kind: "castOther" };
  if ((m = /^you(?:'ve| have) cast another (white|blue|black|red|green) spell this turn$/i.exec(t))) return { kind: "castOther", color: COLOR_WORDS[m[1]!.toLowerCase()] };
  // Hour of Revelation : « there are ten or more nonland permanents on the battlefield ».
  if ((m = /^there are (\w+) or more (.+? on the battlefield)$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const count = parseCount(m[2]!);
    if (count) return { kind: "count", count, min: numberOf(m[1]!)! };
  }
  // Infusion (Tenured Concocter) : « you gained life this turn ».
  if (/^you(?:'ve| have)? gained or lost life this turn$/i.test(t)) return { kind: "any", conds: [{ kind: "player", whose: "you", stat: "lifeGainedThisTurn", min: 1 }, { kind: "player", whose: "you", stat: "lifeLostThisTurn", min: 1 }] };
  if (/^you(?:'ve| have)? gained life this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeGainedThisTurn", min: 1 };
  // Révolte (Airdrop Aeronauts) : « a permanent left the battlefield under your control this turn ».
  if (/^a permanent (?:you controlled )?left the battlefield under your control this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "permanentLeftThisTurn", min: 1 };
  // Raid (Nightsquad Commando) : « you attacked this turn ».
  if (/^you(?:'ve| have)? attacked this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "attackedThisTurn", min: 1 };
  // Robber of the Rich, Neyali, Neriv, Goblin Researcher : « you attacked with a Rogue / a token / a commander / this creature this turn ».
  if ((m = /^you(?:'ve| have)? attacked with (?:(~)|an? (token|commander|[A-Z][a-z]+)) this turn$/.exec(t))) return { kind: "attackedWith", what: m[1] ? "self" : m[2] === "token" || m[2] === "commander" ? m[2] : { subtype: m[2]! } };
  // Windbrisk Heights : « you attacked with three or more creatures this turn » (créatures déclarées attaquantes ce tour, tous combats confondus).
  if ((m = /^you(?:'ve| have)? attacked with (two|three|four|five|\d+) or more creatures this turn$/i.exec(t))) return { kind: "player", whose: "you", stat: "attackersThisTurn", min: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) };
  // Sanguine Indulgence : « you've gained 3 or more life this turn ».
  if ((m = /^you(?:'ve| have)? gained (\w+) or more life this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "lifeGainedThisTurn", min: numberOf(m[1]!)! };
  // Izzet Generatorium : « you've paid or lost four or more {E} this turn ».
  if ((m = /^you(?:'ve| have)? paid or lost (\w+) or more \{E\} this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "energySpentThisTurn", min: numberOf(m[1]!)! };
  // Fate of the Sun-Cryst : « it targets a tapped creature » (les cibles choisies en lançant le sort).
  if ((m = /^it targets a spell or ability that targets an? (.+)$/i.exec(t))) {
    const viseParmi = parsePermanentFilter(m[1]!);
    return viseParmi ? { kind: "targets", viseParmi } : null;
  }
  if ((m = /^it targets an? (.+)$/i.exec(t))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return { kind: "targets", filter };
    // Uncharted Voyage, Mystical Dispute, Revoke Demise : « an attacking or tapped creature », « a blue spell », « a creature card with mana value 3 or less ».
    const etat = filterHooks.decrireCible?.(m[1]!);
    if (etat) return { kind: "targets", etat };
  }
  // Wayta, Trainer Prodigy : « it targets two creatures you control ».
  if ((m = /^it targets (two|three|four) (\w+)s you control$/i.exec(t))) {
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    if (filter) return { kind: "targets", filter, nombre: numberOf(m[1]!)! };
  }
  if (/^you control a permanent of each color$/i.test(t)) return { kind: "controlsEachColor" };
  if (/^you(?:'re| are) the monarch$/i.test(t)) return { kind: "designation", which: "monarch" };
  // Queen Marchesa : « if an opponent is the monarch ».
  if (/^an opponent is the monarch$/i.test(t)) return { kind: "designation", which: "opponentMonarch" };
  const pasFini = /^you haven't completed (Tomb of Annihilation)$/i.exec(t);
  if (pasFini) return { kind: "not", cond: { kind: "designation", which: "completedDungeon", donjon: pasFini[1]! } };
  if (/^you(?:'ve| have) completed a dungeon$/i.test(t)) return { kind: "designation", which: "completedDungeon" };
  if (/^you have the initiative$/i.test(t)) return { kind: "designation", which: "initiative" };
  // Vitesse maximale (702.179f) : « Max speed — … » se lit « as long as your speed is 4 ».
  if (/^your speed is 4$/i.test(t)) return { kind: "player", whose: "you", stat: "speed", min: 4 };
  if (/^(?:~|it) is your ring-bearer$/i.test(t)) return { kind: "self", state: "ringBearer" };
  if (/^it(?:'s| is) attacking alone$/i.test(t)) return { kind: "self", state: "attackingAlone" };
  if ((m = /^(?:it|~|this creature)(?:'s| is) (attacking|untapped|tapped)$/i.exec(t))) return { kind: "self", state: m[1]!.toLowerCase() as "attacking" | "untapped" | "tapped" };
  // Ascendant Spirit : « ~ is a Warrior », « ~ is an Angel » (sous-type de créature de la source).
  if ((m = /^(?:~|it|this creature) is an? ([A-Z][a-z]+)$/.exec(t)) && isCreatureSubtype(m[1]!)) return { kind: "selfSubtype", subtype: m[1]! };
  if (/^you control a creature with power greater than its base power$/i.test(t)) return { kind: "controlsPowerAboveBase" };
  // The Reality Chip : « As long as ~ is attached to a creature » (Reconfigure, 702.151).
  if (/^(?:~|this permanent) is attached to a creature$/i.test(t)) return { kind: "self", state: "attachedToCreature" };
  if (/^it entered this turn$/i.test(t)) return { kind: "self", state: "enteredThisTurn" };
  if (/^(?:(?:~|it|this (?:permanent|enchantment|artifact|creature|land)) is|it's) on the battlefield$/i.test(t)) return { kind: "self", state: "onBattlefield" };
  if (/^it attacked this turn$/i.test(t)) return { kind: "self", state: "attackedThisTurn" };
  if (/^it(?:'s| is) not your turn$/i.test(t)) return { kind: "self", state: "opponentTurn" };
  if (/^(?:it|~|this creature)(?:'s| is) enchanted or equipped$/i.test(t)) return { kind: "any", conds: [{ kind: "self", state: "enchanted" }, { kind: "self", state: "equipped" }] };
  // Starting Town : « it's your first, second, or third turn of the game ».
  if ((m = PREMIERS_TOURS.exec(t))) return { kind: "premiersTours", max: m[2] ? 3 : m[1] ? 2 : 1 };
  if (/^tribute wasn't paid$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "tributPaye" } };
  if (/^it(?:'s| is) not your turn$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "yourTurn" } };
  if (/^it(?:'s| is) your turn$/i.test(t)) return { kind: "self", state: "yourTurn" };
  if (/^it(?:'s| is) the first combat phase of the turn$/i.test(t)) return { kind: "self", state: "firstCombatPhase" };
  if (/^it(?:'s| is) the first combat phase of your turn$/i.test(t)) return { kind: "self", state: "firstCombatPhaseYourTurn" };
  if (/^it(?:'s| is) your main phase$/i.test(t)) return { kind: "self", state: "yourMainPhase" };
  // Dose of Dawnglow : « if it isn't your main phase » (vérifié à la résolution).
  if (/^it isn't your main phase$/i.test(t)) return { kind: "self", state: "notYourMainPhase" };
  if (/^it(?:'s| is) attacking or blocking$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "notInCombat" } };
  // Karakyk Guardian, Palladia-Mors : depuis qu'il est sur le champ de bataille (un nouvel objet s'il l'a quitté, 400.7).
  if (/^(?:it|~|this creature) hasn't dealt damage yet$/i.test(t)) return { kind: "self", state: "noDamageDealtYet" };
  if (/^it(?:'s| is)n't attacking or blocking$/i.test(t)) return { kind: "self", state: "notInCombat" };
  if ((m = /^(?:it|~|this creature)(?:'s| is) (enchanted|equipped)$/i.exec(t))) return { kind: "self", state: m[1]!.toLowerCase() as "enchanted" | "equipped" };
  // Oracle's Vault : « there are three or more brick counters on ~ ».
  if ((m = /^there are (\w+) or more ([^ ]+) counters on (?:it|~|this (?:creature|artifact|enchantment|land|permanent))$/i.exec(t))) {
    const n = numberOf(m[1]!.toLowerCase());
    return n === undefined ? null : { kind: "selfCounters", counter: m[2]!.toLowerCase(), min: n };
  }
  // « it has a +1/+1 counter on it », « it has three or more oil counters on it » ; Skyknight Squire : « ~ has three or more +1/+1 counters on it ».
  if ((m = /^(?:it|~) has (an?|\w+ or more|\w+ or fewer) ([^ ]+) counters? on (?:it|him|her|them|~)$/i.exec(t))) {
    const q = m[1]!.toLowerCase();
    const n = /^an?$/.test(q) ? 1 : numberOf(q.split(" ")[0]!);
    if (n === undefined) return null;
    return /fewer$/.test(q) ? { kind: "selfCounters", counter: m[2]!.toLowerCase(), max: n } : { kind: "selfCounters", counter: m[2]!.toLowerCase(), min: n };
  }
  // Sab-Sunen, Luxa Embodied : « it has an odd number of counters on it » / « ~ has an even number of counters on it » (tous genres de marqueurs ; zéro est pair).
  if ((m = /^(?:it|~) has an? (odd|even) number of counters on (?:it|~)$/i.exec(t))) return { kind: "selfCounters", counter: "*", parity: m[1]!.toLowerCase() as "odd" | "even" };
  // Temple of Cyclical Time : « it has no time counters on it ».
  if ((m = /^it has no ([^ ]+) counters on it$/i.exec(t))) return { kind: "selfCounters", counter: m[1]!.toLowerCase(), max: 0 };
  // « you've cast two or more spells this turn », « you've drawn two or more cards this turn ».
  if ((m = /^you(?:'ve| have) (cast|drawn) (\w+) or more (?:spells|cards) this turn$/i.exec(t)) && numberOf(m[2]!) !== undefined) {
    return { kind: "player", whose: "you", stat: m[1]!.toLowerCase() === "cast" ? "castThisTurn" : "drawnThisTurn", min: numberOf(m[2]!)! };
  }
  if (/^you haven't cast a spell this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "castThisTurn", max: 0 };
  // The Chain Veil : « you didn't activate a loyalty ability of a planeswalker this turn ».
  if (/^you didn't activate a loyalty ability of a planeswalker this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "loyaltyActivatedThisTurn", max: 0 };
  // Délire : « there are four or more card types among cards in your graveyard ».
  if ((m = /^there are (\w+) or more card types among cards in your graveyard$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "graveyardTypes" }, min: numberOf(m[1]!)! };
  }
  // Syndicate Infiltrator, Snooping Newsie, Sanguine Spy : « there are five or more mana values among cards in your graveyard » (nombre de valeurs de mana différentes).
  if ((m = /^there are (\w+) or more mana values among cards in your graveyard$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "cards", zones: ["graveyard"], whose: "you", card: {}, measure: "distinctMv" }, min: numberOf(m[1]!)! };
  }
  // Game Over : « a player's life total is less than or equal to half their starting life total » (n'importe quel joueur, vous compris).
  if (/^a player's life total is less than or equal to half their starting life total$/i.test(t)) {
    return { kind: "any", conds: [{ kind: "player", whose: "you", stat: "atMostHalfStartingLife", min: 1 }, { kind: "player", whose: "opponent", stat: "atMostHalfStartingLife", min: 1 }] };
  }
  // Heroic Return : « a creature is attacking you ».
  if (/^an? creature is attacking you$/i.test(t)) return { kind: "count", count: { kind: "attackingYou" }, min: 1 };
  // Avatar of Woe : « there are ten or more creature cards total in all graveyards ».
  if ((m = /^there are (\w+) or more ((?:creature|artifact|enchantment|land|instant|sorcery) )?cards total in all graveyards$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "graveyard", types: m[2] ? [m[2].trim().toLowerCase()] : [], whose: "all" }, min: numberOf(m[1]!)! };
  }
  // Swimmer in Nightmares : « there are ten or more cards in a single graveyard » (le cimetière le plus rempli).
  if ((m = /^there are (\w+) or more ((?:creature|artifact|enchantment|land|instant|sorcery) )?cards in a single graveyard$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "graveyard", types: m[2] ? [m[2].trim().toLowerCase()] : [], whose: "single" }, min: numberOf(m[1]!)! };
  }
  // Octavia, Living Thesis : « you have eight or more instant and/or sorcery cards in your graveyard » (= « there are … »).
  if ((m = /^you have (\w+ or more (?:[a-z]+(?: and\/or [a-z]+)? )?cards in your graveyard)$/i.exec(t))) return parseStaticCondition(`there are ${m[1]!}`);
  // Leaves from the Vine : « there's a creature or Lesson card in your graveyard » : l'un ou l'autre.
  if ((m = /^there(?:'s| is) an? (\w+) or (\w+) card in your graveyard$/i.exec(t))) {
    const conds = [m[1]!, m[2]!].map((x) => parseStaticCondition(`there is a ${x} card in your graveyard`));
    if (conds.every((x): x is StaticCondition => !!x)) return { kind: "any", conds };
  }
  // Seuil : « there are seven or more cards in your graveyard », « there is a land card in your graveyard », « there are no cards in your graveyard ».
  if ((m = /^there (?:are|is) (no|an?|\w+ or more|at least \w+) (.+? in your graveyards?)$/i.exec(t))) {
    const what = m[2]!.replace(/ in your graveyards?$/, "");
    const count = parseCount(`${pluralize(what)} in your graveyard`);
    const q = m[1]!.toLowerCase();
    if (!count) return null;
    if (q === "no") return { kind: "count", count, max: 0 };
    if (/^an?$/.test(q)) return { kind: "count", count, min: 1 };
    // Tomb Tyrant : « there are at least three Zombie creature cards in your graveyard » (= « three or more »).
    const n = numberOf(q.startsWith("at least ") ? q.slice(9) : q.split(" ")[0]!);
    return n === undefined ? null : { kind: "count", count, min: n };
  }
  // Windwright Mage, Aang : « an artifact card is in your graveyard », « there's a Lesson card in your graveyard ».
  if ((m = /^(?:there(?:'s| is) (?:an?) (.+?) card|an? (.+?) card is) in your graveyard$/i.exec(t))) {
    const count = parseCount(`${pluralize(`${m[1] ?? m[2]!} card`)} in your graveyard`);
    return count ? { kind: "count", count, min: 1 } : null;
  }
  // Ephara : « you control at least three other enchantments ».
  if ((m = /^you control at least (\w+) other (.+)$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const filter = parsePermanentSubject(`other ${pluralize(m[2]!)} you control`);
    return filter ? { kind: "count", count: { kind: "permanents", filter }, min: numberOf(m[1]!)! } : null;
  }
  // Field of the Dead : « you control seven or more lands with different names » (nombre de noms de terrains différents, comme « differently named lands you control »).
  if ((m = /^you control (\w+) or more lands with different names$/i.exec(t))) {
    const n = numberOf(m[1]!);
    return n === undefined ? null : { kind: "count", count: { kind: "namedLands" }, min: n };
  }
  // Liliana's Contract : « you control four or more Demons with different names ».
  if ((m = /^you control (\w+) or more (.+?) with different names$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const filter = parsePermanentSubject(`${m[2]!} you control`);
    if (filter) return { kind: "count", count: { kind: "namedPermanents", filter }, min: numberOf(m[1]!)! };
  }
  // « you control three or more artifacts », « you control a Swamp », « you control another artifact », « you control no untapped lands ».
  if ((m = /^you control (no|an?|another|\w+ or more) (.+)$/i.exec(t))) {
    const q = m[1]!.toLowerCase();
    const phrase = `${q === "another" ? "another " : ""}${m[2]!}`;
    const base = phrase.replace(/\b(white|blue|black|red|green) or (?=(?:white|blue|black|red|green)\b)/gi, "$1 ");
    // « a creature with flying » : le complément « with … » se place après « you control » (« creatures you control with flying »).
    const withTail = /^(.+?) (with (?:decayed|flying|reach|trample|haste|deathtouch|lifelink|vigilance|menace|first strike|power .+|toughness .+|an? [^ ]+ counter on it|[^ ]+ counters on them|an? [A-Z][a-z]+ attached to it))$/i.exec(base);
    const filter = parsePermanentSubject(withTail ? `${pluralize(withTail[1]!)} you control ${withTail[2]!}` : `${/ of the chosen color$/i.test(base) ? base : pluralize(base)} you control`);
    if (!filter) return null;
    const count: CountSpec = { kind: "permanents", filter };
    if (q === "no") return { kind: "count", count, max: 0 };
    if (q === "a" || q === "an" || q === "another") return { kind: "count", count, min: 1 };
    const n = numberOf(q.split(" ")[0]!);
    return n === undefined ? null : { kind: "count", count, min: n };
  }
  // « an opponent controls an Island », « no opponent controls a creature », « any player controls a black permanent ».
  if ((m = /^(an opponent|no opponent|any player) controls (an?|\w+ or more) (.+)$/i.exec(t))) {
    const phrase = pluralize(m[3]!.replace(/\b(white|blue|black|red|green) or (?=(?:white|blue|black|red|green)\b)/gi, "$1 "));
    const filter = /^any player/i.test(m[1]!) ? parsePermanentSubject(`${phrase} on the battlefield`) : parsePermanentSubject(`${phrase} an opponent controls`);
    if (!filter) return null;
    const count: CountSpec = { kind: "permanents", filter };
    if (/^no/i.test(m[1]!)) return { kind: "count", count, max: 0 };
    const q = m[2]!.toLowerCase();
    const n = /^an?$/.test(q) ? 1 : numberOf(q.split(" ")[0]!);
    return n === undefined ? null : { kind: "count", count, min: n };
  }
  // Beza, the Bounding Spring : « an opponent has more life than you », « an opponent has more cards in hand than you ».
  // Frodo, Adventurous Hobbit.
  if ((m = /^(?:~|it) is your ring-bearer and the ring has tempted you (two|three|four) or more times this game$/i.exec(t))) return { kind: "all", conds: [{ kind: "self", state: "ringBearer" }, { kind: "anneauTente", min: { two: 2, three: 3, four: 4 }[m[1]!.toLowerCase() as "two" | "three" | "four"] }] };
  if ((m = /^an opponent has more (life|cards in hand) than you$/i.exec(t))) return { kind: "opponentHasMore", stat: /^life$/i.test(m[1]!) ? "life" : "hand" };
  // Hagra Mauling : « an opponent controls no basic lands ».
  if ((m = /^an opponent controls no (.+)$/i.exec(t))) {
    const filter = parsePermanentSubject(`${pluralize(m[1]!)} you control`);
    if (filter) return { kind: "opponentControlsNo", filter };
  }
  // Isolated Watchtower : « an opponent controls at least two more lands than you ».
  if ((m = /^an opponent controls at least (\w+) more (.+) than you$/i.exec(t))) {
    const by = numberOf(m[1]!);
    const filter = parsePermanentSubject(`${m[2]!} you control`);
    if (filter && by !== undefined) return { kind: "opponentControlsMore", filter, by };
  }
  // Verge Rangers : « an opponent controls more lands than you ».
  if ((m = /^an opponent controls more (.+) than you$/i.exec(t))) {
    const filter = parsePermanentSubject(`${m[1]!} you control`);
    if (filter) return { kind: "opponentControlsMore", filter };
  }
  // Athreos, Shroud-Veiled : « your devotion to white and black is less than seven » (un décompte comparé à un nombre).
  if ((m = /^(your devotion to .+|your life total) is (less than|greater than) (\w+)$/i.exec(t)) && numberOf(m[3]!) !== undefined) {
    const count = parseCount(m[1]!);
    const n = numberOf(m[3]!)!;
    if (count) return /^less/i.test(m[2]!) ? { kind: "count", count, max: n - 1 } : { kind: "count", count, min: n + 1 };
  }
  if ((m = /^(\w+) or more players have lost the game$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "count", count: { kind: "playersLost" }, min: numberOf(m[1]!)! };
  // Anya, Merciless Angel : « an opponent's life total is less than half their starting life total ».
  if ((m = /^(your|an opponent's) life total is less than half (?:your|their) starting life total$/i.exec(t))) {
    return { kind: "player", whose: /^your$/i.test(m[1]!) ? "you" : "opponent", stat: "belowHalfStartingLife", min: 1 };
  }
  // Corrupted : « an opponent has three or more poison counters », « an opponent is poisoned » ; « you have N or more experience counters ».
  if ((m = /^(you|an opponent) (?:have|has) (\w+) or more (poison|experience|rad) counters?$/i.exec(t)) && numberOf(m[2]!) !== undefined) {
    return { kind: "player", whose: /^you$/i.test(m[1]!) ? "you" : "opponent", stat: "playerCounter", counter: m[3]!.toLowerCase(), min: numberOf(m[2]!)! };
  }
  // Cindering Cutthroat, Hired Claw : « an opponent lost life this turn », « you lost life this turn ».
  if ((m = /^(you|an opponent) lost (\d+|[a-z]+) or more life this turn$/i.exec(t)) && numberOf(m[2]!) !== undefined) return { kind: "player", whose: /^you$/i.test(m[1]!) ? "you" : "opponent", stat: "lifeLostThisTurn", min: numberOf(m[2]!)! };
  if ((m = /^(you|an opponent) lost life this turn$/i.exec(t))) return { kind: "player", whose: /^you$/i.test(m[1]!) ? "you" : "opponent", stat: "lifeLostThisTurn", min: 1 };
  if ((m = /^(you are|an opponent is) poisoned$/i.exec(t))) return { kind: "player", whose: /^you/i.test(m[1]!) ? "you" : "opponent", stat: "playerCounter", counter: "poison", min: 1 };
  // Points de vie et cartes : « you have 30 or more life », « an opponent has 10 or less life », « you have no cards in hand ».
  if ((m = /^(you|an opponent) (?:have|has) (\w+)(?: or (more|less|fewer))? (life|cards? in (?:(?:your|their) )?hand|cards? in (?:your|their) graveyard)$/i.exec(t))) {
    const n = m[2]!.toLowerCase() === "no" ? 0 : numberOf(m[2]!);
    if (n === undefined) return null;
    const stat = /life/i.test(m[4]!) ? "life" : /hand/i.test(m[4]!) ? "hand" : "graveyard";
    const whose = /^you$/i.test(m[1]!) ? "you" : "opponent";
    if (m[2]!.toLowerCase() === "no") return { kind: "player", whose, stat, max: 0 };
    return m[3] && /^(less|fewer)$/i.test(m[3]) ? { kind: "player", whose, stat, max: n } : { kind: "player", whose, stat, min: n };
  }
  // Karsus Depthguard, Technodrome, Stature : « ~'s power is 5 or greater », « its power is 6 or greater », « her power is 1 or less ».
  if (/^(?:~|this card) is suspended$/i.test(t)) return { kind: "selfSuspended" };
  if ((m = /^(?:~'s|its|his|her) power is (\d+) or (greater|less)$/i.exec(t))) return m[2]!.toLowerCase() === "greater" ? { kind: "selfPower", min: parseInt(m[1]!, 10) } : { kind: "selfPower", min: Number.MIN_SAFE_INTEGER, max: parseInt(m[1]!, 10) };
  // Demon Wall : « ~ has a counter on it » ; Backstreet Bruiser : « there are two or more counters among creatures you control ».
  if (/^(?:it|~) has a counter on it$/i.test(t)) return { kind: "selfCounters", counter: "*", min: 1 };
  if ((m = /^there are (\w+) or more (counters among .+)$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const count = parseCount(m[2]!);
    if (count) return { kind: "count", count, min: numberOf(m[1]!)! };
  }
  // Wirecat : « an enchantment is on the battlefield » ; Shauku : « there's another creature on the battlefield » (la source exclue).
  if ((m = /^(?:an? (.+?) is|there(?:'s| is) (another .+?)) on the battlefield$/i.exec(t))) {
    const filter = parsePermanentSubject(`${m[1] ? pluralize(m[1]) : `other ${pluralize(m[2]!.replace(/^another /i, ""))}`} on the battlefield`);
    if (filter) return { kind: "count", count: { kind: "permanents", filter }, min: 1 };
  }
  // Faits du tour, négations, comparaisons, « A or B » (dernier recours, sans changer une lecture existante).
  return parseConditionTour(t, parseStaticCondition);
}


/** Le porteur de l'Anneau de son contrôleur (701.54c : il cesse de l'être s'il change de contrôleur). */
export function isRingBearer(g: GameState, card: CardInstance): boolean {
  return card.zone === "battlefield" && g.players[card.controllerId]?.ring?.bearer === card.instanceId;
}


/** Points de vie de départ d'un joueur (103.4 ; l'archenemy a les siens). */
export function startingLifeOf(g: GameState, id: PlayerId): number {
  return id === g.archenemyId ? g.settings.archenemyLife : g.settings.startingLife;
}

export function thisTurn(g: GameState, rec: { turn: number; count: number } | undefined): number {
  return rec?.turn === g.turn.number ? rec.count : 0;
}

/** « life total is less than half their starting life total » (Anya). */
export function belowHalfStartingLife(g: GameState, id: PlayerId): boolean {
  return g.players[id]!.life * 2 < startingLifeOf(g, id);
}


/** La condition est-elle remplie pour cette source (613 : évaluée à chaque calcul des couches) ? */
export function staticConditionHolds(g: GameState, cond: StaticCondition, source: CardInstance, castTargets?: { kind: "card" | "player"; id: string }[]): boolean {
  if (cond.kind === "not") return !staticConditionHolds(g, cond.cond, source, castTargets);
  if (cond.kind === "journal" || cond.kind === "sortsLances" || cond.kind === "forceAttaque" || cond.kind === "handHas" || cond.kind === "plusQue" || cond.kind === "cimetiereSource" || cond.kind === "enTete" || cond.kind === "plusFortes" || cond.kind === "etatSource" || cond.kind === "hote") return conditionTourHolds(g, cond, source);
  if (cond.kind === "autreControle" || cond.kind === "blesseParLegendaire" || cond.kind === "typesPermanentsCimetiere" || cond.kind === "adversairesAttaques" || cond.kind === "aCroise" || cond.kind === "sousTypeEtCimetiere" || cond.kind === "soi" || cond.kind === "controleContinu") return conditionActivationHolds(g, cond, source);
  if (cond.kind === "sourceCeTour" || cond.kind === "cibleViseTonCommandant" || cond.kind === "aBlesse" || cond.kind === "sourceABlesse" || cond.kind === "excesAdverse" || cond.kind === "autrePerteDeVie" || cond.kind === "sortDepuis" || cond.kind === "jouee" || cond.kind === "cimetiereHorsJeu" || cond.kind === "joueurSans" || cond.kind === "terrainsTous" || cond.kind === "laPlusForte") return conditionFinDeTourHolds(g, cond, source);
  if (cond.kind === "lanceNomme" || cond.kind === "soiValeurDeMana" || cond.kind === "couleurCommune" || cond.kind === "dessus" || cond.kind === "typesExiles" || cond.kind === "avecMarqueurs" || cond.kind === "transforme" || cond.kind === "attacheA" || cond.kind === "blessuresHorsCombat" || cond.kind === "attaquantsDuTour" || cond.kind === "lance" || cond.kind === "forceParite" || cond.kind === "sansBlessureDeCombat" || cond.kind === "bloquee" || cond.kind === "faceA") return conditionEnPlusHolds(g, cond, source);
  if (cond.kind === "tourPrecedent" || cond.kind === "sansBlessureDepuis" || cond.kind === "attaqueDernierTour" || cond.kind === "seulEnTete" || cond.kind === "preparee" || cond.kind === "laPlusEndurante" || cond.kind === "typesDeBase" || cond.kind === "typesEnTout" || cond.kind === "bibliothequeVide" || cond.kind === "nombreControle" || cond.kind === "mainVideAuDebut" || cond.kind === "combatDepuisEntretien" || cond.kind === "hoteAttache") return conditionEntretienHolds(g, cond, source);
  const within = (n: number) => (cond.kind === "self" || cond.kind === "selfSubtype" || cond.kind === "controlsPowerAboveBase" || cond.kind === "designation" || cond.kind === "controlsEachColor" || cond.kind === "creatureDied" || cond.kind === "coven" || cond.kind === "selfSuspended" || cond.kind === "castOther" || cond.kind === "targets" || cond.kind === "opponentControlsMore" || cond.kind === "opponentHasMore" || cond.kind === "opponentControlsNo" || cond.kind === "all" || cond.kind === "any" || cond.kind === "compare" || cond.kind === "anneauTente" || cond.kind === "premiersTours" || cond.kind === "attackedWith" ? true : (cond.min === undefined || n >= cond.min) && (cond.max === undefined || n <= cond.max));
  switch (cond.kind) {
    case "any":
      return cond.conds.some((c) => staticConditionHolds(g, c, source, castTargets));
    case "all":
      return cond.conds.every((c) => staticConditionHolds(g, c, source, castTargets));
    case "attackedWith": {
      const p = g.players[source.controllerId]!;
      if (cond.what === "self") return source.attackedTurn === g.turn.number;
      if (cond.what === "token" || cond.what === "commander") return p.attackedPlayersTurn?.turn === g.turn.number && !!p.attackedPlayersTurn[cond.what];
      const seen = p.turnSeen?.turn === g.turn.number ? p.turnSeen.attacked : [];
      return seen.includes("*") || seen.includes(cond.what.subtype);
    }
    case "compare":
      return countValue(g, cond.a, source) > countValue(g, cond.b, source);
    case "count": {
      const n = countValue(g, cond.count, source);
      if (cond.prime && !isPrime(n)) return false;
      return within(n);
    }
    case "premiersTours":
      return isActivePlayer(g, source.controllerId) && (g.players[source.controllerId]?.turnsBegun ?? 1) <= cond.max;
    case "player": {
      const value = (id: PlayerId) => {
        const p = g.players[id]!;
        if (cond.stat === "castThisTurn") return p.spellsCast?.turn === g.turn.number ? p.spellsCast.count : 0;
        if (cond.stat === "drawnThisTurn") return p.drawsThisTurn?.turn === g.turn.number ? p.drawsThisTurn.count : 0;
        if (cond.stat === "speed") return p.speed ?? 0;
        if (cond.stat === "attackedThisTurn") return p.attackedTurn === g.turn.number ? 1 : 0;
        if (cond.stat === "permanentLeftThisTurn") return p.leftBattlefieldTurn === g.turn.number ? 1 : 0;
        if (cond.stat === "attackersThisTurn") return p.attackedPlayersTurn?.turn === g.turn.number ? (p.attackedPlayersTurn.creatures ?? 0) : 0;
        if (cond.stat === "belowHalfStartingLife") return belowHalfStartingLife(g, id) ? 1 : 0;
        if (cond.stat === "atMostHalfStartingLife") return g.players[id]!.life * 2 <= startingLifeOf(g, id) ? 1 : 0;
        if (cond.stat === "lifeLostThisTurn") return p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0;
        if (cond.stat === "playerCounter") return cond.counter === "poison" ? p.poison : (p.counters?.[cond.counter ?? ""] ?? 0);
        if (cond.stat === "lifeGainedThisTurn") return p.lifeGainedThisTurn?.turn === g.turn.number ? p.lifeGainedThisTurn.amount : 0;
        if (cond.stat === "energySpentThisTurn") return p.energySpent?.turn === g.turn.number ? p.energySpent.amount : 0;
        if (cond.stat === "colorNoncombatDamageThisTurn") return p.noncombatDamageByColor?.turn === g.turn.number ? (p.noncombatDamageByColor.byColor[cond.color ?? ""] ?? 0) : 0;
        if (cond.stat === "combatDamageTakenThisTurn") return p.damageTakenThisTurn?.turn === g.turn.number ? (p.damageTakenThisTurn.combat ?? 0) : 0;
        if (cond.stat === "damageTakenThisTurn") return p.damageTakenThisTurn?.turn === g.turn.number ? p.damageTakenThisTurn.total : 0;
        if (cond.stat === "drewLastTurn") return (p.drawTurns ?? []).includes(g.turn.number - 1) ? 1 : 0;
        if (cond.stat === "cardsToGraveyardThisTurn") return p.cardsToGraveyardThisTurn?.turn === g.turn.number ? p.cardsToGraveyardThisTurn.count : 0;
        if (cond.stat === "creatureCardsToGraveyardThisTurn") return p.creatureCardsToGraveyardThisTurn?.turn === g.turn.number ? p.creatureCardsToGraveyardThisTurn.count : 0;
        if (cond.stat === "descendedThisTurn") return p.descendedThisTurn?.turn === g.turn.number ? p.descendedThisTurn.count : 0;
        if (cond.stat === "creaturesEnteredThisTurn") return p.creaturesEnteredThisTurn?.turn === g.turn.number ? p.creaturesEnteredThisTurn.count : 0;
        if (cond.stat === "landsEnteredThisTurn") return p.landsEnteredThisTurn?.turn === g.turn.number ? p.landsEnteredThisTurn.count : 0;
        if (cond.stat === "loyaltyActivatedThisTurn") return p.loyaltyActivated?.turn === g.turn.number ? p.loyaltyActivated.count : 0;
        if (cond.stat === "library") return p.zones.library.length;
        if (cond.stat === "lifeAboveStart") return p.life - startingLifeOf(g, id);
        if (cond.stat === "lifeAboveNoted") return p.life - (source.notedLife ?? p.life);
        return cond.stat === "life" ? p.life : cond.stat === "hand" ? p.zones.hand.length : p.zones.graveyard.length;
      };
      if (cond.whose === "you") return within(value(source.controllerId));
      if (cond.whose === "someone") return g.turnOrder.some((id) => !g.players[id]!.hasConceded && within(value(id)));
      if (cond.whose === "everyone") return g.turnOrder.every((id) => g.players[id]!.hasConceded || within(value(id)));
      if (cond.whose === "active") return within(value(g.turn.activePlayerId));
      // L'équipe dont c'est le tour, ensemble (Archenemy), ou le seul joueur actif (Supervillain Rumble) ; un joueur parti pendant ce tour compte encore (800.4i).
      if (cond.whose === "activeTeam") return within((g.settings.sharedTurns ? teamOf(g, g.turn.activePlayerId) : [g.turn.activePlayerId]).reduce((s, id) => s + value(id), 0));
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && within(value(id)));
    }
    case "creatureDied":
      return g.creatureDiedTurn === g.turn.number;
    case "selfSuspended":
      return isSuspended(g, source);
    case "selfPower":
      return source.zone === "battlefield" && isCreature(g, source) && creatureStats(g, source).power >= cond.min && (cond.max === undefined || creatureStats(g, source).power <= cond.max);
    case "coven": {
      // Coven : trois créatures ou plus aux forces toutes différentes (trois valeurs distinctes suffisent).
      const powers = new Set(g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c)).map((c) => creatureStats(g, c).power));
      return powers.size >= 3;
    }
    case "castOther": {
      const history = g.players[source.controllerId]?.castHistory;
      return history?.turn === g.turn.number && sansLeSortDeLaSource(history.spells, source).some((r) => !cond.color || r.colors.includes(cond.color));
    }
    case "targets":
      if (cond.viseParmi) {
        const vise = cond.viseParmi;
        return !!castTargets?.some((t) => t.kind === "card" && g.cards[t.id]?.zone === "stack" && (g.cards[t.id]!.targets ?? []).some((v) => v.kind === "card" && g.cards[v.id]?.zone === "battlefield" && matchesPermanent(g, g.cards[v.id]!, vise, source.controllerId)));
      }
      if (cond.etat) return !!castTargets?.some((t) => filterHooks.cibleRepond?.(g, cond.etat!, t, source.controllerId, source.instanceId));
      return (castTargets ?? []).filter((t) => t.kind === "card" && !!g.cards[t.id] && !!cond.filter && matchesPermanent(g, g.cards[t.id]!, cond.filter, source.controllerId)).length >= (cond.nombre ?? 1);
    case "selfCounters": {
      const held = cond.counter === "*" ? Object.values(source.counters).reduce((a, n) => a + (n ?? 0), 0) : (source.counters[cond.counter] ?? 0);
      if (cond.parity) return held % 2 === (cond.parity === "odd" ? 1 : 0);
      return within(held);
    }
    case "opponentControlsMore": {
      const count = (id: PlayerId) => countValue(g, { kind: "permanents", filter: cond.filter }, { ...source, controllerId: id } as CardInstance);
      const mine = count(source.controllerId);
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && count(id) >= mine + (cond.by ?? 1));
    }
    case "opponentHasMore": {
      const stat = (id: PlayerId) => (cond.stat === "life" ? g.players[id]!.life : g.players[id]!.zones.hand.length);
      const mine = stat(source.controllerId);
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && stat(id) > mine);
    }
    case "anneauTente":
      return (g.players[source.controllerId]?.ring?.tempted ?? 0) >= cond.min;
    case "opponentControlsNo": {
      const count = (id: PlayerId) => countValue(g, { kind: "permanents", filter: cond.filter }, { ...source, controllerId: id } as CardInstance);
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && count(id) === 0);
    }
    case "controlsEachColor": {
      const seen = new Set((g.players[source.controllerId]?.zones.battlefield ?? []).flatMap((id) => colorsOf(g, g.cards[id]!)));
      return ["W", "U", "B", "R", "G"].every((c) => seen.has(c));
    }
    case "designation":
      if (cond.which === "completedDungeon") return (g.players[source.controllerId]?.completedDungeons ?? []).some((d) => !cond.donjon || d === cond.donjon);
      if (cond.which === "enduringStory") return !!g.players[source.controllerId]?.enduringStory;
      if (cond.which === "initiative") return g.initiative === source.controllerId;
      if (cond.which === "opponentMonarch") return !!g.monarch && !areTeammates(g, g.monarch, source.controllerId);
      return cond.which === "citysBlessing" ? !!g.players[source.controllerId]?.citysBlessing : g.monarch === source.controllerId;
    case "controlsPowerAboveBase":
      return (g.players[source.controllerId]?.zones.battlefield ?? []).some((id) => {
        const c = g.cards[id]!;
        return isCreature(g, c) && creatureStats(g, c).power > basePT(g, c).power;
      });
    case "selfSubtype":
      return source.zone === "battlefield" && stateHasCreatureType(stateOf(g, source), cond.subtype);
    case "self": {
      const attached = (type: RegExp) => Object.values(g.cards).some((c) => c.zone === "battlefield" && c.attachedTo === source.instanceId && type.test(g.cardData[c.cardId]?.typeLine ?? ""));
      switch (cond.state) {
        case "savoirCeTour": {
          // Summon: Brynhildr : le joueur de la capacité a mis un marqueur de savoir sur ce permanent ce tour, même s'il est parti depuis.
          const mis = g.players[source.controllerId]?.savoirMis;
          return mis?.turn === g.turn.number && mis.ids.includes(source.instanceId);
        }
        case "ringBearer":
          return isRingBearer(g, source);
        case "modified":
          return isModified(g, g.cards[source.instanceId] ?? source);
        case "impendingPaid":
          return !!source.impending;
        case "harnessed":
          return !!g.cards[source.instanceId]?.harnessed;
        case "solved":
          return !!g.cards[source.instanceId]?.solved;
        case "tributPaye":
          return !!(g.cards[source.instanceId] ?? source).tributPaye;
        case "onBattlefield":
          return g.cards[source.instanceId]?.zone === "battlefield";
        case "attacking":
          return !!g.combat?.attackers[source.instanceId];
        case "blocked":
          return !!g.combat?.attackers[source.instanceId] && g.combat.blocked.includes(source.instanceId);
        case "blocking":
          return !!(g.combat?.blockers[source.instanceId] || g.combat?.formerBlockers?.[source.instanceId]);
        case "blockedThisTurn":
        case "didBlockThisTurn":
          return g.journalTour?.turn === g.turn.number && g.journalTour.faits.some((f) => f.k === "bloque" && (cond.state === "blockedThisTurn" ? f.face?.id : f.id) === source.instanceId);
        case "attackingAlone":
          return !!g.combat?.attackers[source.instanceId] && Object.keys(g.combat.attackers).length === 1;
        case "tapped":
          return !!source.tapped;
        case "untapped":
          return !source.tapped;
        case "controleCeTour":
          return !!source.summoningSick;
        case "enteredThisTurn":
          return source.enteredTurn === g.turn.number;
        case "attackedThisTurn":
          return source.attackedTurn === g.turn.number;
        case "attackedThisCombat":
        case "attackedOrBlockedThisCombat": {
          const combat = g.combat;
          if (!combat) return false;
          const id = source.instanceId;
          const attacked = !!(combat.attackers[id] || combat.formerAttackers?.[id]);
          return attacked || (cond.state === "attackedOrBlockedThisCombat" && !!(combat.blockers[id] || combat.formerBlockers?.[id]));
        }
        case "tourSupplementaire":
          return !!g.turn.supplementaire;
        case "yourTurn":
          return isActivePlayer(g, source.controllerId);
        case "night":
        case "day":
          return g.dayNight === cond.state;
        case "yourEndStep":
          return isActivePlayer(g, source.controllerId) && g.turn.step === "end";
        case "firstCombatPhase":
          return (g.turn.combats ?? 0) <= 1;
        case "firstCombatPhaseYourTurn":
          return (g.turn.combats ?? 0) <= 1 && isActivePlayer(g, source.controllerId);
        case "yourMainPhase":
        case "notYourMainPhase":
          return (isActivePlayer(g, source.controllerId) && (g.turn.step === "main1" || g.turn.step === "main2")) === (cond.state === "yourMainPhase");
        case "opponentTurn":
          return g.turn.activePlayerId !== source.controllerId && !areTeammates(g, g.turn.activePlayerId, source.controllerId);
        case "noDamageDealtYet":
          return source.aBlesse !== (source.moves ?? 0);
        case "notInCombat":
          return !g.combat?.attackers[source.instanceId] && !Object.keys(g.combat?.blockers ?? {}).includes(source.instanceId);
        case "attachedToCreature": {
          const host = source.attachedTo ? g.cards[source.attachedTo] : undefined;
          return !!host && host.zone === "battlefield" && isCreature(g, host);
        }
        case "enchanted":
          return attached(/\bAura\b/);
        case "equipped":
          return attached(/\bEquipment\b/);
      }
    }
  }
}
