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
  /** Press the Enemy : renvoie la cible, puis propose de lancer de sa main un éphémère ou rituel de valeur de mana au plus égale. */
  | { op: "renvoyerPuisLancer"; cible: number }
  /** Getaway Glamer : détruit la créature ciblée si aucune autre créature n'a une force plus grande. */
  | { op: "detruireSiPlusForte"; cible: number }
  /** Tifa's Limit Break (« Final Heaven ») : triple la force et l'endurance de la créature ciblée (701.10). */
  | { op: "tripler"; cible: number }
  /** Bandit's Talent : une carte de plus par adversaire qui a au plus une carte en main. */
  | { op: "piocherParAdversaireSansMain" }
  /** Caustic Bronco. */
  | { op: "reveler1EtPerdre" }
  /** Kastral : une carte de créature du sous-type, de ta main ou de ton cimetière, sur le champ de bataille avec un marqueur « final ». */
  | { op: "poserDeMainOuCimetiere"; sousType: string }
  /** Ashcoat : tu peux meuler `n` cartes (seulement si ta bibliothèque les a, 701.17b) ; si tu le fais, jusqu'à `max` cartes du sous-type reviennent en main. */
  | { op: "meulerPuisReprendre"; n: number; max: number; sousType: string }
  /** Kinscaer Sentry : une créature de ta main, de valeur de mana au plus égale au nombre de créatures attaquantes que tu contrôles, arrive engagée et attaquante. */
  | { op: "poserAttaquantSelonAttaquants" }
  /** Bringer of the Last Gift. */
  | { op: "sacrifierToutPuisRamener" }
  /** Venom : tu peux sacrifier une autre créature ; tu pioches X cartes puis peux mettre un permanent de valeur de mana X ou moins de ta main. */
  | { op: "sacrifierPiocherPoser" }
  /** Progenitor Exarch : incube `n`, X fois. */
  | { op: "incuberFois"; n: number }
  /** Blood for Bones : une carte de créature de ton cimetière sur le champ de bataille, puis une autre dans ta main. */
  | { op: "ramenerPuisReprendre" }
  /** Aurora Awakener : révèle jusqu'à X cartes de permanent (X : couleurs parmi tes permanents), en met autant que tu veux sur le champ de bataille. */
  | { op: "revelerPermanentsVivid" }
  /** Lobelia : exile la carte ciblée, puis X jetons Trésor, X étant sa force. */
  | { op: "exilerPourTresors"; cible: number }
  /** Cloudstone Curio : tu peux renvoyer un autre permanent partageant un type avec celui qui arrive. */
  | { op: "renvoyerMemeType" }
  /** Widespread Brutality : l'Armée amassée inflige sa force à chaque créature qui n'est pas une Armée. */
  | { op: "armeeFrappe" }
  /** Moonmist : transforme tous les Humains (seules les cartes double face se transforment). */
  | { op: "transformerHumains" }
  /** Ajani Unrelenting : blessures à chaque créature sauf tes jetons. */
  | { op: "blesserSaufMesJetons"; n: number }
  /** What Must Be Done (« Release Juno ») : renvoie la carte ciblée ; si c'est une créature, elle arrive avec deux marqueurs +1/+1 de plus. */
  | { op: "revenirAvecMarqueursSiCreature"; cible: number; n: number }
  /** Light-Paws : cherche une Aura de valeur de mana au plus égale à celle de l'arrivante, d'un nom différent de tes Auras, attachée à la source. */
  | { op: "chercherAuraPourSource" }
  /** Tony Stark : tu peux mettre une carte d'artefact de ta main ; un Équipement est attaché à la source. */
  | { op: "poserArtefactEtAttacher" }
  /** Ringsight : cherche une carte partageant une couleur avec une créature légendaire que tu contrôles. */
  | { op: "chercherCouleurLegendaire" };
