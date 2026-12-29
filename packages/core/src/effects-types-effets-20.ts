import type { PermanentFilter } from "./effects-types.js";

/** Couleurs et types de terrain : lecture `lecteurs/couleurs.ts`, exécution `spell-exec/couleurs.ts`. */
export type EffectPart20 =
  /** Bathe in Light, Wash Out : « Choose a color. » à la résolution (608.2d) : gardée par la source de l'effet (`chosenType`), relue par « of the chosen color ». */
  | { type: "nommerCouleur"; /** L'effet nuit aux permanents de cette couleur : la plus présente chez les adversaires est proposée d'abord. */ contre?: true }
  /**
   * Apostle's Blessing, Pale Wayfarer, Samite Elder : une protection choisie (608.2d) ou calculée à la résolution, jusqu'à la fin du tour. `aussi` : proposée en plus
   * des couleurs (« from artifacts or from the color of your choice ») ; `par` : le contrôleur de la cible choisit ; `couleursDe` : celles de cette cible, sans choix ;
   * `toi` : le joueur (702.16e).
   */
  | { type: "protectionAuChoix"; target?: number; each?: boolean; sur?: "source" | "hote" | "event" | "arrives"; filter?: PermanentFilter; toi?: true; aussi?: "artifacts" | "colorless"; par?: "controleur"; couleursDe?: number }
  /** Mind Bend, Trait Doctoring (612.1) : un mot de couleur ou un type de terrain de base remplacé partout dans le texte et la ligne de type de la cible. */
  | { type: "changerMots"; target: number };
