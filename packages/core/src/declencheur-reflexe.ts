import { newInstance } from "./reducer-instances.js";
import type { SpellEffects } from "./effects-types.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

/** Une capacité réflexe ou liée à un paiement (603.12, 603.3) sans cible : mise directement sur la pile, sous le contrôle de `controllerId`. */
export function poserReflexe(
  g: GameState,
  source: CardInstance,
  o: { sourceId: CardInstanceId; sourceName: string; controllerId: PlayerId; text: string; effects: SpellEffects["effects"]; eventCardId?: CardInstanceId; eventAmount?: number; eventPlayerId?: PlayerId; /** L'objet source au moment du déclenchement (400.7). */ sourceMoves?: number },
): void {
  const reflexe = newInstance(g, source.cardId, o.controllerId, "stack");
  reflexe.faceIndex = source.faceIndex;
  reflexe.ownerId = o.controllerId;
  reflexe.revealedTo = [...g.turnOrder];
  reflexe.ability = {
    sourceId: o.sourceId,
    sourceName: o.sourceName,
    text: o.text,
    index: -1,
    faceIndex: source.faceIndex,
    reflexive: { targets: [], effects: o.effects, unknown: [] },
    ...(o.eventCardId ? { eventCardId: o.eventCardId } : {}),
    ...(o.eventPlayerId ? { eventPlayerId: o.eventPlayerId } : {}),
    ...(o.sourceMoves !== undefined ? { sourceMoves: o.sourceMoves } : {}),
    ...(o.eventAmount !== undefined ? { eventAmount: o.eventAmount } : {}),
  };
  g.stack.push(reflexe.instanceId);
}
