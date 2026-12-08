/**
 * Copie de l'état de la partie avant une action (le réducteur travaille sur une copie, l'état reçu ne change pas).
 *
 * Tout est copié en profondeur, sauf deux parties qui ne sont jamais modifiées en place et qu'on partage entre les
 * états : les données des cartes (`cardData`, de loin le plus gros morceau : une donnée qui change est remplacée par
 * un nouvel objet) et les lignes du journal (on n'en ajoute qu'à la fin). Partager les données des cartes garde aussi
 * valables d'une action à l'autre les caches indexés sur elles (statiques lus, faces).
 */
import type { CardData, GameState } from "./types.js";

/** Les données de carte déjà gelées : une écriture en place lève une erreur au lieu de modifier les autres états. */
function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const v of Object.values(value as object)) freezeDeep(v);
  return value;
}

export function cloneState(state: GameState): GameState {
  const { cardData, log, ...rest } = state;
  const copy = structuredClone(rest) as GameState;
  for (const data of Object.values(cardData)) if (!Object.isFrozen(data)) freezeDeep<CardData>(data);
  copy.cardData = { ...cardData };
  copy.log = log.slice();
  return copy;
}
