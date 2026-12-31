/**
 * Recherche dans la bibliothèque et mélange
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « search your library for … », tuteurs de terrains de base, « then shuffle », jouer la carte exilée, manifestations et retours d'événement.
 * Effets produits : `discardHandDraw`, `search`, `shuffle`, `playExiledThisTurn`, `playExiledFree`, `putExiledLand`, `castExiledPerType`, `turnFaceUpChoose`, `revealFaceDown`, `skipNextUntap`, `noActivationsTurn`, `returnEventCard`, `landToken`, `selfToLibrary`, `searchEachBasic`, `coinFlipDamage`, `life`.
 */
import { manaOptionsDetailed } from "../mana.js";
import { amount, CARD_TYPE_LIST, cardTypeList, COLORS, parsePermanentFilter, playerTarget } from "../effects-filters.js";
import type { Effect, PermanentFilter, Who } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { isCreatureSubtype } from "../statics.js";
import type { Lecture } from "./contexte.js";
import { CANT_ACTIVATE, CANT_ATTACK, CANT_BLOCK, NUMBER_WORDS, NUM } from "../text.js";

/** Recherche dans la bibliothèque et mélange : « search your library for … », tuteurs de terrains de base, « then shuffle », jouer la carte exilée, manifestations et retours d'événement. */
export function lireRecherche(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Jace, the Mind Sculptor −12 : « Exile all cards from target player's library, then that player shuffles their hand into their library. »
  if ((m = /^exile all cards from target (player|opponent)'s library$/i.exec(s)) &&
    /^(?:then )?that (?:player|opponent) shuffles their hand into their library\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "exileLibraryShuffleHand", who: { target: target(playerTarget(m[1]!)) } });
    followUps.push(/^(?:then )?that (?:player|opponent) shuffles their hand into their library$/i);
    return true;
  }
  // Shadow of Doubt : « Players can't search libraries this turn. »
  if (/^players can't search libraries this turn$/i.test(s)) {
    result.effects.push({ type: "noSearchTurn" });
    return true;
  }
  // Nicol Bolas, Dragon-God −8 : « Each opponent who doesn't control a legendary creature or planeswalker loses the game. »
  if ((m = /^each opponent who doesn't control an? (.+) loses the game$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "opponentsLoseUnlessControl", filter: parsePermanentFilter(m[1]!)! });
    return true;
  }
  // Ugin, the Ineffable +1 : « Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature token. When that token leaves the
  // battlefield, put the exiled card into your hand. » : la carte exilée est liée au jeton (`linkExiledCard`).
  if (/^exile the top card of your library face down and look at it$/i.test(s)) {
    result.effects.push({ type: "exileTop", who: "you", count: 1, faceDown: true });
    return true;
  }
  if (/^when that token leaves the battlefield, put the exiled card into your hand$/i.test(s) && result.effects.at(-1)?.type === "token" && result.effects.at(-2)?.type === "exileTop") {
    const token = (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token;
    token.linkExiledCard = true;
    token.abilities = [...(token.abilities ?? []), "When ~ leaves the battlefield, put the exiled card into your hand."];
    return true;
  }
  // Karn Liberated −14 : « Restart the game, leaving in exile all non-Aura permanent cards exiled with ~. Then put those cards onto the battlefield under your control. »
  if (/^restart the game, leaving in exile all non-aura permanent cards exiled with (?:~|[a-z][\w'-]*)$/i.test(s)) {
    const putNext = /^then put those cards onto the battlefield under your control\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    result.effects.push({ type: "restartGame", putOnBattlefield: putNext });
    if (putNext) followUps.push(/^then put those cards onto the battlefield under your control$/i);
    return true;
  }
  // Raphael's Technique, Sail into the West : « Each player may discard their hand and draw seven cards. » (chacun choisit).
  if ((m = new RegExp(`^each player may discard their hand and draw ${NUM} cards$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "discardHandDraw", who: "all", minus: 0, optional: true, pioche: amount(m[1]!) as number });
    return true;
  }
  // Dark Deal : « Each player discards all the cards in their hand, then draws that many cards minus one. »
  // Sycorax Commander : « That opponent discards all the cards in their hand, then draws that many cards minus one » (choix scélérat).
  // Heartwarming Redemption : « Discard all the cards in your hand, then draw that many cards plus one. » ; Wheel of Fortune-like : « …, then draws that many cards ».
  // Forgotten Creation : « You may discard all the cards in your hand. If you do, draw that many cards. » (le joueur choisit de défausser ; piocher autant).
  // Dans une capacité déclenchée, le « you may » est lu par le déclencheur : seule la défausse reste (« discard … hand. If you do, draw that many cards »).
  // Sauron, the Dark Lord : « you may discard your hand. If you do, draw four cards » (nombre fixe ; une main vide se défausse aussi).
  if ((m = /^(you may )?discard (?:all the cards in )?your hand$/i.exec(s))) {
    const suite = new RegExp(`^if you do, draw (that many|${NUM}) cards\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const pioche = suite && !/^that many$/i.test(suite[1]!) ? amount(suite[1]!) : undefined;
    if (suite && (pioche === undefined || typeof pioche === "number")) {
      result.effects.push({ type: "discardHandDraw", who: "you", minus: 0, ...(typeof pioche === "number" ? { pioche } : {}), ...(m[1] ? { optional: true } : {}) });
      followUps.push(new RegExp(`^if you do, draw ${suite[1]!} cards$`, "i"));
      return true;
    }
  }
  if ((m = /^(?:(each player|that opponent|that player|each opponent|defending player) discards|discard) (?:all the cards in )?(?:their|your) hand$/i.exec(s))) {
    const next = /^(?:then )?draws? that many cards(?: (minus|plus) (one|two|three))?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const who = !m[1] ? "you" : /^each player/i.test(m[1]) ? "all" : /^each opponent/i.test(m[1]) ? "opponents" : /^defending/i.test(m[1]) ? "defending" : "event";
    if (next) {
      const n = { one: 1, two: 2, three: 3 }[(next[2] ?? "").toLowerCase() as "one"] ?? 0;
      result.effects.push({ type: "discardHandDraw", who, minus: next[1]?.toLowerCase() === "plus" ? -n : n });
      followUps.push(/^(?:then )?draws? that many cards(?: (?:minus|plus) (?:one|two|three))?$/i);
      return true;
    }
  }
  // Vampiric Tutor, Imperial Seal : « Search your library for a card, then shuffle and put that card on top. »
  // Worldly Tutor : « Search your library for a creature card, reveal it, then shuffle and put the card on top. »
  // Elvish Harbinger : « you may search your library for an Elf card, reveal it, then shuffle and put that card on top » (sous-type).
  if (
    (m = /^search your library for an? ((?!(?:nonland|nonbasic|legendary|nonlegendary)\b)(?:basic )?[a-z]+ (?:or [a-z]+ )?)?card(, reveal it)?$/i.exec(s)) &&
    /^shuffle and put (?:that|the) card on top\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    // Enlightened Tutor, Mystical Tutor : « an artifact or enchantment card » / « an instant or sorcery card » (l'un ou l'autre type).
    // Campus Guide, Dune Mover : « a basic land card, reveal it, then shuffle and put that card on top » (terrain de base).
    const basic = /^basic /i.test(m[1] ?? "");
    result.effects.push({ type: "search", types: m[1] ? m[1].trim().toLowerCase().replace(/^basic /, "").split(" or ") : [], to: "libraryTop", reveal: !!m[2], ...(basic ? { basic: true } : {}) });
    followUps.push(/^shuffle and put (?:that|the) card on top$/i);
    return true;
  }
  // Entomb : « Search your library for a card, put that card into your graveyard, then shuffle. »
  if (/^search your library for a card, put that card into your graveyard$/i.test(s)) {
    result.effects.push({ type: "search", types: [], to: "graveyard", reveal: false });
    return true;
  }
  // Increasing Ambition : « search your library for two cards and put those cards into your hand » (sans critère).
  if ((m = /^search your library for (two|three|four) cards and put (?:those cards|them) into your hand$/i.exec(s))) {
    result.effects.push({ type: "search", types: [], to: "hand", reveal: false, count: NUMBER_WORDS[m[1]!.toLowerCase()]! });
    return true;
  }
  // Buried Alive : « Search your library for up to three creature cards, put them into your graveyard, then shuffle. »
  if ((m = /^search your library for (?:an? |up to (\w+) )((?:land|creature|artifact|enchantment|instant|sorcery|planeswalker)(?: or (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker))?) cards?, put (?:that card|it|them) into your graveyard$/i.exec(s)) && (!m[1] || typeof amount(m[1]) === "number")) {
    result.effects.push({ type: "search", types: m[2]!.toLowerCase().split(" or "), to: "graveyard", reveal: false, ...(m[1] ? { count: amount(m[1]) as number } : {}) });
    return true;
  }
  // Beseech the Mirror : « Search your library for a card, exile it face down, then shuffle. »
  if (/^search your library for a card, exile it face down$/i.test(s)) {
    result.effects.push({ type: "search", types: [], to: "exile", reveal: false });
    return true;
  }
  // Fouille de la bibliothèque d'un joueur ou adversaire ciblé (701.19, 608.2c : « that player » = la cible) :
  // Praetor's Grasp : « Search target opponent's library for a card and exile it face down. Then that player shuffles. »
  // Extract, Bitter Ordeal : « Search target player's library for a card and exile it. » ; Neverending Torment : « for X cards, where X is … and exile them ».
  // Bribery, Acquire : « … for a creature card and put that card onto the battlefield under your control. » ; Life's Finale : « … for up to three creature cards and put them into their graveyard ».
  // Eternal Dominion : « Search target opponent's library for an artifact, creature, enchantment, or land card. Put that card onto the battlefield under your control. »
  const reLibrary = new RegExp(
    `^search (target player|target opponent|that player)'s library for (?:(up to )?${NUM}) (?:${CARD_TYPE_LIST} )?cards?(?:, where X is (.+?))?(?:,? and|,)? ?(?:(exile (?:it|them)(?: face down)?|(?:then )?put (?:that card|them|it) (?:into their graveyard|onto the battlefield under your control)))?(, then (?:that|the) player shuffles)?$`,
    "i",
  );
  if ((m = reLibrary.exec(s))) {
    const next = sentences[sentences.indexOf(sentence) + 1] ?? "";
    const nextPut = /^put (?:that card|it|them) onto the battlefield under your control\.?$/i.exec(next);
    const action = m[6] ?? (nextPut ? nextPut[0] : undefined);
    const num = m[3]!.toLowerCase();
    const q = num === "x" ? (m[5] ? quantityOf(m[5], -1) : undefined) : undefined;
    // Sadistic Sacrament : « If ~ was kicked, instead search that player's library for … » (le joueur ciblé plus tôt).
    const isThat = /^that/i.test(m[1]!);
    const that = isThat ? result.targets.map((t, i) => (t.player ? i : -1)).reduce((a, b) => Math.max(a, b), -1) : -1;
    if (action && (num !== "x" || q != null) && (!isThat || that >= 0)) {
      const t = isThat ? that : target(playerTarget(m[1]!.toLowerCase()));
      const types = m[4] ? cardTypeList(m[4]) : [];
      const to = /graveyard/i.test(action) ? "graveyard" : /battlefield/i.test(action) ? "battlefield" : "exile";
      const n = num === "x" ? undefined : amount(num);
      result.effects.push({
        type: "search",
        types,
        to,
        libraryOf: t,
        reveal: false,
        ...(to === "exile" && !/face down/i.test(action) ? { faceUp: true } : {}),
        ...(to === "battlefield" ? { yourControl: true } : {}),
        ...(q != null ? { countAmount: q } : {}),
        ...(typeof n === "number" && n > 1 ? { count: n } : {}),
      });
      if (nextPut && !m[6]) followUps.push(/^put (?:that card|it|them) onto the battlefield under your control$/i);
      if (m[7]) result.effects.push({ type: "shuffle", who: { target: t } });
      return true;
    }
  }
  if (/^(?:then )?(?:that|the) player shuffles$/i.test(s) && result.effects.at(-1)?.type === "search" && (result.effects.at(-1) as { libraryOf?: number }).libraryOf !== undefined) {
    // Sadistic Sacrament : le mélange suit la condition de kicker de la fouille qu'il termine (« If ~ was kicked, instead search …, then that player shuffles »).
    const search = result.effects.at(-1)!;
    result.effects.push({
      type: "shuffle",
      who: { target: (search as { libraryOf: number }).libraryOf },
      ...(search.ifKicked !== undefined ? { ifKicked: search.ifKicked } : {}),
    });
    return true;
  }
  // Urza, Lord High Artificer : « Shuffle your library, then exile the top card. » (la phrase est coupée après la virgule).
  if (/^exile the top card$/i.test(s) && result.effects.at(-1)?.type === "shuffle") {
    result.effects.push({ type: "exileTop", who: "you", count: 1 });
    return true;
  }
  // Unstable Amulet : « Exile the top card of your library. You may play it until you exile another card with this artifact. »
  // Parapet Thrasher : « Exile the top card of your library. You may play it this turn. »
  if (/^you may play it this turn$/i.test(s) && result.effects.at(-1)?.type === "exileTop") {
    result.effects.push({ type: "playExiledThisTurn" });
    return true;
  }
  if (/^you may play (?:it|that card) until you exile another card with ~$/i.test(s) && result.effects.some((e) => e.type === "exileTop" && e.who === "you" && e.count === 1 && !e.faceDown)) {
    result.effects.push({ type: "playExiledFree", lands: true, paid: true, untilNextExile: true });
    return true;
  }
  // Runestone Caverns : « exile the top two cards of your library. You may play them. » (sans durée : tant qu'elles restent exilées).
  if (/^you may play (?:them|those cards)$/i.test(s) && result.effects.at(-1)?.type === "exileTop") {
    const last = result.effects.at(-1) as Extract<(typeof result.effects)[number], { type: "exileTop" }>;
    if (last.who === "you" && !last.faceDown) {
      result.effects.push({ type: "playExiledFree", lands: true, paid: true });
      return true;
    }
  }
  // Rassilon, the War President : « exile the top card of your library. You may play that card for as long as it remains exiled. »
  if (/^you may play that card for as long as it remains exiled$/i.test(s) && result.effects.some((e) => (e.type === "search" && e.to === "exile") || (e.type === "exileTop" && e.who === "you" && e.count === 1 && !e.faceDown))) {
    result.effects.push({ type: "playExiledFree", lands: true, paid: true });
    return true;
  }
  // Siphon Insight : « Look at the top two cards of target opponent's library. Exile one of them face down and put the other on the bottom of that library. »
  // Gonti, Lord of Luxury : « look at the top four cards of target opponent's library, exile one of them face down, then put the rest on the bottom of that library in a random order » ;
  // Thief of Sanity : « … of that player's library, exile one of them face down, then put the rest into their graveyard » ; Gonti, Canny Acquisitor : « look at the top card of that player's library, then exile it face down ».
  {
    const LOOK = `^look at the top (?<n>card|${NUM} cards) of (?<who>target opponent's|target player's|that player's|their|defending player's|your) library`;
    const REST = `(?:,? (?:and |then )*put the (?:rest|other) (?<rest>on the bottom of (?:that|their|your) library(?: in any order|(?<random> in a random order))?|into (?:their|that player's) graveyard))?`;
    const whoOf = (w: string): Who => (/^your$/i.test(w) ? "you" : /^target/i.test(w) ? { target: target(playerTarget(w.replace(/'s$/i, ""))) } : /^defending/i.test(w) ? "defending" : "event");
    const countOf = (w: string): number | null => {
      if (/^card$/i.test(w)) return 1;
      const n = amount(w.replace(/ cards$/i, ""));
      return typeof n === "number" ? n : null;
    };
    const one = new RegExp(`${LOOK},? (?:then )?exile (?:it|one of them|one) face down${REST}$`, "i").exec(s)?.groups;
    if (one) {
      const count = countOf(one.n!);
      if (count !== null) {
        result.effects.push({ type: "lookTopExileOne", who: whoOf(one.who!), count, faceDown: true, rest: one.rest && /graveyard/i.test(one.rest) ? "graveyard" : "bottom", ...(one.random ? { randomOrder: true } : {}) });
        return true;
      }
    }
    // Jace, the Mind Sculptor +2 : « Look at the top card of target player's library. You may put that card on the bottom of that player's library. »
    {
      const lookOne = new RegExp(`${LOOK}$`, "i").exec(s)?.groups;
      const mayNext = /^you may put that card on the bottom of (?:that|their) (?:player's )?library$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, ""));
      if (lookOne && mayNext && countOf(lookOne.n!) === 1) {
        result.effects.push({ type: "lookTopMayBottom", who: whoOf(lookOne.who!) });
        followUps.push(/^you may put that card on the bottom of (?:that|their) (?:player's )?library$/i);
        return true;
      }
    }
    // « , then put the rest … » coupé en phrase à part : il complète l'exil qui précède.
    const last = result.effects.at(-1);
    const restAlone = new RegExp(`^(?:then )?put the (?:rest|other) (?<rest>on the bottom of (?:that|their|your) library(?: in any order|(?<random> in a random order))?|into (?:their|that player's) graveyard)$`, "i").exec(s)?.groups;
    if (restAlone && last?.type === "lookTopExileOne") {
      last.rest = /graveyard/i.test(restAlone.rest!) ? "graveyard" : "bottom";
      if (restAlone.random) last.randomOrder = true;
      return true;
    }
    const look = new RegExp(`${LOOK}$`, "i").exec(s)?.groups;
    const next = (sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, "");
    const then = new RegExp(`^exile (?:it|one of them|one) face down${REST}$`, "i").exec(next)?.groups;
    if (look && then) {
      const count = countOf(look.n!);
      if (count !== null) {
        result.effects.push({ type: "lookTopExileOne", who: whoOf(look.who!), count, faceDown: true, rest: then.rest && /graveyard/i.test(then.rest) ? "graveyard" : "bottom", ...(then.random ? { randomOrder: true } : {}) });
        followUps.push(new RegExp(`^exile (?:it|one of them|one) face down${REST}$`, "i"));
        return true;
      }
    }
  }
  // Brainstealer Dragon, Cunning Rhetoric, Siphon Insight : « You may play those cards for as long as they remain exiled[, and you may spend mana as though
  // it were mana of any color to cast it] » après un exil du dessus d'une bibliothèque (la sienne ou celle d'un adversaire, face cachée comprise).
  // Savvy Trader (« exile target permanent card from your graveyard. You may play that card … »), Heartless Conscription (« For each card exiled this way, you may play that card … »),
  // Dream-Thief's Bandana (« For as long as it remains exiled, you may play it, and mana of any type can be spent to cast that spell »).
  const ANY = "(?:,? and (?:(you may spend mana as though it were mana of any color)|(mana of any type can be spent)) to cast (?:that spell|it|them|those spells))?";
  if (
    (m = new RegExp(`^(?:for each card exiled this way, )?you may (?:look at and )?play (?:that card|those cards|them|it|the exiled cards?) for as long as (?:it remains|they remain) exiled${ANY}$`, "i").exec(s) ?? new RegExp(`^for as long as (?:it remains|they remain) exiled, you may (?:look at and )?play (?:that card|those cards|them|it)${ANY}$`, "i").exec(s)) &&
    result.effects.some((e) => e.type === "exileTop" || e.type === "lookTopExileOne" || e.type === "exile" || e.type === "exileAll" || e.type === "exileGraveyardCard")
  ) {
    result.effects.push({ type: "playExiledFree", lands: true, paid: true, ...(m[1] ? { anyColor: true } : {}), ...(m[2] ? { anyType: true } : {}) });
    return true;
  }
  // Vivien, Champion of the Wilds : « For as long as it remains exiled, you may cast it if it's a creature spell. » (lancer seulement, pas de terrain : une carte d'un autre type reste exilée sans permission).
  if ((m = /^for as long as (?:it remains|they remain) exiled, you may cast (?:it|them) if (?:it's|they're) an? (artifact|creature|enchantment|instant|sorcery|planeswalker) spells?$/i.exec(s)) && result.effects.some((e) => e.type === "lookTopExileOne")) {
    result.effects.push({ type: "playExiledFree", lands: false, paid: true, onlyTypes: [m[1]!.toLowerCase()] });
    return true;
  }
  // Sunforger : « Search your library for a red or white instant card with mana value 4 or less and cast that card without paying its mana cost. »
  if ((m = /^search your library for an? (?:(white|blue|black|red|green)(?: or (white|blue|black|red|green))? )?((?:instant|sorcery|creature|artifact|enchantment|planeswalker)(?: or (?:instant|sorcery|creature|artifact|enchantment|planeswalker))?) card with mana value (\d+) or less and cast (?:that card|it) without paying its mana cost$/i.exec(s))) {
    result.effects.push({
      type: "search",
      types: m[3]!.toLowerCase().split(" or "),
      to: "hand",
      reveal: false,
      castFree: true,
      ...(m[1] ? { colors: [COLORS[m[1].toLowerCase()]!, ...(m[2] ? [COLORS[m[2].toLowerCase()]!] : [])] } : {}),
      mv: { cmp: "le", amount: parseInt(m[4]!, 10) },
    });
    return true;
  }
  // Stonehewer Giant : « Search your library for an Equipment card, put it onto the battlefield, attach it to a creature you control, then shuffle. »
  if ((m = /^[Ss]earch your library for an? ([A-Z][a-z]+) card, put it onto the battlefield, attach it to a creature you control$/.exec(s))) {
    result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: "battlefield", reveal: false }, { type: "attachFoundToChosen" });
    return true;
  }
  // Dina's Guidance : « Search your library for a creature card, reveal it, put it into your hand or graveyard » : le joueur choisit la zone après avoir trouvé la carte.
  if ((m = /^search your library for an? (creature|artifact|enchantment|instant|sorcery|planeswalker|land) card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) into your hand or graveyard$/i.exec(s))) {
    result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: "hand", reveal: !!m[2], orGraveyard: true });
    return true;
  }
  // The Eleventh Hour : « Search your library for a Doctor card, reveal it, put it into your hand » (un sous-type, avec sa majuscule).
  if ((m = /^[Ss]earch your library for an? ([A-Z][a-z]+) card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/.exec(s)) && !/^(?:Basic|Legendary|Land|Creature|Artifact|Enchantment|Instant|Sorcery|Planeswalker|Nonland)$/.test(m[1]!)) {
    result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: !!m[2] });
    return true;
  }
  // Eye of Ugin : « Search your library for a colorless creature card, reveal it, put it into your hand » ;
  // Conduit of Ruin : « … a colorless creature card with mana value 7 or greater, reveal it, then shuffle and put that card on top »
  // (la phrase est coupée avant « then » : la suite « shuffle and put that card on top » est lue ici).
  if (
    (m = /^search your library for an? (legendary )?(colorless )((?:land|creature|artifact|enchantment|instant|sorcery|planeswalker)(?: or (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker))?) card(?: with mana value (\d+) or greater)?(?:,? (reveal it))?(?:,? (?:then )?(put (?:it|that card) into your hand))?$/i.exec(s)) &&
    (m[6] || /^shuffle and put (?:that|the) card on top\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? ""))
  ) {
    result.effects.push({
      type: "search",
      types: m[3]!.toLowerCase().split(" or "),
      to: m[6] ? "hand" : "libraryTop",
      reveal: !!m[5],
      colorless: true,
      ...(m[1] ? { legendary: true } : {}),
      ...(m[4] ? { mv: { cmp: "ge" as const, amount: parseInt(m[4], 10) } } : {}),
    });
    if (!m[6]) followUps.push(/^shuffle and put (?:that|the) card on top$/i);
    return true;
  }
  // Behold My Grandeur : « search your library for a card with mana value 6 or greater, reveal it, put it into your hand ».
  if ((m = /^search your library for a card with mana value (\d+) or (greater|less)(?:,| and) (reveal it, )?(?:and )?(?:then )?put (?:it|that card) into your hand$/i.exec(s))) {
    result.effects.push({ type: "search", types: [], to: "hand", reveal: !!m[3], mv: { cmp: m[2]!.toLowerCase() === "greater" ? "ge" : "le", amount: parseInt(m[1]!, 10) } });
    return true;
  }
  // Into the North : « Search your library for a snow land card, put it onto the battlefield tapped, then shuffle. »
  if ((m = /^search your library for an? snow (land|creature|artifact|enchantment) card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)( tapped)?$/i.exec(s))) {
    result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: !!m[2], snow: true, ...(m[4] ? { tapped: true } : {}) });
    return true;
  }
  // Time of Need, Open the Armory : « Search your library for a legendary creature card », « an Aura or Equipment card, reveal it, put it into your hand ».
  if ((m = /^search your library for an? (legendary )?((?:land|creature|artifact|enchantment|instant|sorcery|planeswalker|[A-Z][a-z]+)(?: or (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker|[A-Z][a-z]+)|(?:, [A-Z][a-z]+)+,? or [A-Z][a-z]+)?) card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/.exec(s.charAt(0).toLowerCase() + s.slice(1).replace(/^earch/, "earch"))) && !/^(?:Basic|Legendary|Nonland)\b/.test(m[2]!)) {
    // Invasion of Theros : « an Aura, God, or Demigod card » (liste de sous-types).
    result.effects.push({ type: "search", types: m[2]!.toLowerCase().split(/,? or |, /), to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: !!m[3], ...(m[1] ? { legendary: true } : {}) });
    return true;
  }
  // Natural Order : « Search your library for a green creature card, put it onto the battlefield ».
  // Demonic Counsel : « search your library for any card ».
  if ((m = /^search your library for (?:an?|any) (?:(white|blue|black|red|green) )?((?:basic )?(?:land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent)(?: or (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker))? )?card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
    // Tezzeret, Artifice Master : « a permanent card » (tout type de permanent).
    // Nahiri, the Harbinger : « an artifact or creature card » (l'un ou l'autre type).
    const types = (m[2] ?? "").trim().toLowerCase().replace(/^basic /, "").split(/ or | /).filter(Boolean);
    result.effects.push({
      type: "search",
      types,
      to: /hand/i.test(m[4]!) ? "hand" : "battlefield",
      reveal: !!m[3],
      ...(/^basic /i.test(m[2] ?? "") ? { basic: true } : {}),
      ...(m[1] ? { colors: [COLORS[m[1].toLowerCase()]!] } : {}),
    });
    return true;
  }
  // Transmutation : « Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. »
  if (/^search your library for a card with the same mana value as ~, reveal it, put it into your hand$/i.test(s)) {
    result.effects.push({ type: "search", types: [], to: "hand", reveal: true, mv: { cmp: "eq", amount: 0, ofSource: true } });
    return true;
  }
  // Eldritch Evolution : « Search your library for a creature card with mana value X or less, where X is 2 plus the sacrificed creature's mana value. Put that card onto the battlefield, then shuffle. »
  if (
    (m = /^search your library for an? (creature|artifact|enchantment|permanent) card with mana value X or less, where X is (.+)$/i.exec(s)) &&
    /^put that card (onto the battlefield|into your hand)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    const q = quantityOf(m[2]!, -1);
    if (q && typeof q === "object") {
      const to = /hand/i.test(sentences[sentences.indexOf(sentence) + 1]!) ? "hand" : "battlefield";
      result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to, reveal: to === "hand", mv: { cmp: "le", amount: q } });
      followUps.push(/^put that card (?:onto the battlefield|into your hand)$/i);
      return true;
    }
  }
  // Finale of Devastation : « Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle. »
  // Invasion of Ikoria : « … for a non-Human creature card with mana value X or less … » (sous-type exclu, `notSubtype`).
  if ((m = /^search your library and\/or graveyard for an? (?:non-([A-Z][a-z]+) )?(creature|artifact|enchantment|permanent) card with mana value (\w+) or less and put it (onto the battlefield|into your hand)$/i.exec(s))) {
    const q = amount(m[3]!);
    if (!(typeof q === "number" && Number.isNaN(q))) {
      result.effects.push({ type: "search", types: [m[2]!.toLowerCase()], ...(m[1] ? { notSubtype: m[1] } : {}), to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: true, alsoGraveyard: true, mv: { cmp: "le", amount: q } });
      return true;
    }
  }
  // Ashiok's Forerunner, Dragonstorm Forecaster : « Search your library [and/or graveyard] for a card named X [or Y], reveal it, [and] put it into your hand ».
  if ((m = /^search your library( and\/or graveyard)? for a card named (.+?), (?:reveal it, )?(?:and )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
    const names = m[2]!.split(/ or /);
    result.effects.push({ type: "search", types: [], names, to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: true, ...(m[1] ? { alsoGraveyard: true } : {}) });
    return true;
  }
  // The Five Doctors : « Search your library and/or graveyard for up to five Doctor cards, reveal them, and put them into your hand. »
  if ((m = new RegExp(`^search your library( and\\/or graveyard)? for up to ${NUM} ((?:creature|artifact|enchantment|land|[A-Z][a-z]+(?: [A-Z][a-z]+)?)) cards, reveal them, (?:and )?put them (into your hand|onto the battlefield)$`).exec(s.charAt(0).toLowerCase() + s.slice(1))) && typeof amount(m[2]!) === "number" && !/^(Artifact|Creature|Land|Enchantment|Legendary|Basic)$/.test(m[3]!)) {
    result.effects.push({ type: "search", types: [m[3]!.toLowerCase()], to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: true, count: amount(m[2]!) as number, ...(m[1] ? { alsoGraveyard: true } : {}) });
    return true;
  }
  // The Five Doctors : « If ~ was kicked, put those cards onto the battlefield instead of putting them into your hand. » (après le préfixe kicker).
  if (c.pendingKicked !== null && /^put (?:those cards|them|that card|it) onto the battlefield instead of putting (?:them|it) into your hand$/i.test(s)) {
    const search = [...result.effects].reverse().find((e) => e.type === "search");
    if (search?.type === "search" && search.to === "hand") {
      search.kickedTo = "battlefield";
      return true;
    }
  }
  if (/^if you search your library this way, shuffle$/i.test(s) && result.effects.at(-1)?.type === "search") {
    result.effects.push({ type: "shuffle", ifLibrarySearched: true });
    return true;
  }
  // Ulamog, the Defiler : « target opponent exiles the top half of their library, rounded up » (le nombre est lu à la résolution).
  if ((m = /^(target opponent|target player) exiles the top half of their library, rounded up$/i.exec(s))) {
    const t = target(playerTarget(m[1]!.toLowerCase()));
    result.effects.push({ type: "exileTop", who: { target: t }, count: { q: { libraryOf: t }, half: "up" } });
    return true;
  }
  // Oblivion Sower : « target opponent exiles the top four cards of their library, then you may put any number of land cards that player owns from exile onto the battlefield under your control ».
  if (/^you may put any number of land cards that player owns from exile onto the battlefield under your control$/i.test(s) && result.effects.at(-1)?.type === "exileTop") {
    result.effects.push({ type: "putExiledLand", types: ["land"], any: true });
    return true;
  }
  // Eladamri, Korvecdal : « Reveal a card from your hand or the top card of your library. If you reveal a creature card this way, put it onto the battlefield. »
  if ((m = /^reveal (a card from your hand or the top card of your library|a card from your hand|the top card of your library)$/i.exec(s))) {
    const next = /^if you reveal an? ([a-z]+) card this way, put it onto the battlefield$/i.exec((sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, ""));
    if (next) {
      result.effects.push({ type: "revealCardPut", from: [...(/hand/i.test(m[1]!) ? ["hand" as const] : []), ...(/library/i.test(m[1]!) ? ["library" as const] : [])], types: [next[1]!.toLowerCase()] });
      followUps.push(/^if you reveal an? [a-z]+ card this way, put it onto the battlefield$/i);
      return true;
    }
  }
  // Xenagos, the Reveler : « You may put any number of creature and/or land cards from among them onto the battlefield. » (après « Exile the top seven cards of your library »).
  if ((m = new RegExp(`^you may put any number of (${CARD_TYPE_LIST}(?: and\\/or ${CARD_TYPE_LIST})*) cards from among them onto the battlefield$`, "i").exec(s)) && result.effects.at(-1)?.type === "exileTop") {
    result.effects.push({ type: "putExiledLand", types: m[1]!.split(/ and\/or /i).flatMap((t) => cardTypeList(t)), any: true });
    return true;
  }
  // Aminatou's Augury : après « Exile the top eight cards of your library ».
  if ((m = new RegExp(`^you may put an? (${CARD_TYPE_LIST}) card from among them onto the battlefield$`, "i").exec(s)) && result.effects.at(-1)?.type === "exileTop") {
    result.effects.push({ type: "putExiledLand", types: cardTypeList(m[1]!) });
    return true;
  }
  if (/^until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost$/i.test(s) && result.effects.some((e) => e.type === "exileTop")) {
    result.effects.push({ type: "castExiledPerType" });
    return true;
  }
  // Zimone, Mystery Unraveler : « manifest dread if this is the first time this ability has resolved this turn. Otherwise, you may turn a permanent you control face up. »
  // Nissa, Leyline Tamer : « Then if this is the first time this ability has resolved this turn, reveal cards … » (condition en tête).
  // Nissa, Resurgent Animist : « Then if this is the second time this ability has resolved this turn, reveal cards … » (rang de la résolution : `ifNthResolution`).
  // Sephiroth, Fabled SOLDIER : « If this is the fourth time this ability has resolved this turn, transform Sephiroth. » (jusqu'au sixième).
  const nth = /^(.+?) if this is the (first|second|third|fourth|fifth|sixth) time this ability has resolved this turn$/i.exec(s);
  const nthHead = /^(?:then )?if this is the (first|second|third|fourth|fifth|sixth) time this ability has resolved this turn, (.+)$/i.exec(s)
    // Omnath, Locus of Creation : « If it's the second time, … » (après une phrase « the first time this ability has resolved this turn »).
    ?? (result.effects.some((e) => e.ifFirstResolution || e.ifNthResolution) ? /^if it's the (second|third|fourth) time, (.+)$/i.exec(s) : null);
  if (nth || nthHead) {
    const rank = (nth ? nth[2]! : nthHead![1]!).toLowerCase();
    const body = nth ? nth[1]! : nthHead![2]!;
    const r = parseSpellEffects(`${body.charAt(0).toUpperCase()}${body.slice(1)}.`, cardName);
    if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0) {
      for (const e of r.effects) result.effects.push({ ...e, ...(rank === "first" ? { ifFirstResolution: true } : { ifNthResolution: ({ second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 } as Record<string, number>)[rank]! }) } as Effect);
      return true;
    }
  }
  if ((m = /^otherwise, (.+)$/i.exec(s)) && result.effects.at(-1)?.ifFirstResolution) {
    const r = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, cardName);
    if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0) {
      for (const e of r.effects) result.effects.push({ ...e, ifFirstResolution: false });
      return true;
    }
  }
  if ((m = /^(you may )?turn a (permanent|face-down (?:permanent|creature)) you control face up$/i.exec(s))) {
    result.effects.push({ type: "turnFaceUpChoose", optional: !!m[1], ...(/creature/i.test(m[2]!) ? { creature: true as const } : {}) });
    return true;
  }
  // Hauntwoods Shrieker : « Reveal target face-down permanent. If it's a creature card, you may turn it face up. »
  if (/^reveal target face-down permanent$/i.test(s) && /^if it's a creature card, you may turn it face up\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter: PermanentFilter = { types: [], notTypes: [], faceDown: true };
    result.effects.push({ type: "revealFaceDown", target: target({ label: "permanent face cachée", permanent: filter }), mayTurnUpIfCreature: true });
    followUps.push(/^if it's a creature card, you may turn it face up$/i);
    return true;
  }
  // Lethal Vapors : « You skip your next turn. » ; « Target player skips their next turn. » (614.10).
  if ((m = /^(?:(each opponent|each player|target player|target opponent|you|that player) skips? (?:their|your)|(skip your)) next turn$/i.exec(s))) {
    const w = (m[1] ?? "you").toLowerCase();
    result.effects.push({ type: "skipNextTurn", who: w === "each opponent" ? "opponents" : w === "each player" ? "all" : w === "you" ? "you" : w === "that player" ? "event" : { target: target({ label: w === "target opponent" ? "adversaire" : "joueur", player: true, ...(w === "target opponent" ? { opponent: true } : {}) }) } });
    return true;
  }
  // Brine Elemental : « each opponent skips their next untap step ».
  if ((m = /^(each opponent|target player|target opponent|you) skips? (?:their|your) next untap step$/i.exec(s))) {
    const w = m[1]!.toLowerCase();
    result.effects.push({ type: "skipNextUntap", who: w === "each opponent" ? "opponents" : w === "you" ? "you" : { target: target({ label: w === "target opponent" ? "adversaire" : "joueur", player: true, ...(w === "target opponent" ? { opponent: true } : {}) }) } });
    return true;
  }
  // Koma, Cosmos Serpent : « Tap target permanent. Its activated abilities can't be activated this turn. » (la cible du plus récent effet ciblé).
  if (/^its activated abilities can't be activated this turn$/i.test(s) && result.targets.length > 0 && result.effects.length > 0) {
    result.effects.push({ type: "noActivationsTurn", target: result.targets.length - 1 });
    return true;
  }
  // Linvala, Shield of Sea Gate : « Choose target nonland permanent … . Until your next turn, it can't attack or block, and its activated abilities can't be activated. »
  if ((m = /^until your next turn, (?:it|that (?:creature|permanent)) can't attack or block(, and its activated abilities can't be activated)?$/i.exec(s)) && result.targets.length > 0 && result.effects.length === 0) {
    result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: m[1] ? [CANT_ATTACK, CANT_BLOCK, CANT_ACTIVATE] : [CANT_ATTACK, CANT_BLOCK], duration: "untilYourNextTurn" });
    return true;
  }
  // Cartes « Enduring » : « … return it to the battlefield under its owner's control. It's an enchantment. » (elle n'est plus une créature).
  if ((m = /^it's an (enchantment|artifact|land)$/i.exec(s)) && result.effects.at(-1)?.type === "returnEventCard") {
    const prev = result.effects.at(-1) as Extract<Effect, { type: "returnEventCard" }>;
    prev.setTypes = [m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()];
    return true;
  }
  // Harold and Bob : « … return it to the battlefield. It's an Aura enchantment with enchant Forest you control and "Enchanted Forest has '{T}: Add …'" ~ loses all other abilities. »
  if (/^return it to the battlefield$/i.test(s)) {
    const next = /^it's an aura enchantment with enchant (.+?) and "enchanted [a-z]+ has '(.+)'" ~ loses all other abilities\.?$/i.exec((sentences[sentences.indexOf(sentence) + 1] ?? "").trim());
    const enchant = next ? parsePermanentFilter(next[1]!) : null;
    if (next && enchant) {
      result.effects.push({ type: "returnEventCard", tapped: false, owner: true, asAura: { enchant, grant: next[2]! } });
      followUps.push(/^it's an aura enchantment with enchant .+$/i);
      return true;
    }
  }
  // Overlord of the Hauntwoods : « create a tapped colorless land token named Everywhere that is every basic land type ».
  if ((m = /^create an? (tapped )?colorless land token named ([A-Z][\w' -]*?) that is every basic land type$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
    result.effects.push({ type: "landToken", name: m[2]!, subtypes: ["Plains", "Island", "Swamp", "Mountain", "Forest"], tapped: !!m[1], count: 1 });
    return true;
  }
  // Genesis Effect : « Create a tapped Planet land token named New Planet with "{T}: Add one mana of any color." »
  if ((m = /^create an? (tapped )?([A-Z][a-z]+ )?land token named ([A-Z][\w' -]*?) with "([^"]+)"$/i.exec(s))) {
    const texte = m[4]!.replace(/\.?$/, ".");
    if (manaOptionsDetailed("", texte).length === 0) return false;
    result.effects.push({ type: "landToken", name: m[3]!, subtypes: m[2] ? [m[2].trim()] : [], tapped: !!m[1], count: 1, texte });
    return true;
  }
  // Yedora, Grave Gardener : « … return it to the battlefield face down … It's a Forest land. » (708.2a : ses caractéristiques face cachée).
  if ((m = /^it's an? (Plains|Island|Swamp|Mountain|Forest) land$/.exec(s.replace(/^It/, "it"))) && result.effects.at(-1)?.type === "returnEventCard" && (result.effects.at(-1) as { faceDown?: boolean }).faceDown) {
    (result.effects.at(-1) as Extract<Effect, { type: "returnEventCard" }>).faceDownAs = { types: ["Land"], subtypes: [m[1]!], power: 0, toughness: 0, notCreature: true };
    return true;
  }
  // The Master, Transcendent : « Put target creature card … onto the battlefield under your control. It's a green Mutant with base power and toughness 3/3. »
  if ((m = /^it's an? (?:(white|blue|black|red|green) )?((?:[A-Z][a-z]+ ?)*?) ?(?:creature )?with base power and toughness (\d+)\/(\d+)$/.exec(s.replace(/^It/, "it"))) && result.effects.at(-1)?.type === "fromGraveyard" && (result.effects.at(-1) as { to: string }).to === "battlefield") {
    const types = m[2]!.trim() ? m[2]!.trim().split(" ") : [];
    if (types.every((t) => isCreatureSubtype(t)) && (m[1] || types.length > 0)) {
      const COLOR: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
      (result.effects.at(-1) as Extract<Effect, { type: "fromGraveyard" }>).becomes = { ...(m[1] ? { colors: [COLOR[m[1]]!] } : {}), ...(types.length ? { creatureTypes: types } : {}), power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) };
      return true;
    }
  }
  // Liliana, Death's Majesty : « Return target creature card from your graveyard to the battlefield. That creature is a black Zombie in
  // addition to its other colors and types. » : couleurs (couche 5) et types de créature (couche 4) ajoutés, sans fin (611.2a), au permanent arrivé.
  // Portal to Phyrexia : « … onto the battlefield under your control. It's a Phyrexian in addition to its other types. » (types seulement, sans couleur).
  if ((m = /^(?:(?:that creature|it) is|it's) an? ((?:(?:white|blue|black|red|green)(?:,? and |, | ))*)((?:[A-Z][a-z]+ ?)+) in addition to its other (colors and )?types$/i.exec(s)) && result.effects.at(-1)?.type === "fromGraveyard" && (result.effects.at(-1) as { to: string }).to === "battlefield" && !(result.effects.at(-1) as { becomes?: unknown }).becomes) {
    const types = m[2]!.trim().split(" ");
    const COLOR: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    const colors = (m[1]!.match(/white|blue|black|red|green/gi) ?? []).map((c) => COLOR[c.toLowerCase()]!);
    if (types.every((t) => isCreatureSubtype(t)) && (m[3] || colors.length === 0)) {
      (result.effects.at(-1) as Extract<Effect, { type: "fromGraveyard" }>).becomes = { ...(colors.length ? { colors } : {}), creatureTypes: types, inAddition: true };
      return true;
    }
  }
  // Otherworldly Escort : « … return it to the battlefield … It's a Spirit Detective. » (le rappel « It's no longer a Human » est retiré).
  // Infernal Vessel : « It's a Demon in addition to its other types. » : ajoutés à ses types au lieu de les remplacer.
  if ((m = /^it's an? (?!(?:white|blue|black|red|green|colorless)\b)([A-Z][a-z]+(?: [A-Z][a-z]+)*?)( in addition to its other (?:creature )?types)?$/i.exec(s)) && result.effects.at(-1)?.type === "returnEventCard" && m[1]!.trim().split(" ").every((t) => isCreatureSubtype(t))) {
    const retour = result.effects.at(-1) as Extract<Effect, { type: "returnEventCard" }>;
    retour.setCreatureTypes = m[1]!.trim().split(" ");
    if (m[2]) retour.inAddition = true;
    return true;
  }
  // Sensei's Divining Top : « Draw a card, then put this artifact on top of its owner's library. » (le permanent source de la capacité).
  if ((m = /^put ~ on (top|the bottom) of its owner's library$/i.exec(s))) {
    result.effects.push({ type: "selfToLibrary", position: /top/i.test(m[1]!) ? "top" : "bottom" });
    return true;
  }
  // Cerulean Sphinx, Inferno Hellion : « ~'s owner shuffles it into their library » (701.24).
  if (/^~'s owner shuffles (?:it|~) into their library$/i.test(s)) {
    result.effects.push({ type: "selfToLibrary", position: "melangee" });
    return true;
  }
  // Green Sun's Zenith : « Shuffle ~ into its owner's library. »
  if (/^shuffle ~ into its owner's library$/i.test(s) && result.effects.length > 0) {
    result.shuffleSelf = true;
    return true;
  }
  // Ramosian Captain, Rathi Assassin : « Search your library for a Rebel permanent card with mana value 4 or less, put it onto the battlefield »
  // (type de créature et permanent : les deux à la fois, `typeLineMatches`).
  if ((m = /^search your library for an? ([a-z]+) permanent card with mana value (\w+) or less(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s)) && !/^(?:legendary|nonlegendary|white|blue|black|red|green|colorless|multicolored|nonland|land|creature|artifact|enchantment|planeswalker|basic|nontoken)$/i.test(m[1]!)) {
    const q = amount(m[2]!);
    if (typeof q === "number" && !Number.isNaN(q)) {
      result.effects.push({ type: "search", types: [`${m[1]!.toLowerCase()} permanent`], to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: !!m[3], mv: { cmp: "le", amount: q } });
      return true;
    }
  }
  // Tuteurs filtrés : « Search your library for a legendary permanent card with mana value less than ~'s power, put that card onto the battlefield » (Sisay).
  if (
    (m = /^search your library for an? (legendary |nonlegendary )?(?:(white|blue|black|red|green) )?((?:(?:nonland|land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent)(?: or | )?)+) card with mana value (less than (?:or equal to )?(.+?)|(\w+) or less)(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))
  ) {
    const le = !!m[6] || /or equal to/i.test(m[4]!);
    const q = m[6] ? amount(m[6]) : (/^\w+$/.test(m[5]!) ? amount(m[5]!) : quantityOf(m[5]!, -1));
    // « artifact creature card » : les deux types à la fois (une entrée « artifact creature ») ; « artifact or creature » : l'un ou l'autre.
    const types = m[3]!.toLowerCase().split(/ or /).map((t) => t.trim()).filter(Boolean);
    if (q !== null && !(typeof q === "number" && Number.isNaN(q))) {
      result.effects.push({
        type: "search",
        types,
        to: /hand/i.test(m[8]!) ? "hand" : "battlefield",
        reveal: !!m[7],
        ...(m[1] ? (/^non/i.test(m[1]) ? { nonlegendary: true } : { legendary: true }) : {}),
        ...(m[2] ? { colors: [COLORS[m[2].toLowerCase()]!] } : {}),
        mv: { cmp: le ? "le" : "lt", amount: q },
      });
      return true;
    }
  }
  // Brightglass Gearhulk : « search your library for up to two artifact, creature, and/or enchantment cards with mana value 1 or less, reveal them, put them into your hand ».
  if (
    (m = new RegExp(
      `^search your library for up to ${NUM} ((?:(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker)(?:,? and\\/or |, or |,? or |, )?)+) cards with mana value (\\w+) or less, (reveal them, )?(?:and )?put them (into your hand|onto the battlefield)$`,
      "i",
    ).exec(s)) &&
    typeof amount(m[1]!) === "number"
  ) {
    const types = m[2]!.toLowerCase().split(/,? and\/or |, or |,? or |, /).map((t) => t.trim()).filter(Boolean);
    const bound = amount(m[3]!);
    if (types.length > 0 && typeof bound === "number" && !Number.isNaN(bound)) {
      result.effects.push({ type: "search", types, to: /hand/i.test(m[5]!) ? "hand" : "battlefield", reveal: !!m[4], count: amount(m[1]!) as number, mv: { cmp: "le", amount: bound } });
      return true;
    }
  }
  // Shared Summons : « Search your library for up to two creature cards with different names, reveal them, put them into your hand » (noms tous distincts : vérifié au choix).
  if (
    (m = new RegExp(
      `^search your library for up to ${NUM} ((?:(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker)(?:,? and\\/or |, or |,? or |, )?)+) cards with different names, (reveal them, )?(?:and )?put them (into your hand|onto the battlefield)$`,
      "i",
    ).exec(s)) &&
    typeof amount(m[1]!) === "number"
  ) {
    const types = m[2]!.toLowerCase().split(/,? and\/or |, or |,? or |, /).map((t) => t.trim()).filter(Boolean);
    result.effects.push({ type: "search", types, to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: !!m[3], count: amount(m[1]!) as number, differentNames: true });
    return true;
  }
  // Moonsilver Key : « Search your library for an artifact card with a mana ability or a basic land card, reveal it, put it into your hand ».
  if ((m = /^search your library for an? artifact card with a mana ability or a basic land card,( reveal it,)? put it into your hand$/i.exec(s))) {
    result.effects.push({ type: "search", types: ["artifact"], to: "hand", reveal: !!m[1], manaAbility: true, orBasicLand: true });
    return true;
  }
  // Urza's Saga : « Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield » (coût de mana imprimé).
  if ((m = /^search your library for an? artifact card with mana cost (\{\d\}) or (\{\d\}),( reveal it,)? put it (onto the battlefield|into your hand)$/i.exec(s))) {
    result.effects.push({ type: "search", types: ["artifact"], to: /hand/i.test(m[4]!) ? "hand" : "battlefield", reveal: !!m[3], manaCosts: [m[1]!, m[2]!] });
    return true;
  }
  // Scapeshift : « Sacrifice any number of lands. Search your library for up to that many land cards, put them onto the battlefield tapped » (autant que de lands sacrifiés).
  if ((m = /^search your library for up to that many (land|creature|artifact|enchantment) cards, put them onto the battlefield( tapped)?$/i.exec(s)) && result.effects.at(-1)?.type === "sacrificeAny") {
    result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: "battlefield", reveal: false, thatMany: true, ...(m[2] ? { tapped: true } : {}) });
    return true;
  }
  // Imperial Recruiter : « Search your library for a creature card with power 2 or less, reveal it, put it into your hand » (force imprimée).
  if ((m = /^search your library for an? (creature) card with (power|toughness) (\d+) or (less|greater),? (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
    result.effects.push({
      type: "search",
      types: [m[1]!.toLowerCase()],
      to: /hand/i.test(m[6]!) ? "hand" : "battlefield",
      reveal: !!m[5],
      stat: { stat: m[2]!.toLowerCase() as "power" | "toughness", cmp: m[4]!.toLowerCase() === "less" ? "le" : "ge", n: parseInt(m[3]!, 10) },
    });
    return true;
  }
  // Fetchlands, Farseek, Rampant Growth, Cultivate, Land Tax : terrains par type ou sous-type.
  const LAND_WORDS = "(?:basic land|land|(?:basic )?(?:plains|island|swamp|mountain|forest))";
  if (
    (m = new RegExp(
      `^search your library for (an?|up to (?:one|two|three|X)) ((?:${LAND_WORDS})(?:(?:,| or|, or) ${LAND_WORDS})*) cards?( that share a land type)?,? (?:and )?(reveal (?:it|them|those cards), )?(?:then )?put (?:it|that card|them|those cards) (into your hand|onto the battlefield( tapped)?)$`,
      "i",
    ).exec(s))
  ) {
    const words = m[2]!.toLowerCase().split(/,? or |, /).map((w) => w.trim()).filter(Boolean);
    // Bant Panorama : « a basic Forest, Plains, or Island card » : « basic » porte sur toute la liste.
    const basic = words[0]!.startsWith("basic ");
    const types = words.every((w) => w === "basic land") ? ["land"] : words.map((w) => w.replace(/^basic /, ""));
    // Sporocyst : « up to X basic land cards » (le X de la capacité, lu à la résolution).
    const upToX = /^up to X$/.test(m[1]!);
    const n = /^up to/i.test(m[1]!) && !upToX ? (amount(m[1]!.split(" ").at(-1)!) as number) : 1;
    result.effects.push({
      type: "search",
      types,
      to: /hand/i.test(m[5]!) ? "hand" : "battlefield",
      reveal: !!m[4],
      ...(m[6] ? { tapped: true } : {}),
      ...(m[3] ? { sameLandType: true } : {}),
      ...(basic ? { basic: true } : {}),
      ...(n > 1 ? { count: n } : {}),
      ...(upToX ? { countAmount: "X" as const } : {}),
    });
    return true;
  }
  // Ugin, Eye of the Storms : « Search your library for any number of colorless nonland cards, exile them, then shuffle. Until end of turn, you may cast those cards without paying their mana costs. »
  if ((m = /^search your library for any number of (colorless )?(nonland|creature|artifact|enchantment|planeswalker|instant|sorcery) cards, exile them$/i.exec(s))) {
    result.effects.push({ type: "search", types: [m[2]!.toLowerCase()], to: "exile", reveal: false, faceUp: true, anyNumber: true, ...(m[1] ? { colorless: true } : {}) });
    return true;
  }
  // « Until end of turn, you may cast those cards without paying their mana costs » : les cartes exilées par la recherche précédente (permission jusqu'à la fin du tour).
  if (/^until end of turn, you may cast (?:those|the exiled) cards without paying their mana costs$/i.test(s) && result.effects.some((e) => e.type === "search" && e.to === "exile")) {
    result.effects.push({ type: "playExiledFree", lands: false, thisTurn: true });
    return true;
  }
  // The World Tree : « Search your library for any number of God cards, put them onto the battlefield, then shuffle. »
  // Nissa, Who Shakes the World : « Search your library for any number of Forest cards, put them onto the battlefield tapped, then shuffle. »
  if ((m = /^search your library for any number of (creature|artifact|enchantment|planeswalker|[A-Z][a-z]+) cards, put them (into your hand|onto the battlefield)( tapped)?$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && !(m[3] && /hand/i.test(m[2]!))) {
    result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[2]!) ? "hand" : "battlefield", reveal: false, anyNumber: true, ...(m[3] ? { tapped: true } : {}) });
    return true;
  }
  // Traverse the Outlands : « … where X is the greatest power among creatures you control. Put those cards onto the battlefield tapped, then shuffle. » (sans « reveal »).
  // Oreskos Explorer : « Search your library for up to X Plains cards, where X is the number of players who control more lands than you.
  // Reveal those cards, put them into your hand, then shuffle. »
  if ((m = /^search your library for up to X ((?:basic )?(?:land|plains|island|swamp|mountain|forest)) cards, where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, -1);
    const next = /^(?:reveal (?:those cards|them), (?:then )?)?put (?:them|those cards) (into your hand|onto the battlefield( tapped)?)(?:, then shuffle)?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
    if (q && next) {
      const word = m[1]!.toLowerCase();
      result.effects.push({ type: "search", types: [word.replace(/^basic /, "")], to: /hand/i.test(next[1]!) ? "hand" : "battlefield", reveal: /^reveal/i.test(sentences[sentences.indexOf(sentence) + 1] ?? ""), countAmount: q, ...(/^basic /.test(word) ? { basic: true } : {}), ...(next[2] ? { tapped: true } : {}) });
      followUps.push(/^(?:reveal (?:those cards|them), (?:then )?)?put (?:them|those cards) (?:into your hand|onto the battlefield(?: tapped)?)$/i);
      return true;
    }
  }
  // Circuitous Route : « Search your library for up to two basic land cards and/or Gate cards, put them onto the battlefield tapped ».
  if ((m = /^search your library for up to (two|three) basic land cards and\/or ([A-Z][a-z]+) cards, put them onto the battlefield( tapped)?$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
    result.effects.push({ type: "search", types: ["land"], basic: true, orTypes: [m[2]!.toLowerCase()], to: "battlefield", reveal: false, count: amount(m[1]!) as number, ...(m[3] ? { tapped: true } : {}) });
    return true;
  }
  // Krosan Verge : « Search your library for a Forest card and a Plains card, put them onto the battlefield tapped » (une recherche par carte).
  if ((m = /^search your library for an? (plains|island|swamp|mountain|forest) card and an? (plains|island|swamp|mountain|forest) card, put them onto the battlefield( tapped)?$/i.exec(s))) {
    for (const t of [m[1]!, m[2]!]) result.effects.push({ type: "search", types: [t.toLowerCase()], to: "battlefield", reveal: false, ...(m[3] ? { tapped: true } : {}) });
    return true;
  }
  // Archdruid's Charm : « Search your library for a creature or land card and reveal it. Put it onto the battlefield tapped if it's a land card.
  // Otherwise, put it into your hand. »
  if (
    (m = /^search your library for an? ([a-z]+(?: or [a-z]+)*) card and reveal it$/i.exec(s)) &&
    /^put it onto the battlefield tapped if it's a land card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^otherwise, put it into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
  ) {
    const types = m[1]!.toLowerCase().split(" or ");
    if (types.includes("land") && types.every((t) => ["artifact", "creature", "enchantment", "land", "planeswalker", "instant", "sorcery", "battle"].includes(t))) {
      result.effects.push({ type: "search", types, to: "hand", reveal: true, landToBattlefieldTapped: true });
      followUps.push(/^put it onto the battlefield tapped if it's a land card$/i, /^otherwise, put it into your hand$/i);
      return true;
    }
  }
  // Field of Ruin : « Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles. »
  if ((m = /^each player searches their library for a basic land card, puts it onto the battlefield( tapped)?$/i.exec(s))) {
    result.effects.push({ type: "searchEachBasic", ...(m[1] ? { tapped: true } : {}) });
    if (/^(?:then )?shuffles\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) followUps.push(/^(?:then )?shuffles$/i);
    return true;
  }
  // Fertilid : « Target player searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles. »
  if ((m = /^target player searches their library for (a|up to two|up to three) basic land cards?, puts? (?:it|them) onto the battlefield( tapped)?$/i.exec(s))) {
    const t = target({ label: "joueur", player: true });
    const n = /two/i.test(m[1]!) ? 2 : /three/i.test(m[1]!) ? 3 : 1;
    result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", reveal: false, who: { target: t }, ...(n > 1 ? { count: n } : {}), ...(m[2] ? { tapped: true } : {}) });
    if (/^(?:then )?shuffles\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "shuffle", who: { target: t } });
      followUps.push(/^(?:then )?shuffles$/i);
    }
    return true;
  }
  // Harvest Season : « Search your library for up to X basic land cards, where X is the number of tapped creatures you control, put those cards onto the battlefield tapped ».
  if ((m = /^search your library for up to X basic land cards, where X is (.+?),? put those cards onto the battlefield( tapped)?$/i.exec(s))) {
    const q = quantityOf(m[1]!, -1);
    if (q && typeof q === "object") {
      result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", reveal: true, countAmount: q, ...(m[2] ? { tapped: true } : {}) });
      return true;
    }
  }
  if ((m = /^search your library for up to (two|three) basic land cards, reveal those cards, put one onto the battlefield tapped and the others? into your hand$/i.exec(s))) {
    result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", tapped: true, reveal: true, count: amount(m[1]!) as number, split: true });
    return true;
  }
  // Mogg Fanatic… : « Flip a coin. If you lose the flip, ~ deals 1 damage to you. » est lu d'un bloc (`coinFlipDamage`).
  if (/^flip a coin$/i.test(s) && /^if you lose the flip, ~ deals \d+ damage to you\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) return true;
  if ((m = /^if you lose the flip, ~ deals (\d+) damage to you$/i.exec(s))) {
    result.effects.push({ type: "coinFlipDamage", amount: parseInt(m[1]!, 10) });
    return true;
  }
  // Path to Exile : « Its controller may search their library for a basic land card, put that card onto the battlefield tapped ».
  // Demolition Field : « That land's controller may search … ».
  if ((m = /^(?:its|that (?:land|creature|permanent)'s) controller may search their library for an? (basic land|land) card, put (?:it|that card) onto the battlefield( tapped)?$/i.exec(s)) && result.targets.length > 0) {
    result.effects.push({ type: "search", may: true, types: ["land"], to: "battlefield", reveal: true, who: { controllerOf: result.targets.length - 1 }, ...(/^basic/i.test(m[1]!) ? { basic: true } : {}), ...(m[2] ? { tapped: true } : {}) });
    return true;
  }
  // Demolition Field : « You may search your library for a basic land card, put it onto the battlefield, then shuffle. » (701.23b : chercher
  // peut ne rien trouver, le mélange a lieu même si le joueur ne prend rien ; refuser de chercher évite le mélange : `may`).
  if ((m = /^you may (search your library(?: and\/or graveyard)? for .+)$/i.exec(s))) {
    const r = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`, cardName);
    if (r.unknown.length === 0 && r.targets.length === 0 && r.effects.length > 0 && r.effects.every((e) => e.type === "search")) {
      result.effects.push(...r.effects.map((e) => ({ ...e, may: true }) as Effect));
      return true;
    }
  }
  if (/^shuffle$/i.test(s)) {
    const last = result.effects.at(-1);
    result.effects.push({ type: "shuffle", ...(last?.type === "search" && last.who ? { who: last.who } : {}), ...(last?.type === "search" && last.ifPaid ? { ifPaid: true } : {}) });
    return true;
  }
  // Brokers Hideout et les terrains du même cycle : « …, then shuffle and you gain 1 life. »
  if ((m = /^shuffle and you gain (\d+) life$/i.exec(s)) && result.effects.at(-1)?.type === "search") {
    const last = result.effects.at(-1) as { who?: Who };
    result.effects.push({ type: "shuffle", ...(last.who ? { who: last.who } : {}) }, { type: "life", who: "you", amount: parseInt(m[1]!, 10) });
    return true;
  }
  return false;
}
