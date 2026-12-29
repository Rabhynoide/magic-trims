/** « As ~ enters, flip a coin / roll X d6 » (614.1c, 705, 706) : ce que le hasard décide pendant qu'un permanent arrive. */
import { lancerDes } from "./des.js";
import { addContinuousEffect } from "./layers.js";
import { flipCoin } from "./pile-ou-face.js";
import { annoncerDes, cardName, log } from "./reducer-divers.js";
import { staticsOfData } from "./statics-acces.js";
import type { CardInstance, GameState } from "./types.js";

/** Neverwinter Hydra : lance `n` dés et rend leur total. */
export function lancerPourArriver(g: GameState, card: CardInstance, faces: number, n: number): number {
  const joueur = g.players[card.controllerId]!;
  if (n <= 0) return 0;
  const lance = lancerDes(g, joueur, faces, n, cardName(g, card));
  log(g, null, `${joueur.name} lance ${n}d${faces} pour ${cardName(g, card)} : ${lance.resultats.join(", ")}${lance.note}.`);
  annoncerDes(g, joueur, lance.resultats, lance.naturels, faces);
  return lance.resultats.reduce((a, r) => a + r, 0);
}

/** Molten Sentry : le côté de la pièce donne sa force, son endurance et sa capacité (705.2 : ni gagné ni perdu). */
export function formeTiree(g: GameState, card: CardInstance): void {
  for (const s of staticsOfData(g.cardData[card.cardId], card.faceIndex)) {
    if (s.kind !== "arriveeTiree") continue;
    const forme = flipCoin(g, card.controllerId, { headsTails: true, label: `pour ${cardName(g, card)}` }) ? s.pile : s.face;
    const commun = { duration: { type: "forever" as const }, affected: [card.instanceId] };
    addContinuousEffect(g, { ...commun, layer: "7b", mod: { kind: "basePT", power: forme.power, toughness: forme.toughness } });
    addContinuousEffect(g, { ...commun, layer: 6, mod: { kind: "keywords", keywords: forme.keywords } });
    log(g, null, `${cardName(g, card)} arrive en ${forme.power}/${forme.toughness} (${forme.keywords.join(", ")}).`);
  }
}
