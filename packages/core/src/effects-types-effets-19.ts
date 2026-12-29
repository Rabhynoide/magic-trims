import type { ResolutionCost } from "./effects-types-cibles.js";
import type { Amount } from "./effects-types-quantites.js";
import type { Effect, PermanentFilter, Who } from "./effects-types.js";

/** Une option offerte à un joueur : ce qu'il lit, et ce qui a lieu s'il la prend (« you » y désigne ce joueur). */
export type OptionJoueur = { label: string; effets: Effect[] };

/** Début d'entretien : lecture `lecteurs/entretien.ts`, exécution `spell-exec/entretien.ts`. */
export type EffectPart19 =
  /**
   * « That player untaps a land they control », « that player may put a creature card from their hand onto the battlefield » : ces effets, lus avec « you »,
   * exécutés avec ce joueur à la place du contrôleur ; `facultatif` : il accepte ou refuse d'abord (608.2d).
   */
  | { type: "commeJoueur"; who: Who; effets: Effect[]; facultatif?: string }
  /** Lavabrink Floodgates, Teferi's Realm, Fatespinner : ce joueur choisit une option ; `passer` : ou aucune. */
  | { type: "choixDuJoueur"; who: Who; options: OptionJoueur[]; passer?: true }
  /** Hokori, Tangle Wire, Mist of Stagnation : permanents dégagés ou engagés au choix de celui qui exécute l'effet, sans ciblage. */
  | { type: "degagerAuChoix"; sens: "untap" | "tap"; filtre: PermanentFilter; nombre: Amount }
  /** Mark of Eviction : le permanent enchanté et toutes les Auras qui lui sont attachées, en main. */
  | { type: "renvoyerHoteEtAuras" }
  /** Enslave : « enchanted creature deals 1 damage to its owner ». */
  | { type: "hoteBlesseProprietaire"; montant: number }
  /** Noetic Scales : les créatures de ce joueur dont la force dépasse le nombre de cartes de sa main. */
  | { type: "renvoyerPlusFortes"; who: Who }
  /** Canopy Gargantuan : sur chaque autre créature que tu contrôles, autant de marqueurs que son endurance. */
  | { type: "marqueursSelonEndurance"; kind: string }
  /** Capricious Efreet : une des cibles encore légales, au hasard. */
  | { type: "detruireUneAuHasard"; cibles: number[] }
  /** Purging Scythe : la créature à la plus petite endurance, le contrôleur départage. */
  | { type: "blesserLaMoinsEndurante"; montant: number }
  /** Deadbridge Chant : une carte de ton cimetière au hasard ; de ce type : sur le champ de bataille, sinon en main. */
  | { type: "hasardDuCimetiere" }
  /** Tovolar : « transform any number of Human Werewolves you control ». */
  | { type: "transformerAuChoix"; filtre: PermanentFilter; /** « Human Werewolves » : ce type de créature en plus. */ aussi?: string }
  /** Duskmantle Seer, Keen Duelist, Game Preserve : ces joueurs révèlent en même temps la carte du dessus. */
  | { type: "revelerChacun"; who: Who; puis: "perdPuisMain" | "echangePuisMain" | "creaturesEnJeu"; /** Keen Duelist : toi et ce joueur ciblé. */ avecToi?: true }
  /** Curse of the Pierced Heart : ce joueur, ou un planeswalker qu'il contrôle, au choix du contrôleur. */
  | { type: "blesserJoueurOuPlaneswalker"; who: Who; montant: number }
  /** Triskaidekaphobia : « each player with exactly 13 life loses the game ». */
  | { type: "perdentAvecPv"; pv: number }
  /** Endless Horizons : une carte (à toi) exilée avec la source, en main ou sur le champ de bataille. */
  | { type: "reprendreExilee"; vers: "hand" | "battlefield"; facultatif?: true }
  /** Stillness in Motion : N cartes de ton cimetière au-dessus de ta bibliothèque, dans l'ordre voulu. */
  | { type: "cimetiereSurBibliotheque"; nombre: number }
  /** Arcbound Fiend : un marqueur de la cible vers la source ; Scrounging Bandar : autant que voulu, de la source vers la cible. */
  | { type: "deplacerMarqueurs"; kind: string; target: number; vers: "source" | "cible" }
  /** Wall of Tombstones : l'endurance (ou la force) de base de la source devient ce nombre, fixé à la résolution (608.2h). */
  | { type: "baseDevient"; force?: Amount; endurance?: Amount }
  /** Obeka : « you get that many additional upkeep steps after this phase » (500.8). */
  | { type: "entretiensEnPlus"; nombre: Amount }
  /** Descent into Madness : chaque joueur exile X permanents qu'il contrôle et/ou cartes de sa main. */
  | { type: "exilerPermanentsOuMain"; who: Who; nombre: Amount }
  /** Power Surge : autant de blessures que de terrains que ce joueur avait dégagés au début du tour (`GameState.debutTour`). */
  | { type: "blesserParTerrainsDegages"; who: Who }
  /** Tempting Contract : chaque adversaire peut créer ce jeton ; tu en crées un par adversaire qui l'a fait. */
  | { type: "jetonsPartages"; effet: Effect; question: string }
  /** Curse of Thirst : autant de blessures que de Malédictions attachées à ce joueur. */
  | { type: "blesserParMaledictions"; who: Who }
  /** Sarulf : exile chaque autre permanent de valeur de mana inférieure ou égale au nombre de marqueurs retirés par l'effet d'avant. */
  | { type: "exilerSelonMarqueurs"; filtre: PermanentFilter }
  /** Doom Foretold : ce joueur sacrifie un permanent de ce genre ; s'il ne le peut pas, `sinon` (« you » y est le contrôleur, « that player » ce joueur). */
  | { type: "sacrifierOuSinon"; who: Who; filtre: PermanentFilter; sinon: Effect[] }
  /**
   * Protection Racket (`chacun` : une carte révélée par adversaire, qui peut payer sa valeur en PV pour l'exiler), Sin Prodder (une carte ; le premier adversaire
   * qui l'accepte l'envoie au cimetière et reçoit autant de blessures) ; sinon la carte va dans ta main.
   */
  | { type: "dessusSelonAdversaires"; chacun?: true; prix: "vie" | "blessures"; vers: "exile" | "graveyard" }
  /** Descendant of Masumaro : autant de marqueurs retirés de la source. */
  | { type: "retirerDeSoi"; kind: string; nombre: Amount }
  /** Goliath Hatchery : pioche selon la toxicité totale d'une créature choisie. */
  | { type: "piocheSelonToxique" }
  /** Gisa, Glorious Resurrector : toutes les cartes de créature exilées avec la source, sous ton contrôle, avec ce mot-clé. */
  | { type: "exileesSousTonControle"; motCle: string }
  /** Urza's Bauble : une carte au hasard de la main de ce joueur, montrée au contrôleur seul. */
  | { type: "regarderAuHasard"; who: Who }
  /** Scarab of the Unseen : toutes les Auras attachées à la cible, dans la main de leurs propriétaires. */
  | { type: "renvoyerAurasDe"; target: number }
  /**
   * Entretien cumulatif au coût sans mana seul (702.24a) : « Sacrifice a creature », « Draw a card », « Have an opponent create … » : une fois par marqueur d'âge.
   * Payé en entier ou pas du tout (118.3).
   */
  | { type: "entretienCumulatif"; cout: CoutParAge };

export type CoutParAge =
  | { genre: "cout"; cout: ResolutionCost }
  | { genre: "marqueurSoi"; kind: string }
  | { genre: "pioche" }
  | { genre: "mana"; mana: string }
  /** Sheltering Ancient : un marqueur sur une créature adverse ; Varchild's War-Riders, Wall of Shards : un adversaire, choisi à chaque fois. */
  | { genre: "marqueurAdverse"; kind: string }
  | { genre: "adversaire"; effets: Effect[]; texte: string }
  /** Jötun Grunt : deux cartes d'un même cimetière au-dessous de la bibliothèque. */
  | { genre: "deuxCartesDUnCimetiere" };
