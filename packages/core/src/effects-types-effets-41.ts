/** Préconstruits, partie 5e : effets de `lecteurs/precons-lot5e.ts`, exécutés par `spell-exec/precons-lot5e.ts`. */
export type EffectPart41 = { type: "preconsLot5e"; op: OpLot5e };

/** Les opérations de `preconsLot5e` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot5e =
  /** Dispersal : chaque adversaire renvoie en main son permanent non-terrain de plus grande valeur de mana (à son choix en cas d'égalité), tous en même temps. */
  | { op: "rendreLePlusCher" }
  /** Foreboding Steamboat : chaque joueur choisit ces créatures, exilées jusqu'à ce que la source parte. */
  | { op: "exilerDesCreaturesChacun"; nombre: number }
  /** Foreboding Steamboat : une carte exilée avec la source va au cimetière de son propriétaire ; les effets suivants (`ifPaid`) en dépendent. */
  | { op: "exileeAuCimetiere" }
  /** Case (719.3a) : « this Case becomes solved ». */
  | { op: "resoudreLAffaire" }
  /** Stilt-Man : la cible gagne cette capacité jusqu'à la fin de ton prochain tour. */
  | { op: "donnerJusquAFinDeTonProchainTour"; target: number; capacite: string }
  /** Sudden Substitution : échanger le contrôle du sort et de la créature, puis le contrôleur du sort peut en changer les cibles. */
  | { op: "echangerSortEtCreature"; sort: number; creature: number }
  /** Boltbender : de nouvelles cibles pour autant d'autres sorts et capacités qu'on veut. */
  | { op: "nouvellesCibles" }
  /** Showstopping Surprise : retourner la cible face visible si elle est face cachée. */
  | { op: "retournerVisible"; target: number };
