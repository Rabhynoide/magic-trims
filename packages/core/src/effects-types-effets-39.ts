/** Préconstruits, partie 5c : effets de `lecteurs/precons-lot5c.ts`, exécutés par `spell-exec/precons-lot5c.ts`. */
export type EffectPart39 = { type: "preconsLot5c"; op: OpLot5c };

/** Les opérations de `preconsLot5c` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot5c =
  /** Fireball : X blessures divisées également, arrondi à l'inférieur, entre les cibles encore légales ; Dwarven Catapult (`chez`) : entre les créatures de l'adversaire ciblé. */
  | { op: "blessuresEgales"; chez?: number }
  /** Nascent Metamorph : la source devient une copie de la carte de créature qui vient d'être révélée. */
  | { op: "copierLaRevelee" }
  /** Decoy Gambit : le contrôleur de chaque créature ciblée te fait piocher une carte ou la laisse renvoyer en main. */
  | { op: "piocherOuRenvoyer" }
  /** Bold Plagiarist : l'adversaire met sur la source autant de marqueurs, des mêmes sortes. */
  | { op: "memesMarqueurs" }
  /** Guardian Archon : protection contre le joueur révélé jusqu'à la fin du tour, pour toi et la cible. */
  | { op: "protegerDuRevele"; target: number }
  /** Yuffie : attacher un Équipement que tu contrôles à la source, si tu veux. */
  | { op: "equiperLaSource" }
  /** Lifestream's Blessing : piocher autant que la plus grande force notée au lancement (601.2i), puis gagner le double si lancé depuis l'exil. */
  | { op: "piocherSelonLancement" }
  /** Dack Fayden : révéler jusqu'à une créature par adversaire, les mettre sur le champ de bataille, provoquées, puis en donner une à chacun. */
  | { op: "donnerDesCreatures" }
  /** The Ur-Sphinx : lancer, pour chaque joueur, une des cartes qu'il vient de meuler. */
  | { op: "lancerUneMeuleeParJoueur" }
  /** Tempt with Mayhem : chaque adversaire peut copier le sort ; tu le copies une fois, plus une fois par adversaire qui l'a fait. */
  | { op: "copieTentante"; target: number }
  /** Audacious Swap : le propriétaire mélange la cible, exile le dessus de sa bibliothèque, puis le met en jeu (terrain) ou peut le lancer. */
  | { op: "melangerPuisJouerLeDessus"; target: number }
  /** Make an Example : chaque adversaire sépare ses créatures en deux piles ; tu choisis celle qu'il sacrifie. */
  | { op: "pilesASacrifier" }
  /** Cryptic Pursuit : la carte morte face cachée est exilée si c'est un éphémère ou un rituel, et tu peux la lancer. */
  | { op: "exilerSiEphemere" }
  /** Naya Soulbeast : chacun révèle le dessus de sa bibliothèque ; le sort arrivera avec autant de marqueurs que leur valeur de mana totale. */
  | { op: "marqueursSelonLesDessus" };
