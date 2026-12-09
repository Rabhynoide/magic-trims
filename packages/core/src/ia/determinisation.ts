/**
 * Déterminisation : une partie plausible vue par un joueur, pour simuler sans tricher (préparation de l'étape 3).
 *
 * Le bot simule ses coups sur une copie de la partie. Sur l'état complet, il connaîtrait la main des adversaires,
 * l'ordre des bibliothèques et le hasard à venir. La copie déterminisée redistribue au hasard, pour chaque
 * propriétaire, les cartes que ce joueur ne voit pas entre leurs emplacements cachés (main d'un adversaire,
 * bibliothèques, la sienne comprise), et tire une nouvelle graine : seules restent à leur place les cartes qu'il
 * voit (`canSee` : sa main, les cartes révélées, le dessus qu'il a le droit de regarder).
 *
 * Approximation connue : les cartes cachées d'un adversaire sont tirées parmi ses propres cartes cachées (main et
 * bibliothèque), donc parmi son vrai deck. Le bot ne connaît pas une liste de deck en vrai, mais les decks
 * Commander sont souvent connus (préconstruits) ; les cartes face cachée sur le champ de bataille ou en exil ne
 * sont pas échangées.
 */
import { cloneState, editCard } from "../etat-copie.js";
import { canSee } from "../reducer.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import type { GameState, PlayerId } from "../types.js";

/** Une copie de la partie où tout ce que `viewerId` ne voit pas est tiré au hasard (graine `seed`). */
export function determinize(g: GameState, viewerId: PlayerId, seed: number): GameState {
  const copy = cloneState(g);
  let rng = seed >>> 0 || 1;
  for (const ownerId of copy.turnOrder) {
    const p = copy.players[ownerId]!;
    const slots: { zone: "hand" | "library"; index: number }[] = [];
    const hidden: string[] = [];
    for (const zone of ["hand", "library"] as const) {
      p.zones[zone].forEach((id, index) => {
        if (canSee(copy, copy.cards[id]!, viewerId)) return;
        slots.push({ zone, index });
        hidden.push(id);
      });
    }
    if (hidden.length < 2) continue;
    rng = shuffleInPlace(hidden, rng);
    slots.forEach((slot, i) => {
      const id = hidden[i]!;
      p.zones[slot.zone][slot.index] = id;
      editCard(copy, id).zone = slot.zone;
    });
  }
  // Le hasard à venir (mélanges, pièces, dés) n'est pas connu du joueur.
  copy.rngState = nextRandom(rng).state;
  return copy;
}
