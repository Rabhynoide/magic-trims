import type { Amount, Effect, PermanentFilter, ThisWay, TokenSpec, Who } from "./effects-types.js";

/** « … de cette façon » (« this way ») : lecture `lecteurs/de-cette-facon.ts`, exécution `spell-exec/de-cette-facon.ts`. */
export type EffectPart24 =
  /** Vivien's Invocation : « when a creature is put onto the battlefield this way, it deals damage equal to its power to target creature » : la créature de l'événement inflige. */
  | { type: "evenementFrappe"; cible: number }
  /** Hans Eriksson : « … it fights Hans Eriksson » : la créature de l'événement et la source (701.14). */
  | { type: "evenementCombatSource" }
  /** Krenko's Buzzcrusher : « for each player, destroy up to one nonbasic land that player controls » : choisis à la résolution (608.2d), détruits ensemble. */
  | { type: "detruireParJoueur"; filtre: PermanentFilter }
  /** Gilgamesh, Armored Skyhunter : « you may attach one of them / it to a Samurai you control » : un des Équipements (ou Auras) posés ainsi. */
  | { type: "attacherUneAinsi"; quoi: ThisWay; hote: PermanentFilter }
  /**
   * Come Back Wrong, Sorin, Starfall Invocation : « return it / each card / a creature card put into a graveyard this way to the battlefield under your
   * control » : des cartes que les effets d'avant ont mises au cimetière, encore là (400.7). `nombre` : au choix (608.2d) ; absent : toutes.
   */
  | { type: "remettreMortes"; quoi: ThisWay; nombre?: 1; tonCimetiere?: true }
  /** Kalitas, Bloodchief of Ghet : « create a black Vampire creature token. Its power is equal to that creature's power and its toughness is equal to … » (dernière information connue, 608.2h). */
  | { type: "jetonALImage"; token: TokenSpec; de: number }
  /** Saw in Half : « its controller creates two tokens that are copies of that creature, except their power is half that creature's power … Round up each time ». */
  | { type: "copiesDeMoitie"; de: number; nombre: number }
  /** Krenko's Buzzcrusher, Unexplained Absence : « for each permanent exiled this way, its controller … » : ce joueur fait les effets, une fois par objet. */
  | { type: "pourChacunAinsi"; quoi: ThisWay; effets: Effect[]; facultatif?: string }
  /** Kwain, Azra Bladeseeker : « then each player who drew / discarded a card this way … » ; Faerie Slumber Party : « for each opponent who controlled a creature returned this way, you … ». */
  | { type: "parJoueurAinsi"; quoi: ThisWay; effets: Effect[]; /** Seulement les adversaires. */ adversaires?: true; /** « you create … » : le contrôleur fait les effets, une fois par joueur concerné. */ parToi?: true; facultatif?: string }
  /** Elder Brain, Hex Magic, Memory Jar : « exile all cards from your hand, then draw that many cards » ; `pioche` : ce nombre-là plutôt. */
  | { type: "exilerMain"; who: Who; pioche: "autant" | number; cachee?: true }
  /** Truce : « each player may draw up to two cards. For each card less than two a player draws this way, that player gains 2 life ». */
  | { type: "piocherJusqua"; nombre: number; vieParManque: number }
  /** Alexander, Ship's Fool : « deals X damage to a random opponent, where X is the greatest mana value among cards revealed this way ». */
  | { type: "blesserAuHasard"; amount: Amount | "plusGrandeRevelee" }
  /** Matopi Golem, Soldevi Sentry, Debt of Loyalty : « when it regenerates this way, … » : le bouclier que l'effet d'avant vient de créer porte la suite (701.19a, 603.12). `controle` : « you gain control of that creature if it regenerates this way ». */
  | { type: "suiteDeRegeneration"; cible?: number; controle?: true; effets?: Effect[]; joueur?: number }
  /** Azra Bladeseeker : « each player on your team may … » : toi et tes coéquipiers (810). */
  /** Hired Giant : « each other player may … » : chacun des autres, dans l'ordre des tours (101.4). */
  | { type: "autresFont"; effets: Effect[]; facultatif: string }
  | { type: "equipeFait"; effets: Effect[] }
  /** Deadly Brew, Rise of the Witch-king : « you may return another permanent card from your graveyard … » (`autre` : pas une carte que ce sort y a mise) ; Recall, Rofellos's Gift : une par carte. */
  | { type: "reprendreDuCimetiere"; vers: "hand" | "battlefield"; types?: string[]; /** « permanent card » (110.4a). */ permanent?: true; nombre: Amount; facultatif?: true; autre?: ThisWay }
  /** Expand the Sphere : « if you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference ». */
  | { type: "prolifererManque"; quoi: ThisWay; attendu: number }
  /** The Elderspell, Astarion's Thirst : « choose a planeswalker you control. Put two loyalty counters on it for each … » : le permanent est choisi à la résolution (608.2d). */
  | { type: "marqueursSurUnChoisi"; filtre: PermanentFilter; kind: string; nombre: Amount; /** Seulement un de ses commandants. */ commandant?: true }
  /** Memory Jar : à la prochaine étape de fin, chacun défausse sa main et reprend les cartes que cette source a exilées (603.7). `maintenant` : la capacité retardée elle-même. */
  | { type: "rendreMains"; maintenant?: true };
