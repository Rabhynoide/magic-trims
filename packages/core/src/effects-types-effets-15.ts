import type { FiltreCarte, RefNom } from "./effects-types-effets-9.js";
import type { PermanentFilter } from "./effects-types-filtres.js";
import type { Who } from "./effects-types-quantites.js";
import type { GenreDeNom } from "./statics-noms.js";

/**
 * Noms de cartes à la résolution (201.2 à 201.4) : lecture `lecteurs/noms.ts`, exécution `spell-exec/noms.ts`.
 *
 * `nommer` et `prendreNom` fixent « that name », « the chosen name » ; les effets qui suivent portent le nom à venir (`NOM_A_VENIR`), remplacé avant leur exécution
 * (`substituerNom`, `applySpellEffectsInner`).
 */
export type EffectPart15 =
  /** « Choose a nonland card name », « Target player chooses a card name » : choisi à la résolution (608.2d). `garder` : retenu par le permanent (Petrified Hamlet). */
  | { type: "nommer"; genre: GenreDeNom; qui: Who; garder?: true }
  /** « … with the same name as that card » : le nom de cet objet, sans choix ; `main` : une carte choisie dans la main révélée de ce joueur (Lobotomy). */
  | { type: "prendreNom"; de: RefNom | { main: Who; filtre?: FiltreCarte; saufTerrainDeBase?: true; exiler?: true } }
  /** « discards all cards with that name » ; `une` : « discards a card with that name » ; `revelees` : seulement parmi les cartes révélées juste avant. */
  | { type: "defausserNommees"; who: Who; filtre: FiltreCarte; une?: true; revelees?: true }
  /** Legion's End : « reveals their hand and exiles all cards with that name from their hand and graveyard ». */
  | { type: "exilerNommees"; who: Who; filtre: FiltreCarte; /** Hour of Glory : « exiles all cards from it ». */ mainSeule?: true }
  /** Reap Intellect : « You choose up to X nonland cards from it and exile them » (une main révélée). */
  | { type: "exilerDeLaMain"; who: Who; filtre?: FiltreCarte }
  /** Tunnel Vision : révèle jusqu'à la carte du nom choisi ; trouvée, elle va dessus et le reste au cimetière ; sinon la bibliothèque est mélangée. */
  | { type: "chercherLeNomDessus"; target: number; filtre: FiltreCarte }
  /** Bazaar of Wonders : « counter it if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the battlefield ». */
  | { type: "contrerSiNomVu" }
  /** Bonder's Ornament : « Each player who controls a permanent named ~ draws a card. » */
  | { type: "piocherSiControle"; filtre: PermanentFilter; nombre: number }
  /** Hint of Insanity : « discards all nonland cards with the same name as another card in their hand ». */
  | { type: "defausserDoublons"; who: Who }
  /** Nebuchadnezzar : « reveals X cards at random from their hand ». */
  | { type: "revelerAuHasard"; who: Who }
  /** Conundrum Sphinx : « each player chooses a card name. Then each player reveals the top card of their library … ». */
  | { type: "chacunNomme" }
  /** Mindblaze : « Choose … a number greater than 0. Target player reveals their library. If that library contains exactly the chosen number of cards with the chosen name, … ». */
  | { type: "compterDansBibliotheque"; target: number; filtre: FiltreCarte; blessures: number }
  /** Liar's Pendulum : « Target opponent guesses whether a card with that name is in your hand. You may reveal your hand. If you do and your opponent guessed wrong, draw a card. » */
  | { type: "devinerMain"; target: number; filtre: FiltreCarte }
  /** Infernal Tutor, Assembly Hall : « Reveal a card from your hand » : « that card » de la suite. */
  | { type: "revelerDeLaMain"; filtre?: FiltreCarte }
  /** Thought Hemorrhage : « deals 3 damage to that player for each card with the chosen name revealed this way » (leur main vient d'être révélée). */
  | { type: "degatsParCarteEnMain"; target: number; filtre: FiltreCarte; blessures: number }
  /** Grim Reminder : « Each opponent who cast a spell this turn with the same name as that card loses 6 life. » */
  | { type: "perteSiLance"; nom: string; perte: number }
  /**
   * « For each creature you control, search [your / that player's] library for a card with the same name as that creature » (Doubling Chant, Dichotomancy) ;
   * `exilees` : « For each card exiled this way, … all cards with the same name » (Haunting Echoes, Reap Intellect).
   */
  | { type: "chercherMemesNoms"; pour: PermanentFilter | "exilees"; duJoueur?: number; choisis?: number; chez: Who; zones: ("library" | "hand" | "graveyard")[]; filtre?: FiltreCarte; to: "battlefield" | "exile"; tapped?: true; yours?: true };
