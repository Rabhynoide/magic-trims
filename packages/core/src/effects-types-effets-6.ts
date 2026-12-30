import { type CopyExcept } from "./effects-types-sorts.js";
import { type ExchangeRelation, type GraveyardFilter, type PermanentFilter } from "./effects-types-filtres.js";
import { type Amount, type Who } from "./effects-types-quantites.js";

export type EffectPart6 =
  /** Stonehewer Giant : « put it onto the battlefield, attach it to a creature you control » : la créature est choisie à la résolution (pas une cible). */
  | { type: "attachFoundToChosen"; /** Sidequest: Play Blitzball : « transform ~, then attach it to a creature you control » : la source elle-même. */ soi?: true }
  /** Brass Squire : « Attach target Equipment you control to target creature you control. » (`target` : l'Équipement, `to` : la créature). */
  | { type: "attachTargetTo"; target: number; to: number }
  /** Ardenn : « you may attach any number of Auras and Equipment you control to target permanent or player » : les Auras et Équipements sont choisis à la résolution (`to` : la cible). */
  | { type: "attachAnyNumber"; /** La cible (indice) ; absente avec `toSelf`. */ to?: number; /** « … any number of Auras and Equipment you control to it » : la source de la capacité. */ toSelf?: boolean; /** Seulement ces sortes d'objets (« any number of Equipment you control ») ; absent : Auras et Équipements. */ kinds?: ("Aura" | "Equipment")[] }
  /** Akiri : « You may unattach an Equipment from a creature you control. If you do, tap that creature and it gains indestructible until end of turn. » (choix à la résolution). */
  | { type: "unattachChosenEquipment" }
  /** Armed and Armored : « Choose a Dwarf you control. Attach any number of Equipment you control to it. » (tous les Équipements sont attachés). */
  | { type: "attachAllEquipment"; target: number }
  /** Aspiring Champion : « If that creature is a Demon, it deals damage equal to its power to each opponent. » (la créature mise sur le champ de bataille par `revealUntil`). */
  | { type: "revealedDamagesOpponents"; subtype: string }
  /** Classe : « {1}{U}: Level 2 » — monte la Classe au niveau suivant. */
  | { type: "classLevel"; level: number }
  /** Nanogene Conversion : « Each other creature becomes a copy of that creature until end of turn, except it isn't legendary. » */
  | {
      type: "othersBecomeCopy";
      target: number;
      except?: CopyExcept;
      /** Brudiclad : « you may choose a token you control » : le modèle est choisi à la résolution (pas une cible), parmi ce filtre ; `target` est ignoré. */
      chosen?: PermanentFilter;
      /** Brudiclad : « each other token you control » (sinon : chaque autre créature). */
      others?: PermanentFilter;
      /** Sans « until end of turn » : `duration: "forever"` (611.2). */
    }
  /** Valki, God of Lies : « Choose a creature card exiled with ~ with mana value X. ~ becomes a copy of that card. » (choix à la résolution, pour toujours). */
  | { type: "becomeCopyExiledWith"; types: string[]; mvX?: boolean }
  | { type: "becomeCopy"; /** Sans `deEvenement`, la cible dont la source devient la copie. */ target?: number; /** Unstable Shapeshifter, Cemetery Puca : « that creature » = l'objet de l'événement qui a déclenché la capacité (sans cible). */ deEvenement?: true; /** Kimahri : « you may have ~ become … » : le contrôleur choisit à la résolution. */ optional?: true; /** Saheeli, Sublime Artificer : « Target artifact you control becomes a copy of another target … » : la cible qui devient la copie (sinon la source). */ who?: number; except?: CopyExcept; /** Thespian's Stage : sans « until end of turn », `duration: "forever"` (611.2). */ /** Zygon Infiltrator : « for as long as that creature remains tapped ». */ whileTapped?: boolean }
  /** Twisted Image : « Switch target creature's power and toughness until end of turn. » (couche 7d) */
  /** 701.10b : « double target creature's power and toughness until end of turn » (Nylea's Colossus) ou « double the power and toughness of each creature you control » (Unnatural Growth, Zopandrel) : +X/+Y, X et Y lus à la résolution. */
  | { type: "doublePt"; target?: number; filter?: PermanentFilter; /** Reckless Amplimancer : la source ; Maular, « its » : la créature de l'événement (sinon la source) ; Junk Jet : la créature équipée. */ self?: boolean; event?: boolean; attached?: boolean; /** « each other creature you control » (Rhonas) : sans la source. */ other?: boolean; /** « double the power / the toughness » : une seule des deux valeurs (absent : force et endurance, 701.10b). */ stat?: "power" | "toughness"; /** Exponential Growth : « double target creature's power X times » (le X du sort : la force est multipliée par 2^X). */ timesX?: boolean }
  | { type: "switchPT"; target?: number; /** Aeromoeba : « Switch this creature's power and toughness » (la source). */ self?: boolean; /** Reverse the Polarity : « Switch each creature's power and toughness until end of turn » (les créatures présentes à la résolution, 611.2c). */ filter?: PermanentFilter }
  /**
   * `self` : la source elle-même (Inkmoth Nexus : « This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect
   * until end of turn. It's still a land. ») ; `types`, `subtypes`, `colors` : ce qu'il devient ; `replaceCreatureTypes` : Scale Up,
   * « becomes a green Wurm with base power and toughness 6/4 » (le nouveau type de créature remplace les autres, 205.1b).
   * `ptX` / `ptFrom` : Obuun, « becomes an X/X … where X is Obuun's power » (X fixé à la résolution, 608.2h).
   */
  | { type: "animate"; /** L'objet de l'événement (Kolodin). */ event?: true; /** Haunted Plate Mail : « that's no longer an Equipment ». */ sansSousTypes?: string[]; target?: number; filter?: PermanentFilter; self?: boolean; power?: number; toughness?: number; /** The Curse of Fenric : « … legendary Horror creature named Fenric ». */ name?: string; legendary?: boolean; unlessVehicle?: boolean; keywords: string[]; types?: string[]; subtypes?: string[]; replaceCreatureTypes?: boolean; colors?: string[]; ptX?: true; ptFrom?: Amount; /** Zur : « has base power and base toughness each equal to its mana value » (valeur fixée à la résolution, 608.2h). */ ptMv?: true; /** Hunted by The Family : « becomes a 1/1 white Human creature and loses all abilities » (types remplacés, 205.1a ; capacités perdues). */ setTypes?: boolean; loseAbilities?: boolean; /** Opal Titan : « protection from each of that spell's colors » (fixées à la résolution, 608.2h). */ protectionDesCouleursDuSort?: true; /** Sparkshaper Visionary : « they become … » : toutes les cibles à partir de `target` (spécification `anyNumber`). */ each?: boolean; /** Vronos : « and gains … "This creature can't be blocked." » : capacités données (couche 6, même durée). */ abilities?: string[] }
  /** Jinxed Choker : « deals damage to you equal to the number of charge counters on it ». */
  | { type: "selfCounterDamage"; kind: string }
  /** Comet, Stellar Pup : « ~ deals damage equal to the number of loyalty counters on him to a creature or player » (le lanceur choisit à la résolution, sans cible). */
  | { type: "selfCounterDamageChoice"; kind: string }
  /** Comet, Stellar Pup : « you may activate ~'s loyalty ability two more times this turn » (606.3). */
  | { type: "extraLoyaltySelf"; count: number }
  /** « Return a card with mana value 2 or less from your graveyard to your hand » (Comet) : une carte du cimetière du lanceur, choisie à la résolution (sans cible). */
  | { type: "graveyardCardChoice"; filter: GraveyardFilter; to: "hand" | "battlefield"; /** Blood on the Snow : « with mana value X or less …, where X is the amount of {S} spent to cast this spell » (remplace `filter.maxManaValue`, lu à la résolution). */ maxMv?: Amount }
  /** « it gets +2/+0 until end of turn » : la créature de l'événement (Crown of Doom). */
  /**
   * 613.4b, couche 7b, jusqu'à la fin du tour. Quandrix Charm : « Target creature has base power and toughness 5/5 » ; Biomass Mutation :
   * « Creatures you control have base power and toughness X/X » ; Tanazir Quandrix : « … become equal to ~'s power and toughness »
   * (`fromSource`, valeurs lues à la résolution, 608.2h ; `exceptSelf` : « other creatures »).
   */
  | { type: "setBasePT"; /** Belligerent Yearling : « this creature's base power become equal to that creature's power » (la source seule, sa force de base seulement ; avec `toughness`, Eldrazi Mimic : la force et l'endurance). */ selfPowerOnly?: boolean; /** Symmetry Sage : « target creature has base power 2 » : l'endurance de base ne change pas. */ forceSeule?: true; target?: number; filter?: PermanentFilter; exceptSelf?: boolean; power?: Amount; toughness?: Amount; fromSource?: boolean; /** Mass Diminish : « creatures target player controls » (numéro de la cible joueur). */ ofTarget?: number; /** Mirror Entity : « … and gain all creature types » (couche 4, mêmes objets et même durée). */ allCreatureTypes?: boolean }
  /** Warkite Marauder : « target creature … loses all abilities … until end of turn » (couche 6, 613.1f ; effet stocké, 611.2c). */
  | { type: "loseAllAbilities"; target?: number; /** Sudden Spoiling : « creatures target player controls » (numéro de la cible joueur). */ ofTarget?: number; /** You Exist Only to Amuse : « creatures your opponents control … lose all abilities » (sans cible). */ filter?: PermanentFilter }
  | { type: "pumpEvent"; power: number; toughness: number; keywords?: string[]; lose?: string[]; /** Hunter's Axe : « it gains your choice of trample or deathtouch until end of turn » : le contrôleur choisit à la résolution (`keywords` reçoit le choix). */ chooseKeyword?: string[]; /** Razorfield Ripper : « it gets +X/+X until end of turn, where X is … ». */ x?: { amount: Amount; power: boolean; toughness: boolean; /** « +X/-X » (Chatterfang) : l'endurance reçoit l'opposé de la quantité. */ toughnessOpposite?: true } }
  /** Frontier Warmonger : « those creatures gain menace until end of turn » : les créatures de l'événement regroupé (`ability.batch`). */
  | { type: "pumpBatch"; power: number; toughness: number; keywords: string[] }
  /** Vrestin, Menoptra Leader : « put a +1/+1 counter on each of them » : chaque créature du lot de l'événement (`ability.batch`). */
  /** Champions of Minas Tirith : « they can't attack you this combat » (le joueur de l'événement). */
  | { type: "eventPlayerCantAttackYouThisCombat" }
  /** Coin of Fate : « An opponent chooses one of the exiled cards. You put that card on the bottom of your library and return the other to the battlefield tapped. » (cartes exilées pour le coût). */
  | { type: "opponentSplitsCostExiled" }
  | { type: "counterBatch"; kind: string; count: number; /** Tamiyo, Upriser Crowned : « tap those creatures and put a stun counter on each of them ». */ tap?: boolean }
  /** « put a +1/+1 counter on it » : la créature de l'événement (The Great Henge). */
  /** Lily Bowen : « remove all but one +1/+1 counter from it, then you gain 1 life for each +1/+1 counter removed this way » (la source). */
  | { type: "removeCountersKeepGain"; kind: string; keep: number; gain: number }
  | { type: "counterEvent"; kind: string; count: number; /** The Master of Keys : « put X +1/+1 counters on it » (multiplie `count`). */ times?: Amount; /** She-Hulk : « for each creature blocking it » (multiplie par le nombre de bloqueurs). */ perBlocker?: boolean }
  /** Odric, Lunarch Marshal : chaque mot-clé qu'a une de vos créatures est donné à toutes jusqu'à la fin du tour. */
  | { type: "shareKeywords"; keywords: string[] }
  /** « Target opponent gains control of target permanent you control » ; `permanent` : une cible, ou la source. */
  /** `player` : une cible, ou le joueur de l'événement (Coveted Jewel : « that player … gains control of ~ »). */
  /**
   * `fromIndex` : Coveted Falcon, « gains control of any number of target permanents you control » (toutes les cibles à partir
   * de `permanent`) ; `drawPer` : « Draw a card for each one they gained control of this way ».
   */
  | { type: "gainControl"; permanent: number | "self"; player: number | "event"; fromIndex?: boolean; drawPer?: boolean; /** « If they do, … » suit : noter si le contrôle a changé (`ifPaid`). */ suivi?: true }
  /** Exchange of Words : « choose two target creatures. For as long as … remains on the battlefield, exchange the text boxes of those creatures » (612.5). */
  | { type: "exchangeText"; a: number; b: number }
  /** New Blood : « change the text of that creature by replacing all instances of one creature type with Vampire » (612.2), le type est choisi à la résolution. */
  | { type: "replaceCreatureType"; target: number; to: string }
  /** « Exchange control of target land you control and target land an opponent controls. » */
  /**
   * Aminatou, the Fateshifter −6 : le contrôleur choisit gauche ou droite ; chaque joueur prend le contrôle des permanents `filter`
   * du joueur suivant dans ce sens (`exceptSelf` : sauf la source). Gauche = sens du tour.
   */
  | { type: "rotateControl"; filter: PermanentFilter; exceptSelf?: boolean }
  | { type: "exchangeControl"; a: number; b: number; relation?: ExchangeRelation; /** « If you do, … » suit : noter si l'échange a eu lieu (`ifPaid`). */ suivi?: true; /** Gauntlets of Chaos : « If those permanents are exchanged this way, destroy all Auras attached to them ». */ detruireAuras?: true }
  /** Gilded Drake : « exchange control of ~ and up to one target creature an opponent controls » (la source et la cible `b`, 701.12b) ;
   *  `sacrificeIfNot` : « If you don't or can't make an exchange, sacrifice ~ » (aucune cible, cible illégale, source partie ou même contrôleur). */
  | { type: "exchangeControlSelf"; b: number; sacrificeIfNot?: true }
  /**
   * « Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn. »
   * (une cible) ou « Gain control of all nonland permanents until end of turn. Untap them. They gain haste… » (un filtre).
   */
  /**
   * Midnight Crusader Shuttle : « you gain control of a creature of your choice that player controls until end of turn » (`who` : le joueur visé) ;
   * `attacking` : « If you gain control of a creature this way, tap it, and it's attacking that player » (508.4 : elle n'a pas été déclarée attaquante).
   */
  | { type: "takeControlChosen"; who: Who; attacking?: boolean }
  /** The Nipton Lottery : « Choose a creature at random » (le permanent tiré devient « that creature » pour la suite). */
  | { type: "chooseRandomPermanent"; filter: PermanentFilter }
  | { type: "takeControl"; target?: number; /** My Crushing Masterstroke : « Each of them attacks its owner this turn if able » (508.1d). */ attackOwner?: boolean; /** Frenzied Fugue : « enchanted permanent » (l'objet auquel la source est attachée). */ attached?: boolean; filter?: PermanentFilter; /** The Nipton Lottery : le permanent tiré par `chooseRandomPermanent`. */ chosen?: boolean; untap?: boolean; haste?: boolean; /** Hideous Taskmaster : « They gain trample, haste, and annihilator 1 until end of turn ». */ keywords?: string[]; /** « for each opponent, … up to one target … » : toutes les cibles à partir de `target`. */ fromIndex?: boolean; /** Durée : `duration` (sans : jusqu'à la fin du tour ; « forever » sans durée écrite, « whileControlSource » pour Kellogg, 611.2b). */
      /** Qui prend le contrôle (absent : le contrôleur de l'effet) ; `proprietaire` : celui de chaque permanent (Brooding Saurian). */ pour?: Who | "proprietaire";
      /** L'objet, sinon une cible ou un groupe : la source (« ~ »), le permanent enchanté, l'objet de l'événement. */ sur?: "source" | "hote" | "event" | "arrives"; each?: boolean;
      /** Avec `filter` : seulement les permanents que contrôle ce joueur (« all artifacts that player controls ») ; `sauf` : « all other … ». */ chez?: Who; sauf?: "source";
      /** « If they do, … » suit : noter si le contrôle a changé (`ifPaid`). */ suivi?: true }
  /** Ray of Command, Ogre Geargrabber : « When you lose control of that creature, tap it / unattach it » (capacité retardée, 603.7, ce tour). */
  | { type: "quandControlePerdu"; target: number; action: "tap" | "unattach" }
  /** Inniaz : « each player gains control of a nonland permanent of your choice controlled by the player to their right » (tous choisis, puis échangés ensemble). */
  | { type: "controleVoisin"; filter: PermanentFilter }
  /** Chaos Warp : le propriétaire mélange le permanent dans sa bibliothèque ; `revealPermanent` : puis révèle et met en jeu un permanent. */
  | { type: "shuffleIntoLibrary"; target: number; revealPermanent?: boolean }
  /** Condemn : « Put target attacking creature on the bottom of its owner's library » ; Griptide : « on top of ». */
  /** `position` numérique : Teferi, Hero of Dominaria −3, « third from the top » (index 2 depuis le dessus). */
  | { type: "permanentToLibrary"; target: number; position: "top" | "bottom" | number | /** Quarry Colossus : « just beneath the top X cards of that library ». */ { sous: Amount }; /** Riptide Gearhulk : « for each opponent, put up to one target … » : toutes les cibles à partir de `target`. */ each?: boolean }
  /** Aetherspouts : « For each attacking creature, its owner puts it on their choice of the top or bottom of their library » (401.4 : le propriétaire choisit aussi l'ordre de ses cartes). */
  | { type: "groupToLibraryChoice"; filter?: PermanentFilter; /** Lost Days, Temporal Cleansing : « second from the top or on the bottom » : sous la carte du dessus plutôt que dessus. */ deuxieme?: true; /** Power of Persuasion : « Its owner puts it … » : cette cible. */ target?: number; /** Tolarian Contempt : une cible par adversaire, chacune à partir de `target`. */ each?: true }
  /**
   * Ghouls' Night Out : « For each player, choose a creature card in that player's graveyard. Put those cards onto the battlefield under your control.
   * They're black Zombies in addition to their other colors and types and they gain decayed. » (le lanceur choisit d'abord une carte par cimetière, puis elles arrivent ensemble).
   */
  | { type: "reanimateEachPlayer"; types: string[]; colors: string[]; creatureTypes: string[]; keywords: string[] }
  /** Stitcher Geralf : « Exile up to two creature cards put into graveyards this way » : le lanceur choisit jusqu'à `count` cartes (de ces types) mises dans un cimetière par l'effet précédent ; elles sont exilées (« cards exiled this way »). */
  | { type: "exileFromThisWay"; count: number; types: string[] }
  /** Tomb Tyrant : « Return a Zombie creature card at random from your graveyard to the battlefield » (une carte tirée au hasard parmi celles qui correspondent ; aucune cible). */
  | { type: "returnRandomFromGraveyard"; filter: GraveyardFilter; to: "battlefield" | "hand"; /** Make a Wish : « two cards at random ». */ count?: Amount; /** Corpse Dance : « the top creature card » (la plus récente, pas au hasard). */ top?: boolean }
  /** Aminatou's Augury : « You may put a land card from among them onto the battlefield » (parmi les cartes exilées juste avant). */
  /** Oblivion Sower : « then you may put any number of land cards that player owns from exile onto the battlefield under your control » (`any` : autant de cartes qu'on veut, parmi celles exilées du joueur visé par `exileTop`). */
  | { type: "putExiledLand"; types: string[]; any?: boolean }
  /** Aminatou's Augury : « Until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost. » */
  | { type: "castExiledPerType" }
  /** Sensei's Divining Top : « put this artifact on top of its owner's library » (le permanent source de la capacité). */
  | { type: "selfToLibrary"; position: "top" | "bottom" | /** Cerulean Sphinx : « ~'s owner shuffles it into their library ». */ "melangee" }
  /** Terminus : « Put all creatures on the bottom of their owners' libraries » (chaque propriétaire range ses cartes, 401.4). */
  /** `player` : Every Last Vestige Shall Rot, « each nonland permanent target player controls » (n° de la cible joueur). */
  | { type: "allToLibrary"; filter: PermanentFilter; position: "top" | "bottom"; player?: number }
  /** Ashling : « create a token that's a copy of it » (la carte sacrifiée), avec la célérité et un sacrifice à la fin du tour. */
  /** Ratadrabik : `except` (« except it's not legendary and it's a 2/2 black Zombie… »). */
  /** The Scarab God : `target`, la carte ciblée exilée par la phrase d'avant (« Exile target creature card from a graveyard. Create a token that's a copy of it »). */
  /** Cleaver Skaab : `count` (« Create two tokens that are copies of the sacrificed creature »). */
  | { type: "copyEventCard"; haste?: boolean; endStepUnless?: string; sacrificeAtEnd?: boolean; except?: CopyExcept; target?: number; count?: number; /** Hour of Eternity : « For each card exiled this way, create a token that's a copy of that card » : un jeton par carte exilée par l'effet d'avant (encore en exil). */ eachExiled?: boolean; /** Ardyn : « If you exiled a card this way » : la carte ciblée doit être en exil. */ exiledOnly?: boolean; /** Mirror March : « For each flip you won » : autant de jetons que de tirages gagnés (`flipsWon`). */ perFlipWon?: boolean }
  /** Paradox Haze : « that player gets an additional upkeep step after this step ». */
  | { type: "extraUpkeep" }
  /** Time Warp : « target player takes an extra turn after this one » (500.7). */
  | { type: "extraTurn"; who: Who; /** Time Stretch : « two extra turns ». */ count?: Amount; /** Time Bends to My Will : « Skip the untap step of that turn. » */ skipUntap?: boolean; /** All in Good Time : « Schemes can't be set in motion that turn. » (701.32) */ noSchemes?: boolean; /** Final Fortune : « At the beginning of that turn's end step, you lose the game. » : le texte de la capacité retardée, liée à ce tour (603.7). */ endStep?: string }
  /** Mindslaver : « you control target player during that player's next turn » (722) */
  | { type: "controlPlayerTurn"; target: number }
  /** Emrakul, the Promised End : « After that turn, that player takes an extra turn » (suite de l'effet précédent). */
  | { type: "controlThenExtraTurn" }
  /** Aggravated Assault : « after this main phase, there is an additional combat phase followed by an additional main phase » (500.8). */
  | { type: "extraPhases"; /** Illusionist's Gambit : « Each of those creatures attacks that combat if able » (celles que `removeFromCombat` a retirées) ; `epargne` : « They can't attack you or planeswalkers you control that combat ». */ obligees?: { epargne?: true }; /** Moraug : « At the beginning of that combat, untap all creatures you control. » */ degage?: true; /** Bumi, Unleashed : « Only land creatures can attack during that combat phase » (types exigés des attaquants). */ onlyAttackers?: string[]; /** Last Night Together : « Only the chosen creatures can attack during that combat phase » : les cibles à partir de ce rang, encore légales. */ onlyTargetsFrom?: number; phases: ("combat" | "main" | "beginning")[]; during: "main" | "combat" | "any"; /** Tifa, Overpowering Attack : « If it's the first combat phase of the turn / your main phase, there is… » (condition de cette phrase seule). */ onlyIf?: "firstCombat" | "firstCombatYourTurn" | "yourMainPhase"; /** Great Train Heist : « If it's your combat phase » : seulement pendant la phase de combat de son propre tour. */ yourTurn?: boolean }
  /** Wedding Ring : « target opponent creates a token that's a copy of it ». */
  /** Perplexing Chimera : « exchange control of ~ and that spell » (le sort de l'événement) ; `newTargets` : « you may choose new targets for the spell ». */
  | { type: "exchangeWithEventSpell"; newTargets?: boolean }
  /** Fractured Identity : « Each player other than its controller creates a token that's a copy of it. » (le permanent exilé juste avant). */
  | { type: "copyExiledForOthers" }
  | { type: "copyToken"; player: number }
  /** Approach of the Second Sun. */
  | { type: "approach"; position: number; life: number }
  /** Modify Memory : « If you control neither creature, draw three cards. » */
  | { type: "drawIfNeither"; a: number; b: number; count: number }
  /** « If you have 40 or more life, you win the game. » */
  | { type: "winIf"; life?: number; handExactly?: number; /** Gallifrey Stands : « Then if you control thirteen or more Doctors, you win the game » (la condition est portée par `ifControls`). */ always?: boolean }
  /** Nicol Bolas, Dragon-God −8 : chaque adversaire qui ne contrôle aucun permanent correspondant perd la partie. */
  | { type: "opponentsLoseUnlessControl"; filter: PermanentFilter }
  /** `who` : « that player loses the game » (Summon: Primal Odin : le joueur blessé) ; sinon le contrôleur. */
  | { type: "loseGame"; who?: Who }
  /** « target opponent loses the game » (Mirrodin Besieged). */
  | { type: "targetLoses"; target: number }
  /** « You lose life equal to that permanent's mana value. » (valeur de mana de la cible n° `target`) */
  | { type: "loseLifeManaValue"; target: number }
  /** Peer into the Abyss : piocher la moitié de sa bibliothèque et perdre la moitié de ses PV (arrondi au supérieur). */
  | { type: "halfLibraryHalfLife"; who: Who }
  /** Teferi's Puzzle Box : mettre sa main au-dessous de sa bibliothèque, puis piocher autant de cartes. */
  | { type: "wheelHand"; who: Who }
  /** Veil of Summer : « Spells you control can't be countered this turn. » */
  | { type: "spellsUncounterable" }
  /** Praetor's Counsel : « You have no maximum hand size for the rest of the game » (`game`) ; Enter the Infinite : « … until your next turn » (`nextTurn`). */
  | { type: "noMaxHandSize" }
  /** Veil of Summer : « You and permanents you control gain hexproof from blue and from black until end of turn. » */
  | { type: "hexproofFromColors"; colors: string[] }
  /** 702.11d : « You gain hexproof until end of turn » (Surge of Salvation : « You and permanents you control gain hexproof until end of turn », suivi d'un `grantAll`). */
  | { type: "playerHexproof" }
  /** Immortus : « Each player shuffles their hand and graveyard into their library » (la pioche suit, comme effet à part). */
  | { type: "shuffleHandGraveyard"; who: Who }
  /** Winds of Change, Whirlpool Warrior : « shuffle the cards from your hand into your library, then draw that many cards » (chaque joueur concerné pioche autant de cartes qu'il en a mélangé). */
  | { type: "shuffleHandDraw"; who: Who };
