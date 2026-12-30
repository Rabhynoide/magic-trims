import { currentTypeLine } from "./reducer-mana.js";
import { battlefield, staticsOfKind } from "./statics-acces.js";
import { areTeammates } from "./modes.js";
import type { CardInstance, GameState } from "./types.js";
import type { TriggerEvent } from "./triggers-types.js";

/**
 * Torpor Orb, Hushbringer, Elesh Norn (603.2d) : l'arrivée (ou la mort) de ces permanents ne fait pas se déclencher cette capacité. Le permanent arrivé est vu tel
 * qu'il est sur le champ de bataille ; Hushbringer mort en même temps qu'une créature compte encore (603.10a).
 */
export function declencheursEmpeches(g: GameState, source: CardInstance, event: TriggerEvent, events: readonly TriggerEvent[]): boolean {
  const mort = event.type === "dies" || (event.type === "leaves" && event.to === "graveyard" && !!event.creature) || (event.type === "toGraveyard" && event.from === "battlefield" && events.some((e) => e.type === "dies" && e.cardId === event.cardId));
  if (event.type !== "enters" && !mort) return false;
  if (mort) {
    const lot = (events.find((e) => e.type === "leaves" && e.cardId === event.cardId) as Extract<TriggerEvent, { type: "leaves" }> | undefined)?.batch;
    if (events.some((e) => e.type === "leaves" && !!e.empecheLesMorts && (e.cardId === event.cardId || (lot !== undefined && e.batch === lot)))) return true;
  }
  const entre = event.type === "enters" ? g.cards[event.cardId] : undefined;
  const types = entre ? currentTypeLine(g, entre).split("—")[0]!.toLowerCase() : "";
  return battlefield(g).some((c) =>
    staticsOfKind(g, c, "declencheursMuets").some((s) => {
      if (s.adversaires && (source.zone !== "battlefield" || !!source.ability || source.controllerId === c.controllerId || areTeammates(g, source.controllerId, c.controllerId))) return false;
      return mort ? !!s.morts : s.types.length === 0 || s.types.some((t) => types.includes(t));
    }),
  );
}
