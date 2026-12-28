/** Durées imposées de l'extérieur à ce que crée un effet (611.2b) : « for as long as … » (`Effect.tantQue`) et « until your next … » (`Effect.duration`). Exécution : `spell-exec/tant-que.ts`. */
import type { Effect } from "./effects-types.js";

/** Les effets dont tout ce qui dure passe par `addContinuousEffect` ou `addPtBoost` (`layers.ts`), donc par la durée imposée. */
export function dureeImposable(e: Effect): boolean {
  switch (e.type) {
    case "pumpTarget":
    case "pumpSelf":
    case "pumpEvent":
    case "grantAll":
    case "grantTrigger":
    case "grantTriggerSelf":
    case "setBasePT":
    case "loseAllAbilities":
    case "devientEnPlus":
    case "changerTypes":
    case "changerTerrain":
    case "forceAttackPlayer":
    case "gainPrecedents":
      return true;
    case "animate":
      return !e.setTypes && !e.name;
    default:
      return false;
  }
}

/** « until your next turn », « until your next upkeep », « until the end of your next turn ». */
export type JusquA = Extract<NonNullable<Effect["duration"]>, "untilYourNextTurn" | "untilYourNextUpkeep" | "untilEndOfYourNextTurn">;

/** La durée « until your next … » à imposer à cet effet ; `undefined` s'il n'en a pas ou s'il la gère lui-même (« until your next turn » d'une animation, champ `animated`). */
export function dureeAImposer(e: Effect): JusquA | undefined {
  const d = e.duration;
  if (d !== "untilYourNextTurn" && d !== "untilYourNextUpkeep" && d !== "untilEndOfYourNextTurn") return undefined;
  return dureeImposable(e) && !(e.type === "animate" && d === "untilYourNextTurn") ? d : undefined;
}
