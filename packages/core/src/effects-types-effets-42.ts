import type { CopyExcept, TokenSpec } from "./effects-types-sorts.js";

/** Préconstruits, partie 5f : effets de `lecteurs/precons-lot5f.ts`, exécutés par `spell-exec/precons-lot5f.ts`. */
export type EffectPart42 = { type: "preconsLot5f"; op: OpLot5f };

/** Les opérations de `preconsLot5f` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot5f =
  /** Kefka : après les lancers de l'effet précédent, chaque propriétaire d'un sort lancé ainsi perd sa valeur de mana en PV. */
  | { op: "proprietairesPerdent" }
  /** Locke : jusqu'à la fin du tour, lancer un sort parmi les cartes que l'effet précédent a meulées (à son prix et à son rythme). */
  | { op: "lancerUneMeulee" }
  /** Strago and Relm : le joueur ciblé exile jusqu'à un éphémère, un rituel ou une créature, à lancer gratuitement tout de suite ; un sort de créature gagne ceci. */
  | { op: "exilerPuisLancer"; target: number; gains: { keywords: string[]; abilities: string[] } }
  /** Espers to Magicite : « When you do, choose up to one target creature card exiled this way » (capacité réflexe, 603.12), puis un jeton copie. */
  | { op: "reflexeCopierUneExilee"; except: CopyExcept }
  /** La suite de `reflexeCopierUneExilee`. */
  | { op: "jetonCopieDeLaCible"; target: number; except: CopyExcept }
  /** Rejoin the Fight : chaque adversaire, dans l'ordre, choisit une carte de créature de ton cimetière ; toutes reviennent ensemble. */
  | { op: "chaqueAdversaireChoisitUneMorte" }
  /** Life of the Party : chaque adversaire crée un jeton copie de l'objet de l'événement, provoqué pour le reste de la partie. */
  | { op: "copiesProvoqueesPourChacun" }
  /** Master of Ceremonies. */
  | { op: "argentAmisSecrets"; jeton: TokenSpec }
  /** Zurzoth : le contrôleur et les joueurs attaqués piochent, puis défaussent au hasard. */
  | { op: "piocherPuisDefausserAuHasard" }
  /** Excess : un Trésor par créature que tu contrôlais et qui a infligé des blessures de combat à un joueur ce tour. */
  | { op: "tresorParCreatureQuiABlesse" }
  /** Archfiend of Spite : le contrôleur de la source perd ce nombre de PV, à moins de sacrifier autant de permanents. */
  | { op: "perdreOuSacrifier" }
  /** Chainer : ce tour, lancer un sort de ce type depuis son cimetière (une fois par résolution). */
  | { op: "unSortDuCimetiere"; types: string[] }
  /** Boneyard Parley : les cartes ciblées, exilées, sont séparées en deux piles par un adversaire. */
  | { op: "pilesDesExilees" }
  /** Vesuvan Drifter. */
  | { op: "revelerPourDevenirCopie"; except: CopyExcept }
  /** Planeswalker's Mischief. */
  | { op: "revelerAuHasardPuisExiler"; target: number }
  /** Psychic Battle : la plus grande valeur révélée peut changer les cibles de l'objet de l'événement. */
  | { op: "duelPourLesCibles" }
  /** Shared Fate : le joueur qui aurait pioché exile, face cachée, la carte du dessus de la bibliothèque d'un de ses adversaires. */
  | { op: "exilerChezUnAdversaire" }
  /** Space Beleren, +1. */
  | { op: "blocageParSecteur" }
  /** Space Beleren, -1 et -5 : sur chaque créature du secteur choisi. */
  | { op: "surLeSecteur"; faire: "marqueur" | "detruire" };
