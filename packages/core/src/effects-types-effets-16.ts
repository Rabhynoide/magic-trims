import type { Amount } from "./effects-types-quantites.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Équipements : lecture `lecteurs/equipement.ts`, exécution `spell-exec/equipement.ts`. */
export type EffectPart16 =
  /** Holy Avenger : « you may put an Aura card from your hand onto the battlefield attached to it » : une Aura qui peut enchanter la créature de l'événement (303.4g). */
  | { type: "auraDeLaMain" }
  /** U.S.Agent : « Attach it to ~ » : le jeton Équipement que l'effet d'avant vient de créer. */
  | { type: "attacherJetonCree" }
  /** Kusari-Gama : « deals that much damage to each other creature defending player controls » : les autres créatures du contrôleur de la créature de l'événement. */
  | { type: "blessuresAuxAutres" }
  /** Rhuk : « attach all Equipment attached to that creature to ~ » ; morte, les Équipements qu'elle portait (603.10a). */
  | { type: "attacherSesEquipements" }
  /** Awaken the Sleeper : « destroy all Equipment attached to that creature » (la cible). */
  | { type: "detruireSesEquipements"; target: number }
  /** Godsend : « you may exile one of those creatures » : une créature du lot de l'événement, liée à la source (607.2a). */
  | { type: "exilerUneDuLot" }
  /** Starfleet Communicator : « put up to X land cards from your hand onto the battlefield tapped » : choisis après la pioche. */
  | { type: "terrainsDeLaMain"; max: Amount; tapped?: true }
  /** Thirsting Axe : « sacrifice it » : la créature équipée, si son contrôleur est aussi celui de la capacité (701.21a). */
  | { type: "sacrifierHote" }
  /** Whispersteel Dagger : « you may cast a creature spell from that player's graveyard this turn, … mana of any color » : un seul sort. */
  | { type: "lancerDuCimetiereAdverse"; filtre: PermanentFilter; toutesCouleurs?: true };
