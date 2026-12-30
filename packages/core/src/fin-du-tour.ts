/**
 * Fin du tour par un effet (724.1) : Time Stop, Sundial of the Infinite, Day's Undoing.
 * L'effet `finDuTour` oublie les capacités déclenchées en attente (724.1a) et pose `GameState.finDuTour` ; `terminerLeTour` fait la suite dès que la résolution est finie.
 */
import { checkStateBasedActions } from "./reducer-joueurs.js";
import { log } from "./reducer-divers.js";
import { enterStep } from "./reducer-etapes.js";
import { moveCardTo } from "./reducer-zones.js";
import type { GameState } from "./types.js";

/** Exile la pile, vérifie les actions d'état, retire tout du combat et passe au nettoyage : l'étape de fin n'a pas lieu (724.1b à 724.1e). Rend vrai. */
export function terminerLeTour(g: GameState): true {
  delete g.finDuTour;
  log(g, null, "Le tour se termine : la pile est exilée et on passe directement au nettoyage.");
  for (const id of [...g.stack]) {
    const objet = g.cards[id];
    if (!objet) continue;
    if (objet.ability) {
      g.stack = g.stack.filter((x) => x !== id);
      delete g.cards[id];
    } else moveCardTo(g, id, "exile", "top");
  }
  g.stack = g.stack.filter((id) => g.cards[id]?.zone === "stack");
  checkStateBasedActions(g);
  g.combat = null;
  g.priority = null;
  // 724.1d : les phases et étapes restantes, supplémentaires comprises, sont sautées.
  delete g.turn.extraPhases;
  delete g.turn.entretienSeul;
  delete g.turn.extraCombatOnly;
  delete g.turn.extraCombatObligees;
  delete g.turn.attaqueObligee;
  delete g.turn.resumeStep;
  enterStep(g, "cleanup");
  return true;
}
