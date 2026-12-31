/** Préconstruits, partie 5f : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot5e.ts`). */
import { CANT_BLOCK } from "../text.js";
import type { StaticAbility } from "../statics-types.js";

export function lireStatiquePreconsLot5f(ligne: string): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  // Space Beleren (702.158).
  if (/^space sculptor$/i.test(l)) return [{ kind: "sculpteurDEspace" }];
  // K'rrik, Son of Yawgmoth.
  if (/^for each \{B\} in a cost, you may pay 2 life rather than pay that mana$/i.test(l)) return [{ kind: "noirEnVie" }];
  // Void Winnower.
  if (/^your opponents can't block with creatures with even mana values$/i.test(l)) return [{ kind: "groupRestriction", filters: [{ types: ["creature"], whose: "opponents", valeurPaire: true }], keywords: [CANT_BLOCK] }];
  // Shared Fate (614.11) : obligatoire, même quand toutes les bibliothèques adverses sont vides ; le joueur qui pioche applique l'effet.
  if (/^if a player would draw a card, that player exiles the top card of one of their opponents' libraries face down instead$/i.test(l)) {
    return [{ kind: "drawReplace", rep: { who: "player", effets: [{ type: "preconsLot5f", op: { op: "exilerChezUnAdversaire" } }] } }];
  }
  if (/^each player may look at cards they exiled with (?:~|this enchantment), and they may play lands and cast spells from among those cards$/i.test(l)) {
    return [{ kind: "permissionDeJouer", zone: "exilAvec", chacun: true, parExileur: true, terrains: [{}], sorts: [{}] }];
  }
  return null;
}
