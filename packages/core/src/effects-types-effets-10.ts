import type { Duration } from "./effects-types-condition.js";
import type { GraveyardFilter, PermanentFilter } from "./effects-types-filtres.js";
import type { Amount, Who } from "./effects-types-quantites.js";
import type { CopyExcept } from "./effects-types-sorts.js";
import type { FormeEnPlus } from "./forme-en-plus.js";

/** Effets des votes (701.38), des lancers de dés (706) et des portes de Salle (709.5) : exécution dans `spell-exec/votes-des-salles.ts`. */
export type EffectPart10 =
  /** Ulamog's Reclaimer, Ruin Processor : « put a card an opponent owns from exile into that player's graveyard » (le contrôleur choisit `count` cartes exilées d'adversaires). */
  | { type: "exileToGraveyard"; count: number }
  /**
   * Phyrexian Furnace : « Exile the bottom card of target player's graveyard », Soldevi Digger : « Put the top card of your graveyard on the bottom of your library »,
   * Bone Dancer : « put the top creature card of defending player's graveyard onto the battlefield under your control », Guiding Spirit : « If the top card of target player's graveyard
   * is a creature card, put that card on top of that player's library » (`strict` : la carte du dessus doit elle-même convenir). Le dessus est la dernière arrivée (404.3).
   */
  | { type: "graveyardEdge"; who: Who; edge: "top" | "bottom"; types: string[]; strict?: boolean; to: "exile" | "battlefield" | "libraryTop" | "libraryBottom"; yourControl?: boolean }
  /** Pull from Eternity : « Put target face-up exiled card into its owner's graveyard » (cible `exiledFaceUp`). */
  | { type: "exiledToGraveyard"; target: number }
  /** Gravegouger : « return the exiled cards to their owner's graveyard », Mimic Vat : « return each other card exiled with this artifact … » (`other` : pas celles exilées pendant cette résolution). */
  | { type: "returnExiledToGraveyard"; other?: boolean }
  /**
   * Choix d'une carte dans un cimetière à la résolution, sans cible (608.2d) : « put a creature card from a graveyard onto the battlefield under your control »,
   * « each player returns two land cards from their graveyard to the battlefield », « exile all creature cards from all graveyards ».
   * `who` : les joueurs qui choisissent (absent : le contrôleur) ; `own` : chacun dans son cimetière, sinon dans n'importe lequel ; `all` : toutes les cartes qui conviennent ;
   * `upTo` : « up to » ou « may » (aucune obligation). Les cartes reviennent sous le contrôle de leur propriétaire sauf `yourControl`.
   */
  | { type: "graveyardPick"; /** Realmbreaker : « If this land would leave the battlefield, exile it instead of putting it anywhere else. » */ exileSiPart?: true; filter: GraveyardFilter; who?: Who; /** Grasping Tentacles : « from that player's graveyard » : seuls les cimetières de ces joueurs (le contrôleur choisit). */ from?: Who; own: boolean; count: number; all?: boolean; upTo?: boolean; to: "battlefield" | "hand" | "exile" | /** Repopulate : « Shuffle all creature cards from target player's graveyard into that player's library » (chaque propriétaire mélange ensuite). */ "library"; tapped?: boolean; yourControl?: boolean; counters?: { kind: string; n: number } }
  /** 709.5f-g : « Unlock a locked door of … », « Lock or unlock a door of target Room you control » (`verrouiller`) ; sans cible, une Salle du contrôleur. */
  | { type: "porteDeSalle"; target?: number; verrouiller?: true }
  /** Objets pour lesquels on a voté : ceux qui ont le plus de votes, à égalité compris (`max`), ou chacun de ceux qui en ont reçu (`tous`). */
  | { type: "objetsVotes"; quoi: "max" | "tous"; action: "exile" | "destroy" | "hand" | "stunTap" }
  /** Círdan the Shipwright : « Each player draws a card for each vote they received. » */
  | { type: "piocheParVoteRecu" }
  /** Council Guardian : « ~ gains protection from each color with the most votes or tied for most votes. » */
  | { type: "protectionVotee" }
  /** Expropriate : « For each money vote, choose a permanent owned by the voter and gain control of it. » */
  | { type: "prendreAuxVotants"; option: string; /** Elrond of the White Council : le votant choisit une créature qu'il contrôle, qui gagne « ~ can't attack its owner ». */ choisiesParEux?: true }
  /** Truth or Consequences : « Choose an opponent at random » : il devient « that player ». */
  | { type: "adversaireAuHasard" }
  /** Model of Unity : « … may scry 2 » pour plusieurs joueurs (chacun son regard, 701.22). */
  | { type: "regardDeChacun"; who: Who; count: number }
  /** « Each opponent sacrifices X creatures of their choice, where X is … » : choix dans l'ordre APNAP (101.4), puis sacrifices ensemble. */
  | { type: "sacrificeNombre"; who: Who; filter: PermanentFilter; count: Amount }
  /** Oubliette : « Discard a card and sacrifice a creature, an artifact, and a land » : un permanent différent par sorte (autant que possible, 101.3), tout ensemble. */
  | { type: "sacrificeEnsemble"; filtres: PermanentFilter[]; defausse?: true }
  /** « Each opponent discards X cards, where X is … ». */
  | { type: "defausseNombre"; who: Who; count: Amount }
  /** « Return X cards from your graveyard to your hand », « each player returns up to two cards from their graveyard … » ; `mvTotale` : « any number of cards with total mana value X or less ». */
  | { type: "reprendreCartes"; who: Who; count: Amount | "any"; auPlus?: true; types?: string[]; mvTotale?: Amount }
  /** Círdan, Selvala's Stampede : « may put up to X permanent cards from their hand onto the battlefield ». */
  | { type: "poserPermanents"; who: Who; count: Amount }
  /** Selvala's Stampede : « Reveal cards from the top of your library until you reveal X creature cards. Put those cards onto the battlefield, then shuffle the rest into your library. » */
  | { type: "revelerJusquaNombre"; mot: string; count: Amount }
  /** Grave Endeavor : « Return a creature card from your graveyard to the battlefield with a number of +1/+1 counters on it equal to … ». */
  | { type: "reanimerAvecMarqueurs"; mot: string; kind: string; count: Amount }
  /**
   * Le sort (ou la capacité) de l'événement est copié pour d'autres objets qu'il « could target » (707.10d, 707.10e), chaque copie visant l'un d'eux :
   * - `chaque` : une copie par permanent du `filter` (Zada, Mirrorwing Dragon, Precursor Golem, Agrus Kos) ;
   * - `une` : un seul, choisi à la résolution (Beamsplitter Mage ; `autreAdversaire` : Exterminator Magmarch) ;
   * - `parAdversaire` : pour chaque autre adversaire, lui ou un permanent qu'il contrôle (Zevlor) ;
   * - `source` : « The copy targets ~ » (Ivy) ; `jeton` : le jeton que l'effet vient de créer (Frontline Heroism).
   * `parLanceur` : c'est le joueur de l'événement qui copie (et « they control » le vise).
   */
  | { type: "copiePourCibles"; vers: "chaque" | "une" | "parAdversaire" | "source" | "jeton"; filter?: PermanentFilter; parLanceur?: true; autreAdversaire?: true }
  /** Galadriel, Elven-Queen : « put a +1/+1 counter on your Ring-bearer » (701.54). */
  | { type: "marqueurPorteur"; kind: string; count: number }
  /** Sail into the West : « If return gets more votes, …, then you exile ~ » : le sort va en exil au lieu du cimetière, si la condition est remplie. */
  | { type: "exilerCeSort" }
  /**
   * Brique « jetons copies » (111.10, 707.2) : « [qui] create(s) N [tapped [and attacking]] tokens that are copies of [de], except … » (lecture : `lecteurs/jetons-copies.ts`,
   * exécution : `spell-exec/jetons-copies.ts`). `de` : la carte de l'événement, la source, le permanent qu'elle enchante ou équipe, la carte exilée (par le coût, par la
   * résolution, sinon liée à la source, 607.2a), l'objet de l'effet précédent, la cible `target`, chaque permanent d'un filtre, un permanent choisi à la résolution.
   * `player` : le joueur ciblé dont on copie les permanents (`each`). `qui` : qui crée les jetons (`"controleur"` : le contrôleur de chaque permanent copié).
   * `attaque` : engagé et attaquant (508.4) ; `joueurs` : un jeton par joueur désigné, qui l'attaque. `haste` : « It gains haste », pour la durée `duration`.
   */
  | { type: "jetonsCopies"; de: OrigineCopie; target?: number; player?: number; qui?: Who | "controleur"; nombre?: Amount; except?: CopyExcept; tapped?: true; attaque?: true | { joueurs: Who }; haste?: boolean; /** « exile … . If you do, create … » : seulement si une carte vient d'être exilée. */ siExile?: true; /** « a card exiled with ~ » : une seule des cartes exilées, au choix. */ une?: true }
  /**
   * « Choose a creature type » à la résolution (608.2d) : le choix devient le type choisi de la capacité ou du sort (`chosenType`).
   * `sauf` : « other than Wall » ; `terrain` : « choose a basic land type » ; `contre` : l'effet nuit aux créatures de ce type (conseil par défaut).
   */
  | { type: "choixType"; /** Patriarch's Bidding : « Each player chooses a creature type » (101.4 : dans l'ordre du tour) : tous les types choisis (`chosenTypes`). */ chacun?: true; terrain?: true; sauf?: string; contre?: true }
  /**
   * Changer les types de créature (couche 4) : « becomes the creature type of your choice » (`mode: "choisi"`), « gains all creature types » (`tous`),
   * « loses all creature types » (`aucun`). Sur la cible `target` (`each` : et les suivantes), la source, le permanent enchanté, l'objet de
   * l'événement, ou le groupe `filter` (fixé à la résolution, 611.2c ; `ofTarget` : celui du joueur ciblé). `enPlus` : « in addition to its other types ».
   */
  | { type: "changerTypes"; mode: "choisi" | "tous" | "aucun"; target?: number; each?: boolean; sur?: "source" | "hote" | "event"; filter?: PermanentFilter; player?: number; enPlus?: true; duration?: Duration }
  /** Sea Snidd : « Target land becomes the basic land type of your choice until end of turn » (305.7 : sans `enPlus`, il perd ses capacités imprimées). */
  | { type: "changerTerrain"; target?: number; each?: boolean; filter?: PermanentFilter; enPlus?: true; duration?: "forever" }
  /**
   * Types et couleurs ajoutés (205.1b, 105.3) : « becomes a 4/4 green Bear creature with flying in addition to its other colors and types » (`forme`, lue par
   * `lireFormeEnPlus`). Objet : une cible (`each` : et les suivantes), la source, l'objet de l'événement, un groupe, ou les permanents que la résolution vient de
   * mettre sur le champ de bataille (`sur: "arrives"`). `xDe` : « where X is … » ; `marqueur` : « for as long as it has a flood counter on it » ;
   * `siPas` : « If it isn't a creature, … » (seulement les objets qui n'ont pas ce type de carte) ; `siEst` : « If it's a creature, … ».
   */
  | { type: "devientEnPlus"; forme: FormeEnPlus; target?: number; each?: boolean; sur?: "source" | "hote" | "event" | "arrives"; filter?: PermanentFilter; sauf?: "source"; player?: number; xDe?: Amount; marqueur?: string; siPas?: string; siEst?: string; duration?: Duration }
  /**
   * Brique « devient une copie » (707.2, couche 1 ; lecture : `lecteurs/devient-copie.ts`, exécution : `spell-exec/devient-copie.ts`) : « [sujet] becomes a copy of
   * [modele] [durée][, except …] » pour les formes que `becomeCopy` et `othersBecomeCopy` ne disent pas. `optional` : « you may have … become … ».
   */
  | { type: "devientCopie"; sujet: SujetCopie; modele: ModeleCopie; optional?: true; except?: CopyExcept; duration?: Duration }
  /**
   * Brique « remove … counters from … » (122.1 ; lecture : `lecteurs/retrait-marqueurs.ts`, exécution : `spell-exec/retrait-marqueurs.ts`). `sorte` absente : n'importe
   * quelle sorte, au choix marqueur par marqueur ; `jusqua` : « up to N », « any number of » ; `fois` : « twice X ». `ouMettre` : en mettre un ou en retirer un, au
   * choix (`chaqueSorte` : pour chaque sorte présente). Note le nombre retiré (« … removed this way ») et si tout a été fait (« If you do »).
   */
  | { type: "retirerMarqueurs"; de: SourceDeMarqueurs; nombre: Amount | "tous"; sorte?: string; jusqua?: true; fois?: number; ouMettre?: true; chaqueSorte?: true; /** Skyship Plunderer : « give that permanent or player another counter of that kind » : en mettre un, sans choix. */ sansRetirer?: true; /** « you may remove three … . If you do » : rien si le compte n'y est pas. */ exact?: true }
  /** Porphyry Nodes : « Destroy the creature with the least power » (à égalité, le contrôleur choisit). */
  | { type: "detruireExtreme"; filter: PermanentFilter; stat: "power" | "toughness"; min?: true; noRegen?: true; /** Fall of the Impostor : « exile … among creatures target opponent controls » : seulement les siennes, exilée. */ exil?: true; joueur?: number }
  /** « If planeswalk gets more votes, planeswalk. » (701.31 ; sans la variante Planechase, rien). */
  | { type: "changerDePlan" }
  /** Grave Sifter : « each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand » (101.4 : choix dans l'ordre du tour, retours ensemble). */
  | { type: "eachChooseTypeReturn" };

/** Objets proposés au vote (701.38b) : des permanents, ou des cartes du cimetière du contrôleur ; `facultatif` : « up to one ». */
export interface ObjetsVote {
  filter?: PermanentFilter;
  cimetiere?: string[];
  facultatif?: true;
  label: string;
}

/** D'où `retirerMarqueurs` retire : la source, l'objet de l'événement (sinon la source), le permanent enchanté ou équipé, une cible (permanent, carte suspendue ou adversaire), chaque permanent d'un groupe, ou des permanents choisis (« from among »). */
export type SourceDeMarqueurs = "source" | "event" | "hote" | { cible: number } | { groupe: PermanentFilter; autres?: true; /** « all permanents that player controls ». */ deLEvenement?: true } | { parmi: PermanentFilter };

/** Ce qui devient la copie (`devientCopie`) : la source, l'objet de l'événement, le permanent enchanté ou équipé, une cible (`each` : et les suivantes), un groupe fixé à la résolution. */
export type SujetCopie = "source" | "event" | "hote" | { cible: number; each?: true } | { groupe: PermanentFilter };
/** Ce qui est copié (`devientCopie`) : pareil, un permanent choisi à la résolution (608.2d), une carte exilée avec la source, ou la carte que cette résolution vient d'exiler. */
export type ModeleCopie = "source" | "event" | "hote" | "exileeAinsi" | { cible: number } | { choix: PermanentFilter; another?: true } | { exileeAvec: string[] };

/** Ce que copient les jetons de `jetonsCopies`. */
export type OrigineCopie = "event" | "self" | "attached" | "exiled" | "last" | "cible" | /** Kambal : chaque objet de l'événement groupé. */ "lot" | /** « for each of them » : toutes les cibles à partir de ce rang. */ { cibles: number } | /** « for each creature card exiled this way ». */ { ainsi: "exile" | "graveyard"; type?: string } | { each: PermanentFilter; other?: true } | { choix: PermanentFilter; another?: true };
