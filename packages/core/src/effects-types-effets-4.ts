import type { RegleMana } from "./mana-regle.js";
import type { SpellClass } from "./statics.js";
import { type Amount, type Who } from "./effects-types-quantites.js";
import { type PermanentFilter } from "./effects-types-filtres.js";
import type { FiltreLancerGratuit } from "./effects-types-effets-8.js";
import { type DigPick } from "./effects-types-sorts.js";

export type EffectPart4 =
  /** Renforcer N (701.39) : N marqueurs +1/+1 sur la créature d'endurance la plus faible que l'on contrôle (choix en cas d'égalité) (Cached Defenses). */
  | { type: "bolster"; count: Amount }
  /** Adapter N (701.46) : N marqueurs +1/+1 sur la source si elle n'a aucun marqueur +1/+1 (Zegana, Utopian Speaker). */
  | { type: "adapt"; count: number }
  /** Endurer N (701.63) : N marqueurs +1/+1 sur le permanent, ou un jeton Esprit blanc N/N (choix ; jeton seulement s'il n'est plus sur le champ de bataille). `who` : « ~ » (la source) ou « it » (la carte de l'événement). */
  | { type: "endure"; count: Amount; on: "self" | "event" }
  /** Échanger les totaux de vie (701.12, 119.7) : deux joueurs (Soul Conduit, « two target players exchange life totals ») ; `a`/`b` : index de cible, `you` pour le contrôleur. */
  | { type: "exchangeLife"; a: number | "you"; b: number }
  /** Le total de vie devient N (119.5 : gain ou perte de la différence) : Blessed Wind, « target player's life total becomes 20 ». */
  | { type: "setLife"; who: Who; value: Amount }
  /** Mana d'une couleur au choix (« Add one mana of any color »), choisie à l'activation. */
  | { type: "manaAny"; count: number | "greatestPower"; /** Opal Palace : « any color in your commander's color identity » (903.4). */ identity?: boolean; /** Qui reçoit le mana (« that player adds … », « each player adds … ») ; absent : le contrôleur. */ who?: Who; /** « Spend this mana only … » (106.6). */ regle?: RegleMana; persist?: boolean; persistCombat?: boolean }
  /** Opal Palace, Study Hall : « If/When you spend this mana to cast your commander, … » : le mana ajouté porte cet effet. */
  | { type: "manaRider"; rider: "commanderCounters" | "commanderScry" | "creatureHaste" | "creatureCounter" | "copier" }
  /** « Add {G} for each Elf you control », « Add an amount of {G} equal to ~'s power » ; `mana: "any"` : n mana de la couleur choisie. */
  /** `restrict` : « Spend this mana only to cast noncreature spells » (Immortus) : mot de type, éventuellement « Noncreature ». */
  | { type: "manaPer"; mana: string; amount: Amount; /** Karn, Legacy Reforged : « This mana can't be spent to cast nonartifact spells » : seuls les sorts de ce type (et toute capacité) peuvent le dépenser. */ onlySpellType?: string; /** Radiant Lotus : « Target player adds … » : le joueur visé (n° de cible) reçoit le mana. */ player?: number; /** Tanuki Transplanter : « Until end of turn, you don't lose this mana as steps and phases end ». */ persist?: boolean; /** « Firebending X » : « This mana lasts until end of combat ». */ persistCombat?: boolean; restrict?: string; /** Elementalist's Palette : « Spend this mana only on costs that contain {X} ». */ xOnly?: boolean; /** Qui reçoit le mana (« that player adds … », « each player adds … ») ; absent : le contrôleur. */ who?: Who; /** « Spend this mana only … » (106.6). */ regle?: RegleMana }
  /** « Add four mana in any combination of colors » (Baxter Building), « Add X mana in any combination of {U} and/or {R} » (Vivi) : le joueur choisit chaque mana (`GameState.pendingMana`). */
  | { type: "manaCombo"; count: Amount; allowed: string[]; /** Bigger on the Inside : « Target player adds two mana of any one color » : le joueur visé (n° de cible) reçoit le mana et fait le choix. */ player?: number; /** Photon : « add that much mana of any one color » : tout le mana est de la même couleur. */ sameColor?: boolean; /** Photon : « you don't lose this mana as steps and phases end ». */ persist?: boolean; /** Ashling, Rimebound : « Spend this mana only to cast spells with mana value 4 or greater ». */ restrictMinMv?: number; /** Interplanar Beacon : « two mana of different colors ». */ distinct?: boolean; /** « Spend this mana only to cast planeswalker spells » : type de sort permis (comme manaPer.restrict). */ restrict?: string; /** Les couleurs permises (à la place d'`allowed`) : la couleur choisie en arrivant (Sunken Citadel), celles de la source (Katilda), d'un de ses permanents (Meteor Crater), d'une carte de son cimetière (Corrupted Grafstone), des cartes exilées avec la source (Pit of Offerings). */ couleurs?: "choisie" | "source" | "permanents" | "cimetiere" | "exilees"; /** Open the Omenpaths : « two mana of any one color and two mana of any other color » : autant de couleurs différentes, `count` mana chacune. */ fois?: number; /** Qui reçoit le mana (« that player adds … », « each player adds … ») ; absent : le contrôleur. */ who?: Who; /** « Spend this mana only … » (106.6). */ regle?: RegleMana; persistCombat?: boolean }
  /**
   * « Return ~ from your graveyard to your hand. » ; `anyZone` : « Return ~ to its owner's hand » (Research the Deep : le sort en
   * cours de résolution ; Ringskipper : la carte au cimetière ; un permanent sur le champ de bataille).
   */
  | { type: "returnSelf"; anyZone?: boolean }
  /** Skyfisher Spider : « exile this card from your graveyard » (la source, si elle y est encore). */
  | { type: "exileSelfGraveyard" }
  /** Hantise (702.55a) : exiler la source de son cimetière, hantant la créature ciblée. */
  | { type: "hanter"; target: number }
  /** Suspension (702.62a) : « remove a time counter from ~ » (à l'entretien, si la carte est suspendue). */
  | { type: "suspendTick" }
  /** Suspension : « cast ~ without paying its mana cost » quand le dernier marqueur de temps est retiré. */
  | { type: "suspendCast" }
  /** Folie (702.35a) : la carte défaussée en exil peut être lancée pour son coût de folie, sinon elle va au cimetière. */
  | { type: "madnessCast" }
  /** Ninjutsu (702.49a) : la carte arrive de la main (ou de la zone de commandement) engagée et attaquante, comme l'attaquant renvoyé. */
  | { type: "ninjutsu" }
  /** Miracle (702.94a) : lancer la carte révélée pour son coût de miracle, pendant la résolution. */
  | { type: "miracleCast" }
  /** Deathmist Raptor : « return this card from your graveyard to the battlefield face up or face down » (`faceChoice` : le contrôleur choisit la face). */
  /** `haste` : « It gains haste » ; `exileIfLeaves` : « If it would leave the battlefield, exile it instead… » (Unearth 702.84a). */
  /** Talon Gates of Madara : « {4}: Put this card from your hand onto the battlefield. » (capacité activée depuis la main, 113.6b ; ce n'est pas jouer un terrain, 305.1). */
  /** `from: "command"` : Derevi, « Put ~ onto the battlefield from the command zone » (ce n'est pas la lancer : pas de taxe de commandant, 903.8). */
  | { type: "putSelfFromHand"; from?: "command" }
  /** Kozilek's Command : « Target player scries X » (701.22) : c'est le joueur visé qui range les cartes du dessus, une question (secrète) par carte, pendant la résolution. */
  | { type: "scryPlayer"; who: Who; count: Amount }
  | { type: "returnSelfToBattlefield"; faceChoice: boolean; /** Torrent Elemental : « Put this card from exile onto the battlefield tapped ». */ depuisExil?: true; /** Retrofitted Transmogrant : « with two +1/+1 counters on it ». */ counters?: { kind: string; n: number }; haste?: boolean; exileIfLeaves?: boolean; /** Jocasta : « tapped and attacking ». */ tapped?: boolean; attacking?: boolean; /** Journey to Eternity : « return this card to the battlefield transformed under your control » (712.14a ; sous le contrôle du contrôleur de la capacité). */ transformed?: boolean; underYou?: boolean; /** Gryff's Boon : « attached to target creature » (n° de la cible). */ attachTo?: number }
  /** « ~ gets +1/+1 until end of turn. » */
  /** `keywords` : « ~ can't be blocked this turn » (pseudo-mot-clé « can't be blocked »). */
  /** `x` : « ~ gets +1/+0 until end of turn for each creature you control », « ~ gets +X/+X …, where X is … » (quantité lue à la résolution). */
  | { type: "pumpSelf"; /** « gains your choice of flying or lifelink » : choisi à la résolution. */ chooseKeyword?: string[]; power: number; toughness: number; keywords?: string[]; /** « loses flying until end of turn » (Downdraft). */ lose?: string[]; x?: { amount: Amount; power: boolean; toughness: boolean; /** « +X/-X » (Chatterfang) : l'endurance reçoit l'opposé de la quantité. */ toughnessOpposite?: true } }
  /** Havoc Eater : provoque une créature par adversaire, puis des marqueurs selon leur force totale. */
  /** `each` : « goad each creature target player controls » (Maestros Confluence ; `player` : la cible joueur) ou « goad all creatures you don't control » (Disrupt Decorum). */
  | { type: "goad"; targets: number[]; /** Komainu Battle Armor : « each creature that player controls » : le joueur de l'événement. */ deLEvenement?: true; countersFromPower?: boolean; each?: PermanentFilter; player?: number; /** Sontaran General : « for each opponent, goad up to one target creature that player controls » : toutes les cibles à partir de `targets[0]`. */ fromIndex?: boolean; /** « each creature that had (a double strike) counter(s) put on it this way » : genre du marqueur, `*` pour tous. */ thisWayCounter?: string; /** Kang, Suspicious Captain : « ~ and that creature are goaded » : la source aussi. */ withSelf?: boolean; /** « for as long as you control ~ » : provocation qui dure tant que le lanceur contrôle la source (611.2b). */ whileYouControlSource?: boolean }
  /** Myriade : une copie engagée et attaquante pour chaque autre adversaire, exilée à la fin du combat. */
  | { type: "myriad" }
  /** Fabricate N : N marqueurs +1/+1 sur la source (la capacité a été acceptée) ou N jetons Servo (refusée). */
  | { type: "fabricate"; count: number }
  /** Encore : un jeton copie par adversaire, avec la célérité, sacrifié à la fin du tour. */
  | { type: "encore" }
  /** Cascade : exiler jusqu'à une carte non-terrain de plus petite valeur de mana, lançable gratuitement. */
  /**
   * Cascade ; Jodah : `legendary` (une carte légendaire non-terrain), `ofEvent` (de plus petite valeur
   * de mana que le sort de l'événement, et non que la source).
   */
  | { type: "cascade"; legendary?: boolean; ofEvent?: boolean }
  /**
   * Stock Up, Dihada −3 : regarder (ou révéler) les N cartes du dessus, en prendre `take` (« any » : autant
   * qu'on veut) parmi celles qui sont légendaires si `legendary`, le reste dessous ou au cimetière ;
   * `treasurePerRest` : un Trésor par carte mise au cimetière ainsi.
   */
  /** Flow State : « If there is an instant card and a sorcery card in your graveyard, instead put two of them into your hand » (`takeIf` : types présents au cimetière, nombre de cartes prises alors). */
  | { type: "digTop"; count: number; /** Icon of Ancestry : « you may reveal a … card … and put it into your hand » : la carte prise est montrée à tous (701.20). */ annoncer?: true; /** Necrosynthesis, Shrine of Piercing Vision : « the top X cards », X lu à la résolution (`count` est alors ignoré). */ countAmount?: Amount; take: number | "any"; legendary?: boolean; /** Glacial Revelation : « any number of snow permanent cards from among them » (cartes de permanent au supertype neige). */ snowPermanent?: boolean; /** Icon of Ancestry : « You may reveal a creature card of the chosen type from among them » (seulement une carte de créature du type choisi par la source ; `optional` : on peut ne rien prendre). */ chosenCreatureType?: boolean; optional?: boolean; reveal: boolean; /** `top` : Diabolic Vision, « the rest on top of your library in any order ». */ rest: "bottom" | "graveyard" | "top"; /** « in a random order » (sinon le propriétaire range les cartes, 401.4). */ randomOrder?: boolean; treasurePerRest?: boolean; takeIf?: { types: string[]; take: number } }
  /** Gathering Stone : « look at the top card of your library. If it's a card of the chosen type, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard. » (type choisi par la source) */
  | { type: "lookTopChosen"; mayGraveyard: boolean; /** Frost Augur, Scrying Sheets : « If it's a snow card » (supertype neige) au lieu du type choisi. */ snow?: boolean }
  /** Jace, the Mind Sculptor +2 : regarder la carte du dessus de la bibliothèque d'un joueur ; le lanceur peut la mettre dessous (seul lui la voit). */
  | { type: "lookTopMayBottom"; who: Who }
  /** Jace, the Mind Sculptor −12 : exiler toute la bibliothèque d'un joueur, puis il mélange sa main dans sa bibliothèque (vide). */
  | { type: "exileLibraryShuffleHand"; who: Who }
  /** Expressive Iteration : regarder les N cartes du dessus ; une en main, une dessous, le reste exilé (suivi de `playExiledThisTurn`). */
  | { type: "lookSplit"; count: number }
  /**
   * Siphon Insight, Gonti, Thief of Sanity : regarder les N cartes du dessus de la bibliothèque d'un joueur (`who` : cible ou joueur de l'événement),
   * en exiler une (face cachée si `faceDown` : seul celui qui l'exile la voit), le reste dessous (`randomOrder`) ou au cimetière ; suivi de `playExiledFree`.
   */
  | { type: "lookTopExileOne"; who: Who; count: number; faceDown: boolean; rest: "bottom" | "graveyard"; randomOrder?: boolean; /** The Dragon-Kami Reborn : « exile one of them face down with a hatching counter on it ». */ marqueur?: string }
  /** « You may play the exiled card this turn » / « You may play them this turn » : les cartes exilées par l'effet précédent, jouables ce tour. */
  /** `castOnly` : Ragavan, « Until end of turn, you may cast that card » (les terrains ne se jouent pas). */
  /** Tectonic Giant : « Exile the top two cards of your library. Choose one of them. » : le joueur choisit une des cartes exilées par l'effet précédent ; la suite (« you may play that card ») ne vise que celle-là. */
  | { type: "chooseExiledOne"; /** Author of Shadows : « Choose a nonland card exiled this way ». */ filter?: FiltreLancerGratuit }
  | { type: "playExiledThisTurn"; /** Primordial Mist : la carte exilée pour le coût (`ability.costExiledIds`). */ costExiled?: true; /** Rempli à l'exécution quand cet effet suit un lancer refusé (`castFree.ifNotCast`) : les cartes exilées par la capacité. */ cartes?: string[]; /** Urza, Lord High Artificer : « you may play that card without paying its mana cost » (les sorts seulement : un terrain se joue normalement). */ free?: boolean; /** Chandra, Hope's Beacon : « you may cast an instant or sorcery spell from among those exiled cards » (seules les cartes de ces types sont concernées). */ onlyTypes?: string[]; /** Durée : `duration` (« untilEndOfYourNextTurn » : Reckless Impulse ; « untilYourNextEndStep » : Ob Nixilis, Captive Kingpin ; sans : ce tour). */ castOnly?: boolean; /** Grenzo : « you may spend mana as though it were mana of any color to cast that spell ». */ anyColor?: boolean; /** Dire Fleet Daredevil : « mana of any type can be spent to cast that spell » (aussi {C}). */ anyType?: boolean; /** Dire Fleet Daredevil : « If that spell would be put into a graveyard, exile it instead » (614.1a). */ exileInstead?: boolean }
  /** Etali : exiler la carte du dessus de chaque bibliothèque, ses sorts se lancent gratuitement (pendant cette étape). */
  | { type: "exileTopEachCastFree" }
  /** Gix : exiler les N cartes du dessus de la bibliothèque d'un joueur ; les phrases suivantes parlent de « cartes exilées ainsi ». */
  /** `faceDown` : Necropotence, « Exile the top card of your library face down » (seul son propriétaire la voit). */
  /** `linked` : Scarlet Witch, « exile them face down » : les cartes restent liées à la source (« cards exiled with ~ »). */
  /** Chandra, Legacy of Fire : « Remove a loyalty counter from each of any number of permanents you control. » (choix à la résolution ; « that many » suit). */
  /**
   * Guff Rewrites History : « Those permanents' owners shuffle them into their libraries. Each player who controlled one of those permanents exiles cards
   * from the top of their library until they exile a nonland card, then puts the rest on the bottom of their library in a random order. Each player may
   * cast the nonland card they exiled without paying its mana cost. » (les cibles à partir de `target`).
   */
  | { type: "shuffleTargetsExileUntil"; target: number; castFree: boolean }
  /** Jace, Mirror Mage : « Draw a card and reveal it. » (la carte piochée est notée pour « that card's mana value »). */
  | { type: "drawReveal" }
  /** Teyo, Geometric Tactician : « Choose left or right. Until your next turn, each player may attack only the nearest opponent in the last chosen direction … ». */
  | { type: "chooseAttackDirection" }
  | { type: "removeCounterEach"; kind: string; filter: PermanentFilter }
  /** Thrull Parasite : « Remove a counter from target nonland permanent » (`kind` absent : n'importe quelle sorte, choisie à la résolution s'il y en a plusieurs). */
  | { type: "removeCounterTarget"; target: number; kind?: string; count: number }
  | { type: "exileTop"; who: Who; count: Amount; /** Arvinox : « the bottom card » (la carte du dessous). */ dessous?: true; faceDown?: boolean; linked?: boolean }
  /** Scarlet Witch : « you may cast a Hero or noncreature spell from among cards exiled with ~ without paying its mana cost » (`types` : l'un ou l'autre). */
  /** Alchemist's Refuge : « You may cast spells this turn as though they had flash » ; `next` : Savage Summoning, « The next creature spell you cast this turn … » (`classes` vide = tous les sorts). */
  | { type: "flashGrant"; classes: SpellClass[]; next: boolean; /** Progenitor's Icon : « The next spell of the chosen type you cast this turn » : le type de créature choisi par la source, lu à la résolution. */ chosenType?: boolean }
  | { type: "castExiledWithFree"; types: string[]; /** Nombre de cartes du dessus de la bibliothèque exilées face cachée (et liées à la source) juste avant le choix. */ exileFirst?: number }
  /**
   * Necropotence : « Put that card into your hand at the beginning of your next end step. » Crée une capacité déclenchée retardée (603.7)
   * pour les cartes exilées par l'effet précédent ; elle met la carte de l'événement dans la main de son propriétaire (`eventCardToHand`).
   */
  | { type: "delayedToHand" }
  /** Chrome Mox : « Imprint — … you may exile a nonartifact, nonland card from your hand » : la carte exilée est liée à la source (`imprinted`). */
  | { type: "imprint"; notTypes: string[]; /** Ugin's Labyrinth : « a colorless card with mana value 7 or greater » (carte sans couleur, valeur de mana minimale). */ colorless?: boolean; minManaValue?: number; /** Isochron Scepter : « an instant card with mana value 2 or less » (Panoptic Mirror : valeur de mana X, `threshold`). */ filter?: PermanentFilter; /** « you may exile … » : le joueur peut ne rien exiler. */ optional?: true }
  /** Corps de la capacité retardée de Necropotence : « put that card into your hand » (la carte de l'événement, tant qu'elle est exilée). */
  | { type: "eventCardToHand"; /** Undying Beast : « put it on top of its owner's library » (au lieu de la main). */ libraryTop?: true; /** Murderous Rider : « put it on the bottom of its owner's library » (avec `libraryTop`). */ libraryBottom?: true; /** God-Eternal Oketra : « put it into its owner's library third from the top » (index depuis le dessus, 2 pour la troisième). */ libraryPosition?: number }
  /** The Locust God : « return it to its owner's hand at the beginning of the next end step » (capacité retardée sur la carte de l'événement là où elle est) ; `optional` : « you may » (Tiana). */
  | { type: "eventCardToHandAtEnd"; optional?: true; /** Avacyn, Angel of Horror : « return that card to the battlefield under your control at the beginning of the next end step ». */ toBattlefield?: "you" | "owner"; /** « your next end step » : l'étape de fin du contrôleur (Desert Warfare). */ yourNext?: true }
  /** Windscouter : « When ~ attacks or blocks, return it to its owner's hand at end of combat » ; Wall of Tears : « return that creature … » (la créature de l'événement) ;
   * Scrappy Bruiser : après une cible, cette cible (603.7 : capacité retardée au début de l'étape de fin de combat, 511.2). */
  | { type: "toHandAtEndOfCombat"; of?: { target: number }; /** Wall of Tears : « blocks a creature, return that creature » : la créature bloquée par la source de l'événement. */ blocked?: true }
  /** Gix : « You may play lands and cast spells from among cards exiled this way without paying their mana costs » (sans limite de durée). */
  /** `paid` : Praetor's Grasp, « You may play that card for as long as it remains exiled » (en payant son coût). */
  /** Nashi, Moon Sage's Scion : « Until end of turn, you may play one of those cards. If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost. » (une seule des cartes exilées ; `castPermission.oneOf`). */
  | { type: "playOneExiledPayLife" }
  | { type: "playExiledFree"; lands: boolean; landsOnly?: boolean; paid?: boolean; /** « That spell has undaunted. » */ undaunted?: true; /** Hostage Taker : « mana of any type can be spent to cast that spell ». */ anyType?: boolean; /** Brainstealer Dragon, Cunning Rhetoric : « you may spend mana as though it were mana of any color to cast it ». */ anyColor?: boolean; /** Narset, Enlightened Master : « Until end of turn, you may cast noncreature spells from among those cards … » : ce tour seulement, et seulement ces sorts. */ thisTurn?: boolean; notTypes?: string[]; /** Vivien, Champion of the Wilds : « you may cast it if it's a creature spell » : seulement les cartes de ces types (minuscules). */ onlyTypes?: string[]; /** Unstable Amulet : « until you exile another card with this artifact » : la carte exilée avant par la même source perd la permission. */ untilNextExile?: boolean }
  /** Annihilateur : le joueur que la créature attaque sacrifie des permanents de son choix. */
  /** `countOf` : Ulamog, the Defiler, « annihilator X, where X is the number of +1/+1 counters on it » (lu à la résolution, sur la source). */
  | { type: "defenderSacrifices"; count: number; countOf?: Amount }
  /**
   * Ingenious Smith, Wakanda Forever! : regarder (ou révéler) les N cartes du dessus, puis pour chaque
   * prise (facultative, une carte au plus) en mettre une du type demandé en main ou sur le champ de
   * bataille (avec un marqueur éventuel), le reste dessous ou au cimetière.
   */
  | { type: "digPicks"; count: number; /** Gishath : « reveal that many cards » (le nombre de l'événement, ici les blessures de combat infligées). */ countEvent?: boolean; /** Animist's Awakening : « Reveal the top X cards » (le X du sort). */ countX?: boolean; /** Muzzio, Necrosynthesis : « the top X cards, where X is … » : une quantité lue à la résolution. */ countAmount?: Amount; /** Wilfred Mott : le nombre de cartes est celui des marqueurs de ce genre sur la source, à la résolution. */ countersOnSelf?: string; /** Fomori Vault : « where X is the number of artifacts you control » : le nombre de permanents du filtre que son contrôleur contrôle, à la résolution. */ countPermanents?: PermanentFilter; reveal: boolean; picks: DigPick[]; /** Birthing Ritual : « Then you may sacrifice a creature. If you do, … mana value X or less …, where X is 1 plus the sacrificed creature's mana value » : sacrifice facultatif après le regard ; sans lui, rien n'est pris. */ sacrifice?: { filter: PermanentFilter; mvPlus: number }; /** `hand` : Your Fate Is Thrice Sealed, « and the rest into your hand ». */ rest: "bottom" | "graveyard" | "hand"; /** « in a random order » (sinon le propriétaire range les cartes, 401.4). */ randomOrder?: boolean }
  /**
   * Roots of Wisdom : rendre en main une carte de son cimetière (cartes meulées juste avant comprises) d'un des
   * types ou sous-types donnés ; `orDraw` : « If you can't, draw a card. »
   */
  /** Tyvar : « you may return a creature card with mana value 2 or less from your graveyard to the battlefield » (`to`, `maxMv`, `optional`). */
  | { type: "returnChoose"; kinds: { type?: string; subtype?: string }[]; orDraw?: boolean; to?: "hand" | "battlefield"; maxMv?: number; optional?: boolean; /** Teval : « to the battlefield tapped ». */ tapped?: boolean; /** Eerie Ultimatum, Seasons Past : « any number of … cards with different names / mana values » : autant de cartes que voulu, deux à deux différentes. */ any?: "names" | "manaValues" }
  /** T'Chaka : après une meule, une carte du type demandé parmi les cartes meulées peut aller en main. */
  /** Mole Module : « onto the battlefield » (`to`, `tapped`) ; Transwarp Hub : « up to two artifact cards » (`max`). */
  | { type: "takeMilled"; types: string[]; to?: "battlefield"; tapped?: boolean; max?: number; /** Your Mistake Is My Triumph : « Each player mills three cards. Then you put a permanent card from among the milled cards onto the battlefield under your control » (parmi les cartes de tous les joueurs, prise obligatoire). */ fromAll?: boolean }
  /**
   * Risen Reef : la carte du dessus, sur le champ de bataille engagée si c'est un terrain (au choix), sinon en main ;
   * `permanent` (N'Yami-Class Mother Ship) : n'importe quelle carte de permanent, sur le champ de bataille dégagée.
   */
  /** `stays` : sinon la carte reste sur la bibliothèque (Raiders' Karve), au lieu d'aller en main (Risen Reef). */
  | { type: "topLandOrHand"; permanent?: boolean; stays?: boolean }
  /** Cream of the Crop : regarder les X cartes du dessus (X : force de la créature arrivée), en garder une dessus, le reste dessous. */
  | { type: "lookTopKeepOne" }
  /** Selvala : le contrôleur de la créature arrivée pioche si sa force est la plus grande. */
  | { type: "drawIfGreatestPower" }
  /** « Put a +1/+1 counter on target Elemental you control. » */
  /** `x` : « Put X +1/+1 counters on target creature, where X is … » (Flame On!) : lu à la résolution. */
  | { type: "counterTarget"; target: number; kind: string; count: number; x?: Amount; /** Lost in the Maze : « each of those creatures you don't control » : seulement les cibles qui conviennent encore à ce filtre à la résolution. */ parmi?: PermanentFilter; /** The Night of the Doctor : « Put your choice of a first strike, vigilance, or lifelink counter on it » (choix à la résolution, `kind` recommandé). */ choiceKinds?: string[]; /** Silkguard : « on each of up to X target creatures » : chaque cible à partir de `target`. */ each?: boolean }
  /** Nova Flame : « It deals damage equal to its power to each other creature » (la créature ciblée `source` inflige, après les marqueurs). */
  | { type: "biteAll"; source: number; /** Chandra's Ignition : « … and each opponent ». */ opponents?: boolean; /** « … to each opponent » seulement (aucune créature). */ noCreatures?: boolean }
  /** Find // Finality : « You may put two +1/+1 counters on a creature you control » : la créature est choisie à la résolution (pas une cible). */
  | { type: "counterChoose"; filter: PermanentFilter; kind: string; count: number; optional?: boolean }
  /** « Put a +1/+1 counter on each Plant creature you control. » */
  /** `player` : « each creature target player controls » (Collective Effort) : numéro de la cible joueur. */
  | { type: "counterAll"; filter: PermanentFilter; kind: string; count: Amount; player?: number; other?: boolean }
  /** Seize the Day : « Untap target creature. » */
  /** Twiddle, Puppet Strings : « You may tap or untap target creature » : le joueur choisit à la résolution (engager, dégager, ou rien). */
  | { type: "tapOrUntap"; target: number | /** Sword of the Paruns : « tap or untap equipped creature ». */ "hote" }
  /** Teferi, Who Slows the Sunset : « Untap the chosen permanents you control. Tap the chosen permanents you don't control. » (les cibles facultatives choisies). */
  | { type: "untapTapChosen"; targets: number[] }
  | { type: "untapTarget"; target: number; /** Avec une cible `anyNumber` : toutes les cibles à partir de `target` (Colossal Heroics : « Untap those creatures »). */ each?: boolean };
