/** Cartes Commander manquantes, lot S1 : effets de `lecteurs/manquantes-s1.ts`, exécutés par `spell-exec/manquantes-s1.ts`. */
export type EffectPart43 = { type: "manquantesS1"; op: OpS1 };

/** Les opérations de `manquantesS1` (un seul membre dans `EffectBase`). */
import type { PermanentFilter } from "./effects-types-filtres.js";

export type OpS1 =
  /** Lively Dirge : jusqu'à `max` cartes de créature de ton cimetière, de valeur de mana totale au plus `total`, sur le champ de bataille. */
  | { op: "ramenerParTotal"; max: number; total: number }
  /** Self-Destruct : la créature ciblée `a` inflige sa force à la cible `b` et à elle-même. */
  | { op: "autoDestruction"; a: number; b: number }
  /** Bartz and Boko, Signature Slam : chaque créature du filtre (que tu contrôles) inflige des blessures égales à sa force à la créature ciblée. */
  | { op: "chacunMord"; filtre: PermanentFilter; cible: number }
  /** Mathemagics : le joueur ciblé pioche 2^X cartes. */
  | { op: "piocherPuissanceDeux"; cible: number }
  /** Lich-Knights' Conquest : autant de cartes de créature de ton cimetière que d'objets sacrifiés juste avant. */
  | { op: "ramenerAutantQueSacrifies" }
  /** Parker Luck : les deux joueurs ciblés révèlent leur carte du dessus, perdent la valeur de mana de l'autre, puis la prennent en main. */
  | { op: "reveler2EtPerdre"; a: number; b: number }
  /** Chain Assassination : pioche une carte si une autre créature (que la cible `cible`) est morte ce tour. */
  | { op: "piocherSiAutreMorte"; cible: number }
  /** Battlefield Improvisation : si la créature ciblée attaque, attacher à elle tout Équipement que tu veux parmi les tiens. */
  | { op: "attacherEquipements"; cible: number }
  /** Ringsight : cherche une carte partageant une couleur avec une créature légendaire que tu contrôles. */
  | { op: "chercherCouleurLegendaire" };
