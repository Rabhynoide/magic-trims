/**
 * Statiques d'une seule ligne que rien d'autre ne lit (dernier recours de `lireStatiquesEnDernier`) : des variantes « tous les joueurs »,
 * une couleur ou un type de plus, de statiques qui existent déjà. Aucune lecture existante ne change.
 */
import { parseStaticCondition } from "../statics-conditions.js";
import type { StaticAbility } from "../statics-types.js";
import { NUMBER_WORDS } from "../text.js";

type Lire = (ligne: string) => StaticAbility | null;
const COULEUR: Record<string, "W" | "U" | "B" | "R" | "G"> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

export function lireStatiqueRare(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Deeproot Historian : des sous-types au lieu de types.
  if ((m = /^([A-Z][a-z]+)(?: and ([A-Z][a-z]+))? cards in your graveyard have retrace$/.exec(l))) return [{ kind: "graveyardRetrace", what: "sousTypes", sousTypes: [m[1]!, ...(m[2] ? [m[2]] : [])] }];
  // Primal Vigor : quel que soit le joueur.
  if (/^if one or more tokens would be created, twice that many of those tokens are created instead$/i.test(l)) return [{ kind: "tokenDouble", tousJoueurs: true }];
  if ((m = /^if one or more (\S+) counters would be put on a creature, twice that many \1 counters are put on that creature instead$/i.exec(l))) return [{ kind: "counterModify", counter: m[1]!, creature: true, plusOne: false, tousJoueurs: true }];
  // Leyline Tyrant.
  if ((m = /^you don't lose unspent (white|blue|black|red|green) mana as steps and phases end$/i.exec(l))) return [{ kind: "manaGarde", couleur: COULEUR[m[1]!.toLowerCase()]! }];
  // Everlasting Torment (702.80).
  if (/^all damage is dealt as though its source had wither$/i.test(l)) return [{ kind: "toutFletrit" }];
  // Arvinox.
  if ((m = /^~ isn't a creature unless (.+)$/i.exec(l))) {
    const cond = parseStaticCondition(m[1]!);
    return cond && [{ kind: "conditionalSelf", condition: { kind: "not", cond }, power: 0, toughness: 0, keywords: [], notCreature: true }];
  }
  // Dark Impostor, Steward of the Harvest.
  if ((m = /^(~ has|creatures you control have) all activated abilities of all (creature|artifact|land|enchantment) cards exiled with (?:~|it)$/i.exec(l)))
    return [{ kind: "imprintAbilities", activees: { zone: "exileAvecElle", type: m[2]!.toLowerCase() }, ...(/^creatures/i.test(m[1]!) ? { tesCreatures: true as const } : {}) }];
  // Weathered Sentinels.
  if (/^~ can attack players who attacked you during their last turn as though it didn't have defender$/i.test(l)) return [{ kind: "attaqueMalgreDefense" }];
  // Ichor Elixir (901.9b).
  if (/^if you would roll one or more planar dice, instead roll that many planar dice plus one and ignore one(?: of the results)?$/i.test(l)) return [{ kind: "dePlanaireEnPlus" }];
  // Bello : deux familles de permanents, le même effet.
  if ((m = /^(during your turn, )each (non-Equipment artifact) and (non-Aura enchantment) (you control(?: with mana value \d+ or greater)?) is (an? .+)$/i.exec(l))) {
    const deux = [m[2]!, m[3]!].map((quoi) => lire(`${m![1]!}each ${quoi} ${m![4]!} is ${m![5]!}`));
    return deux.every((s): s is StaticAbility => !!s) ? deux : null;
  }
  // Moraug (`CardInstance.attackedPlayers` : un joueur par attaque de ce tour).
  if ((m = /^(each creature you control gets [+-]\d+\/[+-]\d+) for each time it has attacked this turn$/i.exec(l))) {
    const st = lire(`${m[1]!} for each creature you control`);
    return st?.kind === "anthem" ? [{ ...st, perCount: { kind: "foisAttaque" } }] : null;
  }
  // Galactus : l'obligation vise un joueur (508.1d).
  if ((m = /^~ attacks an opponent with the most life among your opponents each combat if able(?: unless (.+))?$/i.exec(l))) {
    const sauf = m[1] ? parseStaticCondition(m[1]) : undefined;
    return sauf === null ? null : [{ kind: "attaqueLePlusRiche", ...(sauf ? { sauf } : {}) }];
  }
  // Duplicant.
  if ((m = /^as long as a card exiled with ~ is a creature card, ~ has the power, toughness, and creature types of the last creature card exiled with (?:it|~)\. It's still an? ([A-Z][a-z]+)$/i.exec(l))) return [{ kind: "empreinteCreature", garde: m[1]! }];
  // Thief of Blood (614.12).
  if (/^as ~ enters, remove all counters from all permanents\. ~ enters with a \+1\/\+1 counter on it for each counter removed this way$/i.test(l)) return [{ kind: "enArrivant", action: { a: "retirerMarqueurs" } }];
  // Phyrexian Processor : la quantité payée est gardée par le permanent.
  if (/^as ~ enters, pay any amount of life$/i.test(l)) return [{ kind: "enArrivant", action: { a: "payerVie" } }];
  return null;
}

/** « two » ou « 2 ». */
