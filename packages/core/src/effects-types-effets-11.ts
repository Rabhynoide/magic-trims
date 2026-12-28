import type { Effect } from "./effects-types-condition.js";
import type { Amount, Who } from "./effects-types-quantites.js";
import type { PermanentFilter } from "./effects-types-filtres.js";
import type { StaticAbility } from "./statics-types.js";

/** Effets des remplacements « if … would …, … instead » (614) : lecture `statics-remplacements.ts` et `lecteurs/remplacements-du-tour.ts`, exécution `spell-exec/remplacements.ts`. */
export type EffectPart11 =
  /**
   * Action faite tout de suite, sans repasser par les choix d'avant la résolution (614.11a : un remplacement s'exécute au milieu d'un autre événement) : chaque joueur de
   * `who`, dans l'ordre du tour (101.4), choisit lui-même. « Return a card from your graveyard to your hand », « discards a card », « sacrifice that many permanents ».
   * `sinon` : « If you can't / If the player doesn't … this way, … » (tout n'a pas pu être fait) ; `siFait` : « If the player discards a card this way, … ».
   */
  | {
      type: "surLeChamp";
      who: Who;
      action: "defausser" | "sacrifier" | "renvoyer" | "exilerDuCimetiere" | "reprendre" | "reanimer";
      count: Amount;
      filter?: PermanentFilter;
      /** Types de carte voulus dans le cimetière (« a creature card »). */
      types?: string[];
      sinon?: Effect[];
      siFait?: Effect[];
    }
  /** Breathstealer's Crypt : « draws a card and reveals it. If it's a creature card, that player discards it unless they pay 3 life. » */
  | { type: "piocheRevelee"; types: string[]; pv: number }
  /**
   * « Until end of turn, if one or more tokens would be created under your control, … instead » (Kaya, Geist Hunter), « damage that would reduce your life total to less
   * than 1 reduces it to 1 instead » (Angel of Grace) : un remplacement statique lu comme celui d'un permanent, tenu par l'effet jusqu'au nettoyage (611.2, `GameState.statiquesTour`).
   * `uneFois` : « The next time you would lose the game this turn » (Stunning Reversal).
   */
  | { type: "statiqueTour"; statique: StaticAbility; uneFois?: true }
  /** Exquisite Archangel : « exile this creature » pendant un remplacement. */
  | { type: "exilerLaSource" }
  /** Lich's Mirror : « shuffle your hand, your graveyard, and all permanents you own into your library ». */
  | { type: "toutMelanger" }
  /** Exquisite Archangel : « your life total becomes equal to your starting life total ». */
  | { type: "pvDeDepart" }
  /** Kill-Suit Cultist : « The next time damage would be dealt to target creature this turn, destroy that creature instead » (614.1a, une seule fois). */
  | { type: "detruireAuLieuDesBlessures"; target: number }
  /** Volrath's Dungeon : « Target player puts a card from their hand on top of their library » : ce joueur la choisit, sans la montrer (`count` : au plus ce qu'il a en main). */
  | { type: "mainVersDessus"; who: Who; count: number }
  /** Sundial of the Infinite, Time Stop : « End the turn » (724.1, `fin-du-tour.ts`) ; `siVoulu` : Obeka, le joueur actif décide. */
  | { type: "finDuTour"; siVoulu?: true };
