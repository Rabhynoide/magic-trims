import type { Effect } from "./effects-types.js";

/** Déclencheurs de lancement (« whenever … casts a spell ») : lecture `lecteurs/lancement.ts`, exécution `spell-exec/lancement.ts`. */
export type EffectPart23 =
  /**
   * « That spell gains deathtouch and lifelink », « it gains sunburst », « it gains bloodthirst 3 » : mots-clés donnés au sort de l'événement
   * tant qu'il est sur la pile (`spellGrants`) ; `copies` : aux copies que cette résolution vient d'en faire aussi (« those spells gain wither »).
   */
  | { type: "donnerAuSort"; mots: string[]; copies?: true }
  /** Speedball : « you may choose new targets for that spell » (115.7d) ; Captured by the Consulate (`hote`) : « change the target to enchanted creature if able » (115.7a). */
  | { type: "reciblerLeSort"; hote?: true }
  /**
   * Counterbalance, Powerbalance, Swindler's Scheme, Gandalf, Westward Voyager : la carte du dessus de la bibliothèque du lanceur de la capacité
   * (`adversaires` : de chaque adversaire) est révélée ; `alors` si une d'elles a la valeur de mana du sort de l'événement, ou un type de carte
   * en commun avec lui, `sinon` autrement.
   */
  | { type: "comparerLeDessus"; adversaires?: true; sur: "valeur" | "type"; alors: Effect[]; sinon?: Effect[] }
  /** Swindler's Scheme : « that opponent may cast the revealed card without paying its mana cost » (la carte du dessus de la bibliothèque du contrôleur). */
  | { type: "preterLeDessus" }
  /** Lilah : « exile that spell instead …. If you do, it becomes plotted » ; Gandalf of the Secret Fire, Goliath Daydreamer : « … with three time counters on it » (614.1a, appliqué par `finishSpell`). */
  | { type: "exilerEnSeResolvant"; complot?: true; marqueurs?: { kind: string; n: number }; suspension?: true }
  /**
   * Possibility Storm : « that player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type
   * with it. That player may cast that card without paying its mana cost. Then they put all cards exiled with ~ on the bottom of their library in a random order ».
   */
  | { type: "tempeteDeSorts" }
  /** Lady Loki : « exile it, then exile cards from the top of your library until you exile a nonland card », puis les blessures selon l'écart des valeurs de mana, puis « you may cast that card ». */
  | { type: "exilerEtBlesserSelonEcart" }
  /** Cori-Steel Cutter : « You may attach ~ to it » : la source s'attache à un jeton que l'effet d'avant vient de créer. */
  | { type: "attacherSourceAuJeton" }
  /** Herigast : « you may exile your hand. If you do, … ». */
  | { type: "exilerSaMain" }
  /** Orvar : « create a token that's a copy of one of those permanents » : un des autres permanents du contrôleur que cible le sort (choisi à la résolution). */
  | { type: "copierUneCibleDuSort" };
