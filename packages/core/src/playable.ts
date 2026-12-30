import type { GameAction } from "./actions.js";
import { ALT_KEYWORDS, altKeywordCosts, altKeywordError } from "./statics-cout-mot-cle.js";
import { paiementsAltPay } from "./cout-mot-cle-paiement.js";
import { cloneState, freezeState } from "./etat-copie.js";
import { withLayerScope } from "./layers.js";
import { tryAction } from "./reducer.js";
import { abilitiesWithLayers } from "./triggers.js";
import type { GameState } from "./types.js";
import { stateFromView, type CardView, type GameView, type VisibleCardView } from "./view.js";

/**
 * Cartes « jouables » du joueur : celles que le moteur accepterait maintenant
 * (timing, priorité, mana, restrictions). Le calcul essaie l'action sur la
 * partie reconstruite depuis la vue du joueur (gelée : un refus se voit sans
 * la copier, `refusalWithoutCopy`) : il ne voit que ses propres cartes, donc il
 * ne révèle rien de la main des autres, et les adversaires n'ont aucun contour.
 *
 * Approximation connue : un sort ou une capacité qui demande des cibles, un
 * X ou un mode est jugé sur le timing et les restrictions, pas sur le mana
 * (le moteur le vérifie après le choix des cibles).
 */

/** Refus qui ne portent que sur un choix que le joueur n'a pas encore fait. */
const CHOICE_PENDING = /^(Choisis |Cible invalide|Valeur de X|Il faut (sacrifier|engager)|Modes?\b|Escalade)/;

/** Refus de timing (vitesse rituel, priorité, un terrain par tour) : la carte est à griser, pas seulement sans contour. */
const TIMING_REFUSAL = /que pendant ton tour|que pendant une phase principale|que quand la pile est vide|peut encore répondre|^Attends (d'avoir la priorité|la déclaration)|^Déclare d'abord|déjà joué (un|\d+) terrains? ce tour|en dehors de ton tour|ce tour \(Conduit/;

const cache = new WeakMap<GameView, Set<string>>();
const blockedCache = new WeakMap<GameView, Set<string>>();

function acceptable(state: GameState, actorId: string, action: GameAction, blocked?: Set<string>, id?: string): boolean {
  const result = tryAction(state, { actorId, action });
  if (!result.ok && blocked && id && TIMING_REFUSAL.test(result.error)) blocked.add(id);
  return result.ok || CHOICE_PENDING.test(result.error);
}

/**
 * Cartes de la main (et de la zone de commandement) du joueur que le moteur refuse maintenant pour une raison de
 * timing : à griser dans l'interface. Calcul fait avec `playableIds` ; ne voit que les cartes du joueur.
 */
export function timingBlockedIds(view: GameView): Set<string> {
  playableIds(view);
  return blockedCache.get(view) ?? new Set();
}

/** Les identifiants des cartes que le joueur peut jouer ou activer maintenant. */
export function playableIds(view: GameView): Set<string> {
  const cached = cache.get(view);
  if (cached) return cached;
  const ids = new Set<string>();
  const blocked = new Set<string>();
  cache.set(view, ids);
  blockedCache.set(view, blocked);
  const me = view.players[view.viewerId];
  // Mains de départ, partie finie, jeu manuel : rien à mettre en avant.
  if (!me || me.hasConceded || view.outcome.winners) return ids;
  try {
    // Une copie propre au calcul (l'état reconstruit partage les objets de la vue), gelée : chaque essai refusé
    // (timing, priorité, mana…) se voit sans copier la partie, et les caractéristiques des permanents sont calculées
    // une fois pour tous les essais.
    const state = cloneState(stateFromView(view));
    freezeState(state);
    withLayerScope(state, () => collect(view, state, me, ids, blocked));
  } catch {
    // Un état que la vue ne sait pas reconstruire : pas de contour plutôt qu'une erreur d'affichage.
  }
  return ids;
}

/** Un mot-clé à coût alternatif de cette carte serait-il accepté maintenant ? Une première créature à renvoyer qui convient suffit. */
function motCleJouable(state: GameState, playerId: string, id: string): boolean {
  const card = state.cards[id]!;
  return ALT_KEYWORDS.some((kind) =>
    altKeywordCosts(state, playerId, card, 0, kind).slice(0, 2).some((cout, rang) => {
      if (altKeywordError(state, playerId, card, kind)) return false;
      const altPay = paiementsAltPay(state, playerId, card, cout.parts, 1)[0];
      return !!altPay && acceptable(state, playerId, { type: "castSpell", cardId: id, castAlt: kind, ...(rang > 0 ? { grantedCost: true } : {}), ...(altPay.length > 0 ? { altPay } : {}) });
    }),
  );
}

function collect(view: GameView, state: GameState, me: GameView["players"][string], ids: Set<string>, blocked: Set<string>): void {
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
      if (acceptable(state, view.viewerId, action, blocked, id)) ids.add(id);
      // Sournoiserie (702.190a), lancer de toile, course libre : la carte se lance aussi pour ce coût, à un autre moment ou pour moins de mana.
      else if (!isLand && motCleJouable(state, view.viewerId, id)) {
        ids.add(id);
        blocked.delete(id);
      }
    }
  }
}
