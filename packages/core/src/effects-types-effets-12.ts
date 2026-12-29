import type { Effect } from "./effects-types-condition.js";
import type { PermanentFilter } from "./effects-types-filtres.js";
import type { Amount, Who } from "./effects-types-quantites.js";

/** Paiements proposés à la résolution et leurs suites : lecture `lecteurs/peut-payer.ts`, exécution `spell-exec/peut-payer.ts`. */
export type EffectPart12 =
  /** Licides : « ~ loses this ability and becomes an Aura enchantment with enchant creature. Attach it to target creature. You may pay {W} to end this effect. » (`auraDeLicide`). */
  | { type: "devientAura"; target: number; cout: string }
  /** « You may pay {W} to end this effect » : action spéciale (116.2c), sans pile (`ActivatedAbility.speciale`). */
  | { type: "finDeLAura" }
  /** Leonin Arbiter : « Any player may pay {2} for that player to ignore this effect until end of turn » : action spéciale du joueur qui paie. */
  | { type: "ignorerInterditRecherche" }
  /** Les dragons d'Invasion : « choose a color, then … that color … » : la couleur est choisie à la résolution (608.2d) ; la suite est lue une fois par couleur. */
  | { type: "choixCouleur"; parCouleur: Record<string, Effect[]> }
  /** Join forces : « starting with you, each player may pay any amount of mana » (101.4) ; le total est lu comme X par la suite. */
  | { type: "unirLesForces" }
  /** Crosis : « that player reveals their hand and discards all white cards » : toutes les cartes de ce filtre (`PermanentFilter` lu sur la carte en main). */
  | { type: "defausserFiltre"; who: Who; filtre: PermanentFilter; /** Infernal Kirin : « all cards with that spell's mana value ». */ valeur?: Amount; /** Rag Man : « a creature card at random » : ce nombre seulement. */ hasard?: number; /** Mind Extraction : « of each of the sacrificed creature's colors ». */ couleursSacrifiee?: true }
  /** Hollow Specter : « that player reveals X cards from their hand and you choose one of them. That player discards that card. » : le joueur choisit les cartes révélées. */
  | { type: "revelerEtDefausser"; who: Who; nombre: Amount; /** Noggin Whack : « you choose two of them » ; absent : une. */ choisies?: number; /** Fall : révélées au hasard, toutes celles de ce filtre sont défaussées, sans choix. */ hasardPuis?: PermanentFilter }
  /** Marshland Bloodcaster : « rather than pay the mana cost of the next spell you cast this turn, you may pay life equal to that spell's mana value » (118.9). */
  | { type: "prochainSortEnPv" }
  /** Purgatory : « return a card exiled with ~ to the battlefield » : au choix du contrôleur, sous son contrôle (110.2a). */
  | { type: "revenirDeLExilLie" }
  /** « put your choice of a A, B, or C counter on that creature » : l'objet de l'événement, ou le permanent équipé ou enchanté. */
  | { type: "marqueurAuChoix"; sur: "event" | "hote"; genres: string[] };
