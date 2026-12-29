/**
 * Le joueur défenseur d'une capacité (508.5) et les attaquants par joueur ou permanent attaqué (508.1b).
 */
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

/** L'objet dont parle « defending player » : la source, sinon l'hôte de l'Aura ou de l'Équipement, sinon la créature de l'événement ; retiré du combat, le joueur qu'il attaquait en dernier ce tour (508.5). */
export function joueurDefenseur(g: GameState, source: CardInstance | undefined): PlayerId | undefined {
  const porteur = source?.ability ? g.cards[source.ability.sourceId] : source;
  const ids = [porteur?.instanceId, porteur?.attachedTo, source?.ability?.eventCardId].filter((id): id is CardInstanceId => !!id);
  for (const id of ids) if (g.combat?.attackers[id]) return g.combat.attackers[id];
  for (const id of ids) {
    const vu = g.cards[id]?.attackedPlayers;
    if (vu?.turn === g.turn.number) return vu.ids.at(-1);
  }
  return undefined;
}

/** `adversaires` : les adversaires de la source et leurs planeswalkers ; `joueur` : ce joueur seulement (pas ses planeswalkers) ; `memeCible` : la même que la source. */
export type CibleDAttaque = "joueur" | "adversaires" | "memeCible";

export function attaquantsDe(g: GameState, quoi: CibleDAttaque, source: CardInstance | undefined, estAdversaire: (id: PlayerId) => boolean): CardInstanceId[] {
  if (!g.combat) return [];
  const porteurId = source?.ability?.sourceId ?? source?.instanceId;
  const objet = (id: CardInstanceId): string | undefined => g.combat!.attackTargets?.[id] ?? g.combat!.attackers[id];
  const bataille = (id: CardInstanceId): boolean => {
    const cible = g.combat!.attackTargets?.[id];
    return !!cible && !/\bPlaneswalker\b/.test(g.cardData[g.cards[cible]?.cardId ?? ""]?.typeLine ?? "");
  };
  return Object.keys(g.combat.attackers).filter((id) => {
    if (quoi === "joueur") return objet(id) === source?.ability?.eventPlayerId;
    if (quoi === "adversaires") return estAdversaire(g.combat!.attackers[id]!) && !bataille(id);
    return !!porteurId && objet(id) !== undefined && objet(id) === objet(porteurId);
  });
}
