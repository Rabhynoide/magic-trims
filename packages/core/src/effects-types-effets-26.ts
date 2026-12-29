import type { PermanentFilter, Who } from "./effects-types.js";

/** Une condition sur un objet, vérifiée à la résolution (`Effect.ifObjet`) : l'objet de l'événement, la source, ou le permanent auquel elle est attachée. */
export interface ConditionObjet {
  de: "event" | "hote";
  /** Il répond à ce filtre. */
  filtre?: PermanentFilter;
  /** Sa force, comparée à celle de la source. */
  force?: "plus" | "moins";
  /** « Otherwise », ou la phrase remplacée par « … instead ». */
  non?: true;
  /** Le nom de la vérification, faite une seule fois par résolution (608.2c). */
  note: string;
}

/** Capacités d'arrivée (« when ~ enters ») : lecture `lecteurs/arrivee.ts`, exécution `spell-exec/arrivee.ts`. */
export type EffectPart26 =
  /** Vexing Devil : « any opponent may have it deal 4 damage to them » : dans l'ordre du tour, jusqu'au premier qui accepte ; « If a player does » se lit `ifPaid`. */
  | { type: "peuventSubir"; blessures: number }
  /** Hunted Wumpus, Tempting Wurm : « each other player may put … card(s) from their hand onto the battlefield » : chacun choisit, puis tout arrive en même temps (101.4). */
  | { type: "mettreDeLaMain"; who: Who; sansToi?: true; filtre: PermanentFilter; tous?: true }
  /** Academy Researchers, Danitha : « you may put an Aura or Equipment card from your hand or graveyard onto the battlefield attached to ~ ». */
  | { type: "attacherDepuis"; zones: ("hand" | "graveyard")[]; sousTypes: ("Aura" | "Equipment")[] }
  /**
   * Vendilion Clique, Salt Vampire, Oildeep Gearhulk, Deep-Cavern Bat : « look at target player's hand. You may choose a nonland card from it. If you do, … » :
   * la carte va au fond de la bibliothèque, en exil, est défaussée, ou est exilée jusqu'à ce que la source parte (610.3) ; `pioche` : puis ce joueur pioche.
   */
  /** Riftsweeper : la carte exilée ciblée est mélangée dans la bibliothèque de son propriétaire. */
  | { type: "exileeDansBibliotheque"; target: number }
  | { type: "examinerMain"; target: number; nonTerrain?: true; devenir: "dessous" | "exil" | "defausse" | "tantQue"; pioche?: true }
  /**
   * Leveler, Wormfang Behemoth, Hypnox, Doomsday Excruciator, Worldgorger Dragon : toute une zone de chacun de ces joueurs est exilée d'un coup ;
   * `garder` : sauf les cartes du dessous ; `pioche` : puis il en pioche autant. Les cartes sont liées à la source (607.2a).
   */
  | { type: "exilerZone"; who: Who; zone: "hand" | "library" | "battlefield"; cachee?: true; garder?: number; pioche?: true }
  /** Torgaar : « up to one target player's life total becomes half their starting life total, rounded down » (119.5). */
  | { type: "vieMoitieDeDepart"; target: number }
  /** Portal Mage, Windshaper Planetar : « you may reselect which player or permanent [that creature / each attacking creature] is attacking » (508.7 : ce que l'attaquant pourrait attaquer). */
  | { type: "reorienterAttaque"; debut?: number }
  /** Portal Manipulator : « those creatures are now attacking that player » : les cibles à partir de `debut` attaquent le joueur ciblé. */
  | { type: "attaquentCeJoueur"; joueur: number; debut: number }
  /** Lavinia of the Tenth : « detain each nonland permanent your opponents control with mana value 4 or less » (701.29). */
  | { type: "detenirTous"; filtre: PermanentFilter }
  /** Venerated Loxodon, Zephyr Singer : « put a … counter on each creature that convoked it » (702.51c). */
  | { type: "marqueursConvoqueurs"; kind: string }
  /** Cloudform, Lightform, Rageform : « it becomes an Aura with enchant creature. Manifest the top card of your library and attach ~ to it ». */
  | { type: "devientAuraManifeste" }
  /** Vulshok Battlemaster : « attach all Equipment on the battlefield to it » (301.5c : leur contrôleur ne change pas). */
  | { type: "attacherTousLesEquipements" }
  /** Carry Away : « unattach enchanted Equipment » ; Tamiyo's Compleation : « if it's an Equipment, unattach it ». */
  | { type: "detacherHote" }
  /** Spreading Plague : « destroy all other creatures that share a color with it » (la créature de l'événement). */
  | { type: "detruireMemeCouleur" }
  /** Tectonic Instability : « tap all lands its controller controls » (le contrôleur de l'objet de l'événement). */
  | { type: "engagerChezSonControleur"; filtre: PermanentFilter }
  /** Sawtooth Loon : « put two cards from your hand on the bottom of your library » (dans l'ordre choisi, 401.4). */
  | { type: "mainDessous"; nombre: number }
  /** Architects of Will : « look at the top three cards of target player's library, then put them back in any order » : c'est toi qui les ranges. */
  | { type: "rangerDessus"; target: number; nombre: number }
  /** Wormfang Crab : « an opponent chooses a permanent you control other than ~ and exiles it ». */
  | { type: "adversaireExileUnDesTiens" }
  /** Charismatic Conqueror : « they may tap that permanent. If they don't, … » (`ifPaid`) : le contrôleur de l'objet de l'événement décide. */
  | { type: "peutEngagerLeSien" }
  /** Wei Assassins, Hunted Nightmare, Eye of Doom : chacun de ces joueurs choisit un de ses permanents, qui est détruit ou reçoit un marqueur (`parmi` : de n'importe qui). */
  | { type: "chacunChoisitLeSien"; who: Who; filtre: PermanentFilter; detruire?: true; marqueur?: string; parmi?: true }
  /**
   * Aetherborn Marauder, Galloping Lizrog, Spike Cannibal : les marqueurs +1/+1 d'autres permanents passent sur la source ; `tous` : sans choix ;
   * `retire` : retirés, et la source en reçoit `fois` fois autant.
   */
  | { type: "rassemblerMarqueurs"; filtre: PermanentFilter; tous?: true; retire?: true; fois?: number }
  /** Glowspore Shaman, Halo-Charged Skaab : « you may put a land card from your graveyard on top of your library » ; `plusForte` (Desecrator Hag) : en main, la créature de plus grande force. */
  | { type: "duCimetiere"; filtre: PermanentFilter; vers: "dessus" | "main"; plusForte?: true; facultatif?: true }
  /** Nulltread Gargantuan : « put a creature you control on top of its owner's library ». */
  | { type: "unDesTiensDessus"; filtre: PermanentFilter }
  /** Cultivator Colossus : « you may put a land card from your hand onto the battlefield tapped. If you do, draw a card and repeat this process ». */
  | { type: "terrainsEtPioches" }
  /** Bribe Taker : « for each kind of counter on permanents you control, you may put your choice of a +1/+1 counter or a counter of that kind on ~ ». */
  | { type: "marqueurParGenre" }
  /** Denry Klin : « put the same number of each kind of counter on that creature » (ceux de la source, sur la créature de l'événement). */
  | { type: "memesMarqueurs" }
  /** Turn any number of target creatures face down (Illithid Harvester) : « They're 2/2 Horror creatures ». */
  | { type: "faceCacheeCibles"; sousType: string }
  /** Ajani's Chosen : « you may attach it to the token » : l'Aura de l'événement, au jeton que l'effet d'avant vient de créer. */
  | { type: "attacherEvenementAuJeton" }
  /** Singe-Mind Ogre : « target player reveals a card at random from their hand, then loses life equal to that card's mana value ». */
  | { type: "revelerAuHasardEtPerdre"; target: number };
