/**
 * « As ~ is turned face up, … » (614.1e, 702.37e) : appliqué pendant que le permanent se retourne, que ce soit en payant son coût ou par un effet,
 * avant que les capacités « when ~ is turned face up » ne le voient. Et la fin de la copie de Vesuvan Shapeshifter quand il redevient face cachée.
 */
import { isCreature } from "./combat.js";
import { editCardOf } from "./etat-copie.js";
import { currentTypeLine } from "./reducer-mana.js";
import { cardName } from "./reducer-divers.js";
import { addCounters } from "./reducer-marqueurs.js";
import { removeAttacker } from "./reducer-combat.js";
import { selfCopyEntry } from "./reducer-zones.js";
import { askReplacementChoice } from "./replacement.js";
import { attachByEffect, peutEnchanter } from "./spell-exec/modifications.js";
import { countValue, enterAsCopyOf, staticsOf } from "./statics.js";
import type { CardInstance, CardInstanceId, GameState } from "./types.js";

/** Le permanent `id` vient de prendre sa face visible. Rend la carte à jour. */
export function enSeRetournant(g: GameState, id: CardInstanceId): CardInstance {
  const carte = () => g.cards[id]!;
  // Vesuvan Shapeshifter : la copie d'abord ; ce que la créature copiée fait « as ~ is turned face up » vaut alors aussi pour lui (707.2).
  for (let tour = 0; tour < 10; tour++) {
    const k = carte();
    if (!enterAsCopyOf(g.cardData[k.cardId], k.faceIndex)?.jusquaFaceCachee) break;
    const copie = selfCopyEntry(g, k, k.controllerId, true);
    if (!copie) break;
    const c = editCardOf(g, carte());
    const revert = c.copieJusquaFaceCachee?.revert ?? c.cardId;
    c.copyBaseId ??= c.cardId;
    c.cardId = copie.copyDataId;
    c.faceIndex = 0;
    c.copieJusquaFaceCachee = { copie: copie.copyDataId, revert };
  }
  for (const s of staticsOf(g, carte())) {
    if (s.kind !== "enSeRetournant") continue;
    if (s.marqueurs) addCounters(g, carte(), s.marqueurs.sorte, s.marqueurs.n * (s.marqueurs.par ? countValue(g, s.marqueurs.par, carte()) : 1));
    if (s.attacher) {
      const aura = carte();
      const hotes = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((h) => h !== id && isCreature(g, g.cards[h]!) && peutEnchanter(g, aura, g.cards[h]!, aura.controllerId));
      if (hotes.length === 0) continue;
      const mv = (h: CardInstanceId) => g.cardData[g.cards[h]!.cardId]?.manaValue ?? 0;
      const miens = hotes.filter((h) => g.cards[h]!.controllerId === aura.controllerId).sort((a, b) => mv(b) - mv(a));
      const pris = askReplacementChoice(aura.controllerId, `${cardName(g, aura)} : à quelle créature l'attacher ?`, [
        ...hotes.map((h) => ({ id: h, cardId: h, label: `${cardName(g, g.cards[h]!)} (${g.players[g.cards[h]!.controllerId]!.name})` })),
        { id: "aucune", label: "Ne pas l'attacher" },
      ], miens[0] ?? "aucune");
      if (pris !== "aucune") attachByEffect(g, carte(), { kind: "card", card: g.cards[pris]! });
    }
  }
  // 506.4 : un permanent qui cesse d'être une créature en se retournant (Gift of Doom) quitte le combat.
  if (g.combat && !isCreature(g, carte()) && !/\b(?:Planeswalker|Battle)\b/.test(currentTypeLine(g, carte()))) {
    removeAttacker(g.combat, id);
    delete g.combat.blockers[id];
  }
  return carte();
}

/** Vesuvan Shapeshifter : « until this creature is turned face down » : sa copie prend fin, y compris sous une autre copie temporaire (613.7). */
export function finDeCopieFaceCachee(card: CardInstance): void {
  const fin = card.copieJusquaFaceCachee;
  if (!fin) return;
  delete card.copieJusquaFaceCachee;
  if (card.tempCopyRevert === fin.copie) card.tempCopyRevert = fin.revert;
  if (card.copyUntilTurnOf?.revert === fin.copie) card.copyUntilTurnOf = { ...card.copyUntilTurnOf, revert: fin.revert };
  if (card.copyWhileTapped?.revert === fin.copie) card.copyWhileTapped = { ...card.copyWhileTapped, revert: fin.revert };
  if (card.cardId !== fin.copie) return;
  card.cardId = fin.revert;
  card.faceIndex = 0;
  if (card.copyBaseId === card.cardId) delete card.copyBaseId;
}
