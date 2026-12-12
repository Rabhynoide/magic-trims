/**
 * Effets sonores de la table : quel son pour quel événement de la partie (logique pure, sans DOM).
 * Les sons suivent les mêmes événements que les animations (`animations-diff.ts`) : ils ne révèlent
 * que ce que la table montre déjà.
 */
import type { AnimEvent } from "./animations-diff";

export type SfxName = "draw" | "play" | "cast" | "damage" | "heal" | "death" | "exile" | "tap" | "victory" | "defeat";

/** Son associé à un événement, ou null s'il reste muet. */
export function sfxFor(e: AnimEvent): SfxName | null {
  switch (e.kind) {
    case "draw":
      return "draw";
    case "enter":
      return "play";
    case "resolve":
      return e.to === "battlefield" ? null : "cast";
    case "leave":
      return e.to === "exile" ? "exile" : e.to === "graveyard" ? "death" : null;
    case "damage":
      return e.heal ? "heal" : "damage";
    case "end":
      return e.result === "victory" ? "victory" : e.result === "defeat" ? "defeat" : null;
  }
}

/** Sons à jouer pour une liste d'événements : un seul par nom (une rafale ne fait pas une cacophonie), dans l'ordre. */
export function sfxBatch(events: AnimEvent[]): SfxName[] {
  const out: SfxName[] = [];
  for (const e of events) {
    const s = sfxFor(e);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}
