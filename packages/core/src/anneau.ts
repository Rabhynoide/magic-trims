/** L'Anneau (701.54) : l'emblème « The Ring » de chaque joueur tenté, dont les capacités s'ajoutent à chaque tentation (701.54c). */
import type { CardData, GameState, PlayerState } from "./types.js";
import { editCard } from "./etat-copie.js";
import { newInstance } from "./reducer-instances.js";

/**
 * Les quatre capacités de l'emblème, dans l'ordre des tentations. La première est appliquée par `layerEffects` (légendaire) et
 * `blockRestriction` (blocage) à partir de `PlayerState.ring` ; les autres se déclenchent depuis la zone de commandement (114.4),
 * sous le contrôle du joueur tenté, que le porteur garde ou non ses propres capacités.
 */
export const RING_LEVELS = [
  "Your Ring-bearer is legendary and can't be blocked by creatures with greater power.",
  "Whenever your Ring-bearer attacks, draw a card, then discard a card.",
  "Whenever your Ring-bearer becomes blocked by a creature, that creature's controller sacrifices it at end of combat.",
  "Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life.",
];

const PREFIXE = "emblem-anneau-";

/** Donne au joueur son emblème, ou la capacité suivante de celui qu'il a déjà (un seul par joueur), selon `ring.tempted`. */
export function donnerEmblemeAnneau(g: GameState, player: PlayerState): void {
  const niveau = Math.min(RING_LEVELS.length, player.ring?.tempted ?? 0);
  if (niveau === 0) return;
  const dataId = `${PREFIXE}${niveau}`;
  g.cardData[dataId] ??= {
    id: dataId,
    oracleId: dataId,
    name: "L'Anneau",
    manaCost: "",
    manaValue: 0,
    typeLine: "Emblem",
    oracleText: RING_LEVELS.slice(0, niveau).join("\n"),
    colors: [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "emb",
    collectorNumber: "0",
  } satisfies CardData;
  const actuel = player.zones.command.find((id) => g.cards[id]?.cardId.startsWith(PREFIXE));
  if (actuel) {
    editCard(g, actuel).cardId = dataId;
    return;
  }
  const emblem = newInstance(g, dataId, player.id, "command");
  emblem.revealedTo = [...g.turnOrder];
  player.zones.command.push(emblem.instanceId);
}
