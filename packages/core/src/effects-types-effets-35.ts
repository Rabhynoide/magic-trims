import type { Effect, SpellEffects, TokenSpec } from "./effects-types.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Préconstruits, lot 3 (combat, règles de tour et couches) : effets de `lecteurs/precons-lot3.ts`, exécutés par `spell-exec/precons-lot3.ts`. */
export type EffectPart35 = { type: "preconsLot3"; op: OpLot3 };

/** Les opérations de `preconsLot3` (un seul membre dans `EffectBase`, comme `preconsLot2`). */
export type OpLot3 =
  /** Mairsil : « you may exile a … card from your hand or graveyard and put a … counter on it ». */
  | { op: "exilerAvecMarqueur"; types: string[]; marqueur: string }
  /** Rex (`target`), Mari (la carte de l'événement) : le marqueur mis sur la carte que l'effet d'avant vient d'exiler. */
  | { op: "marqueurEnExil"; marqueur: string; target?: number }
  /** Mari : « you may remove a … counter from a card that player owns in exile. If you do, … ». */
  | { op: "retirerMarqueurEnExil"; marqueur: string; suite: Effect[] }
  /** Polymorphist's Jest : chaque créature du joueur ciblé perd ses capacités et devient d'une couleur, d'un type et d'une taille. */
  | { op: "transformerCreatures"; target: number; couleur: string; sousType: string; power: number; toughness: number }
  /** Mirri : « each opponent can't block with more than one creature this combat ». */
  | { op: "unSeulBloqueur" }
  /** Arthur, Marigold Knight : « Return that creature to its owner's hand at end of combat » : celle que cette résolution vient de mettre en jeu. */
  | { op: "renvoyerFinDuCombat" }
  /** Serene Master : les forces de la source et de la cible sont échangées jusqu'à la fin du combat (613.4b). */
  | { op: "echangerForces"; target: number }
  /** Call for Aid : « You can't attack that player this turn. You can't sacrifice those creatures this turn. » (avant la prise de contrôle). */
  | { op: "emprunterSansAttaquer"; target: number }
  /** Mandate of Peace, Merciful Mandate : la phase de combat se termine (724.2). */
  | { op: "finDuCombat"; siVoulu?: true }
  /** World at War : une phase de combat puis une phase principale après la deuxième phase principale du tour. */
  | { op: "combatApresPrincipale" }
  /** Mystic Barrier : « choose left or right ». */
  | { op: "choisirDirection" }
  /** Furygale Flocking : pour chaque adversaire, des jetons qui doivent l'attaquer ce tour. */
  | { op: "jetonsContreChacun"; token: TokenSpec; n: number }
  /** Rowan Kenrith : pendant le prochain tour du joueur ciblé, chacune de ses créatures attaque si elle le peut. */
  | { op: "attaquesDuProchainTour"; target: number }
  /** Grell Philosopher : les capacités activées de la cible données à un groupe ; une couleur de mana les paie comme si elle était de toutes. */
  | { op: "donnerActivees"; filtre: PermanentFilter; target: number; couleur: string }
  /** Ursine Monstrosity : la source attaque un adversaire tiré au hasard à ce combat, si elle le peut. */
  | { op: "attaquerAuHasard" }
  /** Polluted Cistern : chaque adversaire perd 1 PV par type de carte parmi les cartes de l'événement. */
  | { op: "perteParTypesDuLot" }
  /** Combat Calligrapher : le joueur attaquant crée un jeton engagé qui attaque le joueur attaqué. */
  | { op: "jetonPourLAttaquant"; token: TokenSpec }
  /** Technomancer : autant de cartes de ces types qu'on veut, de valeur de mana totale `max` au plus, reviennent du cimetière. */
  | { op: "reanimerTotal"; types: string[]; max: number }
  /** Capricopian : « you may reselect which player ~ is attacking ». */
  | { op: "rechoisirAttaque" }
  /** Inversion Behemoth : la force et l'endurance de chaque cible sont échangées jusqu'à la fin du tour. */
  | { op: "inverserCibles" }
  /** Twins of Discord : pair ou impair ; les créatures de cette valeur de mana ne peuvent pas bloquer ce tour. */
  | { op: "pariteSansBlocage" }
  /** Selective Adaptation : une carte par mot-clé parmi les cartes révélées, l'une sur le champ de bataille, les autres en main. */
  | { op: "adaptationSelective"; n: number; motsCles: string[] }
  /** Kamiz : une autre créature attaquante, moins forte que la cible, gagne un mot-clé. */
  | { op: "autreAttaquantePlusFaible"; target: number; motCle: string }
  /** Change of Plans : « You may have any number of them phase out. » */
  | { op: "horsPhaseAuChoix" }
  /** The Beamtown Bullies : l'adversaire dont c'est le tour reçoit la créature du cimetière : célérité, provocation, exil à l'étape de fin. */
  | { op: "confierCreature"; joueur: number; carte: number }
  /** Karazikar : toi et le joueur attaquant piochez et perdez des PV. */
  | { op: "avecLAttaquant"; pioche: number; perte: number }
  /** Hellish Rebuke : les permanents des adversaires gagnent une capacité qui parle du lanceur. */
  | { op: "donnerContreLanceur"; filtre: PermanentFilter; texte: string }
  /** Xantcha : le contrôleur de la source perd des PV. */
  | { op: "perteDuControleur"; n: number }
  /** Hunting Wilds : si le sort était kické, les terrains cherchés se dégagent et deviennent des créatures. */
  | { op: "animerTerrainsPoses"; couleur: string; power: number; toughness: number; motCle: string }
  /** Sigarda's Vanguard : des créatures de forces différentes gagnent un mot-clé. */
  | { op: "forcesDifferentes"; motCle: string }
  /** Eon Frolicker : toi et tes planeswalkers gagnez la protection contre le joueur ciblé jusqu'à ton prochain tour. */
  | { op: "protectionContreJoueur"; target: number }
  /** Ravenous Gigantotherium : chacune des créatures visées blesse la source d'autant que sa force. */
  | { op: "ripostes" }
  /** Overencumbered (`ceCombat`, personne n'attaque) ; Jace, Multiverse Architect (les créatures du joueur de l'événement, contre tes permanents de ce type). */
  | { op: "interdireAttaque"; ceCombat?: true; sousType?: string }
  /** Chaos Mutation : chaque créature exilée est remplacée par la première carte de créature de la bibliothèque de son contrôleur. */
  | { op: "mutationDuChaos" }
  /** Aeon Engine : l'ordre du tour s'inverse. */
  | { op: "inverserOrdre" }
  /** Assimiler une carte (Borg) : `dessus` (bibliothèque du joueur ciblé), `exilee` (avec la source), `cibles` (cimetières), `revelees` (une par adversaire, une seule assimilée). */
  | { op: "assimilerCarte"; de: "dessus" | "exilee" | "cibles" | "revelees" }
  /** Bruna : toutes les Auras voulues, du champ de bataille, du cimetière et de la main, s'attachent à la source. */
  | { op: "attacherAuras" }
  /** Vivien's Stampede : une capacité retardée au début de la prochaine phase principale de ce tour. */
  | { op: "prochainePrincipale"; texte: string }
  /** Strax : un joueur au hasard ; capacité réflexe contre lui. */
  | { op: "joueurAuHasard"; suite: SpellEffects };
