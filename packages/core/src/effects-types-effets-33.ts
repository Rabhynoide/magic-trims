import type { TokenSpec } from "./effects-types-sorts.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Préconstruits, lot 1 (bibliothèque, jetons, Auras) : effets de `lecteurs/precons-bibliotheque.ts`, exécutés par `spell-exec/precons-bibliotheque.ts`. */
export type EffectPart33 = { type: "preconsBiblio"; op: OpBiblio };

/** Les opérations de `preconsBiblio` (un seul membre dans `EffectBase` : au-delà, TypeScript refuse l'union, TS2590). */
export type OpBiblio =
  /** Unexpectedly Absent, Lost to Legend : la cible va dans la bibliothèque de son propriétaire, `place` cartes comptées du dessus (`sousX` : juste sous les X premières). */
  | { op: "permanentDansBibliotheque"; target: number; place: number | "sousX" }
  /** Long-Term Plans : chercher une carte, mélanger, puis la mettre `place`-ième à partir du dessus. */
  | { op: "tuteurEnPlace"; place: number }
  /** Dream Cache : `count` cartes de la main, toutes au-dessus ou toutes au-dessous de la bibliothèque. */
  | { op: "mainDessusOuDessous"; count: number }
  /** Mass Polymorph : exiler ses créatures puis révéler autant de cartes de créature (`n` : nombre déjà compté, pour la suite retardée de Synthetic Destiny). */
  | { op: "polymorphieDeMasse"; n?: number }
  /** Synthetic Destiny : exiler ses créatures maintenant, puis la révélation à la prochaine étape de fin. */
  | { op: "polymorphieRetardee" }
  /** Cache Grab : un jeton si tu contrôles un permanent de ce sous-type ou si une carte de ce sous-type est revenue en main pendant cette résolution. */
  | { op: "jetonSiSousType"; sousType: string; jeton: string }
  /** Angelic Aberration : sacrifier autant de créatures de force ou d'endurance de base `max` ou moins qu'on veut, puis autant de jetons. */
  | { op: "sacrificeContreJetons"; max: number; token: TokenSpec }
  /** Wreck Hunter : un jeton prédéfini par carte non-terrain du cimetière du joueur ciblé, venue du champ de bataille ce tour. */
  | { op: "jetonsParCartesMortes"; target: number; jeton: string; tapped?: true }
  /** Moonlight Bargain : chaque carte du dessus va au cimetière, sauf si on paie `vie` points de vie pour la garder ; les autres en main. */
  | { op: "regarderPayerParCarte"; count: number; vie: number }
  /** Reality Scramble, Proteus Staff : un permanent va sous sa bibliothèque, puis son `qui` révèle jusqu'à une carte du même type (ou une créature) et la met en jeu. */
  | { op: "remplacerParRevelation"; target: number; meme?: true; melangeAleatoire?: true }
  /** Unfinished Business : les cartes ciblées reviennent attachées à la créature de la cible `hote` (les Auras qui ne peuvent pas l'enchanter restent). */
  | { op: "retourAttache"; cartes: number[]; hote: number }
  /** Retether : chaque Aura du cimetière revient sur une créature ; celles qui ne peuvent pas en enchanter une restent. */
  | { op: "retourAurasSurCreatures" }
  /** Liberated Livestock : pour chaque jeton créé par les effets précédents (`avant`), une Aura de la main ou du cimetière attachée à lui. */
  | { op: "auraSurChaque"; avant: number[] }
  /** Inventory Management : chaque Aura et Équipement contrôlé peut être attaché à une créature contrôlée. */
  | { op: "attacherChacun" }
  /** Smoke Spirits' Aid, Preston Garvey, Estrid : jeton Aura nommé, attaché à chaque cible donnée. */
  | { op: "jetonAura"; nom: string; couleurs: string[]; texte: string[]; cibles: number[]; /** Smoke Spirits' Aid : toutes les cibles du mot « up to X target » à partir de la première. */ toutes?: true }
  /** Collision of Realms : chaque joueur mélange ses créatures, puis ceux qui en ont mélangé une qui n'est pas un jeton révèlent jusqu'à une créature. */
  | { op: "collisionDesMondes" }
  /** Animal Friend : un jeton, avec un marqueur +1/+1 par Aura et Équipement attachés à la créature source (hors l'Aura qui donne la capacité, `saufNom`). */
  | { op: "jetonAvecMarqueursAttaches"; token: TokenSpec; kind: string; saufNom: string }
  /** Scholarship Sponsor : rattraper le retard en terrains. */
  | { op: "rattrapageTerrains" }
  /** Urianger Augurelt : regarder la carte du dessus, qu'on peut exiler face cachée. */
  | { op: "peutExilerDessus" }
  /** Expert-Level Safe : choix secret de 1, 2 ou 3 par les deux joueurs. */
  | { op: "coffreSecret"; target: number; max: number }
  /** Untap de tous les permanents enchantés (Estrid, Preston Garvey). */
  | { op: "degagerEnchantes"; filter: PermanentFilter };
