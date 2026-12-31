import type { Effect } from "./effects-types-condition.js";

/** Préconstruits, lot 4 (cimetière et marqueurs) : effets de `lecteurs/precons-lot4.ts`, exécutés par `spell-exec/precons-lot4.ts`. */
export type EffectPart36 = { type: "preconsLot4"; op: OpLot4 };

/** Les opérations de `preconsLot4` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot4 =
  /** Runic Repetition : une carte exilée avec le flashback, à vous, revient en main. */
  | { op: "mainDepuisExil"; target: number }
  /** Jared Carthalion −3 : des marqueurs +1/+1 égaux au nombre de couleurs sur chaque cible. */
  | { op: "marqueursParCouleur" }
  /** Jared Carthalion −6 : la carte multicolore revient en main ; si elle avait les cinq couleurs, la suite a lieu. */
  | { op: "rendreSiCinqCouleurs"; target: number; suite: Effect[] }
  /** Desecrate Reality (adamant) : une carte de permanent de valeur de mana impaire de ton cimetière revient sur le champ de bataille. */
  | { op: "revenirImpair" }
  /** Endless Detour : le propriétaire de la cible la met au-dessus ou au-dessous de sa bibliothèque. */
  | { op: "detour"; target: number }
  /** The Promise of Kahless : sacrifier un Klingon ou un Guerrier pour faire revenir tous les autres. */
  | { op: "promesseDeKahless"; types: string[] }
  /** Insatiable Frugivore : un jeton Nourriture, puis, en exilant trois cartes du cimetière, on recommence. */
  | { op: "gourmand"; cartes: number }
  /** Kathril : un marqueur par mot-clé présent parmi les cartes de créature du cimetière, puis un +1/+1 sur Kathril par marqueur posé. */
  | { op: "kathril"; mots: string[] }
  /** Aven Courier : copier un marqueur d'un permanent sur la cible qui n'en a pas de ce genre. */
  | { op: "copierUnMarqueur"; target: number }
  | { op: "deplacerUnMarqueurVersEvenement" }
  | { op: "donnerExhumation"; cost: string }
  /** Contractual Safeguard : un genre de marqueur choisi sur une de tes créatures, posé sur chacune des autres. */
  | { op: "partagerUnMarqueur" }
  /** Exotic Pets : pour chaque genre de marqueur sur tes créatures, un marqueur de ce genre sur l'un des deux jetons créés par les effets précédents. */
  | { op: "marqueursSurJetons" }
  /** Slippery Bogbonder : déplacer les marqueurs voulus des créatures que tu contrôles sur la cible. */
  | { op: "deplacerVersCible"; target: number }
  /** Eventide's Shadow : retirer les marqueurs voulus des permanents ; piocher et perdre autant. */
  | { op: "retirerEtPiocher" }
  /** Strength of the Tajuru : X marqueurs +1/+1 sur chaque cible à partir de la première. */
  | { op: "marqueursSurToutes"; kind: string }
  /** Mission Briefing : un éphémère ou rituel de ton cimetière devient lançable ce tour (exilé ensuite). */
  | { op: "permettreDuCimetiere" }
  /** Urge to Feed : engager des Vampires dégagés, un marqueur +1/+1 sur chacun. */
  | { op: "engagerEtMarquer"; sousType: string }
  /** Gilraen : exiler la cible ; la faire revenir tout de suite, ou à la prochaine étape de fin avec deux marqueurs. */
  | { op: "exilerPuisRendre"; target: number }
  /** Vastwood Hydra : répartir un nombre de marqueurs +1/+1 (ceux qu'elle avait) entre tes créatures. */
  | { op: "repartirMarqueursMorts" }
  /** Yannik : exiler une autre créature tant que Yannik reste, puis répartir X marqueurs (X = sa force). */
  | { op: "exilerEtRepartir" }
  /** Summoner's Sending : exiler une carte de créature d'un cimetière pour un jeton Esprit. */
  | { op: "envoi"; target: number; seuil: number; jeton: Effect[] }
  /** Winter (Delirium) : exiler des cartes avec au moins quatre types, puis en mettre une de permanent en jeu avec un marqueur final. */
  | { op: "delireExil"; types: number }
  /** Inspirit, Flagship Vessel : un marqueur +1/+1 ou deux marqueurs de charge, au choix, sur la cible. */
  | { op: "marqueursAuChoix"; target: number; choix: { kind: string; n: number }[] }
  /** Augusta : chaque joueur exile une carte de son cimetière ; les non-terrains donnent autant de marqueurs à la cible. */
  | { op: "exilerChacunEtMarquer" }
  /** Grime Gorger : une carte de chaque type du cimetière du joueur défenseur ; un marqueur par carte. */
  | { op: "exilerUneParType" }
  /** Next of Kin : mettre une créature de valeur de mana inférieure, puis l'Aura revient attachée à elle. */
  | { op: "procheParent" }
  /** Behemoth of Vault 0 : payer autant d'énergie que la valeur de mana de la cible pour la détruire. */
  | { op: "payerPourDetruire"; target: number }
  /** The Motherlode : énergie égale aux terrains non de base de l'adversaire choisi. */
  | { op: "energieParTerrains"; target: number }
  /** Mutated Cultist : retirer tous les marqueurs de la cible (permanent ou adversaire) ; le prochain sort coûte {1} de moins par marqueur. */
  | { op: "retirerEtReduire"; target: number }
  /** Gluttonous Hellkite : chaque joueur sacrifie X créatures ; il arrivera avec deux marqueurs par créature sacrifiée. */
  | { op: "sacrificeGlouton" }
  /** Oft-Nabbed Goat : son propriétaire pioche, les autres perdent autant de PV que de marqueurs -1/-1. */
  | { op: "chevreLegere" }
  /** Jailbreak : la carte revient chez son adversaire, puis une de tes cartes de valeur égale ou moindre. */
  | { op: "evasion"; target: number }
  /** Helmut Zemo : lancer l'éphémère ou le rituel ciblé, puis un marqueur +1/+1 sur la source. */
  | { op: "lancerEtMarquer"; target: number }
  /** Zack Fair : ses marqueurs et l'un de ses Équipements passent sur la créature ciblée. */
  | { op: "heritageDeZack"; target: number }
  /** Sinister Concierge : s'exiler avec des marqueurs temps, puis une créature ; les deux gagnent la suspension. */
  | { op: "suspendreAvecCible"; target: number; marqueurs: number }
  /** Moorland Rescuer : des cartes de créature de force totale au plus X reviennent ; la source est exilée. */
  | { op: "secoursDeForce" }
  /** Charnel Serenade : une carte de créature de ton cimetière revient avec un marqueur final. */
  | { op: "revenirAvecFinalite" }
  /** Nezumi Graverobber : exiler la carte ciblée, puis basculer si ce cimetière est vide (710). */
  | { op: "exilerPuisBasculer"; target: number }
  /** Skyclave Shade : la carte, encore au cimetière, peut être lancée ce tour. */
  | { op: "relancerCeTour" }
  /** Doom's Time Platform : exiler une carte non-terrain avec des marqueurs temps ; elle gagne la suspension. */
  | { op: "exilerEnSuspension"; target: number; marqueurs: number };
