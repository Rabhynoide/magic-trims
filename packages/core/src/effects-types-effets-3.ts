import type { RegleMana } from "./mana-regle.js";
import type { PhaseSautable } from "./types.js";
import type { ObjetsVote } from "./effects-types-effets-10.js";
import { type Effect, type Unless } from "./effects-types-condition.js";
import { type Amount, type FaceDownAs, type VillainFacing, type Who } from "./effects-types-quantites.js";
import { type TokenSpec } from "./effects-types-sorts.js";
import { type Duration } from "./effects-types-condition.js";
import type { PermanentFilter } from "./effects-types-filtres.js";

/** Une réduction de coût temporaire du lanceur : sorts de ces types (`types` vide : tous), sans ces types, de l'une de ces couleurs. */
export interface TurnCostReduction {
  amount: number;
  types: string[];
  notTypes: string[];
  colors: string[];
  /** Rowan, Scion of War, Will, Scion of Peace : « cost {X} less to cast, where X is … » : le décompte, évalué à la résolution (`amount` le multiplie). */
  x?: import("./statics-types.js").CountSpec;
  /** Hardened Berserker, Kaza, Maelstrom Muse : « the next spell you cast this turn costs … less » : retirée dès qu'un sort qui correspond est lancé. */
  next?: true;
  /** Panoptic Projektor : « the next face-down creature spell ». */
  faceDown?: true;
}

export type EffectPart3 =
  /** Cosima : s'exiler pour voyager (`voyage` à 0). */
  | { type: "voyageStart" }
  /** Cosima, terrain arrivé pendant le voyage : accepter = un marqueur voyage ; refuser = retour avec X marqueurs +1/+1 et X cartes. */
  | { type: "voyage" }
  /** Tezzeret : « You get an emblem with "…" » (une carte « Emblem » en zone de commandement, ses capacités se lisent comme celles d'un permanent). */
  /**
   * `who` : Chandra, Awakened Inferno, « Each opponent gets an emblem with "…" » (chaque joueur reçoit le sien et le contrôle).
   * `untilYourNextTurn` : Jace, Architect of Thought, « Until your next turn, whenever … » : capacité déclenchée retardée à durée (603.7),
   * portée par un objet de la zone de commandement qui disparaît au début du prochain tour du lanceur (`expiresTurnOf`).
   */
  | { type: "emblem"; text: string; /** Zameck Guildmage, War Cadence : une règle de ce tour seulement (jusqu'au nettoyage, 514.2). */ ceTour?: true; /** Brique « sujet » (#846) : qui reçoit l'emblème (sans `who` : le lanceur ; `dealtThisWay` : Chandra, Roaring Flame, « Each player dealt damage this way gets an emblem with "…" »), dans l'ordre des sièges. */ who?: Who; /** Durée : `duration` (« forever » pour un vrai emblème, 114 ; « untilYourNextTurn » : « Until your next turn, whenever … », 603.7c). */ }
  /** `attacking` : « tapped and attacking » (même défenseur que la source) ; `exileEndOfCombat` : « Exile that token at end of combat » (Kari Zev). */
  /** `sizeX` : « create an X/X … token, where X is that spell's mana value » (Shark Typhoon) : valeur de X lue à la résolution. */
  | { type: "token"; count: Amount; token: TokenSpec; tapped: boolean; /** The War Games : « The tokens are goaded for as long as this Saga remains on the battlefield ». */ goadWhileSource?: boolean; sizeX?: Amount; /** « each player creates … », « target player creates … » : les joueurs concernés (sinon le lanceur). */ who?: Who; attacking?: boolean; /** Nature Shields Its Own : « that's blocking that creature » (l'attaquant de l'événement, ou celui que bloque la créature de l'événement : Brimaz ; 506.3e, 509.4). */ blockingEvent?: boolean; /** Soaring Lightbringer : « tapped and attacking that player » (le joueur de l'événement). */ attackingEvent?: boolean; /** Adeline, Endless Foot Assault : « for each opponent, create … that's tapped and attacking that player » : `count` jetons par adversaire, chacun attaquant cet adversaire ; `orPlaneswalker` : « … or a planeswalker they control » (au choix du contrôleur du jeton, 508.4). */ attackingEachOpponent?: { orPlaneswalker?: boolean }; /** Rotted Ones, Lay Siege : « for each opponent, create … token that attacks that player each combat if able » : `count` jetons par adversaire, chacun obligé d'attaquer cet adversaire à chaque combat (508.1d). */ mustAttackEachOpponent?: boolean; exileEndOfCombat?: boolean; /** « They gain haste … » : les jetons créés gagnent la célérité, brique « durée » (sans `duration` : jusqu'à la fin du tour, Sokenzan ; « forever » sans durée écrite, Desert Warfare, 611.2a). */ /** Howlsquad Heavy : « That token attacks this combat if able » (508.1d). */ attacksIfAble?: "turn" | "combat"; gainsHaste?: { duration?: Extract<Duration, "forever"> }; /** Skyclave Apparition : « the exiled card's owner creates an X/X … token, where X is the mana value of the exiled card » (607.2a : cartes exilées par la source). */ exiledOwner?: boolean }
  /** `instead` : « If that spell is countered this way, exile it instead of putting it into its owner's graveyard » (614), ou sur le dessus de la bibliothèque. */
  /** Reverse the Polarity : « Counter all other spells. » (sorts seulement, pas les capacités ; le sort qui résout n'est pas compté). */
  | { type: "counterAllSpells" }
  | { type: "counter"; target: number; /** Green Slime : « If a permanent's ability is countered this way, destroy that permanent » (la source de la capacité contrée, si elle est encore sur le champ de bataille). */ destroySource?: boolean; /** Trickbind (`muette` : ses capacités activées ne peuvent plus l'être ce tour) ; Tishana's Tidebinder (`vide` : perd toutes ses capacités tant que la source est sur le champ de bataille) ; `types` : seulement la source d'un de ces types. */ sourceContree?: { quoi: "muette" | "vide"; types?: string[] }; /** Brique « unless … pays » : « unless its controller pays {3} » (Malevolent Hermit), payeur `targetController`. */ unless?: Unless; instead?: "exile" | "libraryTop" | /** Remand. */ "hand" | /** Spell Crumple. */ "libraryBottom" | /** Hinder : « on your choice of the top or bottom of its owner's library ». */ "topOrBottom" | /** Desertion : « onto the battlefield under your control ». */ "battlefield"; /** « If an artifact or creature spell is countered this way » : le remplacement ne vaut que pour un sort d'un de ces types (`permanent` : ni éphémère ni rituel). */ insteadSi?: string[]; /** Faerie Trickery : « If a non-Faerie spell … » : pas pour ce sous-type. */ insteadSauf?: string; /** Bring the Ending (Corrupted) : « Counter that spell instead if its controller has three or more poison counters » : pas de paiement possible si le contrôleur du sort a au moins N marqueurs. */ noPayIf?: { counter: string; atLeast: number } }
  /** Retirer un sort de la pile sans le contrecarrer : « exile target spell » (Ashiok's Erasure), « return target spell to its owner's hand » (Take It Back). */
  | { type: "spellToZone"; target?: number; /** Mindbreak Trap : tous les sorts ciblés à partir de `target`. */ each?: boolean; /** Krark, the Thumbless : « return that spell to its owner's hand » (le sort de l'événement). */ event?: boolean; to: "exile" | "hand"; /** Smirking Spelljacker : « exile target spell … » : la carte exilée est liée à la source (« exiled with it », 607.2a). */ linked?: boolean }
  /** Garde : contrer le sort ou la capacité qui a déclenché la capacité (« counter that spell or ability »). */
  | { type: "counterTriggering" }
  /** `persist` : le mana reste jusqu'à la fin du tour (Colossal Plow). */
  /** `restrict` : Castle Garenbrig, « Spend this mana only to cast creature spells or activate abilities of creatures » (mana réservé, voir `ManaRestriction`). */
  | { type: "mana"; mana: string[]; persist?: boolean; /** Firebending : « This mana lasts until end of combat ». */ persistCombat?: boolean; restrict?: { subtype: string; abilities: boolean }; /** Qui reçoit le mana (« that player adds … », « each player adds … ») ; absent : le contrôleur. */ who?: Who; /** « Spend this mana only … » (106.6). */ regle?: RegleMana }
  /** Marqueurs sur la source de la capacité (« put a +1/+1 counter on ~ »). */
  /** `times` : multiplicateur (Orchard Elemental : « two +1/+1 counters … for each sprout vote »). */
  /** Forgotten Ancient : « move any number of +1/+1 counters from ~ onto other creatures » : le contrôleur attribue chaque marqueur, un par un (`distributeKey`), ou s'arrête. */
  | { type: "moveCountersFromSelf"; kind: string }
  /** Hydra's Growth : « put a +1/+1 counter on enchanted creature », « double the number of +1/+1 counters on enchanted creature » (le permanent auquel la source est attachée). */
  /** 722.3a : « ~ becomes prepared » (Striding Shotcaller, Yavimaya Bloomsage) : désignation « préparé », copie du sort préparé en exil (722.3c). */
  /** `target` : « Target creature becomes prepared » ; `cesse` : « becomes unprepared » (722.3b). */
  | { type: "becomePrepared"; target?: number; cesse?: true }
  | { type: "counterAttached"; kind: string; count: number; double?: boolean }
  | { type: "counterSelf"; kind: string; count: number; times?: Amount; /** Reluctant Role Model : « put a flying, lifelink, or +1/+1 counter on it » (le genre est choisi à la résolution ; `kind` recommandé). */ choiceKinds?: string[]; /** Fading (702.32a) : « If you can't, sacrifice it. » */ orSacrifice?: boolean; /** Coalition Relic : « remove all charge counters from ~ » (le nombre retiré est noté). */ all?: boolean; /** Évolution (702.100d) : des marqueurs mis ainsi font « évoluer » la source (événement `evolves`). */ evolve?: boolean; /** Clockwork Steed : « Put up to X +1/+0 counters » : le joueur choisit combien (de 0 au maximum possible). */ upTo?: true; /** Clockwork Steed : « This ability can't cause the total number of +1/+0 counters on this creature to be greater than four » : plafond du total après l'ajout. */ maxTotal?: number }
  /** Beseech the Mirror : « if this spell was bargained, you may cast the exiled card without paying its mana cost if its mana value is 4 or less ». */
  | { type: "castExiledFree"; maxMv: number }
  /** Geode Golem : « you may cast your commander from the command zone without paying its mana cost » (la taxe de commandant reste due). */
  | { type: "castCommanderFree" }
  /** Rishkar's Expertise : « You may cast a spell with mana value 5 or less from your hand without paying its mana cost. » (`drawFirst` : la pioche qui précède). */
  /**
   * `maxMv` absent : toute valeur de mana ; `subtype` : West Coast Expansion, « a Hero spell » ; `ifX` : « If X is 5 or more, … »
   * (rien à lancer si X est plus petit).
   */
  /** Everybody Lives! : « Players gain hexproof until end of turn », « Players can't lose life this turn and players can't lose the game or win the game this turn ». */
  | { type: "playersTurnShield"; hexproof?: boolean; cantLoseLife?: boolean; cantLoseGame?: boolean; cantWinGame?: boolean }
  /** Extract Brain : « Target opponent chooses X cards from their hand. Look at those cards. » (le joueur visé choisit, le lanceur les regarde ; `castFromHandFree.fromChosen` suit). */
  | { type: "opponentChoosesHand"; who: Who; count: Amount }
  | { type: "castFromHandFree"; /** Mad Wizard's Lair : « draw three cards and reveal them. You may cast one of them … » : seulement parmi les cartes piochées, révélées. */ drawnOnly?: true; /** Extract Brain : seulement parmi les cartes choisies par l'effet `opponentChoosesHand` précédent. */ fromChosen?: boolean; /** Silent-Blade Oni : « look at that player's hand. You may cast a spell from among those cards » (main vue seulement par le lanceur, tout sort non-terrain si `types` est absent). */ lookOnly?: boolean; /** Mindclaw Shaman : « You may cast an instant or sorcery spell from among those cards without paying its mana cost » (la main révélée de ce joueur ; `types` : types acceptés). */ revealedOf?: Who; types?: string[]; maxMv?: number; subtype?: string; ifX?: number; drawFirst?: Amount; /** The Face of Boe : un sort avec la suspension, pour son coût de suspension (au lieu de gratuit). */ suspendCost?: boolean; /** Power Without Equal : « up to three spells … without paying their mana costs » (lancés l'un après l'autre). */ count?: number; /** I Am Duskmourn : « If you do, abandon this scheme » : appliqués dans la même résolution, seulement si le sort est bien lancé. */ ifCast?: Effect[] }
  /** Beseech the Mirror : « put the exiled card into your hand if it wasn't cast this way ». */
  | { type: "exiledToHandUnlessCast" }
  /** Sower of Discord : « the other chosen player also loses that much life » (le joueur blessé est celui de l'événement). */
  | { type: "otherChosenLoses" }
  /** Amass (701.47) : « amass Orcs 1 » (Orcish Bowmasters) : une Armée reçoit N marqueurs +1/+1 et devient du sous-type donné. */
  /**
   * Habiliter Jace (« empower Jace N », texte de rappel : la mécanique n'est pas encore dans les règles locales) : N marqueurs « loyauté » sur un jeton Jace que vous contrôlez ;
   * sans jeton, on crée d'abord un jeton planeswalker Jace bleu avec « [−1] : regard 1 » et « [−3] : piochez une carte ».
   */
  | { type: "empower"; subtype: string; count: Amount }
  | { type: "amass"; subtype: string; /** Azog : « its controller amasses Goblins X » (ce joueur choisit son Armée). */ who?: Who; /** Shagrat : « amass Orcs X, where X is … ». */ count: Amount }
  /** Enquêter (701.16) : créer un jeton Indice, autant de fois que `count` (Tireless Tracker, « investigate twice ») ; `who` : le joueur qui enquête (« its controller investigates »). */
  | { type: "investigate"; count: Amount; who?: Who }
  /** Incuber N (701.53a) : un jeton Incubateur avec N marqueurs +1/+1 ; `times` : « incubate X twice » (une action par fois). */
  | { type: "incubate"; /** Excise the Imperfect : « its controller incubates X ». */ who?: Who; counters: Amount; times?: number }
  /**
   * Explorer (701.44) : révéler le dessus ; un terrain va en main, sinon la créature reçoit un marqueur +1/+1 et son contrôleur peut mettre la carte au cimetière.
   * `on` : « ~ explores » (la source), « it explores » (la créature de l'événement, à défaut la source), ou une cible (Enter the Unknown).
   */
  | { type: "explore"; on: "self" | "event" | { target: number; /** Toutes les cibles à partir de `target`, l'une après l'autre (701.44d). */ each?: boolean } | /** Hakbal : « each Merfolk creature you control explores » (701.44d). */ { all: PermanentFilter }; /** Jadelight Spelunker : « it explores X times ». */ times?: Amount }
  /** Ascension d'un sort (702.131a) : à la résolution, dix permanents ou plus → bénédiction de la cité (Secrets of the Golden City). */
  | { type: "ascend" }
  /** Sigarda's Splendor : « Then note your life total. » (le total de PV du contrôleur est noté sur la source, `CardInstance.notedLife`). */
  | { type: "noteLife" }
  /** Détenir (701.35) : jusqu'au prochain tour du contrôleur, le permanent ne peut ni attaquer, ni bloquer, ni activer ses capacités (Azorius Arrester). */
  | { type: "detain"; target: number }
  /** Koma, Cosmos Serpent : « Its activated abilities can't be activated this turn » (capacités de mana comprises, jusqu'à la fin du tour). */
  | { type: "noActivationsTurn"; target: number }
  /** Zimone, Mystery Unraveler : « you may turn a permanent you control face up » (choisi à la résolution, 701.40g pour un éphémère / rituel). */
  | { type: "turnFaceUpChoose"; optional: boolean; /** Ugin's Mastery : « a face-down creature ». */ creature?: true }
  /** Hauntwoods Shrieker : « Reveal target face-down permanent. If it's a creature card, you may turn it face up. » */
  | { type: "revealFaceDown"; target: number; mayTurnUpIfCreature: boolean }
  /** Brine Elemental : « each opponent skips their next untap step ». */
  | { type: "skipNextUntap"; who: Who }
  /** Lethal Vapors : « You skip your next turn » (614.10) : ce joueur ne joue pas son prochain tour. */
  | { type: "skipNextTurn"; who: Who; /** Eater of Days : « You skip your next two turns » (1 par défaut) ; Ral Zarek : « their next X turns ». */ tours?: Amount }
  /** Fatigue « Target player skips their next draw step », Blinding Angel (phase de combat), Moment of Silence « … this turn », False Peace « skips all combat phases of their next turn » (500.11, 614.10). */
  | { type: "sautePhase"; who: Who; quoi: PhaseSautable; quand?: "ceTour" | "prochainTour"; /** Fatespinner : « each instance … this turn ». */ toutes?: true }
  /** Conniver (701.50) : piocher, défausser ; si la carte défaussée n'est pas un terrain, marqueur +1/+1 sur la créature (Raffine's Silencer). */
  | { type: "connive"; /** Conniver N (701.50d) : « connives X, where X is … » (Raffine) ; rien du tout si N vaut 0 (701.50e). */ n?: Amount; on: "self" | "event" | { target: number; /** Change of Plans : « each of X target creatures you control connive » (701.50c). */ each?: boolean } | { all: PermanentFilter } | /** Lethal Scheme : « Each creature that convoked ~ connives » (701.50c, l'une après l'autre). */ "convokers" }
  /** Découvrir N (701.57) : exiler jusqu'à une carte non-terrain de valeur de mana N ou moins, la lancer gratuitement ou la prendre en main (Hit the Mother Lode). `who` : « that player discovers ». */
  | { type: "discover"; count: Amount; who?: Who }
  /** Suspecter (701.60) : menace et ne peut pas bloquer (Frantic Scapegoat). `on` : la source, la créature de l'événement, une cible ou la créature enchantée. */
  | { type: "suspect"; on: "self" | "event" | "enchanted" | { target: number }; /** Hot Pursuit : « As long as ~ remains on the battlefield, that creature is also goaded ». */ goadWhileSource?: boolean }
  /** Pile ou face (705) : le contrôleur tire ; « if you win the flip » / « if you lose the flip » lisent le résultat (Chaotic Strike). */
  | { type: "flipCoin"; /** Frenetic Sliver : « If ~ is on the battlefield, flip a coin » : sinon ni tirage, ni issue. */ siEnJeu?: true; /** Odds // Ends : « If it comes up heads » : pile ou face seulement (705.2), `win` = pile. */ pileOuFace?: true; /** Planar Chaos : « that player flips a coin » (le joueur de l'événement déclencheur). */ eventPlayer?: boolean }
  /** Mirror March : « flip a coin until you lose a flip » : le nombre de tirages gagnés va dans `flipsWon` (« for each flip you won »). */
  | { type: "flipUntilLose" }
  /**
   * Affronter un adversaire choisi (Lash Out) : chacun révèle la carte du dessus de sa bibliothèque, puis choisit de la laisser
   * dessus ou de la mettre dessous ; on gagne si sa valeur de mana est plus grande. `optional` : « you may clash ».
   */
  | { type: "clash"; optional?: boolean; /** Marvo : « clash with defending player ». */ avec?: "defending" }
  /** Vote (701.38) : « starting with you, each player votes for grace or condemnation » ; chacun vote à son tour (Magister of Worth). */
  | {
      type: "vote";
      options: string[];
      /** Conseil secret (Mob Verdict), Prisoner's Dilemma : les votes sont exprimés en secret, puis révélés ensemble. */
      secret?: boolean;
      /** « votes for another player » : les options sont les autres joueurs ; `any` : « votes for a player » (soi-même compris). */
      forPlayer?: boolean | "any";
      /** Prisoner's Dilemma : « each opponent secretly chooses » (un choix, pas un vote : pas de vote supplémentaire, 701.38d). */
      voters?: "opponents";
      /** Vault 11 : « votes for up to one creature », Council's Judgment : « votes for a nonland permanent you don't control » (options relevées avant le premier vote). */
      objets?: ObjetsVote;
    }
  /** Vault 11 : « If no creature got votes, each player draws a card. Otherwise, destroy each creature with the most votes or tied for most votes. » */
  | { type: "voteCreatureOutcome" }
  /**
   * Blessures selon les votes (Mob Verdict : « For each vote an opponent received, ~ deals 2 damage to that player and each creature that player controls ») ;
   * Prisoner's Dilemma : `unanimous` (« If each opponent chose silence, ~ deals 4 damage to each of them »), `otherwise` (« … to each opponent who chose silence »).
   */
  /** Stalking Leonin : « secretly choose an opponent » (gardé sur le permanent source, caché aux autres joueurs). */
  | { type: "chooseSecretOpponent" }
  | { type: "voteDamage"; perVote?: { amount: number; creatures: boolean }; unanimous?: Record<string, number>; otherwise?: { option: string; amount: number } }
  /**
   * Choix scélérat (701.55) : « Each opponent faces a villainous choice — A, or B » (Davros, The Dalek Emperor). Chaque joueur concerné choisit
   * une option, dans l'ordre APNAP (701.55d) ; les effets qui suivent portent `villain` (ou un `Who` `{ villain }`) et n'ont lieu que pour qui les a pris.
   * `labels` : le texte anglais de chaque option (montré traduit par l'interface).
   */
  /** « chaos ensues » (701.31 / 901.9b) : les capacités « Whenever chaos ensues » du plan actif (Planechase) ; sans plan, rien. */
  | { type: "chaosEnsues" }
  /** Day of the Moon : « Choose a creature card name, then goad all creatures with a name chosen for this enchantment » (noms gardés sur la source). */
  | { type: "goadChosenName" }
  /**
   * Mettre des cartes sur le champ de bataille face cachée sous son contrôle (708) : la carte de l'événement (Missy : « return it … face down and
   * tapped »), les cartes de créature meulées par l'effet précédent (The Cyber-Controller), les N du dessus de la bibliothèque du joueur de l'événement
   * (Cybership), les cartes de créature exilées avec la source (Death in Heaven). `as` : « They're 2/2 Cyberman artifact creatures ».
   */
  | { type: "faceDownBattlefield"; from: "event" | "milledThisWay" | "exiledWith" | { top: number }; tapped?: boolean; as?: FaceDownAs }
  /** Cyber Conversion : « Turn target creature face down. It's a 2/2 Cyberman artifact creature. » (701.? : retourner face cachée). */
  | { type: "turnFaceDown"; target: number; as?: FaceDownAs }
  /** This Is How It Ends : « they shuffle another creature they own into their library » : chaque joueur concerné choisit une créature qu'il possède. */
  | { type: "shuffleOwnCreature"; who: Who }
  | { type: "villainousChoice"; facing: VillainFacing; labels: [string, string]; /** Combustible Gearhulk : « target opponent may have you A. If the player doesn't, B » : un choix à deux options qui n'est pas un choix scélérat (pas de 701.55c). */ notVillainous?: boolean; /** Archenemy : « target opponent chooses self or others » (option 1 : « self », option 2 : « others »). */ selfOrOthers?: boolean }
  /**
   * Deux tas (Fact or Fiction, Steam Augury) : révéler les N cartes du dessus ; `separator` les sépare en deux tas, l'autre joueur
   * choisit ; le tas choisi va dans la main, l'autre au cimetière ou au-dessous de la bibliothèque. Un adversaire choisi par le contrôleur.
   */
  /** Liliana of the Veil −6 : le lanceur sépare en deux tas les permanents du joueur ciblé, qui sacrifie le tas de son choix. */
  | { type: "separatePermanentsSacrifice"; target: number }
  /** Karn, Scion of Urza : « Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a silver counter on it. » */
  | { type: "revealOpponentPicks"; count: Amount; counter: string }
  /** Karn, Scion of Urza : « Put a card you own with a silver counter on it from exile into your hand. » (le joueur choisit parmi ses cartes exilées qui portent ce marqueur). */
  | { type: "exileCounterToHand"; counter: string }
  | { type: "twoPiles"; count: Amount; separator: "opponent" | "you"; rest: "graveyard" | "bottom" }
  /** Lancer un dé à N faces (706) : « roll a d20 » ; les lignes de table « 1—9 | … » lisent le résultat (Lae'zel's Acrobatics). */
  | { type: "rollDie"; sides: number; /** Wyll's Reversal : « and add the greatest power among creatures you control » (modificateur, 706.2). */ add?: Amount; /** Luck Bobblehead : « Roll X six-sided dice ». */ count?: Amount; /** Iron Mastiff, Berserker's Frenzy : « ignore all but the highest roll » (706.6). */ garder?: "max"; /** The Deck of Many Things : « and subtract … » : `add` est retranché. */ moins?: true; /** Les cinq « Endeavor » : « Roll two d6 and choose one result » : le résultat choisi, puis « the other result ». */ choisir?: true; /** Mr. House : « plus an additional six-sided die for each mana from Treasures spent to activate this ability ». */ plusTreasureMana?: boolean }
  /** Delina : « You may roll again » (706.3c) : relancer le même dé, avec les mêmes modificateurs, et relire la table. */
  | { type: "rollAgain"; optional?: boolean }
  /** Tevesh Szat, Doom of Fools −10 : « Put all commanders from the command zone onto the battlefield under your control. » (903.3). */
  | { type: "commandersFromCommandZone" }
  /**
   * Karn, the Great Creator −2 : « You may reveal an artifact card you own from outside the game or choose a face-up artifact card you own in exile.
   * Put that card into your hand. » : seulement la carte en exil (Commander n'a pas de réserve, 400.11a, 903.11).
   */
  | { type: "ownExiledToHand"; types: string[] }
  /**
   * Grist, the Hunger Tide : « …, then mill a card. If an Insect card was milled this way, put a loyalty counter on ~ and repeat this process. » :
   * reprend la résolution à l'effet `from` (le « processus » : ici toute la capacité) tant que sa condition tient (`ifThisWay`).
   */
  | { type: "repeatProcess"; from: number }
  /**
   * Calamity, Galloping Inferno : « choose a nonlegendary creature that saddled it this turn and create a tapped and attacking token that's a copy of it.
   * Sacrifice that token at the beginning of the next end step. Repeat this process once. » (`times` : 2).
   */
  | { type: "copySaddler"; times: number }
  /**
   * Radiant Performer : « Copy that spell or ability for each other permanent or player the spell or ability could target.
   * Each copy targets a different one of those permanents and players. »
   */
  | { type: "copyForEachOtherTarget"; target: number }
  /** Peupler (701.30) : créer un jeton copie d'un jeton de créature que l'on contrôle, choisi à la résolution (Rootborn Defenses). */
  | { type: "populate"; /** Ghired : « The token enters tapped and attacking » (508.4). */ attacking?: true }
  /**
   * The Pieces Are Coming Together : « Artifact spells you cast this turn cost {2} less to cast » : une réduction de coût du lanceur,
   * jusqu'à la fin du tour (effet continu d'un sort ou d'une capacité résolus, 611.2).
   */
  | { type: "costReductionTurn"; reduction: TurnCostReduction };
