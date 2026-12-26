/**
 * Les cartes qui peuvent payer les parties d'un coût alternatif de mot-clé (sneak : un attaquant non bloqué ; web-slinging : une créature
 * engagée…), pour les coups du bot (`ia/coups.ts`) et les cartes jouables de l'interface (`playable.ts`).
 */
import { altPartChoix } from "./cout-alternatif-libelles.js";
import { matchesPermanent } from "./effects-match.js";
import type { AltPart } from "./effects-types-sorts.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

/** Jusqu'à `limite` façons de payer (`altPay`, dans l'ordre des parties) ; aucune si une partie ne peut pas être payée. */
export function paiementsAltPay(g: GameState, playerId: PlayerId, card: CardInstance, parts: AltPart[], limite: number): CardInstanceId[][] {
  const zones = g.players[playerId]!.zones;
  let out: CardInstanceId[][] = [[]];
  for (const part of parts) {
    const n = altPartChoix(part);
    if (n === 0) continue;
    const pool =
      part.kind === "bounce" || part.kind === "sacrifice"
        ? g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => g.cards[id]!.controllerId === playerId && matchesPermanent(g, g.cards[id]!, part.filter, playerId))
        : part.kind === "exileGraveyard"
          ? zones.graveyard.filter((id) => id !== card.instanceId)
          : zones.hand.filter((id) => id !== card.instanceId);
    out = out
      .flatMap((deja) => {
        const libres = pool.filter((id) => !deja.includes(id));
        return libres.length < n ? [] : libres.slice(0, libres.length - n + 1).map((_, i) => [...deja, ...libres.slice(i, i + n)]);
      })
      .slice(0, limite);
  }
  return out;
}
