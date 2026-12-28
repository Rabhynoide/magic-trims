/** Verser du mana dans la réserve d'un joueur : ordinaire ou à usage restreint (106.6), perdu à l'étape suivante ou gardé (tour, combat). */
import { emptyPool, type ManaType } from "./mana.js";
import type { RegleMana } from "./mana-regle.js";
import type { GameState, PlayerState } from "./types.js";

export function verserMana(g: GameState, joueur: PlayerState, mana: readonly ManaType[], options: { regle?: RegleMana; persist?: boolean; persistCombat?: boolean } = {}): void {
  if (mana.length === 0) return;
  if (options.regle) {
    for (const m of mana) (joueur.restrictedMana ??= []).push({ mana: m, subtype: "", abilities: false, regle: options.regle, ...(options.persist ? { persistTurn: g.turn.number } : {}) });
    return;
  }
  for (const m of mana) joueur.manaPool[m] += 1;
  for (const garde of [options.persist ? ("manaPersist" as const) : null, options.persistCombat ? ("manaCombat" as const) : null]) {
    if (!garde) continue;
    const deja = joueur[garde];
    const keep = deja?.turn === g.turn.number ? deja.mana : emptyPool();
    for (const m of mana) keep[m] += 1;
    joueur[garde] = { turn: g.turn.number, mana: keep };
  }
}
