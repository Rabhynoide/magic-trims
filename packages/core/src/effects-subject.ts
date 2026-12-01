/**
 * Normalisation du sujet joueur : « you », « target player », « each opponent », « each player », « that player »…
 * sont lus une seule fois (`Who`), puis combinés avec le verbe de la phrase (piocher, gagner / perdre des PV,
 * défausser, meuler, créer un jeton nommé). Un effet n'a donc plus besoin d'un motif par sujet.
 *
 * Cette lecture générale n'est essayée qu'en dernier (après tous les motifs particuliers) : elle ne change donc
 * jamais la lecture d'une phrase déjà comprise, elle comble seulement les combinaisons sujet × effet qui manquaient.
 */
import { NUM, amount, neg, playerTarget } from "./effects-filters.js";
import type { Amount, Effect, TargetSpec, Who } from "./effects-types.js";

/** Les sujets joueur reconnus. L'ordre compte : « each other player » avant « each player ». */
const SUBJECT = "(you|each opponent|each other player|your opponents|each player|all players|target player|target opponent|that player|defending player|its controller|they)";

/** « each player » → `"all"`… ; la cible (« target player ») n'est créée qu'au moment de l'appel (elle modifie la liste des cibles). */
function resolveSubject(word: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Who | null {
  switch (word.toLowerCase()) {
    case "you":
      return "you";
    case "each opponent":
    case "each other player":
    case "your opponents":
      return "opponents";
    case "each player":
    case "all players":
      return "all";
    case "that player":
    case "they":
      return "event";
    case "defending player":
      return "defending";
    case "its controller":
      return lastTarget() >= 0 ? { controllerOf: lastTarget() } : null;
    default:
      // « target player » / « target opponent »
      return { target: target(playerTarget(word)) };
  }
}

/** Lit « <sujet> <verbe> … » : « each player draws four cards » → un effet `draw` pour `who: "all"`. `null` si la phrase n'est pas de cette forme. */
export function parsePlayerSentence(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Effect[] | null {
  const split = new RegExp(`^${SUBJECT} (.+)$`, "i").exec(s);
  if (!split) return null;
  const rest = split[2]!;
  // « its controller » sans cible précédente : on ne devine pas (la phrase reste « non reconnue »).
  if (/^its controller$/i.test(split[1]!) && lastTarget() < 0) return null;
  const who = () => resolveSubject(split[1]!, target, lastTarget)!;
  let m: RegExpExecArray | null;
  // Piocher (121) : « draws four cards », « draw a card ».
  if ((m = new RegExp(`^draws? ${NUM} cards?$`, "i").exec(rest))) return [{ type: "draw", who: who(), count: amount(m[1]!) }];
  // Gagner / perdre des points de vie (119) : « gains 3 life », « loses X life ».
  if ((m = new RegExp(`^(gains?|loses?) ${NUM} life$`, "i").exec(rest))) {
    const n: Amount = amount(m[2]!);
    return [{ type: "life", who: who(), amount: /^lose/i.test(m[1]!) ? neg(n) : n }];
  }
  // Défausser (701.9) : « discards a card », « discards two cards at random » (seulement un nombre fixe).
  if ((m = new RegExp(`^discards? ${NUM} cards?( at random)?$`, "i").exec(rest)) && typeof amount(m[1]!) === "number") {
    return [{ type: "discardPlayers", who: who(), count: amount(m[1]!) as number, ...(m[2] ? { random: true } : {}) }];
  }
  // Meuler (701.17) : « mills three cards ».
  if ((m = new RegExp(`^mills? ${NUM} cards?$`, "i").exec(rest))) return [{ type: "mill", who: who(), count: amount(m[1]!) }];
  // Jetons nommés (111.10) : « creates a Treasure token », « create two tapped Food tokens ».
  if ((m = new RegExp(`^creates? ${NUM} (tapped )?(Treasure|Food|Clue|Blood|Vibranium) tokens?$`, "i").exec(rest))) {
    const name = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
    return [{ type: "namedToken", name, count: amount(m[1]!), tapped: !!m[2], who: who() }];
  }
  return null;
}
