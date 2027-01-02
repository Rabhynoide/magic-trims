/**
 * « Enchanted / equipped creature is a copy of the chosen creature / card » (Metamorphic Alteration, Dinosaur Headdress) : les valeurs copiables
 * sont fixées au moment du choix (707.2c), puis l'hôte en est une copie tant que l'Aura ou l'Équipement lui reste attaché (`CardInstance.copieLiee`).
 */
import { isCreature } from "./combat.js";
import { editCardOf } from "./etat-copie.js";
import { cardName, log } from "./reducer-divers.js";
import { askReplacementChoice } from "./replacement.js";
import { staticsOfKind } from "./statics.js";
import type { CardInstance, GameState } from "./types.js";

/** L'Équipement vient d'être attaché à cette créature : son contrôleur choisit la carte copiée parmi celles exilées pour le façonner (702.167c). */
function choisirMateriau(g: GameState, lien: CardInstance): string | undefined {
  const type = (k: CardInstance) => g.cardData[k.cardId]?.faces?.[0]?.typeLine ?? g.cardData[k.cardId]?.typeLine ?? "";
  const cartes = Object.values(g.cards).filter((k) => k.zone === "exile" && k.faconne === lien.instanceId && !k.isToken && /\bCreature\b/.test(type(k)));
  if (cartes.length === 0) return undefined;
  const conseil = [...cartes].sort((a, b) => (g.cardData[b.cardId]?.manaValue ?? 0) - (g.cardData[a.cardId]?.manaValue ?? 0))[0]!.instanceId;
  return cartes.length === 1 ? conseil : askReplacementChoice(lien.controllerId, `${cardName(g, lien)} : quelle carte exilée copier ?`, cartes.map((k) => ({ id: k.instanceId, cardId: k.instanceId, label: cardName(g, k) })), conseil);
}

/** Pose les copies dues par ces permanents attachés ; appelée à chaque mise à jour de l'état, après la fin des copies dont le lien est rompu. */
export function poserCopiesChoisies(g: GameState, copier: (dataId: string, faceIndex: number) => string): void {
  for (let lien of Object.values(g.cards)) {
    if (lien.zone !== "battlefield" || !lien.attachedTo) continue;
    const hote = g.cards[lien.attachedTo];
    if (!hote || hote.zone !== "battlefield") continue;
    const s = staticsOfKind(g, lien, "hoteCopieChoisie")[0];
    if (s?.kind !== "hoteCopieChoisie") continue;
    const ici = `${hote.instanceId}:${hote.moves ?? 0}`;
    if (lien.copieChoisie?.hote === ici) continue;
    if (s.enAttachant) {
      if (!isCreature(g, hote)) continue;
      const carte = choisirMateriau(g, lien);
      if (!carte) continue;
      lien = editCardOf(g, lien);
      lien.copieChoisie = { dataId: g.cards[carte]!.cardId, faceIndex: 0 };
    }
    if (!lien.copieChoisie) continue;
    lien = editCardOf(g, lien);
    lien.copieChoisie = { ...lien.copieChoisie!, hote: ici };
    const k = editCardOf(g, hote);
    const copie = copier(lien.copieChoisie.dataId, lien.copieChoisie.faceIndex);
    const avant = cardName(g, k);
    k.copieLiee = { par: { id: lien.instanceId, moves: lien.moves ?? 0, attachee: true }, copie, revert: k.copieLiee?.revert ?? k.copyUntilTurnOf?.revert ?? k.tempCopyRevert ?? k.cardId };
    delete k.tempCopyRevert;
    delete k.copyUntilTurnOf;
    k.copyBaseId ??= k.cardId;
    k.cardId = copie;
    k.faceIndex = 0;
    log(g, null, `${avant} devient une copie de ${cardName(g, k)} (${cardName(g, lien)}).`);
  }
}
