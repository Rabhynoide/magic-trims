import type { Amount } from "./effects-types-quantites.js";
import type { PermanentFilter, Who } from "./effects-types.js";

/** Un des choix de « choose from it a nonland card with mana value 3 or less and a card with mana value 4 or greater ». */
export type ChoixDansLaMain = { filtre?: PermanentFilter; /** Seuil variable (« with mana value X or less »). */ valeurMax?: Amount; nombre: Amount };

/** Défausse : lecture `lecteurs/defausse.ts`, exécution `spell-exec/defausse.ts`. */
export type EffectPart18 =
  /**
   * « Each player may discard a card », « target player may discard up to X cards », « discards any number of cards, then draws that many cards » :
   * chacun choisit, dans l'ordre du tour, puis toutes les cartes sont défaussées en même temps (101.4). Qui l'a fait : `Who.defausseurs`, `ifPaid`.
   */
  | {
      type: "peutDefausser";
      who: Who;
      /** « main » : toute la main (même vide, 118.3) ; « tout » : autant de cartes que voulu. */
      nombre: Amount | "main" | "tout";
      /** « up to » : de zéro à `nombre` cartes. */
      jusqua?: true;
      filtre?: PermanentFilter;
      hasard?: true;
      /** « … then draws that many cards [plus one] » : chacun pioche autant de cartes qu'il en a défaussé, plus ce nombre. */
      piocheAutant?: number;
      /** Ruin Grinder, Imposing Grandeur : « may discard their hand and draw seven cards » : ceux qui ont choisi de défausser piochent. */
      pioche?: Amount;
    }
  /** Monomania, Breakthrough : « chooses a card in their hand and discards the rest ». */
  | { type: "garderEnMain"; who: Who; nombre: Amount; /** Noxious Vapors : une carte de chaque couleur gardée, puis les autres cartes non-terrain. */ parCouleur?: true }
  /** « You choose two cards from it. That player discards those cards » : le contrôleur choisit dans la main révélée ou regardée ; `facultatif` : « you may choose », « up to ». */
  | { type: "choisirDansLaMain"; who: Who; choix: ChoixDansLaMain[]; facultatif?: true; /** Rakdos Augermage : « a card of target opponent's choice ». */ par?: Who }
  /** Krovikan Sorcerer, Sindbad : « draw two cards, then discard one of them », « if it isn't a land card, discard it » : parmi les cartes que l'effet d'avant a fait piocher. */
  | { type: "defausserPiochees"; nombre: number; saufTerrain?: true }
  /** Silvan Reveler, Mind Roots : la carte défaussée de cette façon change de zone, si elle est encore au cimetière (400.7). */
  | { type: "deplacerDefaussees"; vers: "battlefield" | "hand" | "exile"; filtre?: PermanentFilter; /** Au plus ce nombre, au choix du contrôleur ; absent : toutes. */ max?: number; facultatif?: true; engagee?: true; marqueur?: string }
  /** Heightened Awareness, Bomat Courier : « put all cards exiled with ~ into their owners' hands » (607.2a). */
  | { type: "exileesEnMain"; vers: "hand" | "graveyard" };
