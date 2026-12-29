import type { Amount } from "./effects-types-quantites.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Dés (706) et pile ou face (705) : lecture `lecteurs/des-et-pieces.ts`, exécution `spell-exec/des-et-pieces.ts`. Tous les choix se font à la résolution (608.2d). */
import type { Who } from "./effects-types.js";
export type EffectPart14 =
  /**
   * Plusieurs pièces à la suite, comptées par `flipsWon` / `flipsLost` : « Choose a number between 1 and 5. Flip that many coins » (`entre`), « Choose a number.
   * Flip a coin that many times or until you lose a flip » (`nombre: "choix"`, `jusquaPerdre`), « Flip five coins … that came up heads » (`pileOuFace`, 705.2 : ni gagné ni perdu).
   */
  | { type: "pieces"; nombre: Amount | "choix" | { entre: [number, number] }; jusquaPerdre?: true; pileOuFace?: true }
  /** Yusri : « you may cast spells from your hand this turn without paying their mana costs » (118.9). */
  | { type: "mainGratuite" }
  /** Une phrase « You may … » d'un rang de table ou d'une issue de tirage : le joueur décide, les effets suivants portent `ifPaid`. */
  | { type: "peut"; /** Ley Line : « that player may … » (absent : le contrôleur). */ who?: Who; question?: string }
  /** Six-Sided Die : « It has base toughness 1 until end of turn. » (613.4b) */
  | { type: "baseEndurance"; target: number; toughness: number }
  /** Ydwen Efreet : « remove ~ from combat …. Creatures it was blocking that had become blocked by only this creature this combat become unblocked. » (506.4, 509.1h) */
  | { type: "quitteBlocage" }
  /** Thunderwave : « You may choose a creature. ~ deals 3 damage to each creature not chosen this way. » */
  | { type: "degatsSaufChoisie"; amount: number }
  /** Maddening Hex : « Then attach ~ to another one of your opponents chosen at random. » */
  | { type: "attacherAuHasard" }
  /** Priority Boarding : « reveal the top card of your library. Whenever you reveal a card with mana value less than the result this way, » : la suite est une capacité réflexe (`reflexive.revelee`). */
  | { type: "revelerSousResultat" }
  /** … « you may exile it. If you do, you may play it this turn. » */
  | { type: "exilerRevelee" }
  /** Invert Polarity : « gain control of that spell » (613.1b sur un sort : son contrôleur change ; « you may choose new targets for it », 115.7d). */
  | { type: "controlerSort"; target: number }
  /** Mutalith Vortex Beast : « flip a coin for each opponent you have. For each flip you win, draw a card. For each flip you lose, ~ deals N damage to that player. » */
  | { type: "tirageParAdversaire"; blessures: number }
  /** The Deck of Many Things : « Put a creature card from any graveyard onto the battlefield under your control. When that creature dies, … » (`retarde`, le texte de la capacité retardée, 603.7). */
  | { type: "poserDunCimetiere"; retarde?: string }
  /** « its owner loses the game » : le propriétaire de l'objet de l'événement (104.3e). */
  | { type: "proprietairePerd" }
  /** Myrkul's Edict : « Choose an opponent. That player sacrifices a creature of their choice. » */
  | { type: "adversaireSacrifie"; filtre: PermanentFilter }
  /** Chaos Dragon : « each player rolls a d20. If one or more opponents had the highest result, ~ can't attack those players or planeswalkers they control this combat. » */
  | { type: "chacunLance"; faces: number }
  /** Mana Clash : « You and target opponent each flip a coin. ~ deals N damage to each player whose coin comes up tails. Repeat this process until both … heads on the same flip. » */
  | { type: "duelDePieces"; target: number; blessures: number }
  /** Game of Chaos : la mise double à chaque tirage ; le gagnant du tirage décide de continuer. */
  | { type: "jeuDeMise"; target: number }
  /** Goblin Assassin : « each player flips a coin. Each player whose coin comes up tails sacrifices a creature of their choice. » */
  | { type: "chacunTire"; filtre: PermanentFilter }
  /** Fighting Chance : « For each blocking creature, flip a coin. If you win the flip, prevent all combat damage that would be dealt by that creature this turn. » */
  | { type: "chanceAuCombat" }
  /** Journey to the Lost City : « You may put a land card from among those cards onto the battlefield » (`peut`) ; « Put all permanent cards exiled with ~ onto the battlefield » (`liees`). */
  | { type: "poserExilees"; mot: "land" | "permanent"; peut?: true; liees?: true }
  /** Journey to the Lost City : « … a +1/+1 counter on it for each creature card among those cards » : sur le jeton créé juste avant. */
  | { type: "marqueursParExilee"; mot: "creature" }
  /** Danse Macabre : « Return [up to two / a] creature card(s) put into a graveyard this way to the battlefield under your control. » */
  | { type: "reprendreSacrifiees"; nombre: number; jusqua?: true }
  /** Bamboozling Beeble : « The next time target player would roll one or more dice this turn, instead they roll that many dice plus one and you choose one of those rolls to ignore. » */
  | { type: "deEnPlus"; target: number }
  /** Centaur of Attention : « roll five six-sided dice and store those results on it » (706.8), « you may reroll any number of ~'s stored results » (706.8b). */
  | { type: "garderDes"; nombre: number; faces: number }
  | { type: "relancerDesGardes" }
  /** Celebr-8000 : « For each result of 1, ~ gets +1/+1 …. For each other result, it gains the indicated ability …. If you rolled doubles, it also gains double strike » : `capacites[r]` pour le résultat r. */
  | { type: "desDeCapacites"; capacites: Record<number, string>; doubles: string }
  /** Wand of Wonder : « Each opponent exiles cards from the top of their library until they exile an instant or sorcery card, then shuffles the rest into their library. » */
  | { type: "exilerJusquaSort" }
  /** Skittish Valesk : « turn ~ face down ». */
  | { type: "seRetourne" }
  /** Goblin Lyre : « ~ deals damage to you equal to the number of creatures that opponent or that planeswalker's controller controls. » */
  | { type: "blessuresSelonAdversaire"; target: number }
  /** Lae'zel's Acrobatics : les cartes exilées par le premier effet reviennent sous le contrôle de leur propriétaire, puis sont exilées de nouveau. */
  | { type: "allerRetour" }
  /** Frenetic Sliver : « exile ~ » ; la suite (`delayedAtEnd`) la fait revenir au début de la prochaine étape de fin. */
  | { type: "sexiler" }
  /** Loathsome Troll : « Put this card on top of your library » (depuis le cimetière). */
  | { type: "seRemettreDessus" };
