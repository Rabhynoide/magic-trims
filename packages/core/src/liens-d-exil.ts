/**
 * Cartes « exiled with ~ » (607.2a) d'un permanent qui quitte le champ de bataille puis revient : c'est un nouvel objet (400.7), il ne voit plus les
 * cartes exilées par l'ancien. Le lien (`CardInstance.exiledWith`) reste tant que l'ancien objet peut encore servir : sa capacité de départ
 * (« return the exiled card »), ses capacités sur la pile ou retardées, l'emblème ou le jeton qui parle de lui.
 */
import { editCard } from "./etat-copie.js";
import type { CardInstanceId, GameState } from "./types.js";

const cartesExilees = (g: GameState): CardInstanceId[] => g.turnOrder.flatMap((p) => g.players[p]!.zones.exile);

/** Ce permanent quitte le champ de bataille : les cartes exilées avec lui le sont avec l'ancien objet. */
export function perimerLiensDExil(g: GameState, source: CardInstanceId): void {
  let liees = false;
  for (const id of cartesExilees(g)) {
    if (g.cards[id]?.exiledWith !== source) continue;
    editCard(g, id).lienPerime = true;
    liees = true;
  }
  if (liees && !g.sourcesDExilParties?.includes(source)) (g.sourcesDExilParties ??= []).push(source);
}

/** Les sources revenues en jeu, dont plus rien de l'ancien objet n'attend : leurs anciens liens disparaissent. */
export function romprLiensDExil(g: GameState): void {
  if (g.events?.length) return;
  const attendue = (source: CardInstanceId): boolean =>
    g.stack.some((id) => g.cards[id]?.ability?.sourceId === source) ||
    !!g.delayedTriggers?.some((d) => d.cardId === source) ||
    Object.values(g.cards).some((c) => c.exileLink === source);
  const restent = g.sourcesDExilParties!.filter((source) => {
    if (!g.cards[source]) return false;
    if (g.cards[source]!.zone !== "battlefield" || attendue(source)) return true;
    for (const id of cartesExilees(g)) {
      const c = g.cards[id];
      if (c?.exiledWith !== source || !c.lienPerime) continue;
      const libre = editCard(g, id);
      delete libre.exiledWith;
      delete libre.exiledWithMoves;
      delete libre.lienPerime;
    }
    return false;
  });
  if (restent.length > 0) g.sourcesDExilParties = restent;
  else delete g.sourcesDExilParties;
}
