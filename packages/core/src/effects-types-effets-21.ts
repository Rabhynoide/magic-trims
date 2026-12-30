import type { PermanentFilter, Who } from "./effects-types.js";

/** Déclarations d'attaquants : lecture `lecteurs/attaque.ts`, exécution `spell-exec/attaque.ts`. */
export type EffectPart21 =
  /** Bane of Bala Ged : « defending player exiles two permanents they control » : ce joueur les choisit (608.2d). */
  | { type: "exilerLesSiens"; who: Who; nombre: number; filtre: PermanentFilter; /** End of the Hunt, Olórin's Searing Light : « … with the greatest mana value / power among … they control » (à égalité, son contrôleur choisit). */ plusGrande?: "manaValue" | "power" }
  /** Super-Soldier Serum : « attach any number of target Equipment you control to it » : toutes les cibles à partir de celle-ci, à la source ou à la créature de l'événement (301.5). */
  | { type: "attacherCibles"; debut: number; a: "source" | "event" }
  /** Archnemesis : « attach this Aura to that player » (303.4). */
  | { type: "attacherAuJoueur"; who: Who }
  /**
   * Drana, O-Kagachi Made Manifest : « defending player chooses a nonland card in your graveyard. Return that card … » : choisie par ce joueur, sans être ciblée (115.10).
   * `marqueurs` : arrive avec autant de marqueurs +1/+1 ; `devient` : un type de créature en plus ; `bonusValeur` : « ~ gets +X/+0 until end of turn, where X is the mana value of that card ».
   */
  | { type: "choisirDansTonCimetiere"; who: Who; filtre: PermanentFilter; vers: "battlefield" | "hand"; marqueurs?: number; devient?: string; bonusValeur?: true };
