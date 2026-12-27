/**
 * Normalisation du sujet joueur : « you », « target player », « each opponent », « each player », « that player »…
 * sont lus une seule fois (`Who`), puis combinés avec le verbe de la phrase (piocher, gagner / perdre des PV,
 * défausser, meuler, mélanger, sacrifier, créer des jetons, marqueurs de joueur) et sa quantité (« four », « X »,
 * « equal to … », « for each … », « where X is … »). Un effet n'a donc plus besoin d'un motif par sujet.
 * Deux verbes liés par « and » partagent le sujet (« each player draws two cards and loses 2 life »).
 *
 * Cette lecture générale n'est essayée qu'en dernier (après tous les motifs particuliers) : elle ne change donc
 * jamais la lecture d'une phrase déjà comprise, elle comble seulement les combinaisons sujet × effet qui manquaient.
 */
import { NUM, amount, neg, parsePermanentFilter, playerTarget } from "./effects-filters.js";
import { NAMED_TOKEN_RE, parseToken } from "./effects-helpers.js";
import { countOf, negate, quantityOf, thisWayOf } from "./effects-variable.js";
import { parseChezJoueur } from "./statics-decomptes.js";
import { lisibleAvantEffets } from "./effects-quantities.js";
import { parseGraveyardPick } from "./effects-graveyard.js";
import type { Amount, Effect, TargetSpec, Who } from "./effects-types.js";

/** Le jeton se lit en entier : « with flying », « with trample and "…" » (mots-clés simples et capacités entre guillemets, rien d'autre). */
function plainToken(text: string): boolean {
  const token = parseToken(text);
  if (!token) return false;
  return token.keywords.every((k) => /^(?:flying|first strike|double strike|deathtouch|haste|hexproof|indestructible|lifelink|menace|reach|trample|vigilance|defender|flash)$/i.test(k));
}

/** Les sujets joueur reconnus. */
const SUBJECT = "(you|the opponent with the most life among your opponents|any number of target (?:players|opponents) each|each opponent who has \\w+ or more (?:poison|rad|experience) counters|each opponent|each other player|your opponents|each player|all players|players|target player|target opponent|that player|the defending player|defending player|the attacking player|attacking player|enchanted player|its controller|its owner|they)";

/** Une quantité qui dépend de chaque joueur (« for each creature they control ») ne se lit pas avec un décompte du lanceur. */
export const PER_PLAYER = /\b(?:they|their|that (?:player|opponent)|attacking them|its controller|he|she)\b/i;

/**
 * Quantité propre à chaque joueur touché : « creature they control », « cards in their hand », « creature card in their graveyard »
 * (après « the number of » ou « for each »). Évaluée séparément pour chaque joueur à la résolution (`Amount.perPlayer`).
 */
export function perPlayerCount(text: string): Amount | null {
  const simple = perPlayerSimple(text);
  if (simple) return simple;
  // Archfiend of Despair : « the life that player lost this turn » ; Price of Progress : « twice the number of nonbasic lands that player controls ».
  // Deadly Tempest : « the number of creatures they controlled that were destroyed this way ».
  const way = /\b(?:they|that player) controlled that\b/i.test(text) ? thisWayOf(text.trim().replace(/^the number of /i, "").replace(/\b(?:they|that player) controlled\b/i, "you controlled")) : null;
  if (way) return { perPlayer: { thisWay: way } };
  const count = parseChezJoueur(text);
  return count ? { perPlayer: { count } } : null;
}

function perPlayerSimple(text: string): Amount | null {
  const t = text.trim().replace(/^the number of /i, "");
  let m: RegExpExecArray | null;
  if ((m = /^(.+?) (?:they|that player) controls?$/i.exec(t)) && !/\b(?:you|opponents?|attacking|blocking)\b|\bthat\b/i.test(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!);
    return filter && !filter.controller ? { perPlayer: { permanents: filter } } : null;
  }
  if ((m = /^(?:(.+?) )?cards? in (?:their|that player's) (hand|graveyard|library)$/i.exec(t))) {
    const zone = m[2]!.toLowerCase() as "hand" | "graveyard" | "library";
    if (!m[1]) return { perPlayer: { cards: zone } };
    const types = m[1]!.toLowerCase().replace(/^(?:a |an )/, "").split(/,? (?:or|and\/or) |, /).map((w) => w.replace(/s$/, ""));
    return types.every((w) => /^(?:creature|land|artifact|enchantment|instant|sorcery|planeswalker|battle|nonland|noncreature)$/.test(w)) ? { perPlayer: { cards: zone, types } } : null;
  }
  return null;
}

/** « each player » → `"all"`… ; la cible (« target player ») n'est créée qu'au moment de l'appel (elle modifie la liste des cibles). */
function resolveSubject(word: string, target: (spec: TargetSpec) => number, lastTarget: () => number, lastPlayer: () => number): Who | null {
  // Ixhel, Scion of Atraxa (Corrupted) : « each opponent who has three or more poison counters » (compté à la résolution).
  const counted = /^each opponent who has (\w+) or more (poison|rad|experience) counters$/i.exec(word);
  if (counted) {
    const n = amount(counted[1]!);
    return typeof n === "number" && Number.isInteger(n) ? { opponentsWith: { counter: counted[2]!.toLowerCase(), atLeast: n } } : null;
  }
  // Will of the Abzan : « Any number of target opponents each sacrifice … » (115.1 : de zéro à tous ces joueurs, choisis en lançant le sort).
  const many = /^any number of target (players|opponents) each$/i.exec(word);
  if (many) return { targetsFrom: target({ label: many[1]!.toLowerCase() === "opponents" ? "adversaire" : "joueur", player: true, ...(many[1]!.toLowerCase() === "opponents" ? { opponent: true } : {}), anyNumber: true, distinct: true }) };
  switch (word.toLowerCase()) {
    case "you":
      return "you";
    // The Mighty Will Fall : l'adversaire au plus de points de vie (à égalité, le contrôleur choisit, une fois par résolution).
    case "the opponent with the most life among your opponents":
      return "mostLifeOpponent";
    case "each opponent":
    case "each other player":
    case "your opponents":
      return "opponents";
    case "each player":
    case "all players":
    case "players":
      return "all";
    case "that player":
    case "they":
      // Après « target player … » : le joueur ciblé ; sinon le joueur de l'événement (déclencheur).
      return lastPlayer() >= 0 ? { target: lastPlayer() } : "event";
    case "defending player":
    case "the defending player":
      return "defending";
    case "enchanted player":
      return "enchanted";
    // MacCready, Lamplight Mayor : « Whenever a creature … attacks you, its controller … » : le contrôleur d'une créature attaquante est le joueur attaquant (506.2).
    case "attacking player":
    case "the attacking player":
      return "attacking";
    // Yes Man, Personal Securitron : « When ~ leaves the battlefield, its owner creates … » : le propriétaire de la source (sans cible précédente).
    case "its owner":
      return lastTarget() >= 0 ? null : "owner";
    case "its controller":
      return lastTarget() >= 0 ? { controllerOf: lastTarget() } : null;
    default:
      // « target player » / « target opponent »
      return { target: target(playerTarget(word)) };
  }
}

/** Le verbe et sa quantité, pour un sujet déjà lu (`who` n'est appelé qu'une fois la phrase reconnue). */
function parseVerb(rest: string, who: () => Who, lastTarget: () => number, subject: string): Effect[] | null {
  let m: RegExpExecArray | null;
  // Un décompte « they control / in their hand » est propre à chaque joueur touché (`perPlayer`) ; les autres restent ceux du lanceur.
  // « You gain life equal to the number of cards in that player's hand » (Search Warrant) : le pronom désigne un autre joueur que « you »
  // (la main du joueur de l'événement, reliée ensuite au joueur ciblé par `bindThatPlayer`), jamais un décompte propre à « you ».
  const q = (text: string): Amount | null => (PER_PLAYER.test(text) ? (/^you$/i.test(subject) ? quantityOf(text, -1) : perPlayerCount(text)) : quantityOf(text, lastTarget()));
  const each = (text: string): Amount | null => (PER_PLAYER.test(text) ? perPlayerCount(text) : countOf(text));
  // Silence, Ranger-Captain of Eos, Orim's Chant : « can't cast (noncreature) spells this turn » (601.3).
  if ((m = /^can't cast (creature |noncreature )?spells this turn$/i.exec(rest))) {
    const seul = m[1]?.trim().toLowerCase();
    return [{ type: "banWho", who: who(), whats: seul === "creature" ? ["creatureSpells"] : seul ? ["noncreatureSpells"] : ["creatureSpells", "noncreatureSpells"] }];
  }
  // Piocher (121) : « draws four cards », « draws cards equal to … », « draws X cards, where X is … », « draws a card for each … ».
  if ((m = new RegExp(`^draws? ${NUM} cards?$`, "i").exec(rest))) return [{ type: "draw", who: who(), count: amount(m[1]!) }];
  // Cut a Deal : « Each opponent draws a card, then you draw a card for each opponent who drew a card this way ».
  if (/^draws? a card for each opponent who drew a card this way$/i.test(rest)) return [{ type: "draw", who: who(), count: "drew" }];
  // Tataru Taru : « target opponent may draw a card » : c'est ce joueur qui décide (608.2d). Pour « you may », la facultativité est portée par la capacité.
  if (!/^you$/i.test(subject) && (m = new RegExp(`^may draw ${NUM} cards?$`, "i").exec(rest))) return [{ type: "draw", who: who(), count: amount(m[1]!), optional: true }];
  // Arcane Denial : « may draw up to two cards » (le joueur choisit combien, de 0 à N).
  if ((m = new RegExp(`^(?:may )?draws? up to ${NUM} cards?$`, "i").exec(rest)) && typeof amount(m[1]!) === "number") return [{ type: "drawUpTo", who: who(), max: amount(m[1]!) as number }];
  if ((m = /^draws? cards equal to (.+)$/i.exec(rest)) && q(m[1]!)) return [{ type: "draw", who: who(), count: q(m[1]!)! }];
  if ((m = /^draws? X cards?, where X is (.+)$/i.exec(rest)) && q(m[1]!)) return [{ type: "draw", who: who(), count: q(m[1]!)! }];
  if ((m = /^draws? a card for each (.+)$/i.exec(rest)) && each(m[1]!)) return [{ type: "draw", who: who(), count: each(m[1]!)! }];
  // Gagner / perdre des points de vie (119) : « gains 3 life », « loses X life », « gains life equal to … », « loses 2 life for each … ».
  if ((m = new RegExp(`^(gains?|loses?) ${NUM} life$`, "i").exec(rest))) {
    const n: Amount = amount(m[2]!);
    return [{ type: "life", who: who(), amount: /^lose/i.test(m[1]!) ? neg(n) : n }];
  }
  // Dire Fleet Ravager : « each player loses a third of their life, rounded up » (propre à chaque joueur, 107.1a).
  if ((m = /^loses? (half|a third|a quarter|a tenth)(?: of)? (?:their|your) life, rounded (up|down)$/i.exec(rest))) {
    // Infernal Contract, Quietus Spike : « loses half their life, rounded up » (sans « of »).
    const n = { half: 2, "a third": 3, "a quarter": 4, "a tenth": 10 }[m[1]!.toLowerCase() as "half"]!;
    return [{ type: "life", who: who(), amount: { perPlayer: { lifeFraction: n, ...(/down/i.test(m[2]!) ? { down: true } : {}) }, negative: true } }];
  }
  if ((m = /^(gains?|loses?) life equal to (.+)$/i.exec(rest)) && q(m[2]!)) {
    const amt = /^lose/i.test(m[1]!) ? negate(q(m[2]!)!) : q(m[2]!)!;
    return amt ? [{ type: "life", who: who(), amount: amt }] : null;
  }
  if ((m = /^(gains?|loses?) X life, where X is (.+)$/i.exec(rest)) && q(m[2]!)) {
    const amt = /^lose/i.test(m[1]!) ? negate(q(m[2]!)!) : q(m[2]!)!;
    return amt ? [{ type: "life", who: who(), amount: amt }] : null;
  }
  if ((m = new RegExp(`^(gains?|loses?) ${NUM} life for each (.+)$`, "i").exec(rest))) {
    const n = amount(m[2]!);
    const c = each(m[3]!);
    if (typeof n === "number" && c && typeof c === "object") return [{ type: "life", who: who(), amount: { ...c, times: n, ...(/^lose/i.test(m[1]!) ? { negative: true } : {}) } }];
    return null;
  }
  // Défausser (701.9) : « discards a card », « discards two cards at random » (nombre fixe), « discards their hand ».
  if ((m = new RegExp(`^discards? ${NUM} cards?( at random)?$`, "i").exec(rest)) && typeof amount(m[1]!) === "number") {
    return [{ type: "discardPlayers", who: who(), count: amount(m[1]!) as number, ...(m[2] ? { random: true } : {}) }];
  }
  // Lord Xander, the Collector : « discards half the cards in their hand, rounded down ».
  if ((m = /^discards? half the cards in (?:their|your) hand, rounded (up|down)$/i.exec(rest))) return [{ type: "discardPlayers", who: who(), count: 0, moitie: m[1]!.toLowerCase() as "up" | "down" }];
  // Mind Shatter : « discards X cards at random » ; Mind Sludge : « discards a card for each Swamp you control » ; Tormented Thoughts : « a number of cards equal to … ».
  if ((m = /^discards? (?:X cards?(?:, where X is (.+))?|(a) card for each (.+)|(?:a number of )?cards equal to (.+?))$/i.exec(rest.replace(/ at random(?=$|, where)/i, ""))) && !PER_PLAYER.test(m[0])) {
    const n: Amount | null = m[3] ? countOf(m[3]) : (m[1] ?? m[4]) ? quantityOf((m[1] ?? m[4])!, lastTarget()) : "X";
    // Sink into Takenuma : « discards a card for each Swamp returned this way » (renvoyés dans la main par l'effet d'avant, 608.2c).
    if (n !== null && (lisibleAvantEffets(n) || (typeof n === "object" && "q" in n && "thisWay" in n.q && n.q.thisWay.to === "hand"))) return [{ type: "discardPlayers", who: who(), count: 1, countAmount: n, ...(/ at random(?=$|, where)/i.test(rest) ? { random: true } : {}) }];
  }
  // Exiler de sa main (Karn Liberated +4 : « Target player exiles a card from their hand. »), ou un permanent au choix (Nicol Bolas, Dragon-God +1 :
  // « Each opponent exiles a card from their hand or a permanent they control. ») : le joueur choisit, ce n'est pas une défausse.
  if ((m = new RegExp(`^exiles? ${NUM} cards? from (?:their|your) hand( or a permanent (?:they|you) control)?$`, "i").exec(rest)) && typeof amount(m[1]!) === "number") {
    return [{ type: "discardPlayers", who: who(), count: amount(m[1]!) as number, exile: true, ...(m[2] ? { orPermanent: true } : {}) }];
  }
  if (/^discards? (?:(?:their|your) hand|all the cards in (?:their|your) hand)$/i.test(rest)) return [{ type: "discardHand", who: who() }];
  // Meuler (701.17) : « mills three cards », « mills cards equal to … », « mills X cards, where X is … ».
  if ((m = new RegExp(`^mills? ${NUM} cards?$`, "i").exec(rest))) return [{ type: "mill", who: who(), count: amount(m[1]!) }];
  // The Master of Keys : « mill twice X cards ».
  // Kitsune's Technique : « Target opponent mills half their library, rounded up. » (107.1a ; lu à la résolution).
  if ((m = /^mills? half (?:their|your) library, rounded (up|down)$/i.exec(rest))) {
    const w = who();
    if (typeof w === "object" && "target" in w) return [{ type: "mill", who: w, count: { q: { libraryOf: w.target }, half: m[1]!.toLowerCase() as "up" | "down" } }];
    // Terisian Mindbreaker : « defending player mills half their library » ; Maddening Cacophony : « each opponent … » (chacun la sienne).
    return [{ type: "mill", who: w, count: 0, moitie: m[1]!.toLowerCase() as "up" | "down" }];
  }
  if (/^mills? twice X cards$/i.test(rest)) return [{ type: "mill", who: who(), count: { q: { xPaid: true }, times: 2 } }];
  if ((m = /^mills? cards equal to (.+)$/i.exec(rest)) && q(m[1]!)) return [{ type: "mill", who: who(), count: q(m[1]!)! }];
  if ((m = /^mills? X cards?, where X is (.+)$/i.exec(rest)) && q(m[1]!)) return [{ type: "mill", who: who(), count: q(m[1]!)! }];
  // Exiler le dessus de sa bibliothèque (406.3) : « each opponent … exiles the top card of their library face down » (Ixhel, Scion of Atraxa).
  if ((m = new RegExp(`^exiles? the top (?:card|${NUM} cards) of (?:their|your) library( face down)?$`, "i").exec(rest))) {
    const n = m[1] ? amount(m[1]) : 1;
    if (typeof n === "number") return [{ type: "exileTop", who: who(), count: n, ...(m[2] ? { faceDown: true } : {}) }];
  }
  // Jeleva, Nephalia's Scourge : « each player exiles the top X cards of their library, where X is the amount of mana spent to cast ~ ».
  if ((m = /^exiles? the top X cards of (?:their|your) library, where X is (.+)$/i.exec(rest)) && q(m[1]!)) return [{ type: "exileTop", who: who(), count: q(m[1]!)! }];
  // Mélanger (701.20) : « shuffles ».
  if (/^shuffles?$/i.test(rest)) return [{ type: "shuffle", who: who() }];
  // Énergie (122.1b) : « you get {E}{E} », « that player gets {E} », « you get that many {E} ».
  if ((m = /^gets? ((?:\{E\})+)\s*$/i.exec(rest))) return [{ type: "playerCounters", who: who(), kind: "energy", count: m[1]!.length / 3 }];
  if (/^gets? that many \{E\}\s*$/i.test(rest)) return [{ type: "playerCounters", who: who(), kind: "energy", count: "event" }];
  // Aethertide Whale : « you get six {E} ».
  if ((m = new RegExp(`^gets? ${NUM} \\{E\\}\\s*$`, "i").exec(rest)) && typeof amount(m[1]!) === "number") return [{ type: "playerCounters", who: who(), kind: "energy", count: amount(m[1]!) }];
  // Marqueurs de joueur : « gets a poison counter' (poison, 104.3d), « gets two rad counters » (radiation).
  if ((m = new RegExp(`^gets? ${NUM} (poison|rad|experience) counters?$`, "i").exec(rest)) && typeof amount(m[1]!) === "number") {
    // Expérience (122.1) : « you get an experience counter » (Meren, Azlask, Katara).
    return m[2]!.toLowerCase() === "poison" ? [{ type: "poison", who: who(), count: amount(m[1]!) as number }] : [{ type: "playerCounters", who: who(), kind: m[2]!.toLowerCase(), count: amount(m[1]!) }];
  }
  // Jetons nommés (111.10) : « creates a Treasure token », « create two tapped Food tokens ».
  if ((m = new RegExp(`^creates? ${NUM} (tapped )?(${NAMED_TOKEN_RE}) tokens?$`, "i").exec(rest))) {
    const name = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
    return [{ type: "namedToken", name, count: amount(m[1]!), tapped: !!m[2], who: who() }];
  }
  // Autres jetons : « creates a 1/1 white Soldier creature token ».
  // Najeela : « creates a 1/1 … token that's tapped and attacking » : son contrôleur choisit le joueur attaqué (508.4).
  if ((m = new RegExp(`^creates? ${NUM} ([^".]+? tokens?(?: with [^".]+?)?) that(?:'s| are) tapped and attacking$`, "i").exec(rest)) && !/ (?:that|for each|equal)\b/i.test(m[2]!) && plainToken(m[2]!)) {
    return [{ type: "token", count: amount(m[1]!), token: parseToken(m[2]!)!, tapped: true, attacking: true, who: who() }];
  }
  if ((m = new RegExp(`^creates? ${NUM} (tapped )?(.+? tokens?(?: named [A-Z][\\w' -]*)?(?: with .+)?)$`, "i").exec(rest)) && !/ (?:that|for each|equal)\b/i.test(m[3]!.replace(/"[^"]*"/g, "")) && plainToken(m[3]!)) {
    return [{ type: "token", count: amount(m[1]!), token: parseToken(m[3]!)!, tapped: !!m[2], who: who() }];
  }
  // Jetons en nombre propre à chaque joueur (Waiting in the Weeds) : « creates a 1/1 green Cat creature token for each untapped Forest they control ».
  if ((m = new RegExp(`^creates? ${NUM} (tapped )?(.+? tokens?(?: (?:with|named) [^"]+?)?) for each (.+)$`, "i").exec(rest)) && PER_PLAYER.test(m[4]!) && !/ (?:that|equal)\b|"| with [^"]*\bfor each\b/i.test(m[3]!) && parseToken(m[3]!) && typeof amount(m[1]!) === "number") {
    const c = perPlayerCount(m[4]!);
    if (c && typeof c === "object") return [{ type: "token", count: { ...c, times: amount(m[1]!) as number }, token: parseToken(m[3]!)!, tapped: !!m[2], who: who() }];
  }
  // Relic of Progenitus : « Target player exiles a card from their graveyard » ; Obscura Confluence : « Target player returns a creature card from their graveyard
  // to their hand » (le joueur choisit la carte, 608.2d ; aucune cible).
  if ((m = /^(exiles?|returns?) an? (?:(.+?) )?card from their graveyard( to their hand)?$/i.exec(rest)) && !/^you$/i.test(subject) && /^exile/i.test(m[1]!) === !m[3]) {
    const types = m[2] ? m[2].toLowerCase().split(/ or /) : [];
    if (types.every((t) => /^(?:non)?(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker|permanent|battle)$/.test(t))) return [{ type: "playerGraveyardChoose", who: who(), types, to: m[3] ? "hand" : "exile" }];
  }
  // Chaque joueur choisit des cartes de son cimetière et les remet : « each player returns two land cards from their graveyard to the battlefield », « each other player may return a creature card … » (608.2d).
  if (!/^you$/i.test(subject)) {
    const picked = parseGraveyardPick(rest, who);
    if (picked) return picked;
  }
  // Mudhole-like : « Target player exiles their graveyard » / « exiles all cards from their graveyard » (toute la zone, sans choix).
  if (!/^you$/i.test(subject) && /^exiles? (?:their graveyard|all cards from their graveyard)$/i.test(rest)) return [{ type: "exileGraveyard", who: who() }];
  // Legate Lanius (Décimer) : « sacrifices a tenth of the creatures they control of their choice, rounded up » (nombre propre à chaque joueur).
  if ((m = /^sacrifices? (?:a|one) (half|third|quarter|tenth) of the (.+?) they control(?: of their choice)?, rounded up$/i.exec(rest)) && /^(?:each player|each opponent|target player|target opponent|that player)$/i.test(subject)) {
    const filter = parsePermanentFilter(m[2]!.replace(/s$/i, ""));
    const fraction = { half: 2, third: 3, quarter: 4, tenth: 10 }[m[1]!.toLowerCase() as "half"]!;
    if (filter) return [{ type: "sacrificeMany", who: who(), count: 1, fraction, filter: { ...filter, controller: "you" } }];
  }
  // Curse of the Cabal : « Target player sacrifices half the permanents they control of their choice, rounded down. » (107.1a : arrondi indiqué).
  if ((m = /^sacrifices? half (?:of )?the (.+?) they control(?: of their choice)?, rounded (up|down)$/i.exec(rest)) && /^(?:each player|each opponent|target player|target opponent|that player)$/i.test(subject)) {
    const filter = parsePermanentFilter(m[1]!.replace(/s$/i, ""));
    if (filter) return [{ type: "sacrificeMany", who: who(), count: 1, fraction: 2, ...(/down/i.test(m[2]!) ? { roundDown: true } : {}), filter: { ...filter, controller: "you" } }];
  }
  // Ravenous Rotbelly : « each opponent sacrifices that many creatures of their choice » (autant que de Zombies sacrifiés, `eventAmount` de la capacité réflexe).
  if ((m = /^sacrifices? that many (.+?)(?: of their choice)?$/i.exec(rest)) && /^(?:each player|all players|each opponent|your opponents|each other player|that player|defending player|target player|target opponent|any number of target (?:players|opponents) each)$/i.test(subject)) {
    const filter = parsePermanentFilter(m[1]!.replace(/^creatures$/i, "creature"));
    if (filter) return [{ type: "sacrificeMany", who: who(), count: 0, countEvent: true, filter: { ...filter, controller: "you" } }];
  }
  // Crackling Doom : « Each opponent sacrifices a creature with the greatest power among creatures that player controls. »
  if (/^sacrifices? a creature (?:with the greatest power among creatures (?:that player|they) controls?|they control with the greatest power)$/i.test(rest) && /^(?:each player|all players|each opponent|your opponents|each other player|that player|defending player|target player|target opponent|any number of target (?:players|opponents) each)$/i.test(subject)) {
    return [{ type: "sacrificeMany", who: who(), count: 1, filter: { ...parsePermanentFilter("creature")!, controller: "you" }, greatestPower: true }];
  }
  // Flare of Malice : « Each opponent sacrifices a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control. »
  if ((m = /^sacrifices? an? (.+?) with the greatest mana value among (.+?) (?:that player|they) controls?$/i.exec(rest)) && /^(?:each player|all players|each opponent|your opponents|each other player|that player|defending player|target player|target opponent)$/i.test(subject)) {
    const filter = parsePermanentFilter(m[1]!);
    const among = parsePermanentFilter(m[2]!.replace(/^creatures$/i, "creature").replace(/^(creatures|planeswalkers|artifacts|enchantments|lands) and /i, (_, a: string) => `${a.replace(/s$/, "")} or `).replace(/ and (creatures|planeswalkers|artifacts|enchantments|lands)$/i, (_, a: string) => ` or ${a.replace(/s$/, "")}`));
    if (filter && among) return [{ type: "sacrificeMany", who: who(), count: 1, filter: { ...filter, controller: "you" }, greatestMv: { ...among, controller: "you" } }];
  }
  // Sacrifier (701.21) : chaque joueur concerné choisit ses permanents, dans l'ordre du tour (pas de cible : voir sacrificeOrder).
  if ((m = new RegExp(`^sacrifices? ${NUM} (.+?)(?: of their choice)?$`, "i").exec(rest)) && /^(?:each player|all players|each opponent|your opponents|each other player|that player|defending player|target player|target opponent|any number of target (?:players|opponents) each)$/i.test(subject)) {
    const filter = parsePermanentFilter(m[2]!.replace(/^creatures$/i, "creature"));
    const count = amount(m[1]!);
    if (filter && typeof count === "number") return [{ type: "sacrificeMany", who: who(), count, filter: { ...filter, controller: "you" } }];
    if (filter && count === "X") return [{ type: "sacrificeMany", who: who(), count: 0, countX: true, filter: { ...filter, controller: "you" } }];
  }
  return null;
}

/** Lit « <sujet> <verbe> … » : « each player draws four cards » → un effet `draw` pour `who: "all"`. `null` si la phrase n'est pas de cette forme. */
export function parsePlayerSentence(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number, lastPlayer: () => number = () => -1): Effect[] | null {
  // Rapid Hybridization : « That creature's controller creates … » se lit comme « Its controller creates … » (le contrôleur de la cible précédente).
  // Burning Sands : « Whenever a creature dies, that creature's controller sacrifices a land » : sans cible précédente, c'est le joueur de l'événement.
  s = s.replace(/^that (?:creature|permanent|artifact|land|planeswalker)'s controller /i, lastTarget() < 0 ? "That player " : "Its controller ");
  // Bloodroot Apothecary, Benevolent Offering : « You and target opponent each create a Treasure token » : deux phrases, une par joueur (verbe accordé).
  const both = /^you and (target opponent|target player|that player|that opponent) each (create|draw|gain|lose|discard|mill) (.+)$/i.exec(s);
  if (both) {
    const verbs = `${both[2]!.toLowerCase()}s`;
    const mine = parsePlayerSentence(`You ${both[2]!.toLowerCase()} ${both[3]!}`, target, lastTarget, lastPlayer);
    const theirs = mine && parsePlayerSentence(`${both[1]!.charAt(0).toUpperCase()}${both[1]!.slice(1)} ${verbs} ${both[3]!}`, target, lastTarget, lastPlayer);
    return mine && theirs ? [...mine, ...theirs] : null;
  }
  const split = new RegExp(`^${SUBJECT} (.+)$`, "i").exec(s);
  if (!split) return null;
  const subject = split[1]!;
  const rest = split[2]!;
  // « each opponent who has … counters » : seulement pour les effets qui comptent leurs joueurs à la résolution (`whoOf`).
  const counted = /^(?:each opponent who has |the opponent with the most life among)/i.test(subject);
  // « its controller » sans cible précédente : on ne devine pas (la phrase reste « non reconnue »).
  if (/^its controller$/i.test(subject) && lastTarget() < 0) return null;
  // Deux passes : la première (à blanc) vérifie que toute la phrase se lit, sans créer de cible ; la seconde produit les effets.
  const run = (tgt: (spec: TargetSpec) => number, last: () => number): Effect[] | null => {
    let cached: Who | null | undefined;
    const who = () => (cached ??= resolveSubject(subject, tgt, last, lastPlayer))!;
    const single = parseVerb(rest, who, last, subject);
    if (single) return single;
    // Une liste de verbes : « sacrifices a creature or planeswalker of their choice, discards a card, and loses 3 life » (Archon of Cruelty).
    const list = rest.split(/, (?:and |then )?/i);
    if (list.length >= 3 && /, (?:and|then) [^,]+$/i.test(rest)) {
      const all = list.map((part) => parseVerb(part, who, last, subject));
      if (all.every((e) => e)) return all.flatMap((e) => e!);
    }
    // Deux verbes : « draws two cards and loses 2 life », « loses 2 life and you gain 2 life » (le second sujet peut changer).
    const parts = rest.split(/ and /i);
    for (let i = 1; i < parts.length; i++) {
      const left = parts.slice(0, i).join(" and ");
      const right = parts.slice(i).join(" and ");
      // Twilight Prophet : « Each opponent loses X life and you gain X life, where X is … » : le X de la fin vaut pour les deux verbes (découpage de `effects-clauses.ts`).
      if (/\bX\b/.test(left) && /,? where X is /i.test(right) && new RegExp(`^${SUBJECT} (.+)$`, "i").test(right)) continue;
      const first = parseVerb(left, who, last, subject);
      if (!first) continue;
      const own = new RegExp(`^${SUBJECT} (.+)$`, "i").exec(right);
      const second = own ? parsePlayerSentenceWith(right, tgt, last, lastPlayer) : parseVerb(right, who, last, subject);
      if (second) return [...first, ...second];
    }
    // Deux verbes séparés par une virgule : « you gain 7 life, draw seven cards » (Ugin, the Spirit Dragon −10).
    const comma = rest.split(/, (?=[a-z])/i);
    if (comma.length === 2) {
      const first = parseVerb(comma[0]!, who, last, subject);
      const second = first ? parseVerb(comma[1]!, who, last, subject) : null;
      if (first && second) return [...first, ...second];
    }
    return null;
  };
  const dry = run(() => 0, lastTarget);
  if (!dry || (counted && !dry.every((e) => COUNTED_SUBJECT_EFFECTS.has(e.type)))) return null;
  return run(target, lastTarget);
}

/** Même lecture, pour la seconde moitié d'une phrase double (« … and you gain 2 life »), sans repasser par la vérification à blanc. */
function parsePlayerSentenceWith(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number, lastPlayer: () => number): Effect[] | null {
  const split = new RegExp(`^${SUBJECT} (.+)$`, "i").exec(s);
  if (!split) return null;
  return parseVerb(split[2]!, () => resolveSubject(split[1]!, target, lastTarget, lastPlayer)!, lastTarget, split[1]!);
}

/** Effets dont les joueurs sont lus par `whoOf` à la résolution : seuls à accepter le sujet « each opponent who has N or more … counters ». */
const COUNTED_SUBJECT_EFFECTS = new Set(["draw", "life", "mill", "exileTop", "poison", "playerCounters"]);

const PLAYER_EFFECTS = new Set(["draw", "life", "discardPlayers", "discardHand", "mill", "shuffle", "namedToken", "token", "sacrificeMany", "poison", "playerCounters"]);

/**
 * « …, then draws seven cards » : après « Each player discards their hand », la suite reprend le sujet de l'effet précédent
 * (le verbe est à la troisième personne : « draws », « discards », « loses »…).
 */
export function parseElidedVerb(s: string, previous: Effect | undefined, lastTarget: () => number): Effect[] | null {
  if (!previous || !PLAYER_EFFECTS.has(previous.type)) return null;
  const who = (previous as { who?: Who }).who;
  if (!who || who === "you") return null;
  if (!/^(?:draws|discards|gains|loses|mills|shuffles|creates|sacrifices|gets|returns|puts|exiles) /i.test(s) && !/^shuffles$/i.test(s)) return null;
  return parseVerb(s, () => who, lastTarget, "each player");
}
