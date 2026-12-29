import { objectInfo } from "../combat.js";
import { currentTypeLine } from "../reducer-mana.js";
import { V } from "../reducer-variables.js";
import type { CardInstanceId, GameState } from "../types.js";

/**
 * « for each nonland card revealed this way », « the number of cards revealed this way » : les cartes révélées par l'effet courant
 * (sans changer de zone) sont inscrites au journal de l'effet, que `countThisWay` relit (`ThisWay.revealed`).
 */
export function noterRevelees(g: GameState, ids: CardInstanceId[]): void {
  if (!V.moveJournal) return;
  for (const id of ids) {
    const c = g.cards[id];
    if (!c) continue;
    V.moveJournal.push({ cardId: id, from: c.zone, to: c.zone, controllerId: c.controllerId, typeLine: currentTypeLine(g, c), info: objectInfo(g, c), revealed: true });
  }
}

/** « each creature goaded this way » (Kaima) : les créatures provoquées par l'effet courant, au même journal (`ThisWay.provoque`). */
export function noterProvoquees(g: GameState, ids: CardInstanceId[]): void {
  if (!V.moveJournal) return;
  for (const id of ids) {
    const c = g.cards[id];
    if (c) V.moveJournal.push({ cardId: id, from: c.zone, to: c.zone, controllerId: c.controllerId, typeLine: currentTypeLine(g, c), info: objectInfo(g, c), provoque: true });
  }
}
