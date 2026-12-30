import type { PermanentFilter } from "./effects-types.js";

/** Éphémères et rituels : lecture `lecteurs/ephemeres-et-rituels.ts`, exécution `spell-exec/ephemeres-et-rituels.ts`. */
export type EffectPart27 =
  /**
   * Turn to Slag, Strip Bare, Disarm : « destroy all Equipment attached to that creature », « unattach all Equipment from it » : ce qui est attaché à la cible, ou l'était au début de
   * la résolution si elle est partie (608.2h). `avecHote` (Eaten by Spiders, Soul Nova) : la cible part en même temps ; `auPlusUn` : un seul, au choix ; `each` : toutes les cibles à partir de `target`.
   */
  | { type: "attachesDe"; target: number; each?: true; filtre: PermanentFilter; action: "destroy" | "exile" | "detacher"; avecHote?: true; auPlusUn?: true }
  /** Amass the Components, See Beyond, Sawtooth Loon (ordre choisi, 401.4) : « put a card from your hand on the bottom of your library », « shuffle a card from your hand into your library ». `facultatif` : « you may … . If you do, … » (`ifPaid`). */
  | { type: "mainDansBibliotheque"; nombre: number; ou: "bottom" | "top" | "melange"; facultatif?: true }
  /** Vow to Erebor, Unexpected Request : « attach an Equipment you control to it » : un de tes Équipements, choisi à la résolution (608.2d), à cette cible (301.5c). */
  | { type: "equiperCible"; target: number };
