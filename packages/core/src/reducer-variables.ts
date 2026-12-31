import type { ManaSource } from "./actions.js";
import type { CardInstanceId, GameState, PlayerId, Zone } from "./types.js";
import type { MoveRecord } from "./spell-exec/context.js";

/** État partagé du réducteur (variables de module d'origine) : réunies ici car modifiées depuis plusieurs modules. */
export const V: {
  dryState: GameState | null;
  countersActor: PlayerId | undefined;
  /** Les marqueurs sont mis par un coût ou une action de tour, pas par un effet (`avecPoseur`). */
  horsEffet: boolean;
  /** Le permanent qui arrive avec des marqueurs (`marqueursArrivee`). */
  arrivee: CardInstanceId | undefined;
  /** Le permanent que `sacrificePermanent` met au cimetière. */
  sacrifie: CardInstanceId | undefined;
  /** Le terrain qu'un joueur est en train de jouer (305.1) : son arrivée le dit (`enters.jouee`). */
  terrainJoue: CardInstanceId | undefined;
  /** Crafty Cutpurse : sous le contrôle de qui iront les jetons en cours de création (`beneficiaireDesJetons`), par joueur qui les aurait créés. */
  jetonsPour: Record<PlayerId, PlayerId> | undefined;
  /** Numéro de l'événement en cours parmi ceux qu'une même résolution produit l'un après l'autre (`Effect.suite`) : regroupement 603.2c. */
  lot: number;
  moveJournal: MoveRecord[] | null;
  /**
   * 712.21c, 730.3c : pendant une résolution, les permanents fusionnés qu'elle a fait partir : la carte qui garde l'identifiant, sa
   * nouvelle zone et les autres cartes. Ce que l'effet fait ensuite à la première, il le fait à chacune.
   */
  scissions: Map<CardInstanceId, { zone: Zone; autres: CardInstanceId[] }> | null;
  /** Blessures en excès (120.4a) infligées à des permanents par la résolution en cours (« excess damage dealt this way »). */
  excessDamage: number;
  paymentRecorder: { sources: ManaSource[]; cost: string } | null;
  /**
   * Une capacité de mana payante est activée pour payer un autre coût (#1143) : son coût ne prend que le mana déjà en réserve.
   * « auto » : sans demander au joueur lequel.
   */
  paiementImbrique: "auto" | "choisi" | null;
  resolvingTriggerController: PlayerId | undefined;
  treasureManaTapped: number;
  /** 614.5 : les remplacements de pioche en cours d'exécution (`sansCesPioches`). */
  piochesRemplacees: ReadonlySet<string> | undefined;
  /** Moonlit Meditation, Esix : la création de jetons en cours est la première du tour pour ce joueur. */
  premiersJetons: boolean;
  /** Le gain de points de vie en cours vient du lien de vie (702.15b). */
  lienDeVie: boolean;
  /** Gains par lien de vie à donner à la fin de l'effet en cours, par source (`withLiensDeVie`). */
  liensDeVie: Map<string, { playerId: PlayerId; amount: number }> | null;
} = {
  dryState: null,
  countersActor: undefined,
  horsEffet: false,
  arrivee: undefined,
  sacrifie: undefined,
  terrainJoue: undefined,
  jetonsPour: undefined,
  lot: 0,
  moveJournal: null,
  scissions: null,
  excessDamage: 0,
  paymentRecorder: null,
  paiementImbrique: null,
  resolvingTriggerController: undefined,
  treasureManaTapped: 0,
  piochesRemplacees: undefined,
  premiersJetons: false,
  lienDeVie: false,
  liensDeVie: null,
};

/** Joue un terrain (305.1) : son arrivée sait qu'il a été joué, pas mis sur le champ de bataille par un effet. */
export function terrainJoue<T>(id: CardInstanceId, jouer: () => T): T {
  const avant = V.terrainJoue;
  V.terrainJoue = id;
  try {
    return jouer();
  } finally {
    V.terrainJoue = avant;
  }
}
