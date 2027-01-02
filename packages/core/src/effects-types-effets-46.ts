import type { CopyExcept } from "./effects-types-sorts.js";
import type { Effect } from "./effects-types.js";

/** Cartes Commander manquantes, lot O2 (copies) : effets de `lecteurs/manquantes-o2.ts`, exécutés par `spell-exec/manquantes-o2.ts`. */
export type EffectPart46 = { type: "manquantesO2"; op: OpO2 };

/** Les opérations de `manquantesO2` (un seul membre dans `EffectBase`). */
export type OpO2 =
  /** Ultron : les jetons que l'effet d'avant a créés, s'ils ne sont pas des créatures, le deviennent en plus de leurs autres types. */
  | { op: "animerJetons"; power: number; toughness: number; sousTypes: string[] }
  /** Court of Vantress : monarque, un jeton copie de la cible ; sinon la source peut en devenir une copie (avec cette capacité). */
  | { op: "jetonOuDevenir"; cible: number }
  /** Ochre Jelly : au début de la prochaine étape de fin, un jeton copie de la source avec la moitié de ses marqueurs +1/+1. */
  | { op: "scissionPlusTard" }
  /** La capacité retardée de `scissionPlusTard` : un jeton copie de la source, qui arrive avec `n` marqueurs +1/+1. */
  | { op: "jetonDeLaSource"; n: number }
  /** Arna Kennerüd, Stangg : une copie de chaque permanent attaché à la créature de l'événement (ou à la source), attachée à elle (ou au jeton créé avant). */
  | { op: "copierAttaches"; a: "event" | "source"; nonJeton?: true; surLeJeton?: true }
  /** Stangg : sacrifie au début de la prochaine étape de fin tous les jetons créés pendant cette résolution. */
  | { op: "sacrifierCreesPlusTard" }
  /** Altaïr : un jeton copie engagé et attaquant de chaque carte de créature que tu possèdes en exil avec ce marqueur. */
  | { op: "jetonsDesMarquees"; marqueur: string }
  /** Grub : un jeton copie engagé et attaquant de la créature fanée (« blighted ») pour payer. */
  | { op: "copierFletrie"; except: CopyExcept }
  /** Sin : exile au hasard une carte de permanent de ton cimetière, jeton copie engagé ; recommence tant que c'est un terrain. */
  | { op: "exilerAuHasardEtCopier" }
  /** Niko : tes permanents de ce sous-type deviennent des copies de la cible jusqu'à la prochaine étape de fin. */
  | { op: "copiesJusquaEtapeDeFin"; cible: number; sousType: string }
  /** Assimilation Aegis, Blade of Shared Souls, Secret Invasion : devient une copie tant que la source reste attachée à elle (`attachee`) ou en jeu. */
  | { op: "copieLieeALaSource"; sujet: "event" | "hote"; modele: "exilee" | "exileeAinsi" | { cible: number }; attachee: boolean; facultatif?: true }
  /** Lucy MacLean : le joueur ciblé crée un jeton copie du jeton de l'événement ; tu pioches si un adversaire en a créé un. */
  | { op: "jetonPourLeJoueur"; cible: number }
  /** Deceiver of Form : révèle la carte du dessus ; une créature, tes autres créatures peuvent en devenir des copies ; puis peut aller dessous. */
  | { op: "revelerEtDevenir" }
  /** Jadzi : révèle la carte du dessus ; un sort se lance pour `cout`, un terrain arrive sur le champ de bataille. */
  | { op: "revelerPuisJouer"; cout: string }
  /** Zethi : copie chaque carte exilée que tu possèdes avec ce marqueur ; tu peux lancer les copies. */
  | { op: "lancerCopiesMarquees"; marqueur: string }
  /** Spellweaver Helix : copie l'autre carte exilée avec la source (pas celle du même nom que la carte lancée). */
  | { op: "copierLAutre" }
  /** The Fourteenth Doctor : révèle `n` cartes, celles de ce type vont au cimetière, le reste dessous au hasard. */
  | { op: "revelerAuCimetiere"; n: number; sousType: string }
  /** Mystic Reflection : la prochaine fois que des créatures ou planeswalkers arrivent ce tour, ils arrivent en copies de la cible. */
  | { op: "prochainesEnCopies"; cible: number }
  /** Explore the Vastlands : chaque joueur regarde `n` cartes, peut en révéler un terrain et / ou un éphémère ou rituel, qu'il prend en main. */
  | { op: "chacunTerrainEtSort"; n: number }
  /** Psychic Rebuttal : contrecarre le sort ciblé ; avec la maîtrise, tu peux le copier (nouvelles cibles possibles). */
  | { op: "contrerEtCopier"; cible: number }
  /** Dual Nature : exile tous les jetons du même nom que la créature partie. */
  | { op: "exilerJetonsHomonymes" }
  /** Dual Nature : exile tous les jetons créés avec la source. */
  | { op: "exilerJetonsDeLaSource" }
  /** Shapeshifter's Marrow : le joueur de l'étape révèle sa carte du dessus ; une créature va au cimetière et la source en devient une copie. */
  | { op: "moelle" }
  /** Imperial Mask : chacun de tes coéquipiers crée un jeton copie de la source. */
  | { op: "jetonsDesCoequipiers" }
  /** Soul Separator : un jeton Zombie noir de la force et de l'endurance de la carte ciblée. */
  | { op: "zombieDeLaCarte"; cible: number }
  /** Grist : un jeton copie, avec cette exception, de chaque carte de créature de ton cimetière. */
  | { op: "jetonsDuCimetiere"; except: CopyExcept }
  /** Grist : un marqueur sur le jeton créé si une carte de cette couleur a été meulée ainsi. */
  | { op: "marqueurSiMeulee"; marqueur: string; couleur: string }
  /** Chef's Kiss : prends le contrôle du sort, copie-le, puis cibles au hasard pour les deux, jamais toi ni tes permanents. */
  | { op: "baiserDuChef"; cible: number }
  /** Display of Power : copie chaque sort ciblé, avec de nouvelles cibles possibles. */
  | { op: "copierLesSorts" }
  /** Yenna : si le jeton est une Aura, ces effets. */
  | { op: "siJetonAura"; effets: Effect[] }
  /** Vesuvan Doppelganger : la source peut devenir une copie de la cible, avec sa couleur et cette capacité. */
  | { op: "devenirSansCouleur"; cible: number }
  /** Leonardo da Vinci : exile de ton cimetière la carte défaussée ainsi si elle est de ce type. */
  | { op: "exilerDefaussee"; type: string }
  /** Kaya, Spirits' Justice : choisis une carte de créature parmi celles de l'événement ; la cible en devient une copie jusqu'à la fin du tour. */
  | { op: "copierUneExilee"; cible: number; except: CopyExcept }
  /** Barroom Brawl : l'adversaire le plus proche à gauche peut copier ce sort et choisir de nouvelles cibles pour la copie. */
  | { op: "copieParLaGauche" }
  /** Elemental Expressionist : ce tour-ci, la créature ciblée va en exil au lieu de quitter le champ de bataille pour une autre zone. */
  | { op: "exilSiPart"; cible: number }
  /** Massimo : la carte exilée ainsi est liée à la créature de l'événement, qui gagne cette capacité. */
  | { op: "lierEtDonner"; texte: string };
