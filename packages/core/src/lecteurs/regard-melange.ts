/**
 * Regard, mélange de main, « if you can't »
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : coût supplémentaire « sacrifice a … », regard (scry, look at the top), main mélangée dans la bibliothèque, « if you can't, … », lancer une carte exilée, retour au choix.
 * Effets produits : `scry`, `exchangeWithEventSpell`, `exchangeControlSelf`, `winIfLibraryAtMost`, `spellsUncounterable`, `noMaxHandSize`, `hexproofFromColors`, `draw`, `shuffleHandGraveyard`, `shuffleHandDraw`, `wheelHand`, `counterEventTo`, `exileTop`, `castExiledWithFree`, `castExiledWith`, `returnChoose`, `pumpSelf`.
 */
import { splitPropositions } from "../effects-clauses.js";
import { amount, CARD_TYPES, NUM, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { COPY_COLORS } from "../effects-helpers.js";
import type { Effect } from "../effects-types.js";
import { lisibleAvantEffets } from "../effects-quantities.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { CANT_BE_BLOCKED } from "../text.js";
import type { Lecture } from "./contexte.js";

/** Regard, mélange de main, « if you can't » : coût supplémentaire « sacrifice a … », regard (scry, look at the top), main mélangée dans la bibliothèque, « if you can't, … », lancer une carte exilée, retour au choix. */
export function lireRegardMelange(c: Lecture): boolean {
  const { result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  const additional = /^as an additional cost to cast ~, sacrifice (?:a|an) (.+)$/i.exec(s);
  const sacrificed = additional && parsePermanentFilter(additional[1]!);
  if (sacrificed) {
    result.sacrifice = { ...sacrificed, controller: "you" };
    return true;
  }
  // Kozilek's Command : « Target player scries X, then draws a card. » (la suite « draws a card » est lue ici).
  if ((m = new RegExp(`^(target player|target opponent) scries ${NUM}$`, "i").exec(s)) && !Number.isNaN(amount(m[2]!) as number)) {
    const t = target(playerTarget(m[1]!.toLowerCase()));
    result.effects.push({ type: "scryPlayer", who: { target: t }, count: amount(m[2]!) });
    if (/^draws? a card$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, ""))) {
      result.effects.push({ type: "draw", who: { target: t }, count: 1 });
      followUps.push(/^draws? a card$/i);
    }
    return true;
  }
  // Poison the Cup : « If this spell was foretold, scry 2 » (placé en tête : le regard se fait avant les autres effets, sans conséquence ici).
  if ((m = new RegExp(`^if (?:this spell|~) was foretold, scry ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    result.effects.unshift({ type: "scry", count: amount(m[1]!) as number, ifForetold: true });
    return true;
  }
  // Lim-Dûl's Vault : regarder les N cartes du dessus, autant de fois qu'on veut payer N PV pour les mettre au-dessous et en regarder N autres, puis mélanger et remettre les dernières au-dessus.
  if (
    (m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) &&
    result.effects.length === 0 &&
    typeof amount(m[1]!) === "number"
  ) {
    const n = amount(m[1]!) as number;
    const suivante = (k: number) => sentences[sentences.indexOf(sentence) + k] ?? "";
    const suite = /^as many times as you choose, you may pay (\d+) life, put those cards on the bottom of your library in any order\.?$/i.exec(suivante(1));
    const encore = /^look at the top (\w+) cards of your library\.?$/i.exec(suivante(2));
    if (suite && encore && amount(encore[1]!) === n && /^then shuffle and put the last cards you looked at this way on top in any order\.?$/i.test(suivante(3))) {
      result.effects.push({ type: "lookRepeatPay", count: n, life: parseInt(suite[1]!, 10) });
      followUps.push(/^as many times as you choose, you may pay \d+ life, put those cards on the bottom of your library in any order$/i, /^look at the top \w+ cards of your library$/i, /^then shuffle and put the last cards you looked at this way on top in any order$/i);
      return true;
    }
  }
  // Ponder : « Look at the top three cards of your library, then put them back in any order. You may shuffle. »
  if (
    (m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) &&
    result.effects.length === 0 &&
    /^put them back in any order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    // Soothsaying : « Look at the top X cards of your library, then put them back in any order » (le X de la capacité, `countOf`).
    const n = amount(m[1]!);
    result.effects.push({ type: "scry", count: typeof n === "number" ? n : 0, ...(typeof n === "number" ? {} : { countOf: n }), topOnly: true });
    followUps.push(/^put them back in any order$/i);
    return true;
  }
  // Descendant of Soramaro, Information Dealer : « look at the top X cards of your library, where X is Q, then put them back in any order ».
  if ((m = /^look at the top X cards of your library, where X is (.+)$/i.exec(s)) && result.effects.length === 0 && /^put them back in any order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const n = quantityOf(m[1]!, -1);
    if (n !== null && (n === "hand" || lisibleAvantEffets(n))) {
      result.effects.push({ type: "scry", count: 0, countOf: n, topOnly: true });
      followUps.push(/^put them back in any order$/i);
      return true;
    }
  }
  // Perplexing Chimera : « exchange control of ~ and that spell. If you do, you may choose new targets for the spell. »
  if (/^exchange control of ~ and that spell$/i.test(s)) {
    result.effects.push({ type: "exchangeWithEventSpell" });
    return true;
  }
  // Gilded Drake : « exchange control of ~ and up to one target creature an opponent controls. If you don't or can't make an exchange, sacrifice ~. This ability still resolves if its target becomes illegal. »
  let mx: RegExpExecArray | null;
  if ((mx = /^exchange control of ~ and (up to one )?target (.+)$/i.exec(s))) {
    const f = parsePermanentFilter(mx[2]!);
    if (!f) return false;
    const b = target({ label: permanentLabel(f), permanent: f, ...(mx[1] ? { upTo: true } : {}) });
    result.effects.push({ type: "exchangeControlSelf", b });
    return true;
  }
  const exchanged = result.effects.at(-1);
  if (/^if you don't or can't make an exchange, sacrifice ~$/i.test(s) && exchanged?.type === "exchangeControlSelf" && !exchanged.sacrificeIfNot) {
    exchanged.sacrificeIfNot = true;
    return true;
  }
  if (/^this ability still resolves if its target becomes illegal$/i.test(s) && result.effects.some((e) => e.type === "exchangeControlSelf")) {
    result.resolvesIfTargetIllegal = true;
    return true;
  }
  const swapped = result.effects.at(-1);
  if (/^(?:if you do, )?you may choose new targets for the spell$/i.test(s) && swapped?.type === "exchangeWithEventSpell" && !swapped.newTargets) {
    swapped.newTargets = true;
    return true;
  }
  const given = result.effects.at(-1);
  // Coveted Falcon : « Draw a card for each one they gained control of this way. »
  if (/^draw a card for each one they gained control of this way$/i.test(s) && given?.type === "gainControl" && given.fromIndex && !given.drawPer) {
    given.drawPer = true;
    return true;
  }
  const looked = result.effects.at(-1);
  if (/^you may shuffle$/i.test(s) && looked?.type === "scry" && looked.topOnly && !looked.mayShuffle) {
    looked.mayShuffle = true;
    return true;
  }
  // Surveillance (701.25) : Consider « Surveil 1. Draw a card. » (avant le reste), Price of Fame « Destroy target creature. Surveil 2. » (après).
  if ((m = new RegExp(`^surveil ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const n = amount(m[1]!) as number;
    result.effects.push({ type: "scry", count: n, surveil: true, ...(result.effects.length > 0 ? { after: true } : {}) });
    return true;
  }
  // Thassa's Oracle : « look at the top X cards of your library, where X is your devotion to blue. Put up to one of them on top of your library
  // and the rest on the bottom of your library in a random order. If X is greater than or equal to the number of cards in your library, you win the game. »
  if (
    (m = /^look at the top X cards of your library, where X is (.+)$/i.exec(s)) &&
    result.effects.length === 0 &&
    quantityOf(m[1]!, -1) &&
    /^put up to one of them on top of your library and the rest on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    const x = quantityOf(m[1]!, -1)!;
    result.effects.push({ type: "scry", count: 0, countOf: x, keepOne: true });
    followUps.push(/^put up to one of them on top of your library and the rest on the bottom of your library in a random order$/i);
    if (/^if X is greater than or equal to the number of cards in your library, you win the game\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
      result.effects.push({ type: "winIfLibraryAtMost", amount: x });
      followUps.push(/^if X is greater than or equal to the number of cards in your library, you win the game$/i);
    }
    return true;
  }
  // The Scarab God : « each opponent loses X life and you scry X, where X is the number of Zombies you control » : un seul X, compté
  // à la résolution (608.2h) ; la perte de vie d'abord, le regard ensuite (la résolution attend le choix à la fin).
  if ((m = /^(.+?),? and you (scry|surveil) X, where X is (.+)$/i.exec(s)) && /\bX\b/.test(m[1]!) && result.targets.length === 0 && quantityOf(m[3]!, -1)) {
    const read = c.readAlone(`${m[1]!}, where X is ${m[3]!}`);
    if (read && read.targets.length === 0 && !read.effects.some((e) => e.type === "scry")) {
      result.effects.push(...read.effects, { type: "scry", count: 0, countOf: quantityOf(m[3]!, -1)!, after: true, ...(m[2]!.toLowerCase() === "surveil" ? { surveil: true } : {}) });
      return true;
    }
  }
  // Oath of Jace : « Scry X, where X is the number of planeswalkers you control. »
  if ((m = /^scry X, where X is (.+)$/i.exec(s)) && quantityOf(m[1]!, -1)) {
    result.effects.push({ type: "scry", count: 0, countOf: quantityOf(m[1]!, -1)!, ...(result.effects.length > 0 ? { after: true } : {}) });
    return true;
  }
  // Cerebral Download : « Surveil X, where X is the number of artifacts you control. »
  if ((m = /^surveil X, where X is (.+)$/i.exec(s)) && quantityOf(m[1]!, -1)) {
    result.effects.push({ type: "scry", count: 0, countOf: quantityOf(m[1]!, -1)!, surveil: true, ...(result.effects.length > 0 ? { after: true } : {}) });
    return true;
  }
  if ((m = new RegExp(`^scry ${NUM}$`, "i").exec(s))) {
    const n = amount(m[1]!);
    // Un regard se fait à son tour, où qu'il soit dans le texte (`lancerRegard`).
    if (result.effects.length === 0 && typeof n === "number") result.effects.push({ type: "scry", count: n });
    else if (result.effects.length === 1 && result.effects[0]!.type === "shuffleEventCard" && typeof n === "number") result.effects = [{ type: "scry", count: n, shuffleEventFirst: true }];
    else if (typeof n === "number") result.effects.push({ type: "scry", count: n, after: true });
    else result.unknown.push(sentence);
    return true;
  }
  // Veil of Summer.
  if (/^spells you control can't be countered this turn$/i.test(s)) {
    result.effects.push({ type: "spellsUncounterable" });
    return true;
  }
  // Praetor's Counsel, Enter the Infinite.
  if ((m = /^you have no maximum hand size (for the rest of the game|until your next turn)$/i.exec(s))) {
    result.effects.push({ type: "noMaxHandSize", duration: /game/i.test(m[1]!) ? "forever" : "untilYourNextTurn" });
    return true;
  }
  // Surge of Salvation : « You and permanents you control gain hexproof until end of turn. » (le joueur, puis ses permanents du moment, 611.2c).
  if ((m = /^you (?:and (.+? you control) )?gains? hexproof until end of turn$/i.exec(s))) {
    const filter = m[1] ? parsePermanentFilter(m[1]) : undefined;
    if (!m[1] || filter) {
      result.effects.push({ type: "playerHexproof" });
      if (filter) result.effects.push({ type: "grantAll", filter, keywords: ["hexproof"] });
      return true;
    }
  }
  if ((m = /^you and permanents you control gain hexproof from (\w+)(?: and from (\w+))? until end of turn$/i.exec(s))) {
    const colors = [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COPY_COLORS[c.toLowerCase()]);
    if (colors.every(Boolean)) {
      result.effects.push({ type: "hexproofFromColors", colors: colors as string[] });
      return true;
    }
  }
  if ((m = /^draw a card if an opponent has cast an? (\w+)(?: or (\w+))? spell this turn$/i.exec(s))) {
    const colors = [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COPY_COLORS[c.toLowerCase()]);
    if (colors.every(Boolean)) {
      result.effects.push({ type: "draw", who: "you", count: 1, ifOpponentCast: { colors: colors as string[] } });
      return true;
    }
  }
  if ((m = /^(?:(each player|you) )?shuffles? (?:their|your) (?:hand and graveyard|graveyard and hand) into (?:their|your) library$/i.exec(s))) {
    result.effects.push({ type: "shuffleHandGraveyard", who: /^each/i.test(m[1] ?? "") ? "all" : "you" });
    return true;
  }
  // Winds of Change, Whirlpool Warrior : « Each player shuffles the cards from their hand into their library, then draws that many cards. »
  if ((m = /^(?:(each player|you) )?shuffles? the cards from (?:their|your) hand into (?:their|your) library, then draws? that many cards$/i.exec(s))) {
    result.effects.push({ type: "shuffleHandDraw", who: /^each/i.test(m[1] ?? "") ? "all" : "you" });
    return true;
  }
  if ((m = new RegExp(`^draws? ${NUM} cards?$`, "i").exec(s)) && result.effects.at(-1)?.type === "shuffleHandGraveyard") {
    result.effects.push({ type: "draw", who: (result.effects.at(-1) as Extract<Effect, { type: "shuffleHandGraveyard" }>).who, count: amount(m[1]!) });
    return true;
  }
  if (/^(?:that player|each player) puts the cards in (?:their|his or her) hand on the bottom of (?:their|his or her) library in any order$/i.test(s)) {
    c.wheel = /^each/i.test(s) ? "all" : "event";
    return true;
  }
  if (c.wheel && /^(?:they |that player )?draws? that many cards$/i.test(s)) {
    result.effects.push({ type: "wheelHand", who: c.wheel });
    c.wheel = null;
    return true;
  }
  if (c.wheel) {
    result.unknown.push("puts the cards in their hand on the bottom of their library");
    c.wheel = null;
  }
  // Rust Elemental : « If you can't, tap ~ and you lose 4 life. » (après « sacrifice another artifact »).
  const prev = (c.prev = result.effects.at(-1));
  // Fading (702.32a) : « Remove a fade counter from ~. If you can't, sacrifice it. »
  if (/^if you can't, sacrifice (?:it|~)$/i.test(s) && prev?.type === "counterSelf" && prev.count < 0) {
    prev.orSacrifice = true;
    return true;
  }
  // Plaguecrafter : « Each player who can't discards a card. » (après « each player sacrifices a creature or planeswalker »).
  // Only Blood Ends Your Nightmares : « Then each opponent who didn't sacrifice a creature discards two cards. » (le sacrifice est obligatoire :
  // seul un joueur qui ne le pouvait pas n'a rien sacrifié).
  if ((m = /^(?:then )?each (player|opponent) who (?:can't|didn't sacrifice an? [a-z]+) discards? (a|one|two|three|\d+) cards?$/i.exec(s)) && prev?.type === "sacrificeMany" && prev.who === (m[1]!.toLowerCase() === "player" ? "all" : "opponents")) {
    result.effects.push({ type: "discardPlayers", who: prev.who, count: amount(m[2]!) as number, ifCantSacrifice: true });
    return true;
  }
  if ((m = /^if you can't, (.+)$/i.exec(s)) && prev?.type === "sacrifice" && !prev.orElse) {
    const parts = (splitPropositions(m[1]!) ?? [m[1]!]).map((p) => parseSpellEffects(p.charAt(0).toUpperCase() + p.slice(1), "~"));
    if (parts.every((p) => p.unknown.length === 0 && p.targets.length === 0 && p.effects.length > 0)) {
      prev.orElse = parts.flatMap((p) => p.effects);
      return true;
    }
  }
  // Heroic Sacrifice (capacité donnée) : « put its counters on up to one target creature you control and draw a card ».
  // Star Pupil, Hei Bai : « When this creature dies, put its counters on target creature you control. » (les marqueurs de la dernière information connue).
  if ((m = /^put (?:its|those) counters on (up to one )?target (creature(?: you control)?)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) });
    result.effects.push({ type: "counterEventTo", target: t });
    return true;
  }
  // Scarlet Witch : « Look at the top two cards of your library, then exile them face down. » (les cartes restent liées à la source).
  if ((m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && /^exile them face down\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "exileTop", who: "you", count: amount(m[1]!) as number, faceDown: true, linked: true });
    followUps.push(/^exile them face down$/i);
    return true;
  }
  if ((m = /^(?:then )?you may cast an? (.+?) spells? from among cards exiled with ~ without paying (?:its|their) mana costs?$/i.exec(s))) {
    const types = m[1]!.split(/,? or /i).map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (types.length > 0 && types.every((t) => /^[a-z]+$/.test(t))) {
      // Les cartes du dessus sont exilées avant le choix du sort (elles doivent déjà être exilées pour être proposées).
      const prev = result.effects.at(-1);
      const exileFirst = prev?.type === "exileTop" && prev.linked && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
      if (exileFirst !== undefined) result.effects.pop();
      result.effects.push({ type: "castExiledWithFree", types, ...(exileFirst !== undefined ? { exileFirst } : {}) });
      return true;
    }
  }
  // Nashi, Moon Sage's Scion : « Until end of turn, you may play one of those cards. If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost. »
  if (/^until end of turn, you may play one of those cards$/i.test(s) && /^if you cast a spell this way, pay life equal to its mana value rather than paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    result.effects.push({ type: "playOneExiledPayLife" });
    followUps.push(/^if you cast a spell this way, pay life equal to its mana value rather than paying its mana cost$/i);
    return true;
  }
  // Smirking Spelljacker : « you may cast the exiled card without paying its mana cost » (la carte exilée avec la source).
  // Smuggler's Buggy : une suite « If you do, … » est lue par la brique `castFree` (`lancer-gratuit.ts`).
  if (/^you may cast the exiled card without paying its mana cost$/i.test(s) && !/^if you do, /i.test(c.sentences[c.index + 1] ?? "")) {
    result.effects.push({ type: "castExiledWithFree", types: [] });
    return true;
  }
  // Serpent's Soul-Jar : « Until end of turn, you may cast a creature spell from among cards exiled with this artifact. »
  if ((m = /^until end of turn, you may cast an? ([a-z]+) spells? from among cards exiled with ~$/i.exec(s))) {
    result.effects.push({ type: "castExiledWith", types: [m[1]!.toLowerCase()] });
    return true;
  }
  // Eerie Ultimatum, Seasons Past : « Return any number of permanent cards with different names from your graveyard to the battlefield. », « … cards with different mana values from your graveyard to your hand. »
  if ((m = /^return any number of (?:(permanent|creature|artifact|enchantment|land) )?cards? with different (names|mana values) from your graveyard (to your hand|to the battlefield)$/i.exec(s))) {
    result.effects.push({ type: "returnChoose", kinds: m[1] ? [{ type: m[1].toLowerCase() }] : [], any: /names/i.test(m[2]!) ? "names" : "manaValues", ...(/hand/i.test(m[3]!) ? {} : { to: "battlefield" as const }) });
    return true;
  }
  // Tyvar, Jubilant Brawler : « you may return a creature card with mana value 2 or less from your graveyard to the battlefield. »
  if ((m = /^you may return an? ([a-z]+) card with mana value (\d+) or less from your graveyard to the battlefield$/i.exec(s)) && CARD_TYPES.includes(m[1]!.toLowerCase())) {
    result.effects.push({ type: "returnChoose", kinds: [{ type: m[1]!.toLowerCase() }], to: "battlefield", maxMv: parseInt(m[2]!, 10), optional: true });
    return true;
  }
  // Roots of Wisdom : « return a land card or Elf card from your graveyard to your hand » (au choix, sans cible).
  // Teval : « Then you may return a land card from your graveyard to the battlefield tapped » ; Wreck and Rebuild : « you may put a land card from your graveyard
  // onto the battlefield tapped » ; Tayam : « return a permanent card with mana value 3 or less from your graveyard to the battlefield » (après une meule).
  if ((m = /^(?:then )?(you may )?(return|put) an? (.+?) card( with mana value (\d+) or less)? from your graveyard (to your hand|to the battlefield|onto the battlefield)( tapped)?$/i.exec(s)) && !/^(?:then )?return a creature card from your graveyard to the battlefield( tapped)?$/i.test(s) && (m[2]!.toLowerCase() === "return" ? m[6]!.toLowerCase() !== "onto the battlefield" : m[6]!.toLowerCase() === "onto the battlefield")) {
    const hand = /hand/i.test(m[6]!);
    const kinds = m[3]!.split(/ card or (?:an? )?| or /i).map((w) => (CARD_TYPES.includes(w.toLowerCase()) || w.toLowerCase() === "permanent" ? { type: w.toLowerCase() } : { subtype: w.charAt(0).toUpperCase() + w.slice(1) }));
    if (kinds.every((k) => k.type || /^[A-Za-z]+$/.test(k.subtype!)) && (hand ? !m[7] : true)) {
      result.effects.push({ type: "returnChoose", kinds, ...(hand ? {} : { to: "battlefield" as const }), ...(m[5] ? { maxMv: parseInt(m[5], 10) } : {}), ...(m[7] ? { tapped: true } : {}), ...(m[1] ? { optional: true } : {}) });
      return true;
    }
  }
  if (/^if you can't, draw a card$/i.test(s) && prev?.type === "returnChoose") {
    prev.orDraw = true;
    return true;
  }
  // Kappa Cannoneer : « put a +1/+1 counter on ~. It can't be blocked this turn. » (sans cible : la source).
  if (/^it can't be blocked this turn$/i.test(s) && result.targets.length === 0 && prev) {
    result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
    return true;
  }
  // Armed and Armored : « Choose a Dwarf you control. » puis « Attach any number of Equipment you control to it. »
  if ((m = /^choose an? ([A-Za-z]+) you control$/i.exec(s)) && parsePermanentFilter(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} you control`)) {
    const filter = parsePermanentFilter(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} you control`)!;
    target({ label: permanentLabel(filter), permanent: filter, choice: true, upTo: true });
    return true;
  }
  return false;
}
