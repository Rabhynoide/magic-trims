import type { GraveyardFilter } from "./effects-types-filtres.js";
import type { Amount, Effect, PermanentFilter, Who } from "./effects-types.js";

/** Le premier rang de cible des objets choisis à la résolution (`choisirEnCible`) : aucun mot « target » n'arrive jusque-là. */
export const RANG_CHOISI = 40;

/** Le début de `Effect.condNote` d'une condition vérifiée en lançant le sort (« as you cast this spell »). */
export const NOTE_AU_LANCEMENT = "au lancement:";

/** Éphémères et rituels, suite : lecture `lecteurs/sorts-suite.ts`, exécution `spell-exec/sorts-suite.ts`. */
export type EffectPart30 =
  /**
   * Imperial Edict, Crush Underfoot, Blood for Bones : un objet choisi à la résolution, sans être visé (115.1, 608.2d) : les effets suivants le lisent au rang `target`,
   * comme une cible. `qui` (le contrôleur du sort sinon) choisit parmi ce qu'il contrôle, ou parmi les cartes de son cimetière (`carte`).
   */
  | { type: "choisirEnCible"; target: number; qui?: Who; /** `joueur` : « choose an opponent » (Intellectual Offering). */ zone: "battlefield" | "graveyard" | "joueur"; filtre: PermanentFilter; carte?: GraveyardFilter }
  /** Morality Shift, Harness Infinity : « exchange your graveyard and library » (701.12). */
  | { type: "echangerZones"; zones: ["hand" | "graveyard", "graveyard" | "library"] }
  /** Identity Crisis, Thought Distortion : toutes les cartes (de ce filtre) de ces zones, en exil. */
  | { type: "viderZones"; who: Who; zones: ("hand" | "graveyard")[]; filtre?: PermanentFilter }
  /** Final Act : « loses all counters » (122.1). */
  | { type: "perdreMarqueurs"; who: Who }
  /** Hurkyl's Recall : tout ce que ce joueur possède, qui que ce soit qui le contrôle. */
  | { type: "rendreLesSiens"; target: number; filtre: PermanentFilter }
  /** Curfew : chaque joueur choisit, dans l'ordre du tour, puis tout part en même temps (101.4). */
  | { type: "chacunRend"; who: Who; filtre: PermanentFilter }
  /** Leadership Vacuum. */
  | { type: "commandantsAuBercail"; target: number }
  /** Oketra's Last Mercy, Repay in Kind (119.5). */
  | { type: "totalDeVie"; who: Who; vers: "depart" | "plusBas" }
  /** « Fateseal N » (701.29) : la bibliothèque d'un adversaire au choix. */
  | { type: "fateseal"; nombre: number }
  /** Portent : « you may have that player shuffle ». */
  | { type: "peutFaireMelanger"; target: number }
  /** Tempt with Vengeance : chaque adversaire accepte ou refuse `accepte` (« you » y est cet adversaire), dans l'ordre du tour ; toi, `retour` pour chacun qui l'a fait. */
  | { type: "offreTentante"; accepte: Effect[]; retour: Effect[]; question: string }
  /** Pir's Whim, Virtus's Maneuver : pour chaque joueur, ami ou ennemi ; les amis d'abord, chacun dans l'ordre du tour (101.4). */
  | { type: "amisEtEnnemis"; ami: Effect[]; ennemi: Effect[] }
  /** Eureka, Hypergenesis : chacun son tour, une carte ou rien, jusqu'à un tour entier sans carte. */
  | { type: "poserTourATour"; filtre: PermanentFilter }
  /** Ghostly Flicker : les cibles partent ensemble, puis reviennent ensemble. */
  | { type: "partirEtRevenir"; targets: number[]; sousTon?: true }
  /** Souhaits (Living Wish) : une carte de l'extérieur de la partie ; en Commander personne n'en a (903.11) : l'effet ne fait rien. */
  | { type: "horsPartie" }
  /** Mana Short : « loses all unspent mana ». */
  | { type: "viderReserve"; who: Who }
  /** Breaking Wave : les engagés se dégagent et les dégagés s'engagent, en même temps. */
  | { type: "inverserEngagement"; filtre: PermanentFilter }
  /** Full Flowering : « populate X times ». */
  | { type: "repeter"; nombre: Amount; effets: Effect[]; /** Oblation : fait par le propriétaire de cette cible (« you » y est lui). */ proprietaireDe?: number }
  /** Incriminate, Cannibalize : deux cibles ; l'une est choisie à la résolution (par leur contrôleur, ou par toi), et prend le rang `target` ; l'autre, le rang suivant. */
  | { type: "uneDesCibles"; target: number; parmi: number; nombre: number; par: "controleur" | "toi"; /** Cannibalize, Barrin's Spite : « that player sacrifices one of them ». */ sacrifiee?: true };
