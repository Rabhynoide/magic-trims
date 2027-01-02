/** Cartes Commander manquantes, lot O1 (remplacements) : effets de `lecteurs/manquantes-o1.ts`, exécutés par `spell-exec/manquantes-o1.ts`. */
import type { Amount } from "./effects-types-quantites.js";

export type EffectPart44 = { type: "manquantesO1"; op: OpO1 };

/** Les opérations de `manquantesO1` (un seul membre dans `EffectBase`). */
export type OpO1 =
  /** Delay : contrecarre le sort ciblé ; contrecarré ainsi, il est exilé avec `n` marqueurs « temps » et gagne la suspension. */
  | { op: "contrerEtSuspendre"; cible: number; n: number }
  /** Green Sun's Twilight : révèle X + 1 cartes, choisit une créature et / ou un terrain ; si X vaut 5 ou plus, main ou champ de bataille pour les deux. */
  | { op: "creatureEtTerrain"; seuil: number }
  /** Mythos of Snapdax : pour chaque joueur, le lanceur choisit un permanent de chaque type ; le reste est sacrifié. */
  | { op: "garderPourChacun"; types: string[] }
  /** Dragon's Fire : blessures égales à la force de la carte révélée ou de la créature choisie en coût (`CardInstance.revelee`). */
  | { op: "blesserForceMontree"; cible: number }
  /** Secret of Bloodbending : contrôle le joueur ciblé pendant sa prochaine phase de combat (723). */
  | { op: "controlerCombat"; cible: number }
  /** Shilgengar : chaque carte de créature de ton cimetière revient avec un marqueur « final », ce type en plus. */
  | { op: "ramenerToutFinal"; sousType: string }
  /** Yidaro : mélange la source du cimetière dans la bibliothèque, ou la met sur le champ de bataille si une carte de ce nom a été recyclée `n` fois. */
  | { op: "recyclerVersJeu"; n: number }
  /** Back for Seconds : reprend les cartes ciblées ; si le sort a été marchandé, l'une d'elles (valeur de mana `mv` au plus) peut aller sur le champ de bataille. */
  | { op: "reprendreUneEnJeu"; cibles: number[]; mv: number }
  /** Gandalf's Sanction, Ravenous Tyrannosaurus : les blessures en excès vont en même temps au contrôleur de la créature (120.4a) ; Megatron se convertit alors. */
  | { op: "blesserExcesAuControleur"; cible: number; montant: Amount; convertir?: true }
  /** The Eagles Are Coming! : renvoie les créatures ciblées, puis un jeton par créature renvoyée au début du prochain entretien. */
  | { op: "renvoyerPuisJetons"; depuis: number; tous?: true; jeton: string }
  /** Goblin Charbelcher : blessures égales aux cartes non-terrain révélées, doublées si le terrain révélé était du type `double`. */
  | { op: "blesserSelonReveles"; cible: number; double: string }
  /** Taii Wakeen : jusqu'à la fin du tour, une modification de blessures dont le texte contient X (remplacé par le X de la capacité). */
  | { op: "modifierBlessures"; texte: string; cible?: number; jusquATonTour?: true }
  /** Desperate Gambit : choisit une source que tu contrôles, tire à pile ou face ; la prochaine fois qu'elle blesserait, double ou rien. */
  | { op: "doubleOuRien" }
  /** Fblthp : pioche une carte, ou deux si la source est arrivée de ta bibliothèque ou a été lancée depuis elle. */
  | { op: "piocherSelonProvenance" }
  /** Fblthp : mélange la source dans la bibliothèque de son propriétaire. */
  | { op: "melangerSource" }
  /** Mavinda : lance la carte ciblée ce tour ; {surcout} de plus si le sort ne cible pas une créature que tu contrôles. */
  | { op: "lancerDuCimetiereCher"; cible: number; surcout: number }
  /** Robber of the Rich : exile la carte du dessus du joueur défenseur ; elle se lance pendant tout tour où tu as attaqué avec un Gredin. */
  | { op: "volerEnAttaquant"; sousType: string }
  /** Judgment of Alexander : chaque commandant que tu contrôles inflige sa force à la source des blessures prévenues. */
  | { op: "commandantsFrappent" }
  /** Anoint with Affliction : exile la créature si sa valeur de mana est au plus `mv`, ou si son contrôleur a `poison` marqueurs poison. */
  | { op: "exilerSiFaible"; cible: number; mv: number; poison: number }
  /** Biomancer's Familiar : la prochaine fois que la créature ciblée s'adapte ce tour, comme si elle n'avait pas de marqueur +1/+1. */
  | { op: "adaptationLibre"; cible: number }
  /** Scion of Halaster : regarde les deux cartes du dessus, en met une au cimetière et l'autre dessus, puis pioche (à la place d'une pioche). */
  | { op: "trierPuisPiocher" }
  /** Zur's Weirding : révèle la carte du dessus ; un autre joueur peut payer `pv` PV pour la mettre au cimetière, sinon elle est piochée. */
  | { op: "piocheDisputee"; pv: number }
  /** Intellect Devourer : chaque adversaire exile une carte de sa main, jusqu'à ce que la source quitte le champ de bataille (610.3). */
  | { op: "exilerDeLeurMain" }
  /** Curse of Hospitality : le joueur blessé exile la carte du dessus de sa bibliothèque ; le contrôleur de la créature peut la jouer ce tour, avec du mana de n'importe quelle couleur. */
  | { op: "exilerPourLAttaquant" }
  /** Quicksilver Elemental : la source gagne les capacités activées de la créature ciblée jusqu'à la fin du tour. */
  | { op: "gagnerActivees"; cible: number }
  /** Omnath, Locus of All. */
  | { op: "regarderTroisSymboles" };
