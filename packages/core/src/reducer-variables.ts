import type { ManaSource } from "./actions.js";
import type { GameState, PlayerId } from "./types.js";
import type { MoveRecord } from "./spell-exec/context.js";

/** État partagé du réducteur (variables de module d'origine) : réunies ici car modifiées depuis plusieurs modules. */
export const V: {
  dryState: GameState | null;
  countersActor: PlayerId | undefined;
  moveJournal: MoveRecord[] | null;
  /** Blessures en excès (120.4a) infligées à des permanents par la résolution en cours (« excess damage dealt this way »). */
  excessDamage: number;
  paymentRecorder: { sources: ManaSource[]; cost: string } | null;
  resolvingTriggerController: PlayerId | undefined;
  treasureManaTapped: number;
} = {
  dryState: null,
  countersActor: undefined,
  moveJournal: null,
  excessDamage: 0,
  paymentRecorder: null,
  resolvingTriggerController: undefined,
  treasureManaTapped: 0,
};
