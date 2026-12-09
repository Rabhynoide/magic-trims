import { type GameAction } from "./actions.js";
import { type GameState, type PlayerState } from "./types.js";

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };


/** Erreur de validation d'une action ; son message est affiché au joueur. */
export class ActionError extends Error {}


export type Handler<T extends GameAction["type"]> = (
  g: GameState,
  actor: PlayerState,
  action: Extract<GameAction, { type: T }>,
) => void;
