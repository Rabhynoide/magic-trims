import { type PermanentFilter } from "./effects-types-filtres.js";
import { type Amount, type ThisWay, type Who } from "./effects-types-quantites.js";
import { type ResolutionCost } from "./effects-types-cibles.js";
import { type SpellEffects } from "./effects-types-sorts.js";
import { type Effect } from "./effects-types-condition.js";
import { type TokenSpec } from "./effects-types-sorts.js";

export type EffectPart5 =
  /** « Untap all lands you control. », « Tap all creatures your opponents control. » : tous les permanents du filtre (un marqueur d'étourdissement retenu à la place d'un dégagement, 122.1g). */
  /** `player` : Naya Charm, « Tap all creatures target player controls » (n° de la cible joueur). */
  | { type: "tapAll"; filter: PermanentFilter; player?: number; /** Shrieking Mogg : « tap all other creatures » (sauf la source). */ exceptSelf?: boolean }
  | { type: "untapAll"; filter: PermanentFilter; player?: number; exceptSelf?: boolean }
  /** Numa, Joraga Chieftain : « distribute X +1/+1 counters among any number of target Elves » (X payé : `xValue` de la capacité). Répartition équitable entre les cartes choisies. */
  | { type: "distributeCounters"; filter: PermanentFilter; kind: string }
  /**
   * Blessing of Frost : « Distribute X +1/+1 counters among any number of creatures you control, where X is the amount of {S} spent to cast ~ » :
   * pas de cible (601.2d ne s'applique pas) ; à la résolution, le contrôleur attribue chaque marqueur, un par un, à l'un de ses permanents du filtre.
   */
  | { type: "distributeAmong"; filter: PermanentFilter; kind: string; amount: Amount }
  /**
   * 601.2d : « Distribute X +1/+1 counters among any number of target creatures you control » (Grove's Bounty), « distribute three +1/+1 counters
   * among one, two, or three target creatures » : un emplacement de cible par marqueur, à partir de `from` (comme `damageDivided`).
   */
  | { type: "countersDivided"; from: number; amount: Amount; kind: string }
  /** The Thing : « double the number of each kind of counter on any number of target permanents you control » (cibles choisies à la résolution, comme Numa). */
  | {
      type: "doubleCounters";
      /** Première cible (toutes les suivantes avec `anyNumber`, sinon celle-ci seulement : `single`). Absente : `on`. */
      target?: number;
      single?: boolean;
      /** Tanazir Quandrix, Primordial Hydra : « double the number of +1/+1 counters » (une seule sorte ; absente : chaque sorte). */
      kind?: string;
      /** Primordial Hydra : « on ~ » (`self`) ; Fractal Harness : « on it » (la créature de l'événement, `event`). */
      on?: "self" | "event";
      /** Bristly Bill, Spine Sower : « double the number of +1/+1 counters on each creature you control » (tous les permanents du filtre, sans cible). */
      each?: PermanentFilter;
    }
  /**
   * 603.12 / 608.2c : « you may <coût>. When you do, … » (Kitt Kanto, Grist −2, Kishla Trawlers) : un coût facultatif (non de mana) payé pendant
   * la résolution ; le joueur choisit alors s'il le paie et les objets qui le paient. La capacité réflexe qui suit (`afterCost`) n'existe que s'il l'a été.
   */
  | { type: "mayPayCost"; cost: ResolutionCost; /** Chain of Vapor : « that permanent's controller may … » : le joueur qui décide et paie (absent : le contrôleur). */ who?: Who; /** « … unless … » (118.12a) : la suite (`ifPaid: false`) n'a lieu que si personne n'a payé. `quiconque` : « unless any player pays » : chacun des joueurs de `who`, dans l'ordre du tour, jusqu'au premier qui paie. */ sauf?: "un" | "quiconque"; /** Egon, Greenbelt Rampager : « exile two cards from your graveyard. If you can't, … » : pas un choix, payé dès que c'est possible. */ obligatoire?: true; /** « pays {1} or 1 life », « sacrifices a creature or discards a card » : les autres façons de payer. */ ou?: ResolutionCost[] }
  /**
   * « Each opponent sacrifices a permanent of their choice unless they pay {1} », « For each creature, its controller sacrifices it unless they pay X life »
   * (118.12a, 101.4) : une fois par joueur, par permanent, par sort ou capacité de la pile, ou `fois` fois pour le contrôleur. Chacun décide et paie d'abord,
   * dans l'ordre du tour ; les sanctions de ceux qui n'ont pas payé ont ensuite lieu ensemble.
   */
  | { type: "chacunSauf"; pour: { joueurs: Who } | { permanents: PermanentFilter } | { detruits: true } | { pile: "opponents" } | { fois: Amount }; quiconque?: true; cost: ResolutionCost; ou?: ResolutionCost[]; sinon: SanctionSauf }
  /**
   * 608.2d : « you may pay {1}{G} » pendant la résolution (Springheart Nantuko) : le contrôleur répond (et paie) avant les effets ; « If you do, … » (`ifPaid`).
   * `ifAttached` : « … if ~ is attached to a creature you control » : le paiement n'est proposé que si la source est attachée à un permanent de ce genre.
   */
  | { type: "mayPayMana"; cost: string; ifAttached?: PermanentFilter }
  /** Capacité réflexe (603.12) : « When you do, … » met une nouvelle capacité sur la pile ; ses cibles sont choisies à ce moment-là. */
  | { type: "reflexive"; /** Explosion of Riches : « Whenever a card is drawn this way » : une capacité par carte piochée plus tôt dans la résolution. */ parCartePiochee?: true; effects: SpellEffects; /** « When you exile a nonland card this way, … » : seulement si un effet d'avant a déplacé un tel objet ; il devient « it », « that card » (603.12). */ ceci?: ThisWay; /** Unleash the Inferno : « When it deals excess damage this way, … » (120.10) ; X et « that amount » = l'excès. */ exces?: true; /** Priority Boarding : « Whenever you reveal a card with mana value less than the result this way, » : la carte révélée devient « it ». */ revelee?: true; /** Dáin Ironfoot : « create an Equipment token named Axe …. When you do, attach it to target creature » : « it » est le jeton de ce nom qui vient d'être créé. */ jetonNomme?: string; /** Tranquil Frillback : « choose up to that many — » : au plus autant de modes que de paiements (`ResolutionCost.fois`). */ modesPayes?: true; /** A Premonition of Your Demise : « When you reveal one or more nonland cards this way, … » (`revealTopToHand`) : « that much » = leur valeur de mana totale. */ revealedNonland?: boolean; afterCost?: boolean; /** Vraska, Golgari Queen : « You may sacrifice another permanent. If you do, you gain 1 life and draw a card. » : pas de capacité réflexe (603.12), la suite s'applique tout de suite si le coût a été payé. */ inline?: boolean; /** Dream Eater : « When you do, you may … » (le contrôleur choisit à la résolution). */ optional?: true; /** Nyssa of Traken : « When you sacrifice one or more artifacts this way, … that many … » : seulement si l'effet précédent en a sacrifié ; leur nombre devient celui de l'événement. */ sacrificedThisWay?: boolean; /** Narset of the Ancient Way : « When you discard a nonland card this way, … » : seulement si une carte défaussée par l'effet précédent n'a aucun de ces types ; elle devient la carte de l'événement (« that card »). */ ifDiscarded?: { notTypes: string[]; type?: string } }
  /** « Target creature gets +2/+2 and gains haste until end of turn. » */
  /** `x` : « gets +X/+X, where X is … » (Bast) : X s'ajoute à la force et/ou à l'endurance, lu à la résolution. */
  /** `each` : « any number of target creatures each get +1/+1 … » (Desperate Stand) : toutes les cibles à partir de `target` (spécification `anyNumber`). */
  | { type: "pumpTarget"; target: number; /** « Double the power of target creature » : la force à la résolution, négative comprise (701.10c). */ doubler?: boolean; /** « gains your choice of … » : choisi à la résolution. */ chooseKeyword?: string[]; /** Giver of Runes : protection contre « incolore ou la couleur de ton choix », choisie à la résolution. */ protectionChoice?: boolean; power: number; toughness: number; keywords: string[]; /** « loses flying until end of turn » (Downdraft). */ lose?: string[]; x?: { amount: Amount; power: boolean; toughness: boolean; /** « +X/-X » (Chatterfang) : l'endurance reçoit l'opposé de la quantité. */ toughnessOpposite?: true }; each?: boolean }
  /** « Creatures you control gain lifelink until end of turn. » */
  /** « Legendary creatures you control get +1/+0 and gain indestructible until end of turn. » ; `others` : sauf la source. */
  /** `power`/`toughness` : un nombre, ou X (Toxic Deluge : « All creatures get -X/-X »). */
  /** `untap` : « … get +1/+1 until end of turn. Untap those creatures. » (Jeskai Ascendancy). */
  | { type: "grantAll"; filter: PermanentFilter; keywords: string[]; /** Faith's Shield : « you and each permanent you control gain protection from the color of your choice » : le contrôleur reçoit aussi la protection contre cette couleur (702.16e). */ andYou?: boolean; /** Linvala, Shield of Sea Gate : « Choose hexproof or indestructible. Creatures you control gain that ability » : le contrôleur choisit à la résolution (`keywords` est alors rempli par le choix). */ chooseKeyword?: string[]; /** « loses flying until end of turn ». */ lose?: string[]; power?: number | "X" | "-X"; toughness?: number | "X" | "-X"; others?: boolean; xFrom?: Amount; untap?: boolean; sameDefender?: boolean; /** « Creatures target player controls get -1/-1 until end of turn » (Marsh Casualties) : le numéro de la cible joueur. */ ofTarget?: number; /** Localized Destruction : « each creature you control with power equal to the amount of {E} paid this way » (force comparée à la résolution). */ powerEquals?: Amount; /** Phyresis Outbreak : « … gets -1/-1 until end of turn for each poison counter its controller has » : la force et l'endurance sont multipliées par les marqueurs poison du contrôleur de chaque créature. */ perControllerPoison?: boolean; /** « [other] creatures that player controls » : seulement chez ces joueurs, sauf la cible `sauf` (`lecteurs/interdictions-suite.ts`). */ chez?: Who; sauf?: number }
  /** Équiper : attache la source à la cible. */
  | { type: "attach"; target: number }
  /** Reconfigurer (702.151a) : « Unattach this permanent » (Lizard Blades). */
  | { type: "unattachSelf" }
  /** Seller (702.171a) : la Monture devient sellée jusqu'à la fin du tour. */
  /** Guidelight Matrix : « Target Mount becomes saddled until end of turn » (`target` ; aucune créature ne l'a sellée). */
  | { type: "saddled"; target?: number }
  /** Station : des marqueurs de charge égaux à la force de la créature engagée. */
  | { type: "station" }
  /** Fabrication (702.167a) : la carte exilée revient sur le champ de bataille transformée. */
  | { type: "craftReturn" }
  /** Fusion (701.42) : la source et la carte nommée, possédées et contrôlées par le lanceur, sont exilées puis fusionnées (Gisela et Bruna). */
  | { type: "meld"; partner: string; partnerType: string; into: string }
  /** Hammer of Nazahn : « attach that Equipment to target creature you control » (l'équipement de l'événement). */
  | { type: "attachEventTo"; target: number }
  /** Thieving Skydiver : « If that artifact is an Equipment, attach it to ~ » (l'Équipement visé s'attache à la source). */
  | { type: "attachTargetToSelf"; target: number }
  /** Hero's Blade : « attach ~ to it » (la créature de l'événement). */
  | { type: "attachEvent" }
  /** « Sacrifice a creature » (au choix du contrôleur, à la résolution). */
  | { type: "sacrifice"; filter: PermanentFilter; another?: boolean; orElse?: Effect[] }
  /**
   * Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné (`who` : « each player », « that player »)
   * sacrifie `count` permanents du filtre, choisis par lui-même.
   */
  /** All Is Dust : « Each player sacrifices all permanents they control that are one or more colors » (aucun choix : tous les permanents qui conviennent, 701.21). */
  /** Selective Obliteration : « Each player chooses a color. Then exile each permanent unless it's colorless or it's only the color its controller chose. » (chaque joueur choisit à la résolution, dans l'ordre du tour). */
  | { type: "chooseColorExileOthers" }
  | { type: "sacrificeAll"; who: Who; filter: PermanentFilter }
  | { type: "sacrificeMany"; /** Thoughts of Ruin : « a land for each card in your hand » : ce nombre à la place de `count`, le même pour tous. */ nombre?: Amount; /** Witch-king, Bringer of Ruin : « with the least power among creatures they control ». */ leastPower?: true; /** « If they do, … » suit : noter si un sacrifice a eu lieu (`ifPaid`). */ suivi?: true; who: Who; count: number; filter: PermanentFilter; /** Devastating Dreams : « sacrifices X lands » : le X payé (`count` est ignoré). */ countX?: true; /** Legate Lanius : « a tenth of the creatures they control, rounded up » : `count` vaut ⌈n / fraction⌉ pour chaque joueur. */ fraction?: number; /** Curse of the Cabal : « half the permanents …, rounded down » : arrondi vers le bas. */ roundDown?: true; /** Ravenous Rotbelly : « sacrifices that many » : `count` est le `eventAmount` de la capacité réflexe. */ countEvent?: true; /** Crackling Doom : « a creature with the greatest power among creatures that player controls » : seules les créatures de plus grande force parmi celles du joueur peuvent être choisies. */ greatestPower?: true; /** Flare of Malice : « a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control » : seuls les permanents de plus grande valeur de mana parmi ceux de ce filtre (relatif au joueur qui sacrifie) peuvent être choisis. */ greatestMv?: PermanentFilter }
  /**
   * Cataclysm : chaque joueur concerné choisit dans `groups` ce qu'il garde parmi ses permanents de la réserve `pool`
   * (un artefact, une créature, un enchantement et un terrain ; six terrains ; jusqu'à deux créatures…), puis sacrifie le reste de `pool`.
   * `upTo` : « up to two creatures » (garder moins est permis).
   */
  /**
   * Agitator Ant, Orzhov Advokist : « each player may put two +1/+1 counters on a creature they control » ; Promise of Loyalty :
   * « Each player puts a vow counter on a creature they control and sacrifices the rest » (`sacrificeRest`). Chaque joueur choisit, APNAP.
   */
  /** Plague of Vermin : « Starting with you, each player may pay any amount of life. Repeat this process until no one pays life. Each player creates a token for each 1 life they paid this way. » */
  | { type: "payLifeRounds"; token: TokenSpec }
  | { type: "eachPutCounter"; who: Who; kind: string; count: number; optional: boolean; sacrificeRest?: boolean }
  /** Orzhov Advokist : « If a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn ». */
  | { type: "banAttackThisWay"; /** The Second Doctor : « Each opponent who does can't attack you or permanents you control during their next turn » : les adversaires qui ont pioché avec l'effet précédent (`drawUpTo`). */ fromDrew?: boolean }
  /** Promise of Loyalty, Immortal Obligation : « Each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it ». */
  | { type: "cantAttackYouWhileCounter"; kind: string; /** Immortal Obligation : aussi provoquée par vous, et ne peut pas bloquer vos créatures. */ goaded?: boolean; cantBlockYours?: boolean }
  /** World Queller : « You may choose a card type. If you do, each player sacrifices a permanent of their choice of that type. » (le contrôleur choisit le type à la résolution, puis chaque joueur son permanent, dans l'ordre du tour). */
  | { type: "sacrificeChosenType"; who: Who; optional: boolean }
  /** `destroy` : « Destroy the rest » (le reste est détruit, pas sacrifié : régénération possible). */
  | { type: "sacrificeKeep"; who: Who; pool: PermanentFilter; groups: { filter: PermanentFilter; count: number; upTo?: boolean }[]; destroy?: boolean; /** Consuming Tide : le reste retourne en main, en même temps pour tous les joueurs. */ bounce?: true }
  /** Rhys the Exiled : « Regenerate ~ » (bouclier de régénération jusqu'à la fin du tour). */
  /** `target` : Ezuri, « Regenerate another target Elf » (le bouclier va sur la cible). */
  | { type: "regenerate"; target?: number; /** Wrap in Vigor : « Regenerate each creature you control » (701.19 : un bouclier par permanent du groupe). */ filter?: PermanentFilter; /** Duskworker : « regenerate it » : la créature de l'événement. */ event?: true }
  /** « tap ~ ». */
  | { type: "tapSelf" }
  /** « Tap target creature » (Dispatch). */
  | { type: "tap"; target: number; /** Avec une cible `anyNumber` : toutes les cibles à partir de `target` (Nyssa of Traken). */ each?: boolean }
  /** Trial of a Time Lord : « the owner of each card exiled with this Saga puts that card on the bottom of their library » (401.4 : chaque propriétaire range les siennes). */
  | { type: "exiledWithToBottom" }
  /** River Song's Diary (Imprint) : « exile it instead of putting it into a graveyard as it resolves » : le sort de l'événement est exilé en se résolvant (614.1a), lié à la source (`exiledWith`, 607.2a). */
  | { type: "exileEventSpellOnResolve"; /** Feather : la carte exilée ainsi revient en main à la prochaine étape de fin. */ revient?: true }
  /** Champion of the Path : « When this creature leaves the battlefield, return the exiled card to its owner's hand » (la carte exilée comme coût, liée à la source par `exiledWith`). */
  /** `random` : Gorex, « choose a card at random exiled with ~ and put that card into its owner's hand » (une seule carte, tirée au hasard). */
  | { type: "returnExiledToHand"; random?: boolean }
  /** Prowling Geistcatcher : « return each card exiled with it to the battlefield under your control » (cartes liées à la source par `exiledWith`). */
  | { type: "returnExiledToBattlefield" }
  /** The Caves of Androzani : « For each non-Saga permanent, choose a counter on it. You may put an additional counter of that kind on that permanent. » (un choix par permanent qui a des marqueurs, à la résolution). */
  /** Ichormoon Gauntlet : « Choose a counter on target permanent. Put an additional counter of that kind on that permanent. » (obligatoire : le joueur choisit la sorte parmi celles de la cible). */
  | { type: "extraCounterKindTarget"; target: number }
  | { type: "extraCounterKindEach"; filter: PermanentFilter }
  /** Nyssa of Traken : « sacrifice any number of artifacts » (choix à la résolution ; le nombre sacrifié est noté pour « this way »). */
  | { type: "sacrificeAny"; filter: PermanentFilter; /** Ravenous Rotbelly : « sacrifice up to three Zombies » (au plus). */ max?: number; /** Empty the Laboratory : « sacrifice X Zombies » (exactement ce nombre, au plus ce que le joueur a : 701.21). */ count?: Amount; /** God-Eternal Bontu : « any number of other permanents » (pas la source). */ another?: true }
  | { type: "untapSelf"; /** « untap it » : la créature de l'événement du déclencheur (sinon la source). */ event?: boolean }
  /**
   * « Tap target creature. It doesn't untap during its controller's next untap step. » (Ojutai's Breath) : `on` désigne la cible
   * déjà choisie, la source (« it » d'un déclencheur de la carte), le permanent de l'événement (« that creature » : Labyrinth Minotaur),
   * ou `filter` tous les permanents du filtre (« Lands you control don't untap during your next untap step »).
   * `steps` : « next two untap steps » (Telekinesis). `hold` : « for as long as you control ~ » (Icefall Regent) ou « …~ remains tapped » (Amber Prison).
   */
  | { type: "noUntap"; on: { target: number; /** Icy Blast : toutes les cibles à partir de `target` (« those creatures » après « X target creatures »). */ each?: boolean } | "self" | "event" | { filter: PermanentFilter; /** Icebreaker Kraken : « artifacts and creatures target opponent controls don't untap … » (n° de la cible joueur : seulement les permanents de ce joueur). */ player?: number; /** Kill Switch : « Tap all other artifacts. They don't untap … » (pas la source). */ sauf?: "source" }; steps?: number; hold?: "control" | "tapped"; /** Spider-Woman : « can't become untapped » (avec `tantQue`). */ jamais?: true; /** Kashi-Tribe Warriors : « tap that creature and it doesn't untap… » (engage d'abord). */ tap?: boolean }
  /** Instill Energy : « Untap enchanted creature » (la créature à laquelle la source est attachée). */
  | { type: "untapAttached" }
  /** Waterknot : « tap enchanted creature » (le permanent auquel la source est attachée). */
  | { type: "tapAttached" }
  /** Renfort (702.165a, Saiba Cryptomancer) : si la cible n'est pas la source, elle gagne jusqu'à la fin du tour les capacités imprimées après « Backup N ». */
  | { type: "backupGrant"; target: number }
  /** Malédictions de Commander 2017 : « Each opponent attacking that player does the same » : les effets précédents, pour le joueur attaquant s'il est un adversaire. */
  | { type: "attackerDoesSame"; effects: Effect[] }
  /** Comeuppance (suite de prévention, 615.5) : la source créature reçoit les blessures prévenues (`toCreature`), sinon son contrôleur (`toController`). */
  | { type: "reflectPrevented"; toCreature?: boolean; toController?: boolean }
  /** Labyrinth of Skophos : « Remove target attacking or blocking creature from combat » (506.4). */
  | { type: "removeFromCombat"; target?: number; /** Illusionist's Gambit : « remove all attacking creatures from combat and untap them » : ce groupe, sans cible ; la suite les appelle « those creatures ». */ groupe?: PermanentFilter; degage?: true }
  /** Gustcloak Runner, Nivea : « you may untap it and remove it from combat » : la créature de l'événement (ou la source), sans cible (506.4). */
  | { type: "removeEventFromCombat"; /** « remove ~ from combat » : la source, quel que soit l'événement. */ soi?: true }
  /** Redemption Arc : « Exile enchanted creature », « Destroy enchanted creature » ; Watery Grasp : « Enchanted creature's owner shuffles it into their library » (le permanent auquel la source est, ou était, attachée : 608.2h). */
  | { type: "removeAttached"; action: "exile" | "destroy" | "shuffle"; /** Parallax Dementia : « That creature can't be regenerated » (701.19c). */ noRegen?: boolean }
  /** Umbral Mantle : « equipped creature gets +2/+2 until end of turn » (la créature à laquelle la source est attachée). */
  | { type: "pumpAttached"; /** L'hôte de l'Aura ou de l'Équipement (Firebreathing, Demonspine Whip) ; mêmes champs que `pumpSelf`. */ chooseKeyword?: string[]; power: number; toughness: number; keywords?: string[]; lose?: string[]; x?: { amount: Amount; power: boolean; toughness: boolean; /** « +X/-X » (Chatterfang) : l'endurance reçoit l'opposé de la quantité. */ toughnessOpposite?: true } }
  /** Équipage (« Crew N ») : le Véhicule devient une créature-artefact jusqu'à la fin du tour. */
  | { type: "crewed" }
  /**
   * « Target noncreature artifact you control becomes an artifact creature » (Katsumasa, Tezzeret, Mech Hangar) ;
   * sans `target`, tous les permanents du `filter` (« Vehicles you control become artifact creatures »,
   * Armed and Armored ; « each noncreature artifact you control becomes a 4/4 artifact creature », Cyberdrive Awakener).
   * `power` / `toughness` : force et endurance de base ; `unlessVehicle` : seulement s'il n'est pas un Véhicule.
   * `forever` : sans « until end of turn » (Tezzeret −2).
   */
  /**
   * « This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn » (Mirage Mirror) ;
   * `except` : « except it's 4/3, it's a Vehicle artifact in addition to its other types, and it has flying » (Mindlink Mech).
   */
  /**
   * Artificer Class : « reveal cards from the top of your library until you reveal an artifact card. Put that card into your hand
   * and the rest on the bottom of your library in a random order. » (`not` : « a nonland card »).
   */
  | {
      type: "revealUntil";
      types: string[];
      /** Time Lord Regeneration : « a Time Lord creature card » : ce type de créature en plus de `types`. */
      subtype?: string;
      /** An Unearthly Child : « a Doctor card, a card with doctor's companion, or a Vehicle card » : l'un de ces sous-types, ou un texte qui a ce mot-clé (`types` ignoré). */
      anyOf?: { subtypes: string[]; keyword?: string };
      not?: boolean;
      /** `cast` : Plargg, Dean of Chaos, « You may cast that card without paying its mana cost » (depuis la bibliothèque, 608.2g ; sinon dessous avec le reste). */
      /** `graveyard` : Old Stickfingers, « Put all creature cards revealed this way into your graveyard ». */
      to: "hand" | "battlefield" | "exile" | "cast" | "graveyard";
      /** Fireflux Squad : « Put that card onto the battlefield tapped and attacking » (508.4 : attaque sans avoir été déclarée). */
      attacking?: boolean;
      /** Songbirds' Blessing : « You may put that card onto the battlefield. If you don't, put it into your hand. » (choix du joueur). */
      optional?: boolean;
      /** « a nonland card with mana value 3 or greater » (Sibylline Soothsayer). */
      minMv?: number;
      /** Plargg : « a nonlegendary, nonland card with mana value 3 or less » (`types` vide : toute carte qui n'a aucun de ces types). */
      maxMv?: number;
      notTypes?: string[];
      /** « Exile cards from the top of your library until … » : les autres cartes exilées y restent (The Tenth Doctor). */
      restExile?: boolean;
      /** « Put three time counters on it » / « Exile that card with three time counters on it ». */
      timeCounters?: number;
      /** « If it doesn't have suspend, it gains suspend. » */
      gainSuspend?: boolean;
      /** The Day of the Doctor : « You may play that card for as long as this Saga remains on the battlefield. » */
      playWhileSource?: boolean;
      /** Ensnared by the Mara : « They exile cards from the top of their library until they exile a nonland card » (la bibliothèque du joueur de l'événement). */
      libraryOf?: "event" | { controllerOf: number };
      /** Wild Magic Surge : « a permanent card that shares a card type with that permanent » (le permanent ciblé `sharesTypeWith`, au moment de la résolution ; `types` ignoré). */
      sharesTypeWith?: number;
      /** Aspiring Champion : « then shuffle the rest into your library » (au lieu de les mettre dessous dans un ordre aléatoire). */
      shuffleRest?: boolean;
      /** Open the Way : « until you reveal X land cards. Put those land cards onto the battlefield tapped » (nombre de cartes à trouver ; arrivée engagée). */
      count?: Amount;
      tapped?: boolean;
      /** Curse of Unbinding : « Put that card onto the battlefield under your control » (le lanceur la contrôle, même si c'est la bibliothèque d'un autre joueur). */
      takeControl?: boolean;
      /** Curse of Unbinding : « That player puts the rest of the revealed cards into their graveyard » (au lieu du dessous de la bibliothèque). */
      restGraveyard?: boolean;
    };

/** Ce qui arrive à celui qui n'a pas payé (`chacunSauf`) : à lui, ou à l'objet concerné (`objet`). */
export type SanctionSauf =
  | { perte: Amount }
  | { degats: Amount }
  | { sacrifie: PermanentFilter; another?: boolean }
  | { defausse: number }
  | { renvoie: PermanentFilter }
  | { objet: "sacrifier" | "detruire" | "main" | "contrer" };
