/** Cartes Commander manquantes, lot S2 : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`). */
import type { StaticAbility } from "../statics-types.js";

type Lire = (ligne: string) => StaticAbility | null;

export function lireStatiqueManquantesS2(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Lorehold : « Each instant and sorcery card in your hand has miracle {2}. »
  if ((m = /^each instant and sorcery card in your hand has miracle ((?:\{[^}]+\})+)$/i.exec(l))) return [{ kind: "grantMiracle", type: "(?:instant|sorcery)", reduce: 0, mana: m[1]! }];
  // Telepathy.
  if (/^your opponents play with their hands revealed$/i.test(l)) return [{ kind: "mainsRevelees", adversaires: true }];
  // Lantern of Insight.
  if (/^players play with the top card of their libraries revealed$/i.test(l)) return [{ kind: "topRevealed", tous: true }];
  // Sanctum Lurker (704.5i ne s'applique pas).
  if (/^planeswalkers you control aren't put into their owners' graveyards for having 0 loyalty$/i.test(l)) return [{ kind: "loyauteNulleGardee" }];
  // Yasharn (118.3).
  if (/^players can't pay life or sacrifice nonland permanents to cast spells or activate abilities$/i.test(l)) return [{ kind: "cantPayCosts", life: true, sacrificeCreatures: true, sacrificeNonland: true }];
  // Phyrexian Censor.
  if ((m = /^each player can't cast more than one non-([A-Z][a-z]+) spell each turn$/i.exec(l))) return [{ kind: "oneSpellPerTurn", sauf: m[1]! }];
  // Reidane : « with mana value 4 or greater ».
  if ((m = /^(noncreature spells your opponents cast) with mana value (\d+) or greater (cost \{\d+\} more to cast)$/i.exec(l))) {
    const s = lire(`${m[1]!} ${m[3]!}.`);
    return s?.kind === "costReduction" ? [{ ...s, minManaValue: parseInt(m[2]!, 10) }] : null;
  }
  // Pact Weapon.
  if (/^as long as (?:~|this equipment) is attached to a creature, you don't lose the game for having 0 or less life$/i.test(l)) return [{ kind: "noLoseAtZeroLife", attache: true }];
  // Overwhelming Splendor.
  if (/^enchanted player can't activate abilities that aren't mana abilities or loyalty abilities$/i.test(l)) return [{ kind: "enchanteSansActivees" }];
  return null;
}
