import type { Effect } from "./effects-types-condition.js";
import type { ResolutionCost, TargetSpec } from "./effects-types-cibles.js";
import type { TokenSpec } from "./effects-types-sorts.js";

/** Préconstruits, partie 5a : effets de `lecteurs/precons-lot5a.ts`, exécutés par `spell-exec/precons-lot5a.ts`. */
export type EffectPart37 = { type: "preconsLot5a"; op: OpLot5a };

/** Les opérations de `preconsLot5a` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot5a =
  /** Curse of Inertia : le joueur attaquant peut engager ou dégager la cible qu'il a choisie. */
  | { op: "engagerOuDegagerParEvenement"; target: number }
  /** Manifold Insights : chaque adversaire, dans l'ordre du tour, choisit une carte non-terrain différente parmi les cartes révélées. */
  | { op: "revelerEtFaireChoisir"; cartes: number }
  /** Seize the Spotlight : gloire (contrôle d'une créature jusqu'à la fin du tour) ou fortune (une carte et un Trésor). */
  | { op: "gloireOuFortune"; fortune: Effect[] }
  /** Order of Succession : chacun choisit une créature du joueur suivant dans le sens choisi ; tous les contrôles changent ensemble. */
  | { op: "succession" }
  /** Hoarder's Greed : les effets, un affrontement (701.30), et on recommence tant qu'il est gagné. */
  | { op: "recommencerSiGagne"; effets: Effect[] }
  /** Auspicious Starrix : exiler jusqu'à X cartes de permanent, puis les mettre ensemble sur le champ de bataille. */
  | { op: "exilerJusquaPermanents" }
  /** Mirror Match : un jeton copie de chaque attaquant qui te vise, qui le bloque ; exilés à la fin du combat. */
  | { op: "copiesQuiBloquent" }
  /** Depthshaker Titan : les cibles deviennent des créatures-artefacts 3/3 (sans durée), sacrifiées à la prochaine étape de fin. */
  | { op: "devenirCreaturesArtefacts"; force: number; endurance: number }
  /** Flickerform : exiler la créature enchantée et ses Auras ; elles reviennent à la prochaine étape de fin. */
  | { op: "exilerAvecSesAuras" }
  /** Flickerform, la capacité retardée : la créature d'abord, puis les Auras qui peuvent l'enchanter. */
  | { op: "revenirAvecSesAuras" }
  /** Scriv (jeton Contrat) : +2/+0 si elle attaque un adversaire du contrôleur du jeton, sinon son contrôleur perd 2 PV. */
  | { op: "contrat"; force: number; perte: number }
  /** Three Dog : payer (dont sacrifier une Aura) ; quand c'est fait, la capacité réflexe copie cette Aura (ses valeurs copiables, 707.2) sur chaque autre attaquante. */
  | { op: "payerPuisCopierAura"; cost: ResolutionCost }
  | { op: "copierAuraSurAttaquantes"; dataId: string; faceIndex: number }
  /** Forum Filibuster : créer le jeton, puis une capacité réflexe (603.12) qui le retient. */
  | { op: "jetonPuisRetourAttache"; token: TokenSpec; cible: TargetSpec }
  | { op: "revenirAttacheAuJeton"; target: number; jeton: string }
  /** Shifting Shadow : `donneur` : l'Aura qui donne la capacité (201.5a). */
  | { op: "ombreChangeante"; donneur: string }
  /** Hildibrand Manderville : la carte peut être lancée comme une Aventure depuis le cimetière jusqu'à la fin de ton prochain tour. */
  | { op: "aventureDepuisCimetiere" }
  /** Fisher's Talent : regarder la carte du dessus, la révéler si c'est un terrain (alors un jeton), puis piocher. */
  | { op: "regarderRevelerTerrain"; siRevelee: Effect[] }
  /** Crafty Cutpurse : ce tour, les jetons qui seraient créés sous le contrôle d'un adversaire le sont sous le tien (616.1b). */
  | { op: "detournerLesJetons" }
  /** Animal Friend : un jeton, avec un marqueur par Aura et Équipement attachés, sauf l'Aura qui donne la capacité (201.5a). */
  | { op: "jetonSelonAttaches"; token: TokenSpec; kind: string; donneur: string };
