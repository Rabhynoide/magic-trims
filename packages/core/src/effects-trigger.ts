/** Lecture des phrases d'un déclencheur (« they lose 2 life », « you gain that much life »…). */
import { parseStaticCondition } from "./statics-conditions.js";
import { parseCount } from "./statics-filtres.js";
import { COUNTER_KIND_WORDS, amount, neg, parsePermanentFilter, permanentLabel, playerTarget } from "./effects-filters.js";
import { parseGraveyardReturn } from "./effects-graveyard.js";
import { counterKind, parseToken } from "./effects-helpers.js";
import { parseSpellFilter, spellLabel } from "./effects-match.js";
import { quantityOf } from "./effects-variable.js";
import { perPlayerCount } from "./effects-subject.js";
import { knownKeyword } from "./effects-support.js";
import { jetonNomme } from "./trigger-pieces.js";
import { type Amount, type Effect, type ExchangeRelation, type PermanentFilter, type TargetSpec, type Who, graveyardLabel, parseGraveyardTarget } from "./effects-types.js";
/** Lecture d'une capacité déclenchée entière (installée par `triggers.ts`, pour éviter un import circulaire). */
let triggerTextReadable: ((text: string) => boolean) | undefined;
export function installTriggerTextCheck(check: (text: string) => boolean, statics?: (text: string) => boolean): void {
  triggerTextReadable = check;
  staticTextReadable = statics;
}
/** Lecture d'effets statiques seuls (Arlinn : « Until your next turn, you may cast creature spells as though they had flash, and … »). */
let staticTextReadable: ((text: string) => boolean) | undefined;
import { ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, CANT_BE_BLOCKED, CANT_BE_BLOCKED_POWER_LE_2, MUST_BE_BLOCKED, NUMBER_WORDS, keywordList, NUM } from "./text.js";
import { RE_JUSQU_A_TON_PROCHAIN_TOUR, RE_DEFAUSSER_SA_MAIN, RE_EXILER_DESSUS_BIBLIOTHEQUE, RE_LA_TENTATION_DE_LANNEAU } from "./motifs-phrases.js";

/**
 * Phrases propres aux capacités déclenchées, qui parlent de l'événement
 * (« they lose 2 life », « you gain that much life »…). `null` si la phrase
 * n'en est pas une.
 */
/** Qui explore ou connive : la source, la créature de l'événement (ou la cible de la phrase d'avant), une cible, ou chaque permanent d'un filtre ; `null` si le sujet n'est pas lu. */
function quiAgit(sujet: string, target: (spec: TargetSpec) => number, lastTarget: () => number): "self" | "event" | { target: number } | { all: PermanentFilter } | null {
  const w = sujet.trim();
  if (/^~$/.test(w)) return "self";
  if (/^(?:it|he|she|they|that creature)$/i.test(w)) return lastTarget() >= 0 ? { target: lastTarget() } : "event";
  let m: RegExpExecArray | null;
  if ((m = /^(up to one )?(another )?target (.+?)( that crewed it this turn)?$/i.exec(w))) {
    const filter = parsePermanentFilter(m[3]!);
    if (!filter) return null;
    return { target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}), ...(m[2] ? { another: true } : {}), ...(m[4] ? { crewedIt: true } : {}) }) };
  }
  if ((m = /^each (.+ you control)$/i.exec(w))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { all: filter } : null;
  }
  return null;
}

export function parseTriggerSentence(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Effect[] | null {
  const much = (text: string): Amount => (/that much/i.test(text) ? "event" : amount(text));
  const AMT = `(${NUM.slice(1, -1)}|that much)`;
  let m: RegExpExecArray | null;
  // Prowling Geistcatcher : « If that creature was a token, put a +1/+1 counter on this creature » : l'effet n'a lieu que si l'objet de l'événement était un jeton.
  if ((m = /^if that (?:creature|permanent|artifact|enchantment|land) was a token, (.+)$/i.exec(s))) {
    const inner = parseTriggerSentence(m[1]!, target, lastTarget);
    return inner && inner.length > 0 ? inner.map((e) => ({ ...e, ifEventToken: true })) : null;
  }
  // Prolifération (701.27).
  if (/^proliferate$/i.test(s)) return [{ type: "proliferate" }];
  // Voyage dans le temps (701.56) : « time travel », « time travel three times », « time travel, then time travel ».
  if ((m = /^(?:then )?time travel(?: (twice|two times|three times))?(, then time travel)?$/i.exec(s))) {
    const n = (m[1] ? (/three/i.test(m[1]) ? 3 : 2) : 1) + (m[2] ? 1 : 0);
    return Array.from({ length: n }, () => ({ type: "timeTravel" as const }));
  }
  // Panther Pounce : « Target player investigates. » ; Wernog : « each opponent investigates » (joueur ciblé ou groupe).
  if ((m = /^(target player|target opponent|each opponent|each player)(?: may)? investigates?$/i.exec(s)) && !/may/i.test(s)) {
    const w = m[1]!.toLowerCase();
    const who: Who = w === "each opponent" ? "opponents" : w === "each player" ? "all" : { target: target(playerTarget(w === "target player" ? "target player" : "target opponent")) };
    return [{ type: "investigate", count: 1, who }];
  }
  // Officious Interrogation : « Investigate X times, where X is the total number of creatures those players control. »
  if ((m = /^investigate X times, where X is (.+)$/i.exec(s)) && quantityOf(m[1]!, -1)) return [{ type: "investigate", count: quantityOf(m[1]!, -1)! }];
  // Flétrir (701.68) : « Blight 1. », « each opponent blights 1 », « target opponent blights 2 ».
  if ((m = /^(?:then )?(?:(you|each opponent|each player|target opponent|target player) )?blights? (\d+)$/i.exec(s))) {
    const w = m[1]?.toLowerCase();
    const who: Who = !w || w === "you" ? "you" : w === "each opponent" ? "opponents" : w === "each player" ? "all" : { target: target(playerTarget(w)) };
    return [{ type: "blight", who, count: parseInt(m[2]!, 10) }];
  }
  // Incuber (701.53) : « Incubate 3. », « incubate X, where X is … », « Incubate X twice, where X is … » (Glistening Dawn).
  if ((m = /^(?:then )?incubate (\d+|X)( twice)?(?:, where X is (.+))?$/i.exec(s))) {
    const counters: Amount | null = /^X$/i.test(m[1]!) ? (m[3] ? quantityOf(m[3], -1) ?? null : null) : parseInt(m[1]!, 10);
    if (counters === null) return null;
    return [{ type: "incubate", counters, ...(m[2] ? { times: 2 } : {}) }];
  }
  // Brimaz : « incubate X, where X is that spell's mana value » ; Excise the Imperfect : « its controller incubates X, where X is its mana value » ; Azog : « its controller amasses Goblins X, where X is that creature's power ».
  if ((m = /^its controller (?:incubates|amasses (\w+?)s?) (\d+|X)(?:, where X is (.+))?$/i.exec(s)) && lastTarget() >= 0) {
    const n: Amount | null = /^X$/i.test(m[2]!) ? (m[3] ? quantityOf(m[3], lastTarget()) : null) : parseInt(m[2]!, 10);
    const who: Who = { controllerOf: lastTarget() };
    if (n === null) return null;
    return [m[1] ? { type: "amass", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), who, count: n } : { type: "incubate", who, counters: n }];
  }
  // Habiliter : « empower Jace 3 », « Empower Jace X, where X is the number of Islands you control ».
  if ((m = /^(?:then )?empower (Jace) (\d+|X)(?:, where X is (.+))?$/i.exec(s))) {
    const n: Amount | null = /^X$/i.test(m[2]!) ? (m[3] ? quantityOf(m[3], -1) : null) : parseInt(m[2]!, 10);
    return n === null ? null : [{ type: "empower", subtype: "Jace", count: n }];
  }
  // Enquêter (701.16) : « Investigate. », « investigate twice », « its controller investigates », « investigate that many times » (Piper Wright).
  if ((m = /^(?:then )?(?:(you|its controller|that player|they) )?investigates?(?: (once|twice|three times|(\w+) times|that many times))?$/i.exec(s))) {
    const times = (m[2] ?? "once").toLowerCase();
    const count: Amount = times === "once" ? 1 : times === "twice" ? 2 : times === "three times" ? 3 : times === "that many times" ? "event" : amount(m[3]!);
    const w = m[1]?.toLowerCase();
    if (w === "its controller" && lastTarget() < 0) return null;
    const who: Who | undefined = w === "its controller" ? { controllerOf: lastTarget() } : w === "that player" || w === "they" ? "event" : undefined;
    if (typeof count === "number" && Number.isNaN(count)) return null;
    return [{ type: "investigate", count, ...(who ? { who } : {}) }];
  }
  if (/^(?:, )?(?:then )?(?:it|~) explores again$/i.test(s)) return [{ type: "explore", on: lastTarget() >= 0 ? { target: lastTarget() } : "event" }];
  // Explorer (701.44) : « it explores », « ~ explores », « target creature you control explores », « it explores, then it explores again », « it explores two times ».
  // Mask of the Schemer, Raffine : « connives X, where X is … » (701.50d) ; Jadelight Spelunker : « explores X times » ; Hakbal : « each Merfolk creature you control explores ».
  if ((m = /^(?:then )?(.+?) (explore|connive)s?(?:, then it explores (again)| (twice|(?:two|three|X) times)| (\d+|X))?(?:, where X is (.+))?$/i.exec(s))) {
    const explore = m[2]!.toLowerCase() === "explore";
    const nombre: Amount | null = m[6] ? (/^the amount of damage it dealt to that player$/i.test(m[6]) ? "event" : quantityOf(m[6], -1)) : "X";
    const on = quiAgit(m[1]!, target, lastTarget);
    if (on && nombre !== null && (explore ? !m[5] : !m[3] && !m[4]) && (!m[6] || /x/i.test(m[5] ?? m[4] ?? ""))) {
      if (!explore) return [{ type: "connive", on, ...(m[5] ? { n: /^x$/i.test(m[5]) ? nombre : parseInt(m[5], 10) } : {}) }];
      if (/^x/i.test(m[4] ?? "")) return [{ type: "explore", on, times: nombre }];
      const times = m[3] || /^tw/i.test(m[4] ?? "") ? 2 : /^three/i.test(m[4] ?? "") ? 3 : 1;
      return Array.from({ length: times }, () => ({ type: "explore" as const, on }));
    }
  }
  // Baron Strucker : « you may have it connive ».
  if ((m = /^have (.+?) (explore|connive)$/i.exec(s))) {
    const on = quiAgit(m[1]!, target, lastTarget);
    if (on) return [m[2]!.toLowerCase() === "explore" ? { type: "explore", on } : { type: "connive", on }];
  }
  if (/^ascend$/i.test(s)) return [{ type: "ascend" }];
  // Détenir (701.35) : « detain target creature an opponent controls », « detain up to two target nonland permanents your opponents control ».
  if ((m = /^detain (up to (one|two|three) )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[3]!.replace(/permanents\b/, "permanent").replace(/creatures\b/, "creature").replace(/your opponents control$/, "an opponent controls"));
    const n = m[2] ? { one: 1, two: 2, three: 3 }[m[2].toLowerCase()]! : 1;
    if (filter) return Array.from({ length: n }, () => ({ type: "detain" as const, target: target({ label: permanentLabel(filter), permanent: filter, ...(m![1] ? { upTo: true, distinct: true } : {}) }) }));
  }
  // Ashiok's Erasure, Spell Queller : « exile target spell (with mana value 4 or less) » ; Take It Back : « return target spell to its owner's hand ».
  if ((m = /^(exile|return) target (?:(.+) )?spell( an opponent controls)?(?: with mana value (\d+) or less)?( to its owner's hand)?$/i.exec(s)) && (m[1]!.toLowerCase() === "exile") === !m[5]) {
    const spec = m[2] ? parseSpellFilter(m[2]) : { types: [], notTypes: [] };
    if (spec) {
      const filter = { ...spec, ...(m[4] ? { maxManaValue: parseInt(m[4], 10) } : {}), ...(m[3] ? { opponentControls: true } : {}) };
      return [{ type: "spellToZone", target: target({ label: spellLabel(filter), spell: filter }), to: m[1]!.toLowerCase() === "exile" ? "exile" : "hand", ...(m[3] ? { linked: true } : {}) }];
    }
  }
  // Krark, the Thumbless : « return that spell to its owner's hand » (le sort lancé de l'événement, pas un contre).
  if (/^return that spell to its owner's hand$/i.test(s)) return [{ type: "spellToZone", event: true, to: "hand" }];
  // Lethal Scheme : « Each creature that convoked ~ connives » (701.50c).
  if (/^each creature that convoked ~ connives$/i.test(s)) return [{ type: "connive", on: "convokers" }];
  // Découvrir N (701.57) : « discover 4 », « that player discovers 3 ».
  if ((m = new RegExp(`^(?:then )?(?:(you|that player|they) )?discovers? ${NUM}$`, "i").exec(s)) && (typeof amount(m[2]!) === "number" || /^x$/i.test(m[2]!))) {
    const w = m[1]?.toLowerCase();
    return [{ type: "discover", count: amount(m[2]!), ...(w === "that player" || w === "they" ? { who: "event" as const } : {}) }];
  }
  // Forgotten Ancient : « move any number of +1/+1 counters from ~ onto other creatures » (122.5 : retirés de l'un, mis sur l'autre).
  if ((m = /^move any number of (\+1\/\+1|-1\/-1) counters from ~ onto other creatures$/i.exec(s))) return [{ type: "moveCountersFromSelf", kind: m[1]! }];
  // Hydra's Growth : « put a +1/+1 counter on enchanted creature », « double the number of +1/+1 counters on equipped creature ».
  if ((m = new RegExp(`^put ${NUM} (\\+1\\/\\+1|-1\\/-1) counters? on (?:enchanted|equipped) creature$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "counterAttached", kind: m[2]!, count: amount(m[1]!) as number }];
  }
  if ((m = /^double the number of (\+1\/\+1|-1\/-1) counters on (?:enchanted|equipped) creature$/i.exec(s))) return [{ type: "counterAttached", kind: m[1]!, count: 0, double: true }];
  // Suspecter (701.60) : « suspect it », « suspect target creature an opponent controls », « suspect enchanted creature ».
  if ((m = /^(?:then )?suspect (it|~|enchanted creature|(up to one )?(other |another )?target (.+))$/i.exec(s))) {
    const w = m[1]!.toLowerCase();
    if (w === "it") return [{ type: "suspect", on: lastTarget() >= 0 ? { target: lastTarget() } : "event" }];
    if (w === "~") return [{ type: "suspect", on: "self" }];
    if (w === "enchanted creature") return [{ type: "suspect", on: "enchanted" }];
    const filter = parsePermanentFilter(m[4]!);
    if (filter) return [{ type: "suspect", on: { target: target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { upTo: true } : {}), ...(m[3] ? { another: true } : {}) }) } }];
  }
  if (/^flip a coin$/i.test(s)) return [{ type: "flipCoin" }];
  if (/^that player flips a coin$/i.test(s)) return [{ type: "flipCoin", eventPlayer: true }];
  if (/^flip a coin until you lose a flip$/i.test(s)) return [{ type: "flipUntilLose" }];
  if (/^secretly choose an opponent$/i.test(s)) return [{ type: "chooseSecretOpponent" }];
  // Vote (701.38) : « starting with you, each player votes for grace or condemnation » (options en mots, pas des objets).
  if ((m = /^starting with you, each player votes for (.+)$/i.exec(s))) {
    const options = m[1]!.split(/, or |, | or /i).map((o) => o.trim().toLowerCase());
    if (options.length >= 2 && options.every((o) => /^[a-z' ]+$/.test(o) && !/^(?:an?|up to|one|each|another)\b/.test(o))) return [{ type: "vote", options }];
  }
  if ((m = /^(you may )?clash with an opponent$/i.exec(s))) return [{ type: "clash", ...(m[1] ? { optional: true } : {}) }];
  if ((m = /^roll a d(\d+)$/i.exec(s))) return [{ type: "rollDie", sides: parseInt(m[1]!, 10) }];
  // Wyll's Reversal : « Roll a d20 and add the greatest power among creatures you control » (modificateur, 706.2).
  // Luck Bobblehead : « Roll X six-sided dice, where X is the number of Bobbleheads you control » (706.2 : plusieurs lancers).
  if ((m = /^roll X six-sided dice, where X is (.+)$/i.exec(s)) && quantityOf(m[1]!, -1)) return [{ type: "rollDie", sides: 6, count: quantityOf(m[1]!, -1)! }];
  // Mr. House : « Roll a six-sided die plus an additional six-sided die for each mana from Treasures spent to activate this ability ».
  if (/^roll a six-sided die plus an additional six-sided die for each mana from Treasures spent to activate this ability$/i.test(s)) return [{ type: "rollDie", sides: 6, count: 1, plusTreasureMana: true }];
  if (/^roll a six-sided die$/i.test(s)) return [{ type: "rollDie", sides: 6 }];
  // Luck Bobblehead : « Create a tapped Treasure token for each even result ».
  if ((m = /^create an? (tapped )?(treasure|food|clue|blood|junk) token for each even result$/i.exec(s))) return [{ type: "namedToken", name: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), count: { q: { evenDice: true } }, tapped: !!m[1] }];
  // Luck Bobblehead : « If you rolled 6 exactly seven times, you win the game ».
  if ((m = /^if you rolled (\d+) exactly (\w+) times, you win the game$/i.exec(s)) && NUMBER_WORDS[m[2]!.toLowerCase()]) return [{ type: "winIf", always: true, ifDiceFace: { face: parseInt(m[1]!, 10), times: NUMBER_WORDS[m[2]!.toLowerCase()]! } }];
  // Mr. House : « If you rolled 6 or higher, instead create that token and a Treasure token » (le jeton déjà créé, plus un Trésor).
  if ((m = /^if you rolled (\d+) or higher, instead create that token and an? (treasure|food|clue|blood|junk) token$/i.exec(s))) return [{ type: "namedToken", name: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), count: 1, tapped: false, ifEventAmount: { min: parseInt(m[1]!, 10) } }];
  if ((m = /^roll a d(\d+) and add (.+)$/i.exec(s)) && quantityOf(m[2]!, -1)) return [{ type: "rollDie", sides: parseInt(m[1]!, 10), add: quantityOf(m[2]!, -1)! }];
  // Delina : « You may roll again » (706.3c).
  if ((m = /^(you may )?roll again$/i.exec(s))) return [{ type: "rollAgain", ...(m[1] ? { optional: true } : {}) }];
  // Peupler (701.30) : Rootborn Defenses.
  if (/^(?:then )?populate$/i.test(s)) return [{ type: "populate" }];
  // Renforcer N (701.39) : Cached Defenses.
  if ((m = new RegExp(`^(?:then )?bolster ${NUM}$`, "i").exec(s)) && (typeof amount(m[1]!) === "number" || amount(m[1]!) === "X")) return [{ type: "bolster", count: amount(m[1]!) }];
  // Soutenir N (701.40) : « Put a +1/+1 counter on each of up to N other target creatures » (Expedition Raptor) ; pour un sort, « other » ne change rien (la source est sur la pile).
  if ((m = new RegExp(`^support ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const n = amount(m[1]!) as number;
    const filter = parsePermanentFilter("creature");
    if (filter) return Array.from({ length: n }, () => ({ type: "counterTarget" as const, target: target({ label: "autre créature", permanent: filter, another: true, upTo: true, distinct: true }), kind: "+1/+1", count: 1 }));
  }
  // Blitzball Stadium : « support X » : de zéro à X autres créatures, X choisi au lancement (107.3m).
  if (/^support X$/i.test(s)) {
    const filter = parsePermanentFilter("creature");
    if (filter) return [{ type: "counterTarget", target: target({ label: "autre créature", permanent: filter, another: true, anyNumber: true, distinct: true, maxX: true }), kind: "+1/+1", count: 1, each: true }];
  }
  // Adapter N (701.46) : Zegana, Utopian Speaker.
  if ((m = /^(?:then )?adapt (\d+)$/i.exec(s))) return [{ type: "adapt", count: parseInt(m[1]!, 10) }];
  // Endurer N (701.63) : « ~ endures 2 », « it endures 1 » (Warden of the Grove : le permanent de l'événement).
  if ((m = new RegExp(`^(?:and )?(~|it|that creature) endures ${NUM}$`, "i").exec(s)) && typeof amount(m[2]!) === "number") {
    return [{ type: "endure", count: amount(m[2]!), on: m[1] === "~" ? "self" : "event" }];
  }
  // Warden of the Grove : « it endures X, where X is the number of counters on ~ ».
  if ((m = /^(?:and )?(~|it|that creature) endures X, where X is (.+)$/i.exec(s))) {
    const n = quantityOf(m[2]!, -1);
    if (n !== null) return [{ type: "endure", count: n, on: m[1] === "~" ? "self" : "event" }];
  }
  // Apprendre (701.48) : sans réserve en Commander, on peut défausser une carte pour piocher, ou ne rien faire.
  if (/^(?:then )?learn$/i.test(s)) return [{ type: "discardChoose", count: 1, thenDraw: 1, optional: true, learn: true }];
  // Échanger les totaux de vie (119.7) : Profane Transfusion, Axis of Mortality.
  if (/^(?:you may have )?two target players exchange life totals$/i.test(s)) {
    return [{ type: "exchangeLife", a: target({ ...playerTarget("target player"), distinct: true }), b: target({ ...playerTarget("target player"), distinct: true }) }];
  }
  if ((m = /^exchange life totals with target (player|opponent)$/i.exec(s))) return [{ type: "exchangeLife", a: "you", b: target(playerTarget(`target ${m[1]!}`)) }];
  // Le total de vie devient N (119.5) : Worldfire, Magister Sphinx.
  if ((m = new RegExp(`^(each player's|your|that player's|defending player's|target (?:player|opponent)'s) life total becomes ${NUM}$`, "i").exec(s)) && typeof amount(m[2]!) === "number") {
    const w = m[1]!.toLowerCase();
    const who: Who = w === "your" ? "you" : w.startsWith("each") ? "all" : w === "that player's" ? "event" : w === "defending player's" ? "defending" : { target: target(playerTarget(w.replace(/'s$/, ""))) };
    return [{ type: "setLife", who, value: amount(m[2]!) }];
  }
  // Biorhythm : « Each player's life total becomes the number of creatures they control. » (valeur propre à chaque joueur, 119.5).
  if ((m = /^each player's life total becomes (the number of .+ (?:they|that player) controls?)$/i.exec(s))) {
    const value = perPlayerCount(m[1]!);
    if (value) return [{ type: "setLife", who: "all", value }];
  }
  // Mortal Flesh Is Weak : « each opponent's life total becomes the lowest life total among your opponents » (valeur relevée une fois, 119.5).
  if ((m = /^each opponent's life total becomes (the (?:lowest|highest) life total among your opponents)$/i.exec(s))) {
    const count = parseCount(m[1]!);
    if (count) return [{ type: "setLife", who: "opponents", value: { q: { count } } }];
  }
  // Fynn : « that player gets two poison counters » (le joueur de l'événement) ; Pistus Strike : « its controller gets a poison counter ».
  if ((m = new RegExp(`^(that player|that opponent|they|its controller|you) gets? ${NUM} poison counters?$`, "i").exec(s))) {
    const w = m[1]!.toLowerCase();
    const count = amount(m[2]!);
    if (typeof count !== "number") return null;
    if (w === "its controller") return lastTarget() >= 0 ? [{ type: "poison", who: { controllerOf: lastTarget() }, count }] : null;
    return [{ type: "poison", who: w === "you" ? "you" : "event", count }];
  }
  if ((m = new RegExp(`^target (player|opponent) gets ${NUM} poison counters?$`, "i").exec(s)) && typeof amount(m[2]!) === "number") {
    return [{ type: "poison", who: { target: target(playerTarget(`target ${m[1]!}`)) }, count: amount(m[2]!) as number }];
  }
  // Nature's Claim : « Its controller gains 4 life. » (le contrôleur de la cible au début de la résolution).
  if ((m = new RegExp(`^its controller (gains|loses) ${NUM} life$`, "i").exec(s)) && lastTarget() >= 0 && typeof amount(m[2]!) === "number") {
    const n = amount(m[2]!) as number;
    return [{ type: "life", who: { controllerOf: lastTarget() }, amount: m[1]!.toLowerCase() === "loses" ? -n : n }];
  }
  // Snakeskin Veil : « It gains hexproof until end of turn » (la cible précédente).
  // Gogo, Mysterious Mime : « … and attacks this turn if able » (508.1d : obligation d'attaquer jusqu'à la fin du tour).
  if ((m = /^(?:it|that creature) (?:gets ([+-]\d+)\/([+-]\d+) and gains (.+?)|gains (.+?)|gets ([+-]\d+)\/([+-]\d+)) until end of turn( and attacks this turn if able)?$/i.exec(s)) && lastTarget() >= 0) {
    const keywords = keywordList(m[3] ?? m[4] ?? "");
    if (keywords.every(knownKeyword)) {
      const pw = m[1] ?? m[5];
      const th = m[2] ?? m[6];
      return [{ type: "pumpTarget", target: lastTarget(), power: pw ? parseInt(pw, 10) : 0, toughness: th ? parseInt(th, 10) : 0, keywords: m[7] ? [...keywords, ATTACKS_EACH_COMBAT] : keywords }];
    }
  }
  if ((m = new RegExp(`^(?:they|that player) loses? ${AMT} life and draws? ${NUM} cards?$`, "i").exec(s))) {
    return [
      { type: "life", who: "event", amount: neg(much(m[1]!)) },
      { type: "draw", who: "event", count: amount(m[2]!) },
    ];
  }
  if ((m = new RegExp(`^(?:they|that player) loses? ${AMT} life$`, "i").exec(s))) {
    return [{ type: "life", who: "event", amount: neg(much(m[1]!)) }];
  }
  if ((m = new RegExp(`^that player draws ${NUM} (?:additional )?cards?$`, "i").exec(s))) {
    return [{ type: "draw", who: "event", count: amount(m[1]!) }];
  }
  // Serpent's Soul-Jar : « Whenever an Elf you control dies, exile it. »
  if (/^exile it$/i.test(s)) return [{ type: "exileEventCard" }];
  // Ugin's Labyrinth : « Imprint — When this land enters, you may exile a colorless card with mana value 7 or greater from your hand. »
  if ((m = /^exile a colorless card with mana value (\d+) or greater from your hand$/i.exec(s))) return [{ type: "imprint", notTypes: [], colorless: true, minManaValue: parseInt(m[1]!, 10) }];
  if ((m = /^exile an? (non[a-z]+(?:, non[a-z]+)*) card from your hand$/i.exec(s))) {
    return [{ type: "imprint", notTypes: m[1]!.split(/,\s*/).map((w) => w.slice(3).toLowerCase()) }];
  }
  if (/^put that card into your hand$/i.test(s)) return [{ type: "eventCardToHand" }];
  // Paranormal Analyst : « put a card you put into your graveyard this way into your hand » (manifester la terreur n'en met qu'une).
  if (/^put a card you put into your graveyard this way into your hand$/i.test(s)) return [{ type: "eventCardToHand" }];
  // Rancor : « return it to its owner's hand » (la carte de l'événement, là où l'événement l'a mise).
  if (/^return it to its owner's hand$/i.test(s)) return [{ type: "eventCardToHand" }];
  // Undying Beast, Dark Revenant : « When this creature dies, put it on top of its owner's library. »
  // Mortuary : « Whenever a creature is put into your graveyard from the battlefield, put that card on top of your library. » (sa carte, donc sa bibliothèque).
  if (/^put (?:it|that card) on top of (?:its owner's|your) library$/i.test(s)) return [{ type: "eventCardToHand", libraryTop: true }];
  // Murderous Rider : « When this creature dies, put it on the bottom of its owner's library. »
  if (/^put it on the bottom of its owner's library$/i.test(s)) return [{ type: "eventCardToHand", libraryTop: true, libraryBottom: true }];
  // God-Eternal Oketra, Bontu : « you may put it into its owner's library third from the top ».
  if ((m = /^put (?:it|her|him|~) into (?:its|her|his|your) (?:owner's )?library (second|third|fourth|fifth) from the top$/i.exec(s))) {
    return [{ type: "eventCardToHand", libraryTop: true, libraryPosition: ({ second: 1, third: 2, fourth: 3, fifth: 4 } as Record<string, number>)[m[1]!.toLowerCase()]! }];
  }
  // Undead Alchemist : « Whenever a creature card is put into an opponent's graveyard from their library, exile that card … » (la carte de l'événement, si elle y est encore, 400.7).
  if (/^exile that card$/i.test(s)) return [{ type: "exileEventCard" }];
  // Necropotence : « Whenever you discard a card, exile that card from your graveyard. »
  if (/^exile that card from your graveyard$/i.test(s)) return [{ type: "exileEventCard" }];
  // No Mercy : « Whenever a creature deals damage to you, destroy it. »
  if (/^destroy it$/i.test(s)) return [{ type: "destroyEvent" }];
  if (/^destroy that creature if it attacked this turn$/i.test(s)) return [{ type: "destroyEvent", ifAttacked: true }];
  // Ohran Viper : « destroy that creature at end of combat ».
  if (/^destroy (?:it|that creature) at end of combat$/i.test(s)) return [{ type: "destroyEvent", atEndOfCombat: true }];
  if (/^sacrifice that permanent$/i.test(s)) return [{ type: "sacrificeEvent" }];
  if (/^the controller of that creature sacrifices it$/i.test(s)) return [{ type: "sacrificeEvent", by: "controller" }];
  // Mindcrank : « Whenever an opponent loses life, that player mills that many cards. »
  if (/^that player mills that many cards$/i.test(s)) return [{ type: "mill", who: "event", count: "event" }];
  // Phyrexian Negator : « sacrifice that many permanents » ; Barrowgoyf, Eivor : « you (may) mill that many cards ».
  if (/^sacrifice that many permanents$/i.test(s)) return [{ type: "sacrificeMany", who: "you", count: 0, countEvent: true, filter: { types: [], notTypes: [], controller: "you" } }];
  if (/^you mill that many cards$/i.test(s)) return [{ type: "mill", who: "you", count: "event" }];
  // Angel of Destiny : « you and that player each gain that much life ».
  if ((m = /^you and (that player|they) each (gain|lose) that much life$/i.exec(s))) {
    const gain = m[2]!.toLowerCase() === "gain";
    return [{ type: "life", who: "you", amount: gain ? "event" : neg("event") }, { type: "life", who: "event", amount: gain ? "event" : neg("event") }];
  }
  // Brique « joueur de la phrase + autant que l'événement » : « each opponent gains that much life » (Grollub), « target player mills that many cards » (Towering-Wave Mystic),
  // « that player discards that many cards » (Needle Specter), « that creature's controller loses that much life » (Flayed Nim) ; le nombre est la quantité de l'événement.
  if ((m = /^(that player|that opponent|they|each opponent|each player|target player|target opponent|(?:its|that creature's|that permanent's) controller) (gains|loses|mills|discards|draws|exiles) that (much|many)(?: (life|cards?|cards from the top of their library))?$/i.exec(s))) {
    const w = m[1]!.toLowerCase();
    const verbe = m[2]!.toLowerCase();
    const bonMot = verbe === "gains" || verbe === "loses" ? m[3]!.toLowerCase() === "much" && m[4]?.toLowerCase() === "life" : m[3]!.toLowerCase() === "many" && /^cards?$/i.test(m[4] ?? "") || (verbe === "exiles" && /from the top/i.test(m[4] ?? ""));
    let qui: Who | null = null;
    if (/^(that player|that opponent|they)$/.test(w)) qui = "event";
    else if (w === "each opponent") qui = "opponents";
    else if (w === "each player") qui = "all";
    else if (/controller$/.test(w)) qui = lastTarget() < 0 ? "eventController" : { controllerOf: lastTarget() };
    else if (lastTarget() < 0 && verbe !== "discards" && verbe !== "exiles") qui = { target: target(playerTarget(w)) };
    if (bonMot && qui) {
      if (verbe === "gains") return [{ type: "life", who: qui, amount: "event" }];
      if (verbe === "loses") return [{ type: "life", who: qui, amount: neg("event") }];
      if (verbe === "mills") return [{ type: "mill", who: qui, count: "event" }];
      if (verbe === "draws") return [{ type: "draw", who: qui, count: "event" }];
      if (verbe === "exiles") return [{ type: "exileTop", who: qui, count: "event" }];
      return [{ type: "discardPlayers", who: qui, count: 0, countAmount: "event" }];
    }
  }
  // Coveted Jewel : « that player draws three cards and gains control of ~ ».
  if ((m = new RegExp(`^that player draws ${NUM} cards? and gains control of ~$`, "i").exec(s))) {
    return [
      { type: "draw", who: "event", count: amount(m[1]!) },
      { type: "gainControl", permanent: "self", player: "event" },
    ];
  }
  // Force of Vigor : « Destroy up to two target artifacts and/or enchantments. » (une cible par exemplaire, distinctes, 115.3) ;
  // Wear Down : « destroy two target artifacts and/or enchantments » (exactement deux).
  // Sylvan Reclamation : « Exile up to two target artifacts and/or enchantments. »
  if ((m = /^(destroy|exile) (up to )?(one|two|three) target (.+?)s(?: and\/or (.+?)s)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[5] ? `${m[4]!} or ${m[5]}` : m[4]!);
    const n = { one: 1, two: 2, three: 3 }[m[3]!.toLowerCase()]!;
    const upTo = !!m[2];
    const type = m[1]!.toLowerCase() as "destroy" | "exile";
    if (filter) return Array.from({ length: n }, () => ({ type, target: target({ label: permanentLabel(filter), permanent: filter, ...(upTo ? { upTo: true } : {}), distinct: true }) }));
  }
  // Aether Gale : « Return six target nonland permanents to their owners' hands. » ; « Return up to two target creatures … » (cibles distinctes, 115.3).
  // Roiling Waters : « … target creatures your opponents control … » ; Marang River Regent : « up to two other target nonland permanents ».
  if ((m = /^return (up to )?(two|three|four|five|six) (other )?target (.+?)s( you control| your opponents control| you don't control)? to their owners' hands$/i.exec(s))) {
    const filter = parsePermanentFilter(`${m[4]!}${(m[5] ?? "").replace(/your opponents control$/i, "an opponent controls")}`);
    const n = { two: 2, three: 3, four: 4, five: 5, six: 6 }[m[2]!.toLowerCase()]!;
    const other = !!m[3];
    if (filter) return Array.from({ length: n }, () => ({ type: "bounce" as const, target: target({ label: permanentLabel(filter), permanent: filter, ...(m![1] ? { upTo: true } : {}), ...(other ? { another: true } : {}), distinct: true }) }));
  }
  // Bow of Nylea : « Put up to four target cards from your graveyard on the bottom of your library in any order. »
  if ((m = /^put up to (one|two|three|four|five) target (.+?) from your graveyard on the bottom of your library(?: in any order)?$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!.replace(/cards$/, "card")} from your graveyard`);
    const n = { one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]!.toLowerCase()]!;
    if (filter) {
      return Array.from({ length: n }, () => ({ type: "fromGraveyard" as const, target: target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, distinct: true }), to: "libraryBottom" as const }));
    }
  }
  // Pull from Eternity : « Put target face-up exiled card into its owner's graveyard. »
  if (/^put target face-up exiled card into its owner's graveyard$/i.test(s)) return [{ type: "exiledToGraveyard", target: target({ label: "carte exilée face visible", exiledFaceUp: true }) }];
  // Gravegouger : « return the exiled cards to their owner's graveyard » ; Mimic Vat : « return each other card exiled with this artifact to its owner's graveyard ».
  if ((m = /^return (?:the exiled cards|each (other )?card exiled with (?:~|this \w+)) to (?:their|its) owner's graveyard$/i.exec(s))) return [{ type: "returnExiledToGraveyard", ...(m[1] ? { other: true } : {}) }];
  // Worldfire, Decree of Annihilation : « Exile all cards from all hands. »
  if (/^exile all cards from all hands$/i.test(s)) return [{ type: "exileHandAll", who: "all" }];
  // Boseiju : « That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. »
  if (/^that player may search their library for a land card with a basic land type, put it onto the battlefield$/i.test(s) && lastTarget() >= 0) {
    return [{ type: "search", types: ["plains", "island", "swamp", "mountain", "forest"], to: "battlefield", reveal: true, who: { controllerOf: lastTarget() } }];
  }
  // Retour depuis le cimetière (Regenesis, Death's Duet, Yore-Tiller Nephilim, Replenish…) : voir effects-graveyard.ts.
  {
    const returned = parseGraveyardReturn(s, target, lastTarget);
    if (returned) return returned;
  }
  // Scavenging Ooze, Relic of Progenitus : « Exile target card from a graveyard. », « Exile up to one target card from an opponent's graveyard. »
  // Trove Warden : « exile target permanent card with mana value 3 or less from your graveyard ».
  if ((m = /^exile (up to one )?(target (?:[a-z-]+ )*?card(?: with mana value \d+ or (?:less|greater))?) (?:from|in) (a|an opponent's|your|that player's|defending player's) graveyard( that was put there(?: from anywhere)? this turn)?$/i.exec(s))) {
    // Abyssal Harvester : « … from a graveyard that was put there this turn », Reenact the Crime : « … in a graveyard that was put there from anywhere this turn ».
    const filter = parseGraveyardTarget(`${m[2]!} from ${m[3]!} graveyard${m[4] ?? ""}`);
    if (filter) return [{ type: "exileGraveyardCard", target: target({ label: graveyardLabel(filter), graveyard: filter, ...(m[1] ? { upTo: true } : {}) }) }];
  }
  // Quintorius : « exile target noncreature, nonland card from your graveyard », Rooting Moloch : « … card with a cycling ability … », Mizzix's Mastery : « target card that's an instant or sorcery ».
  if ((m = /^exile (up to one )?(target (?:.+? )?card(?: with [^,.]+?| that's an? [a-z]+ or [a-z]+)?) from (a|an opponent's|your|that player's|defending player's) graveyard$/i.exec(s))) {
    const filter = parseGraveyardTarget(`${m[2]!.replace(/^target card that's an? ([a-z]+ or [a-z]+)$/i, "target $1 card")} from ${m[3]!} graveyard`);
    if (filter) return [{ type: "exileGraveyardCard", target: target({ label: graveyardLabel(filter), graveyard: filter, ...(m[1] ? { upTo: true } : {}) }) }];
  }
  // Soul-Guide Lantern, Tormod's Crypt : « Put target card from a graveyard on the bottom of its owner's library. »
  if ((m = /^put (target (?:[a-z-]+ )*?card) from (a|your) graveyard on the bottom of (?:its owner's|your) library$/i.exec(s))) {
    const filter = parseGraveyardTarget(`${m[1]!} from ${m[2]!} graveyard`);
    if (filter) return [{ type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }), to: "libraryBottom" }];
  }
  if ((m = /^(?:you )?draw that many cards$/i.exec(s))) return [{ type: "draw", who: "you", count: "event" }];
  // Cass, Hand of Vengeance : « return any number of Aura cards that were attached to it from your graveyard to the battlefield attached to target creature »,
  // « then attach any number of Equipment that were attached to it to that creature » (les objets attachés à la créature morte).
  if (/^return any number of Aura cards that were attached to it from your graveyard to the battlefield attached to target creature$/i.test(s)) {
    return [{ type: "attachedOfEventTo", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }), kind: "aura" }];
  }
  if (/^(?:then )?attach any number of Equipment that were attached to it to that creature$/i.test(s) && lastTarget() >= 0) {
    return [{ type: "attachedOfEventTo", target: lastTarget(), kind: "equipment" }];
  }
  if ((m = /^(?:you may )?attach (~|it|that equipment) to target ((?:legendary |nonlegendary )?creature .+)$/i.exec(s)) && lastTarget() < 0) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      const t = target({ label: permanentLabel(filter), permanent: filter });
      return [m[1]!.toLowerCase() === "that equipment" ? { type: "attachEventTo", target: t } : { type: "attach", target: t }];
    }
  }
  if (/^attach ~ to (?:it|that creature)$/i.test(s) && lastTarget() < 0) return [{ type: "attachEvent" }];
  // Seize the Day : « Untap target creature. »
  // Saryth : « Untap another target creature or land you control. » (pas la source).
  // Tyvar, Jubilant Brawler : « Untap up to one target creature. » (cible facultative).
  if ((m = /^untap (another |up to one )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    const upTo = /^up to one/i.test(m[1] ?? "");
    if (filter) return [{ type: "untapTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] && !upTo ? { another: true } : {}), ...(upTo ? { upTo: true } : {}) }) }];
  }
  // « Tap target creature an opponent controls. Put a stun counter on it. » : le marqueur va sur la cible déjà choisie.
  if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on (?:it|that creature|that permanent)$`, "i").exec(s)) && lastTarget() >= 0 && typeof amount(m[1]!) === "number") {
    return [{ type: "counterTarget", target: lastTarget(), kind: counterKind(m[2]!), count: amount(m[1]!) as number }];
  }
  // Ne se dégage pas (502.3) : « Tap target creature. It doesn't untap during its controller's next untap step. » (Ojutai's Breath),
  // « Whenever ~ attacks, it doesn't untap during its controller's next untap step » (Lead Golem), « …for as long as you control ~ » (Icefall Regent).
  if ((m = /^(it|that creature|that permanent|that land|that artifact) doesn't untap during its controller's (?:next (two )?untap steps?|untap step for as long as (you control (?:~|[A-Z][A-Za-z' -]+)|(?:~|this \w+) remains tapped))$/i.exec(s))) {
    const hold = m[3] ? (/remains tapped$/i.test(m[3]) ? ("tapped" as const) : ("control" as const)) : undefined;
    const on = lastTarget() >= 0 ? { target: lastTarget() } : /^it$/i.test(m[1]!) ? ("self" as const) : ("event" as const);
    return [{ type: "noUntap", on, ...(m[2] ? { steps: 2 } : {}), ...(hold ? { hold } : {}) }];
  }
  // Kashi-Tribe Warriors : « …tap that creature and it doesn't untap during its controller's next untap step. » (le permanent de l'événement)
  if (/^tap that creature and it doesn't untap during its controller's next untap step$/i.test(s) && lastTarget() < 0) return [{ type: "noUntap", on: "event", tap: true }];
  // House Guildmage, Sleeper Dart : « Target creature doesn't untap during its controller's next untap step. »
  if ((m = /^target (.+?) doesn't untap during its controller's (?:next untap step|untap step for as long as (you control (?:~|[A-Z][A-Za-z' -]+)|(?:~|this \w+) remains tapped))$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      const hold = m[2] ? (/remains tapped$/i.test(m[2]) ? ("tapped" as const) : ("control" as const)) : undefined;
      return [{ type: "noUntap", on: { target: target({ label: permanentLabel(filter), permanent: filter }) }, ...(hold ? { hold } : {}) }];
    }
  }
  // Arbalest Elite, Samite Alchemist : « This creature doesn't untap during your next untap step. »
  if (/^~ doesn't untap during your next untap step$/i.test(s)) return [{ type: "noUntap", on: "self" }];
  // Icebreaker Kraken : « artifacts and creatures target opponent controls don't untap during that player's next untap step ».
  if ((m = /^(.+?) target (player|opponent) controls don't untap during (?:that player's|their controller's) next untap step$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!.replace(/ and /g, " or "));
    if (filter && !filter.controller) return [{ type: "noUntap", on: { filter, player: target(playerTarget(`target ${m[2]!.toLowerCase()}`)) } }];
  }
  // Rhonas's Last Stand : « Lands you control don't untap during your next untap step. »
  if ((m = /^(.+? you control) don't untap during your next untap step$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "noUntap", on: { filter } }];
  }
  // « Untap all lands you control. », « Tap all creatures your opponents control. », « Tap each creature an opponent controls. »
  // Naya Charm : « Tap all creatures target player controls. » (`player` : la cible joueur).
  if ((m = /^(tap|untap) all (.+?) target player controls$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter && !filter.controller) return [{ type: /^tap$/i.test(m[1]!) ? "tapAll" : "untapAll", filter, player: target(playerTarget("target player")) }];
  }
  if ((m = /^(tap|untap) (?:all|each) (.+)$/i.exec(s))) {
    // Shrieking Mogg : « tap all other creatures » (sauf la source).
    const other = /^other /i.test(m[2]!);
    const filter = parsePermanentFilter(other ? m[2]!.slice(6) : m[2]!);
    if (filter) return [{ type: /^tap$/i.test(m[1]!) ? "tapAll" : "untapAll", filter, ...(other ? { exceptSelf: true } : {}) }];
  }
  // « Tap up to two target creatures. », « Untap two target lands. » : une cible par nombre (facultatives avec « up to »).
  if ((m = new RegExp(`^(tap|untap) (up to )?${NUM} target (.+)$`, "i").exec(s)) && typeof amount(m[3]!) === "number" && (amount(m[3]!) as number) > 1) {
    const filter = parsePermanentFilter(m[4]!);
    if (filter) {
      const tapping = /^tap$/i.test(m[1]!);
      return Array.from({ length: amount(m[3]!) as number }, () => ({
        type: tapping ? ("tap" as const) : ("untapTarget" as const),
        // Un seul mot « target » : des objets tous différents (115.3), choisis d'un coup.
        target: target({ label: permanentLabel(filter), permanent: filter, distinct: true, ...(m![2] ? { upTo: true } : {}) }),
      }));
    }
  }
  // Twiddle, Puppet Strings, Hidden Strings : « You may tap or untap target creature » (choix à la résolution) ; « another target permanent » (pas la même cible).
  if ((m = /^(?:you )?(?:may )?tap or untap (another )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) return [{ type: "tapOrUntap", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { another: true } : {}) }) }];
  }
  // Dispatch : « Tap target creature. … exile that creature. » (la cible déjà choisie).
  // Ty Lee : « Tap up to one target creature. » (cible facultative).
  // Zygon Infiltrator : « Tap another target creature » (pas la source).
  if ((m = /^tap (up to one )?(another )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[3]!);
    if (filter) return [{ type: "tap", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}), ...(m[2] ? { another: true } : {}) }) }];
  }
  // « tap that creature » : la cible déjà choisie (Samite Alchemist) ou le permanent de l'événement (Mercurial Kite, Vertigo Spawn, 701.26a).
  if (/^tap that (?:creature|permanent|land|artifact)$/i.test(s)) return lastTarget() >= 0 ? [{ type: "tap", target: lastTarget() }] : [{ type: "tapEvent" }];
  if ((m = /^(destroy|exile) (?:it|that creature|that permanent)$/i.exec(s)) && lastTarget() >= 0) {
    return [{ type: m[1]!.toLowerCase() === "destroy" ? "destroy" : "exile", target: lastTarget() }];
  }
  // She-Hulk : « put a +1/+1 counter on that Hero for each creature blocking it ».
  if ((m = /^put an? (\+1\/\+1|-1\/-1) counter on (?:it|that creature|that [A-Z][a-z]+) for each creature blocking it$/i.exec(s)) && lastTarget() < 0) {
    return [{ type: "counterEvent", kind: counterKind(m[1]!), count: 1, perBlocker: true }];
  }
  // Captain America : « put a +1/+1 counter on that Hero and a +1/+1 counter on ~ » (la créature arrivée, puis la source).
  if ((m = /^put an? (\+1\/\+1|-1\/-1) counter on (?:it|that creature|that [A-Z][a-z]+) and an? (\+1\/\+1|-1\/-1) counter on ~$/i.exec(s)) && lastTarget() < 0) {
    return [{ type: "counterEvent", kind: counterKind(m[1]!), count: 1 }, { type: "counterSelf", kind: counterKind(m[2]!), count: 1 }];
  }
  // Experiment Twelve : « put +1/+1 counters on that creature equal to its power » = « put a number of +1/+1 counters on that creature equal to its power ».
  {
    const equalPower = /^put ([+-]1\/[+-]1) counters on (it|that creature) equal to its power$/i.exec(s);
    if (equalPower && lastTarget() < 0) return [{ type: "counterEvent", kind: counterKind(equalPower[1]!), count: 1, times: { q: { stat: "power", of: "event" } } }];
  }
  // The Great Henge : « put a +1/+1 counter on it » (la créature arrivée ; « … and draw a card » : découpage en propositions).
  if ((m = new RegExp(`^put ${NUM} ([+-]\\d/[+-]\\d|\\w+) counters? on (?:it|that creature|each of them)$`, "i").exec(s)) && lastTarget() < 0) {
    const n = amount(m[1]!);
    if (typeof n === "number") return [{ type: "counterEvent", kind: counterKind(m[2]!), count: n }];
    if (n === "X") return [{ type: "counterEvent", kind: counterKind(m[2]!), count: 1, times: "X" }];
  }
  // Quilled Greatwurm : « put that many +1/+1 counters on it » (autant que les blessures de l'événement, sur la créature de l'événement).
  if ((m = /^put that many ([+-]1\/[+-]1|\w+) counters on (?:it|that creature)$/i.exec(s)) && lastTarget() < 0) return [{ type: "counterEvent", kind: counterKind(m[1]!), count: 1, times: "event" }];
  if (/^(?:you )?draw an additional card$/i.test(s)) return [{ type: "draw", who: "you", count: 1 }];
  if (RE_DEFAUSSER_SA_MAIN.test(s)) return [{ type: "discardHand", who: "you" }];
  if ((m = new RegExp(`^(?:then )?discard ${NUM} cards unless you discard an? (artifact|creature|land|enchantment|instant|sorcery|(?!non)[a-z]+) card$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "discardChoose", count: amount(m[1]!) as number, unlessType: m[2]!.toLowerCase() }];
  }
  if ((m = new RegExp(`^discard ${NUM} cards?$`, "i").exec(s)) && typeof amount(m[1]!) === "number") return [{ type: "discardChoose", count: amount(m[1]!) as number }];
  // Chart a Course : « Then discard a card unless you attacked this turn. » (la condition est lue après la pioche, au moment de choisir).
  if ((m = new RegExp(`^(?:then )?discard ${NUM} cards? unless (you(?:'ve| have)? attacked this turn)$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const cond = parseStaticCondition(m[2]!);
    if (cond) return [{ type: "discardChoose", count: amount(m[1]!) as number, unlessCond: cond }];
  }
  // Wonderscape Sage : « Then discard a card unless that land had a nonbasic land type. » (le terrain renvoyé pour le coût).
  if ((m = new RegExp(`^(?:then )?discard ${NUM} cards? unless that land had a nonbasic land type$`, "i").exec(s)) && typeof amount(m[1]!) === "number") return [{ type: "discardChoose", count: amount(m[1]!) as number, unlessCostNonbasicLand: true }];
  // Azor's Gateway : « Draw a card, then exile a card from your hand. » (la carte est exilée « avec » la source, 607.2a).
  if (/^exile a card from your hand$/i.test(s)) return [{ type: "discardChoose", count: 1, exileLinked: true }];
  if (/^sacrifice ~$/i.test(s)) return [{ type: "sacrificeSelf" }];
  if (/^abandon ~$/i.test(s)) return [{ type: "abandonScheme" }];
  if (/^abandon ~ at end of combat$/i.test(s)) return [{ type: "abandonScheme", atEndOfCombat: true }];
  if (/^set that scheme in motion again$/i.test(s)) return [{ type: "setSchemeAgain" }];
  if (/^the next time you would set a scheme in motion, set three schemes in motion instead$/i.test(s)) return [{ type: "tripleNextScheme" }];
  // Mardu Blazebringer : « When ~ attacks or blocks, sacrifice it at end of combat. »
  if (/^sacrifice ~ at end of combat$/i.test(s)) return [{ type: "sacrificeSelfAtEndOfCombat" }];
  if (/^sacrifice (?:~|it) unless it escaped$/i.test(s)) return [{ type: "sacrificeSelf", ifEscaped: false }];
  if ((m = /^monstrosity (\d+)$/i.exec(s))) return [{ type: "monstrosity", count: parseInt(m[1]!, 10) }];
  // The Soul Stone : « Harness ~. » (701.64a).
  if (/^harness (?:~|this \w+)$/i.test(s)) return [{ type: "harness" }];
  if (/^shuffle ~ and your graveyard into (?:their|its) owner's library$/i.test(s)) return [{ type: "shuffleSelfAndGraveyard" }];
  if (/^exile all graveyards$/i.test(s)) return [{ type: "exileGraveyards" }];
  // Ultimate Nullification : « Exile all creatures and graveyards. » ; le sort va ensuite au fond de la bibliothèque.
  if (/^exile all creatures and graveyards$/i.test(s)) return [{ type: "exileAll", filter: { types: ["creature"], notTypes: [] } }, { type: "exileGraveyards" }];
  if (/^put ~ on the bottom of its owner's library$/i.test(s)) return [{ type: "selfToLibraryBottom" }];
  // Alicia Masters : « each player gains control of all creatures they own ».
  if (/^each player gains control of all creatures they own$/i.test(s)) return [{ type: "returnControlAll" }];
  // Kaya's Guile : « Exile all opponents' graveyards. »
  // Soul-Guide Lantern : « Exile each opponent's graveyard. »
  if (/^exile (?:all opponents' graveyards|each opponent's graveyard)$/i.test(s)) return [{ type: "exileGraveyard", who: "opponents" }];
  // Stonespeaker Crystal : « Exile any number of target players' graveyards. » (115.1 : de zéro à tous les joueurs).
  if (/^exile any number of target players' graveyards$/i.test(s)) return [{ type: "exileGraveyard", who: { targetsFrom: target({ label: "joueur", player: true, anyNumber: true, distinct: true }) } }];
  // Go Blank, Nurgle's Conscription : « (Then) exile that player's graveyard » : le joueur visé juste avant, sinon le joueur de l'événement.
  if (/^(?:then )?exile that player's graveyard$/i.test(s)) return [{ type: "exileGraveyard", who: lastTarget() >= 0 ? { target: lastTarget() } : "event" }];
  if (/^exile target (player|opponent)'s graveyard$/i.test(s)) return [{ type: "exileGraveyard", who: { target: target(playerTarget(s.split(" ")[2]!)) } }];
  // Jeska's Will : « Exile the top three cards of your library. You may play them this turn. »
  // Epic Experiment : « Exile the top X cards of your library » (le X du sort).
  if ((m = new RegExp(`^exile the top ${NUM} cards? of your library$`, "i").exec(s)) && (typeof amount(m[1]!) === "number" || amount(m[1]!) === "X")) {
    return [{ type: "exileTop", who: "you", count: amount(m[1]!) }];
  }
  if (RE_EXILER_DESSUS_BIBLIOTHEQUE.test(s)) return [{ type: "exileTop", who: "you", count: 1 }];
  // Tibalt, Cosmic Impostor : « Exile the top card of each player's library. »
  if (/^exile the top card of each player's library$/i.test(s)) return [{ type: "exileTop", who: "all", count: 1 }];
  // Stolen Strategy : « exile the top card of each opponent's library ».
  if (/^exile the top card of each opponent's library$/i.test(s)) return [{ type: "exileTop", who: "opponents", count: 1 }];
  // Daredevil : « If that card is a Hero card, ~ gets +2/+1 until end of turn » (la carte exilée par l'effet précédent).
  if ((m = /^if that card is an? ([a-z]+) card, ~ gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "pumpSelf", power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), keywords: [], ifExiledSubtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() }];
  }
  if (/^you may (?:look at and )?play (?:them|the exiled cards?|that card|those cards) (?:this turn|until end of turn)$/i.test(s)) return [{ type: "playExiledThisTurn" }];
  // Urza, Lord High Artificer : « Until end of turn, you may play that card without paying its mana cost. » (un terrain se joue avec le jeu de terrain du tour).
  if (/^until end of turn, you may play (?:it|that card) without paying its mana cost$/i.test(s)) return [{ type: "playExiledThisTurn", free: true }];
  // Breeches, Brazen Plunderer : « You may play those cards this turn, and you may spend mana as though it were mana of any color to cast those spells. »
  if (/^you may play (?:them|that card|those cards) (?:this turn|until end of turn),? and you may spend mana as though it were mana of any color to cast (?:that spell|it|them|those spells)$/i.test(s)) return [{ type: "playExiledThisTurn", anyColor: true }];
  // Tectonic Giant : « Exile the top two cards of your library. Choose one of them. »
  if (/^choose one of them$/i.test(s)) return [{ type: "chooseExiledOne" }];
  // Escape to the Wilds : « You may play cards exiled this way until the end of your next turn. »
  if (/^(?:until the end of your next turn, )?you may play (?:them|the exiled cards?|that card|those cards|cards exiled this way)(?: until the end of your next turn)?$/i.test(s) && /until the end of your next turn/i.test(s)) return [{ type: "playExiledThisTurn", duration: "untilEndOfYourNextTurn" }];
  // Ob Nixilis, Captive Kingpin : « Until your next end step, you may play that card. » (la permission finit quand cette étape commence).
  if (/^until your next end step, you may play (?:them|the exiled cards?|that card|those cards)$/i.test(s)) return [{ type: "playExiledThisTurn", duration: "untilYourNextEndStep" }];
  // Retrieve Prey : « Until the end of your next turn, you may cast that card. » (sorts seulement).
  if (/^until the end of your next turn, you may cast (?:it|that card|them|those cards)$/i.test(s)) return [{ type: "playExiledThisTurn", duration: "untilEndOfYourNextTurn", castOnly: true }];
  // Chandra, Hope's Beacon : « Until the end of your next turn, you may cast an instant or sorcery spell from among those exiled cards. »
  if (/^until the end of your next turn, you may cast an instant or sorcery spell from among (?:those|the) exiled cards$/i.test(s)) return [{ type: "playExiledThisTurn", duration: "untilEndOfYourNextTurn", castOnly: true, onlyTypes: ["instant", "sorcery"] }];
  // Ragavan, Nimble Pilferer : « Until end of turn, you may cast that card » (sorts seulement : pas de terrain).
  // Grenzo, Havoc Raiser : « … and you may spend mana as though it were mana of any color to cast that spell ».
  if ((m = /^(?:until end of turn, you may|you may) cast (?:them|the exiled cards?|that card|spells from among (?:those exiled cards|those cards|them))(?: this turn| until end of turn)?(,? and you may spend mana as though it were mana of any color to cast (?:that spell|it|them|those spells))?$/i.exec(s))) return [{ type: "playExiledThisTurn", castOnly: true, ...(m[1] ? { anyColor: true } : {}) }];
  if (/^until end of turn, you may play (?:them|the exiled cards?|that card)$/i.test(s)) return [{ type: "playExiledThisTurn" }];
  // Dire Fleet Daredevil : « You may cast it this turn, and mana of any type can be spent to cast that spell. »
  if ((m = /^you may cast (?:it|that card) this turn(, and mana of any type can be spent to cast (?:that spell|it))?$/i.exec(s))) return [{ type: "playExiledThisTurn", castOnly: true, ...(m[1] ? { anyType: true } : {}) }];
  // Ragavan : « exile the top card of that player's library » (le joueur de l'événement : celui qui a subi les blessures).
  // Breeches, Brazen Plunderer : « exile the top card of each of those opponents' libraries » : le déclencheur « one or more Pirates … deal damage to your
  // opponents » se déclenche une fois par adversaire blessé (603.2c), donc « those opponents » est le joueur de l'événement.
  if ((m = new RegExp(`^exile the top (card|${NUM} cards) of (?:that player's library|each of those opponents' libraries)( face down)?$`, "i").exec(s))) {
    return [{ type: "exileTop", who: "event", count: m[1]!.toLowerCase() === "card" ? 1 : (amount(m[2]!) as number), ...(m[3] ? { faceDown: true } : {}) }];
  }
  if ((m = /^exile the top card of (target opponent|target player)'s library$/i.exec(s))) {
    return [{ type: "exileTop", who: { target: target(playerTarget(m[1]!)) }, count: 1 }];
  }
  if ((m = new RegExp(`^exile the top ${NUM} cards? of (target opponent|target player)'s library$`, "i").exec(s))) {
    return [{ type: "exileTop", who: { target: target(playerTarget(m[2]!)) }, count: amount(m[1]!) }];
  }
  // Expensive Taste, Petty Larceny : « Look at the top two cards of target opponent's library and exile those cards face down » (le lanceur les regarde, 406.3).
  if ((m = new RegExp(`^(?:exile the top ${NUM} cards of (target opponent|target player)'s library face down|look at the top ${NUM} cards of (target opponent|target player)'s library and exile (?:those cards|them) face down)$`, "i").exec(s))) {
    return [{ type: "exileTop", who: { target: target(playerTarget((m[2] ?? m[4])!)) }, count: amount((m[1] ?? m[3])!), faceDown: true }];
  }
  // Fallen Shinobi, Mind's Dilation, Villainous Wealth : « [that player / target opponent] exiles the top two cards [the top card, the top X cards] of their library » (`exiledThisWay` pour la suite).
  if ((m = new RegExp(`^(that player|target opponent|target player) exiles the top (card|${NUM} cards) of their library( face down)?$`, "i").exec(s))) {
    const who: Who = /^that/i.test(m[1]!) ? "event" : { target: target(playerTarget(m[1]!)) };
    return [{ type: "exileTop", who, count: m[2]!.toLowerCase() === "card" ? 1 : (amount(m[3]!) as Amount), ...(m[4] ? { faceDown: true } : {}) }];
  }
  // Fallen Shinobi : « Until end of turn, you may play those cards without paying their mana costs. » (terrains compris, ce tour seulement).
  if (/^until end of turn, you may play those cards without paying their mana costs?$/i.test(s)) return [{ type: "playExiledFree", lands: true, thisTurn: true }];
  // Stolen Goods : « Until end of turn, you may cast that card without paying its mana cost. » (la carte exilée par l'effet précédent, à lancer normalement ce tour).
  if (/^until end of turn, you may cast that card without paying its mana cost$/i.test(s)) return [{ type: "playExiledFree", lands: false, thisTurn: true }];
  // Cosima (Omenkeel) : le joueur exile « that many » cartes ; le contrôleur peut jouer les terrains parmi elles tant qu'elles restent exilées.
  if (/^that player exiles that many cards from the top of their library$/i.test(s)) return [{ type: "exileTop", who: "event", count: "event" }];
  if (/^you may play lands from among those cards for as long as they remain exiled$/i.test(s)) return [{ type: "playExiledFree", lands: true, landsOnly: true }];
  // Hostage Taker, Ramirez DePietro : « You may cast that card for as long as it remains exiled[, and mana of any type can be spent to cast that spell]. » (payé au coût normal).
  if ((m = /^you may cast (?:that card|it) for as long as it remains exiled(, and mana of any type can be spent to cast (?:that|it) spell)?$/i.exec(s))) return [{ type: "playExiledFree", lands: false, paid: true, ...(m[1] ? { anyType: true } : {}) }];
  // Narset, Enlightened Master : « Until end of turn, you may cast noncreature spells from among those cards without paying their mana costs. »
  if ((m = /^until end of turn, you may cast (non(creature|land|artifact|enchantment|instant|sorcery|planeswalker) )?spells from among (?:those cards|them|the exiled cards|cards exiled this way) without paying their mana costs?$/i.exec(s))) {
    return [{ type: "playExiledFree", lands: false, thisTurn: true, ...(m[2] ? { notTypes: [m[2].toLowerCase()] } : {}) }];
  }
  if ((m = /^you may (play lands and cast spells|cast spells) from among (?:the )?cards exiled this way without paying their mana costs?$/i.exec(s))) {
    return [{ type: "playExiledFree", lands: /lands/i.test(m[1]!) }];
  }
  // Necropotence : « Exile the top card of your library face down. Put that card into your hand at the beginning of your next end step. »
  if (/^exile the top card of your library face down$/i.test(s)) return [{ type: "exileTop", who: "you", count: 1, faceDown: true }];
  if (/^put that card into your hand at the beginning of your next end step$/i.test(s)) return [{ type: "delayedToHand" }];
  if (/^each opponent mills cards equal to the number of cards in their hand$/i.test(s)) return [{ type: "mill", who: "opponents", count: "theirHand" }];
  if (RE_LA_TENTATION_DE_LANNEAU.test(s)) return [{ type: "ringTempts" }];
  if ((m = /^(you may )?flip (?:~|it)$/i.exec(s))) return [{ type: "basculer", ...(m[1] ? { optional: true as const } : {}) }];
  if (/^return it to the battlefield flipped$/i.test(s)) return [{ type: "returnEventCard", tapped: false, owner: false, bascule: true }];
  if (/^transform (?:~|it|him|her)$/i.test(s)) return [{ type: "transformSelf" }];
  if (/^you may transform (?:~|it)$/i.test(s)) return [{ type: "transformSelf", optional: true }];
  if ((m = /^it becomes (day|night)$/i.exec(s))) return [{ type: "setDayNight", to: m[1]!.toLowerCase() as "day" | "night" }];
  // Satya : « sacrifice those objects unless you pay an amount of {E} equal to its mana value » (texte de la capacité retardée).
  if (/^sacrifice those objects unless you pay an amount of \{E\} equal to (?:its|their) mana value$/i.test(s)) {
    return [{ type: "payEnergy", amount: { q: { eventManaValue: true } } }, { type: "delayedBatch", action: "sacrifice", ifPaid: false }];
  }
  // Glimpse the Impossible : « put those objects into your graveyard » (texte de la capacité retardée ; les cartes encore exilées).
  if (/^put those objects into your graveyard$/i.test(s)) return [{ type: "delayedBatch", action: "toGraveyard" }];
  if ((m = /^(exile|sacrifice|return to hand|return to the command zone|return to the battlefield( tapped)?|phase out) those objects( and discard cards equal to their toughness)?(, each with an additional \+1\/\+1 counter if it's a creature and an additional loyalty counter if it's a planeswalker)?$/i.exec(s))) {
    const w = m[1]!.toLowerCase();
    return [{ type: "delayedBatch", action: w === "exile" ? "exile" : w === "sacrifice" ? "sacrifice" : w === "return to hand" ? "returnHand" : w === "return to the command zone" ? "commandZone" : w === "phase out" ? "phaseOut" : "returnBattlefield", ...(m[2] ? { tapped: true } : {}), ...(m[3] && /^return to the battlefield/.test(w) ? { discardToughness: true } : {}), ...(m[4] ? { extraCounters: true } : {}) }];
  }
  // Boromir, Warden of the Tower : « counter that spell » (le sort qui a déclenché la capacité).
  if (/^counter that spell$/i.test(s)) return [{ type: "counterTriggering" }];
  if (/^increase your speed by 1$/i.test(s)) return [{ type: "increaseSpeed" }];
  if (/^you resolve radiation$/i.test(s)) return [{ type: "radiation" }];
  if ((m = /^(?:you )?venture into (the dungeon|undercity)$/i.exec(s))) return [{ type: "venture", ...(/undercity/i.test(m[1]!) ? { undercity: true } : {}) }];
  if ((m = /^(you|that player|target player|target opponent) takes? the initiative$/i.exec(s)) || /^take the initiative$/i.test(s)) {
    const w = (m?.[1] ?? "you").toLowerCase();
    return [{ type: "takeInitiative", who: w === "you" ? "you" : w === "that player" ? "event" : { target: target(playerTarget(w)) } }];
  }
  // Provocation (701.15) : « Goad target creature. »
  if (/^goad target creature$/i.test(s)) return [{ type: "goad", targets: [target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } })] }];
  // Grenzo, Havoc Raiser : « Goad target creature that player controls » (le joueur de l'événement).
  if (/^goad target creature that player controls$/i.test(s)) return [{ type: "goad", targets: [target({ label: "créature", permanent: { types: ["creature"], notTypes: [] }, eventPlayer: true })] }];
  // « goad target creature an opponent controls / you don't control », « goad up to one target creature … » (Taunting Kobold, Renegade Silent).
  if ((m = /^goad (up to one )?target (creature (?:an opponent controls|you don't control))$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) return [{ type: "goad", targets: [target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) })] }];
  }
  // « Tap target creature an opponent controls. Goad it. » (Oceanus Dragon), « Goad that creature. » (Sly Instigator) : la dernière cible.
  if (/^goad (?:it|that creature|him|her|them)$/i.test(s) && lastTarget() >= 0) return [{ type: "goad", targets: [lastTarget()] }];
  // « Goad each creature target player controls » (Maestros Confluence), « Goad all creatures you don't control » (Disrupt Decorum), « goad each creature your opponents control ».
  if ((m = /^goad (?:each|all) (creatures?)(?: (target (?:player|opponent)) controls| (your opponents control|you don't control| an opponent controls))?$/i.exec(s))) {
    if (m[2]) return [{ type: "goad", targets: [], each: { types: ["creature"], notTypes: [] }, player: target(playerTarget(m[2]!)) }];
    const filter = parsePermanentFilter(m[3] ? `creatures ${m[3].trim()}` : "creatures");
    if (filter) return [{ type: "goad", targets: [], each: filter }];
  }
  // Spectacular Showdown : « goad each creature that had a double strike counter put on it this way » ; Agitator Ant : « that had counters put on it ».
  if ((m = /^(?:then )?goad each creature that had (?:an? ([a-z+/0-9 -]+?) counter|counters) put on it this way$/i.exec(s))) return [{ type: "goad", targets: [], thisWayCounter: m[1]?.toLowerCase() ?? "*" }];
  // Take the Bait : « Untap all attacking creatures and goad them ».
  if ((m = /^untap all (.+) and goad them$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.length === 1 && filter.types[0] === "creature") return [{ type: "untapAll", filter }, { type: "goad", targets: [], each: filter }];
  }
  // Nelly Borca : « Then goad all suspected creatures » ; tout filtre de créatures lu par `parsePermanentFilter`.
  if ((m = /^(?:then )?goad (?:each|all) (.+)$/i.exec(s)) && !/\bthis way\b|\bchosen\b/i.test(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.length === 1 && filter.types[0] === "creature") return [{ type: "goad", targets: [], each: filter }];
  }
  if (/^that creature's controller sacrifices it at end of combat$/i.test(s)) return [{ type: "sacrificeEventAtEndOfCombat" }];
  // Radiation : « each opponent gets two rad counters », « you get a rad counter » ; Kelsien : « you get an experience counter ».
  if ((m = new RegExp(`^(?:(you|each opponent|each player|target player|target opponent|defending player|that player|they) )?gets? (${NUM.slice(1, -1)}|that many|half X) (rad|experience) counters?(?:, rounded up)?$`, "i").exec(s))) {
    const w = (m[1] ?? "you").toLowerCase();
    const who: Who = w === "you" ? "you" : w === "each opponent" ? "opponents" : w === "each player" ? "all" : w === "defending player" ? "defending" : w === "that player" || w === "they" ? "event" : { target: target(playerTarget(m[1]!)) };
    // Infesting Radroach : « they get that many rad counters » (les blessures de l'événement) ; Contaminated Drink : « half X rad counters, rounded up » (107.1a).
    const count: Amount = /^that many$/i.test(m[2]!) ? "event" : /^half X$/i.test(m[2]!) ? { q: { xPaid: true }, half: "up" } : amount(m[2]!);
    return [{ type: "playerCounters", who, kind: m[3]!.toLowerCase(), count }];
  }
  // Survivor's Med Kit : « Target player loses all rad counters » (122.8 : retirer les marqueurs d'un joueur).
  if ((m = /^(you|each opponent|each player|target player|target opponent) loses? all (rad|poison|energy) counters$/i.exec(s))) {
    const w = m[1]!.toLowerCase();
    const who: Who = w === "you" ? "you" : w === "each opponent" ? "opponents" : w === "each player" ? "all" : { target: target(playerTarget(m[1]!)) };
    return [{ type: "playerCounters", who, kind: m[2]!.toLowerCase(), count: 0, loseAll: true }];
  }
  // « Mill three cards. » : c'est vous qui meulez.
  if ((m = new RegExp(`^mill ${NUM} cards?$`, "i").exec(s))) return [{ type: "mill", who: "you", count: amount(m[1]!) }];
  if (/^mill twice X cards$/i.test(s)) return [{ type: "mill", who: "you", count: { q: { xPaid: true }, times: 2 } }];
  if ((m = new RegExp(`^untap up to ${NUM} lands( you control)?$`, "i").exec(s))) {
    const n = amount(m[1]!);
    if (typeof n === "number") return [{ type: "untapLands", count: n }];
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to each other creature you control$`, "i").exec(s))) {
    return [{ type: "damageGroup", permanents: [{ types: ["creature"], notTypes: [], controller: "you" }], other: true, amount: amount(m[1]!) }];
  }
  if (/^put (?:the same number and kind of|its|those) counters on ~$/i.test(s)) return [{ type: "counterSelfEvent" }];
  if (/^return ~ to the battlefield attached to that creature at the beginning of the next end step$/i.test(s)) return [{ type: "delayReturnSelfAttached" }];
  // The Locust God, Rienne : « return it to its owner's hand at the beginning of the next end step » (603.7 : capacité retardée sur la carte de l'événement, au cimetière).
  // Tiana, Ship's Caretaker : « you may return that card … » (le choix à la résolution de la capacité retardée).
  if ((m = /^return (it|~|that creature) to its owner's hand at end of combat$/i.exec(s))) {
    if (m[1] !== "~" && lastTarget() >= 0) return [{ type: "toHandAtEndOfCombat", of: { target: lastTarget() } }];
    return [{ type: "toHandAtEndOfCombat", ...(/^that creature$/i.test(m[1]!) ? { blocked: true as const } : {}) }];
  }
  // Rakalite : « Return ~ to its owner's hand at the beginning of the next end step » (la source) ; après une cible : cette cible (Barbarian Guides).
  if ((m = /^(you may )?return (it|~) to its owner's hand at the beginning of the next end step$/i.exec(s))) {
    if (m[2] === "~") return m[1] ? null : [{ type: "delayedAtEnd", action: "returnHand", of: "self" }];
    if (lastTarget() >= 0) return m[1] ? null : [{ type: "delayedAtEnd", action: "returnHand", of: { target: lastTarget() } }];
    return [{ type: "eventCardToHandAtEnd", ...(m[1] ? { optional: true as const } : {}) }];
  }
  // Avacyn, Angel of Horror : « return that card to the battlefield under your control at the beginning of the next end step » (603.7, la carte de l'événement).
  // « it » après « Exile ~ » (Argent Sphinx, Charming Prince) désigne l'objet exilé, pas la carte de l'événement : non lu ici.
  // Desert Warfare : « put that card onto the battlefield under your control at the beginning of your next end step » (l'étape de fin de ce joueur).
  if ((m = /^(?:return|put) that card (?:to|onto) the battlefield under (your|its owner's) control at the beginning of (the|your) next end step$/i.exec(s))) {
    return [{ type: "eventCardToHandAtEnd", toBattlefield: /owner/i.test(m[1]!) ? "owner" : "you", ...(/your/i.test(m[2]!) ? { yourNext: true as const } : {}) }];
  }
  if (/^return ~ to the battlefield attached to that creature$/i.test(s)) return [{ type: "returnSelfAttached" }];
  // Auras Dragon, Sword of the Meek : la carte revient du cimetière attachée à la créature de l'événement (« …, then attach it to that creature »).
  if (/^return ~ from your graveyard to the battlefield(?: attached to|, then attach (?:it|~) to) that creature$/i.test(s)) return [{ type: "returnSelfAttached", fromGraveyard: true }];
  // Yedora, Grave Gardener : « return it to the battlefield face down under its owner's control » (« It's a Forest land. » suit).
  if ((m = /^return (?:it|that card) to the battlefield face down under (your|its owner's) control$/i.exec(s))) return [{ type: "returnEventCard", tapped: false, owner: /owner/i.test(m[1]!), faceDown: true }];
  // Ojer Pakpatiq : « return it to the battlefield tapped and transformed under its owner's control with three time counters on it ».
  if ((m = /^(?:return|put) (?:it|that card) (?:to|onto) the battlefield( tapped)?( and transformed| transformed)?(?: under (your|its owner's) control)?(?: with (an?|one|two|three|four|five) (?:additional )?(\+1\/\+1|-1\/-1|[a-z]+) counters? on it)?$/i.exec(s))) {
    const count = m[4] ? (/^an?$/i.test(m[4]) ? 1 : NUMBER_WORDS[m[4].toLowerCase()]!) : 0;
    return [{ type: "returnEventCard", tapped: !!m[1], owner: !m[3] || /owner/i.test(m[3]), ...(m[2] ? { transformed: true } : {}), ...(m[5] ? { counters: { kind: m[5].toLowerCase(), count } } : {}) }];
  }
  // Ojer Pakpatiq : « it gains rebound » (le sort lancé de l'événement, 702.88).
  if (/^it gains rebound$/i.test(s)) return [{ type: "grantReboundEvent" }];
  if ((m = new RegExp(`^~ deals ${NUM} damage to that player$`, "i").exec(s))) {
    return [{ type: "damage", target: "event", amount: amount(m[1]!) }];
  }
  if ((m = new RegExp(`^you gain ${AMT} life$`, "i").exec(s))) {
    return [{ type: "life", who: "you", amount: much(m[1]!) }];
  }
  if ((m = new RegExp(`^(target player|target opponent|each opponent|each player) loses ${AMT} life$`, "i").exec(s))) {
    const who: Who = /each player/i.test(m[1]!) ? "all" : /each/i.test(m[1]!) ? "opponents" : { target: target(playerTarget(m[1]!)) };
    return [{ type: "life", who, amount: neg(much(m[2]!)) }];
  }
  if (/^you gain life equal to the damage dealt this way$/i.test(s)) return [{ type: "life", who: "you", amount: "dealt" }];
  if (/^you gain life equal to the life lost this way$/i.test(s)) return [{ type: "life", who: "you", amount: "lost" }];
  // Transcendence : « you gain 2 life for each 1 life you lost » (après « Whenever you lose life »).
  if ((m = /^you gain (\d+|two|three) life for each 1 life you lost$/i.exec(s))) {
    return [{ type: "life", who: "you", amount: { q: { eventAmount: true }, times: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) } }];
  }
  if (/^each opponent loses life equal to the life they lost this turn$/i.test(s)) return [{ type: "life", who: "opponents", amount: "-lostThisTurn" }];
  if (/^each opponent loses X life, where X is your devotion to black$/i.test(s)) return [{ type: "life", who: "opponents", amount: "-devotion" }];
  if (/^you lose life equal to that (?:permanent|card)'s mana value$/i.test(s) && lastTarget() >= 0) return [{ type: "loseLifeManaValue", target: lastTarget() }];
  if (/^target player draws cards equal to half the number of cards in their library and loses half their life$/i.test(s)) {
    return [{ type: "halfLibraryHalfLife", who: { target: target({ label: "joueur", player: true }) } }];
  }
  if (/^you gain X life and draw X cards, where X is the number of permanents you own that your opponents control$/i.test(s)) {
    return [
      { type: "life", who: "you", amount: "given" },
      { type: "draw", who: "you", count: "given" },
    ];
  }
  // City of Brass : « it deals 1 damage to you » (« it » : la source de la capacité).
  // Shinka Gatekeeper : « it deals that much damage to you » (les blessures subies, `eventAmount`).
  if ((m = new RegExp(`^(?:~|it) deals ${AMT} damage to you$`, "i").exec(s))) return [{ type: "damage", target: "you", amount: much(m[1]!) }];
  // Filthy Cur : « you lose that much life ».
  if (/^you lose that much life$/i.test(s)) return [{ type: "life", who: "you", amount: neg(much("that much")) }];
  if ((m = /^(target opponent|target player other than ~'s owner|target player|an opponent) gains control of (~|it|target (.+?)|any number of target .+?)(?: and puts an? (\w+) counter on it)?$/i.exec(s))) {
    const who = m[1]!.toLowerCase();
    const player =
      who === "an opponent"
        ? target({ label: "adversaire", player: true, opponent: true, choice: true })
        : /other than/.test(who)
          ? target({ label: "joueur autre que le propriétaire", player: true, notOwner: true })
          : target(playerTarget(who));
    if (!m[3] && !/^any number/i.test(m[2]!)) {
      const counter: Effect[] = m[4] ? [{ type: "counterSelf", kind: counterKind(m[4]), count: 1 }] : [];
      return [{ type: "gainControl", permanent: "self", player }, ...counter];
    }
    if (m[4]) return null;
    // Coveted Falcon : « target opponent gains control of any number of target permanents you control ».
    const many = /^any number of target (.+)$/i.exec(m[2]!);
    const filter = parsePermanentFilter(many ? many[1]! : m[3]!);
    if (!filter) return null;
    if (many) return [{ type: "gainControl", permanent: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }), player, fromIndex: true }];
    return [{ type: "gainControl", permanent: target({ label: permanentLabel(filter), permanent: filter }), player }];
  }
  if ((m = /^exchange control of two target (.+?)( controlled by different players| that share a permanent type)?$/i.exec(s))) {
    const f = parsePermanentFilter(m[1]!);
    if (!f) return null;
    const relation: ExchangeRelation | undefined = !m[2] ? undefined : /different/i.test(m[2]) ? "differentPlayers" : "sharePermanentType";
    const a = target({ label: permanentLabel(f), permanent: f });
    const b = target({ label: permanentLabel(f), permanent: f });
    return [{ type: "exchangeControl", a, b, ...(relation ? { relation } : {}) }];
  }
  if ((m = /^exchange control of target (.+?) and target (.+?)( that shares a card type with it| with equal or lesser mana value)?$/i.exec(s))) {
    const fa = parsePermanentFilter(m[1]!);
    const fb = parsePermanentFilter(m[2]!);
    if (!fa || !fb) return null;
    const relation: ExchangeRelation | undefined = !m[3] ? undefined : /card type/i.test(m[3]) ? "shareCardType" : "lesserManaValue";
    const a = target({ label: permanentLabel(fa), permanent: fa });
    const b = target({ label: permanentLabel(fb), permanent: fb });
    return [{ type: "exchangeControl", a, b, ...(relation ? { relation } : {}) }];
  }
  if ((m = new RegExp(`^if you control neither creature, draw ${NUM} cards?$`, "i").exec(s))) {
    const b = lastTarget();
    if (b < 1) return null;
    return [{ type: "drawIfNeither", a: b - 1, b, count: amount(m[1]!) as number }];
  }
  if (/^you win the game$/i.test(s)) return [{ type: "winIf", always: true }];
  if ((m = /^if you have (\d+) or more life, you win the game$/i.exec(s))) return [{ type: "winIf", life: parseInt(m[1]!, 10) }];
  if ((m = new RegExp(`^if you have exactly (${NUM.slice(1, -1)}|thirteen) cards in your hand, you win the game$`, "i").exec(s))) {
    const n = m[1]!.toLowerCase() === "thirteen" ? 13 : (amount(m[1]!) as number);
    return [{ type: "winIf", handExactly: n }];
  }
  if (/^you lose the game$/i.test(s)) return [{ type: "loseGame" }];
  if (/^that player loses the game$/i.test(s)) return [{ type: "loseGame", who: "event" }];
  // Angel of Destiny : « each player this creature attacked this turn loses the game ».
  if (/^each player (?:~|this creature) attacked this turn loses the game$/i.test(s)) return [{ type: "loseGame", who: "attackedBySource" }];
  if (/^each opponent loses the game$/i.test(s)) return [{ type: "loseGame", who: "opponents" }];
  const lose = /^(?:then )?if there are (\w+) or more (artifact|creature|land|instant|sorcery|enchantment) cards in your graveyard, target (opponent|player) loses the game$/i.exec(s);
  const loseN = lose ? (lose[1]!.toLowerCase() === "fifteen" ? 15 : NUMBER_WORDS[lose[1]!.toLowerCase()]) : undefined;
  if (lose && loseN) {
    const t = target(playerTarget(`target ${lose[3]!.toLowerCase()}`));
    return [{ type: "targetLoses", target: t, ifGraveyard: { types: [lose[2]!.toLowerCase()], atLeast: loseN } }];
  }
  if ((m = new RegExp(`^each opponent creates ${NUM} (tapped )?(.+)$`, "i").exec(s))) {
    const token = parseToken(m[3]!);
    if (token) return [{ type: "token", count: amount(m[1]!), token, tapped: !!m[2], who: "opponents" }];
  }
  if (/^you gain 1 life for each card in your hand$/i.test(s)) return [{ type: "life", who: "you", amount: "hand" }];
  if ((m = /^you get an emblem with "(.+?)\.?"$/i.exec(s))) return [{ type: "emblem", text: m[1]!.endsWith(".") ? m[1]! : `${m[1]!}.`, duration: "forever" }];
  if ((m = /^each player dealt damage this way gets an emblem with "(.+?)\.?"$/i.exec(s))) return [{ type: "emblem", text: m[1]!.endsWith(".") ? m[1]! : `${m[1]!}.`, who: "dealtThisWay", duration: "forever" }];
  if ((m = /^target (player|opponent) gets an emblem with "(.+?)\.?"$/i.exec(s)) && triggerTextReadable?.(m[2]!.endsWith(".") ? m[2]! : `${m[2]!}.`)) return [{ type: "emblem", text: m[2]!.endsWith(".") ? m[2]! : `${m[2]!}.`, who: { target: target(playerTarget(`target ${m[1]!.toLowerCase()}`)) }, duration: "forever" }];
  if ((m = /^each opponent gets an emblem with "(.+?)\.?"$/i.exec(s))) return [{ type: "emblem", text: m[1]!.endsWith(".") ? m[1]! : `${m[1]!}.`, who: "opponents", duration: "forever" }];
  // Jace, Architect of Thought : « Until your next turn, whenever a creature an opponent controls attacks, it gets -1/-0 until end of turn. »
  if ((m = /^until your next turn, (whenever .+)$/i.exec(s))) {
    const text = `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`;
    if (triggerTextReadable?.(text)) return [{ type: "emblem", text, duration: "untilYourNextTurn" }];
  }
  // Arlinn, the Pack's Hope : « Until your next turn, you may cast creature spells as though they had flash, and each creature you control enters with
  // an additional +1/+1 counter on it. » : des effets statiques jusqu'au prochain tour, portés par un emblème temporaire (611.2a).
  if ((m = RE_JUSQU_A_TON_PROCHAIN_TOUR.exec(s))) {
    // Song of Freyalise : « creatures you control gain "{T}: Add …" » = le seigneur « have » d'un emblème.
    const parts = m[1]!.split(/,? and (?=each |you |creatures |other )/i).map((p) => p.replace(/^((?:other )?creatures you control) gain (?=")/i, "$1 have ")).map((p) => `${p.charAt(0).toUpperCase()}${p.slice(1)}.`);
    // Une capacité par ligne (comme le texte d'une carte).
    const text = parts.join("\n");
    if (parts.every((p) => staticTextReadable?.(p))) return [{ type: "emblem", text, duration: "untilYourNextTurn" }];
  }
  // Reality Shift : manifester le dessus de sa bibliothèque.
  if ((m = /^(?:then )?manifest dread( twice)?$/i.exec(s))) return m[1] ? [{ type: "manifestDread" }, { type: "manifestDread" }] : [{ type: "manifestDread" }];
  if (/^manifest the top card of your library$/i.test(s)) return [{ type: "manifest", who: "you" }];
  // Orochi Soul-Reaver, Thieving Amalgam : « manifest the top card of that player's library » (le joueur de l'événement ; la créature est sous ton contrôle).
  if (/^(?:you )?manifest the top card of that player's library$/i.test(s)) return [{ type: "manifest", who: "you", libraryOf: "event" }];
  if (/^cloak the top card of your library$/i.test(s)) return [{ type: "manifest", who: "you", cloak: true }];
  // Scroll of Fate, Vannifar, Evolved Enigma : « Manifest / Cloak a card from your hand » (choisie à la résolution).
  if ((m = /^(manifest|cloak) a card from your hand$/i.exec(s))) return [{ type: "manifest", who: "you", fromHand: true, ...(/cloak/i.test(m[1]!) ? { cloak: true } : {}) }];
  if ((m = /^(its controller|you) manifests? the top card of (?:their|your) library$/i.exec(s))) {
    if (/^its controller$/i.test(m[1]!)) return lastTarget() >= 0 ? [{ type: "manifest", who: { controllerOf: lastTarget() } }] : null;
    return [{ type: "manifest", who: "you" }];
  }
  if (/^return ~ from your graveyard to your hand$/i.test(s)) return [{ type: "returnSelf" }];
  if (/^exile (?:~|this card) from your graveyard$/i.test(s)) return [{ type: "exileSelfGraveyard" }];
  if (/^return (?:~|this card) to its owner's hand$/i.test(s)) return [{ type: "returnSelf", anyZone: true }];
  if (/^remove a time counter from ~$/i.test(s)) return [{ type: "suspendTick" }];
  // Coalition Relic : « remove all charge counters from ~ » (le nombre retiré sert à « for each … counter removed this way »).
  if ((m = /^remove all (\+\d+\/\+\d+|-\d+\/-\d+|[a-z]+) counters from ~$/i.exec(s))) return [{ type: "counterSelf", kind: counterKind(m[1]!), count: 0, all: true }];
  // Ventifact Bottle : « tap it and remove all charge counters from it » (la phrase de lecture a déjà remplacé « this artifact » par ~).
  if ((m = /^tap (?:it|~) and remove all (\+\d+\/\+\d+|-\d+\/-\d+|[a-z]+) counters from (?:it|~)$/i.exec(s))) return [{ type: "tapSelf" }, { type: "counterSelf", kind: counterKind(m[1]!), count: 0, all: true }];
  // Fading (702.32a) : « remove a fade counter from ~ ».
  if ((m = /^remove an? (\+\d+\/\+\d+|-\d+\/-\d+|[a-z]+) counter from ~$/i.exec(s)) && m[1]!.toLowerCase() !== "time") return [{ type: "counterSelf", kind: counterKind(m[1]!), count: -1 }];
  if (/^cast ~ without paying its mana cost$/i.test(s)) return [{ type: "suspendCast" }];
  if (/^cast ~ by paying its madness cost$/i.test(s)) return [{ type: "madnessCast" }];
  if (/^(?:you may )?cast ~ by paying its miracle cost$/i.test(s)) return [{ type: "miracleCast" }];
  // Gryff's Boon, Eagle's Rescue : « return this card from your graveyard to the battlefield attached to target creature [you control with power 1 or less] ».
  if ((m = /^return ~ from your graveyard to the battlefield attached to target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "returnSelfToBattlefield", faceChoice: false, attachTo: target({ label: m[1]!.startsWith("creature") ? "créature à enchanter" : "permanent à enchanter", permanent: filter }) }];
  }
  // Sandman, Slimefoot and Squee : « return this card and [up to one other] target … card from your graveyard to the battlefield [tapped] ».
  if ((m = /^return ~ and (up to one )?(?:other )?target (.+? card) from your graveyard to the battlefield( tapped)?$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!} from your graveyard`);
    const tapped = m[3] ? { tapped: true } : {};
    if (filter) return [{ type: "returnSelfToBattlefield", faceChoice: false, ...tapped }, { type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: { ...filter, another: true }, ...(m[1] ? { upTo: true } : {}) }), to: "battlefield", ...tapped }];
  }
  if ((m = /^return ~ from your graveyard to the battlefield( tapped and attacking| tapped)?( face up or face down)?(?: with (a|an|one|two|three|four) (\+1\/\+1|-1\/-1|[a-z]+) counters? on (?:it|him|her))?$/i.exec(s))) {
    const n = m[3] ? (m[3].toLowerCase() === "a" || m[3].toLowerCase() === "an" ? 1 : NUMBER_WORDS[m[3].toLowerCase()]!) : 0;
    return [{ type: "returnSelfToBattlefield", faceChoice: !!m[2], ...(m[1] ? { tapped: true } : {}), ...(/attacking/i.test(m[1] ?? "") ? { attacking: true } : {}), ...(n ? { counters: { kind: counterKind(m[4]!), n } } : {}) }];
  }
  // Journey to Eternity : « return this card to the battlefield transformed under your control » (la source, dans le cimetière).
  if (/^return ~ to the battlefield transformed under your control$/i.test(s)) return [{ type: "returnSelfToBattlefield", faceChoice: false, transformed: true, underYou: true }];
  // Jocasta : « return it to the battlefield tapped and attacking » (de son cimetière, la source étant déjà dans le texte du déclencheur).
  if (/^return (?:~|it) to the battlefield tapped and attacking$/i.test(s)) return [{ type: "returnSelfToBattlefield", faceChoice: false, tapped: true, attacking: true }];
  if ((m = /^~ gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "pumpSelf", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }];
  }
  // Exalted : « that creature gets +1/+1 », Flanking : « the blocking creature gets -1/-1 » (la créature de l'événement).
  if ((m = /^(?:that creature|the blocking creature) gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s)) && lastTarget() < 0) {
    return [{ type: "pumpEvent", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }];
  }
  // Shared Animosity : « it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it ».
  if ((m = /^(?:it|that creature) gets ([+-]\d+)\/([+-]\d+) until end of turn for each other attacking creature that shares a creature type with (?:it|that creature)$/i.exec(s)) && lastTarget() < 0) {
    const p = parseInt(m[1]!, 10);
    const t = parseInt(m[2]!, 10);
    const n = p || t;
    if (n && (!p || !t || p === t)) return [{ type: "pumpEvent", power: 0, toughness: 0, x: { amount: { q: { sharedTypeAttackers: true }, times: Math.abs(n), ...(n < 0 ? { negative: true } : {}) }, power: p !== 0, toughness: t !== 0 } }];
  }
  // Obligations de blocage (509.1c) : « ~ must be blocked this turn if able », « All creatures able to block ~ this turn do so ».
  // Enlarge, Vengeant Earth : « Target creature …. It must be blocked this turn if able. » : « it » est la cible, pas la source.
  if (/^it must be blocked this turn if able$/i.test(s) && lastTarget() === 0) return [{ type: "pumpTarget", target: 0, power: 0, toughness: 0, keywords: [MUST_BE_BLOCKED] }];
  if ((m = /^(?:~|it|this creature) must be blocked (?:this turn |this combat |each combat this turn )?if able$/i.exec(s))) return [{ type: "pumpSelf", power: 0, toughness: 0, keywords: [MUST_BE_BLOCKED] }];
  if ((m = /^all creatures able to block (?:~|it|this creature)(?: this turn)? do so$/i.exec(s))) return [{ type: "pumpSelf", power: 0, toughness: 0, keywords: [ALL_MUST_BLOCK] }];
  // « ~ can't be blocked this turn », « ~ gets +1/+0 and can't be blocked this turn ».
  if ((m = /^~ (?:gets ([+-]\d+)\/([+-]\d+) and )?can't be blocked this turn$/i.exec(s))) {
    return [{ type: "pumpSelf", power: m[1] ? parseInt(m[1], 10) : 0, toughness: m[2] ? parseInt(m[2], 10) : 0, keywords: [CANT_BE_BLOCKED] }];
  }
  // Rikku, Resourceful Guardian : « until end of turn, that creature can't be blocked by creatures your opponents control » (les créatures qui bloquent sont toujours celles des adversaires : « can't be blocked »).
  if ((m = /^(?:until end of turn, )?(~|it|that creature) can't be blocked(?: by creatures your opponents control)?(?: this turn| until end of turn)?$/i.exec(s)) && (m[1] === "~" || lastTarget() < 0)) {
    return [{ type: m[1] === "~" ? "pumpSelf" : "pumpEvent", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] }];
  }
  // Rhonas's Stalwart : « it gets +1/+1 until end of turn and can't be blocked by creatures with power 2 or less this turn » (la créature de l'événement, ou la source).
  if ((m = /^(~|it) gets ([+-]\d+)\/([+-]\d+) until end of turn and can't be blocked by creatures with power 2 or less this turn$/i.exec(s)) && (m[1] === "~" || lastTarget() < 0)) {
    return [{ type: m[1] === "~" ? "pumpSelf" : "pumpEvent", power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), keywords: [CANT_BE_BLOCKED_POWER_LE_2] }];
  }
  // « ~ gains double strike and trample until end of turn » (Okoye), « that creature gets +1/+1 and gains trample until end of turn » (M'Baku).
  // « That creature gains haste » seul reste aux effets qui le complètent (Incandescent Soulstoke).
  if ((m = /^(~|it|that creature|that [A-Z][a-z]+) (?:gets ([+-]\d+)\/([+-]\d+) and gains (.+?)|gains (.+?)) until end of turn$/i.exec(s)) && (m[1] === "~" || (lastTarget() < 0 && m[2] !== undefined))) {
    const keywords = keywordList(m[4] ?? m[5] ?? "");
    if (keywords.length > 0 && keywords.every(knownKeyword)) {
      return [{ type: m[1] === "~" ? "pumpSelf" : "pumpEvent", power: m[2] ? parseInt(m[2], 10) : 0, toughness: m[3] ? parseInt(m[3], 10) : 0, keywords }];
    }
  }
  // Cri de guerre (702.91a) : « each other attacking creature gets +1/+0 until end of turn ».
  if ((m = /^(?:each other attacking creature gets|other attacking creatures get) ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "grantAll", filter: { types: ["creature"], notTypes: [], state: "attacking" }, keywords: [], power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), others: true }];
  }
  // Afflict (702.130a) : « defending player loses 2 life ».
  if ((m = /^defending player loses (\d+) life$/i.exec(s))) return [{ type: "life", who: "defending", amount: -parseInt(m[1]!, 10) }];
  // Cultivator of Blades : « Have other attacking creatures get +X/+X until end of turn, where X is ~'s power. »
  // Firebird : « other attacking creatures get +X/+0 until end of turn, where X is ~'s power ».
  if ((m = /^(?:have )?other attacking creatures get \+X\/\+(X|0) until end of turn, where X is ~'s power$/i.exec(s))) {
    return [{ type: "grantAll", filter: { types: ["creature"], notTypes: [], state: "attacking" }, keywords: [], power: "X", toughness: m[1]!.toUpperCase() === "X" ? "X" : 0, others: true, xFrom: { q: { stat: "power", of: "self" } } }];
  }
  // Namor : « other creatures you control attacking that player get +2/+0 until end of turn » (mêmes défenseurs que la source).
  if ((m = /^other creatures you control attacking that player get ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "grantAll", filter: { types: ["creature"], notTypes: [], state: "attacking", controller: "you" }, keywords: [], power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), others: true, sameDefender: true }];
  }
  // Eyeblight Massacre : « Non-Elf creatures get -2/-2 until end of turn. » (toutes les créatures du type, quel que soit leur contrôleur).
  if ((m = /^(Creatures|Non-[A-Z][a-z]+ creatures) get ([+-]\d+)\/([+-]\d+) until end of turn$/.exec(s))) {
    const filter = parsePermanentFilter(m[1]!.toLowerCase() === "creatures" ? "creature" : m[1]!);
    if (filter) return [{ type: "grantAll", filter, keywords: [], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) }];
  }
  // « Creatures you control gain lifelink until end of turn », « Permanents you control gain hexproof and indestructible… »,
  // « Legendary creatures you control get +1/+0 and gain indestructible… ».
  // Triumph of the Hordes : « Until end of turn, creatures you control get +1/+1 and gain trample and infect. » (même sens, durée en tête).
  // Finale of Devastation : « creatures you control get +X/+X and gain haste until end of turn » (X du sort).
  const leading = /^until end of turn, ((?:other )?.+? you control (?:get|gain) .+)$/i.exec(s);
  const grantText = leading && !/ until /i.test(leading[1]!) ? `${leading[1]!} until end of turn` : s;
  if ((m = /^(other )?(.+?) you control (?:get ([+-](?:\d+|X))\/([+-](?:\d+|X))(?: and gain (.+?))?|gain (.+?)) until (end of turn|your next turn)$/i.exec(grantText)) && !/\btarget\b/i.test(m[2]!)) {
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    const keywords = keywordList(m[5] ?? m[6] ?? "");
    const pt = (v: string): number | "X" | "-X" => (/x$/i.test(v) ? (v.startsWith("-") ? "-X" : "X") : parseInt(v, 10));
    if (filter && keywords.every(knownKeyword) && (!m[3] || filter.types.includes("creature"))) {
      return [
        {
          type: "grantAll",
          filter,
          keywords,
          ...(m[3] ? { power: pt(m[3]), toughness: pt(m[4]!) } : {}),
          ...(m[1] ? { others: true } : {}),
          ...(/next turn/i.test(m[7]!) ? { duration: "untilYourNextTurn" as const } : {}),
        },
      ];
    }
  }
  // Selvala : approximation, les X mana sont tous de la couleur choisie.
  if (/^add x mana in any combination of colors, where x is the greatest power among creatures you control$/i.test(s)) {
    return [{ type: "manaAny", count: "greatestPower" }];
  }
  // Opal Palace : « Add one mana of any color in your commander's color identity. » (903.4 : la couleur est vérifiée à l'activation).
  if (/^add one mana of any color in your commanders?'(?:s)? color identity$/i.test(s)) return [{ type: "manaAny", count: 1, identity: true }];
  if ((m = /^add (one|two|three) mana of any (?:one )?color$/i.exec(s))) {
    return [{ type: "manaAny", count: amount(m[1]!) as number }];
  }
  // Tergrid's Shadow, Ruthless Winnower ; Tribute to the Wild : « Each opponent sacrifices an artifact or enchantment of their choice. » : lu par effects-subject.ts.
  if (/^regenerate ~$/i.test(s)) return [{ type: "regenerate" }];
  // Wrap in Vigor : « Regenerate each creature you control. »
  if ((m = /^regenerate (?:each|all) (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "regenerate", filter }];
  }
  // Ezuri, Renegade Leader : « Regenerate another target Elf. »
  if ((m = /^regenerate (another )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) return [{ type: "regenerate", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { another: true } : {}) }) }];
  }
  if ((m = /^sacrifice (?:a|an) (.+)$/i.exec(s))) {
    // The Cabbage Merchant : « sacrifice a Food token » (un jeton désigné par son sous-type d'artefact).
    const filter = parsePermanentFilter(m[1]!) ?? jetonNomme(m[1]!);
    if (filter) return [{ type: "sacrifice", filter: { ...filter, controller: "you" } }];
  }
  // Hercules : « put that many +1/+1 counters on him » (la quantité de l'événement : les blessures subies).
  if ((m = /^put that many (\+1\/\+1|-1\/-1|\w+) counters on ~$/i.exec(s))) {
    return [{ type: "counterSelf", kind: counterKind(m[1]!), count: 1, times: "event" }];
  }
  // Clockwork Steed : « put up to X +1/+0 counters on ~ » (le joueur choisit combien).
  if ((m = /^put up to X (\+\d+\/\+\d+|-\d+\/-\d+) counters on ~$/i.exec(s))) return [{ type: "counterSelf", kind: counterKind(m[1]!), count: 1, times: "X", upTo: true }];
  if ((m = new RegExp(`^put ${NUM} ([+-]\\d/[+-]\\d|\\w+) counters? on ~$`, "i").exec(s))) {
    // Nev, the Practical Dean : « put X +1/+1 counters on ~ » : X est la valeur du sort lancé (un nombre, jamais le mot « X »).
    if (m[1]!.toLowerCase() === "x") return [{ type: "counterSelf", kind: counterKind(m[2]!), count: 1, times: "X" }];
    return [{ type: "counterSelf", kind: counterKind(m[2]!), count: amount(m[1]!) as number }];
  }
  if ((m = /^if ~ was bargained, you may cast the exiled card without paying its mana cost if that spell's mana value is (\w+) or less$/i.exec(s)) && (/^\d+$/.test(m[1]!) || NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined)) {
    return [{ type: "castExiledFree", maxMv: /^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : NUMBER_WORDS[m[1]!.toLowerCase()]! }];
  }
  if (/^put the exiled card into your hand if it wasn't cast this way$/i.test(s)) return [{ type: "exiledToHandUnlessCast" }];
  if (/^the other chosen player also loses that much life$/i.test(s)) return [{ type: "otherChosenLoses" }];
  if ((m = /^(?:then )?amass (\w+?)s? (\d+|X)$/i.exec(s))) {
    return [{ type: "amass", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), count: /^x$/i.test(m[2]!) ? "X" : parseInt(m[2]!, 10) }];
  }
  if ((m = /^~ deals damage to you equal to the number of (\w+) counters on it$/i.exec(s))) {
    return [{ type: "selfCounterDamage", kind: counterKind(m[1]!) }];
  }
  // « it gets +1/-2 until end of turn » (Cave People), « it gets -1/-0 » (Briar Patch) : bonus signé de la créature de l'événement.
  if ((m = /^it gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "pumpEvent", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }];
  }
  if ((m = /^sacrifice another (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "sacrifice", filter: { ...filter, controller: "you" }, another: true }];
  }
  if (/^tap ~$/i.test(s)) return [{ type: "tapSelf" }];
  // Monarque (règle 724).
  if (/^you become the monarch$/i.test(s)) return [{ type: "monarch", who: "you" }];
  if ((m = /^(target opponent|target player) becomes the monarch$/i.exec(s))) return [{ type: "monarch", who: { target: target(playerTarget(m[1]!)) } }];
  if (/^untap ~$/i.test(s)) return [{ type: "untapSelf" }];
  if (/^untap (?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i.test(s)) return [{ type: "untapAttached" }];
  // Waterknot, Claustrophobia : « When this Aura enters, tap enchanted creature. »
  if (/^tap (?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i.test(s)) return [{ type: "tapAttached" }];
  if (/^(?:enchanted|equipped) (?:creature|permanent|artifact|land) phases out$/i.test(s)) return [{ type: "phaseOutAttached" }];
  // Thaumatic Compass : « Untap target attacking creature … and remove it from combat » (la cible précédente).
  if (/^remove it from combat$/i.test(s) && lastTarget() >= 0) return [{ type: "removeFromCombat", target: lastTarget() }];
  // Gustcloak Runner : « untap it and remove it from combat » (la créature de l'événement : elle a été bloquée).
  if (/^(untap it and )?remove it from combat$/i.test(s) && lastTarget() < 0) return [...(/^untap/i.test(s) ? [{ type: "untapSelf" as const, event: true as const }] : []), { type: "removeEventFromCombat" }];
  // Bill Ferny : « remove Bill Ferny from combat » (la source).
  if (/^remove ~ from combat$/i.test(s)) return [{ type: "removeEventFromCombat", soi: true }];
  if ((m = /^remove target (.+) from combat$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const f = parsePermanentFilter(m[1]!)!;
    return [{ type: "removeFromCombat", target: target({ label: permanentLabel(f), permanent: f }) }];
  }
  if ((m = /^(exile|destroy) (?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i.exec(s))) return [{ type: "removeAttached", action: m[1]!.toLowerCase() as "exile" | "destroy" }];
  if (/^enchanted (?:creature|permanent)'s owner shuffles it into their library$/i.test(s)) return [{ type: "removeAttached", action: "shuffle" }];
  if ((m = /^(target opponent|target player) creates a token that's a copy of (?:it|~)$/i.exec(s))) {
    return [{ type: "copyToken", player: target(playerTarget(m[1]!)) }];
  }
  if (/^(?:that player gets|you get) an additional upkeep step after this step$/i.test(s)) return [{ type: "extraUpkeep" }];
  // Tours supplémentaires (500.7) : « Take an extra turn after this one », « Target player takes an extra turn after this one ».
  if ((m = /^(?:(you) take|(target player|target opponent|that player|each player) takes?|take) (an|two|three) extra turns? after this one$/i.exec(s))) {
    const who = m[2] ? (/^target/i.test(m[2]) ? { target: target(playerTarget(m[2])) } : m[2].toLowerCase() === "each player" ? "all" : "event") : "you";
    return [{ type: "extraTurn", who: who as Who, ...(m[3]!.toLowerCase() !== "an" ? { count: m[3]!.toLowerCase() === "two" ? 2 : 3 } : {}) }];
  }
  // Contrôle du tour d'un joueur (722) : « You control target player during that player's next turn » (Mindslaver, Sorin Markov, Worst Fears).
  if ((m = /^you (?:control|gain control of) (target player|target opponent) during that player's next turn$/i.exec(s))) return [{ type: "controlPlayerTurn", target: target(playerTarget(m[1]!)) }];
  // Emrakul, the Promised End : « After that turn, that player takes an extra turn. » (le tour supplémentaire n'est pas contrôlé).
  if (/^after that turn, that player takes an extra turn$/i.test(s)) return [{ type: "controlThenExtraTurn" }];
  // Phases supplémentaires (500.8) : « After this main phase, there is an additional combat phase followed by an additional main phase ».
  if ((m = /^after this (main phase|combat phase|phase), there is an additional (combat|main) phase(?: followed by an additional (main|combat) phase)?$/i.exec(s))) {
    const during = m[1]!.startsWith("main") ? "main" : m[1]!.startsWith("combat") ? "combat" : "any";
    return [{ type: "extraPhases", phases: [m[2]!.toLowerCase() as "combat" | "main", ...(m[3] ? [m[3].toLowerCase() as "combat" | "main"] : [])], during }];
  }
  // Full Throttle : « After this main phase, there are two additional combat phases » (500.8 : les deux sont créées d'un coup).
  if ((m = /^after this (main phase|combat phase|phase), there are (two|three) additional (combat) phases$/i.exec(s))) {
    const during = m[1]!.startsWith("main") ? "main" : m[1]!.startsWith("combat") ? "combat" : "any";
    return [{ type: "extraPhases", phases: Array<"combat">(m[2]!.toLowerCase() === "two" ? 2 : 3).fill("combat"), during }];
  }
  // Tifa, Raiyuu, Overpowering Attack, Grim Reaper's Sprint, Aurelia… : « If it's the first combat phase of the turn, there is an additional combat phase after this phase » ;
  // « If it's your main phase, there is an additional combat phase after this phase, followed by an additional main phase ».
  // Combat Celebrant, Hellkite Charger : « … and after this phase, there is an additional combat phase » (la condition « if you do » est lue en amont).
  if ((m = /^(?:if (it's the first combat phase of (?:the|your) turn|it's your main phase), )?(?:and )?(?:after this (main phase|combat phase|phase), )?there (?:is|'s) an additional (combat|main) phase(?: after this (?:main |combat )?phase)?(?:,? followed by an additional (main|combat) phase)?$/i.exec(s)) && (m[1] || m[2] || /after this/i.test(s))) {
    const cond = m[1] ? (/^it's your main/i.test(m[1]) ? "yourMainPhase" : /your turn$/i.test(m[1]) ? "firstCombatYourTurn" : "firstCombat") : undefined;
    const during = cond === "yourMainPhase" ? "main" : !m[2] ? "any" : m[2].startsWith("main") ? "main" : m[2].startsWith("combat") ? "combat" : "any";
    return [{ type: "extraPhases", phases: [m[3]!.toLowerCase() as "combat" | "main", ...(m[4] ? [m[4].toLowerCase() as "combat" | "main"] : [])], during, ...(cond ? { onlyIf: cond } : {}) }];
  }
  // Great Train Heist : « If it's your combat phase, there is an additional combat phase after this phase. » (seulement pendant sa propre phase de combat).
  if (/^if it's your combat phase, there is an additional combat phase after this phase$/i.test(s)) return [{ type: "extraPhases", phases: ["combat"], during: "combat", yourTurn: true }];
  // Sphinx of the Second Sun : « there is an additional beginning phase after this phase » (500.8 ; dégagement, entretien, pioche).
  if (/^there is an additional beginning phase after this phase$/i.test(s)) return [{ type: "extraPhases", phases: ["beginning"], during: "main" }];
  // Bronze Bombshell : « that player sacrifices it. »
  if (/^that player sacrifices (?:it|~)$/i.test(s)) return [{ type: "sacrificeSelf" }];
  return null;
}
