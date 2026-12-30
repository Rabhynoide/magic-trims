import type { Effect, PermanentFilter } from "./effects-types.js";

/** Permanents qui meurent ou quittent le champ de bataille : lecture `lecteurs/morts.ts`, exécution `spell-exec/morts.ts`. */
export type EffectPart28 =
  /** Barishi, Rooting Kavu, Elvish Soultiller : « shuffle all creature cards (of the chosen type) from your graveyard into your library ». */
  | { type: "cimetiereDansBibliotheque"; filtre: PermanentFilter; /** Seulement du type de créature choisi par la phrase d'avant (`source.chosenTypes`). */ duTypeChoisi?: true }
  /** Traveling Plague, Infectious Rage, Reins of the Vinesteed : l'Aura revient du cimetière attachée à une créature qu'elle peut enchanter (303.4f) : au choix de `par`, ou au hasard ; sans hôte légal, elle y reste (303.4g). */
  | { type: "auraRevient"; par: "you" | "event" | "hasard"; /** Reins : « that shares a creature type with that creature » : le filtre des hôtes. */ hotes?: PermanentFilter }
  /** Vengeful Strangler, Accursed Witch, Radiant Grace : la carte de l'événement revient (transformée) sous ton contrôle, attachée à la cible. */
  | { type: "revientAttachee"; target: number; transformee?: true }
  /** Hellcat, Retched Wretch, Valkyrie's Call : ce que devient la carte qui vient de revenir, tant qu'elle est sur le champ de bataille (couches 4 et 6). */
  | { type: "revenueDevient"; perd?: true; motsCles?: string[]; typesEnPlus?: string[]; /** Vraska : seulement ce type de carte, et cette capacité. */ types?: string[]; capacite?: string }
  /** Syrix : « you may cast this card from your graveyard » : lancée pendant la résolution, en payant ses coûts (608.2g). */
  | { type: "lancerSourceDuCimetiere" }
  /** Kadena's Silencer : « counter all abilities your opponents control » (ni les sorts, ni les tiennes). */
  | { type: "contrerCapacitesAdverses" }
  /** Death's Oasis, Minn : une carte de ta main ou de ton cimetière, comparée à la créature de l'événement telle qu'elle était (608.2h), choisie à la résolution. */
  | { type: "carteSelonEvenement"; zone: "hand" | "graveyard"; vers: "hand" | "battlefield"; filtre: PermanentFilter; carte: "manaValue" | "power" | "toughness"; cmp: "lt" | "le"; evenement: "manaValue" | "power" | "toughness" }
  /** Ambitious Augmenter : « then put this creature's counters on that token » (122.8). */
  | { type: "jetonAvecMarqueurs"; jeton: Effect[] };
