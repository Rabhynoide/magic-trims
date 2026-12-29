import type { Effect } from "./effects-types-condition.js";
import type { Amount } from "./effects-types-quantites.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Chapitres de Sagas : lecture `lecteurs/chapitres.ts`, exécution `spell-exec/chapitres.ts`. Tous les choix se font à la résolution (608.2d). */
export type EffectPart13 =
  /**
   * « Each player chooses [N / up to N] … », dans l'ordre du tour à partir du lanceur (101.4), puis une seule action sur l'ensemble : Valefor (« each opponent
   * chooses a creature with the greatest mana value among creatures they control. Return those creatures »), The Horus Heresy (« each player chooses a creature.
   * Destroy each creature chosen this way »), Yangchen (`parmi: "adversaires"`), Fall of the First Civilization (`puis: "garder"` : les autres sont détruits).
   */
  | { type: "chacunChoisit"; qui: "all" | "opponents"; nombre: number; jusqua?: true; filtre: PermanentFilter; parmi: "soi" | "tous" | "adversaires"; plusGrandeMv?: true; puis: "exile" | "hand" | "destroy" | "garder" }
  /**
   * Les cartes exilées avec la source (607.2a) : « Put a card exiled with ~ into its owner's hand » (`nombre`), « Return two cards exiled with ~ to the battlefield
   * under their owners' control and put the rest on the bottom … » (`reste`), « Return ~ and the exiled card to their owner's hand » (`avecSource`), « You may put the
   * exiled card onto the battlefield if it's a creature card. If you don't … hand » (`siCreature`), toutes si `nombre` est absent.
   */
  | { type: "liees"; vers: "hand" | "battlefield"; nombre?: Amount; /** Bag of Devouring : « up to X cards ». */ jusqua?: true; /** Negative Zone Portal : « a card exiled with it at random ». */ hasard?: true; reste?: true; avecSource?: true; siCreature?: true }
  /** The Creation of Avacyn : « Turn the exiled card face up. If it's a creature card, you lose life equal to its mana value. » */
  | { type: "retournerLiee" }
  /** The Aesir Escape Valhalla : « You gain life equal to its mana value » : la carte que l'effet précédent vient d'exiler. */
  | { type: "pvValeurDeLiee" }
  /** All Good Things... : « If all cards exiled with ~ share a card type, … » : ces effets, seulement alors. */
  | { type: "siLieesPartagent"; effets: Effect[] }
  /** The Tale of Tamiyo : « Mill two cards. If two cards that share a card type were milled this way, draw a card and repeat this process. » */
  | { type: "meulerTantQuePartage"; nombre: number }
  /** Long List of the Ents : « Note a creature type that hasn't been noted for ~. When you next cast a creature spell of that type this turn, … » : `texte` avec `TYPE` à la place du type. */
  | { type: "noterType"; texte: string }
  /** Vault 21 : « Reveal up to five nonland cards from your hand. For each … that has the same mana value as another card revealed this way, create a Treasure token. » */
  | { type: "tresorsMemeValeur"; max: number }
  /** The Three Seasons : « Choose three cards in each graveyard. Their owners shuffle those cards into their libraries. » */
  | { type: "melangerDesCimetieres"; nombre: number }
  /** Battle for Bretagard : « Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create a token that's a copy of it. » */
  | { type: "copierJetonsDifferents" }
  /** « Choose a card name » : gardé par la source (`chosenType`) ; `puis` : la capacité retardée de ce tour, avec `NOM` à la place du nom. */
  | { type: "nommerCarte"; puis?: string }
  /** Medomai's Prophecy : « When you cast a spell with the chosen name for the first time this turn, … » : le nom choisi plus tôt par la source. */
  | { type: "retardeAvecNom"; texte: string }
  /** Medomai's Prophecy : « Look at the top card of each player's library. » */
  | { type: "regarderDessusDeChacun" }
  /** Unification : « The owner of up to one target creature draws two cards, then shuffles that creature into their library. » */
  | { type: "piocherPuisMelanger"; target: number; nombre: number }
  /** Assimilation : « Gain control of it and put a +1/+1 counter on it. It's a Borg artifact creature and loses all other creature types. » ; la source s'en souvient. */
  | { type: "assimiler"; target: number }
  /** « Exile the Borg assimilated with ~, then return it to the battlefield under its owner's control. » */
  | { type: "rendreAssimiles" }
  /** Esper Terra : « If it's a Saga, put up to three lore counters on it » : le jeton créé juste avant. */
  | { type: "savoirSurJeton"; max: number }
  /** World War Hulk : « The next red or green creature spell you cast this turn can be cast without paying its mana cost. » */
  | { type: "prochainSortGratuit"; colors: string[]; sorte: string }
  /** Urza Assembles the Titans : les capacités de loyauté de ses planeswalkers s'activent deux fois ce tour. */
  | { type: "loyauteDouble" }
  /** The Bears of Littjara : « Each creature with power 4 or greater you control deals damage equal to its power to that permanent. » */
  | { type: "chacuneMord"; filtre: PermanentFilter; target: number }
  /** The Wrath of Khan : « At the beginning of the next combat this turn, … that creature … » : capacité retardée sur la cible, `texte` la nomme `~`. */
  | { type: "auProchainCombat"; target: number; texte: string }
  /** Ascent of the Worthy : « Choose a creature you control. Until your next turn, all damage that would be dealt to creatures you control is dealt to that creature instead. » (614.9) */
  | { type: "redirigerVersChoisie" }
  /** Vault 101 : « If an Equipment is put onto the battlefield this way, you may attach it to a creature you control. » */
  | { type: "attacherArrive" }
  /** The Argent Etchings : « transform all Incubator tokens you control » (701.28). */
  | { type: "transformerTous"; filtre: PermanentFilter }
  /** Waking the Trolls : « If they control fewer lands than you, create a number of … tokens equal to the difference » : la différence avec le joueur ciblé. */
  | { type: "jetonsDeLaDifference"; target: number; filtre: PermanentFilter; token: import("./effects-types-sorts.js").TokenSpec }
  /** Invasion of the Giants : « you may reveal a Giant card from your hand » : payé = la suite (`reflexive`) a lieu. */
  | { type: "peutReveler"; filtre: PermanentFilter }
  /** Fugitive of the Judoon : « You may exile a Human you control and an artifact you control » : deux permanents différents, un par filtre ; payé = la suite (`ifPaid`). */
  | { type: "peutExilerEnsemble"; filtres: PermanentFilter[] };
