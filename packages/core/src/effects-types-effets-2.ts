import type { GraveyardReplace } from "./statics.js";
import { type GraveyardFilter, type PermanentFilter } from "./effects-types-filtres.js";
import { type Amount, type Who } from "./effects-types-quantites.js";
import { type Effect, type Unless } from "./effects-types-condition.js";
import { type ChosenSource, type SortSi, type PreventBy, type PreventPart, type PreventTo, type TokenSpec } from "./effects-types-sorts.js";

export type EffectPart2 =
  /** Conduit of Worlds : lancer la carte ciblée de son cimetière si aucun sort n'a été lancé ce tour ; plus aucun sort ensuite. */
  | { type: "castFromGraveyardAlone"; target: number }
  /**
   * Torrential Gearhulk, Goblin Dark-Dwellers : « you may cast target instant card from your graveyard without paying its mana cost » (lancé
   * pendant la résolution, 608.2g) ; `exileInstead` : « If that spell would be put into a graveyard, exile it instead » (614.1a).
   */
  | { type: "castGraveyardFree"; target: number; exileInstead?: boolean; /** Scholar of the Lost Trove : « If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead » : pas un artefact. */ exilSiSort?: true; /** Emet-Selch, Quistis Trepe : lancée pendant la résolution en payant son coût (« mana of any type can be spent »). */ pay?: boolean; anyType?: boolean; /** Diluvian Primordial : « for each opponent, … up to one target … from that player's graveyard » : toutes les cibles à partir de `target`, lancées l'une après l'autre. */ each?: boolean }
  /** 614.1a jusqu'à la fin du tour : « If a creature an opponent controls would die this turn, exile it instead » (Malicious Eclipse, Malicious Malfunction). */
  | { type: "graveyardReplaceTurn"; rep: GraveyardReplace }
  /** 614.11 « The next time you would draw a card this turn, X instead » (Words of Worship) : `effects` à la place de la prochaine pioche du lanceur ce tour. */
  | { type: "drawShield"; effects: Effect[]; label: string; /** Urabrask : « the next time they would draw a card this turn » (le joueur de l'événement, qui joue aussi l'effet). */ event?: true; /** Words of War : l'effet vise les cibles de la capacité. */ cibles?: true }
  /**
   * Kethis : « Until end of turn, each legendary card in your graveyard gains "You may play this card from your graveyard." »
   * Les cartes du filtre présentes au cimetière à la résolution peuvent être jouées (`lands`) ou lancées depuis le cimetière ce tour-ci.
   */
  | { type: "graveyardPlayable"; filter: GraveyardFilter; lands: boolean }
  /** Forgotten Cellar, Yawgmoth's Will : « you may [play lands and] cast spells from your graveyard this turn » : permission du joueur pour tout le tour,
   * qui vaut aussi pour les cartes mises au cimetière après la résolution (règle de jeu modifiée, pas une caractéristique : 611.2c ne s'applique pas). */
  | { type: "graveyardCastTurn"; lands: boolean }
  /** Endurance : le joueur met son cimetière au-dessous de sa bibliothèque, dans un ordre aléatoire. */
  | { type: "graveyardToBottom"; who: Who }
  /** Clear the Mind, Struggle // Survive, Feldon's Cane : « target player shuffles their graveyard into their library ». */
  | { type: "shuffleGraveyard"; who: Who }
  /** Decompose, Dwell on the Past, Footbottom Feast : toutes les cartes de cimetière visées à partir de l'indice `first` (autant que voulu, `TargetSpec.anyNumber`) partent au même endroit. */
  /** Overseer of Vault 76 : « you may remove three quest counters from among permanents you control » (payé à la résolution ; `state.paid` si retirés). */
  | { type: "removeCountersAmong"; kind: string; count: number; optional?: boolean }
  | { type: "graveyardCards"; first: number; to: "exile" | "library" | "libraryTop" | "libraryBottom" | "hand" | /** Marshal's Anthem : sous le contrôle du lanceur. */ "battlefield"; /** Expel the Interlopers : « … to the battlefield tapped ». */ tapped?: boolean }
  /** Cavalier of Dawn : le contrôleur de la cible (détruite) crée un jeton. */
  /** Cavalier of Thorns : révéler N cartes, un terrain sur le champ de bataille, le reste au cimetière. */
  | { type: "revealLandRestGraveyard"; count: number }
  /** Tyrant of Discord : l'adversaire sacrifie un permanent au hasard, et recommence tant que c'est un non-terrain. */
  | { type: "randomSacrificeLoop"; player: number }
  /** `returnAtEnd` : revient sous le contrôle de son propriétaire au début de sa prochaine étape de fin. */
  /** `untilMonarch` : Palace Jailer, l'exil dure jusqu'à ce qu'un adversaire du lanceur devienne le monarque. */
  /** `untilLeaves` : « until ~ leaves the battlefield » (Mysterious Limousine) : la carte revient quand la source part. */
  | { type: "moveCounterSelfToTarget"; kind: string; target: number; /** Tester of the Tangential : « move X +1/+1 counters » (au plus ceux qu'il porte). */ nombre?: Amount }
  | { type: "sacrificeOrDamage"; target: number; damage: number }
  | { type: "exile"; target: number; /** Calix : « until target enchantment you control leaves the battlefield » (avec `untilLeaves` : ce permanent visé, pas la source). */ jusquaCible?: number; /** Stalking Leonin : « if it's controlled by the chosen player » (l'adversaire choisi en secret par la source). */ ifSecretPlayer?: boolean; returnAtEnd?: boolean; untilMonarch?: boolean; untilLeaves?: boolean; withSource?: boolean }
  /**
   * Prévention de blessures jusqu'à la fin du tour (615) : « Prevent all combat damage that would be dealt this turn » (Darkness),
   * « … to you [and planeswalkers you control] this turn » (Take the Bait), « … by non-Elf creatures » (Galadhrim Ambush), « … by creatures your opponents control ».
   */
  /**
   * Prévention jusqu'à la fin du tour (615) : « Prevent all combat damage that would be dealt this turn », « Prevent the next 1 damage that would be dealt to any target this turn »
   * (Barrenton Medic), « Prevent all damage that would be dealt to creatures you control this turn », « … by nongreen creatures », « … to and dealt by target creature ».
   * `to` : les destinataires (une seule clause suffit) ; `by` : la source. `next` : les N prochaines blessures seulement. `both` : « to and dealt by » (deux préventions).
   * `once` (615.8) : « The next time a source of your choice would deal damage to you this turn, prevent that damage » (Circle of Protection: Red) : seulement la prochaine fois.
   * `then` (615.5) : la suite, juste après chaque prévention, « that much » valant les blessures prévenues et « that source's controller » le contrôleur de leur source
   * (Acolyte's Reward, Deflecting Palm, Test of Faith) ; `thenFrom` : seulement si la source a ces propriétés (« If damage from a red source is prevented this way », Honorable Passage).
   */
  /** « Prevent the next N damage that would be dealt this turn to any number of targets, divided as you choose » (Embolden) : un emplacement par blessure à partir de `from` (comme `damageDivided`, 601.2d). */
  | { type: "preventDivided"; from: number; amount: Amount }
  | { type: "preventDamage"; /** « Until your next turn, prevent … » (Dovin, Hand of Control) : `duration: "untilYourNextTurn"`. */ combat?: boolean; noncombat?: boolean; /** « the next X damage » : X payé (Temper, Vengeful Archon) ou « where X is … », compté à la résolution (Samite Pilgrim). */ next?: Amount; /** Ce qu'il reste des blessures : « prevent half that damage, rounded down » (Dark Sphere), « prevent all but 1 of that damage » (Forcefield). */ part?: PreventPart; both?: boolean; once?: boolean; to?: PreventTo; by?: PreventBy; then?: Effect[]; thenFrom?: ChosenSource }
  /**
   * Capacité retardée sur les objets de l'effet précédent (603.7) : « Exile them at the beginning of the next end step »,
   * « Return that card to the battlefield under its owner's control at the beginning of the next end step » (Flickerwisp, Chandra).
   * `anyPlayer` : la prochaine étape de fin de n'importe quel joueur ; sinon celle de son contrôleur.
   */
  /** `of` : la source (Deathknell Kami) ou la cible d'un effet précédent (Krovikan Elementalist) ; sans `of`, les objets créés par l'effet précédent. */
  | { type: "delayedAtEnd"; /** « unless you have the city's blessing » : la condition, en texte, vérifiée à l'étape de fin (Tilonalli's Summoner). */ sauf?: string; action: "exile" | "sacrifice" | /** Hellkite Courser : « return it to the command zone ». */ "commandZone" | "returnBattlefield" | "returnHand" | "phaseOut" | /** Glimpse the Impossible : « if any of those cards remain exiled, put them into your graveyard, then … » (cartes exilées par l'effet précédent). */ "toGraveyard"; /** Suite de la capacité retardée, en texte Oracle (« create a 0/1 … token for each card put into your graveyard this way »). */ then?: string; /** Capacité donnée aux jetons de `then` (« Those tokens have "…" »). */ thenGrant?: string; tapped?: boolean; of?: "self" | "exiledThisWay" | { target: number } | { targetsFrom: number } | /** Les objets d'effets précédents, comptés depuis celui-ci (1 = le précédent). */ { avant: number[] }; /** « at the beginning of your next end step ». */ aToi?: true; /** Semester's End : « Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker. » */ extraCounters?: boolean; /** Lukka : « Exile it at the beginning of your next upkeep. » */ atUpkeep?: boolean; /** Vanish into Memory : « If you do, discard cards equal to that creature's toughness » (après le retour). */ discardToughness?: boolean; /** Brique « unless … pays » : Satya, « sacrifice that token unless you pay an amount of {E} equal to its mana value » (`{ payer: "you", energy: "manaValue" }`). */ unless?: Unless }
  /** Admonition Angel : « return all cards exiled with it to the battlefield under their owners' control » ; Trove Warden : « put each permanent card exiled with it onto the battlefield … » (`permanentsOnly`). */
  | { type: "returnAllExiledWith"; permanentsOnly?: boolean; /** S.S. Botany Bay : « return each creature card you own exiled with it » : ses cartes de créature seulement. */ mesCreatures?: true }
  /** « you become the monarch », « target opponent becomes the monarch » (règle 724). */
  | { type: "monarch"; who: "you" | { target: number } }
  /** The Eternal Wanderer −4 : chaque joueur garde la créature choisie et sacrifie les autres. */
  /** The Eternal Wanderer : une créature par joueur ; Tragic Arrogance : un artefact, une créature, un enchantement et un planeswalker par joueur (`types`), puis on sacrifie tous les autres permanents non-terrain (`allNonland`). */
  | { type: "keepOnePerPlayer"; types?: string[]; allNonland?: boolean }
  | { type: "exileAll"; filter: PermanentFilter; /** Gideon, Champion of Justice : « all other permanents » (sauf la source). */ exceptSelf?: true; /** Sudden Disappearance : « all nonland permanents target player controls » (numéro de la cible). */ player?: number; /** Deputy of Detention : « until ~ leaves the battlefield ». */ untilLeaves?: true; /** Everything Comes to Dust : sauf les créatures qui partagent un type de créature avec une créature qui a convoqué le sort. */ exceptConvokedTypes?: boolean; /** Autres groupes exilés en même temps (« …, all artifacts, and all enchantments »). */ also?: PermanentFilter[]; /** Abyssal Harvester : « exile all other Nightmare tokens » : sauf les objets de l'effet d'avant (le jeton créé). */ exceptLastObjects?: boolean }
  /** The Toymaker's Trap : un nombre de 1 à `max` choisi en secret (jamais deux fois le même), deviné par un adversaire. */
  | { type: "secretNumberGuess"; max: number }
  /** The Flood of Mars : la cible devient une copie de la source si c'est une créature, gagne ce sous-type de terrain si c'est un terrain (pour toujours). */
  | { type: "copySelfOrLandType"; target: number; landSubtype: string }
  /** Time Reaper : « put target face-up card they own in exile on the bottom of their library. If you do, you gain 3 life. » */
  | { type: "exiledToBottom"; target: number; gainLife?: number }
  /** Bronzebeak Foragers : « put target card … exiled with this creature into its owner's graveyard » (la carte exilée et liée à la source). */
  | { type: "exiledToGraveyard"; target: number }
  | { type: "phaseOut"; target: number; /** « any number of target » : tous les objets visés à partir de cet indice. */ fromIndex?: boolean; /** Oubliette : « Tap that creature as it phases in this way ». */ engageAuRetour?: true; /** « until ~ leaves the battlefield » (The Moment) ; `tapped` : « can't phase in for as long as ~ remains tapped » (The Pandorica). */ until?: "leaves" | "tapped" | "control" }
  | { type: "phaseOutAll"; filter: PermanentFilter; /** Seulement les permanents du joueur ciblé (n° de cible). */ ofTarget?: number; until?: "leaves"; /** Out of Time : « Put a time counter on ~ for each creature that phased out this way ». */ countersPerPhased?: string }
  /** Teferi's Protection : « Until your next turn, your life total can't change and you gain protection from everything. » */
  | { type: "playerUntilNextTurn"; /** Teferi's Reproach : ce joueur ciblé, jusqu'à son propre prochain tour. */ cible?: number; lifeCantChange: boolean; protection: boolean; protectionFromOpponents?: boolean; /** Blossoming Calm : « You gain hexproof until your next turn » (702.11e). */ hexproof?: boolean; /** Cone of Cold : « Until your next turn, creatures your opponents control enter tapped » (614.1c, remplacement). */ opponentsCreaturesEnterTapped?: boolean }
  /** `fromIndex` : Vronos, « For each opponent, return up to one target nonland permanent that player controls to its owner's hand » (toutes les cibles à partir de `target`). */
  | { type: "bounce"; target: number; fromIndex?: boolean }
  /** « Return each nonland permanent you don't control to its owner's hand » (Cyclonic Rift surchargé). */
  | { type: "bounceAll"; filter: PermanentFilter; /** Aethersquall Ancient : « all other creatures » (sauf la source). */ exceptSelf?: boolean; /** River's Rebuke : « all nonland permanents target player controls » (numéro de la cible joueur). */ player?: number; /** Zimone's Hypothesis : « with power of the chosen quality » (indice de l'effet `chooseParity`). */ parityOf?: number }
  /** Echoing Truth : « Return target nonland permanent and all other permanents with the same name as that permanent to their owners' hands » ;
   * Mists of Lórien : « … and each other nonland permanent with the same mana value as that permanent … » (comparés à la résolution, 608.2h). */
  /** Hubris : « Return target creature and all Auras attached to it to their owners' hands » ; Orzhov Charm : « … all Auras you control attached to it … » ;
   * Word of Undoing : « … all white Auras you own attached to it … ». */
  | { type: "bounceWithAuras"; target: number; auras: PermanentFilter }
  | { type: "bounceWithSame"; target: number; same: "name" | "manaValue"; filter: PermanentFilter }
  /** Oversimplify : « Each player creates a 0/0 … token and puts a number of +1/+1 counters on it equal to the total power of creatures they controlled that were exiled this way. » */
  | { type: "eachPlayerTokenExiledPower"; token: TokenSpec; kind: string }
  /** Nexus Mentality : « Move all counters from target nonland permanent you control onto another target nonland permanent you control. » (122.5 : retirés puis mis). */
  /** The Ozolith : « move all counters from ~ onto target creature » (`from: -1` : la source). */
  | { type: "moveAllCounters"; from: number; to: number }
  /** Nesting Grounds : « Move a counter from target permanent you control onto a second target permanent » (le genre de marqueur est choisi à la résolution s'il y en a plusieurs ; `kind` : genre imposé). */
  | { type: "moveCounter"; from: number; to: number; kind?: string }
  /** Nexus Mentality : « Remove all counters from target nonland permanent you control. » (le nombre retiré sert à « for each counter removed this way »). */
  | { type: "removeAllCounters"; target: number }
  /** Zimone's Hypothesis : « You may put a +1/+1 counter on a creature. » (sans ciblage : le permanent est choisi à la résolution ; `optional` : « you may »). */
  | { type: "counterChosen"; filter: PermanentFilter; kind: string; count: number; optional?: boolean }
  /** Golgari Rot Farm (karoo) : « return a land you control to its owner's hand » (choix obligatoire, la source comprise). */
  | { type: "bounceOwnChoose"; filter: PermanentFilter; /** Kefnet the Mindful : « you may return a land you control… » (le joueur peut n'en choisir aucun). */ optional?: true; /** Dust Elemental : « return three creatures you control » ; `upTo` : « up to two lands » (Kazandu Stomper). */ count?: number; upTo?: true; /** Yarok's Wavecrasher : « return another creature you control » (pas la source). */ other?: true; /** Sink into Takenuma : « Sweep — Return any number of Swamps you control to their owner's hand » (de zéro à tous). */ anyNumber?: true }
  /** `eventCard` : la créature de l'événement (« deals damage … to that creature », Storm). */
  /** `unpreventable` (615.12) : « The damage can't be prevented » (Combust). */
  | { type: "damage"; target: number | "event" | "you" | "eventCard" | /** Ghyrson Starn : « that permanent or player » (le destinataire des blessures de l'événement). */ "eventRecipient"; amount: Amount; unpreventable?: boolean; /** Banefire (« If X is 5 or more »), Demonfire (« If you have no cards in hand ») : seulement si la condition tient à la résolution. */ unpreventableIf?: SortSi; /** Lava Burst : les blessures à une créature ne peuvent être ni prévenues ni redirigées. */ surCreature?: boolean; /** Channel Harm : « you may have ~ deal that much damage » : le contrôleur choisit à la résolution. */ peut?: boolean; /** Warstorm Surge : « it deals damage … » : la créature de l'événement est la source des blessures. */ fromEvent?: boolean; /** Craig Boone : « unless that creature's controller has ~ deal that much damage to them » : ce joueur choisit de subir les blessures à la place. */ orController?: boolean; /** Tri-Sentinel : « for each opponent, ~ deals 3 damage to up to one target creature that player controls » : chaque cible à partir de `target`. */ fromIndex?: boolean }
  /**
   * Blessures réparties (601.2d) : Fire Covenant, Electrolyze : « ~ deals X damage divided as you choose among any number of target creatures ».
   * Chaque emplacement de cible à partir de `from` vaut 1 blessure (le même objet peut revenir) ; au plus `amount` blessures sont infligées.
   */
  | { type: "damageDivided"; from: number; amount: Amount; /** Shatterskull Smashing : « If X is 6 or more, ~ deals twice X damage divided as you choose among them instead » (chaque emplacement vaut 2 blessures). */ doubleIfXAtLeast?: number }
  /** Repentance, Solar Blaze : « target creature deals damage to itself equal to its power » (`target`), « each (tapped) creature deals damage to itself equal to its power » (`each`) ; la créature est la source (contact mortel, lien de vie). */
  | { type: "damageSelf"; /** Psionic Entity : « ~ deals 3 damage to itself » : la source de la capacité, ce nombre de blessures. */ self?: Amount; target?: number; each?: PermanentFilter; /** Cut Propulsion : « twice that much damage ». */ fois?: number }
  /** Rakdos Charm : « Each creature deals 1 damage to its controller » (chaque créature est la source de ses propres blessures, 120.3). */
  | { type: "damageEachCreatureToController"; amount: Amount }
  /** Âme liée (702.95) : apparier la source avec une autre créature non appariée qu'on contrôle (`event` : celle qui vient d'arriver). */
  | { type: "soulbondPair"; event?: boolean }
  /** Killer : « ~ deals 3 damage to target creature and each other creature that shares a creature type with it » (en même temps, 120.2). */
  | { type: "damageSharedType"; target: number; amount: Amount }
  /** Balefire Dragon : « it deals that much damage to each creature that player controls » (les créatures du joueur de l'événement, une blessure chacune). */
  | { type: "damageEventPlayerCreatures"; amount: Amount }
  /**
   * « ~ deals 3 damage to each creature without flying and each player », « … to each other creature »,
   * « … to each opponent and each creature and planeswalker they control » : les blessures sont infligées en même temps (120.2)
   * à chaque permanent qui correspond à l'un des `permanents` et à chaque joueur de `players`. `other` : pas la source.
   */
  | { type: "damageGroup"; amount: Amount; permanents: PermanentFilter[]; /** Brique « sujet » (#846) : les joueurs blessés (« each opponent », « each player », « each other opponent »), pris dans l'ordre des sièges (blessures simultanées, 120.2) ; une quantité `perPlayer` est évaluée pour chacun. */ players?: Who; other?: boolean; /** Vengeful Ancestor : « it deals 1 damage to its controller » : la créature de l'événement est la source des blessures (si elle est encore sur le champ de bataille). */ fromEvent?: boolean; /** Anger of the Gods : « If a creature dealt damage this way would die this turn, exile it instead » (614.1a). */ exileIfDies?: boolean }
  | { type: "life"; who: Who; amount: Amount }
  /** Reality Shift : « its controller manifests the top card of their library » (face cachée, 2/2). */
  | { type: "manifest"; who: Who; /** Omarthis : autant de cartes, une à la fois (701.40e). */ nombre?: Amount; /** Orochi Soul-Reaver, Thieving Amalgam : « manifest the top card of that player's library » (bibliothèque de ce joueur ; la créature reste sous le contrôle de `who`). */ libraryOf?: Who; /** Masquer (701.58) : comme manifester, avec la garde {2}. */ cloak?: boolean; /** Scroll of Fate : « a card from your hand » (au lieu du dessus de la bibliothèque). */ fromHand?: boolean }
  /** Effets sans paramètre, réunis en un seul membre : TypeScript refuse une union d'environ 1 000 membres (TS2590). */
  | {
      type:
        /** Gather Specimens : « If a creature would enter the battlefield under an opponent's control this turn, it enters under your control instead. » (614.1c, 616.1b) */
        | "enterControlTurn"
        /** Living Death. */
        | "livingDeath"
        /** Mechtitan : le jeton rend les cartes exilées avec la Véhicule qui l'a créé (lien `exileLink`), sauf cette Véhicule, engagées. */
        | "returnLinkedExile"
        /** « return each other card exiled with ~ to the battlefield under its owner's control », seulement si l'exil précédent a eu lieu. */
        | "returnExiledWith"
        /** Alicia Masters : chaque joueur reprend le contrôle des créatures dont il est propriétaire. */
        | "returnControlAll"
        /** Ultimate Nullification : le sort lui-même va au fond de la bibliothèque de son propriétaire au lieu du cimetière. */
        | "selfToLibraryBottom"
        /** Mise hors phase (règle 702.26) : « target creature phases out », « All permanents you control phase out ». */
        /** Renegade Silent : « This creature phases out. » (la source de la capacité, 702.26). */
        | "phaseOutSelf"
        /** Robe of Stars : « Equipped creature phases out » (la créature équipée ou enchantée, avec ce qui lui est attaché, 702.26g). */
        | "phaseOutAttached"
        /** Weeping Angel : « this creature isn't a creature until end of turn » (couche 4). */
        | "selfNotCreatureTurn"
        /** Don't Blink : jusqu'à la fin du tour, les créatures qui arriveraient depuis l'exil (ou lancées depuis l'exil) sont mélangées dans la bibliothèque. */
        | "enterFromExileShuffleTurn"
        /** Descendants' Path : « reveal the top card of your library. If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom of your library. » */
        | "revealTopCastSharingType"
        /** Vislor Turlough : un adversaire choisi en prend le contrôle (ou non : « you may ») ; provoquée tant qu'il la contrôle. */
        | "donateSelfGoaded"
        /** Ripples of Potential : « Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those permanents phase out. » (parmi ceux qui prolifèrent). */
        | "phaseOutProliferated"
        /** Flare of Fortitude : « Until end of turn, your life total can't change » (614, 119.7 : ni gain ni perte jusqu'à la fin du tour). */
        | "lifeLockTurn"
        /** Zimone's Hypothesis : « Then choose odd or even. » (choix à la résolution ; zéro est pair). */
        | "chooseParity"
        /** Animist's Awakening : « untap those lands » (les terrains mis sur le champ de bataille par l'effet précédent). */
        | "untapThisWay"
        /** 615.12 : « Damage can't be prevented this turn » (Flaring Pain, Unstable Footing). */
        | "damageUnpreventableTurn"
        /** Hall of Echoes : « The "legend rule" doesn't apply to permanents you control this turn » (704.5j ; aussi à ceux qui arrivent ensuite). */
        | "sansRegleLegendesTour"
        /** Manifester la terreur (701.62) : regarder les deux cartes du dessus, en manifester une, l'autre au cimetière (Twist Reality). */
        | "manifestDread";
    };
