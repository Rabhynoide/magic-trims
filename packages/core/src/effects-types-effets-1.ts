import type { StaticCondition } from "./statics.js";
import { type Amount, type Who } from "./effects-types-quantites.js";
import { type PermanentFilter } from "./effects-types-filtres.js";
import { type TokenSpec } from "./effects-types-sorts.js";

export type EffectPart1 =
  | { type: "draw"; who: Who; count: Amount; /** Tataru Taru : « target opponent may draw a card » : c'est le joueur qui pioche qui décide (608.2d). */ optional?: boolean }
  /** Arcane Denial : « may draw up to two cards » : chaque joueur choisit combien piocher, de 0 à `max`. */
  | { type: "drawUpTo"; who: Who; max: number }
  /**
   * Arcane Denial : « Its controller may draw up to two cards at the beginning of the next turn's upkeep » : capacité retardée (603.7)
   * qui se déclenche à l'entretien du tour suivant ; `body` est lu comme une capacité déclenchée, « that player » = le joueur `who`.
   */
  /** Teferi, Hero of Dominaria +1 : « At the beginning of the next end step, … » (capacité retardée du lanceur, 603.7 ; `body` se lit comme une capacité d'étape de fin). */
  | { type: "delayedNextEnd"; body: string }
  /** Karn Liberated −14 : « Restart the game, leaving in exile all non-Aura permanent cards exiled with ~. Then put those cards onto the battlefield under your control. » (727). */
  | { type: "restartGame"; putOnBattlefield: boolean }
  | { type: "delayedNextUpkeep"; who: Who; body: string; /** « At the beginning of your next upkeep » (pactes) : le prochain entretien du lanceur, pas celui du tour suivant. */ yours?: boolean }
  /**
   * Animate Dead : « Return enchanted creature card to the battlefield under your control and attach ~ to it » (`target` absent : la carte
   * enchantée au cimetière) ; Necromancy : « it becomes an Aura with "enchant creature put onto the battlefield with ~." Put target creature
   * card from a graveyard onto the battlefield under your control and attach ~ to it » (`becomeAura`). L'Aura n'enchante plus que cette créature.
   */
  | { type: "reanimateAttach"; target?: number; becomeAura?: boolean; /** Dance of the Dead : « Put enchanted creature card onto the battlefield tapped under your control ». */ tapped?: boolean }
  /** Animate Dead : « When ~ leaves the battlefield, that creature's controller sacrifices it » (la créature mise sur le champ de bataille par ~). */
  | { type: "sacrificeReanimated" }
  /**
   * Demonic Consultation : « Choose a card name. Exile the top six cards of your library, then reveal cards from the top of your library until
   * you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way. » (nom choisi à la résolution).
   */
  | { type: "namedRevealUntil"; exileFirst: number }
  /**
   * Slaughter Games, Memoricide, Lost Legacy, Infinite Obliteration, Stain the Mind, Necromentia (nom choisi), Surgical Extraction, Test of Talents,
   * The End (nom d'une cible) : « Search [player]'s graveyard, hand, and library for any number of cards with that name and exile them. That player
   * shuffles[, then draws a card / creates a Zombie for each card exiled from their hand this way]. » (`name.choose` : le filtre des noms au choix).
   */
  | { type: "exileNamedAll"; name: { choose: "nonland" | "creature" | "nonartifactNonland" | "notBasicLand" | "tous" } | { ofTarget: number }; player: Who | { controllerOf: number } | { ownerOf: number }; then?: "draw" | { token: TokenSpec }; /** The Rise of Sozin : « for up to four cards with that name ». */ max?: number }
  /**
   * Tainted Pact : « Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled
   * this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first. »
   */
  | { type: "exileUntilKeepOrPair" }
  /** Mana Drain : « At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value » (603.7, première ou seconde phase principale). */
  /** Plasm Capture : « At the beginning of your next first main phase, add X mana in any combination of colors » (`anyColors` : `mana` est ignoré). */
  | { type: "delayedManaNextMain"; mana: string; amount: Amount; anyColors?: boolean; /** Conduit of Storms : « your next main phase this turn ». */ ceTour?: true; /** Scattering Stroke : « you may add … » : le joueur décide quand la capacité se résout. */ facultatif?: true }
  | { type: "destroy"; target: number; /** « It can't be regenerated » (701.19c). */ noRegen?: boolean; /** V.A.T.S. : « Destroy the chosen creatures » (toutes les cibles à partir de cet indice). */ fromIndex?: boolean }
  /** `countersOnSelf` : Bane of Progress, un marqueur +1/+1 sur la source par permanent détruit. */
  | { type: "destroyAll"; filter: PermanentFilter; /** Magister of Worth : « all creatures other than ~ ». */ exceptSelf?: true; /** Valiant Endeavor : « with power greater than or equal to that result ». */ forceMin?: Amount; /** Fell the Mighty : « with power greater than target creature's power » (numéro de la cible, force relue à la résolution). */ powerGreaterThanTarget?: number; /** « They can't be regenerated » / « A creature destroyed this way can't be regenerated » (701.19c). */ noRegen?: boolean; /** Ajani Vengeant : « all lands target player controls » (numéro de la cible joueur). */ player?: number; countersOnSelf?: boolean; exceptCreated?: boolean; /** The Nipton Lottery : « destroy all other creatures » (sauf le permanent tiré au hasard). */ exceptChosen?: boolean; /** The Moment : « with mana value less than or equal to the number of time counters on ~ » (compté à la résolution). */ maxMvCounters?: string; /** Steel Hellkite : « with mana value X ». */ manaValueX?: boolean; /** « whose controller was dealt combat damage by this creature this turn ». */ controllerDamagedBySelf?: "combat" | "any" }
  /** « you may exile it » : la carte de l'événement (morte) quitte le cimetière pour l'exil. */
  | { type: "exileEventCard"; /** Grasping Giant : « exile that creature until ~ leaves the battlefield » (610.3). */ untilLeaves?: true }
  /** No Mercy : « Whenever a creature deals damage to you, destroy it. » (la créature de l'événement). */
  /** `ifAttacked` : Berserk, « destroy that creature if it attacked this turn ». */
  /** Mercurial Kite, Vertigo Spawn : « tap that creature » (le permanent de l'événement, 701.26a). */
  | { type: "tapEvent" }
  | { type: "destroyEvent"; /** « It can't be regenerated » (701.19c). */ noRegen?: boolean; ifAttacked?: boolean; /** Ohran Viper, Thicket Basilisk : « destroy that creature at end of combat » (capacité retardée, 603.7). */ atEndOfCombat?: boolean; /** Goblin Sappers : la créature ciblée (n° de cible) au lieu de celle de l'événement ; `andSelf` : la source aussi. */ target?: number; andSelf?: boolean }
  /** Grafted Exoskeleton : « sacrifice that permanent » (le permanent de l'événement, s'il est encore là et qu'on le contrôle). */
  | { type: "sacrificeEvent"; /** Slow Motion : « that player sacrifices that creature » : le joueur de l'événement, s'il la contrôle encore ; `controller` : « the controller of that creature sacrifices it » (l'Anneau, à la fin du combat). */ by?: "event" | "controller" }
  /** Berserk : « At the beginning of the next end step, destroy that creature if it attacked this turn. » (capacité retardée, 603.7). */
  | { type: "delayedDestroyTarget"; target: number; ifAttacked: boolean }
  /** Serpent's Soul-Jar : jusqu'à la fin du tour, lancer un sort de ce type parmi les cartes exilées avec la source. */
  | { type: "castExiledWith"; types: string[] }
  /** Hideaway N (702.75a) : regarder les N cartes du dessus, en exiler une face cachée (liée à la source), le reste dessous dans un ordre aléatoire. */
  | { type: "hideaway"; count: number }
  /** « You may play the exiled card without paying its mana cost » : la carte cachée par la source (702.75b). */
  | { type: "playHideaway" }
  /** Dauthi Voidwalker : « Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost. » (choix à la résolution). */
  | { type: "playChosenExiledFree"; counter: string }
  /** Cavalier of Gales : « shuffle it into its owner's library ». */
  | { type: "shuffleEventCard" }
  /** Cavalier of Gales : mettre N cartes de sa main sur le dessus de sa bibliothèque. */
  /** « discard three cards » : les cartes de sa main sont choisies à la résolution. */
  /** `unlessType` : « discard two cards unless you discard an artifact card » (Tezzeret) : une seule carte de ce type suffit. */
  /** `optional` : « you may discard a card » lu comme action (apprendre, 701.48 : sans réserve en Commander, on peut défausser puis piocher, ou ne rien faire). */
  /**
   * « Target player discards a card », « Each opponent discards two cards », « that player discards a card at random » :
   * chaque joueur concerné choisit dans sa main (701.9b), sauf au hasard.
   */
  | { type: "discardPlayers"; who: Who; count: number; /** Lord Xander : « discards half the cards in their hand, rounded down » : la moitié de la main de chaque joueur, à la place de `count` (107.1a). */ moitie?: "up" | "down"; /** Mind Sludge : « discards a card for each Swamp you control », Mind Twist : « discards X cards at random » : quantité lue avant le choix (`count` est alors ignoré, `lisibleAvantEffets`). */ countAmount?: Amount; /** Your Nightmares Are Delicious : « who has more than five cards in hand discards cards equal to the difference » (`count` est alors ignoré). */ downTo?: number; random?: boolean; /** Karn Liberated : « exiles a card from their hand » (exil choisi par le joueur, pas une défausse) ; `orPermanent` : Nicol Bolas, « … or a permanent they control ». */ exile?: boolean; orPermanent?: boolean; /** Plaguecrafter : « Each player who can't discards a card » : seulement les joueurs qui n'avaient aucun permanent à sacrifier pour le `sacrificeMany` précédent. */ ifCantSacrifice?: boolean }
  /** Marqueurs de joueur : « each opponent gets two rad counters » (Nuka-Cola Vending Machine, radiation). */
  /** « The Ring tempts you » (701.54) : le joueur choisit une créature qu'il contrôle comme porteur de l'Anneau. */
  | { type: "ringTempts" }
  /** « Transform this creature » (701.28) : la source se transforme (Bloodline Keeper, Huntmaster of the Fells). */
  /** Cartes à bascule de Kamigawa (710) : « flip ~ », « you may flip it » (choix à la résolution). */
  | { type: "basculer"; optional?: true }
  | { type: "transformSelf"; /** Search for Azcanta : « you may transform ~ » (choix demandé à la résolution). */ optional?: boolean }
  /** « It becomes night » / « it becomes day » (726.2). */
  | { type: "setDayNight"; to: "day" | "night" }
  /** Redirect, Misdirection : le lanceur choisit de nouvelles cibles pour le sort ciblé (115.7). */
  | { type: "changeTargets"; target: number; /** Spellskite : une des cibles devient la source. */ toSelf?: boolean; /** « change the target » : la cible doit changer si possible (115.7a). */ mustChange?: boolean }
  /** « Venture into the dungeon » (701.49) ; `undercity` : « venture into Undercity » (725.2). */
  | { type: "venture"; undercity?: boolean }
  /** « You take the initiative » (725.2). */
  | { type: "takeInitiative"; who: Who }
  /** Radiation (725.? / 702 « rad counters ») : au début de la phase principale précombat, meuler autant de cartes que de marqueurs rad ; chaque carte non-terrain fait perdre 1 PV et retire un marqueur. */
  | { type: "radiation" }
  /** Capacité retardée sur plusieurs objets (603.7) : « At the beginning of the end step, exile / sacrifice / return those objects ». */
  | { type: "delayedBatch"; action: "exile" | "sacrifice" | "returnHand" | "commandZone" | "returnBattlefield" | "phaseOut" | /** Glimpse the Impossible : « put them into your graveyard » (celles qui sont encore exilées). */ "toGraveyard"; tapped?: boolean; extraCounters?: boolean; /** Vanish into Memory : « If you do, discard cards equal to that creature's toughness » (endurance une fois revenue). */ discardToughness?: boolean }
  /** Vitesse (702.179) : « increase your speed by 1 » (jusqu'à 4). */
  | { type: "increaseSpeed" }
  /** L'Anneau (niveau 3) : « that creature's controller sacrifices it at end of combat » (la créature de l'événement). */
  | { type: "sacrificeEventAtEndOfCombat" }
  /** Mardu Blazebringer : « When ~ attacks or blocks, sacrifice it at end of combat » (la source). */
  | { type: "sacrificeSelfAtEndOfCombat" }
  | { type: "playerCounters"; who: Who; kind: string; count: Amount; /** Survivor's Med Kit : « loses all rad counters » (tous les marqueurs de ce type sont retirés). */ loseAll?: true }
  /**
   * « you may pay {E}{E} », « you may pay eight {E} », « you may pay an amount of {E} equal to that permanent's mana value », « you may pay one or more {E} »
   * (`amount: "any"`) : payé à la résolution (choix demandé avant) ; les effets suivants marqués `ifPaid` n'ont lieu que s'il a payé (« If you do », « If you pay »).
   */
  | { type: "payEnergy"; amount: Amount | "any" }
  /** Myr Battlesphere : « you may tap X untapped Myr you control » : X choisi à la résolution (les permanents engagés) ; « If you do » suit (`ifPaid`). */
  | { type: "tapUntappedX"; filter: PermanentFilter }
  /** Myr Battlesphere : « deals X damage to the player or planeswalker it's attacking » (la source attaque ; 506.3). */
  | { type: "damageAttacked"; amount: Amount; /** Mage Slayer : « it deals damage equal to its power to the player or planeswalker it's attacking » (la créature de l'événement attaque et inflige). */ fromEvent?: boolean; /** Hellrider, Scorch Spitter : « it deals N damage to the player or planeswalker it's attacking » : c'est la créature de l'événement qui attaque, la source des blessures reste ~. */ attackerFromEvent?: boolean }
  /** Filigree Racer : « target instant or sorcery card in your graveyard gains jump-start until end of turn » (702.133a). */
  | { type: "grantJumpStart"; target: number }
  /** Desdemona : « … gains escape until end of turn. The escape cost is equal to its mana cost plus exile N other cards from your graveyard » (702.138). */
  | { type: "grantEscape"; target: number; exile: number }
  /** Snapcaster Mage : « target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost » (702.34). */
  | { type: "grantFlashback"; target: number; /** The Fugitive Doctor : « gains flashback {2}{R}{G} ». */ cout?: string; /** Archmage's Newt : « gains flashback {0} … instead if ~ is saddled » : le coût si la source est sellée. */ coutSiSellee?: string }
  /** Past in Flames, Will of the Jeskai, Backdraft Hellkite : « Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost. »
   *  (611.2c : seulement les cartes présentes à la résolution). */
  | { type: "grantFlashbackAll"; types: string[] }
  /** The Grim Captain's Locker : « Until end of turn, each creature card in your graveyard gains "Escape—{3}{B}, Exile four other cards from your graveyard." » (702.138). */
  | { type: "grantEscapeAll"; types: string[]; mana: string; exile: number }
  | { type: "discardChoose"; count: number; /** Felothar : « discard cards equal to its power » : une quantité lue à la résolution (`count` est alors ignoré). */ countAmount?: Amount; /** Hordewing Skaab : « discard that many cards » (le nombre de la capacité déclenchée, `eventAmount`) ; `count` est alors ignoré. */ countEvent?: true; /** Chart a Course : « discard a card unless you attacked this turn » : rien à défausser si la condition tient au moment du choix (après la pioche). */ unlessCond?: StaticCondition; /** Illuminate History : « Discard any number of cards » (`count` vaut 99, au plus la main). */ anyNumber?: boolean; /** Mind Maggots : « discard any number of creature cards » : seules les cartes de ce type sont des choix possibles. */ onlyType?: string; drawFirst?: Amount; /** Ancient Excavation : « for each card drawn this way » : les cartes vraiment piochées par `drawFirst`. */ countDrawn?: true; unlessType?: string; /** Wonderscape Sage : rien à défausser si le terrain du coût avait un type de terrain non de base (`sacrificedNonbasicLandType`). */ unlessCostNonbasicLand?: true; thenDraw?: number; /** Fable of the Mirror-Breaker : « draw that many cards » (autant que de cartes défaussées). */ thenDrawThatMany?: boolean; optional?: boolean; learn?: boolean; /** Azor's Gateway : « exile a card from your hand » : exilée au lieu d'être défaussée, liée à la source (`exiledWith`). */ exileLinked?: boolean; /** Lukka : « If a creature card was discarded this way, draw two cards instead. » */ thenDrawIfType?: { type: string; count: number } }
  /** Heart-Shaped Herb : on peut sacrifier une créature, qui revient sous le contrôle de son propriétaire avec des marqueurs ; on devient le monarque. */
  | { type: "sacrificeReturn"; counters: number; monarch: boolean }
  /** Spirit-Sister's Call : « Choose target permanent card in your graveyard. You may sacrifice a permanent that shares a card type with the chosen card. If you do, return the chosen card … to the battlefield » (`exileIfLeaves` : « it gains "If this permanent would leave the battlefield, exile it instead…" »). */
  | { type: "sacrificeSharedReturn"; target: number; exileIfLeaves: boolean }
  | { type: "handToTop"; count: number; drawFirst?: number }
  /** Sylvan Library : choisir des cartes de la main piochées ce tour (après avoir pioché `drawFirst` cartes). */
  | { type: "chooseDrawn"; count: number; drawFirst?: number }
  /** Pour chaque carte choisie par l'effet précédent : payer `life` PV pour la garder, sinon la remettre sur le dessus. */
  | { type: "payLifeOrTop"; life: number }
  /** Incandescent Soulstoke : une carte de sa main sur le champ de bataille (au choix), célérité, sacrifiée à la fin du tour. */
  /** Incandescent Soulstoke (`subtype`), Growth Spiral (`land`, pioche d'abord `drawFirst` cartes). */
  /** Last March of the Ents (`any` : autant de créatures que voulu), Shadowfax (`lesserPower` : force inférieure à la source, `attacking` : engagée et attaquante). */
  | {
      type: "putFromHand";
      /** Kaalia of the Vast : « tapped and attacking that opponent » : arrive attaquante contre le joueur que la source attaque (508.4), sans question. */
      sameDefender?: boolean;
      subtype?: string;
      land?: boolean;
      drawFirst?: Amount;
      haste: boolean;
      sacrificeAtEnd: boolean;
      any?: boolean;
      /** Tooth and Nail : « up to two creature cards » (au plus ce nombre de cartes de créature). */
      upTo?: number;
      lesserPower?: boolean;
      attacking?: boolean;
      /** Elvish Pioneer, Curzon Dax, Goblin Lackey : « a basic land card », « a creature card with mana value 3 or less », « a Goblin permanent card » de sa main (filtre sur la carte). */
      filter?: PermanentFilter;
      /** « … from your hand onto the battlefield tapped » (Elvish Pioneer, Terrain Generator). */
      tapped?: boolean;
      /** Paladin Elizabeth Taggerdy : « with mana value X or less …, where X is ~'s power » (force de la source au moment du choix). */
      maxMvSelfPower?: boolean;
      /** Broodcaller Scourge : « with mana value less than or equal to that damage » (la quantité de l'événement). */
      maxMvEvent?: true;
      /** Zara, Renegade Recruiter : « look at defending player's hand. You may put a creature card from it onto the battlefield under your control tapped and attacking … » (carte de la main du joueur attaqué). */
      fromDefenderHand?: boolean;
      /** Zara : « Return that creature to its owner's hand at the beginning of the next end step. » */
      returnAtEnd?: boolean;
      /** The First Tyrannic War : « If its mana cost contains {X}, it enters with a number of +1/+1 counters on it equal to … » (614.1c, `ifManaCostX` : seulement si le coût de mana de la carte contient {X}). */
      counters?: { kind: string; count: Amount; ifManaCostX?: boolean };
    }
  /** Storm Fleet Negotiator : « Parley — each player reveals the top card of their library. For each nonland card revealed this way, you create a Map token. Then each player draws a card. » */
  | { type: "parleyMaps" }
  /** Explore : « You may play an additional land this turn. » */
  | { type: "extraLand"; count: number }
  /**
   * Haunting Voyage, Wake the Dead : des cartes de créature de son cimetière, choisies à la résolution,
   * du type choisi en lançant (`chosenType`), toutes si le sort a été présagé (`allIfForetold`).
   */
  /** Pyre of Heroes : une créature de la bibliothèque qui partage un type avec la créature sacrifiée, de valeur de mana +1. */
  | { type: "searchSharingType"; mvPlus: number }
  /** Descendants' Fury : sacrifier une des créatures qui ont infligé des blessures, révéler jusqu'à une créature de même type. */
  | { type: "sacrificeOneReveal" }
  /** `permanents` : cartes d'artefact et/ou d'enchantement non-Aura de valeur de mana X ou moins (Dance of the Manse) ;
   *  `upTo` : « jusqu'à X » (aucun minimum) ; `bigX` : si X vaut 6 ou plus, elles sont aussi des créatures 4/4. */
  | { type: "returnCards"; /** Bloodline Bidding : « return all creature cards of the chosen type » : toutes les cartes qui conviennent, sans choix. */ all?: boolean; count: number | "X"; /** Port of Karfell : « return a creature card from your graveyard to the battlefield tapped » (choix obligatoire s'il y en a un, arrive engagée). */ required?: boolean; tapped?: boolean; chosenType?: boolean; allIfForetold?: boolean; sacrificeAtEnd?: boolean; permanents?: boolean; upTo?: boolean; bigX?: boolean }
  /** Horde of Notions : la carte ciblée du cimetière se joue gratuitement ce tour-ci. */
  /**
   * Replicating Ring : « create eight colorless snow artifact tokens named Replicated Ring with "{T}: Add one mana of any color." » :
   * un jeton d'artefact (non créature) défini par son nom et son texte ; `snow` : supertype neige.
   */
  | { type: "customArtifactToken"; name: string; count: Amount; text: string; snow?: boolean; /** Roxanne : « create a tapped … token » */ tapped?: boolean; /** Tamiyo's Notebook : « a legendary colorless Book artifact token ». */ legendary?: boolean; subtype?: string; /** Everquill Phoenix : « a red artifact token ». */ color?: string }
  | { type: "playFromGraveyard"; target: number }
  /** Jorn (Kaldring) : « You may play target snow permanent card from your graveyard this turn. If you do, it enters tapped » (permission jusqu'à la fin du tour, coût normal ; `tapped` : arrive engagé). */
  | { type: "playFromGraveyardTurn"; target: number; tapped?: boolean }
  /** Emry : « Choose target artifact card in your graveyard. You may cast that card this turn. » (en payant, aux timings normaux). */
  | { type: "castFromGraveyardTurn"; target: number; /** Jace, Telepath Unbound : « If that spell would be put into your graveyard, exile it instead. » */ exileInstead?: boolean };
