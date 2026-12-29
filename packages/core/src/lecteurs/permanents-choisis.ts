import { NUM } from "../text.js";
/**
 * Permanents choisis à la résolution
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « Choose exactly two creatures you control. » (Spry and Mighty),
 * « For each opponent, choose an artifact or land that player controls. » (Ultimate Magic: Meteor) : un choix sans ciblage (608.2d), puis les phrases sur
 * « the chosen creatures / permanents », relues par les autres lecteurs avec un groupe « … in question » (`PermanentFilter.objets` : « choisis »).
 * Effet produit en propre : `choisirPermanents`.
 */
import { amount, parsePermanentFilter } from "../effects-filters.js";
import type { Lecteur } from "./contexte.js";
import { relire } from "./face-a-face.js";

export function lirePermanentsChoisis(autres: () => readonly Lecteur[]): Lecteur {
  return (c) => {
    const { s, result } = c;
    let m: RegExpExecArray | null;
    if ((m = new RegExp(`^choose exactly ${NUM} ([^.,]+ you control)$`, "i").exec(s))) {
      const n = amount(m[1]!);
      const filter = parsePermanentFilter(m[2]!);
      if (typeof n !== "number" || !filter) return false;
      result.effects.push({ type: "choisirPermanents", filter, count: n });
      return true;
    }
    // Mount Doom : « Choose up to two creatures, then destroy the rest » : sans ciblage, chez tous les joueurs ; le reste est détruit.
    const suite = c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "";
    if ((m = new RegExp(`^choose up to ${NUM} creatures$`, "i").exec(s)) && /^(?:then )?destroy the rest\.?$/i.test(suite)) {
      const n = amount(m[1]!);
      if (typeof n !== "number") return false;
      const filter = parsePermanentFilter("creatures")!;
      result.effects.push({ type: "choisirPermanents", filter, count: n, tous: true }, { type: "destroyAll", filter, exceptChosen: true });
      c.followUps.push(/^(?:then )?destroy the rest$/i);
      return true;
    }
    if ((m = /^for each opponent, choose (?:an?|target)? ?([^.,"]+?) that (?:player|opponent) controls$/i.exec(s)) && !/\btarget\b/i.test(s)) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter || filter.controller) return false;
      result.effects.push({ type: "choisirPermanents", filter, count: 1, parAdversaire: true });
      return true;
    }
    // « The chosen … » ne se lit que si un effet de la même résolution les a choisis.
    if (!result.effects.some((e) => e.type === "choisirPermanents") || !/\bthe chosen (?:creatures|permanents)\b/i.test(s) || /["•]/.test(s)) return false;
    const phrase = s
      .replace(/\bthe difference between the chosen creatures' powers\b/i, "the difference between the powers in question")
      .replace(/\bthe chosen (creatures|permanents)\b(?!')/gi, "chosen $1 in question");
    // « You draw X cards and the chosen creatures get +X/+X …, where X is Q » : deux instructions, le même X.
    if ((m = /^you draw X cards and (.+), where X is (.+)$/i.exec(phrase))) return relire(c, `Draw X cards, where X is ${m[2]!}`, autres) && relire(c, `${m[1]!}, where X is ${m[2]!}`, autres);
    return relire(c, phrase, autres) || relire(c, phrase.replace(/\b(chosen (?:creatures|permanents) in question)/i, "all $1"), autres);
  };
}
