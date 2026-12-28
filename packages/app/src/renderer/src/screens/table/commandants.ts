import { useSyncExternalStore } from "react";
import type { CardData, GameView, PlayerId, VisibleCardView } from "@magic-trims/core";
import { commanderCards } from "../../commander-cards";
import { useSession } from "../../session";

/** Commandants d'un joueur, pour son portrait : carte, et exemplaire visible s'il y en a un (zoom au survol). */
export function useCommandants(view: GameView, playerId: PlayerId): { data: CardData; vue?: VisibleCardView }[] {
  useSyncExternalStore(commanderCards.subscribe, () => commanderCards.version);
  const noms = useSession().lobby?.players.find((j) => j.id === playerId)?.deck?.commanders ?? [];
  const visibles: { data: CardData; vue: VisibleCardView }[] = [];
  for (const joueur of Object.values(view.players)) {
    for (const zone of Object.values(joueur.zones)) {
      for (const c of zone) {
        if (c.hidden || !c.isCommander || c.ownerId !== playerId) continue;
        const data = view.cardData[c.cardId];
        if (data) visibles.push({ data, vue: c });
      }
    }
  }
  visibles.sort((a, b) => a.vue.instanceId.localeCompare(b.vue.instanceId));
  // Commandant en main ou en bibliothèque : la vue ne le dit pas, le salon donne son nom.
  if (visibles.length >= noms.length && visibles.length > 0) return visibles.slice(0, 2);
  return noms.flatMap((nom) => {
    const vu = visibles.find((v) => v.data.name === nom);
    if (vu) return [vu];
    const data = commanderCards.get(`1 ${nom}`);
    return data ? [{ data }] : [];
  });
}
