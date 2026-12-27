/**
 * Choix faits à la résolution, sans cible, parmi les permanents de la table ou les cartes révélées par les adversaires.
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`). Machinations : My Will Is Irresistible,
 * Running Is Useless, Nature Demands an Offering, Dance, Pathetic Marionette, My Wish Is Your Command. Puis les effets sur la main et la
 * bibliothèque de chaque joueur : Your Nightmares Are Delicious, Your Plans Mean Nothing, A Premonition of Your Demise, I Call on the
 * Ancient Magics, Only I Know What Awaits.
 * Effets produits : `gainChosenExceptOne`, `destroyDifferentMv`, `chosenToLibraryTop`, `revealUntilEachPick`, `castFree`, `discardPlayers`,
 * `drawIfFewDiscarded`, `discardHandDraw`, `revealTopToHand`, `reflexive`, `searchHands`, `putFromHandPerType`, `eachRevealPermanent`,
 * `copyCommander`, `copyTargetsFill`, `reanimateTargets` (Chaos Is My Plaything, I Am Never Alone, Your Own Face Mocks You, The Dead Shall Serve), `manaTapUntilNextTurn`,
 * `facePiles`, `redistributeLife` (A Display of My Dark Power, Choose Your Demise, You Live Only Because I Will It).
 */
import { manaTapEffect } from "../mana.js";
import { parsePermanentFilter, playerTarget } from "../effects-filters.js";
import { parseCopyExcept } from "../effects-helpers.js";
import { graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

export function lireChoixTable(c: Lecture): boolean {
  const { result, sentences, sentence, followUps, s } = c;
  const next = (n: number) => (sentences[sentences.indexOf(sentence) + n] ?? "").trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // My Will Is Irresistible : « choose up to three nonland permanents you don't control. Target opponent chooses one of those permanents. You gain control of the rest. »
  if ((m = /^choose up to (two|three|four|five) (.+) you don't control$/i.exec(s)) && /^target opponent chooses one of those permanents$/i.test(next(1)) && /^you gain control of the rest$/i.test(next(2))) {
    const filter = parsePermanentFilter(m[2]!);
    if (!filter) return false;
    result.effects.push({ type: "gainChosenExceptOne", target: c.target(playerTarget("target opponent")), max: NUMBER_WORDS[m[1]!.toLowerCase()]!, filter });
    followUps.push(/^target opponent chooses one of those permanents$/i, /^you gain control of the rest$/i);
    return true;
  }
  // Running Is Useless : « choose any number of creatures with different mana values. Destroy those creatures. »
  if ((m = /^choose any number of (.+) with different mana values$/i.exec(s)) && /^destroy those (?:creatures|permanents)$/i.test(next(1))) {
    const filter = parsePermanentFilter(m[1]!);
    if (!filter) return false;
    result.effects.push({ type: "destroyDifferentMv", filter });
    followUps.push(/^destroy those (?:creatures|permanents)$/i);
    return true;
  }
  // Nature Demands an Offering : « target opponent chooses a creature you don't control and puts it on top of its owner's library, then repeats this process for an
  // artifact, an enchantment, and a land. Then the owner of each permanent chosen this way shuffles. » (la phrase est coupée à « , then »).
  if ((m = /^target opponent chooses an? (\w+) you don't control and puts it on top of its owner's library$/i.exec(s)) && /^then the owner of each permanent chosen this way shuffles$/i.test(next(2))) {
    const again = /^repeats this process for (.+)$/i.exec(next(1));
    const words = [m[1]!, ...(again?.[1]!.split(/, and |, | and /) ?? []).map((w) => w.replace(/^an? /i, ""))];
    if (!again || !words.every((w) => /^(?:creature|artifact|enchantment|land|planeswalker)$/i.test(w))) return false;
    result.effects.push({ type: "chosenToLibraryTop", target: c.target(playerTarget("target opponent")), types: words.map((w) => w.toLowerCase()) });
    followUps.push(/^repeats this process for .+$/i, /^then the owner of each permanent chosen this way shuffles$/i);
    return true;
  }
  // Dance, Pathetic Marionette : « each opponent reveals cards from the top of their library until they reveal a creature card. Choose one of the revealed creature cards
  // and put it onto the battlefield under your control. Put all other cards revealed this way into their owners' graveyards. »
  if ((m = /^each opponent reveals cards from the top of their library until they reveal an? (creature|artifact|enchantment|land|planeswalker) card$/i.exec(s))) {
    const type = m[1]!.toLowerCase();
    const pick = new RegExp(`^choose one of the revealed ${type} cards and put it onto the battlefield under your control$`, "i");
    const rest = /^put all other cards revealed this way into their owners' graveyards$/i;
    if (!pick.test(next(1)) || !rest.test(next(2))) return false;
    result.effects.push({ type: "revealUntilEachPick", cardType: type });
    followUps.push(pick, rest);
    return true;
  }
  // My Wish Is Your Command : « each opponent reveals their hand. You may choose a noncreature, nonland card revealed this way and cast it without paying its mana cost. »
  const prev = result.effects.at(-1);
  if ((m = /^you may choose an? ((?:non\w+, )*non\w+) card revealed this way and cast it without paying its mana cost$/i.exec(s)) && prev?.type === "revealHand" && prev.who === "opponents") {
    const notTypes = m[1]!.split(", ").map((w) => w.replace(/^non/i, "").toLowerCase()).filter((w) => w !== "land");
    if (!notTypes.every((w) => /^(?:creature|artifact|enchantment|planeswalker|instant|sorcery)$/.test(w))) return false;
    result.effects.push({ type: "castFree", from: "opponentsHands", filter: { notTypes } });
    return true;
  }
  // Your Nightmares Are Delicious : « each opponent who has more than five cards in hand discards cards equal to the difference. Then if fewer than three cards were
  // discarded this way, you draw three cards. »
  const num = (w: string) => NUMBER_WORDS[w.toLowerCase()];
  if ((m = /^each opponent who has more than (\w+) cards in hand discards cards equal to the difference$/i.exec(s)) && num(m[1]!) !== undefined) {
    result.effects.push({ type: "discardPlayers", who: "opponents", count: 0, downTo: num(m[1]!)! });
    const draw = /^then if fewer than (\w+) cards were discarded this way, you draw (\w+) cards$/i.exec(next(1));
    if (draw && num(draw[1]!) !== undefined && num(draw[2]!) !== undefined) {
      result.effects.push({ type: "drawIfFewDiscarded", fewerThan: num(draw[1]!)!, count: num(draw[2]!)! });
      followUps.push(/^then if fewer than \w+ cards were discarded this way, you draw \w+ cards$/i);
    }
    return true;
  }
  // Your Plans Mean Nothing : « any number of target players each discard their hands. Each opponent draws cards equal to the number of cards that player discarded minus one.
  // Then if you discarded a card this way, draw seven cards. »
  if (/^any number of target players each discard their hands?$/i.test(s) && /^each opponent draws cards equal to the number of cards that player discarded minus one$/i.test(next(1))) {
    const own = /^then if you discarded a card this way, draw (\w+) cards$/i.exec(next(2));
    if (!own || num(own[1]!) === undefined) return false;
    result.effects.push({ type: "discardHandDraw", who: { targetsFrom: c.target({ label: "joueur", player: true, anyNumber: true, distinct: true }) }, minus: 1, selfDraw: num(own[1]!)! });
    followUps.push(/^each opponent draws cards equal to the number of cards that player discarded minus one$/i, /^then if you discarded a card this way, draw \w+ cards$/i);
    return true;
  }
  // A Premonition of Your Demise : « reveal the top two cards of your library and put them into your hand. When you reveal one or more nonland cards this way,
  // ~ deals damage equal to their total mana value to any target. » (capacité réflexe, 603.12).
  if ((m = /^reveal the top (\w+) cards of your library and put them into your hand$/i.exec(s)) && num(m[1]!) !== undefined) {
    result.effects.push({ type: "revealTopToHand", count: num(m[1]!)! });
    return true;
  }
  if ((m = /^when you reveal one or more nonland cards this way, (.+)$/i.exec(s)) && prev?.type === "revealTopToHand") {
    const effects = parseSpellEffects(`${m[1]!.replace(/\bdeals damage equal to their total mana value\b/i, "deals that much damage")}.`, "~");
    if (effects.unknown.length > 0) return false;
    result.effects.push({ type: "reflexive", effects, revealedNonland: true });
    return true;
  }
  // I Call on the Ancient Magics : « each other player searches their library for a card, reveals it, and puts it into their hand. Then you search your library for two cards
  // and put them into your hand. Each player shuffles. »
  if (/^each other player searches their library for a card, reveals it, and puts it into their hand$/i.test(s) && /^each player shuffles$/i.test(next(2))) {
    const own = /^then you search your library for (\w+) cards and put them into your hand$/i.exec(next(1));
    if (!own || num(own[1]!) === undefined) return false;
    result.effects.push({ type: "searchHands", others: 1, you: num(own[1]!)! });
    followUps.push(/^then you search your library for \w+ cards and put them into your hand$/i, /^each player shuffles$/i);
    return true;
  }
  // Only I Know What Awaits : « for each card type among permanents your opponents control, you may put a permanent card of that type from your hand onto the battlefield. »
  if (/^for each card type among permanents your opponents control, you may put a permanent card of that type from your hand onto the battlefield$/i.test(s)) {
    result.effects.push({ type: "putFromHandPerType" });
    return true;
  }
  // Chaos Is My Plaything : « Then each player reveals cards from the top of their library until they reveal a permanent card, puts it onto the battlefield, and puts the rest … »
  if (/^(?:then )?each player reveals cards from the top of their library until they reveal a permanent card, puts it onto the battlefield, and puts the rest on the bottom of their library in a random order$/i.test(s)) {
    result.effects.push({ type: "eachRevealPermanent" });
    return true;
  }
  // I Am Never Alone : « create a token that's a copy of your commander, except it's not legendary. »
  if ((m = /^create a token that's a copy of your commander(?:, except (.+))?$/i.exec(s))) {
    const except = m[1] ? parseCopyExcept(m[1]) : undefined;
    if (m[1] && !except) return false;
    result.effects.push({ type: "copyCommander", ...(except ? { except } : {}) });
    return true;
  }
  // Your Own Face Mocks You : « choose up to two target creatures your opponents control. For each one, create a token that's a copy of it. If you created fewer than two tokens
  // this way, create a number of 4/4 colorless Scarecrow artifact creature tokens with vigilance equal to the difference. »
  if (/^for each one, create a token that's a copy of it$/i.test(s) && result.targets.length > 0 && result.effects.length === 0 && result.targets.every((t) => t.permanent)) {
    const fill = /^if you created fewer than (\w+) tokens this way, create a number of (.+) equal to the difference$/i.exec(next(1));
    const token = fill ? parseSpellEffects(`Create two ${fill[2]!}.`, "~") : undefined;
    if (!fill || num(fill[1]!) === undefined || token?.unknown.length !== 0 || token.effects.length !== 1 || token.effects[0]!.type !== "token") return false;
    result.effects.push({ type: "copyTargetsFill", first: 0, total: num(fill[1]!)!, fill: token.effects[0]! });
    followUps.push(/^if you created fewer than \w+ tokens this way, create a number of .+ equal to the difference$/i);
    return true;
  }
  // The Dead Shall Serve : « for each opponent, put up to one target creature card from that player's graveyard onto the battlefield under your control.
  // Each of those creatures attacks its owner each combat if able. »
  if ((m = /^for each opponent, (you may )?put up to one target (.+? card) from that player's graveyard onto the battlefield under your control$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!} from an opponent's graveyard`);
    if (!filter) return false;
    const attackOwner = /^each of those creatures attacks its owner each combat if able$/i.test(next(1));
    result.effects.push({ type: "reanimateTargets", first: c.target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, perOpponent: true }), ...(m[1] ? { may: true as const } : {}), ...(attackOwner ? { attackOwner } : {}) });
    if (attackOwner) followUps.push(/^each of those creatures attacks its owner each combat if able$/i);
    return true;
  }
  // A Display of My Dark Power : « until your next turn, whenever a player taps a land for mana, that player adds one mana of any type that land produced. »
  if ((m = /^until your next turn, (whenever .+ for mana, .+)$/i.exec(s))) {
    const effect = manaTapEffect(`${m[1]!}.`);
    if (!effect) return false;
    result.effects.push({ type: "manaTapUntilNextTurn", effect });
    return true;
  }
  // Choose Your Demise : « look at the top four cards of your library and separate them into a face-down pile and a face-up pile. An opponent chooses one of those piles.
  // Put the cards in that pile into your hand and the rest on the bottom of your library in any order. » ; Riddles in the Dark : « … Put that pile into your hand and the other into your graveyard. »
  if ((m = /^look at the top (\w+) cards of your library and separate them into a face-down pile and a face-up pile$/i.exec(s))) {
    const rest = /^(?:put the cards in that pile into your hand and the rest on the bottom of your library in any order|put that pile into your hand and the other into your graveyard)$/i;
    if (num(m[1]!) === undefined || !/^an opponent chooses one of (?:those|the) piles$/i.test(next(1)) || !rest.test(next(2))) return false;
    result.effects.push({ type: "facePiles", count: num(m[1]!)!, ...(/graveyard$/i.test(next(2)) ? { rest: "graveyard" as const } : {}) });
    followUps.push(/^an opponent chooses one of (?:those|the) piles$/i, rest);
    return true;
  }
  // Afterlife from the Loam : « For each player, choose up to one target creature card in that player's graveyard. Put those cards onto the battlefield under your control. They're Zombies in addition to their other types. »
  if ((m = /^for each player, choose up to one target (.+? card) (?:in|from) that player's graveyard$/i.exec(s)) && /^put those cards onto the battlefield under your control$/i.test(next(1))) {
    const filter = parseGraveyardTarget(`target ${m[1]!} from a graveyard`);
    if (!filter) return false;
    const types = /^they're ([A-Z][a-z]+?)s in addition to their other (?:creature )?types$/i.exec(next(2));
    result.effects.push({ type: "reanimateTargets", first: c.target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, perPlayer: true }), ...(types ? { creatureTypes: [types[1]!] } : {}) });
    followUps.push(/^put those cards onto the battlefield under your control$/i);
    if (types) followUps.push(/^they're .+ in addition to their other (?:creature )?types$/i);
    return true;
  }
  // You Live Only Because I Will It : « you may redistribute any number of life totals » (le « may » : garder les totaux tels quels).
  if (/^(?:you may )?redistribute any number of life totals$/i.test(s)) {
    result.effects.push({ type: "redistributeLife" });
    return true;
  }
  return false;
}
