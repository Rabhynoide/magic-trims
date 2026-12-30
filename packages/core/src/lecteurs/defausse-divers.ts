/**
 * Défausse, piles, mise hors phase, destructions par valeur de mana
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « discard … », « if you do, draw that many », deux piles, rotation, mise hors phase, cascade, suspension, révélation répétée.
 * Effets produits : `discardPlayers`, `discardChoose`, `manaBonus`, `twoPiles`, `rotateControl`, `chooseKeepExileOthers`, `counterTweak`, `damageSharedType`, `phaseOut`, `phaseOutAll`, `destroyAll`, `nextSpellCascade`, `exileChosenOwn`, `token`, `exileAll`, `playersTurnShield`, `castFromHandFree`, `removeTimeSuspended`, `exileAllButBottom`, `revealTopSort`, `revealTopLoseLifeRepeat`, `lifeUnlessSacrificeOrDiscard`.
 */
import { amount, escapeRe, parsePermanentFilter, playerTarget } from "../effects-filters.js";
import type { Amount, Effect, PermanentFilter } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { countOf } from "../effects-variable.js";
import { parseChezJoueur } from "../statics-decomptes.js";
import { NUMBER_WORDS, NUM } from "../text.js";
import type { Lecture } from "./contexte.js";
import { RE_CHOISIR_GAUCHE_OU_DROITE } from "../motifs-phrases.js";

/** Défausse, piles, mise hors phase, destructions par valeur de mana : « discard … », « if you do, draw that many », deux piles, rotation, mise hors phase, cascade, suspension, révélation répétée. */
/** « Otherwise, [you may] put it / that card … » ou « Otherwise, draw a card » après « Reveal the top card of your library. If it's a … card, … ». */
const RE_SINON_DESSUS = /^otherwise, (?:(you may )?put (?:it|that card) (onto the battlefield|into your hand|into your graveyard|back on top of your library|on the bottom of your library)|(draw a card))\.?$/i;

export function lireDefausseDivers(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Malfegor : « Each opponent sacrifices a creature of their choice for each card discarded this way. » : autant de permanents que de cartes déplacées par l'effet précédent.
  if ((m = /^(each opponent|each player) sacrifices an? (.+?)(?: of (?:their|his or her) choice)? for each (.+? this way)$/i.exec(s)) && result.effects.length > 0) {
    const filter = parsePermanentFilter(m[2]!);
    const count = countOf(m[3]!);
    if (filter && count && typeof count === "object" && "q" in count && "thisWay" in count.q) {
      result.effects.push({ type: "sacrificeNombre", who: /opponent/i.test(m[1]!) ? "opponents" : "all", filter, count });
      return true;
    }
  }
  // Path of the Pyromancer : « Discard all the cards in your hand. … then draw that many cards plus one. » : le nombre de cartes défaussées, plus un.
  if ((m = /^(?:then )?draw that many cards plus (one|two|three)$/i.exec(s)) && result.effects.some((e) => e.type === "discardHand")) {
    result.effects.push({ type: "draw", who: "you", count: { q: { thisWay: { from: "hand", discarded: true } }, plus: { one: 1, two: 2, three: 3 }[m[1]!.toLowerCase() as "one"] } });
    return true;
  }
  // Artist's Talent : « You may discard a card. If you do, draw a card. » (la pioche n'a lieu que si une carte a été défaussée).
  if ((m = /^if you do, (?:you )?draw (a|one|two|three) cards?$/i.exec(s)) && result.effects.at(-1)?.type === "discardChoose") {
    (result.effects.at(-1) as { thenDraw?: number }).thenDraw = { a: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
    return true;
  }
  // Hanabi Blast, Kindle the Carnage : « Discard a card at random. » (le lanceur défausse, au hasard, sans choix).
  if ((m = /^(?:then )?discard (a|one|two|three|four) cards? at random$/i.exec(s))) {
    result.effects.push({ type: "discardPlayers", who: "you", count: { a: 1, one: 1, two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]!, random: true });
    return true;
  }
  // Vengeful Possession, Pursue the Past : « You may discard a card. If you do, draw two cards. » (sorts : le choix de défausser porte sur l'effet).
  // Fable of the Mirror-Breaker : « You may discard up to two cards. If you do, draw that many cards. » (autant de cartes que défaussées).
  if ((m = /^you may discard up to (one|two|three|four) cards?$/i.exec(s))) {
    result.effects.push({ type: "discardChoose", count: { one: 1, two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]!, optional: true });
    return true;
  }
  if (/^if you do, draw that many cards$/i.test(s) && result.effects.at(-1)?.type === "discardChoose") {
    (result.effects.at(-1) as { thenDrawThatMany?: boolean }).thenDrawThatMany = true;
    return true;
  }
  // Illuminate History, Last Rites : « Discard any number of cards, then draw that many cards. » (autant de cartes défaussées que le joueur veut).
  if (/^discard any number of cards$/i.test(s)) {
    const draws = /^(?:then )?draw that many cards\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    result.effects.push({ type: "discardChoose", count: 99, optional: true, anyNumber: true, ...(draws ? { thenDrawThatMany: true } : {}) });
    if (draws) followUps.push(/^(?:then )?draw that many cards\.?$/i);
    return true;
  }
  // Mind Maggots, Indominus Rex : « Discard any number of creature cards. » (seules les cartes de ce type peuvent être choisies).
  if ((m = /^discard any number of (artifact|creature|land|enchantment|instant|sorcery|planeswalker|nonland) cards$/i.exec(s))) {
    result.effects.push({ type: "discardChoose", count: 99, optional: true, anyNumber: true, onlyType: m[1]!.toLowerCase() });
    return true;
  }
  // Jaya Ballard : « Discard up to three cards, then draw that many cards. » (autant de cartes que défaussées, jusqu'à N).
  if ((m = /^discard up to (one|two|three|four) cards?$/i.exec(s))) {
    const draws = /^(?:then )?draw that many cards\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    result.effects.push({ type: "discardChoose", count: { one: 1, two: 2, three: 3, four: 4 }[m[1]!.toLowerCase()]!, optional: true, ...(draws ? { thenDrawThatMany: true } : {}) });
    if (draws) followUps.push(/^(?:then )?draw that many cards\.?$/i);
    return true;
  }
  if ((m = /^(?:then )?you may discard (a|one|two|three) cards?$/i.exec(s))) {
    result.effects.push({ type: "discardChoose", count: { a: 1, one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!, optional: true });
    return true;
  }
  if ((m = /^until end of turn, whenever a player taps an? (Plains|Island|Swamp|Mountain|Forest) for mana, that player adds an additional \{([WUBRG])\}$/i.exec(s))) {
    result.effects.push({ type: "manaBonus", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), mana: m[2]!.toUpperCase() });
    return true;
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
      return true;
    }
  }
  // Karn, Scion of Urza +1 : « Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a silver counter on it. »
  if ((m = new RegExp(`^reveal the top ${NUM} cards of your library$`, "i").exec(s)) && amount(m[1]!) !== null) {
    const next = sentences[sentences.indexOf(sentence) + 1] ?? "";
    const last = sentences[sentences.indexOf(sentence) + 2] ?? "";
    const k = /^put that card into your hand and exile the other with an? (\w+) counter on it\.?$/i.exec(last);
    if (/^an opponent chooses one of them\.?$/i.test(next) && k) {
      result.effects.push({ type: "revealOpponentPicks", count: amount(m[1]!)!, counter: k[1]!.toLowerCase() });
      followUps.push(/^an opponent chooses one of them$/i, /^put that card into your hand and exile the other with an? \w+ counter on it$/i);
      return true;
    }
  }
  // Karn, Scion of Urza −1 : « Put a card you own with a silver counter on it from exile into your hand. »
  if ((m = /^put a card you own with an? (\w+) counter on it from exile into your hand$/i.exec(s))) {
    result.effects.push({ type: "exileCounterToHand", counter: m[1]!.toLowerCase() });
    return true;
  }
  // Aminatou, the Fateshifter −6 : « Choose left or right. Each player gains control of all nonland permanents other than ~ controlled by the next player in the chosen direction. »
  if (RE_CHOISIR_GAUCHE_OU_DROITE.test(s)) {
    const next = (sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, "");
    const rot = /^each player gains control of all (.+?)( other than ~)? controlled by the next player in the chosen direction$/i.exec(next);
    const filter = rot ? parsePermanentFilter(rot[1]!) : null;
    if (rot && filter) {
      result.effects.push({ type: "rotateControl", filter, ...(rot[2] ? { exceptSelf: true } : {}) });
      followUps.push(new RegExp(`^${escapeRe(next)}$`, "i"));
      return true;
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
    return true;
  }
  // Clockspinning : un marqueur choisi sur un permanent ou une carte suspendue, retiré ou doublé d'un autre.
  if (/^choose a counter on target permanent or suspended card$/i.test(s) && /^remove that counter from that permanent or card or put another of those counters on it\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "counterTweak", target: target({ label: "permanent ou carte suspendue", permanent: { types: [], notTypes: [] }, suspended: true }) });
    followUps.push(/^remove that counter from that permanent or card or put another of those counters on it$/i);
    return true;
  }
  // Killer : « ~ deals 3 damage to target creature and each other creature that shares a creature type with it ».
  if ((m = /^~ deals (\w+) damage to target creature and each other creature that shares a creature type with it$/i.exec(s)) && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "damageSharedType", target: target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }), amount: amount(m[1]!) });
    return true;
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
        return true;
      }
    }
    // Out of Time : « untap all creatures, then those creatures phase out until this enchantment leaves the battlefield. Put a time counter on
    // this enchantment for each creature that phased out this way. »
    if (/^(?:then )?those creatures phase out until ~ leaves the battlefield$/i.test(s) && last?.type === "untapAll") {
      result.effects.push({ type: "phaseOutAll", filter: last.filter, until: "leaves" });
      return true;
    }
    if ((m = /^put an? (\w+) counter on ~ for each creature that phased out this way$/i.exec(s)) && last?.type === "phaseOutAll") {
      last.countersPerPhased = m[1]!.toLowerCase();
      return true;
    }
  }
  // The Moment : « Destroy each nonland permanent with mana value less than or equal to the number of time counters on ~. »
  if ((m = /^destroy (?:each|all) (.+?) with mana value less than or equal to the number of (\w+) counters on ~$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!.replace(/s$/i, ""));
    if (filter) {
      result.effects.push({ type: "destroyAll", filter, maxMvCounters: m[2]!.toLowerCase() });
      return true;
    }
  }
  // Steel Hellkite : « Destroy each nonland permanent with mana value X whose controller was dealt combat damage by this creature this turn. »
  if ((m = /^destroy (?:each|all) (.+?) with mana value x(?: whose controller was dealt (combat )?damage by ~ this turn)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!.replace(/s$/i, ""));
    if (filter) {
      result.effects.push({ type: "destroyAll", filter, manaValueX: true, ...(/whose controller/i.test(s) ? { controllerDamagedBySelf: m[2] ? "combat" as const : "any" as const } : {}) });
      return true;
    }
  }
  // TARDIS : « the next spell you cast this turn has cascade and you may planeswalk » ; sans partie de Planechase, on ne change pas de
  // plan (701.31a) : cette partie ne fait rien.
  if (/^the next spell you cast this turn has cascade(?: and you may planeswalk)?$/i.test(s)) {
    result.effects.push({ type: "nextSpellCascade" });
    return true;
  }
  // Saheeli, the Gifted : « The next spell you cast this turn has affinity for artifacts. » (702.41a).
  if (/^the next spell you cast this turn has affinity for artifacts$/i.test(s)) {
    result.effects.push({ type: "nextSpellGrant", grant: "Affinity for artifacts" });
    return true;
  }
  // Path of the Pyromancer : « Discard all the cards in your hand. Add {R} for each card discarded this way, … » (les autres suites sont lues ailleurs).
  if (/^discard all the cards in your hand$/i.test(s) && /^add \{[WUBRGC]\} for each card discarded this way/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "discardHand", who: "you" });
    return true;
  }
  // Archway of Innovation, Mistrise Village : « the next spell you cast this turn has improvise / can't be countered ».
  if ((m = /^the next spell you cast this turn (has improvise|can't be countered)$/i.exec(s))) {
    result.effects.push({ type: "nextSpellGrant", grant: /improvise/i.test(m[1]!) ? "Improvise" : "Can't be countered" });
    return true;
  }
  // Idris (Empreinte) : « Exile another artifact you control until ~ leaves the battlefield » : le permanent est choisi à la résolution.
  if ((m = /^exile (an?|another) (.+? you control)( until ~ leaves the battlefield)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter && filter.controller === "you") {
      result.effects.push({ type: "exileChosenOwn", filter, ...(/another/i.test(m[1]!) ? { another: true } : {}), ...(m[3] ? { untilLeaves: true } : {}) });
      return true;
    }
  }
  // Abdel Adrian, Gorion's Ward : « Exile any number of other nonland permanents you control until ~ leaves the battlefield. » ; « up to two other … ».
  if ((m = /^exile (any number of|up to (\w+)) (other )?(.+? you (?:own and )?control)( until (?:~|it) leaves the battlefield)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[4]!.replace(/^(\w+)s\b/i, "$1"));
    const n = m[2] ? (amount(m[2]) as number) : "any";
    if (filter && filter.controller === "you" && (n === "any" || typeof n === "number")) {
      result.effects.push({ type: "exileChosenOwn", filter, upTo: n, ...(m[3] ? { another: true } : {}), ...(m[5] ? { untilLeaves: true } : {}) });
      return true;
    }
  }
  // Adipose Offspring : « … instead create X of those tokens, where X is the sacrificed creature's toughness » (le jeton de la phrase d'avant).
  if ((m = /^create (\w+) of those tokens(?:, where x is (.+))?$/i.exec(s))) {
    const last = [...result.effects].reverse().find((e) => e.type === "token") as Extract<Effect, { type: "token" }> | undefined;
    const count = m[2] ? (parseSpellEffects(`Create X 1/1 white Spirit creature tokens, where X is ${m[2]}.`, cardName).effects[0] as Extract<Effect, { type: "token" }> | undefined)?.count : amount(m[1]!);
    if (last && count !== undefined && (typeof count !== "number" || !Number.isNaN(count)) && (m[2] ? /^x$/i.test(m[1]!) : true)) {
      result.effects.push({ ...last, count } as Effect);
      if (typeof last.ifCastAlt === "object") delete result.effects.at(-1)!.ifCastAlt;
      return true;
    }
  }
  // Everything Comes to Dust : « Exile all creatures except those that share a creature type with a creature that convoked ~, all artifacts, and all enchantments. »
  if ((m = /^exile all creatures except those that share a creature type with a creature that convoked ~((?:, all [a-z]+)*,? and all [a-z]+)?$/i.exec(s))) {
    const also = m[1] ? [...m[1].matchAll(/all ([a-z]+)/gi)].map((x) => parsePermanentFilter(x[1]!.replace(/s$/i, ""))) : [];
    if (also.every((f) => !!f)) {
      result.effects.push({ type: "exileAll", filter: { types: ["creature"], notTypes: [] }, exceptConvokedTypes: true, ...(also.length > 0 ? { also: also as PermanentFilter[] } : {}) });
      return true;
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
      return true;
    }
  }
  // The Face of Boe : « You may cast a spell with suspend from your hand. If you do, pay its suspend cost rather than its mana cost. »
  if (/^you may cast a spell with suspend from your hand$/i.test(s) && /^if you do, pay its suspend cost rather than its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "castFromHandFree", suspendCost: true });
    followUps.push(/^if you do, pay its suspend cost rather than its mana cost$/i);
    return true;
  }
  // Amy Pond : « choose a suspended card you own and remove that many time counters from it ».
  if ((m = /^choose a suspended card you own and remove (that many|\w+) time counters? from it$/i.exec(s))) {
    const a: Amount = /that many/i.test(m[1]!) ? "event" : amount(m[1]!);
    if (a === "event" || typeof a === "number") {
      result.effects.push({ type: "removeTimeSuspended", amount: a });
      return true;
    }
  }
  // Liliana of the Veil −6 : « Separate all permanents target player controls into two piles. That player sacrifices all permanents in the pile of their choice. »
  if ((m = /^separate all permanents (target player|target opponent) controls into two piles$/i.exec(s)) &&
    /^that (?:player|opponent) sacrifices all permanents in the pile of their choice\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "separatePermanentsSacrifice", target: target(playerTarget(m[1]!)) });
    followUps.push(/^that (?:player|opponent) sacrifices all permanents in the pile of their choice$/i);
    return true;
  }
  // Nicol Bolas, the Arisen : « Exile all but the bottom card of target player's library. »
  if ((m = /^exile all but the bottom card of (target player|target opponent)'s library$/i.exec(s))) {
    result.effects.push({ type: "exileAllButBottom", target: target(playerTarget(m[1]!)) });
    return true;
  }
  // Nissa, Sage Animist : « Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put it into your hand. »
  if (/^reveal the top card of your library$/i.test(s)) {
    const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
    const after = sentences[sentences.indexOf(sentence) + 2]?.trim() ?? "";
    const zoneOf = (z: string): "battlefield" | "hand" | "graveyard" | "libraryTop" | "libraryBottom" => (/battlefield/i.test(z) ? "battlefield" : /hand/i.test(z) ? "hand" : /graveyard/i.test(z) ? "graveyard" : /bottom/i.test(z) ? "libraryBottom" : "libraryTop");
    // Coiling Oracle : « If it's a land card, put it onto the battlefield. Otherwise, put that card into your hand. » ; Thrasios : « … tapped. Otherwise, draw a card. » ;
    // Aid from the Cowl : « If it's a permanent card, you may put it onto the battlefield. Otherwise, you may put it on the bottom of your library. » (refusée : elle reste dessus).
    const mm = /^if it's an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent|nonland) card, (you may )?put it (onto the battlefield|into your hand|into your graveyard)( tapped)?\.?$/i.exec(next);
    const mo = RE_SINON_DESSUS.exec(after);
    if (mm && mo) {
      result.effects.push({ type: "revealTopSort", types: [mm[1]!.toLowerCase()], match: zoneOf(mm[3]!) as "battlefield" | "hand" | "graveyard", otherwise: mo[3] ? "draw" : zoneOf(mo[2]!), ...(mm[2] ? { mayMatch: "stay" as const } : {}), ...(mm[4] ? { tapped: true as const } : {}), ...(mo[1] ? { mayOtherwise: true as const } : {}) });
      followUps.push(new RegExp(`^${escapeRe(next.replace(/\.$/, ""))}$`, "i"), new RegExp(`^${escapeRe(after.replace(/\.$/, ""))}$`, "i"));
      return true;
    }
    // Matter Reshaper : « You may put that card onto the battlefield if it's a permanent card with mana value 3 or less. Otherwise, put that card into your hand. »
    // (une carte qui convient mais que le joueur garde va aussi dans sa main).
    const mr = /^you may put that card onto the battlefield if it's an? (land|creature|artifact|enchantment|permanent|nonland) card(?: with mana value (\d+) or less)?\.?$/i.exec(next);
    if (mr && mo && !mo[1]) {
      result.effects.push({ type: "revealTopSort", types: [mr[1]!.toLowerCase()], match: "battlefield", otherwise: mo[3] ? "draw" : zoneOf(mo[2]!), mayMatch: "otherwise", ...(mr[2] ? { maxMv: parseInt(mr[2], 10) } : {}) });
      followUps.push(new RegExp(`^${escapeRe(next.replace(/\.$/, ""))}$`, "i"), new RegExp(`^${escapeRe(after.replace(/\.$/, ""))}$`, "i"));
      return true;
    }
  }
  // Isolated Watchtower : « you may reveal the top card of your library. If a basic land card is revealed this way, put it onto the battlefield tapped. »
  if (/^you may reveal the top card of your library$/i.test(s)) {
    // B'Elanna Torres, Scrapper : « Surveil 2, then you may reveal the top card of your library. If an artifact card is revealed this way, draw a card.
    // If you don't draw a card this way, put two +1/+1 counters on ~. »
    const idx = sentences.indexOf(sentence);
    const md = /^if an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent|nonland) card is revealed this way, draw a card\.?$/i.exec(sentences[idx + 1]?.trim() ?? "");
    const mk = /^if you don't draw a card this way, put (a|an|one|two|three|\d+) \+1\/\+1 counters? on (?:~|[^.]+)\.?$/i.exec(sentences[idx + 2]?.trim() ?? "");
    if (md && mk) {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
      result.effects.push({ type: "revealTopDrawOrCounters", types: [md[1]!.toLowerCase()], counters: words[mk[1]!.toLowerCase()] ?? Number(mk[1]) });
      followUps.push(/^if an? [a-z]+ card is revealed this way, draw a card$/i, /^if you don't draw a card this way, put .+ counters? on .+$/i);
      return true;
    }
    const mw = /^if an? (basic )?(land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent|nonland) card is revealed this way, put it (onto the battlefield|into your hand)( tapped)?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "");
    if (mw) {
      result.effects.push({ type: "revealTopSort", types: [mw[2]!.toLowerCase()], match: /battlefield/i.test(mw[3]!) ? "battlefield" : "hand", otherwise: "libraryTop", mayReveal: true, ...(mw[1] ? { basic: true as const } : {}), ...(mw[4] ? { tapped: true as const } : {}) });
      followUps.push(/^if an? (?:basic )?[a-z]+ card is revealed this way, put it (?:onto the battlefield|into your hand)(?: tapped)?$/i);
      return true;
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
    return true;
  }
  // Dark Confidant : la même passe, une seule fois.
  if (/^reveal the top card of your library and put that card into your hand$/i.test(s) && /^you lose life equal to its mana value\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "revealTopToHandLoseLife" });
    followUps.push(/^you lose life equal to its mana value$/i);
    return true;
  }
  // Augury Adept : « Reveal the top card of your library and put that card into your hand. You gain life equal to its mana value. » ;
  // Yuriko : « … Each opponent loses life equal to that card's mana value. » ; Twilight Prophet : « … where X is that card's mana value. »
  // La phrase suivante se lit comme d'habitude, la valeur de mana étant celle de la carte révélée (`revealedDrawnMv`).
  if (/^reveal the top card of your library and put (?:that card|it) into your hand$/i.test(s)) {
    const next = sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "";
    const rewritten = next.replace(/\b(?:its|that card's) mana value\b/gi, "the revealed top card's mana value");
    const r = rewritten !== next ? parseSpellEffects(rewritten, cardName) : undefined;
    if (r && r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 && r.effects.length <= 2) {
      result.effects.push({ type: "revealTopToHand" }, ...r.effects);
      followUps.push(new RegExp(`^${escapeRe(next.replace(/\.$/, ""))}$`, "i"));
      return true;
    }
  }
  // Braids, Arisen Nightmare : « Each opponent may sacrifice a permanent of their choice that shares a card type with it. For each opponent who doesn't, that player loses 2 life and you draw a card. »
  if (/^each opponent may sacrifice a permanent of their choice that shares a card type with it$/i.test(s) && (m = /^for each opponent who doesn't, that player loses (\d+) life and you draw (a|one|two|\d+) cards?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? ""))) {
    result.effects.push({ type: "sacrificeSharedOpponents", life: parseInt(m[1]!, 10), draw: /^an?$|^one$/i.test(m[2]!) ? 1 : (NUMBER_WORDS[m[2]!.toLowerCase()] ?? parseInt(m[2]!, 10)) });
    followUps.push(/^for each opponent who doesn't, that player loses \d+ life and you draw (?:a|one|two|\d+) cards?$/i);
    return true;
  }
  // Torment of Hailfire : « Repeat the following process X times. »
  if (/^repeat the following process X times$/i.test(s) && /^each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    c.repeatProcessX = true;
    return true;
  }
  // Rottenmouth Viper : « for each blight counter on it, each opponent loses 4 life unless that player sacrifices … or discards a card ».
  if ((m = /^(?:then )?for each ([a-z]+) counter on (?:~|it), each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card$/i.exec(s))) {
    result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[2]!, 10), repeatX: false, repeatCounters: m[1]!.toLowerCase() });
    return true;
  }
  // Starseer Mentor : « Target opponent loses 3 life unless they sacrifice a nonland permanent of their choice or discard a card. »
  if ((m = /^(target opponent) loses (\d+) life unless they sacrifice a nonland permanent of their choice or discard a card$/i.exec(s))) {
    result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[2]!, 10), repeatX: false, target: target(playerTarget(m[1]!)) });
    return true;
  }
  // Tomb Blade : « that player loses life equal to the number of creatures they control unless they sacrifice a creature of their choice ».
  if ((m = /^that player loses life equal to (.+?) unless they sacrifice (an? [^,]+?) of their choice$/i.exec(s))) {
    const lifeCount = parseChezJoueur(m[1]!);
    const sacrifice = parsePermanentFilter(m[2]!.replace(/^an? /i, ""));
    if (lifeCount && sacrifice) {
      result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: 0, repeatX: false, event: true, lifeCount, sacrifice });
      return true;
    }
  }
  if ((m = /^each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card$/i.exec(s))) {
    result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[1]!, 10), repeatX: c.repeatProcessX });
    c.repeatProcessX = false;
    return true;
  }
  // Polygraph Orb : « each opponent loses 3 life unless they discard a card or sacrifice a creature ».
  if ((m = /^each (player|opponent) loses (\d+) life unless (?:they|that player) (?:discards? a card or sacrifices? an? (.+?)|sacrifices? an? (.+?) or discards? a card)(?: of their choice)?$/i.exec(s))) {
    const sacrifice = parsePermanentFilter((m[3] ?? m[4]!).replace(/ of their choice$/i, ""));
    if (sacrifice) {
      result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[2]!, 10), repeatX: false, sacrifice, orDiscard: true, ...(m[1]!.toLowerCase() === "player" ? { each: true as const } : {}) });
      return true;
    }
  }
  // Veils of Fear, Sandfall Cell : « each player loses 2 life unless they discard a card / sacrifice a creature, artifact, or land of their choice ».
  if ((m = /^each (player|opponent) loses (\d+) life unless (?:they|that player) discards? a card$/i.exec(s))) {
    result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[2]!, 10), repeatX: false, discardOnly: true, ...(m[1]!.toLowerCase() === "player" ? { each: true as const } : {}) });
    return true;
  }
  if ((m = /^each (player|opponent) loses (\d+) life unless (?:they|that player) sacrifices? an? (.+?)(?: of their choice)?$/i.exec(s))) {
    const sacrifice = parsePermanentFilter(m[3]!);
    if (sacrifice) {
      result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[2]!, 10), repeatX: false, sacrifice, ...(m[1]!.toLowerCase() === "player" ? { each: true as const } : {}) });
      return true;
    }
  }
  // Oubliette : « discard a card and sacrifice a creature, an artifact, and a land » : une seule instruction, tout a lieu ensemble.
  if ((m = /^(discard a card and )?sacrifice (an? \w+), (an? \w+), and (an? \w+)$/i.exec(s))) {
    const filtres = [m[2]!, m[3]!, m[4]!].map((x) => parsePermanentFilter(x.replace(/^an? /i, "")));
    if (filtres.every((f) => !!f)) {
      result.effects.push({ type: "sacrificeEnsemble", filtres: filtres as PermanentFilter[], ...(m[1] ? { defausse: true as const } : {}) });
      return true;
    }
  }
  return false;
}
