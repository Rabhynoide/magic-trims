/**
 * « Ne peut pas être bloquée » : les tournures que le bonus temporaire (`effects-pump.ts`) ne lit pas telles quelles (509.1b)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS`) : l'hôte d'une Aura ou d'un Équipement, « ~ and target Frog … » (Tatsunari),
 * « choose up to one target creature. That creature … » (Atomic Microsizer), la couleur choisie d'abord (Sungold Sentinel), un groupe de X cibles (Agility Bobblehead),
 * « Destroy it (and this creature) at end of combat » après une cible (Goblin Sappers).
 * Effets produits : `pumpAttached`, `pumpSelf`, `pumpTarget`, `setBasePT`, `destroyEvent`.
 */
import { offsetTargets } from "../effects-match.js";
import { parseSpellEffects } from "../effects.js";
import { CANT_BE_BLOCKED, CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE, HEXPROOF_COLOR_OF_CHOICE } from "../text.js";
import type { Lecture } from "./contexte.js";

/** Relit la phrase sous une autre forme, à la suite des cibles déjà lues ; faux si une partie n'est pas comprise. */
function relire(c: Lecture, texte: string): boolean {
  const lu = parseSpellEffects(texte.charAt(0).toUpperCase() + texte.slice(1), c.cardName);
  if (lu.unknown.length > 0 || lu.effects.length === 0) return false;
  const base = c.result.targets.length;
  c.result.targets.push(...lu.targets);
  c.result.effects.push(...lu.effects.map((e) => offsetTargets(e, base)));
  return true;
}

export function lireImblocables(c: Lecture): boolean {
  const { s, result, sentences, sentence, followUps } = c;
  const suivante = (sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // (Wings of Hubris : « Sacrifice it … » désigne ensuite la créature équipée, pas l'Équipement déjà sacrifié : non lu.)
  if (/^(?:equipped|enchanted) creature can't be blocked this turn$/i.test(s) && !/^sacrifice it\b/i.test(suivante)) {
    result.effects.push({ type: "pumpAttached", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
    return true;
  }
  // Tatsunari, Toad Rider : la source et une cible, la même restriction pour chacune.
  if ((m = /^~ and (target [^,]+?) (can't be blocked this turn(?: except by [^.]+)?)$/i.exec(s))) return relire(c, `~ ${m[2]!}. ${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} ${m[2]!}.`);
  // Atomic Microsizer : la cible est choisie dans une première phrase, et la seconde ne parle que d'elle.
  if ((m = /^choose (up to one target creature)$/i.exec(s))) {
    const suite = /^that creature (can't be blocked this turn) and (has base power and toughness \d+\/\d+ until end of turn)$/i.exec(suivante);
    if (suite && relire(c, `${m[1]!} ${suite[2]!}. It ${suite[1]!}.`)) {
      followUps.push(/^that creature can't be blocked this turn and has base power and toughness \d+\/\d+ until end of turn$/i);
      return true;
    }
  }
  // Sungold Sentinel : une seule couleur, choisie à la résolution (608.2d), pour les deux capacités.
  const COULEUR = /^~ gains hexproof from that color until end of turn and can't be blocked by creatures of that color this turn$/i;
  if (/^choose a color$/i.test(s) && COULEUR.test(suivante)) {
    result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [HEXPROOF_COLOR_OF_CHOICE, CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE] });
    followUps.push(COULEUR);
    return true;
  }
  // Agility Bobblehead : « Up to X target creatures you control each gain haste until end of turn and can't be blocked this turn except by …, where X is … (as you activate this ability) ».
  if ((m = /^(up to X target creatures [^,]*?each gain [a-z]+ until end of turn) and can't be blocked this turn except by ([^,]+)(, where X is [^,]+?)(?: as you activate this ability)?$/i.exec(s))) {
    const lu = parseSpellEffects(`${m[1]!}${m[3]!}.`, c.cardName);
    const restriction = parseSpellEffects(`Target creature can't be blocked this turn except by ${m[2]!}.`, c.cardName).effects[0];
    const e = lu.effects[0];
    if (lu.unknown.length === 0 && lu.effects.length === 1 && e?.type === "pumpTarget" && restriction?.type === "pumpTarget" && restriction.keywords.length > 0) {
      const base = result.targets.length;
      result.targets.push(...lu.targets);
      result.effects.push(offsetTargets({ ...e, keywords: [...e.keywords, ...restriction.keywords] }, base));
      return true;
    }
  }
  // Goblin Sappers : « Target creature … this turn. Destroy it (and ~) at end of combat » : la créature ciblée, pas celle d'un événement (603.7).
  if ((m = /^destroy (?:it|that creature)( and ~)? at end of combat$/i.exec(s)) && result.targets.at(-1)?.permanent?.types.includes("creature")) {
    result.effects.push({ type: "destroyEvent", atEndOfCombat: true, target: result.targets.length - 1, ...(m[1] ? { andSelf: true } : {}) });
    return true;
  }
  return false;
}
