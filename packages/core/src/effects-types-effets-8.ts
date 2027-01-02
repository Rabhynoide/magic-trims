import type { ManaRemplace } from "./mana-engage.js";
import type { PlayerBan } from "./types.js";
import type { ManaTapEffect } from "./mana.js";
import { type Amount, type BorneMv, type Who } from "./effects-types-quantites.js";
import { type PermanentFilter } from "./effects-types-filtres.js";
import { type CopyExcept, type TokenSpec } from "./effects-types-sorts.js";
import { type Effect } from "./effects-types-condition.js";
import type { StaticCondition } from "./statics-types.js";
import { type EffectPart1 } from "./effects-types-effets-1.js";
import { type EffectPart2 } from "./effects-types-effets-2.js";
import { type EffectPart3 } from "./effects-types-effets-3.js";
import { type EffectPart4 } from "./effects-types-effets-4.js";
import { type EffectPart5 } from "./effects-types-effets-5.js";
import { type EffectPart6 } from "./effects-types-effets-6.js";
import { type EffectPart7 } from "./effects-types-effets-7.js";
import { type EffectPart10 } from "./effects-types-effets-10.js";
import { type EffectPart9 } from "./effects-types-effets-9.js";
import { type EffectPart11 } from "./effects-types-effets-11.js";
import { type EffectPart12 } from "./effects-types-effets-12.js";
import { type EffectPart13 } from "./effects-types-effets-13.js";
import { type EffectPart14 } from "./effects-types-effets-14.js";
import { type EffectPart15 } from "./effects-types-effets-15.js";
import { type EffectPart16 } from "./effects-types-effets-16.js";
import { type EffectPart17 } from "./effects-types-effets-17.js";
import { type EffectPart18 } from "./effects-types-effets-18.js";
import { type EffectPart19 } from "./effects-types-effets-19.js";
import { type EffectPart21 } from "./effects-types-effets-21.js";
import { type EffectPart22 } from "./effects-types-effets-22.js";
import { type EffectPart23 } from "./effects-types-effets-23.js";
import { type EffectPart26 } from "./effects-types-effets-26.js";
import { type EffectPart24 } from "./effects-types-effets-24.js";
import { type EffectPart25 } from "./effects-types-effets-25.js";
import { type EffectPart28 } from "./effects-types-effets-28.js";
import { type EffectPart29 } from "./effects-types-effets-29.js";
import { type EffectPart33 } from "./effects-types-effets-33.js";
import { type EffectPart34 } from "./effects-types-effets-34.js";
import { type EffectPart35 } from "./effects-types-effets-35.js";
import { type EffectPart36 } from "./effects-types-effets-36.js";
import { type EffectPart37 } from "./effects-types-effets-37.js";
import { type EffectPart38 } from "./effects-types-effets-38.js";
import { type EffectPart39 } from "./effects-types-effets-39.js";
import { type EffectPart40 } from "./effects-types-effets-40.js";
import { type EffectPart41 } from "./effects-types-effets-41.js";
import { type EffectPart42 } from "./effects-types-effets-42.js";
import { type EffectPart43 } from "./effects-types-effets-43.js";
import { type EffectPart44 } from "./effects-types-effets-44.js";
import { type EffectPart45 } from "./effects-types-effets-45.js";
import { type EffectPart46 } from "./effects-types-effets-46.js";
import { type EffectPart30 } from "./effects-types-effets-30.js";
import { type EffectPart31 } from "./effects-types-effets-31.js";
import { type EffectPart32 } from "./effects-types-effets-32.js";
import { type EffectPart27 } from "./effects-types-effets-27.js";
import { type EffectPart20 } from "./effects-types-effets-20.js";

export type EffectPart8 =
  /** Desecration Demon : « any opponent may sacrifice a creature of their choice. If a player does, tap this creature and put a +1/+1 counter on it » (chaque adversaire décide, un par un ; la suite n'a lieu qu'une fois). */
  | { type: "opponentsMaySacrifice"; filter: PermanentFilter; tapSelf?: boolean; counterOnSelf?: string }
  /**
   * My Forces Are Innumerable : « they may sacrifice two creatures of their choice. If they do, abandon this scheme. » : les joueurs désignés
   * (pendant un tour partagé, toute l'équipe du joueur actif) peuvent, l'un après l'autre, sacrifier `count` permanents ; si l'un le fait, la suite
   * (`ifPaid`) a lieu et on ne demande plus aux autres.
   */
  | { type: "playersMaySacrifice"; who: Who; filter: PermanentFilter; count: number }
  /**
   * Bow to My Command : « they may tap any number of untapped creatures they control with total power 8 or greater. If they do, … » : les joueurs
   * désignés (pendant un tour partagé, toute l'équipe, qui met ses créatures en commun) ; rien n'est engagé si la force totale n'est pas atteinte.
   */
  | { type: "playersMayTapPower"; who: Who; power: number }
  /**
   * Know Evil : « until your next turn, up to one target opponent can't attack with creatures, up to one target opponent can't cast creature
   * spells, … » : `whats[i]` vise la cible `targets[i]`. S'il y a moins de cibles que d'interdictions, le contrôleur les répartit à la résolution.
   */
  /** Épique (702.50a) : le contrôleur ne peut plus lancer de sort ; à chacun de ses entretiens, le sort est copié sans sa capacité épique. */
  | { type: "epique" }
  | { type: "banPlayers"; targets: number[]; whats: PlayerBan[] }
  /** My Will Is Irresistible : le contrôleur choisit jusqu'à `max` permanents qu'il ne contrôle pas, l'adversaire ciblé en choisit un, le contrôleur prend les autres. */
  | { type: "gainChosenExceptOne"; target: number; max: number; filter: PermanentFilter }
  /** Running Is Useless : « choose any number of creatures with different mana values. Destroy those creatures. » */
  | { type: "destroyDifferentMv"; filter: PermanentFilter }
  /** Nature Demands an Offering : pour chaque type, l'adversaire ciblé choisit un permanent que le contrôleur n'a pas et le met sur la bibliothèque de son propriétaire, qui mélange à la fin. */
  | { type: "chosenToLibraryTop"; target: number; types: string[] }
  /** Dance, Pathetic Marionette : chaque adversaire révèle jusqu'à une carte de ce type ; le contrôleur en met une sur le champ de bataille, toutes les autres vont au cimetière. */
  | { type: "revealUntilEachPick"; cardType: string }
  /** Your Nightmares Are Delicious : « if fewer than three cards were discarded this way, you draw three cards ». */
  | { type: "drawIfFewDiscarded"; fewerThan: number; count: number }
  /** I Call on the Ancient Magics : chaque autre joueur cherche `others` carte(s) et les révèle, puis le contrôleur en cherche `you` ; chacun mélange. */
  | { type: "searchHands"; others: number; you: number }
  /** Only I Know What Awaits : pour chaque type de carte parmi les permanents adverses, une carte de permanent de ce type, de la main au champ de bataille. */
  | { type: "putFromHandPerType" }
  /** Chaos Is My Plaything : chaque joueur révèle jusqu'à une carte de permanent, la met sur le champ de bataille et le reste dessous au hasard. */
  | { type: "eachRevealPermanent" }
  /** I Am Never Alone : un jeton copie de son commandant (où qu'il soit), sauf qu'il n'est pas légendaire. */
  | { type: "copyCommander"; except?: CopyExcept }
  /** Your Own Face Mocks You : un jeton copie de chaque cible à partir de `first`, puis assez de jetons `fill` pour que `total` jetons aient été créés. */
  | { type: "copyTargetsFill"; first: number; total: number; fill: Effect }
  /** The Dead Shall Serve : les cartes de cimetière ciblées arrivent sous le contrôle du lanceur ; `attackOwner` : elles attaquent leur propriétaire à chaque combat si possible (508.1d). */
  | { type: "reanimateTargets"; first: number; /** Sepulchral Primordial : « for each opponent, you may put … » : le joueur choisit pour chaque carte, à la résolution. */ may?: true; attackOwner?: boolean; /** Afterlife from the Loam : « They're Zombies in addition to their other types » (couche 4). */ creatureTypes?: string[] }
  /** My Laughter Echoes : « set that scheme in motion again » (la machination de l'événement, encore face visible). */
  | { type: "setSchemeAgain" }
  /** Plots That Span Centuries : « the next time you would set a scheme in motion, set three schemes in motion instead ». */
  | { type: "tripleNextScheme" }
  /** A Display of My Dark Power : « until your next turn, whenever a player taps a land for mana, … » (capacité de mana déclenchée, 605.1b). */
  | { type: "manaTapUntilNextTurn"; effect: ManaTapEffect }
  /** « Until end of turn, if you tap a land for mana, it produces {U} instead … » (Deep Water), « Until end of turn, whenever you tap a Mountain for mana, add an additional {R} » (Molten Tide). `choisirCouleur` : Hall of Gemstone, le joueur de l'événement choisit d'abord la couleur. */
  | { type: "manaEngageCeTour"; effect?: ManaTapEffect; remplace?: ManaRemplace; choisirCouleur?: true }
  /** Choose Your Demise : les cartes du dessus séparées en un tas face cachée et un tas face visible ; un adversaire choisit celui qui va dans la main, le reste va dessous. */
  | { type: "facePiles"; count: number; /** Riddles in the Dark : l'autre tas va au cimetière (sinon au-dessous de la bibliothèque). */ rest?: "graveyard" }
  /** You Live Only Because I Will It : « redistribute any number of life totals » (119.7, 119.8) : chaque joueur (ou équipe) touché reçoit l'un des totaux. */
  | { type: "redistributeLife" }
  /** Choose Your Champion : l'adversaire ciblé choisit un joueur ; seuls lui et le contrôleur peuvent lancer des sorts et attaquer jusqu'au prochain tour du contrôleur. */
  | { type: "chooseChampion"; target: number }
  /** Imprison This Insolent Wretch : « When you set this scheme in motion, choose an opponent » : l'adversaire choisi à la résolution, gardé sur la source (`chosenPlayers`). */
  | { type: "chooseOpponentForSource" }
  /** Tide of War : « each blocking creature is sacrificed by its controller » / « each blocked creature … » (les créatures en train de bloquer / bloquées dans le combat). */
  | { type: "sacrificeBlockCreatures"; which: "blocking" | "blocked" }
  /** Goblin Traprunner : « Flip three coins » (705) : le nombre de tirages gagnés sert à « for each flip you win ». */
  | { type: "flipCoins"; count: number }
  /** Fiery Gambit : « Flip a coin until you lose a flip or choose to stop flipping » : le joueur choisit de continuer après chaque tirage gagné. */
  | { type: "flipCoinsUntilLose" }
  /** Fiery Gambit : « If you lose a flip, ~ has no effect » : plus aucun effet du sort après un tirage perdu. */
  | { type: "noEffectIfFlipLost" }
  /** Rakdos, the Showstopper : « flip a coin for each creature that isn't a Demon, Devil, or Imp » (un tirage pile ou face par permanent du filtre, 705.2 : sans gagnant). */
  | { type: "flipCoinEach"; filter: PermanentFilter }
  /** « Destroy each creature whose coin comes up tails » : suite de `flipCoinEach`. */
  | { type: "destroyCoinTails" }
  /** « Flip a coin. If you lose the flip, ~ deals 3 damage to you. » */
  | { type: "coinFlipDamage"; amount: number }
  /** « Shuffle ~ and your graveyard into their owner's library. » */
  | { type: "shuffleSelfAndGraveyard" }
  | { type: "exileGraveyards" }
  /** Arcane Bombardment, Kefka : « exile an instant or sorcery card at random from your graveyard », « … from each opponent's graveyard » (706 : au hasard, dans chaque cimetière). */
  | { type: "exileRandomGraveyard"; who: Who; /** `all` : Mizzix's Mastery surchargée, toutes les cartes qui conviennent (sans hasard). */ count: number | "all"; filter: FiltreLancerGratuit }
  /** Relic of Progenitus : « Target player exiles a card from their graveyard » ; Obscura Confluence : « … returns a creature card from their graveyard to their hand » (choix du joueur). */
  | { type: "playerGraveyardChoose"; who: Who; types: string[]; to: "exile" | "hand" }
  /** Bojuka Bog : « exile target player's graveyard » (le cimetière d'un joueur ciblé). */
  | { type: "exileGraveyard"; who: Who }
  /** « Each opponent mills cards equal to the number of cards in their hand. » */
  | { type: "mill"; who: Who; count: Amount | "theirHand"; /** Lord Xander : « mills half their library, rounded down » : la moitié de la bibliothèque de chaque joueur, à la place de `count` (107.1a). */ moitie?: "up" | "down" }
  /** « Untap up to three lands. » (les terrains engagés du lanceur, choisis d'office) */
  | { type: "untapLands"; count: number }
  /** White Plume Adventurer : « Untap a creature you control. » (aucune cible : le contrôleur choisit à la résolution, 608.2d). */
  | { type: "untapChosen"; filter: PermanentFilter }
  /** Magnetic Mountain, Mudslide, Thelon's Curse : « that player may choose any number of tapped … creatures they control and pay {N} for each creature chosen this way. If the player does, untap those creatures. » (le joueur de l'événement choisit et paie ; `cost` : le coût par créature). */
  | { type: "untapPaying"; filter: PermanentFilter; cost: string }
  /** Jeton prédéfini : Treasure, Food, Clue, Blood, Vibranium. */
  | { type: "namedToken"; name: string; /** Witch's Oven : « if the sacrificed creature's toughness was 4 or greater, create two Food tokens instead ». */ siSacrifiee?: { endurance: number; nombre: number }; count: Amount; tapped: boolean; who?: Who; /** My Wealth Will Bury You : « If they control fewer than four …, create four Treasure tokens instead » : au moins ce nombre. */ atLeast?: number; /** Tireless Provisioner : « create a Food token or a Treasure token » (le joueur choisit à la résolution). */ orName?: string; /** The Third Doctor : « create your choice of a Clue token, a Food token, or a Treasure token ». */ orNames?: string[] }
  /**
   * Rôles (111.10j-r, 303.7) : « Create a Wicked Role token attached to up to one target creature you control » (Witch's Mark).
   * `host` : l'hôte du jeton Aura : une cible (indice), « it / that creature » (la créature de l'événement, sinon la source : Cursed Courtier),
   * ou chaque permanent correspondant au filtre (Asinine Antics : « For each creature your opponents control, … attached to that creature »).
   */
  | { type: "roleToken"; role: string; host: { target: number } | "it" | { each: PermanentFilter }; /** The Rani : jeton Aura nommé (« named Mark of the Rani »), ses couleurs et son texte (pas un Rôle). */ custom?: { colors: string[]; text: string } }
  /** « Create a token that's a copy of target Elemental you control. » */
  /** Lim-Dûl's Vault : « Look at the top five cards of your library. As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any order. » */
  | { type: "lookRepeatPay"; count: number; life: number }
  /** Scroll Rack : « Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order. » (l'ordre = celui du choix, la première carte choisie au-dessus). */
  | { type: "handSwapTop" }
  /** Valakut Awakening : « Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one. » */
  | { type: "handToBottomDraw"; plus: number }
  /** Rhys the Redeemed : « For each creature token you control, create a token that's a copy of that creature. » */
  | { type: "copyEach"; filter: PermanentFilter; /** « Those tokens gain haste » (durée : `duration`). */ haste?: boolean; /** Clone Legion : « each creature target player controls » : le n° de la cible joueur. */ of?: number }
  | { type: "copyTarget"; target: number; /** Echoing Assault : « tapped and attacking that player » (le joueur de l'événement, sans choix). */ contreLui?: true; /** Hazel, Krothuss : « If that token is a Squirrel, instead create two … » : un autre nombre si le modèle a l'un de ces sous-types. */ siSousType?: { sousTypes: string[]; nombre: number }; /** « That token gains haste until end of turn ». */ gainsHaste?: boolean; /** Elminster's Simulacrum : « for each opponent, … a copy of up to one target … » : toutes les cibles à partir de `target`. */ each?: boolean; except?: CopyExcept; /** Rite of Replication kické : « five of those tokens » ; « create X tokens that are copies of target … » : X. */ count?: Amount; /** Satya : « create a tapped and attacking token that's a copy of … » (508.4 : sans être déclaré attaquant). */ attacking?: boolean; /** Romana II : « create a tapped token that's a copy of … ». */ tapped?: boolean }
  /** Council of Reeds : « create a token that's a copy of ~ » (copie de la source, même si elle a quitté le champ de bataille : dernières informations connues, 608.2h). */
  | { type: "copySelf"; haste?: boolean; except?: CopyExcept; /** Escouade (702.157a) : « for each time its squad cost was paid ». */ count?: Amount }
  /** Grothama : « each player draws cards equal to the amount of damage dealt to Grothama this turn by sources they controlled ». */
  | { type: "drawPerDamage" }
  /** Grothama : « have it fight [celui qui donne la capacité] » : la source de la capacité et cet objet (701.14). */
  | { type: "fightGiver"; donneur: string; may?: true }
  /** « It fights target creature » : chacune inflige à l'autre des blessures égales à sa force. */
  | { type: "fight"; a: number; b: number; /** T'Pring : « you may have the chosen creatures fight each other » (choix à la résolution). */ may?: true }
  /** Ezuri's Predation : « Each of those tokens fights a different one of those creatures » : chaque jeton créé par l'effet précédent affronte une créature différente du groupe `filter` (choisie par le lanceur à la résolution). */
  | { type: "tokensFightDifferent"; filter: PermanentFilter }
  /** Brash Taunter : « ~ fights another target creature » : la source (permanent de la capacité, ou le sort lui-même s'il est sur le champ) se bat. */
  | { type: "fightSelf"; b: number; /** Frontier Siege : « Whenever a creature you control with flying enters, you may have it fight target creature you don't control » (la créature de l'événement, pas la source). */ event?: boolean; /** Cartouche of Strength : « enchanted creature fights target creature » (le permanent auquel la source est ou était attachée, 608.2h). */ attached?: boolean }
  /**
   * Rabid Bite : « Target creature you control deals damage equal to its power to target creature you don't control. »
   * (pas de riposte, contrairement à `fight`). `trampleExcess` (Ram Through) : si `a` a le piétinement, le surplus va au contrôleur de `b`.
   */
  /** Missy : « Each artifact creature you control deals 1 damage to that opponent » : chaque créature est la source de ses blessures (`to` : le joueur de l'événement ou une cible joueur). */
  /** `eventCreature` : Sarkhan the Masterless, « each Dragon you control deals 1 damage to that creature » (la créature de l'événement). */
  | { type: "eachDealsDamage"; filter: PermanentFilter; amount: number; to: "event" | "eventCreature" | number }
  /** Garruk Relentless : « That creature deals damage equal to its power to him. » (la cible `a` blesse la source). */
  | { type: "biteSelf"; a: number; /** Goblin Tinkerer : « That artifact deals damage equal to its mana value to this creature » (valeur de mana, même si l'objet a quitté le champ de bataille). */ stat?: "toughness" | "manaValue"; /** Form of the Dinosaur : « That creature deals damage equal to its power to you ». */ toYou?: boolean; /** Living Inferno : « Each of those creatures deals damage equal to its power to this creature » (toutes les cibles à partir de `a`, en même temps). */ each?: boolean }
  /** Word of Blasting, Kaervek's Purge, Cinder Cloud, Refuse : « ~ deals damage equal to … to that creature's controller » (le contrôleur de la cible `of` au début de la résolution). */
  | { type: "damageControllerOf"; of: number; amount: Amount }
  /** Backlash : la créature ciblée (`a`) inflige des blessures égales à sa force à son contrôleur. */
  | { type: "biteController"; a: number }
  /** Special Move : « Then sacrifice it. » après une morsure : la créature ciblée, si on la contrôle encore (701.21a). */
  | { type: "sacrificeTarget"; target: number }
  | { type: "bite"; a: number; b: number; trampleExcess?: boolean; /** Punishing Punch : « twice its power ». */ times?: number; /** Sea Gate Stormcaller : « If this creature was kicked, copy that spell twice instead » (nombre de copies si la source a été kickée). */ timesKicked?: number }
  /** Tangle Angler : « Target creature blocks ~ this turn if able » (règle 509.1c). */
  | { type: "forceBlock"; target: number; /** « this combat », pas « this turn ». */ ceCombat?: true; /** Fighter Class : « blocks it this combat if able » : l'attaquant est la créature de l'événement (et non la source). */ attackerIsEvent?: boolean; /** Monstrous Step : « Up to one other target creature blocks it this turn » : l'attaquant est une cible (son numéro). */ attaquant?: number }
  /**
   * Prolifération (701.27) : le contrôleur choisit autant de permanents et/ou de joueurs qu'il veut parmi ceux qui ont un marqueur,
   * puis chacun reçoit un marqueur de plus de chaque type déjà présent (Bloom Hulk, Contagion Clasp).
   */
  /** 701.27. Expansion Algorithm : « Proliferate X times » (`times`, un choix par prolifération). */
  | { type: "proliferate"; times?: Amount }
  /**
   * Voyage dans le temps (701.56a) : pour chaque permanent que l'on contrôle avec un marqueur de temps et chaque carte suspendue que l'on possède,
   * en mettre ou en retirer un, au choix (Time Beetle, All of History, All at Once). Une action par effet (« three times » : trois effets).
   */
  | { type: "timeTravel" }
  /** Rory Williams : « exile it with three time counters on it. It gains suspend. » (le sort lancé, encore sur la pile). */
  | { type: "exileEventSpell"; timeCounters: number; gainSuspend?: boolean }
  /** Clockspinning : « Choose a counter on target permanent or suspended card. Remove that counter … or put another of those counters on it. » */
  | { type: "counterTweak"; target: number }
  /** Amy Pond : « choose a suspended card you own and remove that many time counters from it ». */
  | { type: "removeTimeSuspended"; amount: Amount }
  /** « Exile ~ » dans la capacité d'un permanent : la source est exilée si elle est encore sur le champ de bataille. */
  | { type: "exileSelfPermanent" }
  /** The Foretold Soldier : « Exile it face down. It becomes foretold. » : la source quitte le champ de bataille face cachée, lancée plus tard pour son coût de présage (702.143). */
  | { type: "exileSelfForetold" }
  /**
   * The Day of the Doctor IV : « Choose up to three Doctors. You may exile all other creatures. If you do, this Saga deals 13 damage to you. »
   * Choix des créatures gardées (`subtype`, `max`), puis oui / non ; `damage` : blessures infligées au contrôleur si l'exil a lieu.
   */
  | { type: "chooseKeepExileOthers"; subtype: string; max: number; damage: number }
  /**
   * Cartes exilées par l'effet précédent (`exiledThisWay`) : des marqueurs de temps (`count` ou leur valeur de mana), et la suspension
   * (Ecstatic Beauty : « Put four time counters on each of those cards that has suspend » ; The Parting of the Ways : « For each nonland card
   * exiled this way, put a number of time counters on that card equal to its mana value. If it doesn't have suspend, it gains suspend. »).
   */
  | { type: "timeCountersExiled"; count: number | "mv"; onlySuspend?: boolean; nonland?: boolean; gainSuspend?: boolean }
  /**
   * The Wedding of River Song, The Eleventh Doctor : « you may exile a [nonland] card from your hand with a number of time counters on it
   * equal to its mana value » ; `who` : « Then target opponent does the same » ; `gainSuspend` : « Cards exiled this way that don't have suspend gain suspend ».
   */
  | { type: "exileFromHandTime"; nonland?: boolean; who: "you" | { target: number }; gainSuspend?: boolean }
  /** Pistus Strike, Fynn : « Its controller gets a poison counter », « that player gets two poison counters ». */
  | { type: "poison"; who: Who; count: Amount; /** Vraska, Betrayal's Sting : « if target player has fewer than nine poison counters, they get a number of poison counters equal to the difference » : complète jusqu'à ce total. */ jusqua?: number }
  /** Fight for the Throne : « When that creature dies this turn, if you control your commander, you become the monarch. » */
  | { type: "monarchIfDies"; target: number; ifCommander: boolean }
  /** King Solomon's Frogs : « for each opponent, exile up to one target permanent that player controls with mana value 3 or greater. For each permanent exiled this way, its controller draws a card. » */
  | { type: "exileTargets"; first: number; draw: boolean; /** Brago : « exile any number of target nonland permanents you control, then return those cards to the battlefield under their owner's control » (blink de toutes les cibles à la fois). */ thenReturn?: boolean; /** Gandalf, Shadow's Foe : « … then return them to the battlefield tapped ». */ tapped?: true; /** Curse of the Swine : « For each creature exiled this way, its controller creates a 2/2 green Boar creature token. » */ tokenForController?: TokenSpec; /** Soul of Emancipation : « For each of those permanents, its controller creates … » : même s'il n'a pas été détruit (indestructible). */ jetonToujours?: true; /** The Parting of the Ways : « destroy up to one target … » par adversaire. */ destroy?: boolean; /** Grasp of Fate : « … until ~ leaves the battlefield » (610.3). */ untilLeaves?: boolean }
  /** Kimoyo Beads : « Exile ~, then return it to the battlefield under its owner's control. » */
  | { type: "blinkSelf"; /** « …, then return her to the battlefield transformed under her owner's control » (Liliana, Heretical Healer : 712.14a, face arrière ; « If you do » suit, `ifPaid`). */ transformed?: boolean }
  /** « Monstrosity 1 » : si elle n'est pas monstrueuse, N marqueurs +1/+1 et elle le devient. */
  /** Maester Seymour : « Monstrosity X, where X is the number of counters among creatures you control » (`x` : la quantité, lue à la résolution). */
  | { type: "monstrosity"; count: number; x?: Amount }
  /** The Soul Stone : « Harness ~ » (701.64a) : « si ce permanent n'est pas exploité, il le devient » (active ses capacités « ∞ — »). */
  | { type: "harness" }
  /**
   * Braids, Arisen Nightmare : « each opponent may sacrifice a permanent of their choice that shares a card type with it [le permanent sacrifié par le coût]. For each opponent who doesn't,
   * that player loses 2 life and you draw a card » : chaque adversaire choisit à son tour (APNAP) ; les sacrifices ont lieu ensemble, puis les pertes de PV et les pioches.
   */
  | { type: "sacrificeSharedOpponents"; life: number; draw: number }
  /** Gwenom : « until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library » ; `lifeForMv` : « If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost ». */
  | { type: "playTopThisTurn"; lifeForMv?: true }
  /** Helm of the Host : « create a token that's a copy of equipped creature, except the token isn't legendary. That token gains haste. » */
  | { type: "copyEquipped"; nonLegendary: boolean; haste?: boolean }
  /**
   * « copy it » / « copy this spell » dans une capacité « When you cast this spell » : copies du sort source sur la pile.
   * `perCommanderCast` : une copie par lancement de votre commandant depuis la zone de commandement (Hatut Zeraze) ;
   * `newTargets` : « You may choose new targets for the copy ».
   */
  /** `once` : « Do this only once each turn » (Cosmic Crucible : une seule copie par tour). */
  /** `perSpellCast` : Tempête (702.40), une copie par sort lancé avant celui-ci ce tour-ci. */
 | { type: "copySpell"; /** Repeated Reverberation : « copy that spell twice » ; Photon Blast Barrage : « copy it X times ». */ times?: Amount; /** Hive Mind : « each other player copies that spell » (tous sauf le lanceur) ; Bonus Round : « that player copies it » : qui copie (et contrôle sa copie). */ copieurs?: "event" | "autres"; /** « each other player may copy » (Curse of Echoes), « up to one target opponent may also copy » (Parnesse) : chaque copieur décide à la résolution. */ facultatif?: true; /** Thousand-Year Storm : « for each other instant and sorcery spell you've cast before it this turn » (`avant`) ; Show of Confidence : « … you've cast this turn » (compté à la résolution). */ parSortLance?: { types: string[]; avant?: true }; /** Shiko and Narset : « copy that spell if it targets a permanent or player » ; « If you don't copy a spell this way » se lit ensuite `ifPaid: false`. */ siCible?: true; /** Démonstration (702.144a) : « choose an opponent to also copy it » : la copie de cet adversaire (choisi, numéro de la cible). */ forPlayer?: number; /** Démonstration (702.144a) : « If you do, choose an opponent to also copy it » : l'adversaire est choisi à la résolution, après la première copie. */ chooseOpponent?: boolean; perCommanderCast?: boolean; perSpellCast?: boolean; /** Tempête funèbre (702.69a) : une copie par permanent mis au cimetière depuis le champ de bataille ce tour. */ parMisAuCimetiere?: true; /** Réplique (702.56a) : une copie par paiement du coût de réplique. */ perReplicate?: boolean; newTargets?: boolean; once?: boolean; /** Storm of Saruman : « copy it, except the copy isn't legendary » (707.9). */ except?: CopyExcept; /** Nalfeshnee : « If it's a permanent spell, the copy gains haste and "…" » : mots-clés et capacités gardés par le permanent que la copie devient (400.7a). */ permanentGains?: { keywords: string[]; abilities?: string[] } }
  /** Feather : une copie du sort de l'événement pour chacune des X créatures choisies (X payé), chaque copie ciblant l'une d'elles. */
  | { type: "copyEventSpellPerCreature" }
  /** Sevinne's Reclamation : « If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy. » (pendant sa résolution, 707.10). */
  | { type: "copyThisSpell"; /** Chain of Vapor : « they may copy this spell » : le joueur qui décide de copier et contrôle la copie (absent : le contrôleur). */ who?: Who; ifCastFromGraveyard?: boolean; optional?: boolean; newTargets?: boolean }
  /** Mister Fantastic : « Copy target triggered ability you control twice. You may choose new targets for the copies. » */
  | { type: "copyTriggered"; target: number; times: Amount; newTargets?: boolean }
  /** Rampage N (702.23a) : +N/+N jusqu'à la fin du tour pour chaque créature qui la bloque au-delà de la première. */
  | { type: "rampage"; n: number }
  /** Renommée (702.112a) : « … and it becomes renowned ». */
  | { type: "becomeRenowned" }
  /** Greffe (702.58a) : « move a +1/+1 counter from ~ onto that creature ». */
  | { type: "moveCounterToEvent"; kind: string }
  /** Rings of Brighthearth : « copy that ability » (la capacité activée de l'événement). */
  /** Unbound Flourishing : « double the value of X » (le X du sort de l'événement, encore sur la pile). */
  | { type: "doubleEventX" }
  /** Doubling Cube : « double the amount of each type of unspent mana you have » (capacité de mana, 605.1a ; le mana à usage restreint n'est pas doublé). */
  | { type: "doubleMana" }
  /** Channel : « Until end of turn, any time you could activate a mana ability, you may pay 1 life. If you do, add {C}. » */
  | { type: "lifeForMana" }
  | { type: "copyEventAbility"; newTargets?: boolean; /** « copy that ability twice » (Repeated Reverberation). */ times?: number }
  /**
   * Capacité retardée « la prochaine fois / jusqu'à la fin du tour » qui copie (603.7) : Jaya's Phoenix (`texts` : une capacité de loyauté), Repeated
   * Reverberation (deux textes liés : le premier qui se déclenche retire l'autre), Leori (`chooseType` : un type de planeswalker choisi à la résolution, `repeat`).
   */
  | { type: "delayedCopyTriggers"; texts: string[]; repeat?: boolean; chooseType?: boolean; /** Ce qui sera copié, pour le journal (« le prochain sort ou la prochaine capacité à {X} »). */ label?: string }
  /** Twincast, Lithoform Engine : « Copy target instant or sorcery spell [you control]. You may choose new targets for the copy. » (707.10) */
  /** Ulalek, Fused Atrocity : « copy all spells you control, then copy all other activated and triggered abilities you control » (707.10 : les objets copiés sont ceux de la pile à la résolution ; `abilities` : puis les capacités, sauf celle qui se résout). */
  /**
   * Benthic Anomaly : « for each opponent, choose a creature that player controls. Create a token that's a copy of one of those creatures, except its power
   * is equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures, and it's a colorless Eldrazi creature. »
   * Choix à la résolution (pas des cibles) ; `totalPT` : force et endurance de la copie = totaux des créatures choisies (707.9b).
   */
  | { type: "tokenCopyOfChosenEach"; filter: PermanentFilter; totalPT?: boolean; except?: CopyExcept }
  | { type: "copyAllOnStack"; abilities: boolean; newTargets?: boolean }
  | { type: "copyStackSpell"; target: number; times: Amount; newTargets?: boolean; /** Fork : « except that the copy is red » ; Double Major : « except it isn't legendary ». */ except?: CopyExcept; /** Meletis Charlatan : « The controller of target instant or sorcery spell copies it. » */ parSonControleur?: true; /** Choreographed Sparks : « The copy gains haste and "…" » (gardé par le jeton, 400.7a). */ permanentGains?: { keywords: string[]; abilities?: string[] } }
  /** Galvanic Iteration : « When you next cast an instant or sorcery spell this turn, copy that spell » (capacité retardée, 603.7). */
  | { type: "delayedCopyCast"; /** Types (minuscules) ou sous-type (« Lesson ») du sort ; vide = tout sort (Flamehold Grappler). */ types: string[]; newTargets?: boolean; /** Dual Strike : « with mana value 4 or less ». */ maxMv?: number; /** Complete the Circuit : « copy that spell twice ». */ times?: number; /** Sea Gate Stormcaller : « If this creature was kicked, copy that spell twice instead » (nombre de copies si la source a été kickée). */ timesKicked?: number }
  /** Idris (Empreinte) : « exile another artifact you control until ~ leaves the battlefield » (choisi à la résolution, sans cible). */
  | { type: "exileChosenOwn"; filter: PermanentFilter; another?: boolean; untilLeaves?: boolean; /** Abdel Adrian : « exile any number of other nonland permanents you control » (`"any"`) ou « up to N » : de 0 à N permanents au lieu d'un seul obligatoire. */ upTo?: number | "any" }
  /** TARDIS : « the next spell you cast this turn has cascade » (capacité retardée « quand tu lances ton prochain sort », comme une cascade). */
  | { type: "nextSpellCascade"; /** Bigger on the Inside : « The next spell they cast this turn has cascade » : le joueur visé (n° de cible). */ player?: number }
  /** « The next spell you cast this turn has improvise » (Archway of Innovation), « can't be countered » (Mistrise Village). */
  | { type: "nextSpellGrant"; grant: "Improvise" | "Can't be countered" | /** Saheeli, the Gifted (702.41a). */ "Affinity for artifacts" | "Storm" | "Cascade" | "Convoke" | /** Võx (702.125) : {1} de moins par adversaire. */ "Undaunted"; /** Dark Apostle : « the next noncreature spell ». */ notTypes?: string[]; /** Storm, Force of Nature : « the next instant or sorcery spell » : un sort de l'un de ces types. */ types?: string[] }
  /** Glimpse of Nature : « Whenever you cast a creature spell this turn, draw a card » (capacité retardée qui se répète jusqu'à la fin du tour). */
  /** `once` : « When you next cast … this turn » (Yuna, Grand Summoner) : une seule fois, au lieu de chaque sort du tour. */
  | { type: "castTriggerThisTurn"; types: string[]; text: string; once?: boolean; /** Narset Transcendent : « from your hand » : seulement un sort lancé depuis la main. */ fromHand?: boolean }
  /** « ~ deals 2 damage to each creature target player controls. » */
  /** Cible planeswalker (Flame Wave : « each creature that player or that planeswalker's controller controls ») : les créatures de son contrôleur. `filter` : « each nonartifact creature » (Seismic Wave). */
  | { type: "damageCreaturesOf"; target: number; amount: Amount; filter?: PermanentFilter }
  /** « Put a shield counter on a creature you control. » (choisie à la résolution) */
  | { type: "shieldCounter" }
  /** « Scry 2 » : le contrôleur range les cartes du dessus avant le reste de la résolution (seulement en premier effet). */
  /** `shuffleEventFirst` : Cavalier of Gales, la carte morte est d'abord mélangée dans la bibliothèque. */
  | {
      type: "scry";
      count: number;
      /** Oath of Jace : « scry X, where X is the number of planeswalkers you control » (compté au moment du regard). */
      countOf?: Amount;
      shuffleEventFirst?: boolean;
      ifForetold?: boolean;
      /** Ponder : « Look at the top three cards of your library, then put them back in any order » (rien au-dessous). */
      topOnly?: boolean;
      /** Ponder : « You may shuffle. » (choisi en rangeant les cartes). */
      mayShuffle?: boolean;
      /** Surveillance (701.25, Consider : « Surveil 1. ») : les cartes écartées vont au cimetière au lieu du dessous de la bibliothèque. */
      surveil?: boolean;
      /** Price of Fame : « Destroy target creature. Surveil 2. » : la surveillance vient après les autres effets (la résolution attend le choix à la fin). */
      after?: boolean;
      /** Thassa's Oracle : « Put up to one of them on top of your library and the rest on the bottom of your library in a random order » (une carte au plus au-dessus, le dessous mélangé au hasard). */
      keepOne?: boolean;
    }
  /** Thassa's Oracle : « If X is greater than or equal to the number of cards in your library, you win the game » (X relu à la résolution, 104.2a). */
  | { type: "winIfLibraryAtMost"; amount: Amount }
  /**
   * Liquimetal Torque : « Target nonland permanent becomes an artifact in addition to its other types until end of turn » (couche 4,
   * 205.1b, 613.1d ; l'objet touché est fixé à la résolution, 611.2c). `forever` : sans durée (611.2a).
   */
  | { type: "addCardTypes"; target: number; types: string[] /** durée : `duration` (« forever » sans « until end of turn »). */ }
  /**
   * Cass, Hand of Vengeance : « return any number of Aura cards that were attached to it from your graveyard to the battlefield attached to target creature »
   * (`aura`), « then attach any number of Equipment that were attached to it to that creature » (`equipment`) : les objets attachés à la créature morte
   * (dernière information connue), chacun au choix du contrôleur ; une Aura qui ne peut pas enchanter la cible reste au cimetière (303.4).
   */
  | { type: "attachedOfEventTo"; target: number; kind: "aura" | "equipment" }
  /**
   * Brique commune « lancer sans payer » (608.2g) : pendant la résolution, le lanceur choisit un sort (ou `any` : autant qu'il veut, un à la fois)
   * parmi des cartes d'une zone, filtrées par `filter`, et le lance sans payer son coût de mana ; refusé, il reste où il est (ou va avec `rest`).
   * Electrodominance (main, « mana value X or less »), Diviner of Mist (son cimetière), Spectral Arcanist (un cimetière), Herald of Amity
   * (cartes exilées par l'effet précédent), Velomachus Lorehold (« look at the top seven cards »), Rashmi (« reveal the top card … if it's a
   * spell with lesser mana value »), Forger's Foundry (cartes exilées avec la source, `any`).
   */
  | {
      type: "castFree";
      /** Anrakyr : « by paying life equal to its mana value rather than paying its mana cost » (118.9). */
      vie?: true;
      /**
       * `hand` / `graveyard` (les siennes), `graveyards` (« from a graveyard »), `thisWay` (cartes exilées ou meulées par l'effet précédent),
       * `libraryTop` (les `count` cartes du dessus de sa bibliothèque, regardées ou révélées, `reveal`), `exiledWith` (cartes exilées avec la source, 607.2a).
       */
      from: "hand" | "cimetiereDe" | "dessusDe" | /** Anrakyr : « from your hand or graveyard ». */ "handOrGraveyard" | /** Mindleech Mass : la main du joueur de l'événement. */ "eventHand" | /** My Wish Is Your Command : les mains que les adversaires viennent de révéler. */ "opponentsHands" | "graveyard" | "graveyards" | "thisWay" | /** Jace's Mindseeker : les cartes meulées par l'effet précédent, encore au cimetière. */ "milled" | "libraryTop" | "exiledWith" | /** Dragon-Kami's Egg : « cards you own in exile with hatching counters on them » (`marqueur`). */ "exil";
      marqueur?: string;
      /** Esper Valigarmanda : « mana of any type can be spent to cast that spell » (avec `pay`). */
      anyType?: boolean;
      count?: Amount;
      reveal?: boolean;
      filter: FiltreLancerGratuit;
      any?: boolean;
      /** « If that spell would be put into a graveyard, exile it instead » (614.1a). */
      exileInstead?: boolean;
      /** Bilbo : l'exil à la place seulement pour un éphémère ou un rituel lancé ainsi. */
      exilSiSort?: true;
      /** Sorcerous Squall, Talent of the Telepath : le joueur ciblé dont on prend le cimetière (`cimetiereDe`) ou le dessus de la bibliothèque (`dessusDe`). */
      de?: number;
      /** Djinn of Wishes, Evercoat Ursine : « play that card » : un terrain aussi, avec le jeu de terrain du tour (305.2, 305.3). */
      play?: boolean;
      /** Vaan, Evolving Door : « You may cast that card » sans « without paying » ni durée : lancée pendant la résolution (608.2g) en payant ses coûts. */
      pay?: boolean;
      /** Primeval Spawn, Rod of Absorption : « any number of spells with total mana value N or less » : le total des sorts lancés ainsi. */
      totalMv?: Amount;
      /** « cast up to two spells » : au plus N sorts parmi les candidats (avec `any`). */
      max?: number;
      /** Smuggler's Buggy : « If you do, … » : effets appliqués une fois le sort lancé (ou le terrain joué). */
      ifCast?: Effect[];
      /** River Song's Diary : « choose one of them at random. You may cast it … » : une carte tirée au hasard parmi celles de `from`, proposée seule. */
      random?: boolean;
      /** Les autres cartes (et celle qui n'est pas lancée) : « Put the rest on the bottom of your library in a random order », « … into your hand ». */
      rest?: "bottom" | "hand" | "graveyard" | /** Djinn of Wishes : « If you don't, exile it ». */ "exile";
      /** Muse Vortex : avec `rest: "bottom"`, les cartes d'éphémère et de rituel non lancées vont en main, les autres dessous. */
      sortsEnMain?: true;
      /** « If you don't [cast it], put that card into your hand / draw a card » : effets appliqués si aucun sort n'est lancé ainsi. */
      ifNotCast?: Effect[];
    }
  | PermissionExil
  | CastCopies;

/**
 * Brique « permission de jouer » (611.2, 305.1, 601.3) : les cartes exilées par l'effet précédent (`thisWay`) ou avec la source (`exiledWith`) peuvent
 * être jouées pendant une durée, à leur rythme habituel : « You may play that card for as long as it remains exiled », « Until your next end step,
 * you may play it », « During any turn you attacked with a commander, you may play those cards »…
 */
export interface PermissionExil {
  type: "permissionExil";
  /** The Ruinous Powers : « When you cast a spell this way, its owner loses life equal to its mana value » (603.12). */
  proprietairePerd?: true;
  from: "thisWay" | "exiledWith" | /** Glamorous Outlaw : « You may cast this card for as long as it remains exiled » (la source, exilée en coût). */ "self";
  /** Qui peut les jouer : « you » par défaut, « its owner » (Aerial Extortionist), « that player / they » (Expedited Inheritance). */
  who?: "owner" | "event";
  /** « cast » : les sorts seulement ; absent pour « play » (terrains compris). */
  castOnly?: boolean;
  filter?: FiltreLancerGratuit;
  /** « without paying its mana cost ». */
  free?: boolean;
  /** `turn` (ce tour), `nextTurnEnd`, `nextEndStep`, `nextUpkeep` (début), `nextTurn` (début), `duringNextTurn` (Galvanic Relay), `exiled` (tant qu'elle reste exilée), `control` (tant qu'on contrôle la source), `battlefield` (tant que la source y reste), `nextExile` (jusqu'à ce que la source en exile une autre). */
  until: "turn" | "nextTurnEnd" | "nextEndStep" | "nextUpkeep" | "nextTurn" | "duringNextTurn" | "exiled" | "control" | "battlefield" | "nextExile";
  /** « During any turn you attacked with a Rogue » : la permission ne vaut que quand la condition est vraie. */
  when?: StaticCondition;
  anyColor?: boolean;
  /** Abstruse Appropriation : seul le mana incolore paie comme s'il était de toute couleur. */
  incoloreLibre?: true;
  anyType?: boolean;
  /** « one of those cards » : une seule du groupe. */
  oneOf?: boolean;
  exileInstead?: boolean;
  /** « A spell cast this way costs {2} more / less to cast » (négatif : de moins). */
  costMore?: number;
  /** Soul Partition : « A spell cast by an opponent this way costs {2} more to cast » : seulement pour un adversaire du contrôleur de l'effet. */
  costMoreAdverse?: number;
  /** Inside Information, Xander's Pact : « If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost ». */
  vie?: boolean;
  /** « Each land played this way enters tapped ». */
  landsTapped?: boolean;
  /** Airbend (701.65a) : « may cast it for {2} rather than its mana cost » : un coût alternatif (118.9). */
  altCost?: string;
}

/**
 * Brique « lancer une copie d'une carte » (707.12, 608.2g) : « Copy that card. You may cast the copy without paying its mana cost. » Les copies sont
 * créées dans la zone de la carte (l'exil), puis proposées une à une pendant la résolution ; une copie non lancée cesse d'exister (704.5e).
 */
interface CastCopies {
  type: "castCopies";
  /** Les cartes copiées : exilées par l'effet précédent, exilées avec la source (Arcane Bombardment). */
  from: "thisWay" | "exiledWith" | /** Reversal of Fortune : « copy an instant or sorcery card in it » (la main que ce joueur vient de révéler). */ { mainDe: number };
  /** Eye of the Storm : « that player copies … the player may cast the copy » (le joueur de l'événement). */
  who?: "event";
  /** Panoptic Mirror : « copy a card exiled with ~ » : une seule carte, au choix. */
  une?: true;
  /** Mnemonic Deluge : « copy that card three times ». */
  nombre?: Amount;
  /** « You may cast up to three of the copies ». */
  max?: number;
  filter?: FiltreLancerGratuit;
  /** Blue Mage's Cane : « by paying {3} rather than paying its mana cost » (118.9). */
  altCost?: string;
  /** Jacob Frye : « You may cast the copy » : en payant ses coûts. */
  pay?: boolean;
  /** Uldaros Theorix : « with total mana value 6 or less ». */
  totalMv?: Amount;
  /** Kaervek : « If you do, you lose 2 life ». */
  ifCast?: Effect[];
  /** Spelltwine : « Cast the copies if able » : le joueur ne renonce qu'à une copie qu'il ne peut pas lancer (101.3, 118.8c). */
  must?: boolean;
}

/** Filtre d'un lancer gratuit : types (« an instant or sorcery spell »), sous-type (« an Aura spell »), borne de valeur de mana, parité (« if its mana value is odd »), type partagé avec un autre objet (Baral and Kari Zev, Counterlash). */
export interface FiltreLancerGratuit {
  types?: string[];
  /** « a noncreature, nonland card ». */
  notTypes?: string[];
  subtype?: string;
  /** Sanwell : « a Vehicle or artifact creature spell » : tous les mots d'une de ces descriptions. */
  parmi?: string[][];
  /** Ondulation (702.60a) : « with the same name as this spell » : le nom de la source de la capacité. */
  memeNom?: true;
  mv?: BorneMv;
  /** Founding the Third Path : « with mana value 1 or 2 ». */
  mvParmi?: number[];
  odd?: boolean;
  /** « that shares a card type with it » : le sort de l'événement (Baral and Kari Zev) ou une cible (son numéro : Counterlash, le sort contré). */
  sharesTypeWith?: "event" | number;
  /** « a red spell », « up to one target black card » (couleurs, l'une d'elles). */
  colors?: string[];
}


export type EffectBase = EffectPart1 | EffectPart2 | EffectPart3 | EffectPart4 | EffectPart5 | EffectPart6 | EffectPart7 | EffectPart8 | EffectPart9 | EffectPart10 | EffectPart11 | EffectPart12 | EffectPart13 | EffectPart14 | EffectPart15 | EffectPart16 | EffectPart17 | EffectPart18 | EffectPart19 | EffectPart20 | EffectPart21 | EffectPart22 | EffectPart23 | EffectPart24 | EffectPart25 | EffectPart26 | EffectPart27 | EffectPart28 | EffectPart29 | EffectPart30 | EffectPart31 | EffectPart32 | EffectPart33 | EffectPart34 | EffectPart35 | EffectPart36 | EffectPart37 | EffectPart38 | EffectPart39 | EffectPart40 | EffectPart41 | EffectPart42 | EffectPart43 | EffectPart44 | EffectPart45 | EffectPart46;
