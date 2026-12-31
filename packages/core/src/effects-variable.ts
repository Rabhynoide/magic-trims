import { NUM } from "./text.js";
/** Lecture des quantités variables : « égal à », « pour chaque », X. */
import { CARD_TYPES, amount, neg, parsePermanentFilter, permanentLabel, playerTarget, setThresholdQuantityParser } from "./effects-filters.js";
import { counterKind, damageTarget, parseDamageGroup, parseToken, NAMED_TOKEN_RE } from "./effects-helpers.js";
import type { Amount, Effect, TargetSpec, ThisWay } from "./effects-types.js";
import type { CountSpec } from "./statics-types.js";
import { parseCount, parseXValue } from "./statics.js";
import { parseChezJoueur, parseNombre } from "./statics-decomptes.js";
import { PER_PLAYER, perPlayerCount } from "./effects-subject.js";
import { RE_CARTES_EN_MAIN, RE_CREATURES_DU_GROUPE, RE_SUR_LE_CHAMP, RE_CARTES_PIOCHEES_CE_TOUR, RE_LE_NOMBRE_DE } from "./motifs-quantites.js";

/**
 * « the number of creatures you control », « creature on the battlefield »… :
 * un décompte de permanents (ceux du lanceur, ou de tous les joueurs).
 */
export function countOf(text: string): Amount | null {
  const t = text.trim();
  if (RE_CARTES_EN_MAIN.test(t)) return "hand";
  if (/^opponents? who can't$/i.test(t)) return { q: { cantDiscard: true } };
  // Clown Car, Circuits Act (706.4) : « for each odd result », « for each different result ».
  if (/^odd results?$/i.test(t)) return { q: { oddDice: true } };
  if (/^even results?$/i.test(t)) return { q: { evenDice: true } };
  if (/^different results?$/i.test(t)) return { q: { differentDice: true } };
  let mc: RegExpExecArray | null;
  // Fountain of Cho : « for each storage counter removed this way » : le nombre retiré en payant le coût (X de la capacité).
  if (/^(?:(?:\+1\/\+1|-1\/-1|\w+) )?counters? removed this way$/i.test(t)) return { q: { countersRemoved: true } };
  // Metalworker : « for each card revealed this way » (cartes révélées en coût).
  if (/^the amount of cost paid$/.test(t)) return { q: { xPaid: true } };
  // Bronze Cudgels.
  if (/^the number of times this ability has resolved this turn$/i.test(t)) return { q: { resolutions: true } };
  // The One Ring : « for each burden counter on ~ » (marqueurs de la source).
  if ((mc = /^(\+1\/\+1|-1\/-1|\w+) counters? on (?:it|~|him|her)$/i.exec(t))) return { q: { counters: counterKind(mc[1]!) } };
  // Cradle of Vitality : « Whenever you gain life, … for each 1 life you gained » (la quantité de l'événement).
  if (/^1 life you gained$/i.test(t)) return { q: { eventAmount: true } };
  // Celeborn the Wise : « Whenever you scry, … for each card looked at while scrying this way » (la quantité de l'événement).
  if (/^cards? looked at while scrying this way$/i.test(t)) return { q: { eventAmount: true } };
  // Skullmulcher, Voracious Dragon : « each creature it devoured » (702.82b).
  const eaten = /^(creatures?|[A-Z][a-z]+?s?) (?:it|~) devoured$/.exec(t);
  if (eaten) return { q: { devoured: /^creature/.test(eaten[1]!) ? "" : eaten[1]!.replace(/s$/, "") } };
  // Porcuparrot : « the number of times this creature has mutated ».
  if (/^times (?:this creature|~|it) has mutated$/i.test(t)) return { q: { timesMutated: true } };
  // Dwarven Shrine : « the number of cards in all graveyards with the same name as that spell » (201.2).
  if (/^cards in all graveyards with the same name as that spell$/i.test(t)) return { q: { sameNameAsEventSpell: true } };
  // Magmablood Archaic : « for each color of mana spent to cast that spell ».
  if (/^colors? of mana spent to cast that spell$/i.test(t)) return { q: { eventSpell: "colorsSpent" } };
  // Blood Tyrant : « for each 1 life lost this way » (la perte réelle, par l'effet précédent).
  if (/^1 life lost this way$/i.test(t)) return { q: { lifeLostThisWay: true } };
  // Ramos : « Whenever you cast a spell, … for each of that spell's colors ».
  if (/^of that spell's colors$/i.test(t)) return { q: { eventSpell: "colors" } };
  // Marut, Cataclysmic Prospecting, Bat Colony, Spoils of the Hunt : « for each mana from a Treasure / a Desert spent to cast it ».
  if ((mc = /^mana from (?:an? )?(treasure|artifact source|artifact|desert|cave)s? (?:that was |that were )?spent to cast (?:it|~|this spell|them)$/i.exec(t))) return { q: { originSpent: mc[1]!.toLowerCase().startsWith("artifact") ? "artifact" : (mc[1]!.toLowerCase() as "treasure" | "desert" | "cave") } };
  // Search for Glory, Tundra Fumarole : « for each {S} spent to cast ~ » ; Clay Champion : « for each {G}{G} spent to cast it » ; Verazol : « for each mana spent to cast it ».
  if (/^\{S\} spent to cast (?:it|~|this (?:spell|creature))$/i.test(t)) return { q: { snowSpent: true } };
  if ((mc = /^((?:\{[WUBRG]\})+) spent to cast (?:it|~|this (?:spell|creature))$/i.exec(t))) return { q: { symbolsSpent: [...mc[1]!.matchAll(/\{(.)\}/g)].map((x) => x[1]!.toUpperCase()).join("") } };
  if (/^mana spent to cast (?:it|~|this (?:spell|creature))$/i.test(t)) return { q: { manaSpentOnSource: true } };
  // Unified Front (converge) : « for each color of mana spent to cast ~ ».
  if (/^colors? of mana spent to cast (?:it|~|this spell)$/i.test(t)) return { q: { colorsSpent: true } };
  // Hateful Eidolon : « for each Aura you controlled that was attached to it » (la créature morte, dernière information connue).
  if (/^Aura you controlled that was attached to it$/i.test(t)) return { q: { eventAuras: true } };
  // Goblin Traprunner : « for each flip you win ».
  if (/^(?:coin )?flip you win$/i.test(t)) return { q: { flipsWon: true } };
  // Multikicker : « for each time it was kicked ».
  if (/^time (?:it|~|he|she|this spell|this creature) was kicked$/i.test(t)) return { q: { kicks: true } };
  // Archipelagore : « the number of times this creature has mutated » (702.140).
  if (/^the number of times (?:it|~|this creature) has mutated$/i.test(t)) return { q: { timesMutated: true } };
  // Groupe (700.8) : « for each creature in your party ».
  if (RE_CREATURES_DU_GROUPE.test(t)) return { q: { party: true } };
  // Elvish Berserker : « for each creature blocking it », Hunding Gjornersen : « … beyond the first » (les bloqueurs de la source).
  if ((mc = /^creatures? blocking (?:it|~)( beyond the first)?$/i.exec(t))) return { q: { blockingSelf: true, ...(mc[1] ? { beyondFirst: true } : {}) } };
  // Guardian of the Gateless : « for each creature it's blocking » (les attaquants que bloque la source).
  if (/^creatures? (?:it's|it is|~ is) blocking$/i.test(t)) return { q: { blockedBySelf: true } };
  const way = thisWayOf(t);
  if (way) return { q: { thisWay: way } };
  const onBattlefield = RE_SUR_LE_CHAMP.exec(t);
  const filter = parsePermanentFilter(onBattlefield ? onBattlefield[1]! : t);
  if (!filter) {
    // Dernier recours : le décompte des effets statiques (domaine, « other creature you control », « opponent you have »…).
    const spec = decompteStatique(t);
    return spec ? { q: { count: spec } } : null;
  }
  // Sans « you control » ni « on the battlefield », le moteur compte les permanents du lanceur (comme avant).
  return { perPermanent: filter, ...(onBattlefield && !filter.controller ? { all: true } : {}) };
}

/** Un décompte des statiques, sauf une valeur d'un seul objet (« the exiled card's power », « ~'s power ») : un sort ou une capacité lit alors l'objet de son coût ou de son événement (608.2h). */
function decompteStatique(t: string): CountSpec | null {
  const spec = parseCount(t);
  return spec?.kind === "valeurDe" ? null : spec;
}

/**
 * Ce qui suit « equal to » : « its power » (la dernière cible), « ~'s power »
 * (la source), « the greatest toughness among creatures you control »,
 * « the number of … ». `null` si non compris.
 */
export function quantityOf(text: string, lastTarget: number): Amount | null {
  // Phyrexian Processor.
  if (/^the life paid as (?:~|it) entered$/i.test(text.trim())) return { q: { viePayeeEnArrivant: true } };
  const base = quantityDeBase(text, lastTarget);
  if (base) return base;
  if (/^the difference between the powers in question$/i.test(text.trim())) return { q: { ecartForceChoisis: true } };
  // Corpseweft : « twice the number of cards exiled this way » (le X de la capacité, doublé).
  const multiple = /^(twice|three times) (the amount of cost paid)$/i.exec(text.trim());
  if (multiple) return { q: { xPaid: true }, times: /twice/i.test(multiple[1]!) ? 2 : 3 };
  // Karma : « the number of Swamps they control » (le joueur de l'événement, ou le joueur ciblé relié par `bindThatPlayer`).
  if (lastTarget < 0) {
    const count = parseChezJoueur(text);
    if (count) return { q: { playerCount: { of: "event", count } } };
  }
  // Dark Suspicions : « the number of cards in that player's hand minus the number of cards in your hand » (chacun son joueur ; négatif : 0, 107.1b).
  const ecart = /^(.+?) minus (the number of .+)$/i.exec(text.trim());
  if (ecart && lastTarget < 0 && /\b(?:their|that player's)\b/i.test(text)) {
    const [a, b] = [quantityOf(ecart[1]!, lastTarget), quantityOf(ecart[2]!, lastTarget)];
    if (a !== null && b !== null) return { q: { moins: [a, b] } };
  }
  // Dernier recours : les décomptes et calculs partagés avec les statiques (`statics-decomptes.ts`).
  const count = parseNombre(text);
  return count && count.kind !== "valeurDe" ? { q: { count } } : null;
}

function quantityDeBase(text: string, lastTarget: number): Amount | null {
  // Morbid Curiosity : « the mana value of the sacrificed permanent » = « the sacrificed permanent's mana value ».
  const t = text.trim().replace(/\bthe (mana value|power|toughness) of the sacrificed (\w+)$/i, "the sacrificed $2's $1");
  let m: RegExpExecArray | null;
  // Sycorax Commander : « the number of cards in their hand » (le joueur de l'événement, ou celui d'un choix scélérat).
  if (/^the number of cards in (?:their|that player's|that opponent's) hand$/i.test(t) && lastTarget < 0) return { q: { eventHand: true } };
  if ((m = /^(its|(?:that|the) creature's|~'s|this (?:creature|artifact|enchantment|Vehicle)'s|her|his) (power|toughness)$/i.exec(t))) {
    const stat = m[2]!.toLowerCase() as "power" | "toughness";
    if (/^(~'s|this \w+'s|her|his)$/i.test(m[1]!)) return { q: { stat, of: "self" } };
    // Sans cible : la créature de l'événement (Wolverine Riders : « gain life equal to its toughness »).
    if (/^(?:its|(?:that|the) creature's)$/i.test(m[1]!) && lastTarget < 0) return { q: { stat, of: "event" } };
    return lastTarget >= 0 ? { q: { stat, of: lastTarget } } : null;
  }
  // Death's Presence : « where X is the power of the creature that died » (la créature de l'événement, même avec une cible dans la phrase).
  if ((m = /^the (power|toughness) of the creature that died$/i.exec(t))) return { q: { stat: m[1]!.toLowerCase() as "power" | "toughness", of: "event" } };
  // Jaws of Defeat : « Whenever a creature you control enters, … equal to the difference between that creature's power and its toughness ».
  if (/^the difference between that creature's power and its toughness$/i.test(t) && lastTarget < 0) return { q: { objet: { ref: "event", value: "difference" } } };
  // Nissa, Ascended Animist : « where X is Nissa's loyalty » = les marqueurs de loyauté de la source.
  if (/^(?:~'s|this planeswalker's) loyalty$/i.test(t)) return { q: { counters: "loyalty" } };
  if (/^the number of opponents you have$/i.test(t)) return { q: { opponentsCount: true } };
  const plusDeTerrains = /^the number of (players|opponents) who control more lands than you$/i.exec(t);
  if (plusDeTerrains) return { q: { playersMoreLands: /^opp/i.test(plusDeTerrains[1]!) ? "opponents" : true } };
  // Primo, the Unbounded : « equal to the damage dealt » (les blessures de l'événement déclencheur).
  if (/^(?:the damage dealt|that damage)$/i.test(t) && lastTarget < 0) return "event";
  // Desmond Miles, Venerable Warsinger : « the amount of damage it dealt to that player » (l'événement).
  if (/^the amount of damage (?:it|he|she|~|this creature) dealt to that (?:player|opponent)$/i.test(t)) return "event";
  // Quartzwood Crasher : les blessures du lot, additionnées (603.2c).
  if (/^the amount of damage those creatures dealt to that (?:player|opponent)$/i.test(t)) return "event";
  // Tangled Colony : « the amount of damage dealt to it this turn » (dernières informations connues, 608.2h).
  if (/^the amount of damage dealt to (?:it|~|this creature) this turn$/i.test(t)) return { q: { blessuresRecues: true } };
  // Felisa : « the number of counters it had on it » (les marqueurs de l'objet de l'événement).
  if (/^the number of counters it had on it$/i.test(t)) return { q: { eventCounters: "*" } };
  // Reign of the Pit : « the total power of the creatures sacrificed this way ».
  if ((m = /^the total power of (?:the )?(.+ (?:destroyed|exiled|sacrificed) this way)$/i.exec(t))) {
    const way = thisWayOf(m[1]!);
    if (way) return { q: { objet: { ref: "moved", way, value: "totalPower" } } };
  }
  // Cabal Shrine : « the number of cards in all graveyards with the same name as that spell ».
  if (/^the number of cards in all graveyards with the same name as that spell$/i.test(t)) return { q: { sameNameAsEventSpell: true } };
  // Foray of Orcs : « the amassed Army's power » (701.47).
  if ((m = /^the amassed Army's (power|toughness)$/i.exec(t))) return { q: { objet: { ref: "army", value: m[1]!.toLowerCase() as "power" | "toughness" } } };
  // Convert to Slime : « the total mana value of permanents destroyed this way ».
  if ((m = /^the total mana value of (.+ (?:destroyed|exiled|sacrificed|milled) this way)$/i.exec(t)) && !/^(?:the )?cards /i.test(m[1]!)) {
    const way = thisWayOf(m[1]!);
    if (way) return { q: { objet: { ref: "moved", way, value: "totalManaValue" } } };
  }
  // Aura Mutation, Aether Mutation : « that enchantment's mana value » (la dernière cible).
  // Narset of the Ancient Way : la carte défaussée par la capacité (carte de l'événement de la capacité réflexe).
  // « that card's mana value », dit de la carte que la phrase d'avant (ou le coût) a fait défausser (`lecteurs/defausse.ts`).
  if ((m = /^the (mana value|power|toughness|number of card types) of the card discarded this way$/i.exec(t))) return { q: { objet: { ref: "moved", way: { from: "hand", discarded: true }, value: ({ "mana value": "manaValue", "number of card types": "cardTypes" } as const)[m[1]!.toLowerCase() as "mana value"] ?? (m[1]!.toLowerCase() as "power") } } };
  if (/^the total mana value of (?:the )?cards discarded this way$/i.test(t)) return { q: { objet: { ref: "moved", way: { from: "hand", discarded: true }, value: "totalManaValue" } } };
  if (/^(?:3|three) minus the number of cards they discarded this way$/i.test(t)) return { q: { moins: [3, { perPlayer: { thisWay: { from: "hand", discarded: true, controlled: true } } }] } };
  if (/^(?:2|two) minus the number of cards discarded this way$/i.test(t)) return { q: { moins: [2, { q: { thisWay: { from: "hand", discarded: true } } }] } };
  // Mercurial Chemister, Spellbound Dragon : la carte défaussée par un effet d'avant ou pour payer le coût, jamais l'objet de l'événement.
  if (/^the discarded card's mana value$/i.test(t)) return { q: { objet: { ref: "moved", way: { from: "hand", discarded: true }, value: "manaValue" } } };
  // Sans cible, « that permanent's mana value » : l'objet de l'événement déclencheur (Brainstealer Dragon, après le synonyme
  // « enters …, … equal to its mana value ») ; « its » ou « that card's » sans cible restent non lus (souvent une carte révélée ou exilée par l'effet).
  // Word of Blasting, Kaervek's Purge, Cinder Cloud : « the creature's power », « that Wall's mana value » (la dernière cible, après « Destroy target … »).
  if (lastTarget >= 0 && (m = /^(?:the|that) ([A-Za-z-]+)'s (power|toughness|mana value)$/i.exec(t)) && !/^(?:spell|card|player|opponent)$/i.test(m[1]!)) {
    if (/^mana value$/i.test(m[2]!)) return { q: { manaValueOf: lastTarget } };
    if (/^(?:creature|permanent)$/i.test(m[1]!) || parsePermanentFilter(m[1]!)?.types.includes("creature")) return { q: { stat: m[2]!.toLowerCase() as "power" | "toughness", of: lastTarget } };
  }
  if (/^(?:its|that (?:creature|enchantment|artifact|permanent|land|planeswalker|card)'s) mana value$/i.test(t)) {
    if (lastTarget >= 0) return { q: { manaValueOf: lastTarget } };
    return /^that permanent's/i.test(t) ? { q: { eventManaValue: true } } : null;
  }
  if (/^the amount of \{S\} spent to cast (?:this spell|~)$/i.test(t)) return { q: { snowSpent: true } };
  // Toph, Greatest Earthbender : « the amount of mana spent to cast her » (107.4).
  if (/^the amount of mana spent to cast (?:this creature|this spell|~|her|him|it)$/i.test(t)) return { q: { manaSpentOnSource: true } };
  // Toph, Earthbending Master : « the number of experience counters you have ».
  if (/^the number of experience counters you have$/i.test(t)) return { q: { playerCounter: "experience" } };
  if (/^the amount of \{E\} paid this way$/i.test(t)) return { q: { energyPaid: true } };
  // Painbringer, Corpseweft : le X de la capacité (cartes exilées en coût), écrit « the amount of cost paid » par la lecture des capacités activées.
  if (/^the number of times this ability has resolved this turn$/i.test(t)) return { q: { resolutions: true } };
  if (/^the amount of cost paid$/.test(t)) return { q: { xPaid: true } };
  if (/^the amount of \{E\} you have$/i.test(t)) return { q: { playerCounter: "energy" } };
  if (/^the number of cards put into their graveyard from anywhere this turn$/i.test(t)) return { q: { toGraveyardThisTurnOfEnchanted: true } };
  {
    const total = /^the total number of (rad|poison|experience) counters among (?:all )?players$/i.exec(t);
    if (total) return { q: { playerCounterTotal: total[1]!.toLowerCase() } };
  }
  if (/^the greatest number of creatures you control that have a creature type in common$/i.test(t)) return { q: { commonType: true } };
  if (/^the greatest number of cards a player discarded this way$/i.test(t)) return { q: { mostDiscarded: true } };
  if (/^the number of creatures in your party$/i.test(t)) return { q: { party: true } };
  if (RE_CARTES_PIOCHEES_CE_TOUR.test(t) || /^the number of cards you've drawn this turn$/i.test(t)) return { q: { drawnThisTurn: true } };
  if (/^the number of colors that spell is$/i.test(t)) return { q: { eventSpell: "colors" } };
  // Induce Paranoia : « counter target spell … where X is the spell's mana value » (le sort ciblé) ; Dovescape : sans cible, le sort de l'événement.
  // Madame Null, Power Broker : « that many », autant que de points de vie payés à la résolution (119.4 : les payer, c'est les perdre).
  if (/^the amount of life paid this way$/i.test(t)) return { q: { lifeLostThisWay: true } };
  if (/^the spell's mana value$/i.test(t)) return lastTarget >= 0 ? { q: { manaValueOf: lastTarget } } : { q: { eventSpell: "manaValue" } };
  if (/^that spell's mana value$/i.test(t)) return { q: { eventSpell: "manaValue" } };
  // Shantotto, Grandmother Goby : « the amount of mana spent to cast that spell » (107.4).
  if (/^the amount of mana spent to cast that spell$/i.test(t)) return { q: { eventSpell: "manaSpent" } };
  // Field-Tested Frying Pan : « Whenever you gain life, … where X is the amount of life you gained ».
  if (/^the amount of life you gained$/i.test(t)) return { q: { eventAmount: true } };
  if (/^that spell's mana value minus the mana spent to cast it$/i.test(t)) return { q: { eventSpell: "underpaid" } };
  if (/^the number of colors among permanents you control and spells you've cast this turn$/i.test(t)) return { q: { colorsAmong: "permanentsAndSpells" } };
  // Flame On! : « the number of noncreature, nonland cards in your graveyard ».
  if ((m = /^the number of ((?:non)?[a-z]+(?:, (?:non)?[a-z]+)*)? ?cards? in your graveyard$/i.exec(t))) {
    const types: string[] = [];
    const notTypes: string[] = [];
    for (const w of (m[1] ?? "").toLowerCase().split(/,\s*/).filter(Boolean)) {
      const base = w.replace(/^non/, "");
      if (![...CARD_TYPES, "instant", "sorcery"].includes(base)) return null;
      (w.startsWith("non") ? notTypes : types).push(base);
    }
    return { q: { graveyard: { types, notTypes } } };
  }
  if (/^your devotion to that color$/i.test(t)) return { q: { devotionToChosen: true } };
  // Redemptor Dreadnought : « the power of the exiled card » (la carte exilée pour le coût, liée à la source, 607.2a).
  if ((m = /^the (power|toughness) of the exiled card$/i.exec(t))) return { q: { sacrificed: m[1]!.toLowerCase() as "power" | "toughness", linked: true } };
  // Corpse Cobble : « the total power of the sacrificed creatures » (« sacrifice any number of creatures » : les valeurs sont des totaux).
  if ((m = /^the total (power|toughness|mana value) of the sacrificed (?:creatures|permanents)$/i.exec(t))) return { q: { sacrificed: m[1]!.toLowerCase() === "mana value" ? "manaValue" : (m[1]!.toLowerCase() as "power" | "toughness") } };
  if ((m = /^the sacrificed creature's (power|toughness)$/i.exec(t))) return { q: { sacrificed: m[1]!.toLowerCase() as "power" | "toughness" } };
  // Demon of Fate's Design : « the sacrificed enchantment's mana value ».
  if (/^the (?:sacrificed|exiled) (?:creature|artifact|enchantment|permanent|land)'s mana value$/i.test(t)) return { q: { sacrificed: "manaValue" } };
  // Impending Flux : « 1 plus the number of spells you've cast from anywhere other than your hand this turn » (somme d'une constante et d'un décompte).
  if ((m = /^(\w+) plus (the number of .+)$/i.exec(t)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
    const inner = quantityOf(m[2]!, lastTarget);
    if (inner && typeof inner === "object" && "q" in inner && !inner.plus) return { ...inner, plus: amount(m[1]!) as number };
  }
  // Eldritch Evolution : « 2 plus the sacrificed creature's mana value ».
  if ((m = /^(\w+) plus the (?:sacrificed|exiled) (?:creature|artifact|permanent|enchantment|land)'s mana value$/i.exec(t)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
    return { q: { sacrificed: "manaValue" }, plus: amount(m[1]!) as number };
  }
  // Traverse Eternity : « the greatest mana value among historic permanents you control ».
  if ((m = /^the greatest mana value among (.+)$/i.exec(t))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { q: { greatest: "manaValue", filter } } : null;
  }
  if ((m = /^the greatest (power|toughness) among (.+)$/i.exec(t))) {
    const filter = parsePermanentFilter(m[2]!.replace(/ on the battlefield$/i, ""));
    if (filter) return { q: { greatest: m[1]!.toLowerCase() as "power" | "toughness", filter } };
    // Ghalta and Mavren : « the greatest power among other attacking creatures » (sans la source : filtre statique `others`).
    const spec = /^other attacking creatures$/i.test(m[2]!) ? parseXValue(t) : null;
    return spec ? { q: { count: spec } } : null;
  }
  if ((m = /^the number of (\+1\/\+1|-1\/-1|\w+) counters on (?:it|~)$/i.exec(t))) return { q: { counters: counterKind(m[1]!) } };
  if (/^the number of times (?:it|~|he|she|this spell|this creature) was kicked$/i.test(t)) return { q: { kicks: true } };
  // Ancient Gold Dragon : « roll a d20. Create a number of … tokens equal to the result » (dé de l'effet précédent).
  if (/^the result$/i.test(t)) return { q: { dieRoll: true } };
  // Les « Endeavor », Pair o' Dice Lost, Circuits Act (706.4) ; Emissary Green : « the number of security votes » (701.38).
  if (/^the other result$/i.test(t)) return { q: { otherDie: true } };
  if (/^the total of those results$/i.test(t)) return { q: { totalDice: true } };
  if ((m = /^the number of ([a-z][a-z' ]*?) votes$/i.exec(t))) return { q: { votes: m[1]!.toLowerCase() } };
  if ((m = /^the number of opponents who voted for a choice you (voted|didn't vote) for$/i.exec(t))) return { q: { votants: /^voted$/i.test(m[1]!) ? "memes" : "autres" } };
  // Painful Truths (converge) : « the number of colors of mana spent to cast ~ ».
  if (/^the number of colors of mana spent to cast (?:it|~|this spell)$/i.test(t)) return { q: { colorsSpent: true } };
  // Surgehacker Mech : « twice the number of Vehicles you control ».
  // Siegfried, Famed Swordsman : « twice the number of creature cards in your graveyard » (tout décompte objet, doublé).
  if ((m = /^three times (the number of .+)$/i.exec(t))) {
    const q = quantityOf(m[1]!, lastTarget);
    return q && typeof q === "object" && ("perPermanent" in q || "q" in q) ? { ...q, times: (q.times ?? 1) * 3 } : null;
  }
  if ((m = /^twice (the number of .+)$/i.exec(t))) {
    const q = countOf(m[1]!.replace(/^the number of /i, "")) ?? quantityOf(m[1]!, lastTarget);
    return q && typeof q === "object" && ("perPermanent" in q || "q" in q) ? { ...q, times: (q.times ?? 1) * 2 } : null;
  }
  // Endless Ranks of the Dead : « half the number of Zombies you control, rounded down » (107.1a : l'arrondi est dit par le texte).
  if ((m = /^half (the number of .+?), rounded (up|down)$/i.exec(t))) {
    const q = quantityOf(m[1]!, lastTarget);
    return q && typeof q === "object" && "perPermanent" in q && q.times === undefined ? { ...q, half: m[2]!.toLowerCase() as "up" | "down" } : null;
  }
  // Duggan, Private Detective : « twice ~'s power » ; Rootwire Amalgam : « three times ~'s power ».
  if ((m = /^(twice|three times) ((?:~|this creature)'s (?:power|toughness))$/i.exec(t))) {
    const q = quantityOf(m[2]!, lastTarget);
    return q && typeof q === "object" && "q" in q ? { ...q, times: (q.times ?? 1) * (/^twice$/i.test(m[1]!) ? 2 : 3) } : null;
  }
  if ((m = RE_LE_NOMBRE_DE.exec(t))) return countOf(m[1]!);
  // Augury Adept, Yuriko : « reveal the top card of your library and put that card into your hand. … equal to its mana value » (la carte révélée, `revealTopToHand`).
  if (/^the revealed top card's mana value$/i.test(t)) return { q: { revealedDrawnMv: true } };
  if (/^the total mana value of (?:the )?cards milled this way$/i.test(t)) return { q: { milledMv: true } };
  if (/^the total mana value of (?:those exiled cards|the exiled cards|cards exiled this way)$/i.test(t)) return { q: { exiledMv: true } };
  if (/^the total power of (?:those exiled cards|the exiled cards|the cards exiled this way|cards exiled this way)$/i.test(t)) return { q: { exiledPower: true } };
  // Summon: Bahamut : « the total mana value of other permanents you control » (Metalwork Colossus pour les statiques).
  if (/^the total mana value of /i.test(t)) {
    const spec = parseXValue(t);
    return spec ? { q: { count: spec } } : null;
  }
  // Genesis of the Daleks : « the total power of Daleks that died this turn ».
  if (/^the total power of .+ that died (?:under .+ control )?this turn$/i.test(t)) {
    const spec = decompteStatique(t);
    return spec ? { q: { count: spec } } : null;
  }
  // Décomptes des statiques sans « the number of » : « your life total », « your devotion to black », « the amount of life you gained this turn ».
  if (/^(?:your life total|your commander's mana value|your devotion to |the amount of life you|the greatest amount of damage dealt by a source )/i.test(t)) {
    const spec = decompteStatique(t);
    return spec ? { q: { count: spec } } : null;
  }
  return null;
}

export const negate = (a: Amount): Amount | null => (typeof a === "object" ? { ...a, negative: !a.negative } : a === "hand" ? "-hand" : neg(a));

/**
 * Quantités variables : « equal to … », « that many », « for each … »
 * (pioche, points de vie, jetons, blessures). `null` si la phrase n'en est pas une.
 */
export function parseVariableSentence(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Effect[] | null {
  let m: RegExpExecArray | null;
  // Crystal : « ~ deals X damage to each opponent, where X is the number of colors that spell is » = « ~ deals damage to each opponent equal to … ».
  if ((m = /^~ deals X damage to (.+?), where X is (.+)$/i.exec(s))) return parseVariableSentence(`~ deals damage to ${m[1]!} equal to ${m[2]!}`, target, lastTarget);
  // Flame On! : « Put X +1/+1 counters on target creature, where X is the number of … cards in your graveyard ».
  // Halana and Alena : « … on another target creature you control, where X is ~'s power ».
  if ((m = /^put X ([+-]\d\/[+-]\d) counters on (another )?target (.+?), where X is (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[3]!);
    // Living Armor : « on target creature, where X is that creature's mana value » : la cible elle-même.
    if (filter && /^that (?:creature|permanent)'s (?:power|toughness|mana value)$/i.test(m[4]!) && lastTarget() < 0) {
      const rang = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { another: true } : {}) });
      return [{ type: "counterTarget", target: rang, kind: m[1]!, count: 0, x: quantityOf(m[4]!, rang)! }];
    }
    const q = quantityOf(m[4]!, lastTarget());
    if (!filter || !q) return null;
    return [{ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { another: true } : {}) }), kind: m[1]!, count: 0, x: q }];
  }
  // Deekah, Fractal Theorist : « Put X +1/+1 counters on it, where X is that spell's mana value. » ; Snarl Song : « … on each of them » (les jetons créés juste avant) ; Lattice Library : « Put a number of +1/+1 counters
  // on it equal to the number of study counters on ~. » (« it » : le jeton créé juste avant, ou l'objet de l'événement).
  if ((m = /^put (?:X (\+1\/\+1|-1\/-1) counters on (?:it|each of them), where X is|a number of (\+1\/\+1|-1\/-1) counters on it equal to) (.+)$/i.exec(s)) && lastTarget() < 0) {
    const q = quantityOf(m[3]!, -1);
    if (!q) return null;
    return [{ type: "counterEvent", kind: (m[1] ?? m[2])!, count: 1, times: q }];
  }
  // Yuna, Grand Summoner : « put that number of +1/+1 counters on target creature » (le nombre de marqueurs, tous genres, que le permanent avait en partant).
  if ((m = /^put that number of (\+1\/\+1|-1\/-1|[a-z]+) counters on (up to one )?target (.+)$/i.exec(s)) && parsePermanentFilter(m[3]!)) {
    const filter = parsePermanentFilter(m[3]!)!;
    return [{ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { upTo: true } : {}) }), kind: m[1]!.toLowerCase(), count: 0, x: { q: { eventCounters: "*" } } }];
  }
  // Modular (702.43a) : « put its +1/+1 counters on target artifact creature » (les marqueurs de la créature morte).
  if ((m = /^put its (\+1\/\+1) counters on target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (!filter) return null;
    return [{ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter }), kind: m[1]!, count: 0, x: { q: { eventCounters: m[1]! } } }];
  }
  // Scurry of Gremlins : « you get an amount of {E} equal to the number of creatures you control » ; « you get X {E}, where X is … ».
  if ((m = /^(you|target player) gets? (?:an amount of \{E\} equal to (.+)|X \{E\}, where X is (.+))$/i.exec(s))) {
    const q = quantityOf(m[2] ?? m[3]!, lastTarget());
    if (!q) return null;
    return [{ type: "playerCounters", who: /^you$/i.test(m[1]!) ? "you" : { target: target({ label: "joueur", player: true }) }, kind: "energy", count: q }];
  }
  // Feral Ghoul : « each opponent gets a number of rad counters equal to its power ».
  if ((m = /^(you|each opponent|each player|target player|target opponent) gets? a number of rad counters equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, lastTarget());
    if (!q) return null;
    const w = m[1]!.toLowerCase();
    const who = w === "you" ? "you" : w === "each opponent" ? "opponents" : w === "each player" ? "all" : { target: target({ label: /opponent/.test(w) ? "adversaire" : "joueur", player: true, ...(/opponent/.test(w) ? { opponent: true } : {}) }) };
    return [{ type: "playerCounters", who, kind: "rad", count: q }];
  }
  // Scavenge (702.97a) : « Put a number of +1/+1 counters equal to ~'s power on target creature. »
  // Dusty Parlor : « … on up to one target creature ».
  if ((m = /^put a number of (\+1\/\+1|-1\/-1) counters equal to (.+?) on (up to one )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[4]!);
    const q = quantityOf(m[2]!, lastTarget());
    if (!filter || !q) return null;
    return [{ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[3] ? { upTo: true } : {}) }), kind: m[1]!, count: 0, x: q }];
  }
  // Garruk Relentless : « That creature deals damage equal to its power to him. » (la créature ciblée juste avant blesse la source).
  // Goblin Tinkerer : « That artifact deals damage equal to its mana value to this creature » ; Form of the Dinosaur : « That creature deals damage equal to its power to you ».
  if ((m = /^that (creature|artifact|permanent|enchantment) deals damage equal to its (power|toughness|mana value) to (~|him|her|it|you|this (?:creature|artifact|enchantment|permanent|Aura|Equipment|Vehicle|planeswalker))$/i.exec(s)) && lastTarget() >= 0) {
    const stat = m[2]!.toLowerCase() === "mana value" ? "manaValue" : (m[2]!.toLowerCase() as "power" | "toughness");
    if (stat !== "manaValue" && !/^creature$/i.test(m[1]!)) return null;
    return [{ type: "biteSelf", a: lastTarget(), ...(stat !== "power" ? { stat } : {}), ...(/^you$/i.test(m[3]!) ? { toYou: true } : {}) }];
  }
  // Nova Flame : « It deals damage equal to its power to each other creature. » (la créature ciblée par les marqueurs).
  if (/^it deals damage equal to its power to each other creature$/i.test(s) && lastTarget() >= 0) return [{ type: "biteAll", source: lastTarget() }];
  // First Family : « You draw X cards and gain X life, where X is … ».
  if ((m = /^you draw X cards and gain X life, where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, lastTarget());
    return q ? [{ type: "draw", who: "you", count: q }, { type: "life", who: "you", amount: q }] : null;
  }
  const NAMED = `(${NAMED_TOKEN_RE})`;
  const named = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  // Mana variable : « Add {G} for each Elf you control » (Elvish Archdruid), « Add an amount of {G} equal to ~'s power » (Marwyn),
  // « Add X mana of any one color, where X is the number of Elves on the battlefield » (Wirewood Channeler).
  // Jeska's Will : « Add {R} for each card in target opponent's hand. »
  if ((m = /^add \{([WUBRGC])\} for each card in (target opponent|target player)'s hand$/i.exec(s))) {
    return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: { q: { handOf: target(playerTarget(m[2]!)) } } }];
  }
  // Immortus : « Add {U} for each card you've drawn this turn. »
  if ((m = /^add \{([WUBRGC])\} for each card you've drawn this turn$/i.exec(s))) {
    return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: { q: { drawnThisTurn: true } } }];
  }
  // Terrains filtres (Fire-Lit Thicket) : « Add {R}{R}, {R}{G}, or {G}{G}. » : deux manas, chacun de l'une des deux couleurs.
  if ((m = /^add \{([WUBRG])\}\{\1\}, \{\1\}\{([WUBRG])\},? or \{\2\}\{\2\}$/i.exec(s))) {
    return [{ type: "manaCombo", count: 2, allowed: [m[1]!.toUpperCase(), m[2]!.toUpperCase()] }];
  }
  // Interplanar Beacon : « Add two mana of different colors. »
  if ((m = new RegExp(`^add ${NUM} mana of different colors$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "manaCombo", count: amount(m[1]!), allowed: ["W", "U", "B", "R", "G"], distinct: true }];
  }
  // Narset of the Ancient Way : « Add {U}, {R}, or {W}. » (un mana, l'une des couleurs).
  if ((m = /^add ((?:\{[WUBRGC]\}, )+)or (\{[WUBRGC]\})$/i.exec(s)) || (m = /^add (\{[WUBRGC]\}) or (\{[WUBRGC]\})$/i.exec(s))) {
    return [{ type: "manaCombo", count: 1, allowed: [...(m[1]! + m[2]!).matchAll(/\{([WUBRGC])\}/gi)].map((x) => x[1]!.toUpperCase()) }];
  }
  // Baxter Building, Cosmic Crucible : « Add four mana in any combination of colors. »
  if ((m = new RegExp(`^add ${NUM} mana in any combination of colors$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "manaCombo", count: amount(m[1]!), allowed: ["W", "U", "B", "R", "G"] }];
  }
  // Goblin Clearcutter : « Add three mana in any combination of {R} and/or {G}. »
  if ((m = new RegExp(`^add ${NUM} mana in any combination of ((?:\\{[WUBRG]\\}(?:,? and/or |, | and/or )?)+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const allowed = [...m[2]!.matchAll(/\{([WUBRG])\}/gi)].map((x) => x[1]!.toUpperCase());
    if (allowed.length > 0) return [{ type: "manaCombo", count: amount(m[1]!), allowed }];
  }
  // Axebane Guardian : « Add X mana in any combination of colors, where X is the number of creatures you control with defender. »
  if ((m = /^add [X~] mana in any combination of colors, where [X~] is (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, -1);
    if (q) return [{ type: "manaCombo", count: q, allowed: ["W", "U", "B", "R", "G"] }];
  }
  // Photon : « add that much mana of any one color » (autant que les blessures infligées, d'une seule couleur).
  if (/^add that much mana of any one color$/i.test(s)) return [{ type: "manaCombo", count: { q: { eventAmount: true } }, allowed: ["W", "U", "B", "R", "G"], sameColor: true }];
  // Food Chain : « Add X mana of any one color, where X is 1 plus the exiled creature's mana value. » (une seule couleur, choisie à la résolution).
  if ((m = /^add [X~] mana of any one color, where [X~] is (.*\bexiled\b.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, -1);
    if (q) return [{ type: "manaCombo", count: q, allowed: ["W", "U", "B", "R", "G"], sameColor: true }];
  }
  // Vivi Ornitier : « Add X mana in any combination of {U} and/or {R}, where X is ~'s power. »
  if ((m = /^add X mana in any combination of ((?:\{[WUBRG]\}(?:,? and\/or |, | and\/or )?)+), where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, -1);
    const allowed = [...m[1]!.matchAll(/\{([WUBRG])\}/gi)].map((x) => x[1]!.toUpperCase());
    if (q && allowed.length > 0) return [{ type: "manaCombo", count: q, allowed }];
  }
  // Coalition Relic : « Add one mana of any color for each charge counter removed this way » (après « remove all … counters from ~ »).
  if (/^add one mana of any color for each (?:\+1\/\+1|-1\/-1|\w+) counters? removed this way$/i.test(s)) return [{ type: "manaCombo", count: { q: { countersRemoved: true } }, allowed: ["W", "U", "B", "R", "G"] }];
  // Blue Mana Battery : « Add {U}, then add an additional {U} for each charge counter removed this way. »
  if ((m = /^add an additional \{([WUBRGC])\} for each (\w+) counters? removed this way$/i.exec(s))) {
    return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: "X" }];
  }
  // Saltcrusted Steppe : « Add X mana in any combination of {G} and/or {W}. » (X : les marqueurs retirés en payant le coût).
  if ((m = /^add X mana in any combination of ((?:\{[WUBRG]\}(?:,? and\/or |, | and\/or )?)+)$/i.exec(s))) {
    const allowed = [...m[1]!.matchAll(/\{([WUBRG])\}/gi)].map((x) => x[1]!.toUpperCase());
    if (allowed.length > 0) return [{ type: "manaCombo", count: "X", allowed }];
  }
  if ((m = /^add \{([WUBRGC])\} for each (.+)$/i.exec(s))) {
    const q = countOf(m[2]!);
    return q ? [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: q }] : null;
  }
  // Metalworker : « Add {C}{C} for each card revealed this way » (le même symbole répété : autant de mana par unité).
  if ((m = /^add ((?:\{([WUBRGC])\}){2,}) for each (.+)$/i.exec(s)) && new Set(m[1]!.match(/[WUBRGC]/gi)).size === 1) {
    const q = countOf(m[3]!);
    const n = (m[1]!.match(/\{/g) ?? []).length;
    return q && typeof q === "object" ? [{ type: "manaPer", mana: m[2]!.toUpperCase(), amount: { ...q, times: (q.times ?? 1) * n } }] : null;
  }
  if ((m = /^add an amount of \{([WUBRGC])\} equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, -1);
    return q ? [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: q }] : null;
  }
  // Haruspex : « {T}, Remove X +1/+1 counters from this creature: Add X mana of any one color » (le X du coût).
  if (/^add X mana of any one color$/i.test(s)) return [{ type: "manaPer", mana: "any", amount: "X" }];
  if ((m = /^add X mana of any one color, where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, -1);
    return q ? [{ type: "manaPer", mana: "any", amount: q }] : null;
  }
  // Voice of Many : « Draw a card for each opponent who controls fewer creatures than you. »
  if (/^draw a card for each opponent who controls fewer creatures than you$/i.test(s)) {
    return [{ type: "draw", who: "you", count: { q: { opponentsFewerCreatures: true } } }];
  }
  // Consuming Tide : « Then you draw a card for each opponent who has more cards in their hand than you. »
  if (/^(?:then )?(?:you )?draw a card for each opponent who has more cards in (?:their )?hand than you\.?$/i.test(s))
    return [{ type: "draw", who: "you", count: { q: { opponentsMoreCards: true } } }];
  // Pioche (impérative) : « Draw cards equal to the greatest toughness among creatures you control. », « Draw a card for each creature you control. »
  // (avec un sujet : « target player draws cards equal to … » passe par effects-subject.ts)
  // Soul's Majesty : « Draw cards equal to the power of target creature you control. » (la cible est choisie à la mise sur la pile, lue à la résolution).
  // Wall of Reverence : « you gain life equal to the power of target creature you control ».
  if ((m = /^(draw cards|you gain life) equal to the (power|toughness) of target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[3]!);
    if (!filter) return null;
    const t = target({ label: permanentLabel(filter), permanent: filter });
    const q: Amount = { q: { stat: m[2]!.toLowerCase() as "power" | "toughness", of: t } };
    return [/^draw/i.test(m[1]!) ? { type: "draw", who: "you", count: q } : { type: "life", who: "you", amount: q }];
  }
  // Recurring Insight : « Draw cards equal to the number of cards in target opponent's hand. »
  if ((m = /^draw cards equal to the number of cards in target (opponent|player)'s hand$/i.exec(s))) {
    const t = target({ label: m[1]!.toLowerCase() === "opponent" ? "adversaire" : "joueur", player: true, ...(m[1]!.toLowerCase() === "opponent" ? { opponent: true } : {}) });
    return [{ type: "draw", who: "you", count: { q: { handOf: t } } }];
  }
  if ((m = /^draw cards equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, lastTarget());
    return q ? [{ type: "draw", who: "you", count: q }] : null;
  }
  if ((m = /^draw a card for each (.+)$/i.exec(s))) {
    const q = countOf(m[1]!);
    return q ? [{ type: "draw", who: "you", count: q }] : null;
  }
  // Jetons : « create that many Treasure tokens », « create a number of 1/1 red Goblin creature tokens equal to ~'s power ».
  if ((m = new RegExp(`^(?:you )?create that many (tapped )?${NAMED} tokens$`, "i").exec(s))) {
    return [{ type: "namedToken", name: named(m[2]!), count: "event", tapped: !!m[1] }];
  }
  if ((m = /^(?:you )?create that many (tapped )?(.+ tokens(?: with .+)?)$/i.exec(s)) && parseToken(m[2]!)) {
    return [{ type: "token", count: "event", token: parseToken(m[2]!)!, tapped: !!m[1] }];
  }
  // Aura Mutation : « Create X 1/1 green Saproling creature tokens, where X is that enchantment's mana value. » (la cible de la phrase d'avant).
  if ((m = /^(?:you )?create X (tapped )?(.+? tokens), where X is (that (?:creature|enchantment|artifact|permanent|land|planeswalker)'s mana value)$/i.exec(s)) && lastTarget() >= 0 && parseToken(m[2]!)) {
    const q = quantityOf(m[3]!, lastTarget());
    return q ? [{ type: "token", count: q, token: parseToken(m[2]!)!, tapped: !!m[1] }] : null;
  }
  // Ferrafor, Young Yew : « equal to the number of counters among creatures target player controls » (tous les genres de marqueurs).
  if ((m = /^(?:you )?create a number of (tapped )?(.+? tokens) equal to the number of counters among creatures (target player|target opponent) controls$/i.exec(s)) && parseToken(m[2]!)) {
    const token = parseToken(m[2]!)!;
    return [{ type: "token", count: { q: { countersAmongOf: target(playerTarget(m[3]!)) } }, token, tapped: !!m[1] }];
  }
  if ((m = /^(?:you )?create a number of (tapped )?(.+? tokens(?: with [a-z, ]+?)?) equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[3]!, lastTarget());
    if (!q) return null;
    const nm = new RegExp(`^${NAMED} tokens$`, "i").exec(m[2]!);
    if (nm) return [{ type: "namedToken", name: named(nm[1]!), count: q, tapped: !!m[1] }];
    const token = parseToken(m[2]!);
    return token ? [{ type: "token", count: q, token, tapped: !!m[1] }] : null;
  }
  if ((m = new RegExp(`^(?:you )?create (?:a|an|one) (tapped )?${NAMED} token for each (.+)$`, "i").exec(s))) {
    const q = countOf(m[3]!);
    return q ? [{ type: "namedToken", name: named(m[2]!), count: q, tapped: !!m[1] }] : null;
  }
  // Multikicker (Wolfbriar Elemental) : « Create a 2/2 green Wolf creature token for each time it was kicked. »
  // Eccentric Pestfinder : « Create a 1/1 … Pest creature token with "When this token dies, …" for each opponent you have. »
  if ((m = /^(?:you )?create (?:a|an|one) (tapped )?(.+? token(?: with "[^"]*")?) for each (.+)$/i.exec(s))) {
    const token = parseToken(m[2]!.replace(/\btoken\b/, "tokens"));
    const q = token ? countOf(m[3]!) : null;
    if (token && q && typeof q === "object" && "q" in q) return [{ type: "token", count: q, token, tapped: !!m[1] }];
  }
  // Blessures : « ~ deals damage equal to its power to target creature », « ~ deals 2 damage to each opponent for each … »
  // Human Torch : « ~ deals that much damage to each other opponent » (« each other opponent » : sauf le joueur de l'événement).
  // Balefire Dragon : « ~ deals that much damage to each creature that player controls. »
  if (/^(?:~|it) deals that much damage to each creature that player controls$/i.test(s)) return [{ type: "damageEventPlayerCreatures", amount: "event" }];
  if (/^~ deals that much damage to each other opponent$/i.test(s)) return [{ type: "damageGroup", permanents: [], players: "otherOpponents", amount: "event" }];
  // Mage Slayer : « it deals damage equal to its power to the player or planeswalker it's attacking » (la créature de l'événement).
  if ((m = /^it deals damage equal to its (power|toughness) to the player or planeswalker it's attacking$/i.exec(s)) && lastTarget() < 0) {
    return [{ type: "damageAttacked", amount: { q: { stat: m[1]!.toLowerCase() as "power" | "toughness", of: "event" } }, fromEvent: true }];
  }
  // Warstorm Surge, Pyrogoyf : « Whenever a creature you control enters, it deals damage equal to its power to any target. » (la créature de l'événement est la source).
  // Lothlórien Blade : « … to target creature defending player controls ».
  if ((m = /^(?:it|that creature) deals damage equal to its (power|toughness) to (any target|target (?:creature|player|opponent|planeswalker)(?: or (?:creature|player|planeswalker))*(?: defending player controls)?|each opponent)$/i.exec(s)) && lastTarget() < 0) {
    const stat = m[1]!.toLowerCase() as "power" | "toughness";
    const amount: Amount = { q: { stat, of: "event" } };
    if (/^each opponent$/i.test(m[2]!)) return [{ type: "damageGroup", permanents: [], players: "opponents", amount }];
    const spec = damageTarget(m[2]!);
    if (!spec) return null;
    return [{ type: "damage", target: target(spec), amount, fromEvent: true }];
  }
  // Craig Boone : « … to up to one target creature unless that creature's controller has ~ deal that much damage to them » : le contrôleur choisit (à la résolution) qui subit les blessures.
  const punisher = /^(~ deals damage equal to .+? to (?:up to one )?target creature) unless that creature's controller has ~ deal that much damage to them$/i.exec(s);
  if (punisher) {
    const inner = parseVariableSentence(punisher[1]!, target, lastTarget);
    const d = inner?.length === 1 && inner[0]!.type === "damage" ? inner[0]! : null;
    return d && d.type === "damage" && typeof d.target === "number" ? [{ ...d, orController: true }] : null;
  }
  if ((m = /^(?:~|he|she) deals damage equal to (.+?) to (.+)$/i.exec(s)) || (m = /^(?:~|he|she) deals damage to (.+?) equal to (.+)$/i.exec(s))) {
    const [qText, who] = /^(?:~|he|she) deals damage equal to/i.test(s) ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    // « This creature deals damage equal to its power » : « its » est la source.
    const selfStat = /^(?:~|he|she) deals damage equal to/i.test(s) ? /^(?:its|his|her) (power|toughness)$/i.exec(qText) : null;
    // Treacherous Terrain : « to each opponent equal to the number of lands that player controls » : décompte propre à chaque adversaire.
    const perPlayer = /^each (?:opponent|player)$/i.test(who) && PER_PLAYER.test(qText) ? perPlayerCount(qText) : null;
    const q = perPlayer ?? (selfStat ? ({ q: { stat: selfStat[1]!.toLowerCase() as "power" | "toughness", of: "self" } } as Amount) : quantityOf(qText, lastTarget()));
    if (!q) return null;
    if (/^each opponent$/i.test(who)) return [{ type: "damageGroup", permanents: [], players: "opponents", amount: q }];
    // Your Inescapable Doom : « to the opponent with the highest life total among your opponents » (à égalité, le contrôleur choisit).
    if (/^the opponent with the (?:most life|highest life total) among your opponents$/i.test(who)) return [{ type: "damageGroup", permanents: [], players: "mostLifeOpponent", amount: q }];
    if (/^each player$/i.test(who) && perPlayer) return [{ type: "damageGroup", permanents: [], players: "all", amount: q }];
    if (/^that creature$/i.test(who) && lastTarget() < 0) return [{ type: "damage", target: "eventCard", amount: q }];
    // Abyssal Hunter : « Tap target creature. This creature deals damage equal to its power to that creature » (la dernière cible).
    if (/^that (?:creature|permanent|planeswalker)$/i.test(who) && lastTarget() >= 0) return [{ type: "damage", target: lastTarget(), amount: q }];
    // Word of Blasting, Kaervek's Purge, Cinder Cloud, Boros Fury-Shield : « to that creature's controller » (le contrôleur de la dernière cible).
    if (/^(?:its|(?:that|the) [A-Za-z-]+'s) controller$/i.test(who) && lastTarget() >= 0) return [{ type: "damageControllerOf", of: lastTarget(), amount: q }];
    // Refuse // Cooperate, Parallectric Feedback : « to target spell's controller equal to that spell's mana value » (le sort ciblé).
    if (/^target spell's controller$/i.test(who) && /^that spell's mana value$/i.test(qText) && lastTarget() < 0) {
      const t = target({ label: "sort", spell: { types: [], notTypes: [] } });
      return [{ type: "damageControllerOf", of: t, amount: { q: { manaValueOf: t } } }];
    }
    if (/^that (?:player|opponent)$/i.test(who) && lastTarget() < 0) return [{ type: "damage", target: "event", amount: q }];
    // Creature Bond : « When enchanted creature dies, this Aura deals damage equal to that creature's toughness to the creature's controller » (le contrôleur de la créature de l'événement).
    if (/^(?:its|(?:that|the) (?:creature|permanent|artifact|land|planeswalker)'s) controller$/i.test(who) && lastTarget() < 0 && /\b(?:its|that creature's|the creature's) (?:power|toughness)$|^(?:its|that creature's|the creature's) mana value$/i.test(qText)) return [{ type: "damage", target: "event", amount: q }];
    // Jack of Hearts : « he deals damage equal to his power to each creature » ; Bloodfire Infusion : « to each creature » (une quantité fixée, groupe de permanents).
    const groupe = /^each (?:other )?(?:creature|creature and each (?:opponent|player)|player)/i.test(who) && !perPlayer && lastTarget() < 0 ? parseDamageGroup(who.replace(/^each /i, "")) : null;
    if (groupe) return [{ type: "damageGroup", amount: q, permanents: groupe.permanents, ...(groupe.players ? { players: groupe.players } : {}), ...(groupe.other ? { other: true } : {}) }];
    const spec = damageTarget(who);
    if (!spec) return null;
    const t = target(spec);
    // « … to target player equal to the number of cards in that player's hand » : la main de la cible (Sudden Impact).
    // Chaotic Backlash : « to target player equal to twice the number of … permanents they control » : chez la cible.
    if (typeof q === "object" && "q" in q && "playerCount" in q.q && spec.player) return [{ type: "damage", target: t, amount: { ...q, q: { playerCount: { ...q.q.playerCount, of: t } } } }];
    return [{ type: "damage", target: t, amount: typeof q === "object" && "q" in q && "eventHand" in q.q && spec.player ? { q: { handOf: t } } : q }];
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to (.+?) for each (.+)$`, "i").exec(s))) {
    const n = amount(m[1]!);
    const q = countOf(m[3]!);
    if (typeof n !== "number" || !q || typeof q !== "object") return null;
    const per: Amount = { ...q, times: n };
    if (/^each opponent$/i.test(m[2]!)) return [{ type: "damageGroup", permanents: [], players: "opponents", amount: per }];
    const spec = damageTarget(m[2]!);
    return spec ? [{ type: "damage", target: target(spec), amount: per }] : null;
  }
  return null;
}

/**
 * « card exiled this way », « creature card exiled from their hand this way », « creatures destroyed this way », « card discarded this way »,
 * « creature card milled this way », « permanents sacrificed this way », « creatures that died this way » : les cartes déplacées par
 * l'effet précédent. `null` si ce n'est pas une de ces tournures.
 */
export function thisWayOf(text: string): ThisWay | null {
  // Vohar : « an instant or sorcery card » : l'un ou l'autre type suffit (`anyTypes`).
  // Canoptek Scarab Swarm : « artifact or land card exiled this way ».
  const either = /^((?:instant|sorcery|creature|planeswalker|artifact|enchantment|land) or (?:instant|sorcery|creature|planeswalker|artifact|enchantment|land) )(?=cards? )/i.exec(text.trim());
  if (either) {
    const rest = thisWayOf(text.trim().slice(either[0].length));
    if (!rest) return null;
    return { ...rest, anyTypes: either[1]!.trim().split(" or ").map((x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()) };
  }
  // Grist, the Hunger Tide : « If an Insect card was milled this way » : un sous-type (lu dans la ligne de type, comme un type).
  const sub = /^([A-Z][a-z]+) (cards? .+)$/.exec(text.trim());
  if (sub && !/^(?:Non\w+|Creature|Artifact|Enchantment|Land|Planeswalker|Instant|Sorcery|Legendary|Token|Cards?)$/.test(sub[1]!)) {
    const rest = thisWayOf(sub[2]!);
    return rest ? { ...rest, types: [...(rest.types ?? []), sub[1]!] } : null;
  }
  // Devouring Greed : « each Spirit sacrificed this way » ; Kaima : « each creature goaded this way ».
  const sousType = /^([A-Z][a-z]+?)s? sacrificed this way$/.exec(text.trim());
  if (sousType && !/^(?:Creature|Artifact|Enchantment|Land|Permanent|Planeswalker|Token)$/.test(sousType[1]!)) return { from: "battlefield", to: "graveyard", types: [sousType[1]!] };
  if (/^creatures? goaded this way$/i.test(text.trim())) return { provoque: true, types: ["Creature"] };
  // Kaya's Wrath : « creatures you controlled that were destroyed this way » ; Ceaseless Conflict : « nontoken creature you controlled that was destroyed this way ».
  const controlled = /^(nontoken )?(\w+) you controlled that (?:was|were) (destroyed|exiled|sacrificed) this way$/i.exec(text.trim());
  if (controlled) {
    const rest = thisWayOf(`${controlled[2]!} ${controlled[3]!} this way`);
    return rest ? { ...rest, ...(rest.to === "exile" ? { from: "battlefield" as const } : {}), controlled: true, ...(controlled[1] ? { nontoken: true } : {}) } : null;
  }
  // Swift Silence : « each spell countered this way » ; Wanderwine Farewell : « each permanent returned to its owner's hand this way » ;
  // Coerced Confession : « creature card put into their graveyard this way » ; Volcanic Eruption : « Mountains put into a graveyard this way » ;
  // Rise of the Deathbringer : « cards drawn this way » ; Builder's Bane : « artifacts you controlled that were put into a graveyard this way ».
  const net = text.trim().replace(/\bput into their graveyard this way$/i, "put into a graveyard this way").replace(/\breturned to (?:its owner's hand|their owners' hands) this way$/i, "returned this way");
  if (/^spells? countered this way$/i.test(net)) return { from: "stack" };
  if (/^cards? drawn this way$/i.test(net)) return { from: "library", to: "hand" };
  // Demonlord Belzenlok : « for each card put into your hand this way » (toutes les répétitions de « repeat this process »).
  if (/^cards? put into your hand this way$/i.test(net)) return { to: "hand", cumul: true };
  const lieu = /^([A-Z][a-z]+?)s? put into a graveyard this way$/.exec(net);
  if (lieu && !/^(?:Card|Creature|Artifact|Enchantment|Land|Permanent)$/.test(lieu[1]!)) return { from: "battlefield", to: "graveyard", types: [lieu[1]!] };
  // Sink into Takenuma, Barrel Down Sokenzan : « each Swamp returned this way », « the number of Mountains returned this way » (un sous-type de terrain de base).
  const bounced = /^([A-Z][a-z]+) returned this way$/.exec(net);
  if (bounced && !/^(?:Card|Creature|Artifact|Enchantment|Land|Permanent|Cards|Creatures|Artifacts|Enchantments|Lands|Permanents)$/.test(bounced[1]!)) {
    return { from: "battlefield", to: "hand", types: [bounced[1]! === "Plains" ? "Plains" : bounced[1]!.replace(/s$/, "")] };
  }
  const siens = /^(\w+) you controlled that (?:was|were) put into a graveyard this way$/i.exec(net);
  if (siens) {
    const rest = thisWayOf(`${siens[1]!} put into a graveyard this way`);
    return rest ? { ...rest, from: "battlefield", controlled: true } : null;
  }
  if (net !== text.trim()) return thisWayOf(net);
  const m = /^((?:(?:non)?(?:creature|artifact|enchantment|land|planeswalker|instant|sorcery|legendary|token|white|blue|black|red|green) )*)(cards?|creatures?|permanents?|lands?|artifacts?|enchantments?)(?: that)? (exiled|destroyed|sacrificed|discarded|milled|died|returned|revealed|put into (?:a|your) graveyard)(?: from (?:their|your|its owner's|his or her) (hand|graveyard|library))? this way$/i.exec(text.trim());
  if (!m) return null;
  const types: string[] = [];
  const notTypes: string[] = [];
  const colors: string[] = [];
  const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  for (const w of m[1]!.trim().toLowerCase().split(/\s+/).filter(Boolean)) {
    // Culmination of Studies : « for each blue card exiled this way » : la couleur de la carte (un seul adjectif de couleur).
    if (COULEURS[w]) colors.push(COULEURS[w]!);
    else (w.startsWith("non") ? notTypes : types).push(w.replace(/^non/, ""));
  }
  if (colors.length > 1) return null;
  const noun = m[2]!.toLowerCase().replace(/s$/, "");
  if (noun !== "card" && noun !== "permanent") types.push(noun);
  const verb = m[3]!.toLowerCase();
  const zone = m[4]?.toLowerCase() as ThisWay["from"] | undefined;
  const way: ThisWay =
    verb === "revealed" ? { revealed: true }
    : verb === "exiled" ? { to: "exile", ...(zone ? { from: zone } : {}) }
    : verb === "discarded" ? { from: "hand", discarded: true } // 701.9 : même envoyée ailleurs qu'au cimetière.
    : verb === "milled" ? { from: "library", to: "graveyard" }
    : verb === "returned" ? { from: "battlefield", to: "hand" } // Arid Archway : « returned this way » (renvoyé du champ de bataille dans la main).
    : /^put into (?:a|your) graveyard$/.test(verb) ? { to: "graveyard" } // Dread Summons : d'où qu'elle vienne.
    : verb === "destroyed" ? { from: "battlefield", destroyed: true } // 701.8 : même envoyé ailleurs qu'au cimetière.
    : { from: "battlefield", to: "graveyard" };
  // « the number of cards revealed this way » sans type : lu ailleurs (`revealedCount`, Seers, Madcap Experiment) ; avec type (« nonland card revealed this way »), le journal des cartes révélées.
  if (verb === "revealed" && types.length === 0 && notTypes.length === 0) return null;
  if (verb === "died" && !types.includes("creature")) types.push("creature");
  return { ...way, ...(colors.length ? { colors } : {}), ...(types.length ? { types: types.map((x) => x.charAt(0).toUpperCase() + x.slice(1)) } : {}), ...(notTypes.length ? { notTypes: notTypes.map((x) => x.charAt(0).toUpperCase() + x.slice(1)) } : {}) };
}

setThresholdQuantityParser((text) => quantityOf(text, -1));
