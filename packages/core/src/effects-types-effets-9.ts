import type { Duration } from "./effects-types-condition.js";
import type { DureeInterdiction, Interdit } from "./interdictions.js";
import type { SpellClass } from "./statics-filtres.js";
import type { PermanentFilter } from "./effects-types-filtres.js";
import type { Amount, BorneMv, Who } from "./effects-types-quantites.js";

/** « with the same name as … » : l'objet dont on prend le nom (201.2) : celui de l'événement, une cible, la source, ou l'un des permanents d'un filtre. */
export type RefNom = "event" | "self" | /** Infernal Tutor : la carte révélée, choisie ou exilée juste avant. */ "dessus" | { target: number } | { autre: PermanentFilter };

/** Un groupe d'objets dont on prend les noms (201.2) : ton cimetière, les permanents d'un filtre, les malédictions attachées au même joueur que la source, les sorts lancés ce tour. */
export type GroupeDeNoms = "cimetiere" | "attachesAuJoueur" | { permanents: PermanentFilter };

/**
 * Filtre d'une carte regardée, révélée ou meulée (brique « dessus de la bibliothèque ») : l'une des branches convient (« a Mount creature card or a
 * Plains card »). Dans une branche, tout doit convenir.
 */
export interface BrancheCarte {
  /** Mots de la ligne de type : types et supertypes en minuscules (« permanent », « historic » compris), sous-types avec leur majuscule. */
  mots?: string[];
  sauf?: string[];
  /** Une de ces couleurs (lettres). */
  couleurs?: string[];
  incolore?: true;
  mv?: BorneMv;
  force?: BorneMv;
  endurance?: BorneMv;
  /** « with {X} in its mana cost » (Paradox Surveyor). */
  coutX?: true;
  /** « with flash or flying » : l'un de ces mots-clés. */
  motsCles?: string[];
  /** Kinship : « shares a creature type with ~ » ; `event` : avec la créature de l'événement (Heirloom Blade). */
  typeCreature?: "self" | "event";
  /** Kasmina, Enigma Sage : « that shares a color with this planeswalker » (105.4 : au moins une couleur en commun) ; `event` : avec l'objet de l'événement. */
  couleurCommune?: "self" | "event";
  /** « shares a card type with that permanent » (Amareth). */
  typeCarte?: "event";
  /** « a card named X » (ou « X or Y ») ; « ~ » : le nom de la source. `sansNom` : « not named ~ ». */
  noms?: string[];
  sansNom?: string[];
  /** « with the same name as that creature ». */
  memeNom?: RefNom;
  /** Frostpyre Arcanist, Candles of Leng : « with the same name as a card in your graveyard / a permanent » ; Light-Paws : « with a different name than each Aura you control ». */
  nomParmi?: GroupeDeNoms;
  autreNomQue?: GroupeDeNoms;
  /** « a multicolored card » (Supply // Demand). */
  multicolore?: true;
  /** « a land card with a basic land type » (305.6). */
  typeDeBase?: true;
  /** « with no abilities » (Fang-Druid Summoner). */
  sansCapacite?: true;
  /** « with mana value 4 or 5 » : l'une de ces valeurs. */
  mvParmi?: number[];
  /** Gyruda, Doom of Depths : « with an even mana value » (zéro est pair). */
  mvParite?: "pair" | "impair";
  /** « with power or toughness 6 or greater » (Rootless Yew). */
  forceOuEndurance?: BorneMv;
  /** « an Aura card that could enchant that creature » : l'hôte. */
  peutEnchanter?: "self" | "event";
  /** « of the chosen type » (le type de créature choisi par la source). */
  typeChoisi?: true;
}
export type FiltreCarte = BrancheCarte[];

export type ZoneFouille = "library" | "graveyard" | "hand";
/** Un lot de cartes à trouver ; sans `filtre`, une quantité de cartes quelconques, à trouver obligatoirement (701.23d). `toutes` : « all cards with … ». */
export interface LotFouille {
  filtre?: FiltreCarte;
  max: Amount | "any";
  toutes?: true;
}

/** Où va une carte du dessus : `shuffle` : mélangée dans la bibliothèque. */
export type ZoneDessus = "hand" | "battlefield" | "graveyard" | "exile" | "top" | "bottom" | "shuffle";

/**
 * Condition d'un effet sur les cartes regardées, révélées, meulées ou exilées par le début de l'effet (608.2c) : `filtre` : l'une d'elles convient
 * (« If it's a land card, … ») ; `pris` : le dernier choix ou la dernière prise a eu lieu (« If you do », `false` : « If you don't ») ; avec les deux,
 * une carte prise convient (« If you put a Town card into your hand this way ») ; `non` : la condition de type est fausse (« Otherwise, … »).
 */
export interface ConditionDessus {
  filtre?: FiltreCarte;
  pris?: boolean;
  /** « a land card was milled this way » : n'importe laquelle des cartes regardées ou meulées, pas seulement « it » (la carte du dessus, trouvée ou choisie). */
  parmi?: true;
  non?: true;
}

export type EffectPart9 =
  /**
   * Brique « dessus de la bibliothèque » : regarder ou révéler les cartes du dessus. Les effets `topTake`, `topRest`, `topReveal`, et la condition
   * `ifTop` de n'importe quel effet, portent ensuite sur elles.
   */
  | {
      type: "topLook";
      who: Who;
      count: Amount;
      how: "look" | "reveal";
      /** « You may look at / reveal … » : le contrôleur choisit (`ifTop.pris`). */
      may?: true;
      /** Planeswalker's Fury : « reveals a card at random from their hand » : des cartes de la main, tirées au hasard, à la place du dessus de la bibliothèque. */
      mainAuHasard?: true;
      /** « reveal cards from the top … until you reveal a nonland permanent card » (`count` : combien en trouver) ; « that card » est la carte trouvée. */
      until?: FiltreCarte;
      /** Bloodline Shaman : « {T}: Choose a creature type. Reveal … » : une capacité le fait choisir à la résolution (un sort, en le lançant). */
      choixType?: true;
    }
  /** Prendre des cartes parmi elles. `hits` : « it », « that card » ; `max` : au plus ce nombre, ou toutes celles qui conviennent (`all`). */
  | {
      type: "topTake";
      filtre?: FiltreCarte;
      hits?: true;
      max: Amount | "all" | "any";
      /** Prise facultative (« you may », « up to », « any number of »). */
      may?: true;
      /** Sans zone : choisies et révélées, la suite les déplace (« then put that card on top … »). */
      to?: ZoneDessus;
      tapped?: true;
      attacking?: true;
      reveal?: true;
      /** « under your control » (sinon sous celui du propriétaire de la bibliothèque). */
      yours?: true;
      /** « a creature card and/or a land card » : au plus une carte par branche de `filtre`. */
      chacune?: true;
      /** « with total mana value N or less ». */
      totalMv?: Amount;
      /** « a random creature card » (Getaway Barrel). */
      random?: true;
      /** « puts it onto the battlefield » : c'est le propriétaire de la bibliothèque qui choisit (Gate to the Aether). */
      chooser?: "owner" | /** Intuition, Gifts Ungiven : « target opponent / an opponent chooses one of them » : ce joueur choisit parmi les cartes de l'autre. */ { joueur: Who };
      /** Les cartes choisies par l'adversaire iront dans la main ou sur le champ de bataille : l'option recommandée est la moins chère (sinon, la plus chère). */
      moinsChere?: true;
      /** « with a finality counter on it » ; `counterCount` : « with seven charge counters on it ». */
      counter?: string;
      counterCount?: number;
      /** « attached to ~ / that creature / that player / target creature » (303.4i : une Aura qui ne peut pas l'enchanter reste où elle est). */
      attache?: "self" | "event" | "eventPlayer" | { target: number };
    }
  /**
   * Recherche (701.23) : `who` cherche dans ses zones, ou le contrôleur dans celles de `chez` (« search that player's library ») ; les cartes trouvées
   * deviennent « it / them » pour `topTake`, `topRest` et `ifTop`. `auChoix` : « library and/or graveyard », le joueur choisit où il cherche.
   */
  | { type: "topSearch"; who: Who; chez?: Who; zones: ZoneFouille[]; auChoix?: true; may?: true; lots: LotFouille[]; nomsDifferents?: true; totalMv?: Amount; reveal?: true }
  /** 701.68a « blight N » imposé (Sinister Gnarlbark : « draw a card and blight 1 » ; High Perfect Morcant : « each opponent blights 1 ») : chaque joueur met N marqueurs -1/-1 sur une créature qu'il contrôle. */
  | { type: "blight"; who: Who; count: number }
  /** Shadow of Doubt : « Players can't search libraries this turn. » */
  | { type: "noSearchTurn" }
  /** Chaque bibliothèque fouillée par `topSearch` est mélangée (aucune si le joueur n'a pas cherché). */
  | { type: "topShuffle" }
  /** « Put the rest … » ; `random` : dans un ordre aléatoire, sinon leur propriétaire les range (401.4). */
  | { type: "topRest"; to: ZoneDessus; random?: true; /** « put the rest onto the battlefield tapped ». */ tapped?: true }
  /** « You may reveal it / that card » (kinship) : `ifTop.pris` dit s'il l'a fait. */
  | { type: "topReveal"; may?: true }
  /** « That creature gains haste [until end of turn] » : la carte que `topTake` vient de mettre sur le champ de bataille. */
  | { type: "topGain"; keywords: string[]; forever?: true; /** « until your next turn » (611.2b). */ nextTurn?: true }
  /**
   * Capacité retardée sur un objet (603.7), brique commune « <action> it at the beginning of the next end step / at end of combat » :
   * Brackwater Elemental (« sacrifice it … »), Clockwork Dragon (« remove a +1/+1 counter from it at end of combat »), Saltskitter (« return it to the battlefield … »).
   * `text` = corps lu de la capacité, avec « ~ » pour l'objet (relu à la création de la capacité retardée) ; `of` : l'objet (la source de la capacité,
   * la carte de l'événement, les objets de l'effet précédent, une cible) ; `step` : prochaine étape de fin (`yourEnd` : la vôtre) ou fin de combat.
   */
  | { type: "delayedObject"; text: string; step: "end" | "yourEnd" | "endCombat" | /** Waylay, Thawing Glaciers : « at the beginning of the next cleanup step » (514.3a). */ "cleanup" | /** « at the beginning of your / their / the next upkeep » : ton prochain entretien, celui du propriétaire de l'objet, le prochain quel qu'il soit. */ "yourUpkeep" | "ownerUpkeep" | "upkeep"; of: "self" | "event" | "last" | { target: number } | /** Les objets d'effets précédents, comptés depuis celui-ci (1 = le précédent). */ { avant: number[] }; /** « You may put a land … onto the battlefield. If you do, … » : seulement si ces effets précédents ont touché un objet. */ siObjets?: number[]; /** Sawtooth Ogre : la source de la capacité retardée reste la source d'origine, l'objet est « that creature » dans `text`. */ porteur?: true }
  /** Curtain of Light, Trap Runner, Fog Patch : « … becomes blocked » (509.1h) : l'attaquant devient bloqué sans bloqueur. */
  | { type: "devientBloquee"; target?: number; filter?: PermanentFilter }
  /** Elder Land Wurm : « it loses defender » : la créature de l'événement, sinon la source. */
  | { type: "perdMotsCles"; keywords: string[] }
  /**
   * Spry and Mighty : « Choose exactly two creatures you control. » ; Ultimate Magic: Meteor : « For each opponent, choose an artifact or land that player
   * controls. » (`parAdversaire`) : le contrôleur choisit sans cibler, à la résolution (608.2d) ; moins de `count` permanents possibles : aucun choix.
   * Les phrases suivantes les désignent par `PermanentFilter.objets` « choisis ».
   */
  | { type: "unblockableByMostLife"; /** The Black Gate : la cible ne peut pas être bloquée par les créatures d'un joueur choisi parmi ceux qui ont le plus de PV. */ target: number }
  | { type: "choisirPermanents"; filter: PermanentFilter; count: number; parAdversaire?: true; /** Mount Doom : parmi les permanents de tous les joueurs, « jusqu'à » `count`. */ tous?: true }
  /** Pako : « exile the top card of each player's library and put a fetch counter on each of them » : des marqueurs sur les cartes que l'effet précédent vient d'exiler. */
  | { type: "counterExiled"; kind: string; count: number }
  /**
   * Aisling Leprechaun : « that creature becomes green » (couche 5) : un groupe (`filter`), une cible, ou la source (`soi`). Tam : « becomes all colors » ;
   * `auChoix` : « becomes the color of your choice » (« plusieurs » : « the color or colors of your choice » ; « choisie » : « the chosen color », celle de la source), choisie à la résolution (608.2d).
   */
  | { type: "changerCouleur"; filter?: PermanentFilter; target?: number; soi?: true; auChoix?: true | "plusieurs" | "choisie"; colors: string[] }
  /** Turf Wound, Living Breakthrough, Single Combat, Skullcrack : ce que ces joueurs ne peuvent pas faire, et combien de temps (`interdictions.ts`). `ownerOf` : le propriétaire de cette cible. */
  | { type: "interdire"; who: Who | { ownerOf: number }; quoi: Interdit[]; duree: DureeInterdiction; /** « Choose a [nonland] card name » : le nom demandé pendant la résolution (`nom: "choisi"`). */ nommer?: "tous" | "nonland" | "creature" }
  /** Domri, Insist (`prochain`), Autumn's Veil (`par` : ces couleurs seulement) : les sorts de ces catégories que le contrôleur lance ce tour ne peuvent pas être contrecarrés. */
  | { type: "sortsIncontrables"; classes: SpellClass[]; prochain?: true; par?: string[] }
  /**
   * « It gains haste. », « The token created this way gains … », « If it would leave the battlefield, exile it instead … », « Put three +1/+1 counters on that token » :
   * ce que reçoivent les objets d'effets précédents encore sur le champ de bataille (`avant` : rangs comptés depuis celui-ci, 1 = le précédent). Sans `duration` : jusqu'à la fin du tour.
   */
  | { type: "gainPrecedents"; avant: number[]; keywords?: string[]; textes?: string[]; exilSiPart?: true; marqueurs?: { kind: string; /** Une quantité : Alien Invasion (« for each invasion counter on this enchantment »). */ n: Amount }; duration?: Duration }
  /**
   * Swift Warkite, Hellkite Courser, Emperor of Bones, Command Beacon : une carte de ces zones, choisie sans cibler à la résolution (608.2d), va sur le champ de bataille
   * ou en main. `commandant` : un commandant dont on est le propriétaire (903.3) ; `toutes` : toutes les cartes qui conviennent, sans choix.
   */
  | { type: "deplacerCarte"; /** Dread Tiller : « … tapped ». */ engagee?: true; zones: ("hand" | "graveyard" | "command" | "exiledWith")[]; filter?: PermanentFilter; commandant?: true; to: "battlefield" | "hand"; facultatif?: true; toutes?: true; finalite?: true }
  /** Skirk Alarmist : « Turn target face-down creature you control face up » (701.40g). */
  | { type: "retournerCible"; target: number }
  /** Vexing Shusher : « Target spell can't be countered ». */
  | { type: "sortIncontrable"; target: number };
