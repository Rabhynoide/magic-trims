import type { ResolutionCost } from "./effects-types-cibles.js";

/** Préconstruits, partie 5b : effets de `lecteurs/precons-lot5b.ts`, exécutés par `spell-exec/precons-lot5b.ts`. */
export type EffectPart38 = { type: "preconsLot5b"; op: OpLot5b };

/** Les opérations de `preconsLot5b` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot5b =
  /** Emissary of Grudges : nouvelles cibles pour la cible, si elle est contrôlée par le joueur révélé et si elle te vise, toi ou un permanent que tu contrôles. */
  | { op: "changerCiblesSiSecret"; target: number }
  /** Trade Secrets : l'adversaire ciblé pioche deux cartes, puis tu en pioches jusqu'à quatre ; il peut recommencer. */
  | { op: "secretsEchanges"; target: number; lui: number; toi: number }
  /** Fortunate Few : chacun, en commençant par toi, sauve un permanent non-terrain qu'il ne contrôle pas ; les autres sont détruits. */
  | { op: "sauverPuisDetruire" }
  /** Illuna : exiler jusqu'à une carte de permanent non-terrain, puis la mettre sur le champ de bataille ou en main. */
  | { op: "exilerJusquaNonTerrain" }
  /** Scion of the Ur-Dragon : la source devient une copie de la carte que la recherche vient de mettre au cimetière. */
  | { op: "devenirLaTrouvee" }
  /** Turf War : un marqueur de ce genre sur chaque cible ; puis le terrain marqué que choisit le contrôleur de la créature. */
  | { op: "marquerCibles"; kind: string }
  | { op: "prendreTerrainMarque"; kind: string }
  /** Mogg Assassin : pile ou face ; gagné, la première cible est détruite, perdu, la seconde. */
  | { op: "detruireAuTirage"; gagne: number; perdu: number }
  /** Risky Move : une créature à toi et un adversaire ; tirage perdu, il en prend le contrôle. */
  | { op: "risquerUneCreature" }
  /** Plargg and Nassari : chacun exile jusqu'à une carte non-terrain ; un adversaire en retire une, tu peux lancer jusqu'à `max` des autres. */
  | { op: "exilerPuisLancer"; max: number }
  /** Abstract Performance : deux piles de `cartes` cartes (la première face cachée), un adversaire en envoie une au cimetière. */
  | { op: "deuxPiles"; cartes: number }
  /** March from Velis Vel : tes terrains du type non de base choisi deviennent des copies de la cible, avec la célérité. */
  | { op: "terrainsCopies"; target: number }
  /** Lucius the Eternal : s'exiler, puis revenir quand la créature ciblée quitte le champ de bataille. */
  | { op: "exilJusquAuDepart"; target: number }
  | { op: "revenirDExil" }
  /** Canoptek Wraith : payer, puis chercher des terrains de base du nom d'un terrain contrôlé. */
  | { op: "payerPuisFouiller"; cost: ResolutionCost; max: number }
  /** The Ruinous Powers : le propriétaire du sort lancé perd autant de points de vie que sa valeur de mana. */
  | { op: "proprietairePerd" }
  /** Wall of Stolen Identity : la créature copiée s'engage et ne se dégage plus tant que tu contrôles la source. */
  | { op: "gelerLaCopiee"; id: string; moves: number };
