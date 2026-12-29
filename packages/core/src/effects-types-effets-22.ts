import type { Effect, PermanentFilter, Who } from "./effects-types.js";

/** Blessures de combat : lecture `lecteurs/blessures-de-combat.ts`, exécution `spell-exec/blessures-de-combat.ts`. */
export type EffectPart22 =
  /** Hellcarver Demon : « sacrifice all other permanents you control » (tous sauf la source, en même temps, 701.21a). */
  | { type: "sacrifierLesAutres" }
  /** Etrata, the Silencer : « that player loses the game if they own three or more exiled cards with hit counters on them ». */
  | { type: "perdSiExilees"; who: Who; marqueur: string; nombre: number }
  /** Nature's Will : « tap all lands that player controls ». */
  | { type: "engagerLesSiens"; who: Who; filtre: PermanentFilter }
  /** Isperia the Inscrutable : « choose a card name. That player reveals their hand. If a card with the chosen name is revealed this way, … ». */
  | { type: "nommerPuisReveler"; who: Who; puis: Effect[] }
  /** Kaito, Dancing Shadow ; Zurgo and Ojutai : « you may return one of them to its owner's hand » : une des créatures de l'événement ; `puis` : « If you do, … ». */
  | { type: "rendreUneDuLot"; puis: Effect[] }
  /** Kediss, Super State, Saskia, Harsh Justice : la créature de l'événement (pas la source de la capacité) inflige autant de blessures. */
  | { type: "creatureInflige"; a: "autresAdversaires" | "joueurChoisi" }
  /** Jeskai Infiltrator : « exile it and the top card of your library in a face-down pile, shuffle that pile, then manifest those cards » (701.40). */
  | { type: "pileManifestee" }
  /** Gurzigost, Predatory Focus : « … assign … combat damage this turn as though … weren't blocked » : la source, ou les créatures de ce joueur (611.2c). */
  | { type: "commeNonBloquees"; de: "source" | "tiennes" }
  /** Experimental Lab : « turn that creature face up or put a +1/+1 counter on it » (au choix, à la résolution). */
  | { type: "retournerOuMarqueur" }
  /** Scalpelexis : « that player exiles the top four cards of their library. If two or more of those cards have the same name, repeat this process ». */
  | { type: "exilerTantQueDoublon"; who: Who; nombre: number }
  /** Nettling Nuisance : « the token is goaded for the rest of the game » (les jetons créés pour ce joueur par l'effet précédent). */
  | { type: "provoquePourToujours" }
  /** Neyam Shai Murad : « that player chooses a permanent card in your graveyard, then you put it onto the battlefield under your control ». */
  | { type: "autreChoisitDansTonCimetiere"; who: Who }
  /** Soul Seizer : « transform it. If you do, attach it to target creature that player controls » (712, 303.4). */
  | { type: "transformerEtAttacher"; target: number }
  /** Blim : « each player … discards cards equal to the number of permanents they control but don't own » (`perte` : et perd autant de points de vie d'abord). */
  | { type: "paientLesEmprunts" }
  /** Breath of Fury : « sacrifice it and attach this Aura to a creature you control. If you do, … » : la créature enchantée (303.4). */
  | { type: "souffleDeFureur"; puis: Effect[] }
  /** Willie Lumpkin : « that player may draw a card. If they do, that player can't attack you or permanents you control during their next turn ». */
  | { type: "piocheContreTreve"; who: Who }
  /** Kheru Mind-Eater : « that player exiles a card from their hand face down » (liée à la source, 607.2a). */
  | { type: "exilerDeSaMainCachee"; who: Who }
  /** Master of Predicaments : « choose a card in your hand. That player guesses whether the card's mana value is greater than 4. If the player guessed wrong, you may cast … ». */
  | { type: "devinerValeur"; who: Who; valeur: number }
  /** Yidris : « as you cast spells from your hand this turn, they gain cascade ». */
  | { type: "cascadeDepuisLaMain" }
  /** The Weaver King : « for each opponent, put a creature card from that player's graveyard that was put there from their library this turn onto the battlefield under your control ». */
  | { type: "reanimerMeuleesDeChacun"; filtre: PermanentFilter };
