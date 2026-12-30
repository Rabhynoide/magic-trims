/** L'identité de couleur des commandants (903.4), dans un module à part : lue par le combat (protections) comme par la production de mana. */
import { memoEtatGele } from "./etat-copie.js";
import { memoInScope } from "./layers.js";
import type { ManaType } from "./mana.js";
import type { GameState, PlayerId } from "./types.js";

/** Les couleurs de l'identité des commandants de ce joueur (903.4), dans l'ordre WUBRG. */
export function commanderColors(g: GameState, playerId: PlayerId): ManaType[] {
  // Lue pour chaque source de mana : un seul parcours des cartes par état gelé ou par portée des couches (#670).
  return memoEtatGele(g, `couleurs-commandant:${playerId}`, () => memoInScope(g, `couleurs-commandant:${playerId}`, () => {
    const colors = new Set<string>();
    for (const c of Object.values(g.cards)) {
      if (!c.isCommander || c.ownerId !== playerId) continue;
      // 903.4 : l'identité est celle de la carte, même copiée, mutée ou assemblée avec une autre.
      const ids = c.merged ? c.merged.filter((m) => m.isCommander).map((m) => m.cardId) : [c.copyBaseId ?? c.cardId];
      for (const id of ids) for (const color of g.cardData[id]?.colorIdentity ?? []) colors.add(color);
    }
    return (["W", "U", "B", "R", "G"] as const).filter((m) => colors.has(m));
  }));
}
