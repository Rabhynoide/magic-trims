import type { StaticCondition } from "./statics.js";
import { type PermanentFilter } from "./effects-types-filtres.js";
import { type Amount } from "./effects-types-quantites.js";
import { type TargetSpec } from "./effects-types-cibles.js";
import { type Effect } from "./effects-types-condition.js";

export interface TokenSpec {
  power: string;
  toughness: string;
  colors: string[];
  subtypes: string[];
  /** Mots-clés du jeton (« with flying »). */
  keywords: string[];
  /** Capacités entre guillemets (« with "This token crews Vehicles as though its power were 2 greater." »). */
  abilities?: string[];
  artifact: boolean;
  /** Staff of Titania : « 1/1 green Forest Dryad land creature token » (jeton terrain-créature : ses sous-types de terrain lui donnent le mana). */
  land?: boolean;
  /** Tunnel Surveyor : « 1/1 white Glimmer enchantment creature token ». */
  enchantment?: boolean;
  /** Jeton nommé (« create Ragavan, a legendary 2/1 red Monkey creature token »). */
  name?: string;
  legendary?: boolean;
  /** The Blackjack : jeton Véhicule, artefact non-créature (301.7) ; il devient une créature quand on le pilote. */
  notCreature?: boolean;
  /** « a blue Jace planeswalker token » (habiliter) : jeton planeswalker, sans loyauté imprimée (306.5b). */
  planeswalker?: boolean;
  /** « that's all colors » (Mechtitan) : les cinq couleurs. */
  allColors?: boolean;
  /** « When that token leaves the battlefield, return all cards exiled with this Vehicle… » : le jeton garde le lien vers sa source (`exileLink`). */
  linkExile?: boolean;
  /** Ugin, the Ineffable : « Exile the top card of your library face down … Create a 2/2 … token. When that token leaves the battlefield, put the exiled card into your hand. » : la carte exilée par l'effet précédent est liée au jeton (`exiledWith`). */
  linkExiledCard?: boolean;
  /** Un jeton déjà décrit dans `g.cardData` (copie, jeton prédéfini) qui en remplace d'autres : Esix, Moonlit Meditation, Flitwing. */
  dataId?: string;
}


/** Les destinataires d'une prévention : toi, tes planeswalkers, tous les joueurs, des créatures, la source elle-même, ou la cible numéro `target`. */
export interface PreventTo {
  /** Mutational Advantage : « to those permanents » : les permanents touchés par l'effet de groupe précédent (`grantAll`), fixés à la résolution. */
  thoseGranted?: boolean;
  you?: boolean;
  planeswalkers?: boolean;
  players?: boolean;
  creatures?: PermanentFilter;
  self?: boolean;
  /** Fylgja, Kithkin Armor : « enchanted creature » : le permanent auquel la source est attachée, à la résolution. */
  attached?: boolean;
  target?: number;
  /** Energy Arc : « those creatures » : toutes les cibles du même mot, à partir du rang `target`. */
  eachTarget?: boolean;
  /** Wojek Apothecary (irradiation) : la cible et chaque autre créature qui partage une couleur avec elle, à la résolution (105.2). */
  radiance?: boolean;
  /** 615.7 : « each creature you control », « each creature and each player » : un bouclier par objet, fixés à la résolution (611.2c). */
  each?: boolean;
}

/** Les propriétés d'une source choisie (609.7b, 615.9 : revérifiées au moment des blessures) : une de ces couleurs, un de ces types. */
export interface ChosenSource {
  colors?: string[];
  types?: string[];
  /** « a source of your choice of the chosen color » (Story Circle), « a creature of your choice of the chosen type » : le choix fait par le permanent en arrivant. */
  chosen?: "color" | "type";
  /** « a creature of your choice with shadow », « an unblocked creature of your choice » (Forcefield) : un permanent de ce filtre. */
  filter?: PermanentFilter;
}

/** Une prévention partielle : la moitié (arrondie à l'inférieur) ou tout sauf N. */
export type PreventPart = { half: true } | { allBut: number };

/** Une condition propre au sort lui-même, vérifiée quand elle sert : X payé au moins N, ou une condition de `parseStaticCondition`. */
export type SortSi = { xAtLeast: number } | { cond: StaticCondition };

/** La source des blessures prévenues : certaines créatures (sauf un sous-type, adverses, filtre), la source elle-même ou la cible numéro `target`. */
export interface PreventBy {
  /** Comeuppance : « by sources you don't control ». */
  notYours?: boolean;
  creatures?: { notType?: string; opponents?: boolean; filter?: PermanentFilter; /** Encircling Fissure : « creatures target opponent controls » (contrôleur vérifié au moment des blessures). */ player?: number; /** Terrifying Presence : « creatures other than target creature ». */ except?: { target: number }; /** Haze Frog : « other creatures » (pas la source). */ others?: boolean; /** Inspire Awe : « except … by enchanted creatures and enchantment creatures ». */ exceptFilter?: PermanentFilter };
  /** Toute source, sort compris : « colorless sources » (Lithomancer's Focus), « non-Human sources » (Repel the Abominable). */
  sources?: { colorless?: boolean; notType?: string };
  /** 609.7 : « a [red] source of your choice », « an artifact source of your choice », « a creature of your choice » : choisie à la résolution parmi les objets qui ont ces propriétés. */
  chosen?: ChosenSource;
  /** Surge of Salvation : « black and/or red sources » (au moins une de ces couleurs, vérifiée au moment des blessures). */
  colors?: string[];
  /** « sources of the color of your choice » (Prismatic Strands, Avacyn) : la couleur est choisie à la résolution (608.2d). */
  colorOfChoice?: boolean;
  self?: boolean;
  target?: number;
  /** La cible est un sort (Dromoka's Command, Hallow) ; un sort de permanent reste prévenu une fois sur le champ de bataille (400.7b). */
  spell?: boolean;
  /** « those creatures », « X target creatures » : toutes les cibles du même mot, à partir du rang `target`. */
  eachTarget?: boolean;
  /** Impulsive Maneuvers : « that creature » = la créature de l'événement déclencheur (« Whenever a creature attacks »). */
  event?: boolean;
}


/**
 * Un coût supplémentaire de sort (601.2b) autre que le sacrifice ou l'engagement d'un seul permanent : « exile a creature card from your graveyard »
 * (Makeshift Mauler), « discard two cards », « return a land you control to its owner's hand » (Deprive), « pay 2 life », « sacrifice two creatures »,
 * « tap two untapped creatures you control », « reveal a Dinosaur card from your hand ». `orMana` : « … or pay {2} » (le joueur choisit l'un ou l'autre).
 */
export type AdditionalCost = (
  /** « exile X cards from your graveyard » (Skeletal Scrying), « discard X cards » (Firestorm), « return X Swamps you control » (Infernal Harvest) : X est annoncé en lançant le sort (107.3a, 601.2b). */
  | { kind: "exileGraveyard"; count: number | "X"; types?: string[]; /** Flash of Insight : « X blue cards » (lettre de la couleur). */ color?: string }
  | { kind: "discard"; count: number | "X"; random?: boolean; land?: boolean; /** Aether Tide : « discard X creature cards » (minuscules). */ cardType?: string; /** Surge of Strength : « discard a red or green card » (lettres de couleur, une suffit). */ colors?: string[] }
  | { kind: "bounce"; /** 1 si absent. */ count?: number | "X"; filter: PermanentFilter }
  | { kind: "sacrificeMany"; /** Plumb the Forbidden : le sort est copié une fois par créature sacrifiée. */ copies?: true; /** Immoral Bargain : « sacrifice X creatures » : X est annoncé en lançant le sort (107.3a). Corpse Cobble : « any number » (de zéro à tous). */ count: number | "X" | "any"; filter: PermanentFilter }
  | { kind: "tapMany"; /** Explosive Singularity : « tap any number of untapped creatures you control ». */ count: number | "any"; filter: PermanentFilter }
  /** March of Otherworldly Light : « exile any number of white cards from your hand » (de zéro à toutes, lettre de la couleur). */
  | { kind: "exileHand"; count: "any"; color?: string }
  | { kind: "payLife"; amount: number }
  | { kind: "reveal"; subtype: string; /** Titan's Presence : « a colorless creature card ». */ incolore?: true }
  /** Champion of the Path (701.4a) : « behold an Elemental and exile it » : une carte de la main ou un permanent que tu contrôles de ce type, exilé(e) (lié(e) au sort par `exiledWith`). */
  | { kind: "beholdExile"; subtype: string }
  /** Mudbutton Cursetosser (701.4a) : « behold a Goblin » : choisir un permanent de ce type que tu contrôles ou en révéler un de ta main (rien n'est exilé). */
  | { kind: "behold"; subtype: string }
  /** Wild Unraveling (701.68a) : « blight 2 » : mettre N marqueurs -1/-1 sur une créature que tu contrôles (Lethal Sting : « put a -1/-1 counter on a creature you control »). */
  | { kind: "blight"; /** Soul Immolation : « blight X » (107.3a). */ count: number | "X" }
  /** Necrotic Fumes : « exile a creature you control » (le permanent exilé est un coût, pas lié au sort). */
  | { kind: "exilePermanent"; filter: PermanentFilter }
  /** Bone Shards, Dusk Mangler, Souls of the Lost, Final Payment : « sacrifice a creature or discard a card » : le joueur choisit UN des coûts (601.2b) ; `option` de l'action, puis les cartes de ce coût. Feed the Cycle : « forage » (701.61) = exiler trois cartes de son cimetière ou sacrifier un Aliment. */
  | { kind: "choice"; options: AdditionalCost[] }
  /** Enquête (701.59a, « collect evidence N ») : exiler de son cimetière des cartes de valeur de mana totale N ou plus. */
  | { kind: "collectEvidence"; /** Urgent Necropsy : « collect evidence X, where X is the total mana value of the permanents this spell targets ». */ count: number | "targetsMv" }
  /** Collaboration (« Teamwork N ») : engager des créatures dégagées de force totale N ou plus. */
  | { kind: "tapPower"; power: number }
  /** Coût en mana ajouté au coût du sort (« pay {2}{R} ») ; `waterbend` (701.67a-b : « waterbend {5} ») : le générique de cette part peut se payer en engageant des artefacts et créatures (les cartes de `extraCosts`). */
  | { kind: "payMana"; mana: string; waterbend?: boolean }
) & {
  orMana?: string;
  /** « This spell costs {2} less to cast for each card exiled this way » (March of Otherworldly Light) : réduction générique par carte du coût (« any number »), ou une seule fois si le coût est payé (Bite Down on Crime). */
  less?: number;
};


export interface SpellEffects {
  /** L'effet lit « enchanted creature » comme l'objet de l'événement : l'hôte de l'Aura est posé dans `eventCardId` (`hote-evenement.ts`). */
  hote?: true;
  /** Gilded Drake : « This ability still resolves if its target becomes illegal. » (exception à 608.2b : la capacité se résout même sans cible légale). */
  resolvesIfTargetIllegal?: boolean;
  /** Open the Way : « X can't be greater than the number of players in the game. » (vérifié au lancement, 601.2b). */
  maxXPlayers?: boolean;
  /** Soul Immolation : « X can't be greater than the greatest toughness among creatures you control. » (vérifié au lancement). */
  maxXAmount?: Amount;
  /** Cadeau (702.174) : « Gift a … » ; le lanceur peut promettre un cadeau à un adversaire (coût supplémentaire facultatif). */
  gift?: boolean;
  /** Coûts supplémentaires autres que le sacrifice, l'engagement ou la défausse d'une seule carte (voir `AdditionalCost`). */
  additionalCosts?: AdditionalCost[];
  /** Coût supplémentaire facultatif (601.2b : « As an additional cost to cast this spell, you may blight 1 », Collaboration, « reveal a Dragon card from your hand »). Payé, il pose `extraPaid` sur le sort (effets `ifExtra`). `alsoControls` : « if you revealed a Dragon card or controlled a Dragon as you cast this spell » (le sous-type contrôlé compte aussi). */
  optionalCost?: { cost: AdditionalCost; alsoControls?: string };
  targets: TargetSpec[];
  /** Coût supplémentaire : sacrifier un permanent (« As an additional cost to cast this spell, sacrifice a creature »). */
  sacrifice?: PermanentFilter;
  /** Coût supplémentaire : engager un permanent dégagé (New Blood : « tap an untapped Vampire you control »). */
  tapCost?: PermanentFilter;
  /** Coût alternatif (« You may pay {1}{B} rather than pay this spell's mana cost »). */
  alternativeCost?: string;
  /** Le coût alternatif est une surcharge : « target » devient « each » (Cyclonic Rift). */
  overload?: boolean;
  /** Pourfendre (702.148a) : le sort lancé pour `alternativeCost` perd le texte entre crochets. */
  cleave?: boolean;
  /** Éveil N (702.113a) : `alternativeCost` est le coût d'éveil ; le sort lancé ainsi anime un terrain avec N marqueurs +1/+1. */
  awaken?: number;
  /** Le coût alternatif n'est permis que si l'on contrôle un commandant (Flawless Maneuver : « {0} »). */
  alternativeIf?: "commander";
  /** Snuff Out : « If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost » (coût alternatif en PV, sous condition). */
  alternativeLife?: number;
  alternativeIfControls?: PermanentFilter;
  /** Legates, Mogg Salvage, Patrician's Scorn : « If an opponent controls an Island and you control a Mountain, you may cast ~ without paying its mana cost » (118.9 : coût alternatif de {0}, permis seulement si la condition de `parseStaticCondition` tient au lancement). */
  alternativeIfCond?: StaticCondition;
  /** Blasphemous Edict : « You may pay {B} rather than pay this spell's mana cost if there are thirteen or more creatures on the battlefield » (tous les joueurs). */
  alternativeIfOnBattlefield?: { filter: PermanentFilter; atLeast: number };
  /** Invigorate : « you may have an opponent gain 3 life » (coût alternatif : un adversaire choisi par le lanceur gagne ces PV). */
  alternativeOpponentLife?: number;
  /** Reverent Silence, Skyshroud Cutter : « you may have each other player gain 6 life » (coût alternatif : tous les autres joueurs gagnent ces PV). */
  alternativeOthersLife?: number;
  /** Force of Vigor : « you may exile a green card from your hand rather than pay ~'s mana cost » (couleur exigée, en lettre). */
  alternativeExileColor?: string;
  /** Flare of Fortitude : « You may sacrifice a nontoken white creature rather than pay ~'s mana cost » (coût alternatif : le sacrifice remplace le coût de mana, 118.9). */
  alternativeSacrifice?: PermanentFilter;
  /** Sephara, Sky's Blade : « You may pay {W} and tap four untapped creatures you control with flying rather than pay this spell's mana cost » (coût alternatif : mana et engagement de `count` permanents dégagés, 118.9). */
  alternativeTap?: { filter: PermanentFilter; count: number };
  /** Shoals (Force of Will à la Alliances) : « You may exile a blue card with mana value X from your hand rather than pay ~'s mana cost » : X est la valeur de mana de la carte exilée (`x` de l'action). */
  alternativeExileMvX?: boolean;
  /**
   * Coût alternatif composé (118.9) : les parties payées en plus du mana de `alternativeCost` et des champs ci-dessus (Gush : « return two Islands you control to their owner's hand »,
   * Sunscour : « exile two white cards from your hand », Snag : « discard a Forest card », Fireblast : « sacrifice two Mountains »…). Les cartes choisies par le lanceur
   * arrivent dans `altPay` (à plat, dans l'ordre des parties).
   */
  alternativeParts?: AltPart[];
  /** Force of Vigor : « If it's not your turn, … » (coût alternatif seulement hors de son tour). */
  alternativeNotYourTurn?: boolean;
  /** Coût supplémentaire : payer X PV (Toxic Deluge), X choisi en lançant le sort. */
  payLifeX?: boolean;
  /** Thrill of Possibility : « As an additional cost to cast this spell, discard a card. » (payé par `castSpell`, `discardCost`). */
  discardCost?: boolean;
  /**
   * « Choose one or more — • … » : les modes. Sans cible, ils sont choisis à la résolution ;
   * si un mode a des cibles (`targets`, numérotées dans le mode), ils sont choisis en lançant le sort.
   */
  /** `maxWithCommander` : le maximum si le lanceur contrôle un commandant (Akroma's Will). */
  /** `cost` : le coût supplémentaire d'un mode de Spree (« + {2} — … »), payé en lançant le sort. */
  /** Escalade (702.120) : coût payé pour chaque mode choisi au-delà du premier ; `mana` (« Escalate {1} ») ou `tap` (« Escalate—Tap an untapped creature you control »). */
  escalate?: { mana?: string; tap?: PermanentFilter };
  modes?: { min: number; max: number; /** Typhoid Mary : avec `random`, le joueur choisit au lieu du hasard si la condition est remplie en mettant la capacité sur la pile. */ choixSi?: import("./statics-types.js").StaticCondition; /** Hullbreaker Horror : « choose up to one — » : aucun mode est permis (la capacité est alors retirée de la pile, 603.3c). */ aucun?: true; maxWithCommander?: number; /** Flame of Anor, Molten Collapse : « If you control a Wizard as you cast this spell, you may choose two instead » : ce maximum si la condition tient en lançant le sort (601.2b). */ maxSi?: { cond: StaticCondition; max: number }; /** Inscriptions : « If this spell was kicked, choose any number instead. » (601.2b) : tous les modes sont permis avec le kicker. */ maxIfKicked?: boolean; /** Collaboration, Pyrrhic Strike : « If this spell's additional cost was paid, choose both instead. » (601.2b) : tous les modes, sans choix, si le coût facultatif est payé. */ allIfExtra?: boolean; /** You Exist Only to Amuse : « If you control six or more lands, choose both instead » : tous les modes, sans choix, si la condition tient (modes sans cible). */ allIf?: StaticCondition; /** « choose one that hasn't been chosen » (Kimoyo Beads) */ exclusive?: boolean; /** Parapet Thrasher : « that hasn't been chosen this turn » (la liste des modes pris repart à zéro chaque tour). */ exclusiveThisTurn?: boolean; /** Planewide Celebration : « You may choose the same mode more than once » (le nombre de modes est exact). */ repeat?: boolean; /** Doomsday Confluence : « Choose X » (exactement X modes, X payé en lançant le sort). */ countX?: boolean; /** Cult of Skaro : « choose one at random » (le mode est tiré au hasard). */ random?: boolean; /** Jinxed Choker : « put a counter on ~ or remove one from it » : pas un sort modal (700.2), le choix se fait à la résolution (608.2d). */ atResolution?: boolean; /** Intrication (702.42) : coût payé pour choisir tous les modes à la place d'un seul (« Entwine {2} »). */ entwine?: string; list: { label: string; effects: Effect[]; targets?: TargetSpec[]; cost?: string }[] };
  effects: Effect[];
  /** Paradigme (Improvisation Capstone) : le sort est exilé en se résolvant ; la première fois, on pourra en lancer une copie au début de chacune de ses premières phases principales. */
  paradigm?: boolean;
  /** « Exile ~. » : le sort va en exil et non au cimetière en se résolvant. */
  exileSelf?: boolean;
  /** « Exile ~ with three time counters on it » (Arc Blade, Inspiring Refrain) : le sort s'exile avec ces marqueurs et sa suspension (702.62) le relance. */
  exileSelfCounters?: { kind: string; n: number };
  /** Green Sun's Zenith : « Shuffle ~ into its owner's library. » (le sort va dans la bibliothèque, mélangée, en se résolvant). */
  shuffleSelf?: boolean;
  /** Phrases que le moteur ne sait pas appliquer. */
  unknown: string[];
}


/** Une prise parmi les cartes regardées : les types acceptés (« legendary creature », « permanent »…), et où elle va. */
export interface DigPick {
  types: string[];
  /** `cast` : « You may cast a spell from among them without paying its mana cost » (Aetherworks Marvel), pendant la résolution (608.2g). */
  to: "hand" | "battlefield" | "cast";
  tapped?: boolean;
  /** Owlbear Cub : « tapped and attacking that player » : le joueur de l'événement, sans choix (508.4). */
  contreLui?: true;
  /** « with an indestructible counter on it » */
  counter?: string;
  /** Sylvan Messenger : « Put all Elf cards revealed this way into your hand » (pas de choix, toutes les cartes du type). */
  all?: boolean;
  /** « with mana value 3 or less » (Wilfred Mott). */
  maxMv?: number;
  /** Gishath : « any number of Dinosaur creature cards from among them » (un sous-type de créature, autant de cartes que l'on veut). */
  subtype?: string;
  /** The Sword of Kahless : « a Klingon or Warrior creature card » (l'un de ces sous-types). */
  subtypes?: string[];
  /** Acclaimed Contender : « a Knight, Aura, Equipment, or legendary artifact card » : l'une de ces entrées (sous-type capitalisé, ou types de carte), `types` vide. */
  anyOf?: string[];
  /** Ancient Stirrings : « a colorless card ». */
  colorless?: boolean;
  /** Mayael the Anima : « a creature card with power 5 or greater ». */
  minPower?: number;
  /** Arthur, Marigold Knight : « onto the battlefield tapped and attacking » (508.4 : attaque sans avoir été déclarée). */
  attacking?: boolean;
  any?: boolean;
}


/** Ce qu'une copie a de différent (« except it's not legendary and it's a 2/2 black Zombie… »). */
export interface CopyExcept {
  /** Altered Ego : « except it enters with X additional +1/+1 counters on it » (sorte du marqueur ; X du sort). */
  extraX?: string;
  /** Littjara Mirrorlake : « except it enters with an additional +1/+1 counter on it » (sorte du marqueur ; jetons copies). */
  marqueurPlus?: string;
  nonLegendary?: boolean;
  power?: string;
  toughness?: string;
  /** Couleurs en plus (« black » → B). */
  colors?: string[];
  /** Types de carte en plus (« an artifact »). */
  types?: string[];
  /** Sous-types en plus (« Zombie »). */
  subtypes?: string[];
  haste?: boolean;
  /** « it has flying » : mots-clés en plus (minuscules). */
  keywords?: string[];
  /** Embaumement : « it's white » (les couleurs remplacées). */
  setColors?: string[];
  /** Embaumement, éternisation : « it has no mana cost » (valeur de mana 0). */
  noManaCost?: boolean;
  /** Mercurial Pretender : « except it has "{2}{U}{U}: Return this creature to its owner's hand." » : capacités en plus, lignes du texte Oracle. */
  abilities?: string[];
  /** Benthic Anomaly : « it's a colorless Eldrazi creature » : types de carte remplacés (205.1a ; les supertypes restent). */
  setTypes?: string[];
  /** The Eleventh Hour : « except it's a legendary Alien named Prisoner Zero » : légendaire, sous-types remplacés, nouveau nom. */
  legendary?: boolean;
  setSubtypes?: string[];
  /** The Scarab God : « it's a 4/4 black Zombie » : seuls les types de créature sont remplacés (205.1a), les autres sous-types restent (Équipement…). */
  setCreatureTypes?: string[];
  name?: string;
  /** Flesh Duplicate : « except it has vanishing 3 if that creature doesn't have vanishing ». */
  vanishingIfNone?: number;
  /** Thespian's Stage : « except it has this ability » (le texte est ajouté à `abilities` par la lecture de la capacité). */
  thisAbility?: boolean;
  /** Spark Double : « it enters with an additional +1/+1 counter on it if it's a creature, it enters with an additional loyalty counter on it if it's a planeswalker ». */
  extraCounters?: boolean;
  /** Mirage Phalanx : « it … loses soulbond » : ces mots-clés de l'original ne sont pas copiés (707.9a). */
  perd?: string[];
  /** Jace, Mirror Mage : « its starting loyalty is 1 » (707.9b : une valeur copiable modifiée). */
  startingLoyalty?: string;
  /** Moritte of the Frost : « it's legendary and snow in addition to its other types » : supertypes ajoutés (en plus de `legendary`). */
  supertypes?: string[];
  /** Moritte of the Frost : « if it's a creature, it enters with two additional +1/+1 counters on it and has changeling » (seulement si la copie est une créature). */
  ifCreature?: { counters?: number; keywords?: string[] };
}

/** Une partie d'un coût alternatif composé (`alternativeParts`). */
export type AltPart =
  /** Exiler `count` cartes de sa main (couleur ou type exigés : Sunscour, Allosaurus Rider). */
  | { kind: "exileHand"; count: number; color?: string }
  /** Défausser `count` cartes (un sous-type de terrain exigé : Snag, Abolish, Foil « an Island card and another card »). */
  | { kind: "discard"; count: number; subtype?: string }
  /** Sacrifier `count` permanents (Fireblast, Hand of Emrakul, Delraich). */
  | { kind: "sacrifice"; count: number; filter: PermanentFilter }
  /** Renvoyer `count` permanents dans la main de leur propriétaire (Gush, Daze, Borderposts). */
  | { kind: "bounce"; count: number; filter: PermanentFilter }
  /** Exiler `count` cartes de son cimetière : le joueur les choisit (Stalwart Valkyrie), ou les `count` du dessus (`top`, Spinning Darkness : « the top three black cards of your graveyard »). */
  | { kind: "exileGraveyard"; count: number; type?: string; color?: string; top?: boolean }
  /** Land Grant : « If you have no land cards in hand, you may reveal your hand » (rien à payer). */
  | { kind: "revealHand" }
  /** Warp—{B}, Pay 2 life (Timeline Culler) : points de vie payés avec le coût de mot-clé (119.4 : il faut au moins autant de PV). */
  | { kind: "life"; amount: number };
