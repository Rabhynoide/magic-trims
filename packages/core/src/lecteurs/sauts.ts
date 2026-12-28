/**
 * Étapes, phases et tours sautés (500.11, 614.10)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS`) : « Target player skips their next draw step », « that player skips their next untap step » (Shisato),
 * « you skip your next two turns » (Eater of Days), « Target opponent skips all combat phases of their next turn » (Empty City Ruse), « you skip your draw step this turn ».
 * Effets produits : `sautePhase`, `skipNextUntap`, `skipNextTurn`.
 */
import type { Who } from "../effects-types.js";
import type { PhaseSautable } from "../types.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

export function lireSauts(c: Lecture): boolean {
  const { result, s, target } = c;
  const m = /^(?:(target player|target opponent|that player|they|each opponent|each player|you) )?skips? (?:(?:their|your) (next )?(?:(\w+) )?(turns?|untap step|upkeep step|draw step|combat phase)( this turn)?|all combat phases of (?:their|your) (next) turn)$/i.exec(s);
  if (!m) return false;
  const [, sujetLu, prochaine, nombre, quoiLu, ceTour, toutes] = m;
  const sujet = (sujetLu ?? "you").toLowerCase();
  if (!toutes && !prochaine && !ceTour) return false;
  const n = nombre ? NUMBER_WORDS[nombre.toLowerCase()] : 1;
  const quoi = toutes ? "combat phase" : quoiLu!.toLowerCase();
  if (n === undefined || (n !== 1 && !/^turn/.test(quoi)) || (ceTour && /^(?:turn|untap)/.test(quoi))) return false;
  // Dovin, Architect of Law : « Tap all permanents target opponent controls. That player skips … » : le joueur déjà visé, sinon celui de l'événement.
  const vise = result.targets.findIndex((t) => t.player);
  const who: Who =
    sujet === "you" ? "you"
    : sujet === "each opponent" ? "opponents"
    : sujet === "each player" ? "all"
    : sujet === "that player" || sujet === "they" ? (vise >= 0 ? { target: vise } : "event")
    : { target: target({ label: sujet === "target opponent" ? "adversaire" : "joueur", player: true, ...(sujet === "target opponent" ? { opponent: true } : {}) }) };
  if (/^turn/.test(quoi)) result.effects.push({ type: "skipNextTurn", who, ...(n > 1 ? { tours: n } : {}) });
  else if (quoi === "untap step") result.effects.push({ type: "skipNextUntap", who });
  else result.effects.push({ type: "sautePhase", who, quoi: quoi.split(" ")[0] as PhaseSautable, ...(toutes ? { quand: "prochainTour" as const } : ceTour ? { quand: "ceTour" as const } : {}) });
  return true;
}
