import type { Amount, BorneMv, Who } from "./effects-types-quantites.js";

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
  /** « shares a card type with that permanent » (Amareth). */
  typeCarte?: "event";
  /** « of the chosen type » (le type de créature choisi par la source). */
  typeChoisi?: true;
}
export type FiltreCarte = BrancheCarte[];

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
      chooser?: "owner";
      /** « with a finality counter on it ». */
      counter?: string;
    }
  /** « Put the rest … » ; `random` : dans un ordre aléatoire, sinon leur propriétaire les range (401.4). */
  | { type: "topRest"; to: ZoneDessus; random?: true }
  /** « You may reveal it / that card » (kinship) : `ifTop.pris` dit s'il l'a fait. */
  | { type: "topReveal"; may?: true }
  /** « That creature gains haste [until end of turn] » : la carte que `topTake` vient de mettre sur le champ de bataille. */
  | { type: "topGain"; keywords: string[]; forever?: true };
