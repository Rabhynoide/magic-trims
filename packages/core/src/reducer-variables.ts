import type { ManaSource } from "./actions.js";
import type { GameState, PlayerId } from "./types.js";
import type { MoveRecord } from "./spell-exec/context.js";

/** État partagé du réducteur (variables de module d'origine) : réunies ici car modifiées depuis plusieurs modules. */
export const V: {
  dryState: GameState | null;
  countersActor: PlayerId | undefined;
  moveJournal: MoveRecord[] | null;
  paymentRecorder: { sources: ManaSource[]; cost: string } | null;
  resolvingTriggerController: PlayerId | undefined;
  treasureManaTapped: number;
} = {
  dryState: null,
  countersActor: undefined,
  moveJournal: null,
  paymentRecorder: null,
  resolvingTriggerController: undefined,
  treasureManaTapped: 0,
};
