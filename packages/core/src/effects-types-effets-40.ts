import type { Amount } from "./effects-types-quantites.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Préconstruits, partie 5d : effets de `lecteurs/precons-lot5d.ts`, exécutés par `spell-exec/precons-lot5d.ts`. */
export type EffectPart40 = { type: "preconsLot5d"; op: OpLot5d };

/** Les opérations de `preconsLot5d` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot5d =
  /** Curie, Emergent Intelligence : la source devient une copie de la créature exilée pour le coût, avec ces capacités en plus. */
  | { op: "devenirLExilee"; capacites: string[] }
  /** Synth Eradicator : gagner ces {E}, sinon pouvoir jouer ce tour la carte que l'effet d'avant vient d'exiler. */
  | { op: "energieOuJouer"; energie: number }
  /** C.A.M.P. : créer un jeton Junk si la cible partage une couleur avec le mana que le terrain vient de produire. */
  | { op: "junkSiCouleurDuMana"; target: number }
  /** Hofri Ghostforge : le jeton qui part remet la carte liée au cimetière de son propriétaire. */
  | { op: "rendreLaCarteLiee" }
  /** Quintorius, Loremaster : lancer la carte ciblée ce tour sans payer son coût de mana ; elle ira sous la bibliothèque au lieu du cimetière. */
  | { op: "lancerGratuitPuisDessous"; target: number }
  /** Spirit of Resilience : devenir, si on veut, une copie d'une des cartes d'artefact ou de créature de l'événement jusqu'à la fin du tour. */
  | { op: "copierUneDuLot" }
  /** Commander Spock : le dessus de la bibliothèque, révélé : à lancer, à mettre en jeu engagé (terrain), sinon à piocher. */
  | { op: "revelerLancerPoserOuPiocher"; limite: Amount }
  /** Chief Montgomery Scott : une carte de la main sur le champ de bataille, avec des marqueurs selon son type. */
  | { op: "poserAvecMarqueurs"; filtre: PermanentFilter; nombre: Amount; marqueurs: { sorte: string; siType: string }[] }
  /** The Guardian of Forever : la carte sacrifiée pour le coût revient au début de la prochaine étape de fin. */
  | { op: "sacrifieeRevientALaFin" }
  /** Lorcan, Warlock Collector : payer la valeur de mana de la carte en points de vie ; les effets suivants (`ifPaid`) en dépendent. */
  | { op: "payerSaValeurEnVie" }
  /** Fevered Suspicion : chaque adversaire exile jusqu'à une carte non-terrain (« those nonland cards » : lancées par l'effet `castFree` qui suit). */
  | { op: "exilerJusquAUnSort" }
  /** Dead Man's Chest : exiler du dessus de la bibliothèque du propriétaire de la créature autant de cartes que sa force. */
  | { op: "exilerSelonForceChezProprietaire" }
  /** Share the Spoils : le joueur qui vient de jouer exile le dessus de sa bibliothèque, « avec » la source. */
  | { op: "exilerSonDessus" }
  /** Goblin Welder : si les deux cibles sont légales, sacrifier l'artefact et mettre la carte en jeu, en même temps. */
  | { op: "souder" }
  /** Cruel Entertainment : chacun contrôle le prochain tour de l'autre. */
  | { op: "controlesCroises" }
  /** Ghastly Conscription : les cartes de créature du cimetière ciblé, exilées face cachée, mélangées, puis manifestées. */
  | { op: "manifesterLeCimetiere"; target: number }
  /** Whims of the Fates : chaque joueur fait trois piles de ses permanents et sacrifie l'une d'elles, tirée au hasard. */
  | { op: "troisPiles" }
  /** Titan's Presence : exiler la cible si sa force ne dépasse pas celle de la carte révélée en lançant le sort. */
  | { op: "exilerSelonRevelee"; target: number }
  /** Calamity of the Titans : exiler chaque créature et planeswalker de valeur de mana inférieure à celle de la carte révélée. */
  | { op: "exilerSousLaRevelee" };
