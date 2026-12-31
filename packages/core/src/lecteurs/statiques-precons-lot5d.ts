/** Préconstruits, partie 5d : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5c.ts`). */
import type { StaticAbility } from "../statics-types.js";

export function lireStatiquePreconsLot5d(ligne: string): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  // Bitter Feud : les deux joueurs choisis en arrivant, dans les deux sens (614.1a).
  if (/^if a source controlled by one of the chosen players would deal damage to the other chosen player or a permanent that player controls, that source deals double that damage to that player or permanent instead$/i.test(l))
    return [{ kind: "damageModify", mod: { source: { controller: "choisi" }, to: { player: "choisi", card: { controller: "choisi" } }, op: { kind: "multiply", factor: 2 } } }];
  // Share the Spoils : un seul terrain ou sort par tour ; le reste est une capacité réflexe du joueur qui joue la carte (603.12).
  if (/^during each player's turn, that player may play a land or cast a spell from among cards exiled with (?:~|this enchantment), and they may spend mana as though it were mana of any color to cast that spell\. When they do, exile the top card of their library$/i.test(l))
    return [{ kind: "permissionDeJouer", zone: "exilAvec", quand: "unParTonTour", chacun: true, terrains: [{}], sorts: [{}], toutMana: "couleur", puisExiler: true }];
  return null;
}
