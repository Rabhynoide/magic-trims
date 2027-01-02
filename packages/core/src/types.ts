/**
 * Données et état d'une partie de Commander.
 *
 * L'état est un objet JSON simple (sérialisable tel quel) : il peut être
 * envoyé sur le réseau, sauvegardé sur disque et rejoué.
 */

import type { ManaRemplace } from "./mana-engage.js";
import type { RegleMana } from "./mana-regle.js";
import type { GameAction } from "./actions.js";
import type { InterdictionEnCours } from "./interdictions.js";
import type { CombatState } from "./combat.js";
import type { ChoixDuCombat } from "./combat-choisi.js";
import type { Effect, PermanentFilter, PreventPart, SpellEffects, Target } from "./effects.js";
import type { TriggerEvent } from "./triggers.js";
import type { CountSpec, GraveyardReplace, SpellClass, StaticCondition } from "./statics.js";
import type { DamageModify } from "./damage-modify.js";
import type { ManaOrigin, ManaPool, ManaTapEffect, ManaType } from "./mana.js";
import type { TurnStep } from "./turn.js";
import type { DebutCibles, EffectState, MoveRecord } from "./spell-exec/context.js";
import type { DeclencheurEnAttente } from "./reducer-declencheurs.js";

/** Données d'une carte, issues de Scryfall (sous-ensemble utile au jeu). */
export interface CardData {
  /** Identifiant Scryfall de l'impression. */
  id: string;
  /** Identifiant Oracle (identique pour toutes les impressions d'une carte). */
  oracleId: string;
  name: string;
  /** Nom imprimé dans la langue de l'impression, si différent. */
  printedName?: string;
  manaCost: string;
  manaValue: number;
  typeLine: string;
  oracleText: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  /** Valeur de défense d'une bataille (Scryfall `defense`). */
  defense?: string;
  colors: string[];
  colorIdentity: string[];
  keywords: string[];
  /** Légalité en Commander d'après Scryfall ("legal", "banned", "not_legal"…). */
  commanderLegality: string;
  /** Légalité en Duel Commander (liste de bannies différente). */
  duelLegality?: string;
  set: string;
  collectorNumber: string;
  image?: CardImages;
  /** Illustrateur (affiché avec l'illustration de l'accueil). */
  artist?: string;
  /** Faces des cartes double face, scindées, à aventure… */
  faces?: CardFace[];
  /** Salle sur le champ de bataille (709.5) : l'identifiant de la carte entière, avec ses deux moitiés. */
  salle?: string;
  /** Salle sans porte déverrouillée : aucun nom pour les règles (709.5) ; `name` ne sert qu'à l'affichage. */
  sansNom?: true;
  /**
   * Traduction choisie par le joueur qui regarde (ajoutée par son appli,
   * jamais envoyée par l'hôte). Les champs anglais restent la référence.
   */
  localized?: LocalizedCard;
}

/** Ce qu'on retient d'un sort lancé, pour les déclencheurs « Whenever you cast a … spell ». */
/** Un objet qui a payé le coût d'une capacité activée (`StackAbility.coutCartes`), avec ses valeurs copiables d'alors. */
export interface CarteDuCout {
  comment: "defaussee" | "exilee" | "meulee" | "sacrifiee" | "rangee" | "engagee";
  id: CardInstanceId;
  dataId: string;
  faceIndex: number;
  typeLine: string;
}

/** Un fait public du tour (`GameState.journalTour`, `statics-conditions-tour.ts`). */
export interface FaitDuTour {
  /** Arrivé sur / parti du champ de bataille, sacrifié, carte partie d'un cimetière, mise en exil, défaussée, marqueur mis, crime (700.13), terrain joué, sort lancé pour son coût de distorsion. */
  k: "arrive" | "part" | "sacrifie" | "cimetiere" | "exil" | "defausse" | "marqueur" | "crime" | "terrain" | "distorsion" | "contre" | "cherche" | "detruit" | "degats" | "bloque" | "regard" | "surveille" | "de" | "marqueurOte" | "blesse" | "recycle" | "activeCimetiere" | /** Un « premier du tour » déjà passé (`genre` : lequel). */ "premier";
  /** Le joueur : contrôleur du permanent, propriétaire de la carte, ou auteur de l'action. */
  p?: PlayerId;
  prop?: PlayerId;
  /** La carte (absente pour un jeton : des jetons identiques partagent une entrée). */
  id?: CardInstanceId;
  /** Ligne de type à ce moment-là. */
  types?: string;
  /** Couleurs à ce moment-là (permanents arrivés, sorts contrés : Permafrost Trap). */
  couleurs?: string[];
  /** L'auteur de l'effet : le joueur qui a contré le sort (`contre`), contrôleur de ce qui a détruit le permanent (`detruit`). Cobra Trap, Summoning Trap. */
  par?: PlayerId;
  /** Changelin. */
  toutType?: true;
  jeton?: true;
  cache?: true;
  vers?: Zone;
  /** Le genre du marqueur mis (`marqueur`), le résultat du dé (`de`). */
  genre?: string;
  /** Blocage (`bloque`) : `id` est le bloqueur, `face` l'attaquant bloqué, `combat` le numéro du combat dans le tour. */
  face?: FaitDuTour;
  combat?: number;
  /** Les genres de marqueurs que portait le permanent parti (`part`). */
  marqueurs?: string[];
  /** Blessures (`blesse`) : `id` est la source, `objet` son numéro de déplacement (400.7), `face` la créature ou le planeswalker blessé, `montant` le total, `exces` : blessures en excès (120.10). */
  montant?: number;
  objet?: number;
  exces?: true;
  /** Marqueur mis (`marqueur`) : le contrôleur du permanent qui l'a reçu. */
  chez?: PlayerId;
  /** Le permanent parti (`part`) était modifié (700.9). */
  modifie?: true;
  /** Nombre de faits identiques (1 si absent). */
  n?: number;
}

export interface CastRecord {
  /** L'objet sur la pile. */
  cardId: CardInstanceId;
  typeLine: string;
  /** Couleurs du sort (de la face lancée). */
  colors: string[];
  manaValue: number;
  fromHand: boolean;
  /** « with {X} in its mana cost ». */
  hasX: boolean;
  /** Changelin : un sort de chaque type de créature (« Whenever you cast an Elemental spell »). */
  changeling?: boolean;
  /** Lancé depuis le cimetière ou l'exil (« Whenever you cast a spell from your graveyard »). */
  zone?: "graveyard" | "exile" | "library";
  /** Mana dépensé pour le lancer (601.2h, aide comprise) : Ancient Cellarspawn, « if the amount of mana spent to cast it was less than its mana value ». */
  manaSpent?: number;
  /** Couleurs de mana différentes dépensées pour lancer ce sort (« each color of mana spent to cast that spell »). */
  colorsSpent?: number;
  /** Sortes de sources qui ont produit le mana dépensé (Rain of Riches : « mana from a Treasure was spent »). */
  origines?: string[];
}

export interface CardFace {
  name: string;
  manaCost: string;
  typeLine: string;
  oracleText: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  defense?: string;
  /** Couleurs de la face (Scryfall ne donne pas `colors` au niveau de la carte pour une carte à double face transformable). */
  colors?: string[];
  image?: CardImages;
}

export interface CardImages {
  small: string;
  normal: string;
  large: string;
  artCrop?: string;
}

/**
 * Langues dans lesquelles Scryfall propose des cartes imprimées.
 * Le code est celui de Scryfall (« lang:fr »).
 */
export const CARD_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
  { code: "it", label: "Italiano" },
  { code: "pt", label: "Português" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "ru", label: "Русский" },
  { code: "zhs", label: "简体中文" },
  { code: "zht", label: "繁體中文" },
] as const;

export type CardLanguage = (typeof CARD_LANGUAGES)[number]["code"];

/** Texte et images d'une carte imprimée dans une autre langue. */
export interface LocalizedCard {
  lang: string;
  name: string;
  typeLine?: string;
  oracleText?: string;
  image?: CardImages;
  faces?: { name: string; typeLine?: string; oracleText?: string; image?: CardImages }[];
}

export type PlayerId = string;
export type CardInstanceId = string;

/** Zones propres à chaque joueur. */
export const PLAYER_ZONES = [
  "library",
  "hand",
  "battlefield",
  "graveyard",
  "exile",
  "command",
  /** Pioche de machinations de l'archenemy (variante Archenemy). */
  "schemes",
  /**
   * Permanents mis hors phase (règle 702.26) : ils restent les mêmes objets (marqueurs,
   * engagement, attachements) mais sont traités comme s'ils n'existaient pas. Ils sont
   * rangés chez leur contrôleur et reviennent avant son dégagement.
   */
  "phasedOut",
] as const;
export type PlayerZone = (typeof PLAYER_ZONES)[number];

/** Zones partagées par toute la table. */
const SHARED_ZONES = [
  "stack",
  /** Pioche de plans (variante Planechase). */
  "planarDeck",
  /** Plan(s) actif(s) (variante Planechase). */
  "plane",
] as const;
type SharedZone = (typeof SHARED_ZONES)[number];

export type Zone = PlayerZone | SharedZone;

/**
 * Zones cachées dont l'ordre compte (comme une bibliothèque) : le dessus est
 * l'index 0 et une carte qui y entre devient un nouvel objet inconnu.
 */
export const HIDDEN_ORDERED_ZONES: ReadonlySet<Zone> = new Set<Zone>(["library", "schemes", "planarDeck"]);

/** Zones dont le contenu est visible par tous les joueurs. */
export const PUBLIC_ZONES: ReadonlySet<Zone> = new Set<Zone>([
  "battlefield",
  "graveyard",
  "exile",
  "command",
  "stack",
  "plane",
  "phasedOut",
]);

/** Un exemplaire physique d'une carte dans la partie. */
/** Durée d'un effet continu stocké (611.2). */
export type EffectDuration =
  | { type: "forever" }
  /** Jusqu'à la fin du tour (514.2). */
  | { type: "endOfTurn" }
  /** « this combat » (Ma Chao, Legion Warboss) : jusqu'à la fin de la phase de combat (511.3). */
  | { type: "endOfCombat" }
  /** Tant que la source reste sur le champ de bataille et attachée à l'objet touché (Control Magic). */
  | { type: "source" }
  /** « For as long as this enchantment remains on the battlefield » : tant que la source est sur le champ de bataille (Exchange of Words). */
  | { type: "sourceOnBattlefield" }
  /** Jusqu'au début du prochain tour de ce joueur (« until your next turn »). */
  | { type: "untilTurnOf"; playerId: PlayerId }
  /** « Until the end of your next turn » (Treasure Nabber) : jusqu'au nettoyage du premier tour de ce joueur après le tour `apres` (514.2). */
  | { type: "finDuTourDe"; playerId: PlayerId; apres: number }
  /** « Until your next upkeep » (Erhnam Djinn) : jusqu'au début du prochain entretien de ce joueur (611.2b), donc encore vrai pendant son étape de dégagement. */
  | { type: "entretienDe"; playerId: PlayerId }
  /** « For as long as you control ~ » (Kellogg, 611.2b) : tant que la source est sur le champ de bataille sous le contrôle de ce joueur. */
  | { type: "sourceControlled"; playerId: PlayerId }
  /** « For as long as it has a flood counter on it » (Aquitect's Will) : tant que l'objet touché porte un marqueur de ce genre (611.2b). */
  | { type: "marqueur"; counter: string }
  /** Durée « for as long as … » à une ou plusieurs conditions (611.2b), toutes nécessaires : dès que l'une cesse, l'effet prend fin et ne reprend pas. `joueur` : qui contrôle la source ; `monarque` : le joueur qui doit rester le monarque. */
  | { type: "tantQue"; conditions: TantQue[]; joueur: PlayerId; monarque?: PlayerId };

/**
 * Une condition de durée « for as long as … » (611.2b). Sur la source : `control` (« you control ~ »), `battlefield` (« ~ remains on the battlefield »),
 * `tapped` (« ~ remains tapped »), `pasLancee` (« until this card is cast from exile »). Sur l'objet touché : `engagee` (« it remains tapped »),
 * `enchantee` (« that creature is enchanted »), `marqueur` (« it has a bounty counter on it »), `forceMax` (« that creature's power remains less than or
 * equal to ~'s power »). `monarque` : « they're the monarch ».
 */
export type TantQue = "control" | "battlefield" | "tapped" | "pasLancee" | "engagee" | "enchantee" | "forceMax" | "monarque" | { marqueur: string };

/** Ce que fait un effet continu stocké. */
type EffectMod =
  /** Couche 2 : le joueur prend le contrôle (613.1b). */
  | { kind: "control"; playerId: PlayerId }
  /** Couche 6 : gagne ces mots-clés (en minuscules : « haste », « flying »…), 613.1f. */
  | { kind: "keywords"; keywords: string[] }
  /** Couche 6 : perd ces mots-clés (« Target creature loses flying until end of turn »), 613.1f ; un effet plus récent qui les redonne l'emporte. */
  | { kind: "loseKeywords"; keywords: string[]; /** Arcane Lighthouse : « and can't have hexproof » : il ne peut pas non plus les regagner. */ interdits?: true }
  /** Couche 4 : gagne ces sous-types en plus des siens (amass : « it becomes an Orc in addition to its other types », 701.47). */
  | { kind: "addSubtypes"; subtypes: string[]; /** Otherworldly Escort : « It's a Spirit Detective. (It's no longer a Human.) » : ils remplacent ses types de créature (205.1b). */ replaceCreatureTypes?: boolean; /** Mirror Entity : « … and gain all creature types » (205.3m : tous les types de créature). */ allCreatureTypes?: boolean }
  /** Couche 4 : devient de ces types de terrain (Sea Snidd) ; sans `enPlus`, ils remplacent les siens et il perd ses capacités imprimées (305.7). */
  | { kind: "typesTerrain"; types: string[]; enPlus?: boolean }
  /** Couche 4 : n'a plus que ces types de carte (« It's an enchantment. ») ; les sous-types des types perdus disparaissent (205.3d). */
  | { kind: "setCardTypes"; types: string[] }
  /** Couche 4 : perd ces sous-types (Dancing Sword : « it isn't an Equipment »). */
  | { kind: "removeSubtypes"; subtypes: string[] }
  /** Couche 3 : son nom devient celui-ci (The Irencrag : « named Everflame, Heroes' Legacy »). */
  | { kind: "nom"; nom: string }
  /** Couche 4 : gagne ces types de carte en plus des siens (Liquimetal Torque : « becomes an artifact in addition to its other types »), 205.1b. */
  | { kind: "addCardTypes"; types: string[]; /** « becomes a legendary Spider Hero in addition to its other types » : supertypes ajoutés (205.4b). */ supertypes?: string[] }
  /** Couche 4 : perd ces types de carte et leurs sous-types (« ~ isn't a creature until end of turn »). */
  | { kind: "removeCardTypes"; types: string[] }
  /** Couche 6 : gagne cette capacité déclenchée (texte « When ~ dies, … »), 613.1f. */
  | { kind: "ability"; text: string }
  /** Couche 3 : échange les zones de texte de ces deux objets (Exchange of Words, 612.5). */
  | { kind: "exchangeText"; pair: [CardInstanceId, CardInstanceId]; /** 612.5 / 608.2h : la zone de texte que reçoit chacun (`texts[0]` pour `pair[0]`), telle qu'elle était chez l'autre à la résolution (effets de texte antérieurs compris). */ texts?: [string[], string[]] }
  /** Couche 3 : remplace toutes les occurrences d'un type de créature par un autre (New Blood, 612.2). */
  | { kind: "replaceCreatureType"; from: string; to: string }
  /** Couche 3 : un mot de couleur (« black », « nonblack ») ou un type de terrain de base (« Swamp », « swampwalk ») remplacé par un autre dans son texte et sa ligne de type (Mind Bend, 612.1, 612.2). */
  | { kind: "remplaceMot"; from: string; to: string }
  /** Couche 5 : n'a plus que ces couleurs (The Master, Transcendent : « It's a green Mutant… (It loses its other colors…) », 105.3, 613.1e). */
  | { kind: "setColors"; colors: string[] }
  /** Couche 5 : gagne ces couleurs en plus des siennes (Liliana, Death's Majesty : « That creature is a black Zombie in addition to its other colors and types », 105.3, 613.1e). */
  | { kind: "addColors"; colors: string[] }
  /** Couche 7b : force et endurance de base (Quandrix Charm : « has base power and toughness 5/5 until end of turn », 613.4b). */
  | { kind: "basePT"; power?: number; toughness?: number; /** Myth Realized : « gains "This creature's power and toughness are each equal to …" » : recalculé en continu (613.4b : une capacité gagnée n'est pas une CDA, 604.3). */ compte?: CountSpec; /** Ms. Marvel : « base power is equal to … » : la force seule. */ forceSeule?: true }
  /** Couche 6 : perd toutes ses capacités (Warkite Marauder : « loses all abilities … until end of turn », 613.1f). */
  | { kind: "loseAllAbilities" }
  /** Couche 7c : +X/+Y pour une durée autre que la fin du tour (Flowstone Armor : « gets +1/-1 for as long as ~ remains tapped »), 613.4c. */
  | { kind: "bonus"; power: number; toughness: number }
  /** « It doesn't untap during its controller's untap step for as long as … » (502.3) ; `jamais` : « can't become untapped » (Spider-Woman). */
  | { kind: "pasDegager"; jamais?: true };

/**
 * Un effet continu qui vient d'un sort ou d'une capacité résolus : l'ensemble des objets touchés est fixé à la
 * résolution (611.2c), la durée dit quand il prend fin.
 */
export interface ContinuousEffect {
  id: string;
  /** 1, 2, 3, 4, 5, 6 ou 7a à 7d (613.1). */
  layer: 1 | 2 | 3 | 4 | 5 | 6 | "7a" | "7b" | "7c" | "7d";
  timestamp: number;
  /** Le permanent qui l'a créé, quand il reste lié à lui (durée « source »). */
  sourceId?: CardInstanceId;
  duration: EffectDuration;
  affected: CardInstanceId[];
  mod: EffectMod;
  /** Nom du sort ou du permanent qui l'a créé (affichage seulement ; `sourceId` sert à la durée « source »). */
  sourceName?: string;
}

/** Caractéristiques d'un permanent face cachée fixées par l'effet qui l'a retourné (Cyber Conversion : « It's a 2/2 Cyberman artifact creature »). */
export interface FaceDownAs {
  /** Types de carte en plus de « Creature » (« Artifact »). */
  types: string[];
  subtypes: string[];
  power: number;
  toughness: number;
  /** Yedora, Grave Gardener : « It's a Forest land » : pas une créature (ni force ni endurance). */
  notCreature?: boolean;
}

export interface CardInstance {
  instanceId: CardInstanceId;
  /** Référence vers `GameState.cardData`. */
  cardId: string;
  ownerId: PlayerId;
  controllerId: PlayerId;
  /** Zone actuelle (redondant avec les listes de zones, pratique pour l'interface). */
  zone: Zone;
  tapped: boolean;
  faceDown: boolean;
  /** Face cachée : caractéristiques données par l'effet qui l'a mise ainsi (« It's a 2/2 Cyberman artifact creature », 708.2a) ; sinon créature 2/2 sans rien. */
  faceDownAs?: FaceDownAs;
  /** Manifestée (701.40) ou masquée (cloak, 701.58 : avec la garde {2}) : peut être retournée face visible pour son coût de mana si c'est une carte de créature. */
  manifested?: "manifest" | "cloak";
  /** Index de la face visible pour les cartes double face (0 = recto). */
  faceIndex: number;
  counters: Record<string, number>;
  /** Horodatage (613.7) des marqueurs de mot-clé : quand le dernier de chaque sorte a été mis. */
  marqueursPoses?: Record<string, number>;
  isToken: boolean;
  /** Exploité (701.64) : désignation d'un permanent, qui active ses capacités « ∞ — » ; elle disparaît quand il quitte le champ de bataille. */
  harnessed?: boolean;
  /** Affaire résolue (719.3b) : jusqu'à ce qu'elle quitte le champ de bataille ; n'est pas copiée. */
  solved?: true;
  /** Jeton : l'objet (permanent ou sort) dont la capacité l'a créé (« tokens created with this enchantment », Tombstone Stairwell). */
  createdBy?: CardInstanceId;
  isCommander: boolean;
  /** Carte à laquelle celle-ci est attachée (aura, équipement). */
  attachedTo?: CardInstanceId;
  /** Animate Dead, Necromancy : la créature mise sur le champ de bataille par cette Aura (même objet : `moves`) ; elle n'enchante plus qu'elle. */
  reanimated?: { id: CardInstanceId; moves: number };
  /** Aura qui enchante un joueur (Paradox Haze). */
  attachedPlayer?: PlayerId;
  /** Sa vraie carte quand elle est arrivée en copie d'une autre (Clone, Sakashima) : `cardId` pointe alors vers la copie. */
  copyBaseId?: string;
  /** Joueurs qui ont vu cette carte alors qu'elle était cachée (révélée). */
  revealedTo: PlayerId[];
  /** Arrivée (ou changée de contrôleur) depuis le début du dernier tour de son contrôleur : mal d'invocation. */
  summoningSick?: boolean;
  /** Blessures reçues ce tour (retirées au nettoyage). */
  damage?: number;
  /** Bouclier de régénération jusqu'à la fin du tour (Rhys the Exiled). */
  regenerationShield?: boolean;
  /** Matopi Golem, Debt of Loyalty : ce qui arrive si ce bouclier sert (« when it regenerates this way, … »). */
  regenerationSuite?: { sourceId: CardInstanceId; sourceName: string; cardId: string; faceIndex: number; controllerId: PlayerId; controle?: true; effets?: import("./effects-types.js").Effect[]; joueurId?: PlayerId };
  /** Blessée par une source avec contact mortel ce tour. */
  deathtouched?: boolean;
  /** Les sources qui ont blessé cette créature ce tour-ci (Rot Wolf : « a creature dealt damage by ~ this turn dies »). */
  damagedBy?: CardInstanceId[];
  /** Les joueurs qui contrôlaient les sources de ces blessures (« dealt damage this turn by a source you controlled », Etching of Kumano). */
  blesseePar?: PlayerId[];
  /** Shelob : les sources de ces blessures, telles qu'elles étaient (contrôleur, ligne de type). */
  sourcesDeBlessures?: { par: PlayerId; types: string }[];
  /** Les blessures reçues au tour `turn`, par joueur qui contrôlait la source (Grothama). */
  blessuresRecues?: { turn: number; par: Record<PlayerId, number> };
  /** Numéro du dernier tour où ce permanent a subi des blessures (Hercules : « for the first time each turn »). */
  lastDamagedTurn?: number;
  /** Spiny Starfish : combien de fois ce permanent s'est régénéré ce tour (701.19). */
  regeneree?: { turn: number; n: number };
  /** Joueurs blessés par ce permanent pendant le tour `turn` (`combat` : blessures de combat) : Otherworldly Escort, Steel Hellkite. */
  damagedPlayers?: { turn: number; players: PlayerId[]; combat: PlayerId[] };
  /** Blessures infligées par cet objet pendant le tour `turn` (`moves` : le même objet, 400.7) : Chandra, Fire of Kaladesh (« if Chandra has dealt 3 or more damage this turn »). */
  /** A infligé des blessures depuis qu'il est cet objet (« hasn't dealt damage yet ») : sa valeur de `moves` à ce moment (400.7). */
  aBlesse?: number;
  /** Pareil, blessures de combat seulement (Ruric Thar). */
  aBlesseAuCombat?: number;
  /** Lancé (« as long as it was cast ») : sa valeur de `moves` à son arrivée (400.7). */
  lance?: number;
  /** Prévision (702.57b) : la carte est révélée dans la main pendant l'entretien ; les joueurs qui la voyaient déjà avant. */
  previsionCachee?: PlayerId[];
  /** Cut Short : le dernier tour où une de ses capacités a été activée (`moves` : le même objet, 400.7). */
  activeeCeTour?: { turn: number; moves: number };
  /** Phyrexian Processor : les PV payés quand ce permanent est arrivé. */
  viePayeeEnArrivant?: number;
  /** Archangel of Strife : ce que chaque joueur a choisi pendant son arrivée (« war », « peace » ; 607.2d : lié à ce permanent). */
  choixDesJoueurs?: Record<PlayerId, string>;
  /** Kodama of the East Tree : le permanent dont la capacité vient de mettre cette carte sur le champ de bataille. */
  poseePar?: CardInstanceId;
  /** Trench Behemoth : doit attaquer pendant la prochaine phase de combat de son contrôleur (`pris` : celle où l'obligation vaut). */
  prochainCombat?: { pris?: { turn: number; combat: number } };
  /** Territorial Hellkite : les joueurs que cette créature a attaqués à un combat de son contrôleur (`combat` : numéro du combat dans ce tour). */
  attaquesAuCombat?: { turn: number; combat: number; ids: PlayerId[] };
  damageDealtTurn?: { turn: number; moves: number; amount: number };
  /** Numéro du tour où la carte est arrivée dans un cimetière (Night Nurse : « put there from anywhere this turn »). */
  graveyardTurn?: number;
  /** Bell Borca : la plus grande valeur de mana notée pour ce permanent, et le tour de la note. */
  notedMv?: { turn: number; max: number };
  /** Maralen : « cards exiled with ~ this turn » : le tour où la carte a été exilée. */
  exileTurn?: number;
  /** Ghost of Ramirez DePietro : « discarded or put there from a library this turn » : d'où et quand la carte est arrivée au cimetière. */
  graveyardCause?: { turn: number; kind: "library" | "discard" | "mill" | "battlefield"; /** Mise au cimetière par ce joueur en surveillant (701.25a). */ surveillePar?: PlayerId };
  /** Exigences de blocage de ce tour : cette créature doit bloquer l'un de ces attaquants si elle le peut (Tangle Angler, 509.1c). */
  blockRequirements?: { attackerId: CardInstanceId; turn: number; /** « this combat » : seulement cette phase de combat du tour. */ combat?: number }[];
  /** Planeswalker arrivé avec ses marqueurs de loyauté : il meurt quand il n'en a plus. */
  hasLoyalty?: boolean;
  /** Bataille arrivée avec ses marqueurs de défense : vaincue quand elle n'en a plus. */
  hasDefense?: boolean;
  /** Siège dont la capacité « défait » s'est déclenchée (310.12b) : il reste jusqu'à ce qu'elle quitte la pile (704.5v). */
  defeatTriggered?: boolean;
  /** Le protecteur d'une bataille (l'adversaire choisi à son arrivée) : c'est lui qui la défend. */
  protectorId?: PlayerId;
  /** Véhicule piloté (« Crew N ») : une créature-artefact jusqu'à la fin du tour. */
  /** Piloté ce tour : l'horodatage du pilotage (613.7), qui en fait une créature (couche 4) jusqu'à la fin du tour. */
  crewed?: number | boolean;
  /** Les créatures qui l'ont piloté ce tour (Mindlink Mech : « target nonlegendary creature that crewed it this turn »). */
  crewedBy?: CardInstanceId[];
  /** Seller (702.171a) : sellé jusqu'à la fin du tour, et les créatures qui l'ont sellé ce tour. */
  saddled?: boolean;
  saddledBy?: CardInstanceId[];
  /** Celles d'entre elles qui ont quitté le champ de bataille depuis, telles qu'elles y étaient (608.2i : Calamity peut encore les choisir). */
  saddledGone?: { id: CardInstanceId; dataId: string; faceIndex: number; name: string; typeLine: string }[];
  /** Devenu une copie « until end of turn » (Mirage Mirror) : les données à retrouver au nettoyage. */
  tempCopyRevert?: string;
  /** Marqueurs mis pendant l'arrivée, dont l'événement « put on » part une fois le permanent sur le champ de bataille (122.6). */
  marqueursArrives?: { kind: string; amount: number; before: number }[];
  /** Volrath, the Shapestealer : copie jusqu'au début du prochain tour de `playerId` (611.2b) ; `revert` : les données d'avant. */
  copyUntilTurnOf?: { playerId: PlayerId; revert: string };
  /** Coût de miracle fixé en révélant la carte ce tour (702.94a). */
  miracleCout?: { turn: number; mana: string };
  /** Vesuvan Shapeshifter : copie (données `copie`) jusqu'à ce que ce permanent soit retourné face cachée ; `revert` : les données d'avant. */
  copieJusquaFaceCachee?: { copie: string; revert: string };
  /** Zygon Infiltrator : copie de `of` tant que ce permanent reste engagé ; `revert` : les données d'avant. */
  copyWhileTapped?: { of: CardInstanceId; revert: string };
  /** Assimilation Aegis, Secret Invasion (`par` : cet objet reste attaché à lui, ou en jeu), Niko (`finAuTour` : jusqu'à l'étape de fin de ce tour) : la copie `copie`, et ce qu'il redevient. */
  /** Metamorphic Alteration, Dinosaur Headdress : les valeurs choisies pour l'hôte, et l'hôte qui les a déjà reçues (`copies-choisies.ts`). */
  copieChoisie?: { dataId: string; faceIndex: number; hote?: string };
  /** Exilée pour façonner cet objet (702.167) : « used to craft ~ ». */
  faconne?: CardInstanceId;
  copieLiee?: { copie: string; revert: string; par?: { id: CardInstanceId; moves: number; attachee: boolean }; finAuTour?: number };
  /**
   * Devenu créature-artefact par un effet (« becomes an artifact creature », Katsumasa, Tezzeret) : jusqu'à la fin
   * du tour, ou pour toujours si `forever`. `power` / `toughness` : sa force et son endurance de base (« 4/4 »).
   */
  animated?: {
    power?: number;
    toughness?: number;
    forever?: boolean;
    /** Wrenn and Realmbreaker, Karn, the Great Creator : « until your next turn » : prend fin au début du prochain tour de ce joueur (611.2a). */
    untilTurnOf?: PlayerId;
    /** Horodatage de l'effet (613.7) : un effet plus récent que celui d'une aura qui fixe la force et l'endurance l'emporte. */
    timestamp?: number;
    /** Inkmoth Nexus : types de carte en plus de « Creature » (« artifact creature », couche 4). */
    types?: string[];
    /** Sous-types gagnés (« Phyrexian Blinkmoth ») ; `replaceCreatureTypes` : ils remplacent les types de créature (Scale Up : « becomes a green Wurm », 205.1b). */
    subtypes?: string[];
    replaceCreatureTypes?: boolean;
    /** Couleurs fixées (« becomes a green Wurm », couche 5). */
    colors?: string[];
    /** Hunted by The Family : « becomes a 1/1 white Human creature » : n'a plus que le type créature et ces sous-types (205.1a). */
    /** Haunted Plate Mail : « that's no longer an Equipment ». */
    sansSousTypes?: string[];
    setTypes?: boolean;
    /** « … and loses all abilities » (couche 6). */
    loseAbilities?: boolean;
    /** The Curse of Fenric : « becomes a 6/6 legendary Horror creature named Fenric » : nouveau nom (couche 3 ici, comme Psychic Paper) et supertype légendaire (couche 4). */
    name?: string;
    legendary?: boolean;
  };
  /** Horodatage (613.7) : pris en arrivant sur le champ de bataille, ou en s'attachant (613.7e). */
  timestamp?: number;
  /** Nombre d'effets « switch power and toughness » jusqu'à la fin du tour (couche 7d) : un nombre impair échange force et endurance. */
  ptSwitches?: number;
  /** Bonus de force et d'endurance jusqu'à la fin du tour (+3/+3 d'une Croissance gigantesque…). */
  ptBoost?: { power: number; toughness: number };
  /** Noms des sorts ou permanents qui ont donné `ptBoost` (affichage seulement). */
  ptBoostFrom?: string[];
  /** Le contrôleur à son arrivée sur le champ de bataille (110.2) : celui que les effets de contrôle (couche 2) modifient. */
  baseControllerId?: PlayerId;
  /** Capacités activées « une fois par tour » déjà utilisées (loyauté comprise) : le tour et leurs index. */
  usedAbilities?: { turn: number; indices: number[] };
  /** Acrobatic Cheerleader : les capacités « This ability triggers only once » déjà déclenchées, tant que ce permanent reste le même objet (400.7). */
  uneFois?: number[];
  /** Dragon Whelp : les activations de ce tour des capacités qui les comptent (« If this ability has been activated four or more times this turn, … »). */
  activationsDuTour?: { turn: number; indices: string[] };
  /** Zimone, Mystery Unraveler : capacités de ce permanent déjà résolues ce tour (« the first time this ability has resolved this turn »), pour cet objet (`moves`). */
  resolvedAbilities?: { turn: number; moves: number; indices: number[] };
  /** Tour où ce permanent est arrivé sur le champ de bataille (Power-up : « if he entered this turn »). */
  enteredTurn?: number;
  /** Le joueur sous le contrôle duquel le permanent est arrivé (« entered under your control this turn »). */
  enteredUnder?: PlayerId;
  /** Power-up : les capacités déjà activées (une seule fois chacune tant que le permanent reste). */
  powerUpUsed?: number[];
  /** Lancée depuis le cimetière avec rétrospective ou perturbation : exilée au lieu d'aller au cimetière en quittant la pile (702.34a). */
  exileIfLeaves?: boolean;
  /** Spider Climb : lancé avec le flash hors vitesse de rituel, il sera sacrifié au prochain nettoyage. */
  sacrificeAtCleanup?: boolean;
  /** Unearth (702.84a) : « If it would leave the battlefield, exile it instead of putting it anywhere else. » */
  exileIfLeavesBattlefield?: boolean;
  /** Elemental Expressionist : « until end of turn, it gains "If this creature would leave the battlefield, exile it instead …" » : le tour où cela vaut. */
  exilSiPartAuTour?: number;
  /** « If that creature would die this turn, exile it instead. » (614.1a) : numéro du tour pour lequel le remplacement vaut. */
  exileIfDiesTurn?: number;
  /** Nombre de changements de zone de la carte (400.7 : chaque changement en fait un nouvel objet). */
  moves?: number;
  /** Dernière information connue du dernier objet que la carte a été sur le champ de bataille (608.2h, 113.7a) : `moves` = son numéro d'objet sur le champ. */
  lastKnown?: LastKnown;
  /** Cosmic Crucible : dernier tour où ce permanent a copié un sort (« Do this only once each turn »). */
  copiedTurn?: number;
  /** Tempête (702.40) : nombre de sorts lancés ce tour-ci avant celui-ci (tous les joueurs). */
  stormCount?: number;
  /** Écho (702.30) : ce permanent est passé sous le contrôle de son contrôleur depuis le début de son dernier entretien. */
  echoDue?: boolean;
  /** Choix de cartes en attente à la résolution (recherche, main révélée) : effet n° `index`. */
  /** `perPlayer` : une carte au plus par joueur (contrôleur) — The Eternal Wanderer. */
  /** One with the Multiverse, Demon of Fate's Design : tour où son coût alternatif « once during each of your turns » a servi. */
  altGrantTurn?: number;
  /** Coram : ce que sa permission a déjà fait jouer ce tour. */
  sortesJouees?: { turn: number; sortes: ("terrain" | "sort")[] };
  /** Muldrotha : les types de permanent déjà joués depuis le cimetière grâce à ce permanent, ce tour. */
  graveyardTypesUsed?: { turn: number; types: string[] };
  /** Psychic Paper : le dernier nom de carte de créature et le dernier type de créature choisis. */
  chosenNameType?: { name: string; type: string };
  /** Convocation (702.51) : les créatures qui ont convoqué ce sort, telles qu'elles étaient (Everything Comes to Dust : types de créature). */
  /** Murktide Regent : les cartes exilées par la fouille (delve) pour lancer ce sort, tant qu'il est sur la pile. */
  fouillees?: CardInstanceId[];
  /** Zinnia : le coût de rejeton (702.175) donné à ce sort et payé. */
  rejetonDonne?: string;
  /** Grell Philosopher : ce tour, le mana de cette couleur paie les capacités données (`textes`) comme s'il était de toute couleur. */
  manaPourCapacites?: { turn: number; couleur: string; textes: string[] };
  /** Soulflayer : ce que sa fouille a exilé (`cardId`), gardé tant qu'il reste sur le champ de bataille. */
  fouilleesCartes?: string[];
  /** Mystic Barrier : la dernière direction choisie (gauche : le joueur suivant dans l'ordre du tour). */
  directionChoisie?: "left" | "right";
  /** Wall of Stolen Identity : la créature copiée en arrivant, le temps que la capacité réflexe se déclenche. */
  /** The Fourteenth Doctor : arrive en copie et gagne la célérité jusqu'à la fin du tour (fait par `choixDArrivee`). */
  celeriteEnCopie?: true;
  copieAGeler?: { id: CardInstanceId; moves: number };
  /** Seal of the Guildpact : « As ~ enters, choose two colors ». */
  couleursChoisies?: string[];
  convokedBy?: { typeLine: string; oracleText: string; /** Lethal Scheme : la créature elle-même (« each creature that convoked ~ connives »). */ id?: CardInstanceId }[];
  /** 502.3 (The Pandorica) : le contrôleur a choisi de ne pas dégager ce permanent à son étape de dégagement. */
  stayTapped?: boolean;
  /** Âme liée (702.95) : la créature avec laquelle celle-ci est appariée (tant que le même joueur contrôle les deux). */
  pairedWith?: CardInstanceId;
  /** 701.27f : nombre de fois où ce permanent s'est transformé (une capacité de lui-même ne le transforme que s'il ne l'a pas fait depuis sa mise sur la pile). */
  transforms?: number;
  /** Night Shift of the Living Dead : « Do this only once each turn » : le tour où ce permanent a changé un résultat de dé (`des.ts`). */
  deModifie?: { turn: number; moves: number };
  /** Centaur of Attention : les résultats de dés gardés par ce permanent (706.8), liés à cet objet (`moves`). */
  desGardes?: { moves: number; des: { faces: number; valeur: number }[] };
  cardChoice?: { index: number; /** Présentation dédiée côté interface : séparation en deux tas, choix d'un tas (cartes de chaque tas dans `piles`), vote (votes déjà exprimés dans `votes`, publics, 701.38), donjon (701.49 : choix du donjon ou de la salle suivante), ordre (401.4 : toutes les options, rangées de la plus haute à la plus basse). */ kind?: "pilesSplit" | "pilesPick" | "vote" | "venture" | "order"; piles?: CardInstanceId[][]; votes?: { name: string; option: string }[]; options: CardInstanceId[]; /** Cartes regardées, montrées à côté des options (non choisissables). */ shown?: CardInstanceId[]; min: number; max: number; label: string; playerId?: PlayerId; perPlayer?: boolean; sameLandType?: boolean; /** Shared Summons : les cartes choisies ont toutes un nom différent. */ differentNames?: boolean; /** Moins de cartes que `max` n'est permis que si c'est une seule carte de ce type (Tezzeret). */ lessIfType?: string; /** Prolifération : les options peuvent être des joueurs (« joueur:<id> »). */ proliferate?: boolean; /** Oui / non (Ad Nauseam : « répéter ? ») : l'unique option est le sort lui-même, la choisir répond « oui ». */ confirm?: boolean; /** Répondre « oui » paie ce coût de mana (« unless its controller pays {3} ») ; un paiement impossible est refusé. */ payMana?: string; /** Seasons Past : les cartes choisies ont toutes une valeur de mana différente. */ differentManaValues?: boolean; /** Magnetic Mountain : ce coût de mana est payé pour chaque carte choisie. */ payManaPer?: string; /** 609.7a : la source de blessures dont la prévention est choisie (le bot prend une source adverse). */ damageSource?: boolean; /** Mount Doom : les créatures choisies sont épargnées (le bot choisit les siennes). */ keepOwn?: boolean; /** Grave Sifter : le bot prend toutes les options. */ botTout?: boolean; /** Birthing Ritual : rien n'est avantageux, le bot ne choisit rien. */ botRien?: boolean; /** 800.4g : le joueur qui devait choisir a quitté la partie ; le contrôleur de l'objet choisit (options « joueur:<id> ») qui fait ce choix-là à sa place. */ reassign?: Omit<NonNullable<CardInstance["cardChoice"]>, "reassign"> };
  /** Cartes choisies pour chaque effet (par son index). */
  choices?: Record<number, CardInstanceId[]>;
  /** Sort ou capacité modale sur la pile : les modes choisis (absents tant que le contrôleur n'a pas choisi). */
  /** `atStack` : capacité déclenchée dont les modes sont choisis en la mettant sur la pile (700.2b). */
  modes?: { chosen?: number[]; atStack?: boolean };
  /** Steer Clear : les conditions « as you cast this spell » (`Effect.condNote`), telles qu'elles étaient en lançant le sort. */
  condLancement?: Record<string, boolean>;
  /** Lifestream's Blessing : le nombre noté en lançant ce sort (601.2i), repris par ses copies. */
  nombreAuLancement?: number;
  /** Titan's Presence : la carte révélée comme coût supplémentaire, telle qu'elle était (reprise par les copies). */
  revelee?: { power: number; manaValue: number };
  /** Hofri Ghostforge : les jetons dont la capacité renvoie cette carte exilée à son cimetière (607.2). */
  jetonsLies?: CardInstanceId[];
  /** Quintorius, Loremaster : en quittant la pile pour un cimetière, le sort va sous la bibliothèque de son propriétaire à la place (614.1a). */
  dessousSiCimetiere?: true;
  /** Akroma's Will : son lanceur contrôlait un commandant en le lançant. */
  castWithCommander?: boolean;
  /** Commandant que son propriétaire a laissé au cimetière ou en exil (903.9a) : on ne le redemande pas. */
  commanderDeclined?: boolean;
  /** Saga avec lecture anticipée : le chapitre de départ choisi en la lançant. */
  chapter?: number;
  /** Victime (702.153a) : le coût de victime a été payé (sa capacité déclenchée copie le sort). */
  /** Conspiration payée (702.78a) : deux créatures de sa couleur engagées en le lançant. */
  conspirePaid?: boolean;
  /** Mots-clés donnés au sort par un permanent en le lançant (Ashad : « Casualty 2 », Rassilon : « Conspire ») : ses capacités déclenchées en plus. */
  spellGrants?: string[];
  casualtyPaid?: boolean;
  /** Réplique (702.56a) : le nombre de fois où le coût de réplique a été payé. */
  replicatePaid?: number;
  /** Sort lancé avec Bargain : un permanent a été sacrifié en coût supplémentaire. */
  bargained?: boolean;
  /** Sort lancé pour son coût alternatif (Baleful Mastery). */
  alternative?: boolean;
  /** Lancé pour son coût de précipitation, de blitz, de spectacle ou de déferlement. */
  /** Prototype (702.160) : les données d'origine, la carte portant les données du prototype tant qu'elle est sur la pile ou le champ de bataille. */
  originalCardId?: string;
  /** Salles (709.5c) : les portes déverrouillées (gauche, droite) ; les données de carte (`cardId`) ne gardent que ces moitiés. */
  unlocked?: [boolean, boolean];
  /** Grâce (702.103) : lancée ou sur le champ de bataille comme une Aura (données `bestow:` tant que `originalCardId` est là). */
  bestowed?: boolean;
  /** Déchaîner, émeute : le choix fait à la résolution (arriver avec un marqueur +1/+1). */
  enterWithCounter?: boolean;
  /**
   * Marqueurs en plus à l'arrivée (614.1c), posés après les marqueurs imprimés et la loyauté de départ : Semester's End, Spark Double
   * (« an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker »).
   * `ifType` : seulement si le permanent a ce type en arrivant. Retiré une fois appliqué ou si la carte n'arrive pas.
   */
  /** The Chain Veil : capacités de loyauté de plus que ce planeswalker peut activer ce tour (« as though none … had been activated »). */
  extraLoyalty?: { turn: number; count: number };
  /** Jace, Architect of Thought : objet de la zone de commandement qui porte une capacité « until your next turn » : retiré au début du tour de ce joueur. */
  expiresTurnOf?: PlayerId;
  /** Vraska the Unseen : une règle temporaire qui nomme sa source (« deals combat damage to ~ ») : ce permanent, tant qu'il est le même objet (400.7). */
  regleDe?: { id: CardInstanceId; moves: number };
  /** Season of the Bold : « until the end of your next turn, whenever … » : retiré au nettoyage du premier tour de ce joueur après le tour `apres` (514.2). */
  expireFinDe?: { playerId: PlayerId; apres: number };
  /** Arena of Glory : le mana dépensé pour ce sort de créature donne la célérité jusqu'à la fin du tour à son arrivée. */
  enterHaste?: boolean;
  /** Burn at the Stake : le nombre de créatures engagées pour le coût supplémentaire du sort (« tapped this way »). */
  engagesPourLeCout?: number;
  /** Sort de permanent qui a reçu des capacités sur la pile (Nalfeshnee : « the copy gains haste and "…" ») : le permanent qu'il devient les garde (400.7a). */
  enterGains?: { keywords: string[]; abilities?: string[] };
  enterExtraCounters?: { kind: string; n: number; ifType?: string }[];
  /** Imminence (702.176a) : ce permanent est arrivé après le paiement de son coût d'imminence. */
  impending?: boolean;
  /** Jace, Mirror Mage : « its starting loyalty is 1 » (copie à l'arrivée, 707.9b) : loyauté de départ remplacée. */
  startingLoyalty?: number;
  /** Renommée (702.112b) : la créature est renommée (jusqu'à ce qu'elle quitte le champ de bataille). */
  renowned?: boolean;
  castAlt?: "dash" | "blitz" | "spectacle" | "surge" | "mutate" | "prototype" | "emerge" | "prowl" | "bestow" | "warp" | "impending" | "sneak" | "mayhem" | "freerunning" | "web-slinging"
    /** Folie (702.35) : « if its madness cost was paid » (Grave Scrabbler). */
    | "madness";
  /** Tour où le sort a été lancé pour `castAlt` (Karai : « If her sneak cost was paid this turn »). */
  castAltTurn?: number;
  /** Sournoiserie (702.190b) : ce qu'attaquait la créature renvoyée ; le permanent arrive engagé et attaquant la même chose. */
  sneakAttack?: { player: PlayerId; target?: CardInstanceId };
  /**
   * Mutation (702.140) : les cartes d'un permanent fusionné, de celle du dessus à celle du dessous. `self` : la carte (ou le jeton)
   * qui était déjà ce permanent ; les autres n'ont plus d'objet à elles tant qu'elles sont fusionnées.
   */
  merged?: { cardId: string; faceIndex: number; ownerId: PlayerId; isCommander: boolean; isToken: boolean; self?: boolean }[];
  /** Lancé depuis la main (Approach of the Second Sun). */
  castFromHand?: boolean;
  /**
   * Peut être lancée depuis l'exil (rebond, cascade) : sans payer son coût si `free`,
   * pendant ce tour (et cette étape si `step`).
   */
  /** Distorsion (702.185) : le tour où ce permanent est arrivé pour son coût de warp (il sera exilé à la prochaine étape de fin). */
  warped?: number;
  castPermission?: {
    /** Jorn (Kaldring) : « If you do, it enters tapped » : le permanent joué ou lancé grâce à cette permission arrive engagé. */
    entersTapped?: boolean;
    free: boolean;
    turn: number;
    step?: TurnStep;
    ignoreTiming?: boolean;
    /** Suspension : lancé quand le dernier marqueur de temps est retiré (il gagne la célérité s'il arrive comme créature). */
    suspend?: boolean;
    /** Power Pack : si le sort lancé ainsi allait au cimetière, il est exilé à la place. */
    exileInstead?: boolean;
    /** Quintorius, Loremaster : s'il allait au cimetière, il est mis sous la bibliothèque de son propriétaire à la place. */
    dessousInstead?: true;
    /** Commander Spock : seulement un sort dont la valeur de mana ne dépasse pas ce nombre (la face lancée). */
    mvMax?: number;
    /** Helmut Zemo : « If you cast a spell this way, put a +1/+1 counter on ~ » : la source, qui reçoit le marqueur au lancement. */
    marqueurSurSource?: CardInstanceId;
    /** The Ruinous Powers : la capacité réflexe de cette source quand le sort est lancé ainsi (son propriétaire perd des PV). */
    proprietairePerd?: { sourceId: CardInstanceId };
    /** Opposition Agent : le mana peut être dépensé comme s'il était de n'importe quelle couleur pour la lancer. */
    anyColor?: boolean;
    /** Dire Fleet Daredevil : le mana de n'importe quel type (couleurs et incolore) peut être dépensé pour la lancer. */
    anyType?: boolean;
    /** Draugr Necromancer : le mana de source neige peut être dépensé comme s'il était de n'importe quelle couleur pour la lancer. */
    snowAnyColor?: boolean;
    reason: string;
    /** Les terrains aussi peuvent être joués ainsi (« You may play this card from your graveyard », Kethis). */
    lands?: boolean;
    /** Haldan : seulement comme sort non-créature (la face lancée n'est pas une créature : une Aventure convient). */
    nonCreature?: boolean;
    /** Le joueur qui peut la lancer, s'il n'est pas son propriétaire (Etali). */
    caster?: PlayerId;
    /** Folie : le coût à payer à la place du coût de mana (702.35a). */
    altCost?: string;
    /** Shadowgrange Archfiend : « Madness—{2}{B}, Pay 8 life » : points de vie payés avec `altCost`. */
    lifeCost?: number;
    /** Présage : à lancer pour ce coût à un tour ultérieur à `turn` (sans limite de durée). */
    foretell?: string;
    /** Distorsion (702.185a) : carte exilée par sa capacité retardée, à lancer pour son coût de mana après la fin de ce tour, tant qu'elle reste exilée. */
    warped?: boolean;
    /** Complot (702.170d) : gratuit, à un tour ultérieur à `turn`, en rythme de rituel pendant son propre tour. */
    plotted?: boolean;
    /** Conduit of Worlds : seulement si aucun sort n'a été lancé ce tour, et plus aucun ensuite. */
    alone?: boolean;
    /** Valgavoth : seulement pendant le tour du joueur qui a la permission (`caster`). */
    casterTurnOnly?: boolean;
    /** Gix : aucune limite de durée, la carte reste jouable tant qu'elle reste exilée. */
    lasting?: boolean;
    /** « Until the end of your next turn, you may play those cards » (Reckless Impulse) : valable jusqu'au nettoyage du prochain tour du lanceur (`caster`). */
    untilNextTurnEnd?: boolean;
    /** Hildibrand Manderville : la permission vaut tant que la carte est au cimetière (et pas en exil). */
    auCimetiere?: true;
    /** Ob Nixilis, Captive Kingpin : « Until your next end step, you may play that card » : valable jusqu'au début de la prochaine étape de fin du lanceur (`caster`). */
    untilNextEndStep?: boolean;
    /** Unstable Amulet : jouable jusqu'à ce que ce permanent exile une autre carte. */
    untilNextExileBy?: CardInstanceId;
    /** The Day of the Doctor : jouable tant que ce permanent reste sur le champ de bataille. */
    whileOnBattlefield?: CardInstanceId;
    /** Fin au début du prochain entretien (`nextUpkeep`, Elkin Bottle) ou du prochain tour (`nextTurn`, Nivix) du lanceur (`caster`), si elle reste exilée. */
    until?: "nextUpkeep" | "nextTurn";
    /** Galvanic Relay : « During your next turn » : pas avant le tour suivant (avec `untilNextTurnEnd` et `casterTurnOnly`). */
    laterTurn?: boolean;
    /** Victor Mancha : « for as long as you control ~ » : tant que le lanceur contrôle ce permanent. */
    whileControls?: CardInstanceId;
    /** Neriv : « During any turn you attacked with a commander » : la condition, vérifiée avec cette source pour le lanceur. */
    when?: { cond: StaticCondition; sourceId: CardInstanceId };
    /** Elite Spellbinder : « A spell cast this way costs {2} more to cast » (négatif : de moins). */
    costMore?: number;
    /** Mavinda : ce mana générique en plus si le sort ne cible pas une créature que son lanceur contrôle (601.2f). */
    surcoutSansTaCreature?: number;
    /** Abstruse Appropriation : le mana incolore peut être dépensé comme s'il était de n'importe quelle couleur (609.4b). */
    incoloreLibre?: true;
    /** Durnan of the Yawning Portal : « That spell has undaunted » (702.125 : {1} de moins par adversaire, compté au lancement). */
    undaunted?: boolean;
    /** Strago and Relm : « If you cast a creature spell this way, it gains haste and "…" » (sur le sort, puis sur le permanent, 400.7a). */
    gainsSiCreature?: { keywords: string[]; abilities: string[] };
    /** Lightstall Inquisitor : « Each land played this way enters tapped » (les terrains seulement). */
    landsTapped?: boolean;
    /** Copie d'une carte proposée pendant une résolution (707.12) : elle cesse d'exister si elle n'est pas lancée (704.5e). */
    copy?: boolean;
    /** Rishkar's Expertise : une carte de la main, lancée gratuitement pendant la résolution (608.2g). */
    fromHand?: boolean;
    /** Geode Golem : « you may cast your commander from the command zone without paying its mana cost » (608.2g) ; la taxe de commandant reste due (118.8). */
    fromCommand?: boolean;
    /** Aetherworks Marvel : une carte regardée dans la bibliothèque, lancée gratuitement pendant la résolution (608.2g). */
    fromLibrary?: boolean;
    /** Amped Raptor : coût alternatif (118.9) : des {E} égaux à la valeur de mana au lieu du coût de mana. */
    energyForMv?: boolean;
    /** Nashi, Moon Sage's Scion : coût alternatif (118.9) : des points de vie égaux à la valeur de mana au lieu du coût de mana (pour un sort ; un terrain se joue sans rien payer). */
    lifeForMv?: boolean;
    /** Nashi : « you may play one of those cards » : un seul du groupe (les autres cartes de même groupe perdent leur autorisation une fois l'une jouée). */
    oneOf?: string;
    /** Se lance par cette face (Siège vaincu : on le lance transformé, face 1). */
    castFace?: number;
    /** Aminatou's Augury : « for each nonland card type, … a spell of that type » : le groupe dont les types utilisés sont dans `typeQuotas`. */
    typeQuota?: string;
  };
  /** Lancé depuis l'exil après avoir été présagé (« If this spell was foretold »). */
  foretold?: boolean;
  /** Chiffrement (702.99) : la carte exilée est chiffrée sur cette créature (tant qu'elle reste sur le champ de bataille). */
  encodedOn?: CardInstanceId;
  /** Hantise (702.55b) : la carte exilée hante cet objet (`moves` : le même objet, 400.7). */
  hante?: { id: CardInstanceId; moves: number };
  /** Serpent's Soul-Jar : exilée « avec » ce permanent (ses cartes se lancent ensuite grâce à lui). */
  exiledWith?: CardInstanceId;
  /** Empreinte : le nombre de déplacements de la source (`moves`) quand elle a exilé la carte ; une source revenue en jeu est un nouvel objet, sans lien (400.7, 607.2a). */
  exiledWithMoves?: number;
  /** 400.7 : le permanent qui l'a exilée (`exiledWith`) a quitté le champ de bataille depuis : le lien disparaît s'il revient (`romprLiensDExil`). */
  lienPerime?: true;
  /** Medomai's Prophecy : le nom de carte choisi par un chapitre (« the chosen name »). */
  nomChoisi?: string;
  /** Long List of the Ents : les types de créature déjà notés pour ce permanent. */
  notedTypes?: string[];
  /** Assimilation (The Best of Both Worlds) : la source qui l'a assimilé, son nombre de déplacements et celui de cet objet à ce moment (400.7). */
  assimilePar?: { source: CardInstanceId; moves: number; objet: number };
  /** Haldan, Avid Arcanist : « cards you exiled » : le contrôleur du sort ou de la capacité qui l'a exilée ; effacé quand elle quitte l'exil. */
  exiledBy?: PlayerId;
  /** My Undead Horde Awakens : les permanents mis sur le champ de bataille par cette source (« put onto the battlefield with this scheme », 607.2). */
  putWith?: { id: CardInstanceId; /** `moves` à l'arrivée : un permanent parti puis revenu est un nouvel objet (400.7). */ moves: number }[];
  /** River Song's Diary : ce sort est exilé au lieu d'aller au cimetière en se résolvant, lié à ce permanent (`exiledWith`). */
  exileOnResolveWith?: CardInstanceId;
  /** Feather, the Redeemed : le joueur dont la capacité ramène en main, à la prochaine étape de fin, ce sort exilé en se résolvant. */
  exileOnResolveRetour?: PlayerId;
  /** Lilah, Gandalf of the Secret Fire, Goliath Daydreamer : ce que devient la carte exilée en se résolvant : complotée (702.170c), avec des marqueurs, avec la suspension. */
  exileOnResolvePuis?: { joueur: PlayerId; complot?: true; marqueurs?: { kind: string; n: number }; suspension?: true };
  /** Jeton créé par une capacité qui a exilé des cartes (Mechtitan Core) : la source à laquelle il est lié. */
  exileLink?: CardInstanceId;
  /** Palace Jailer : exilée jusqu'à ce qu'un adversaire de ce joueur devienne le monarque. */
  exiledUntilMonarch?: PlayerId;
  /** Cosima exilée en voyage : nombre de marqueurs voyage. */
  voyage?: number;
  /** Exilée « jusqu'à ce que la source quitte le champ de bataille » (Mysterious Limousine) : l'identifiant de la source. */
  exiledUntilLeaves?: CardInstanceId;
  /** Valki : la carte venait de la main ; elle y retourne (610.3 : sa zone précédente). */
  exiledUntilLeavesFrom?: "hand";
  /** Hors phase avec le permanent auquel elle est attachée (règle 702.26g) : revient avec lui, pas seule. */
  phasedOutIndirectly?: boolean;
  /**
   * Hors phase « until ~ leaves the battlefield » (Out of Time, The Moment) : ne revient pas à l'étape de dégagement tant que la source
   * est sur le champ de bataille ; `whileTapped` (The Pandorica) : seulement tant que la source reste engagée. Revient dès que la durée finit.
   */
  phasedUntil?: { sourceId: CardInstanceId; /** Oubliette : « Tap that creature as it phases in this way ». */ engager?: true; whileTapped?: boolean; /** The Phasing of Zhalfir : « can't phase in for as long as you control ~ » : ce joueur contrôle la source ; ensuite elle revient à l'étape de dégagement suivante (702.26a). */ controlee?: PlayerId };
  /** Provoquée par ces joueurs (jusqu'à leur prochain tour) : doit attaquer, et un autre joueur si possible. */
  goadedBy?: PlayerId[];
  /** Nettling Nuisance : « goaded for the rest of the game » : les joueurs qui la provoquent sans fin (701.15). */
  goadedForever?: PlayerId[];
  /** Call for Aid : « You can't sacrifice those creatures this turn » : ce joueur, ce tour. */
  sacrificeInterdit?: { turn: number; par: PlayerId };
  /** Le tour où elle a été épuisée (Combat Celebrant : « if this creature hasn't been exerted this turn », 701.43). */
  epuiseeTour?: number;
  /** Le tour où ce permanent a été retourné face visible (`moves` : le même objet, 400.7) : Kaust. */
  retourneFaceVisible?: { turn: number; moves: number };
  /** Vislor Turlough : provoquée par `by` tant que `controller` la contrôle (« goaded for as long as they control it »). */
  goadedWhile?: { by: PlayerId; controller: PlayerId };
  /** Hot Pursuit : « As long as this enchantment remains on the battlefield, that creature is also goaded » (retiré quand la source part). */
  goadedWhileSource?: { by: PlayerId; source: CardInstanceId; /** Kang, Suspicious Captain : « for as long as you control ~ » : il faut aussi que `by` contrôle la source. */ controlled?: boolean }[];
  /**
   * Promise of Loyalty, Immortal Obligation : « can't attack you or planeswalkers you control for as long as it has a vow counter on it » :
   * `player` protégé tant que la créature a un marqueur `counter` (`goaded` : provoquée par lui aussi ; `cantBlockYours` : ne peut pas bloquer ses créatures).
   */
  bondedTo?: { player: PlayerId; counter: string; goaded?: boolean; cantBlockYours?: boolean; by?: PlayerId }[];
  /** « Doesn't untap during its controller's next untap step » (Ojutai's Breath) : cette étape de dégagement de `player` laisse le permanent engagé, `steps` fois. */
  skipUntap?: { player: PlayerId; steps: number };
  /** « …doesn't untap during its controller's untap step for as long as you control ~ / ~ remains tapped » (Icefall Regent, Amber Prison). */
  untapHold?: { source: CardInstanceId; controllerId: PlayerId; mode: "control" | "tapped" }[];
  /** Kimoyo Beads : les modes déjà choisis par cette capacité (« choose one that hasn't been chosen »). */
  modesChosen?: number[];
  /** Tour (numéro) des `modesChosen` pour « that hasn't been chosen this turn ». */
  modesChosenTurn?: number;
  /** Fight for the Throne : si cette créature meurt ce tour (numéro `turn`), ce joueur devient le monarque. */
  monarchOnDeath?: { playerId: PlayerId; turn: number; ifCommander: boolean };
  /** Suspecté (701.60) : a la menace et ne peut pas bloquer, jusqu'à ce qu'il quitte le champ de bataille ou cesse d'être suspecté. */
  /** 722.3a, 722.3c : préparé ; la copie du sort préparé, en exil, que le contrôleur peut lancer. */
  prepared?: CardInstanceId;
  /** Sigarda's Splendor : « note your life total » (le dernier total de PV noté pour ce permanent, 614.1c / « as ~ enters »). */
  notedLife?: number;
  /** Serra Paragon : capacité donnée au permanent que devient ce sort (ou ce terrain) joué depuis le cimetière ; posée à son arrivée sur le champ de bataille. */
  graveyardGift?: string;
  /** La copie en exil d'un sort préparé (722.3c) : le permanent préparé dont elle vient. */
  prepareCopyOf?: CardInstanceId;
  suspected?: boolean;
  /** 702.158 : la désignation de secteur (« space sculptor »), gardée tant qu'un sculpteur d'espace est là ; ni copiable, ni changée par un changement de contrôleur. */
  secteur?: "alpha" | "beta" | "gamma";
  /** Monstruosité : la créature est devenue monstrueuse (une seule fois). */
  monstrous?: boolean;
  /** Cavalier of Gales : la pioche qui précède le choix des cartes à remettre est faite. */
  drewFirst?: boolean;
  /** Les cartes piochées et révélées par le `drawFirst` de « cast one of them » (Mad Wizard's Lair). */
  drawnForCast?: CardInstanceId[];
  /** Combien de cartes ont vraiment été piochées à ce moment-là (« drawn this way »). */
  drewCount?: number;
  /** Mindclaw Shaman : la main du joueur ciblé a été révélée avant le choix du sort à lancer (608.2c). */
  revealedHandFirst?: boolean;
  /** Scarlet Witch : les cartes du dessus ont déjà été exilées avant le choix du sort à lancer. */
  exiledFirst?: boolean;
  /**
   * 608.2c : résolution interrompue par un choix au milieu du texte. Les effets d'index inférieur à `avant` ont déjà eu lieu ;
   * `legal` : les cibles encore légales, vérifiées une seule fois au début de la résolution (608.2b) ; `etat` : ce que la
   * résolution a retenu jusque-là (« this way », « if you do »…, `EffectState`) ; `debut` : les cibles telles qu'elles étaient au début (608.2h) ; `exces` : les blessures en excès (`V.excessDamage`).
   */
  pause?: { avant: number; legal: boolean[]; etat: EffectState; debut: DebutCibles; exces: number };
  /** Chrome Mox : la carte exilée avec l'empreinte (ses couleurs donnent le mana). */
  imprinted?: CardInstanceId;
  /** Effet qui se joue en plusieurs questions pendant la résolution (Ad Nauseam, Torment of Hailfire) : où il en est. */
  loopState?: { index: number; done: number; player: number; /** Réponses déjà données pour ce passage (101.4 : elles s'appliquent toutes ensemble). */ reponses?: Record<number, string>; /** Joueurs concernés, figés au début de la boucle (Torment of Hailfire). */ players?: PlayerId[]; /** Rottenmouth Viper : nombre de passages, figé au début. */ total?: number };
  /** Rebond : exilée en se résolvant, lançable gratuitement à l'entretien suivant de ce joueur. */
  /** Ojer Pakpatiq : ce sort sur la pile a gagné le rebond (« it gains rebound »). */
  gainsRebound?: boolean;
  /** Filigree Racer : « target instant or sorcery card in your graveyard gains jump-start until end of turn » (le tour où elle l'a gagné). */
  jumpStartTurn?: number;
  /** Desdemona : « gains escape until end of turn » (tour du don, nombre d'autres cartes à exiler en plus de son coût de mana). */
  /** Snapcaster Mage : « gains flashback until end of turn. The flashback cost is equal to its mana cost » (702.34) : le tour où la rétrospective est donnée. */
  /** Ghost Ark : exhumation (702.84) donnée à cette carte du cimetière jusqu'à la fin du tour. */
  unearthGrant?: { turn: number; cost: string };
  flashbackGrant?: { turn: number; /** Sinon, son coût de mana. */ cout?: string };
  escapeGrant?: { turn: number; exile: number; /** Coût de mana donné par l'effet (The Grim Captain's Locker) ; sinon le coût de mana de la carte. */ mana?: string };
  rebound?: PlayerId;
  /** Lancé pour son coût d'évocation : sacrifié en arrivant. */
  evoked?: boolean;
  /** Suspension : exilée avec des marqueurs de temps, elle attend son entretien. */
  suspended?: boolean;
  /** « It gains suspend » (The Tenth Doctor, Sibylline Soothsayer) : la carte exilée a la suspension tant qu'elle reste en exil. */
  gainsSuspend?: boolean;
  /** Biomancer's Familiar : la prochaine adaptation de ce tour ignore ses marqueurs +1/+1. */
  adaptationLibre?: { turn: number; moves: number };
  /** Lancé depuis une bibliothèque (Fblthp). */
  castFromLibrary?: true;
  /** Fblthp : arrivé d'une bibliothèque, ou du sort lancé depuis elle : le `moves` de cet objet. */
  deBibliotheque?: number;
  /** Lancé grâce à la suspension : la créature arrive avec la célérité (702.62a). */
  suspendCast?: boolean;
  /** Lancé avec son coût de kicker (« If this creature was kicked »). */
  /** Cadeau (702.174) : l'adversaire à qui le cadeau a été promis en lançant le sort (suit le permanent sur le champ de bataille). */
  giftTo?: PlayerId;
  /** Coût supplémentaire facultatif payé en lançant le sort (`SpellEffects.optionalCost`) : « If this spell's additional cost was paid ». */
  extraPaid?: boolean;
  kicked?: boolean;
  /** Lancée avec l'échappée (702.138c) : « escapes with », « unless it escaped ». */
  escaped?: boolean;
  /** Multikicker (702.33c) : combien de fois le kicker a été payé (1 pour un kicker simple payé). */
  kickCount?: number;
  /** Sunburst, converge (702.44a) : nombre de couleurs de mana dépensées pour lancer ce sort (le temps qu'il passe sur la pile). */
  colorsSpent?: number;
  /** Tribut (702.104b) : l'adversaire choisi a mis les marqueurs quand ce permanent est arrivé (« if tribute wasn't paid » : absent). */
  tributPaye?: true;
  /** Dévorer (702.82b) : la ligne de type de chaque créature sacrifiée quand ce permanent est arrivé (« each creature it devoured »). */
  devoured?: string[];
  /** Mutation (702.140) : combien de fois ce permanent a muté. */
  timesMutated?: number;
  /** Mana dépensé pour lancer ce permanent (symboles W U B R G C, « if {W}{W} was spent to cast it », 603.4) ; suit le permanent sur le champ de bataille. */
  manaSpentCast?: string;
  /** Mana de source neige dépensé pour lancer ce permanent ou ce sort (une lettre par mana : sa couleur ; « the amount of {S} spent »). */
  snowSpentCast?: string;
  /** Combien de mana de chaque sorte de source (Trésor, artefact, créature, Désert, Caverne) a été dépensé pour lancer ce permanent ou ce sort (601.2h). */
  originSpentCast?: Partial<Record<ManaOrigin, number>>;
  /** Valiant : nombre de fois où ce permanent est devenu la cible d'un sort ou d'une capacité de chaque joueur, ce tour. */
  /** Jorn : la carte jouée ou lancée avec `castPermission.entersTapped` arrive engagée (posé en la jouant ou en la lançant, consommé à l'arrivée). */
  entersTappedOnce?: boolean;
  targetedThisTurn?: { turn: number; by: Record<PlayerId, number> };
  /** Plusieurs kickers distincts (702.33b, « Kicker {W} and/or {2}{B} ») : les coûts payés (« kicked with its {W} kicker »). */
  kickedWith?: string[];
  /** Type choisi en arrivant (« As ~ enters, choose a creature type »). */
  chosenType?: string;
  /** Patriarch's Bidding : les types de créature que chaque joueur a choisis pendant la résolution (« of a type chosen this way »). */
  chosenTypes?: string[];
  /** Day of the Moon : les noms de carte de créature choisis pour ce permanent (« a name chosen for this enchantment »). */
  chosenNames?: string[];
  /** Sower of Discord : les joueurs choisis en arrivant. */
  chosenPlayers?: PlayerId[];
  /** Guardian Archon : protection contre ces joueurs jusqu'à la fin de ce tour (702.16k). */
  protectionJoueursTour?: { turn: number; joueurs: PlayerId[] };
  /** Stalking Leonin : l'adversaire choisi en secret (seul le contrôleur le voit, `viewFor`) ; `secretRevealed` une fois révélé. */
  secretPlayer?: PlayerId;
  secretRevealed?: boolean;
  /** Conseil secret : les votes déjà exprimés sur ce sort ou cette capacité sont cachés aux autres joueurs (`viewFor`). */
  secretVotes?: boolean;
  /** Opposition Agent : le joueur dont la recherche de ce sort ou de cette capacité est contrôlée. */
  /** La résolution est déjà annoncée dans le journal (« … se résout »), avant un choix de carte fait pendant la résolution (608.2). */
  resolveAnnounced?: boolean;
  searchedBy?: PlayerId;
  /** Sort ou capacité sur la pile qui commence par un regard : `done` une fois les cartes rangées. */
  /** `topOnly` / `mayShuffle` : Ponder (tout remettre au-dessus dans l'ordre voulu, puis mélanger si on veut). */
  /** `surveil` : surveillance (701.25), les cartes écartées vont au cimetière ; `after` : faite à la fin de la résolution, les autres effets déjà appliqués. */
  scry?: { count: number; done?: boolean; topOnly?: boolean; mayShuffle?: boolean; surveil?: boolean; after?: boolean; /** Regard au milieu d'un texte : l'index de l'effet. */ index?: number; /** Thassa's Oracle : une carte au plus reste au-dessus, les autres vont dessous dans un ordre aléatoire. */ keepOne?: boolean };
  /**
   * Sort lancé par le moteur (et non posé à la main sur la pile) : ses cibles,
   * dans l'ordre des cibles du texte. Ses effets s'appliquent à la résolution.
   */
  targets?: Target[];
  /** Valeur de X choisie au lancement. */
  xValue?: number;
  /** Berserk : numéro du tour où ce permanent a été déclaré attaquant (« if it attacked this turn », 508.1). */
  attackedTurn?: number;
  /** Dernier tour où la créature a bloqué, et dernier où elle a été bloquée (Wiitigo). */
  bloqueTour?: number;
  bloqueeTour?: number;
  /** Port Razer : les joueurs que cette créature a attaqués ce tour (508.1b). */
  attackedPlayers?: { turn: number; ids: PlayerId[] };
  /** Dernier tour où des marqueurs ont été mis sur ce permanent (Danny Pink : « for the first time each turn »). */
  countersPutTurn?: number;
  /** Carpet of Flowers : dernier tour où une capacité de cette carte a ajouté du mana en se résolvant (« if you haven't added mana with this ability this turn »). */
  manaAddedTurn?: number;
  /** Les cartes défaussées pour lancer ce sort (« if the discarded card wasn't a land card », Nahiri's Wrath), telles qu'elles étaient en main. */
  defausseesEnCout?: MoveRecord[];
  /** Sort lancé en sacrifiant une créature pour son coût supplémentaire : ses caractéristiques juste avant (Eldritch Evolution). */
  sacrificedStats?: { power: number; toughness: number; manaValue?: number; typesCreature?: string[]; /** « If the sacrificed creature was a Human / red / legendary / suspected » (`ifSacrificed`). */ typeLine?: string; colors?: string[]; suspected?: true; /** Corpse Cobble : « sacrifice any number of creatures » : le nombre de permanents sacrifiés (les autres valeurs sont des totaux). */ count?: number };
  /** Copie d'un sort sur la pile (Hatut Zeraze, Ancestral Communion) : elle n'a pas été lancée et disparaît hors de la pile. */
  spellCopy?: boolean;
  /** Copie dont le contrôleur peut encore changer les cibles (« You may choose new targets for the copy »). */
  newTargets?: boolean;
  /** Psychic Battle : avec `retargetBy`, le nom des permanents que ce changement de cibles ne déclenche pas. */
  retargetSaufNom?: string;
  /** Mysterious Stranger : copie lancée sans cibles (707.12) : ses cibles sont choisies comme pour un sort lancé (601.2c), pas « changées ». */
  freshTargets?: boolean;
  /** Redirect, Misdirection : le joueur qui choisit les nouvelles cibles de ce sort (sinon son contrôleur). */
  retargetBy?: PlayerId;
  /** Misdirection : « change the target » : la nouvelle cible doit être différente si c'est possible (115.7a). */
  mustChange?: boolean;
  /** Khârn the Betrayer : l'adversaire choisi qui en prend le contrôle (appliqué aux actions d'état suivantes). */
  betrayedTo?: PlayerId;
  /** The Toymaker's Trap : les nombres déjà choisis en secret (« that hasn't been chosen »). */
  chosenNumbers?: number[];
  /** Sort lancé depuis l'exil (Don't Blink : « after being cast from exile »). */
  castFromExile?: boolean;
  /** Sort lancé depuis un cimetière (Sevinne's Reclamation : « If this spell was cast from a graveyard »). */
  castFromGraveyard?: boolean;
  /** Weeping Angel : ses blessures de combat sont prévenues et la créature touchée est mélangée dans la bibliothèque de son propriétaire. */
  shuffleIntoLibrary?: boolean;
  /**
   * Capacité déclenchée sur la pile (et non une carte) : elle montre l'image
   * de sa source et disparaît quand elle se résout ou quitte la pile.
   */
  ability?: StackAbility;
}

/** Mots-clés d'une source qui changent le résultat de ses blessures (120.3). */
export type MotCleDeBlessures = "Lifelink" | "Deathtouch" | "Infect" | "Wither";

/** Caractéristiques d'un permanent au moment où il a quitté le champ de bataille (608.2h, 113.7a). */
export interface LastKnown {
  /** Auspicious Starrix : le nombre de fois où elle avait muté. */
  mutations?: number;
  /** Zack Fair : les permanents attachés à lui quand il est parti. */
  attaches?: CardInstanceId[];
  /** Grothama : les blessures qu'il a reçues ce tour, par joueur qui contrôlait la source. */
  blessuresRecues?: Record<PlayerId, number>;
  moves: number;
  typeLine: string;
  colors: string[];
  counters: Record<string, number>;
  controllerId: PlayerId;
  tapped: boolean;
  attachedTo?: CardInstanceId;
  /** Ses valeurs copiables, si elles différaient de celles de la carte (copie, autre face) : « a copy of that creature » après son départ (Supplant Form, 707.2). */
  copie?: { dataId: string; faceIndex: number };
  /** Les blessures marquées sur elle (Tangled Colony : « the amount of damage dealt to it this turn »). */
  blessures?: number;
  /** Sa force et son endurance, si c'était une créature. */
  stats?: { power: number; toughness: number };
  /** Ses mots-clés qui changent le résultat de ses blessures (702.2e, 702.15c, 702.80b, 702.90d), s'il y en avait. */
  motsCles?: MotCleDeBlessures[];
  /** Ses types de créature (« * » : tous), si c'était une créature. */
  typesCreature?: string[];
}

export interface StackAbility {
  /** Capacité de loyauté (son coût comporte de la loyauté) : Verdant Command, « counter target loyalty ability of a planeswalker ». */
  loyalty?: true;
  /** Le coût a retiré des marqueurs de la source (« Remove all … counters from ~ ») : leur nombre est `xValue` (« removed this way »). */
  removedByCost?: boolean;
  /** Le coût supplémentaire facultatif de la source a été payé (`CardInstance.extraPaid`), noté au déclenchement : vrai même si elle a quitté le champ de bataille depuis (608.2h). */
  extraPaid?: true;
  /** Force et endurance de l'objet de l'événement au déclenchement (« if it has greater power than ~ », évolution), si c'est un jeton qui cesse d'exister. */
  statsAuDeclenchement?: { power: number; toughness: number };
  sourceId: CardInstanceId;
  /** 701.27f : nombre de transformations de la source quand la capacité a été mise sur la pile (`CardInstance.transforms`). */
  sourceTransforms?: number;
  sourceName: string;
  /** Texte de la capacité. */
  text: string;
  /** Index de la capacité parmi celles de la source (pour retrouver ses effets). */
  index: number;
  /** Face de la source (pour retrouver ses effets). */
  faceIndex: number;
  /** Joueur et quantité de l'événement (« that player », « that much »). */
  eventPlayerId?: PlayerId;
  /** Zurzoth : « one or more Devils you control attack one or more players, you and those players … » : les joueurs attaqués. */
  joueursAttaques?: PlayerId[];
  /** Le contrôleur de la créature de l'événement quand elle est partie (dernière information connue) : « deals 2 damage to that creature's controller » (Dingus Staff). */
  eventControllerId?: PlayerId;
  /** Carte de l'événement (« return that card »), et la zone où elle est allée. */
  eventCardId?: CardInstanceId;
  /** 608.2h : le sort de l'événement (ou la source, un sort) tel qu'il était juste avant de quitter la pile : « copy that spell » a encore lieu s'il a été contrecarré. */
  sortParti?: CardInstance;
  /** L'objet de l'événement (sacrifié) était un jeton : « If that creature was a token » (Prowling Geistcatcher). */
  eventWasToken?: boolean;
  /** Déplacements (`moves`) de la carte de l'événement quand la capacité s'est déclenchée : un autre nombre à la résolution = un nouvel objet (400.7), on lit alors sa dernière information connue (608.2h ; Andúril : « If that creature is legendary »). */
  eventCardMoves?: number;
  /** Données de la carte de l'événement (Ashling copie l'Élémental sacrifié). */
  eventDataId?: string;
  /** Force et endurance de la créature sacrifiée pour le coût, telles qu'elles étaient (Greater Good). */
  sacrificedStats?: { power: number; toughness: number; manaValue?: number; typesCreature?: string[]; /** « If the sacrificed creature was a Human / red / legendary / suspected » (`ifSacrificed`). */ typeLine?: string; colors?: string[]; suspected?: true; /** Corpse Cobble : « sacrifice any number of creatures » : le nombre de permanents sacrifiés (les autres valeurs sont des totaux). */ count?: number };
  /** Wonderscape Sage : le terrain sacrifié ou renvoyé pour le coût avait un type de terrain non de base (dernière information connue, 608.2h). */
  sacrificedNonbasicLandType?: boolean;
  /** Coin of Fate : les cartes exilées du cimetière pour le coût (« the exiled cards »). */
  costExiledIds?: CardInstanceId[];
  /** Les objets donnés pour payer le coût, tels qu'ils étaient juste avant (608.2h) : « the discarded card », « the card exiled this way », « each creature tapped this way ». */
  coutCartes?: CarteDuCout[];
  /** Source sacrifiée pour le coût : ses marqueurs et sa force / endurance juste avant (dernière information connue, 608.2h : Time Bomb, Ghitu Fire-Eater). */
  /** Emissary of Grudges, Stalking Leonin : le joueur choisi en secret, révélé pour payer le coût. */
  joueurRevele?: PlayerId;
  sourceCounters?: Record<string, number>;
  sourceStats?: { power: number; toughness: number };
  /** Numéro d'objet (`CardInstance.moves`) de la source sur le champ de bataille quand la capacité est née : si elle part ensuite, sa dernière information connue sert (608.2h, 113.7a). Absent : capacité née hors du champ de bataille (cimetière, main…). */
  sourceMoves?: number;
  /** Créatures engagées pour piloter ce Véhicule (« Crew N »). */
  crewIds?: CardInstanceId[];
  /** Ninjutsu : ce qu'attaquait la créature renvoyée (joueur, et planeswalker ou bataille). */
  attackAs?: { player: PlayerId; target?: CardInstanceId };
  /** Station : la force de la créature engagée en payant le coût (dernière information connue). */
  stationPower?: number;
  /** Station (702.184a) : la créature engagée ; sa force est lue à la résolution (sa dernière force connue, `stationPower`, si elle a quitté le champ de bataille). */
  stationCreatureId?: CardInstanceId;
  eventFaceIndex?: number;
  eventZone?: Zone;
  /** « Whenever ~ blocks a creature » (509.3b) : l'attaquant bloqué de ce déclenchement (la créature peut en bloquer plusieurs). */
  eventBlockedId?: CardInstanceId;
  /** Mechtitan : la source liée au jeton qui part (cartes exilées avec elle). */
  exileLink?: CardInstanceId;
  /** Capacité donnée à la source (« that creature gains "When this creature dies, …" ») : son texte. */
  grantedText?: string;
  /** Blazing Torch : l'objet qui donne cette capacité à sa source, et dont parle l'effet (201.5a, `donneur.ts`) : tel qu'il était à l'activation. */
  /** Shuriken : parmi les types que son texte demande, ceux qu'avait la créature dont l'objet a été détaché pour payer. */
  detacheDe?: string[];
  donneur?: { id: CardInstanceId; moves: number; nom: string; dataId: string; faceIndex: number };
  eventAmount?: number;
  /** Farideh : tous les résultats des dés de l'événement (« If any of those results was 10 or higher »). */
  eventDes?: number[];
  /** « Whenever players finish voting » : ce pour quoi chacun a voté. */
  voteBy?: Record<PlayerId, string[]>;
  /** Mr. House : mana produit par des Trésors pour payer cette activation (« for each mana from Treasures spent »). */
  treasureMana?: number;
  /** Le mana dépensé pour activer cette capacité, par sorte de source (« if mana from a Treasure was spent to activate this ability »). */
  originSpent?: Partial<Record<ManaOrigin, number>>;
  /** Les marqueurs de la créature morte (dernière information connue, 603.10a) : Modular, « put its +1/+1 counters on … ». */
  eventCounters?: Record<string, number>;
  /** Réponses aux conditions `Effect.ifEtait` sur l'objet de l'événement parti (dernière information connue), par filtre en JSON. */
  eventEtait?: Record<string, boolean>;
  /** Hateful Eidolon : les contrôleurs des Auras attachées à la créature morte de l'événement (dernière information connue). */
  eventAuraControllers?: PlayerId[];
  /** Cass, Hand of Vengeance : les objets attachés à la créature morte de l'événement (dernière information connue). */
  eventAttachedIds?: CardInstanceId[];
  /** Vesuvan Duplimancy : la seule cible du sort de l'événement (« a spell that targets only a single creature …, that creature »). */
  eventCibleId?: CardInstanceId;
  /** Blade of Shared Souls : « becomes attached to a creature … that creature ». */
  eventHostId?: CardInstanceId;
  /** Infinite Reflection : « enters attached to a creature … that creature » : la créature d'alors (`eventCardId`), à copier telle qu'elle était si elle est partie (608.2h). */
  eventHote?: { moves: number; copie: { dataId: string; faceIndex: number } };
  /** Force et endurance de la créature morte (dernière information connue, 608.2h) : « equal to its power ». */
  eventStats?: { power: number; toughness: number; typesCreature?: string[] };
  /** Dead Man's Chest : le propriétaire du permanent parti, si ce n'était pas son contrôleur. */
  eventOwnerId?: PlayerId;
  /** C.A.M.P. : les couleurs du mana que ce terrain vient de produire. */
  eventCouleurs?: string[];
  /** Le contrôleur doit encore choisir les cibles. */
  needsTargets?: boolean;
  /** Nombre de cibles déjà fixé (« X target creatures »), par rang de spécification, tant que le contrôleur les choisit. */
  nombresDeCibles?: Record<number, number>;
  /** Le journal annoncera la capacité avec sa cible quand le joueur la choisit (déclencheur à cibles à choisir). */
  announceOnTargets?: boolean;
  /** Bladegriff Prototype : le joueur qui choisit les cibles de la capacité (le joueur de l'événement) quand ce n'est pas son contrôleur. */
  targetChooser?: PlayerId;
  /** Capacité réflexe (603.12) : ses effets, créés par l'effet « When you do » d'une autre capacité. */
  reflexive?: SpellEffects;
  /** Capacité réflexe (603.12) : ce que la résolution qui l'a créée a fait (« cards discarded this way », « the result », « the amassed Army »). */
  reprise?: { moves: MoveRecord[]; dieRoll?: number; amassed?: CardInstanceId; /** L'Armée amassée telle qu'elle était en quittant le champ de bataille (608.2h). */ armee?: MoveRecord["info"] };
  /** Dream Eater : « When you do, you may return target… » : la capacité réflexe est facultative (oui ou non à la résolution, comme un déclencheur « you may »). */
  reflexiveOptional?: boolean;
  /** « Do this only once each turn » : cette capacité a déjà pris l'unique fois du tour (elle reprend après un choix fait à la résolution). */
  onceClaimed?: boolean;
  /** Capacité activée (et non déclenchée) : `index` désigne alors une capacité activée de la source. */
  activated?: boolean;
  /** Capacité facultative (« you may ») : le contrôleur doit dire oui ou non avant qu'elle se résolve. */
  awaitingDecision?: boolean;
  /** Deathmist Raptor : le joueur a choisi de revenir face cachée. */
  faceDown?: boolean;
  /** Qui doit répondre, si ce n'est pas le contrôleur (« unless that player pays {1} »). */
  decider?: PlayerId;
  /** Le payeur a payé pour empêcher l'effet (`false` : il a refusé). */
  unlessPaid?: boolean;
  /** Entretien cumulatif : le marqueur d'âge est posé. */
  aged?: boolean;
  /** Réponse du contrôleur à une capacité facultative. */
  accepted?: boolean;
  /** Permanent choisi à la résolution (le sacrifice d'Exploit…). */
  choice?: CardInstanceId;
  /** « One or more creatures … deal combat damage » : les créatures de l'événement groupé. */
  batch?: CardInstanceId[];
  /** Couleur choisie pour « Add one mana of any color ». */
  color?: ManaType;
}

/** Une étape ou phase entière qu'un effet peut faire sauter (500.11) ; l'étape de dégagement a son propre compteur (`skipUntapSteps`). */
export type PhaseSautable = "upkeep" | "draw" | "combat" | /** Fatespinner : chaque phase principale. */ "main";

/** `tour` absent : la prochaine, quel que soit le tour ; un numéro : la prochaine de ce tour (« this turn ») ; `prochain` : toutes celles du prochain tour du joueur. */
export interface SautPhase {
  quoi: PhaseSautable;
  tour?: number | "prochain";
  /** False Peace : toutes celles du tour `tour`, pas une seule. */
  toutes?: true;
}

export interface PlayerState {
  /** Plots That Span Centuries : nombre de fois où « the next time you would set a scheme in motion, set three … instead » attend encore (614.1a). */
  tripleSchemes?: number;
  /** Numéro du dernier tour terminé de ce joueur (I Bask in Your Silent Awe : « since your last turn ended »). */
  lastTurnEnded?: number;
  /** Avenge, Weathered Sentinels : les joueurs que celui-ci a attaqués pendant son dernier tour fini. */
  attaquesDernierTour?: PlayerId[];
  /** Territorial Hellkite : les deux dernières phases de combat de ce joueur (en cours, précédente). */
  sesCombats?: { turn: number; combat: number }[];
  /** Starting Town : combien de tours ce joueur a commencés dans la partie, tours supplémentaires compris (absent pendant son premier tour). */
  turnsBegun?: number;
  id: PlayerId;
  name: string;
  /** Dos de carte choisi par ce joueur (`sleeve.ts`), vu de tous ; affichage seulement. */
  sleeve?: string;
  life: number;
  poison: number;
  /** Bénédiction de la cité (702.131, « ascend ») : acquise pour le reste de la partie. */
  citysBlessing?: boolean;
  /** Storied (Le Hobbit) : « you have an enduring story », acquise pour le reste de la partie. */
  enduringStory?: boolean;
  /** L'Anneau (701.54) : nombre de tentations (ses capacités jusqu'au niveau 4) et le porteur de l'Anneau choisi. */
  ring?: { tempted: number; bearer?: CardInstanceId };
  /** Gollum, Obsessed Stalker : les noms des créatures qui ont infligé des blessures de combat à ce joueur pendant la partie. */
  blesseParNoms?: string[];
  /** Donjon en cours (309) : la carte de donjon (dans la zone de commandement, hors des zones affichées) et la salle du marqueur. */
  dungeon?: { cardId: CardInstanceId; name: string; room: string };
  /** Donjons terminés (309.7), par nom. */
  completedDungeons?: string[];
  /** Blessures reçues de chaque commandant adverse (clé : instanceId du commandant). */
  commanderDamage: Record<CardInstanceId, number>;
  /** Autres marqueurs de joueur (énergie, expérience…). */
  counters: Record<string, number>;
  /** Marqueurs d'énergie payés ou perdus pendant ce tour (Blaster Hulk, Izzet Generatorium). */
  energySpent?: { turn: number; amount: number };
  /** Capacités de loyauté activées ce tour (The Chain Veil). */
  loyaltyActivated?: { turn: number; count: number };
  zones: Record<PlayerZone, CardInstanceId[]>;
  /** Nombre de fois où chaque commandant a été lancé depuis la zone de commandement. */
  commanderCasts: Record<CardInstanceId, number>;
  /** Mulligans pris pendant la mise en place. */
  mulligans: number;
  /** Raison de la défaite décidée par le moteur (points de vie, poison…) ; le joueur est alors hors jeu. */
  lostReason?: string;
  /** A tenté de piocher dans une bibliothèque vide (il perd à la prochaine vérification). */
  drewFromEmpty?: boolean;
  /** Le dernier tour où un ou plusieurs jetons ont été créés sous le contrôle de ce joueur (« the first time you would create … each turn »). */
  jetonsAuTour?: number;
  /**
   * Cartes que le joueur doit encore mettre au-dessous de sa bibliothèque
   * après ses mulligans (règle 103.5) : la partie n'avance pas avant.
   */
  mulliganBottom: number;
  /**
   * Main de départ : `false` tant que le joueur n'a pas décidé de la garder.
   * Le tour 1 ne commence que quand tous l'ont gardée. Absent (anciennes
   * parties) : la main est gardée.
   */
  handKept?: boolean;
  /** Points de vie perdus ce tour (Wound Reflection). */
  lifeLost?: { turn: number; amount: number };
  /** Rôder (702.76) : types de créature des sources de ce joueur qui ont infligé des blessures de combat à un joueur ce tour (« * » : changelin). */
  combatDamageTypes?: { turn: number; types: string[]; /** Course libre (702.173a) : l'une d'elles était un Assassin ou un commandant. */ freerunning?: boolean };
  /** Avengers Assemble! : types de créature des créatures de ce joueur qui ont attaqué / sont arrivées sous son contrôle ce tour (« * » : changelin). */
  /** Les types de chaque créature déclarée attaquante ce tour (« * » : changelin) : « three or more Merfolk ». */
  attaquantsTypes?: { turn: number; listes: string[][] };
  turnSeen?: { turn: number; attacked: string[]; entered: string[] };
  /** Aide (assist, 702.132) : un autre joueur accepte de payer jusqu'à `amount` mana générique d'un sort avec l'aide. */
  assistOffer?: { from: PlayerId; amount: number; turn: number };
  /** Vitesse (702.179) : de 1 à 4 une fois démarrée (« Start your engines! ») ; `speedUpTurn` : le tour où elle a augmenté. */
  speed?: number;
  speedUpTurn?: number;
  /** Miracle (702.94a) : la première carte piochée ce tour, qu'il peut encore révéler (vue seulement par lui). */
  miracleOffer?: { cardId: CardInstanceId; turn: number };
  /** Le tour où ce joueur a reçu des blessures pour la dernière fois (soif de sang). */
  damagedTurn?: number;
  /** Dernier tour où ce joueur a reçu des blessures de combat (Marchesa, Resolute Monarch). */
  combatSubiTour?: number;
  /** Total des blessures reçues pendant ce tour (Spinerock Knoll : « an opponent was dealt 7 or more damage this turn »). */
  damageTakenThisTurn?: { turn: number; total: number; /** Dont les blessures de combat. */ combat?: number };
  /** Temple of Power : blessures non liées au combat infligées ce tour par les sources de chaque couleur que contrôlait ce joueur (« red sources you controlled dealt 4 or more noncombat damage this turn »). */
  noncombatDamageByColor?: { turn: number; byColor: Record<string, number> };
  /** Admiral Beckett Brass : les sources qui lui ont infligé des blessures de combat ce tour, chacune une fois, avec ses types de créature à ce moment-là (« * » : changelin). */
  combatDamagedBy?: { turn: number; sources: { id: CardInstanceId; subtypes: string[]; /** La source était légendaire en infligeant ces blessures. */ legendaire?: true }[] };
  /** Cartes piochées ce tour (Gixian Puppeteer). */
  drawsThisTurn?: { turn: number; count: number };
  /** The Pieces Are Coming Together : réductions de coût de ce joueur jusqu'à la fin du tour (`costReductionTurn`). */
  costReductionsTurn?: { turn: number; list: import("./effects-types-effets-3.js").TurnCostReduction[] };
  /** Les deux derniers tours où le joueur a pioché (Mine Is the Only Truth : « you drew a card last turn »). */
  drawTurns?: number[];
  /** Cartes (pas les jetons) mises dans son cimetière ce tour, de n'importe où (I Know All, I See All). */
  cardsToGraveyardThisTurn?: { turn: number; count: number };
  /** Terrains arrivés sous son contrôle ce tour (Smuggler's Share). */
  /** Nombre de dés lancés ce tour (« your third die each turn »). */
  desDuTour?: { turn: number; n: number };
  /** Bamboozling Beeble : « The next time target player would roll one or more dice this turn, instead they roll that many dice plus one and you choose one … to ignore » (`par`). */
  desEnPlus?: { turn: number; par: PlayerId; sourceName: string }[];
  /** Yusri, Fortune's Flame : les sorts de sa main se lancent sans payer leur coût de mana pendant ce tour. */
  mainGratuite?: { turn: number; sourceId: CardInstanceId };
  /** Pile ou face : ce joueur a déjà tiré ce tour (Edgar, King of Figaro : « the first time you flip one or more coins each turn »). */
  piecesDuTour?: { turn: number; /** Ce tirage-là était gagné d'avance (toutes ses pièces le sont). */ gagnees: boolean };
  landsEnteredThisTurn?: { turn: number; count: number };
  /** Créatures arrivées sous son contrôle ce tour (Diamond City). */
  creaturesEnteredThisTurn?: { turn: number; count: number };
  /** « Descended » (700.11) : cartes de permanent mises dans son cimetière, d'où que ce soit, ce tour (Enterprising Scallywag). */
  descendedThisTurn?: { turn: number; count: number };
  /** Raphael, Fiendish Savior : cartes de créature (pas des jetons) mises dans le cimetière de ce joueur ce tour-ci, d'où que ce soit. */
  creatureCardsToGraveyardThisTurn?: { turn: number; count: number };
  /** Cartes piochées pendant l'étape de pioche de ce tour (Orcish Bowmasters). */
  drawStepDraws?: { turn: number; count: number };
  /** Reed Richards : remplacements « the first time you would draw a card each turn » déjà appliqués ce tour (identifiants). */
  drawReplacedOnce?: { turn: number; ids: string[] };
  /** Les cartes piochées ce tour, dans l'ordre (Sylvan Library : « cards in your hand drawn this turn »). */
  drawnThisTurn?: { turn: number; ids: CardInstanceId[] };
  /** Cartes mises dans son cimetière de n'importe où ce tour (Fraying Sanity). */
  toGraveyardThisTurn?: { turn: number; count: number };
  /** Surveillances faites ce tour (Whispering Snitch : « for the first time each turn »). */
  surveilsThisTurn?: { turn: number; count: number };
  /** Points de vie gagnés ce tour (Sanguine Indulgence : « if you've gained 3 or more life this turn »). */
  lifeGainedThisTurn?: { turn: number; amount: number };
  /** Ce que ce joueur a fait ce tour (décomptes « this turn », `CountSpec` « turnCount ») : cartes défaussées, permanents sacrifiés et leurs types de carte, créatures non-jetons arrivées sous son contrôle. */
  /** Yidaro : les cartes recyclées pendant la partie, par nom. */
  recyclees?: Record<string, number>;
  turnCounts?: { turn: number; discarded?: number; sacrificed?: number; sacrificedTypes?: string[]; nontokenCreaturesEntered?: number; /** Cartes mises dans son cimetière depuis la main ou la bibliothèque. */ handOrLibraryToGraveyard?: number };
  /** Dernier tour où ce joueur a déclaré des attaquants (« if you attacked this turn », Raid). */
  attackedTurn?: number;
  /** Rose, Cutthroat Raider : les joueurs attaqués ce tour (« for each opponent you attacked »). */
  attackedPlayersTurn?: { turn: number; ids: PlayerId[]; /** Windbrisk Heights : créatures déclarées attaquantes ce tour. */ creatures?: number; /** Neyali, Neriv : au moins un jeton, un commandant déclaré attaquant ce tour. */ token?: boolean; commander?: boolean; /** Desert Were-Worm : la plus grande force totale d'une déclaration de ce tour. */ forceMax?: number };
  /** Nombre de gains et de pertes de vie de ce joueur ce tour (« for the first time each turn » : Vanguard Seraph). */
  lifeEvents?: { turn: number; gains: number; losses: number };
  /** Mana dépensé ce tour pour lancer des sorts (dépenser N, 700.14). */
  manaSpentCasting?: { turn: number; amount: number };
  /** Sorts lancés ce tour (Moderation…). */
  spellsCast?: { turn: number; count: number };
  /** Dernier tour pendant lequel un permanent de ce joueur a quitté le champ de bataille (révolte, règle 207.2). */
  leftBattlefieldTurn?: number;
  /** Types des permanents dont ce joueur a activé une capacité ce tour (« the first activated ability of an artifact you activate each turn », Tezzeret). */
  activatedTypes?: { turn: number; types: string[] };
  /** Capacités d'équipement activées par ce joueur ce tour (« the first equip ability you activate each turn », Bruenor Battlehammer, Forge Anew). */
  equipActivations?: { turn: number; count: number };
  /** Veil of Summer : « Spells you control can't be countered this turn » (numéro du tour). */
  uncounterableTurn?: number;
  /** Forgotten Cellar, Yawgmoth's Will : « you may [play lands and] cast spells from your graveyard this turn » (numéro du tour, terrains compris ou non). */
  graveyardCastTurn?: { turn: number; lands: boolean; sourceName: string };
  /** Chainer : « you may cast a creature spell from your graveyard this turn » : une entrée par capacité résolue, retirée quand un sort est lancé ainsi. */
  sortsDuCimetiere?: { turn: number; types: string[]; sourceName: string }[];
  /** Paradigme : les noms de sorts dont ce joueur a déjà mis la capacité en place (« After you first resolve a spell with this name »). */
  paradigms?: string[];
  /** Veil of Summer : le joueur a la défense talismanique contre ces couleurs (lettres) jusqu'à la fin de ce tour. */
  hexproofFrom?: { turn: number; colors: string[] };
  /** Faith's Shield : le joueur a la protection contre ces couleurs (lettres) jusqu'à la fin de ce tour (702.16e : pas ciblé, pas blessé par une source de cette couleur). */
  protectionFrom?: { turn: number; colors: string[] };
  /** Conduit of Worlds : plus aucun sort ne peut être lancé pendant ce tour. */
  noMoreSpellsTurn?: number;
  /** Gwenom : « until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library » : le tour de l'effet ; `lifeForMv` : « pay life equal to its mana value rather than pay its mana cost ». */
  playTopTurn?: { turn: number; lifeForMv: boolean };
  /** Everybody Lives! : jusqu'à la fin de ce tour (numéro du tour), le joueur a la défense talismanique, ne peut pas perdre de PV, ne peut pas perdre ni gagner la partie. */
  hexproofTurn?: number;
  /** Flare of Fortitude : « until end of turn, your life total can't change » (numéro du tour). */
  lifeLockTurn?: number;
  cantLoseLifeTurn?: number;
  cantLoseGameTurn?: number;
  cantWinGameTurn?: number;
  /** Sorts lancés ce tour, dans l'ordre (« your first noncreature spell each turn », Esper Sentinel). */
  castHistory?: { turn: number; spells: CastRecord[] };
  /** TARDIS : « the next spell you cast this turn has cascade » : numéro du tour ; le prochain sort lancé ce tour reçoit le mot-clé. */
  nextSpellCascade?: number;
  /** Yidris : le tour où les sorts lancés de sa main ont la cascade. */
  cascadeDeLaMain?: number;
  /** Leonin Arbiter : les permanents dont ce joueur ignore l'interdiction de chercher, ce tour. */
  ignoreInterditRecherche?: { turn: number; sources: CardInstanceId[] };
  /** Marshland Bloodcaster : « Rather than pay the mana cost of the next spell you cast this turn, you may pay life equal to that spell's mana value » (tour et source de la permission). */
  prochainSortEnPv?: { turn: number; sourceId: CardInstanceId };
  /** World War Hulk : « The next red or green creature spell you cast this turn can be cast without paying its mana cost » (118.9) : le prochain sort de ces couleurs et de ce type. */
  prochainSortGratuit?: { turn: number; sourceId: CardInstanceId; colors: string[]; type: string };
  /** Les sagas sur lesquelles ce joueur a mis un marqueur de savoir ce tour (Summon: Brynhildr). */
  savoirMis?: { turn: number; ids: CardInstanceId[] };
  /** Urza Assembles the Titans : « You may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once » : ce tour (606.3). */
  loyauteDoubleTour?: number;
  /** Capacités à mot-clé activées ce tour (Gavi : la première carte recyclée ; Advancing the Spirit : la première power-up). */
  activationsMotCle?: { turn: number; cycling: number; powerUp: number };
  /** Guardian Archon : protection contre ces joueurs jusqu'à la fin de ce tour (702.16k). */
  protectionJoueursTour?: { turn: number; joueurs: PlayerId[] };
  /** Professor Hojo : le dernier tour où ce joueur a activé une capacité qui ciblait une créature qu'il contrôle. */
  activationSurMaCreature?: number;
  /** Archway of Innovation, Mistrise Village : « the next spell you cast this turn has improvise / can't be countered » : mots-clés donnés au prochain sort lancé ce tour (`spellGrants`). */
  nextSpellGrants?: { turn: number; grants: string[] };
  /** Storm, Force of Nature : ce que gagne le prochain sort de l'un de ces types lancé ce tour (un seul par entrée). */
  prochainSortGagne?: { turn: number; types: string[]; notTypes?: string[]; grant: string }[];
  /** Domri, Anarch of Bolas : « Creature spells you cast this turn can't be countered » ; `prochain` : Insist, « The next creature spell you cast this turn … » ; `par` : Autumn's Veil, « … by blue or black spells ». */
  sortsIncontrables?: { turn: number; classes: SpellClass[]; prochain?: true; par?: string[] }[];
  /** « You may cast spells this turn as though they had flash », « The next creature spell you cast this turn can be cast as though it had flash » : dons valables ce tour (`classes` vide = tous les sorts). */
  flashGrants?: { turn: number; classes: SpellClass[]; next: boolean }[];
  /** Noms des sorts lancés pendant la partie (Approach of the Second Sun). */
  castNames?: string[];
  /**
   * Effets « until your next turn » sur le joueur (Teferi's Protection) : ils prennent fin
   * au début de son prochain tour. `lifeCantChange` : ses points de vie ne changent pas ;
   * `protection` : protection contre tout (ni ciblé, ni blessé) ; `protectionFromOpponents` : protection contre chaque adversaire.
   */
  untilNextTurn?: { hexproof?: boolean; /** Eon Frolicker : protection contre un joueur, pour ce joueur et ses planeswalkers d'alors (611.2c). */ protectionDe?: { joueur: PlayerId; planeswalkers: CardInstanceId[] }[]; lifeCantChange?: boolean; protection?: boolean; protectionFromOpponents?: boolean; noMaxHandSize?: boolean; /** Cone of Cold : les créatures des adversaires de ce joueur arrivent engagées jusqu'à son prochain tour. */ opponentsCreaturesEnterTapped?: boolean };
  /** « You have no maximum hand size for the rest of the game » (Praetor's Counsel, Wisdom of Ages, Sea Gate Restoration). */
  noMaxHandSizeGame?: boolean;
  /** The Great Synthesis : pas de taille de main maximale « for as long as you control ~ » : les permanents en question. */
  noMaxHandSizeWhile?: CardInstanceId[];
  /** Terrains joués ce tour (un seul par tour, règle 305.2). */
  landsPlayed: number;
  /** Terrains supplémentaires accordés pour un tour (Explore). */
  extraLands?: { turn: number; count: number };
  /** Réserve de mana ; elle se vide à la fin de chaque étape (règle 500.4). */
  manaPool: ManaPool;
  /** Parmi `manaPool`, le mana produit par une source neige (107.4h) : par couleur (jamais plus que la réserve). */
  snowMana?: ManaPool;
  /** Parmi `manaPool`, le mana produit par une source d'une sorte donnée (Trésor, artefact, créature, Désert, Caverne) : par couleur, jamais plus que la réserve (« mana from a Treasure was spent »). */
  originMana?: Partial<Record<ManaOrigin, ManaPool>>;
  /** Mana gardé jusqu'à la fin du tour malgré les changements d'étape (Colossal Plow) : plafond par couleur. */
  manaPersist?: { turn: number; mana: ManaPool };
  /** Mana gardé jusqu'à la fin du combat (Firebending, 702.…) : plafond par couleur, perdu en quittant les étapes de combat. */
  manaCombat?: { turn: number; mana: ManaPool };
  /** Mana qui ne sert qu'à certains sorts (Primal Beyond : les Élémentaux ; Vibranium : les artefacts) ; vidé avec la réserve. */
  restrictedMana?: { mana: ManaType; subtype: string; abilities: boolean; anyAbility?: boolean; xCost?: boolean; /** Ashling, Rimebound : sorts de valeur de mana au moins égale. */ minMv?: number; /** Karn, Legacy Reforged : « you don't lose this mana as steps and phases end » : numéro du tour jusqu'auquel il reste. */ persistTurn?: number ; /** Restriction lue par `lireRegleMana` (106.6). */ regle?: RegleMana }[];
  /** Opal Palace, Study Hall : mana de la réserve qui porte un effet s'il sert à lancer le commandant (une entrée par mana). */
  /** Channel : jusqu'à la fin de ce tour, le joueur peut payer 1 PV pour ajouter {C} (le numéro du tour). */
  lifeForMana?: number;
  manaRiders?: { mana: ManaType; rider: "commanderCounters" | "commanderScry" | "creatureHaste" | "creatureCounter" | /** Sunken Palace : copier le sort ou la capacité payée. */ "copier"; sourceId: CardInstanceId; sourceName: string }[];
  /** Arrêts pour répondre pendant le tour des autres (toutes les étapes clés par défaut). */
  priorityStops?: PriorityStops;
  /** Un bot : le mana de sa réserve se dépense selon la proposition automatique, sans question (`choix-mana.ts`). */
  autoMana?: true;
  /** Passage automatique demandé par le joueur (touches 2, 6, 0) ; réglage privé, seule sa vue le reçoit. */
  autoPass?: AutoPass;
  hasConceded: boolean;
  /** Brine Elemental : « each opponent skips their next untap step » : nombre d'étapes de dégagement à passer (500.11). */
  skipUntapSteps?: number;
  /** Fatigue, Stonehorn Dignitary, False Peace : étapes et phases que ce joueur sautera (500.11, 614.10) ; voir `sauts.ts`. */
  sautsPhase?: SautPhase[];
  /** Lethal Vapors : « You skip your next turn » (614.10) : nombre de prochains tours que ce joueur ne jouera pas. */
  skipTurns?: number;
  /** Damping Engine : le joueur a sacrifié un permanent pour ignorer cet effet jusqu'à la fin de ce tour (numéro du tour). */
  ignoresMostPermanentsTurn?: number;
}

/**
 * Une prévention de blessures jusqu'à la fin du tour (615), créée par un sort ou une capacité : « Prevent all combat damage that would be
 * dealt this turn », « … to you this turn », « … by non-Elf creatures ». Toutes les conditions données doivent tenir ; les destinataires
 * (`toPlayers`, `planeswalkersOf`) sont alternatifs. Une prévention statique d'un permanent est lue directement sur ce permanent.
 */
export interface DamagePrevention {
  sourceName: string;
  controllerId: PlayerId;
  /** Seulement les blessures de combat. */
  combat?: boolean;
  /** Seulement les blessures qui ne sont pas de combat (« Prevent all noncombat damage… »). */
  noncombat?: boolean;
  /** « Prevent the next N damage » : il reste ce nombre de blessures à prévenir (la prévention s'épuise ensuite). */
  remaining?: number;
  /**
   * Les destinataires : les blessures subies par ces joueurs, par les planeswalkers que contrôle `planeswalkersOf`, par tous les joueurs,
   * par les créatures qui correspondent au filtre (évalué au moment des blessures, relativement à `controllerId`), ou par ces cartes précises
   * (la cible, la source). Plusieurs clauses : une seule suffit. Aucune : toutes les blessures.
   */
  toPlayers?: PlayerId[];
  planeswalkersOf?: PlayerId;
  toAllPlayers?: boolean;
  toCreatures?: PermanentFilter;
  toCardIds?: string[];
  /** Les blessures infligées par des créatures : sauf d'un sous-type (« non-Spider »), seulement celles des adversaires de ce joueur, ou qui correspondent à un filtre (« nongreen creatures »). */
  byCreatures?: { notType?: string; opponentsOf?: PlayerId; filter?: PermanentFilter; /** Encircling Fissure : contrôlées par ce joueur au moment des blessures. */ controlledBy?: PlayerId; /** Sauf ces permanents (la cible de Terrifying Presence, la source de Haze Frog). */ exceptIds?: string[]; /** Sauf les créatures de ce filtre (Inspire Awe). */ exceptFilter?: PermanentFilter };
  /** « colorless sources », « non-Human sources » : la source (permanent, sort, capacité) au moment des blessures. */
  bySources?: { colorless?: boolean; notType?: string };
  /** Les blessures infligées par ces permanents précis (« target attacking creature would deal »). */
  byCardIds?: string[];
  /** Hallow, Dromoka's Command : les blessures infligées par ces sorts ; un sort de permanent, même une fois arrivé (400.7b). */
  bySpellIds?: string[];
  /** Comeuppance : seulement les sources que ce joueur ne contrôle pas. */
  notControlledBy?: PlayerId;
  /** Surge of Salvation (« black and/or red sources »), Prismatic Strands (« of the color of your choice », choisie à la résolution) : seulement les sources d'au moins une de ces couleurs, au moment des blessures. */
  bySourceColors?: string[];
  /** 609.7 : la source choisie à la résolution (permanent ou sort), dont les propriétés sont revérifiées au moment des blessures (615.9). */
  byChosen?: { ids: string[]; colors?: string[]; types?: string[]; creatureType?: string; filter?: PermanentFilter };
  /** Prévention partielle : la moitié arrondie à l'inférieur (Dark Sphere), ou tout sauf N (Forcefield). */
  part?: PreventPart;
  /** « this combat » : prend fin avec la phase de combat. */
  untilEndOfCombat?: boolean;
  /** 615.8 : seulement la prochaine fois ; `used` une fois des blessures prévenues (609.7b : une prévention qui ne prévient rien n'est pas consommée). */
  once?: boolean;
  used?: boolean;
  /** 615.8 : l'événement de blessures qui l'a consommée (`GameState.damageEvent`) : elle vaut pour tout cet événement (piétinement, plusieurs destinataires en même temps). */
  usedIn?: number;
  /** 615.5 : la suite de la prévention (« If damage is prevented this way, ~ deals that much damage to any target »), avec l'objet qui l'a créée, ses cibles et leur légalité à la résolution. */
  followUp?: PreventionFollowUp;
  /** « Until your next turn » (Dovin, Hand of Control) : survit au nettoyage et prend fin au début du prochain tour de ce joueur (611.2a ; 800.4m s'il a quitté la partie). */
  untilTurnOf?: PlayerId;
  /** Old Fat Spider Can't See Me : « for as long as ~ remains on the battlefield » : tant que chacun de ces objets (la source, la créature) est le même permanent (400.7, 611.2b). */
  tantQueReste?: { id: CardInstanceId; moves: number }[];
}

/**
 * 614.9 : une redirection de blessures en cours (jusqu'à la fin du tour, ou calculée depuis une statique au moment des blessures).
 * Destinataires (une seule clause suffit) : ces joueurs, les adversaires de `toOpponentsOf`, ces cartes, les permanents ou créatures de `permanentsOf`.
 * Source (toutes les clauses) : ces cartes, la source choisie (609.7), un permanent du filtre, un sort de ces types.
 */
export interface DamageRedirect {
  /** Identité d'une redirection statique recalculée (614.5 : une seule application par événement). */
  key?: string;
  sourceName: string;
  controllerId: PlayerId;
  combat?: boolean;
  toPlayers?: PlayerId[];
  toOpponentsOf?: PlayerId;
  toCardIds?: string[];
  permanentsOf?: PlayerId;
  creaturesOf?: PlayerId;
  byCardIds?: string[];
  byChosen?: { ids: string[]; colors?: string[]; types?: string[]; creatureType?: string };
  byFilter?: PermanentFilter;
  bySpellTypes?: string[];
  /** Harsh Judgment : la source doit avoir cette couleur. */
  byColor?: string;
  /** 615.7 (même fonctionnement) : il reste ce nombre de blessures à rediriger. */
  remaining?: number;
  /** 615.8 (même fonctionnement) : la prochaine fois seulement ; `used` une fois appliquée. */
  once?: boolean;
  used?: boolean;
  /** Ascent of the Worthy : « until your next turn » : jusqu'au début du prochain tour de ce joueur (611.2b), au lieu de la fin du tour. */
  jusquAuTourDe?: PlayerId;
  /** La destination : une carte, un joueur, le contrôleur de la source, celui du destinataire initial, ou la source elle-même. */
  dest: { card?: CardInstanceId; player?: PlayerId; sourceController?: true; victimController?: true; source?: true };
}

interface PreventionFollowUp {
  source: CardInstance;
  effects: Effect[];
  targets: Target[];
  legal: boolean[];
  /** Seulement si la source des blessures prévenues a ces propriétés (« If damage from a red source is prevented this way »). */
  from?: { colors?: string[]; types?: string[] };
}

export interface LogEntry {
  seq: number;
  actorId: PlayerId | null;
  /** Texte en français, déjà expurgé des informations cachées. */
  message: string;
  /** Annonce de la fin de la partie (104.1) : plus rien n'est écrit après (retours d'exil, déclencheurs, étapes). */
  final?: true;
  /**
   * Cibles choisies d'office par le moteur (une seule cible légale) pour une capacité déclenchée :
   * l'interface les montre quelques instants (flèche de la source vers les cibles), même si la capacité
   * se résout aussitôt et ne reste jamais sur la pile à l'écran. Ce sont des cibles publiques (celles de la pile).
   */
  aim?: { sourceId: string; targets: Target[] };
}

export type GameModeType = "freeForAll" | "duel" | "teams" | "twoHeadedGiant" | "star" | "archenemy" | "supervillainRumble";

export interface GameSettings {
  mode: GameModeType;
  startingLife: number;
  /** Points de vie de départ de l'archenemy (mode Archenemy). */
  archenemyLife: number;
  /** Blessures de commandant mortelles. */
  commanderDamageLimit: number;
  poisonLimit: number;
  /** Le premier mulligan est gratuit en Commander multijoueur. */
  freeFirstMulligan: boolean;
  /** Les coéquipiers partagent points de vie, poison et blessures de commandant (Géant à deux têtes). */
  sharedTeamLife: boolean;
  /**
   * Avec `sharedTeamLife` : le poison et les blessures de commandant restent comptés par joueur (`false`, Archenemy Commander, 904.13c) ;
   * absent, ils sont partagés comme les points de vie (Géant à deux têtes).
   */
  sharedTeamPoison?: boolean;
  /** Les coéquipiers jouent leur tour en même temps (Géant à deux têtes, Archenemy). */
  sharedTurns: boolean;
  /** Les coéquipiers voient la main les uns des autres. */
  teammatesSeeHands: boolean;
  /** Variante Planechase : pioche de plans partagée et dé planaire. */
  planechase: boolean;
  /**
   * Le moteur fait les actions obligatoires du tour : dégager les permanents
   * au début du tour, piocher à l'étape de pioche, faire défausser jusqu'à la
   * taille maximale de main au nettoyage.
   */
  autoTurnActions: boolean;
}

interface PriorityState {
  /** Le joueur qui a la priorité (en tours partagés : un membre de l'équipe, qui la tient pour tous). */
  playerId: PlayerId;
  /** Joueurs ayant passé la priorité d'affilée depuis le dernier changement de la pile. */
  passed: PlayerId[];
  /**
   * Pile vide : le joueur actif veut avancer, et les autres peuvent d'abord
   * répondre (éphémères, flash). Quand tous ont passé, l'avancée a lieu.
   */
  pending?: PendingAdvance;
}

/** Avancée du tour demandée par le joueur actif, en attente des réponses. */
export type PendingAdvance = { type: "nextStep"; to?: TurnStep } | { type: "passTurn" };

/**
 * Étapes du tour des autres où le joueur s'arrête pour pouvoir répondre.
 * Choisies à l'avance et jamais déduites de sa main : s'arrêter ne trahit
 * pas qu'il a un éphémère.
 */
export type PriorityStops = TurnStep[];

/**
 * Passage automatique : `response` passe tant que personne n'ajoute rien à la pile (touche 2) ; `turn` passe jusqu'au tour suivant
 * en ignorant les arrêts (touche 6, le joueur actif finit son tour) ; `endStep` fait de même mais s'arrête à l'étape de fin (touche 0).
 * Ne dépend que de ce choix et de l'état public (pile, étape, cibles), jamais de la main ni du mana du joueur.
 */
export type AutoPassMode = "response" | "turn" | "endStep";

export interface AutoPass {
  mode: AutoPassMode;
  /** Tour où il a été demandé : il prend fin quand le tour change. */
  turn: number;
  /** Objets déjà sur la pile quand il a été demandé : seuls les nouveaux l'arrêtent. */
  known: CardInstanceId[];
  /** Le joueur avait la priorité en le demandant : il passe d'abord (même pile vide), puis l'automatisme suit son cours. */
  passNow?: true;
}

/** Une option d'un choix de remplacement ou de résolution. `cardId` : la carte que l'option désigne, montrée en image au joueur qui choisit (sinon, l'option dont l'`id` est une carte). */
export interface ReplacementOption {
  id: string;
  label: string;
  cardId?: CardInstanceId;
}

/** Interdiction visant un joueur : attaquer avec des créatures, lancer des sorts de créature, lancer les autres sorts. */
/** Restrictions d'un joueur (`playerBans`). */
export type PlayerBan = "attack" | "creatureSpells" | "noncreatureSpells";

/** Illusionist's Gambit : « Each of those creatures attacks that combat if able » (`turn.attaqueObligee`). */
export interface AttaqueObligee {
  ids: CardInstanceId[];
  source: string;
  /** Ce joueur et ses planeswalkers ne peuvent pas être attaqués par ces créatures. */
  epargne?: PlayerId;
}

export interface GameState {
  /** Shadow of Doubt : le numéro du tour pendant lequel les joueurs ne peuvent pas chercher dans les bibliothèques. */
  noSearchTurn?: number;
  id: string;
  /** Tours supplémentaires à venir (500.7) : le dernier créé a lieu en premier. */
  extraTurns?: PlayerId[];
  /** Règles propres à un tour supplémentaire, par sa position dans `extraTurns` (Time Bends to My Will, All in Good Time). */
  extraTurnRules?: { index: number; skipUntap?: boolean; noSchemes?: boolean; /** Final Fortune : la capacité retardée (`delayedTriggers.extraTurn`) de l'étape de fin de ce tour. */ endStep?: string }[];
  /** All in Good Time : numéro du tour pendant lequel aucune machination ne peut être mise en marche (701.32). */
  schemesBlockedTurn?: number;
  /** Contrôle du tour d'un autre joueur (722, Mindslaver) : effets résolus, qui s'appliqueront au prochain tour du joueur contrôlé (le plus récent l'emporte). */
  turnControlPending?: { controllerId: PlayerId; controlledId: PlayerId; extraTurnAfter?: boolean; /** Secret of Bloodbending : sa prochaine phase de combat seulement. */ combat?: true }[];
  /** Le tour en cours est contrôlé : `controllerId` prend toutes les décisions de `controlledId` jusqu'au début du tour suivant. */
  turnControl?: { controllerId: PlayerId; controlledId: PlayerId; extraTurnAfter?: boolean; combat?: true; /** Le contrôle du tour que celui de la phase de combat a pris (723.7), repris ensuite. */ avant?: { controllerId: PlayerId; controlledId: PlayerId } };
  /** Incrémenté à chaque action appliquée. */
  version: number;
  settings: GameSettings;
  /** 724.1 : un effet vient de terminer le tour ; la pile est exilée et on passe au nettoyage dès que sa résolution est finie (`fin-du-tour.ts`). */
  finDuTour?: true;
  /** Ordre du tour. */
  turnOrder: PlayerId[];
  players: Record<PlayerId, PlayerState>;
  cards: Record<CardInstanceId, CardInstance>;
  /** Données Scryfall des cartes présentes, indexées par `CardData.id`. */
  cardData: Record<string, CardData>;
  /** Mana en plus quand on engage un terrain de ce type, jusqu'à la fin du tour (Bubbling Muck). */
  /** Dernier horodatage attribué (613.7). */
  timestampCounter?: number;
  /** Effets continus créés par un sort ou une capacité résolus (611.2) : couche, horodatage, durée, objets touchés. */
  continuousEffects?: ContinuousEffect[];
  /** A Display of My Dark Power : du mana en plus quand un terrain est engagé pour du mana, jusqu'au prochain tour de `controllerId` (611.2b). */
  manaTapEffects?: { controllerId: PlayerId; effect?: ManaTapEffect; /** Deep Water, Pale Moon : remplacement du mana produit. */ remplace?: ManaRemplace; /** « Until end of turn » : le numéro du tour (sinon jusqu'au prochain tour du contrôleur). */ tour?: number }[];
  manaBonuses?: { turn: number; subtype: string; mana: ManaType }[];
  /**
   * Actions retardées sur des objets précis (603.7) : « Exile it at the beginning of the next end step », « Return that card to the battlefield
   * at the beginning of the next end step ». Une seule structure pour toutes ces capacités (Flickerwisp, Chandra, The Eternal Wanderer…).
   */
  /** 614.1a modifications de blessures jusqu'à la fin du tour (Insult, Goblin Goliath, The Flame of Keld III), appliquées par `modifyDamage`, effacées au nettoyage. */
  damageModifiers?: { controllerId: PlayerId; /** Approach My Molten Realm : « until your next turn » (611.2b) : dure jusqu'au début du prochain tour de ce joueur. */ untilTurnOf?: PlayerId; sourceName: string; sourceCardId?: CardInstanceId; mod: DamageModify; /** Seulement les blessures de ces permanents. */ byCardIds?: CardInstanceId[]; /** Lightning, Army of One : seulement les blessures infligées à ce joueur ou à un permanent qu'il contrôle. */ victime?: PlayerId; /** Desperate Gambit : seulement les blessures de ces sorts. */ bySpellIds?: CardInstanceId[]; /** La prochaine fois seulement (`used` une fois appliqué, `usedIn` : l'événement de blessures où il l'a été). */ once?: boolean; used?: boolean; usedIn?: number }[];
  /** 614.1a remplacements de mise au cimetière jusqu'à la fin du tour (Malicious Eclipse), appliqués par `moveCardTo`, effacés au nettoyage. */
  graveyardReplaces?: { controllerId: PlayerId; sourceName: string; rep: GraveyardReplace }[];
  /** Gather Specimens : jusqu'à la fin du tour, les créatures qui arriveraient sous le contrôle d'un adversaire de `controllerId` arrivent sous le sien (616.1b). */
  enterControls?: { controllerId: PlayerId; sourceName: string }[];
  /** Mystic Reflection : la prochaine fois ce tour que des créatures ou planeswalkers arrivent, ils arrivent en copies de ces valeurs ; `premier` : le premier arrivé ainsi (les autres du même événement aussi). */
  prochainesEnCopies?: { dataId: string; faceIndex: number; sourceName: string; premier?: CardInstanceId }[];
  /** 614.11 « The next time you would draw a card this turn, … instead » (Words of Worship), consommés par `drawReplacement`, effacés au nettoyage. */
  drawShields?: DrawShield[];
  /** 611.2 : remplacements « until end of turn » (Kaya, Prairie Dog, Angel of Grace, Stunning Reversal), lus par `statiquesActifs`, effacés au nettoyage. */
  statiquesTour?: { id: number; controllerId: PlayerId; sourceName: string; source: CardInstance; statique: import("./statics-types.js").StaticAbility; uneFois?: true }[];
  /** Kill-Suit Cultist : « The next time damage would be dealt to target creature this turn, destroy that creature instead », effacé au nettoyage. */
  detruitesAuLieu?: { cardId: CardInstanceId; moves: number; sourceName: string; controllerId: PlayerId }[];
  drawShieldSeq?: number;
  /** Préventions de blessures actives jusqu'à la fin du tour (615). */
  damagePreventions?: DamagePrevention[];
  /** Compteurs du récapitulatif de fin de partie (blessures par joueur et par carte, plus gros tour) : aucune incidence sur les règles. */
  recap?: import("./recap.js").RecapCounters;
  /** 615.8 : l'événement de blessures simultanées en cours (passage de blessures de combat, effet d'un sort ou d'une capacité) ; `damageEventSeq` en donne le numéro. */
  damageEvent?: number;
  damageEventSeq?: number;
  /** 603.10a : le lot de départs simultanés en cours (même numérotation que `damageEvent`). */
  zoneBatch?: number;
  /** 615.12 : « Damage can't be prevented this turn » (Flaring Pain), effacé au nettoyage. */
  damageUnpreventableTurn?: boolean;
  /** Hall of Echoes : les joueurs dont les permanents échappent à la « règle des légendes » ce tour, effacé au nettoyage. */
  sansRegleLegendesTour?: PlayerId[];
  /** 615.5 : suites de préventions à exécuter juste après l'événement de blessures (`checkStateBasedActions`), avec les blessures prévenues et la source. */
  /** Don't Blink : le tour pendant lequel les créatures qui arriveraient depuis l'exil (ou lancées depuis l'exil) sont mélangées dans la bibliothèque. */
  enterFromExileShuffle?: number;
  preventionFollowUps?: { followUp: PreventionFollowUp; amount: number; sourcePlayerId: PlayerId; sourceCardId?: CardInstanceId; /** 614.1a : blessures remplacées, pas prévenues (journal). */ replaced?: boolean }[];
  /** Heroic Sacrifice : jusqu'à la fin du tour, les blessures destinées à `controllerId` et à ses créatures vont à la créature choisie (615 : remplacement, tant qu'elle est sur le champ de bataille). */
  damageRedirects?: DamageRedirect[];
  /**
   * Capacités déclenchées retardées (603.7) : au début de la prochaine étape de fin de `playerId`, `text` (une capacité déclenchée, lue comme
   * une capacité donnée) est mise sur la pile par le contrôleur de la source, avec `cardId` pour carte de l'événement (Necropotence).
   */
  delayedTriggers?: { /** Lucius the Eternal : `moves` de la source en exil ; si elle a changé de zone depuis, la capacité ne la retrouve plus (400.7). */ objetSource?: number; text: string; /** « this combat » : oubliée quand ce combat finit (Love on the Battlefield). */ ceCombat?: true; /** Conduit of Storms : « your next main phase this turn » : oubliée après ce tour. */ ceTour?: number; /** 400.7 : `moves` de chaque objet à la création ; un objet qui a changé de zone depuis est un nouvel objet, que la capacité ne trouve plus (603.7c). */ mouvements?: Record<CardInstanceId, number>; /** Épique (702.50a) : le sort tel qu'il s'est résolu, sans sa capacité épique ; copié à chaque entretien pour le reste de la partie. */ sortCopie?: CardInstance; /** Dual Strike : la condition du texte (« with mana value 4 or less ») est vérifiée avant de consommer la capacité retardée « cast ». */ verifierCondition?: boolean; /** Earthbend (701.66a) : ne s'éteint pas à la fin du tour, seulement une fois déclenchée. */ forever?: boolean; /** `event` : valable jusqu'au début du prochain tour de `controllerId` (« until your next turn »). */ untilNextTurn?: boolean; sourceId: CardInstanceId; controllerId: PlayerId; cardId: CardInstanceId; step: "end" | "cleanup" | "cast" | "upkeep" | "main1" | "main" | "event" | /** Windscouter : « at end of combat » (511.2). */ "endCombat" | /** The Wrath of Khan : « at the beginning of the next combat this turn » (507.1), avec `ceTour`. */ "beginCombat"; playerId: PlayerId; /** `event` : la capacité ne vaut que pour cet objet (`cardId`, « that creature »). */ onlyCard?: boolean; /** Paradigme : la capacité se redéclenche à chaque fois, tant que la carte reste exilée. */ zone?: Zone; /** Plusieurs objets pour une seule capacité (« those objects »). */ cardIds?: CardInstanceId[]; repeat?: boolean; /** `cast` : valable ce tour seulement, pour les sorts de ces types. */ turn?: number; castTypes?: string[]; /** Narset Transcendent : seulement un sort lancé depuis la main. */ castFromHand?: boolean; /** Repeated Reverberation : capacités liées ; la première qui se déclenche retire les autres du même groupe. */ group?: string; /** « that player » de la capacité (Arcane Denial : le contrôleur du sort contrecarré). */ eventPlayerId?: PlayerId; /** Final Fortune : « at the beginning of that turn's end step » : la clé du tour supplémentaire (`extraTurnRules.endStep`) ; `turn` reçoit son numéro quand il commence. */ extraTurn?: string; /** « the next turn's upkeep » : l'entretien du premier tour après ce numéro, quel qu'en soit le joueur actif (tour supplémentaire compris). */ afterTurn?: number; /** Great Train Heist : seuls les événements concernant ce joueur comptent. */ onlyPlayer?: PlayerId; /** Nuka-Nuke Launcher : valable jusqu'à la fin du prochain tour de `playerId` (après le tour `after`) ; `turn` : ce tour, une fois commencé. */ untilTurnOf?: { playerId: PlayerId; after: number; turn?: number }; /** 603.7 : la source a cessé d'exister (copie de sort, jeton, 707.10a, 111.7) ; ce qu'il en faut pour que la capacité se déclenche quand même. */ lostSource?: { cardId: string; faceIndex: number; ownerId: PlayerId; controllerId: PlayerId; isToken: boolean } }[];
  /** 400.7, 607.2a : les permanents partis en laissant des cartes exilées avec eux (`CardInstance.lienPerime`). */
  sourcesDExilParties?: CardInstanceId[];
  /** Myriade : les jetons exilés à la fin du combat. */
  endOfCombatExile?: CardInstanceId[];
  /** Crafty Cutpurse : ce tour (`turn`), les jetons qui seraient créés sous le contrôle d'un adversaire de `controllerId` le sont sous le sien. */
  jetonsDetournes?: { turn: number; controllerId: PlayerId; id: string; nom: string }[];
  /** Ohran Viper : permanents à détruire au début de l'étape de fin de combat (capacité retardée). */
  endOfCombatDestroy?: CardInstanceId[];
  /**
   * Le monarque (règle 724) : il pioche une carte au début de son étape de fin, et le
   * joueur dont une créature lui inflige des blessures de combat le devient. Absent : personne.
   */
  monarch?: PlayerId;
  /** Dernière révélation publique (cartes montrées à `to`) : l'interface l'affiche à côté de la pile (#366). `cards` = copies figées au moment de la révélation. */
  reveal?: { seq: number; playerId: PlayerId; to: PlayerId[]; label?: string; cards: CardInstance[] };
  /** L'initiative (725) : le joueur qui l'a, et l'objet qui porte ses capacités déclenchées. */
  initiative?: PlayerId;
  /** Aminatou's Augury : pour chaque groupe de cartes exilées, les types de carte déjà utilisés pour lancer un sort gratuitement. */
  typeQuotas?: Record<string, string[]>;
  /** Jour et nuit (726) : absent tant que ni le jour ni la nuit n'ont commencé. */
  dayNight?: "day" | "night";
  /** Sorts lancés pendant le tour précédent (726.3a, loups-garous d'Innistrad : « if no spells were cast last turn »). */
  lastTurnSpells?: { turn: number; total: number; max: number; byActive: number };
  initiativeCardId?: CardInstanceId;
  /** Dernière étape où des créatures d'un joueur ont blessé le porteur de l'initiative (une capacité par joueur et par étape). */
  initiativeHitMarks?: Record<PlayerId, string>;
  /** Cartes de désignation « Radiation » et « Speed » (clé `genre:joueur`), créées à la demande. */
  designationCardIds?: Record<string, CardInstanceId>;
  /** Faits publics du tour en cours (« if a permanent you controlled left the battlefield this turn »), remis à zéro au premier fait du tour suivant. */
  journalTour?: { turn: number; faits: FaitDuTour[] };
  /** Impact Resonance : ce tour, le total des blessures infligées par chaque source (objet) à chaque permanent (objet) ou joueur. */
  blessuresParPaire?: { turn: number; montants: Record<string, number> };
  /** Le tour qui vient de finir, tel que « … last turn » le regarde (`conditions-entretien.ts`). */
  tourPasse?: { turn: number; faits: FaitDuTour[]; joueurs: Record<PlayerId, Pick<PlayerState, "lifeLost" | "damageTakenThisTurn">> };
  /** Aura que la capacité en cours de résolution va déplacer (Kudzu) : elle reste en jeu sans hôte jusque-là (704.4). */
  auraTenue?: string;
  /** Chaque joueur au début du tour, avant le dégagement : « at the beginning of this turn » (Mindstorm Crown, Power Surge). */
  debutTour?: { turn: number; joueurs: Record<PlayerId, { main: number; terrainsDegages: number; /** Total de points de vie (Sengir, the Dark Baron). */ pv?: number }> };
  /** Numéro du dernier tour où une créature est morte (Twinblade Assassins : « if a creature died this turn »). */
  creatureDiedTurn?: number;
  /** Les créatures mortes ce tour (« for each creature that died this turn », Bone Devourer) : contrôleur et sous-types au moment de mourir. */
  deathsThisTurn?: { turn: number; list: { controllerId: PlayerId; subtypes: string[]; /** Force au moment de mourir (Genesis of the Daleks : « the total power of Daleks that died this turn »). */ power?: number; /** Propriétaire, s'il diffère du contrôleur (Fresh Meat : « put into your graveyard » = cimetière du propriétaire). */ ownerId?: PlayerId; /** Jeton (Gadrak : « nontoken creature that died this turn »). */ token?: boolean }[] };
  /**
   * Équipes. En chacun pour soi, chaque joueur est seul dans son équipe.
   * L'ordre des joueurs à l'intérieur d'une équipe suit l'ordre du tour.
   */
  teams: PlayerId[][];
  /** Le joueur archenemy (mode Archenemy). */
  archenemyId?: PlayerId;
  /** La pile : le dernier élément est le dessus. */
  stack: CardInstanceId[];
  /**
   * Priorité, tant que la pile n'est pas vide (`null` sinon : le joueur actif
   * avance alors librement dans le tour).
   */
  /**
   * Règle 603.3b : un joueur qui contrôle plusieurs capacités déclenchées différentes en même temps
   * choisit leur ordre. Elles sont déjà sur la pile ; tant qu'il n'a pas répondu (`orderTriggers`),
   * la partie n'avance pas. `ids` : dans l'ordre de résolution actuel (la première se résout en premier).
   */
  triggerOrder?: { playerId: PlayerId; ids: CardInstanceId[] }[];
  /** Psychic Paper : « As this Equipment becomes attached to a creature, choose a creature card name and a creature type » : la partie attend ce choix (`chooseNameType`). */
  nameTypeChoice?: { cardId: CardInstanceId; playerId: PlayerId };
  /**
   * Règle 704.5j : un joueur qui contrôle plusieurs permanents légendaires de même nom en garde un
   * (`keepLegend`) ; les autres vont au cimetière. Recalculé à chaque vérification des actions d'état.
   */
  /**
   * Règle 616.1 : le joueur concerné choisit lequel de plusieurs effets de remplacement appliquer en premier. L'action qui a
   * déclenché la question (`envelope`) est rejouée avec les réponses (`answers`) quand il a choisi.
   */
  replacementChoice?: { playerId: PlayerId; what: string; options: ReplacementOption[]; recommended: string; kind?: "order" | "choice"; /** Options privées : montrées seulement à `playerId`. */ secret?: boolean; envelope: { actorId: PlayerId; action: GameAction }; answers: string[] };
  legendChoices?: { playerId: PlayerId; name: string; ids: CardInstanceId[] }[];
  /** 704.5j : les légendes gardées par les joueurs qui ont déjà choisi ; les autres partent avec les autres actions d'état du passage, une fois que chacun a choisi (704.3). */
  legendKept?: CardInstanceId[];
  /** « Add four mana in any combination of colors » : le joueur répartit les `count` mana entre les couleurs `allowed` (action `chooseMana`). */
  pendingMana?: { playerId: PlayerId; count: number; allowed: ManaType[]; sourceName: string; /** Tout le mana est de la même couleur (« any one color »). */ sameColor?: boolean; /** Le mana reste jusqu'à la fin du tour (Photon). */ persist?: boolean; /** Couleurs toutes différentes (Interplanar Beacon). */ distinct?: boolean; /** Mana réservé à ce type de sort (« Spend this mana only to cast … spells »). */ restrict?: string; /** Ashling, Rimebound : réservé aux sorts de valeur de mana au moins égale. */ restrictMinMv?: number; /** Restriction lue par `lireRegleMana` (106.6). */ regle?: RegleMana; /** Le mana reste jusqu'à la fin du combat. */ persistCombat?: boolean };
  /**
   * Règles 903.9a et 903.9b : un commandant qui vient d'arriver au cimetière, en exil, en main ou
   * en bibliothèque : son propriétaire peut le mettre dans la zone de commandement (`commanderZone`).
   * Tant qu'il n'a pas répondu, la partie n'avance pas. `zone` : où se trouve la carte en attendant.
   */
  commanderChoices?: { cardId: CardInstanceId; zone: Zone; ownerId: PlayerId }[];
  /**
   * Règle 608.2g (cascade 702.85, suspension 702.62) : « cast it without paying its mana cost » pendant la résolution
   * de la capacité. Tant que le joueur n'a ni lancé la carte (`castSpell`) ni renoncé (`declineCast`), personne d'autre
   * n'agit : aucun joueur ne reçoit la priorité entre la résolution et le lancer. `declined` : où va la carte s'il renonce.
   */
  /** 603.2 / 603.3 : capacités déclenchées pendant une résolution interrompue par un choix : elles vont sur la pile à la fin de celle-ci (`enResolution`). */
  declencheursEnAttente?: DeclencheurEnAttente[];
  /** Replay d'une partie jouée avant le moteur 337 : on pouvait agir avant la déclaration des attaquants ou des bloqueurs (`declaration.ts`). */
  declarationLibre?: true;
  pendingCast?: {
    cardId: CardInstanceId;
    playerId: PlayerId;
    declined: "stay" | "bottom" | "hand" | "graveyard" | /** Djinn of Wishes. */ "exile";
    /** « … the rest on the bottom … in a random order » (cascade, Aetherworks Marvel) : cartes mises dessous par le même effet, avec lesquelles la carte non lancée est mêlée au hasard. */
    randomBottom?: CardInstanceId[];
    /** Improvisation Capstone : les autres cartes à proposer ensuite, une à la fois. */
    queue?: CardInstanceId[];
    /** Primeval Spawn : valeur de mana totale encore disponible pour « any number of spells with total mana value N or less ». */
    totalMv?: number;
    /** Plargg and Nassari : « up to two spells » : nombre de sorts encore permis (celui-ci compris). */
    left?: number;
    /** The Ur-Sphinx : « for each player, you may cast a card that player milled » : un sort lancé retire les autres cartes du même propriétaire. */
    unParProprietaire?: true;
    /** Spelltwine : « Cast the copies if able » : le joueur n'y renonce que si aucun lancer n'est possible (101.3 ; `lancerObligatoire`). */
    must?: boolean;
    /** I Am Duskmourn : « If you do, abandon this scheme » : effets appliqués (même résolution) une fois la carte lancée. */
    onCast?: { sourceId: CardInstanceId; effects: Effect[] };
    /**
     * Lancer pendant une résolution (608.2g) : la pile jusqu'à l'objet qui se résout. Le sort lancé passe sous les capacités
     * déclenchées mises sur la pile pendant cette résolution (elles attendaient sa fin pour y aller, 603.3).
     */
    stackBefore?: CardInstanceId[];
    /**
     * Cmdr. Troi, Finale of Promise : une fois tous les lancers proposés faits ou refusés, `joueur` copie `fois` fois chaque sort lancé ainsi (`lances`),
     * avec de nouvelles cibles s'il veut ; aucun sort lancé : il pioche `sinonPioche` cartes.
     */
    copier?: { joueur: PlayerId; fois: number; lances: CardInstanceId[]; sinonPioche?: number; /** Kefka : pas de copie ; chaque propriétaire d'un sort lancé ainsi perd sa valeur de mana en PV. */ perte?: { source: string } };
    /** Chandra, Torch of Defiance : « If you don't, … » : effets de la source (`sourceId`) appliqués si le joueur renonce. */
    onDecline?: { sourceId: CardInstanceId; effects: Effect[] };
    /** Commander Spock : non lancée, « if that card is still on top of your library, draw a card ». */
    sinonPiocher?: true;
  };
  /** Événements de l'action en cours, en attente de déclencher des capacités (vidé après chaque action). */
  events?: TriggerEvent[];
  priority: PriorityState | null;
  /** Combat en cours (de l'étape de début de combat à la fin du combat). */
  /** Orzhov Advokist : les créatures de `attacker` ne peuvent pas attaquer `protectedId` ni ses planeswalkers jusqu'au prochain tour de `protectedId`. */
  /** Gurzigost, Predatory Focus : ce tour, ces créatures (ou celles de ce joueur) peuvent infliger leurs blessures de combat comme si elles n'étaient pas bloquées. */
  commeNonBloquees?: { turn: number; carte?: CardInstanceId; joueur?: PlayerId }[];
  attackBans?: { /** Willie Lumpkin : « during their next turn » : l'interdiction ne finit qu'après ce tour-là. */ sonProchainTour?: { cree: number; en?: number }; attacker: PlayerId; protectedId: PlayerId; source: string; /** Champions of Minas Tirith : « this combat » (tour et numéro du combat, `turn.combats`). */ combat?: { turn: number; n: number }; /** « can't attack you » : le joueur seul, pas ses planeswalkers. */ playerOnly?: boolean }[];
  /**
   * Interdictions d'attaquer d'effets résolus (508.1c), pour le tour `turn` (et la phase de combat `combat` seulement) : les créatures de `attaquant`
   * (absent : toutes) ne peuvent attaquer ni `joueur`, ni ces `permanents` (absents tous les deux : elles ne peuvent pas attaquer du tout).
   */
  interdictionsAttaque?: { turn: number; combat?: number; source: string; attaquant?: PlayerId; joueur?: PlayerId; permanents?: { controleur: PlayerId; sousType: string } }[];
  /** Rowan Kenrith : « During target player's next turn, each creature that player controls attacks if able » : ce tour-là (`en`) une fois commencé. */
  attaquesDuProchainTour?: { playerId: PlayerId; cree: number; en?: number }[];
  /** Twins of Discord : ce tour, les créatures de valeur de mana paire (ou impaire) ne peuvent pas bloquer. */
  pariteSansBlocage?: { turn: number; paire: boolean }[];
  /** Space Beleren, +1 : ce tour, une créature d'un secteur ne peut être bloquée que par des créatures du même secteur. */
  blocageParSecteur?: { turn: number };
  /** Aeon Engine : `turnOrder` est inversé par rapport à la place des joueurs autour de la table (gauche et droite ne changent pas). */
  ordreInverse?: true;
  /** 724.2 : un effet vient de terminer la phase de combat ; la suite a lieu dès que sa résolution est finie (`fin-du-tour.ts`). */
  finDuCombat?: true;
  /** Know Evil, Choose Your Champion : ce que `playerId` ne peut pas faire jusqu'au prochain tour de `untilTurnOf`, ou pendant le tour `turn` (508.1c, 601.3). */
  playerBans?: { playerId: PlayerId; what: PlayerBan; untilTurnOf?: PlayerId; /** Silence : « this turn » (514.2), le numéro de ce tour. */ turn?: number; /** Épique (702.50a) : « for the rest of the game ». */ forever?: true; source: string }[];
  /** Interdictions des sorts et capacités résolus : « Target player can't play lands this turn », « … until your next turn » (`interdictions.ts`). */
  interdictions?: InterdictionEnCours[];
  /** Le dernier sort lancé, ce tour-là, et ses couleurs (Mana Maze). */
  dernierSort?: { turn: number; colors: string[] };
  /** Teyo, Geometric Tactician : « each player may attack only the nearest opponent in the last chosen direction » jusqu'au prochain tour de `controllerId` (gauche : le joueur suivant dans l'ordre du tour, 101.4). */
  attackDirection?: { dir: "left" | "right"; controllerId: PlayerId; source: string };
  /**
   * Gideon Jura : « During target opponent's next turn, creatures that player controls attack Gideon Jura if able » (508.1d) : pendant le
   * prochain tour de `playerId` (`turn`, fixé quand ce tour commence), ses créatures qui le peuvent attaquent `permanentId`.
   */
  /** Master Warcraft, Berserker's Frenzy, Brutal Hordechief : qui choisit les attaquants et les blocages à la place des autres (`combat-choisi.ts`). */
  choixDuCombat?: ChoixDuCombat[];
  /** Ravener : « target creature attacks target opponent this turn if able » (508.1d : attaquer ce joueur, ce tour). */
  forcedPlayerAttacks?: {
    creatureId: CardInstanceId;
    defender: PlayerId;
    turn: number;
    /** Ursine Monstrosity : « this combat » (`turn.combats`). */
    combat?: number;
    /** Rotted Ones, Lay Siege : « attacks that player each combat if able » : l'obligation dure tant que ce jeton reste sur le champ de bataille. */
    eachCombat?: boolean;
  }[];
  /** The Brothers' War : jusqu'au prochain tour de `jusqua`, chaque créature de `controllerId` attaque `defender` à chaque combat si elle le peut. */
  obligationsAttaque?: { controllerId: PlayerId; defender: PlayerId; jusqua: PlayerId }[];
  forcedAttacks?: { playerId: PlayerId; permanentId: CardInstanceId; created: number; turn?: number; /** Gideon, Battle-Forged : seulement cette créature. */ creatureId?: CardInstanceId }[];
  /** 103.6 : les actions de la main de départ (Leylines : « begin the game with it on the battlefield ») ont été proposées. */
  openingHandActionsDone?: boolean;
  /** 727 : la partie sera recommencée dès que la capacité qui la recommence aura fini de se résoudre (`reducer-restart.ts`) ; `keep` : cartes laissées en exil, `putOnBattlefield` : puis sur le champ de bataille sous le contrôle de `controllerId`. */
  restartPending?: { controllerId: PlayerId; keep: CardInstanceId[]; putOnBattlefield: boolean };
  /** 727.4 : cartes laissées en exil par le redémarrage, qui arrivent sous le contrôle de ce joueur une fois les mains de départ gardées. */
  restartReturn?: { controllerId: PlayerId; cardIds: CardInstanceId[] };
  combat: CombatState | null;
  planarDeck: CardInstanceId[];
  plane: CardInstanceId[];
  turn: {
    number: number;
    /** Joueur actif (en tours partagés : le premier joueur actif de l'équipe). */
    activePlayerId: PlayerId;
    /** Étape en cours du tour. */
    step: TurnStep;
    /** Jets de dé planaire déjà faits ce tour (le suivant coûte autant de mana générique). */
    planarDieRolls: number;
    /** Un tour supplémentaire (500.7) : « during extra turns » (Medomai). */
    supplementaire?: true;
    /** Étapes d'entretien supplémentaires à venir (Paradox Haze), et entretiens déjà commencés ce tour. */
    extraUpkeeps?: number;
    upkeeps?: number;
    /** Le monarque au début du tour (« if you were the monarch as the turn began », Knights of the Black Rose). */
    monarchAtStart?: PlayerId;
    /** Phases de combat commencées ce tour (« if it's the first combat phase of the turn »). */
    combats?: number;
    /** Phases principales commencées ce tour, et phases à ajouter juste après la deuxième (World at War, 500.8). */
    principales?: number;
    apresDeuxiemePrincipale?: { phases: ("combat" | "main")[]; source: CardInstanceId; controllerId: PlayerId }[];
    /** 724.2e : l'étape de fin de combat a été sautée : « at end of combat » attend le combat suivant. */
    finDeCombatSautee?: true;
    /** Phases supplémentaires à venir, dans l'ordre (500.8) : la plus récemment créée en tête. */
    extraPhases?: ("combat" | "main" | "beginning" | "upkeep")[];
    /** Obeka, Splitter of Seconds : phase de début supplémentaire qui n'a qu'une étape d'entretien (500.10). */
    entretienSeul?: true;
    /** Bumi, Unleashed : « Only land creatures can attack during that combat phase » : types exigés, par position depuis la fin de `extraPhases` (stable quand de nouvelles phases s'ajoutent en tête). */
    /** Moraug : les phases de combat (même position que `extraCombatOnly`) au début desquelles un joueur dégage ses créatures. */
    combatsDegages?: Record<number, { source: CardInstanceId; controllerId: PlayerId; /** World at War : « untap all creatures that attacked this turn ». */ attaquants?: true }[]>;
    extraCombatOnly?: Record<number, string[] | { ids: string[] }>;
    /** Types exigés des attaquants de la phase de combat en cours, ou les seules créatures qui peuvent attaquer (`ids`, Last Night Together) ; voir `extraCombatOnly`. */
    attackOnly?: string[] | { ids: string[] };
    /** Illusionist's Gambit : les créatures qui doivent attaquer pendant une phase de combat supplémentaire (même position que `extraCombatOnly`), puis pendant celle en cours. */
    extraCombatObligees?: Record<number, AttaqueObligee>;
    attaqueObligee?: AttaqueObligee;
    /** Sphinx of the Second Sun : une phase de début supplémentaire est en cours (ce n'est pas le début d'un tour). */
    extraBeginning?: boolean;
    /** Étape normale à reprendre quand les phases supplémentaires sont finies. */
    resumeStep?: TurnStep;
    /** Joueur dont c'est le tour « normal » (un tour supplémentaire ne change pas l'ordre du tour, 500.7). */
    baseActiveId?: PlayerId;
    /** « for the first time each turn » (Rielle, Crawling Sensation) : sortes de cartes déjà défaussées ou mises au cimetière au tour `tour`, par « événement:joueur ». */
    cartesVues?: { tour: number; par: Record<string, string[]> };
    /** Une capacité s'est déclenchée pendant le nettoyage : une nouvelle étape de nettoyage aura lieu (514.3a). */
    cleanupAgain?: boolean;
  };
  /** État du générateur aléatoire (mélanges), pour des parties rejouables. */
  rngState: number;
  log: LogEntry[];
}

/** Un remplacement de la prochaine pioche de ce tour (Words of Worship) : `effects` exécutés à la place, par `source` (copie de l'objet qui l'a créé). */
export interface DrawShield {
  id: number;
  playerId: PlayerId;
  controllerId: PlayerId;
  sourceName: string;
  /** Texte du journal (« gagner 5 PV »). */
  label: string;
  source: CardInstance;
  effects: Effect[];
  /** Words of War : les cibles choisies à l'activation. */
  targets?: import("./effects-types.js").Target[];
}
