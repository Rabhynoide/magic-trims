import type { Effect } from "./effects.js";
import type { TriggeredAbility } from "./triggers.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";

/**
 * « That player » : le joueur de l'événement d'une capacité déclenchée. Un sort ou une capacité activée n'a pas d'événement, pas plus
 * que « When ~ enters, destroy target creature an opponent controls. That player loses 3 life. » (Dalek Drone) : « that player » est alors
 * le joueur dont la phrase vient de parler, celui de l'objet ciblé (608.2c). C'est son contrôleur au début de la résolution (608.2h), ou son
 * propriétaire si l'objet est une carte hors du champ de bataille ou si l'effet l'y renvoie (« to its owner's hand. Then that player … » : Recoil).
 */
export function joueurDeLEvenement(g: GameState, card: CardInstance, effects: readonly Effect[] = []): PlayerId | undefined {
  if (card.ability?.eventPlayerId) return card.ability.eventPlayerId;
  const index = (card.targets ?? []).findIndex((t) => t.kind === "card");
  const cible = card.targets?.[index];
  const objet = cible?.kind === "card" ? g.cards[cible.id] : undefined;
  if (!objet) return undefined;
  const debut = card.pause?.debut;
  const chezSonProprietaire = effects.some((e) => (e.type === "bounce" || e.type === "fromGraveyard") && "target" in e && e.target === index);
  if (chezSonProprietaire || (objet.zone !== "battlefield" && objet.zone !== "stack" && !debut?.controleurs[index])) return objet.ownerId;
  return debut?.controleurs[index] ?? objet.controllerId;
}

/**
 * Dalek Drone, Dinrova Horror : « When ~ enters, … target permanent … that player … » : l'arrivée de la source ne parle d'aucun joueur ;
 * « that player » est celui de la cible (`joueurDeLEvenement`), pas le contrôleur de la source.
 */
export function parleDuJoueurDeLaCible(trigger: TriggeredAbility): boolean {
  const c = trigger.condition;
  return (c.on === "enters" || c.on === "dies" || c.on === "leaves") && "self" in c && !!c.self && trigger.effects.targets.some((t) => !t.player) && !trigger.effects.targets.some((t) => t.player && !t.permanent) && !/\b(?:that|the) (?:creature|permanent|artifact|land|planeswalker)'s controller\b|\bits controller\b/i.test(trigger.text);
}
