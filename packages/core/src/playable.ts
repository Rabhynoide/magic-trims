import type { GameAction } from "./actions.js";
import { applyAction } from "./reducer.js";
import { abilitiesWithLayers } from "./triggers.js";
import { stateFromView, type CardView, type GameView, type VisibleCardView } from "./view.js";

/**
 * Cartes « jouables » du joueur : celles que le moteur accepterait maintenant
 * (timing, priorité, mana, restrictions). Le calcul rejoue l'action sur une
 * copie de la vue du joueur : il ne voit que ses propres cartes, donc il ne
 * révèle rien de la main des autres, et les adversaires n'ont aucun contour.
 *
 * Approximation connue : un sort ou une capacité qui demande des cibles, un
 * X ou un mode est jugé sur le timing et les restrictions, pas sur le mana
 * (le moteur le vérifie après le choix des cibles).
 */

/** Refus qui ne portent que sur un choix que le joueur n'a pas encore fait. */
const CHOICE_PENDING = /^(Choisis |Cible invalide|Valeur de X|Il faut (sacrifier|engager)|Modes?\b|Escalade)/;

const cache = new WeakMap<GameView, Set<string>>();

function acceptable(state: ReturnType<typeof stateFromView>, actorId: string, action: GameAction): boolean {
  const result = applyAction(state, { actorId, action });
  return result.ok || CHOICE_PENDING.test(result.error);
}

/** Les identifiants des cartes que le joueur peut jouer ou activer maintenant. */
export function playableIds(view: GameView): Set<string> {
  const cached = cache.get(view);
  if (cached) return cached;
  const ids = new Set<string>();
  cache.set(view, ids);
  const me = view.players[view.viewerId];
  // Mains de départ, partie finie, jeu manuel : rien à mettre en avant.
  if (!me || me.hasConceded || view.outcome.winners || !view.settings.enforceRules) return ids;
  try {
    const state = stateFromView(view);
    const mine = (c: CardView): c is VisibleCardView => !c.hidden && Boolean(c.instanceId);
    const candidates = [...me.zones.hand, ...(me.zones.command ?? []), ...me.zones.battlefield].filter(mine);
    for (const card of candidates) {
      const id = card.instanceId!;
      if (card.zone === "battlefield") {
        if (card.controllerId !== view.viewerId || card.faceDown) continue;
        const data = view.cardData[card.cardId];
        if (!data) continue;
        const activated = abilitiesWithLayers(data, card.faceIndex ?? 0, card.layered).activated;
        activated.forEach((ability, index) => {
          if (ids.has(id)) return;
          // Les capacités de mana se jouent avec le clic sur la source : pas de contour.
          if (ability.effects.effects.length > 0 && ability.effects.effects.every((e) => e.type.startsWith("mana"))) return;
          if (acceptable(state, view.viewerId, { type: "activateAbility", cardId: id, index })) ids.add(id);
        });
      } else {
        const data = view.cardData[card.cardId];
        const isLand = data && /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine);
        const action: GameAction = isLand ? { type: "playLand", cardId: id } : { type: "castSpell", cardId: id };
        if (acceptable(state, view.viewerId, action)) ids.add(id);
      }
    }
  } catch {
    // Un état que la vue ne sait pas reconstruire : pas de contour plutôt qu'une erreur d'affichage.
  }
  return ids;
}
