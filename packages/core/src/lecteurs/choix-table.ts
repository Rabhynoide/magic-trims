/**
 * Choix faits à la résolution, sans cible, parmi les permanents de la table ou les cartes révélées par les adversaires.
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`). Machinations : My Will Is Irresistible,
 * Running Is Useless, Nature Demands an Offering, Dance, Pathetic Marionette, My Wish Is Your Command.
 * Effets produits : `gainChosenExceptOne`, `destroyDifferentMv`, `chosenToLibraryTop`, `revealUntilEachPick`, `castFree`.
 */
import { parsePermanentFilter, playerTarget } from "../effects-filters.js";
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
  return false;
}
