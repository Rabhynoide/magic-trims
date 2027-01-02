import type { ManaOrigin } from "./mana.js";
import type { StaticCondition } from "./statics.js";
import type { TantQue } from "./types.js";
import { type EffectBase } from "./effects-types-effets-8.js";
import type { ConditionDessus } from "./effects-types-effets-9.js";
import type { TargetSpec } from "./effects-types-cibles.js";
import { type PermanentFilter } from "./effects-types-filtres.js";
import { type Amount, type ThisWay } from "./effects-types-quantites.js";

/** « If you control eight or more lands, draw a card » : l'effet n'a lieu que si la condition tient à la résolution. */
/**
 * Brique « durée » (#846), commune à tous les effets qui modifient des objets (couches 613) : absente = jusqu'à la fin du tour (514.2).
 * - `forever` : sans durée écrite (611.2a : « It has base power and toughness 4/4 », « becomes a … » sans « until ») ;
 * - `untilYourNextTurn` : « until your next turn » (611.2b, jusqu'au début du prochain tour du lanceur) ;
 * - `whileControlSource` : « for as long as you control ~ » (611.2b) ;
 * - `untilEndOfYourNextTurn` : « until the end of your next turn » ; `untilYourNextEndStep` : « until your next end step » (permissions de jouer des cartes exilées seulement).
 * - `untilYourNextUpkeep` : « until your next upkeep » (611.2b, encore vrai pendant l'étape de dégagement).
 * Ces durées d'un prochain tour valent pour tous les effets de `prochainTour` (`spell-exec/tant-que.ts`), qui n'ont rien à lire : ce qu'ils créent dure autant (`withDuree`).
 * - `endOfCombat` : « this combat » (préventions seulement : Ria Ivor, Suppressor Skyguard).
 * Effets qui la lisent : `pumpTarget`, `grantAll`, `animate`, `setBasePT`, `loseAllAbilities`, `noMaxHandSize`, `takeControl`, `delayedTrigger`, `grantTriggerSelf`, `becomeCopy`, `othersBecomeCopy`, `addCardTypes`, `preventDamage`, `emblem`, `playExiledThisTurn` ; `token.gainsHaste` la reprend pour la célérité des jetons créés.
 */
/**
 * Brique « unless … pays » (#846), commune aux capacités déclenchées (`TriggeredAbility.unless`) et aux effets (`counter.unless`) :
 * l'effet n'a pas lieu si le payeur paie (`ifPaid` : seulement s'il paie). Le payeur répond avant la résolution.
 */
export interface Unless {
  /** Dance of the Dead : « that player may pay {1}{B}. If the player does, untap that creature » : l'effet n'a lieu que si le payeur a payé (au lieu de « unless »). */
  ifPaid?: boolean;
  payer: "event" | "you" | /** Ogre Marauder : « unless defending player … » (le joueur attaqué par la source, 508.5). */ "defending" | /** Kazuul : « unless that creature's controller pays » (le contrôleur de la créature de l'événement). */ "eventController" | /** Malevolent Hermit : « counter target spell unless its controller pays {3} » (le contrôleur de la cible). */ "targetController";
  mana?: string;
  /** The Unagi of Kyoshi Island (701.67a) : « Ward—Waterbend {4} » : le générique de `mana` peut se payer en engageant ses artefacts et créatures. */
  waterbend?: boolean;
  /** Auntie Ool (701.68a) : « Ward—Blight 2 » : N marqueurs -1/-1 sur une créature du payeur. */
  blight?: number;
  /** Axebane Ferox (701.59a) : « Ward—Collect evidence 4 ». */
  evidence?: number;
  /** Oppressive Will : « {1} for each card in your hand » ; Spell Rupture : « {X}, where X is the greatest power … » : `each` mana génériques par unité de `amount` (lu à la résolution), en plus de `mana`. */
  manaPer?: { amount: Amount; each: number };
  /** Domaine : « This cost is reduced by {2} for each basic land type among lands you control » : `each` mana génériques de moins par type de terrain de base (lu au paiement). */
  domainReduction?: number;
  life?: number;
  /** Satya : « unless you pay an amount of {E} equal to its mana value » (la valeur de mana de l'objet concerné, une capacité retardée par objet). */
  energy?: "manaValue";
  discard?: number;
  /** Fear My Authority : « unless you discard a card or pay 3 life » : le payeur choisit de défausser (une carte donnée) ou de payer ces PV. */
  orLife?: number;
  /** « unless you discard a card at random » (Ogre Slumlord) : la carte est tirée au hasard dans la main, sans choix. */
  discardRandom?: boolean;
  /** « unless you discard a land card » : seule une carte de ce type convient. */
  discardType?: string;
  /** Saruman of Many Colors : « Ward—Discard an enchantment, instant, or sorcery card » : une carte d'un de ces types. */
  discardTypes?: string[];
  perAge?: boolean;
  /** Karplusan Minotaur : « Cumulative upkeep—Flip a coin » : lancer autant de pièces (fois les marqueurs d'âge) est le coût (702.24a). */
  pieces?: number;
  /** Écho (702.30) : à la résolution, le permanent n'est plus « arrivé depuis le dernier entretien », qu'on ait payé ou non. */
  echo?: boolean;
  /** « {X}, where X is this creature's power » : X vaut la force de la source au moment de payer (Esper Sentinel). */
  xPower?: boolean;
  /** Champions of Minas Tirith : « {X}, where X is the number of cards in their hand » : la main du payeur au moment de payer. */
  xHand?: boolean;
  /** Darigaaz's Caldera : « unless you return a non-Lair land you control to its owner's hand » ; Rogue Elephant : « unless you sacrifice a Forest » (un permanent choisi par le payeur). */
  permanent?: { /** `exile` : Champion (702.72a), la carte exilée est liée à la source (607.2a). */ action: "return" | "sacrifice" | "exile"; filter: PermanentFilter; another?: boolean; /** Ulamog, the Defiler : « Ward—Sacrifice two permanents » (plusieurs permanents, choisis un par un à la résolution du paiement). */ count?: number };
  /** Rotting Giant : « unless you exile a card from your graveyard » (choix) ; `top` : Barrow Ghoul, « the top creature card of your graveyard » (automatique). */
  exileGraveyard?: { type?: string; top?: boolean };
  /** Junk Golem : « unless you remove a +1/+1 counter from it » (la source). */
  removeCounter?: string;
}

/** Coûts alternatifs qu'une condition « if ~'s … cost was paid » peut nommer. */
export type CastAltKind = "madness" | "dash" | "blitz" | "spectacle" | "surge" | "prowl" | "emerge" | "sneak" | "mayhem" | "freerunning" | "web-slinging";

/** Condition sur le mana dépensé pour lancer un sort : au moins `min` mana (au total, de la couleur `color` ou de la même couleur) ; ou ces symboles ; ou aucun. */
export type ManaSpentCond = { of?: "event" | "ability"; /** Mana venu d'une sorte de source : « if mana from a Treasure was spent », « three or more mana from creatures » (601.2h) ; `min` : au moins ce nombre. */ from?: ManaOrigin; symbols?: string; color?: string; sameColor?: true; /** Steel Exemplar : « two or more colors of mana were spent » (couleurs distinctes). */ colors?: number; min?: number; none?: true; snow?: true; not?: true };

/**
 * Ce qu'est la cible (un permanent, un sort ou une carte de cimetière) : encore sur le champ de bataille, telle qu'elle est ; partie, ou `avant` (« if it was … »),
 * telle qu'elle était au début de la résolution (608.2h). `ou` : l'une de ces descriptions (« a Goblin or Orc »). Une cible illégale ne répond à rien, même niée (608.2b).
 */
export type EtatDeCible = Pick<TargetSpec, "permanent" | "spell" | "graveyard"> & { ou?: Pick<TargetSpec, "permanent" | "spell" | "graveyard">[]; avant?: true };

/** Ce qu'était l'objet sacrifié pour un coût : un type ou sous-type, une couleur (lettre), légendaire ou suspecté. */
export type SacrificeEtait = { type?: string; /** Boneyard Desecrator : « an outlaw » (700.12) : un de ces types de créature. */ parmi?: string[]; color?: string; legendary?: true; suspected?: true; not?: true };

export type Duration = "forever" | "untilYourNextTurn" | "whileControlSource" | "untilEndOfYourNextTurn" | "untilYourNextEndStep" | "untilYourNextUpkeep" | "endOfCombat";

/**
 * Brique « instead » (#846) : la phrase remplacée par « If <condition>, … instead » porte la même condition, niée : `false` pour une
 * condition booléenne (`ifKicked`, `ifGift`, `ifPaid`, `ifMainPhase`, `ifFirstResolution`), `not` pour une condition objet
 * (`ifControls`, `ifGraveyard`, `ifDesignation`, `ifEventHasCounter`, `ifEventLegendary`, `ifCastAlt`).
 */
export type Effect = EffectBase & {
  /** Blessures ou marqueurs d'une nouvelle phrase, après d'autres du même texte : un événement distinct, infligé ou mis ensuite (608.2c, 603.2c). */
  suite?: true;
  /** Même événement que l'effet précédent : une seule phrase inflige des blessures à plusieurs objets ou en déplace plusieurs (« Exile ~ and target permanent »). */
  ensemble?: true;
  duration?: Duration;
  /**
   * Brique « for as long as … » (611.2b), commune à tous les effets continus : remplace la durée de ce que l'effet crée (`withDuree`, `layers.ts`).
   * Si une condition est déjà fausse à la résolution, l'effet ne fait rien.
   */
  tantQue?: TantQue[];
  /** `another` : « if you control another Elf » (Dwynen's Elite), sans compter la source. */
  ifControls?: { filter: PermanentFilter; atLeast: number; another?: boolean; /** La phrase remplacée par « If you control …, instead … » : seulement sans ce permanent. */ not?: boolean };
  /** « if there are fifteen or more artifact cards in your graveyard » (Mirrodin Besieged). */
  ifGraveyard?: { types: string[]; atLeast: number; /** Délire : « N card types among cards in your graveyard » ; « N mana values among cards in your graveyard » : nombre de types ou de valeurs de mana différents (205.2a). */ distinct?: "cardTypes" | "manaValues"; /** Maîtrise des sorts : « instant and/or sorcery cards » : l'un ou l'autre type. */ anyOf?: boolean; /** La phrase remplacée par « If there are … in your graveyard, instead … » (seuil) : seulement sans le seuil. */ not?: boolean };
  /** « If you can't, … », « If the player can't, … » : seulement si un joueur n'a pas pu faire l'action de l'effet précédent (`EffectState.impossible`). */
  siImpossible?: true;
  /** Reckoner Bankbuster : « if there are no charge counters on this Vehicle, … » (la source n'a plus de marqueurs de ce genre). */
  ifSelfNoCounters?: string;
  /** Treasure Map : « Then if there are three or more landmark counters on it, … » (la source a au moins autant de marqueurs de ce genre). */
  /** Ordeal of Nylea : `event` : « if it has three or more +1/+1 counters on it » (la créature de l'événement déclencheur, après le marqueur posé). */
  ifSelfCounters?: { kind: string; atLeast: number; event?: boolean };
  /** Azor's Gateway : « If cards with five or more different mana values are exiled with ~, … » (cartes liées à la source, 607.2a). */
  ifExiledWithDistinctMv?: number;
  /** Chandra, Fire of Kaladesh : « If ~ has dealt 3 or more damage this turn, … » (la source, ce tour, le même objet). */
  ifSelfDealtAtLeast?: number;
  /** Rescue : « If it was an artifact, … » : la cible (déjà retournée en main) avait ce type de carte. */
  ifTargetType?: { target: number; type: string };
  /** « If a land card was milled this way, … » (Hedge Whisperer) : au moins une carte de ce genre a été déplacée par un effet précédent. */
  ifThisWay?: ThisWay & { /** Hakbal : « you may put a land card … onto the battlefield. If you don't, … » : seulement si aucune ne l'a été. */ aucune?: true };
  /** Brique « dessus de la bibliothèque » : « If it's a land card, … », « If you do / don't, … », « If you didn't put a card into your hand this way, … ». */
  ifTop?: ConditionDessus;
  /** Daredevil : « If that card is a Hero card, … » : l'une des cartes exilées par l'effet précédent a ce sous-type. */
  ifExiledSubtype?: string;
  /** Addendum : seulement si le sort a été lancé pendant une phase principale de son contrôleur ; `false` : la phrase remplacée par « If you cast this spell during your main phase, … instead » (Might of Old Krosa). */
  ifMainPhase?: boolean;
  /** Orbital Plunge, Contest of Claws : « If excess damage was dealt this way, … » (120.10 : des blessures en excès infligées par cette résolution). */
  ifExces?: true;
  /** « If … is dealt damage this way » : des blessures ont été infligées par cet effet (pas toutes prévenues). */
  siBlesse?: true;
  /** Shuriken : « unless it was unattached from a Ninja » : pas si l'objet détaché pour payer l'était d'une créature de ce type. */
  saufDetacheDe?: string;
  /** Vines of Vastwood : « If ~ was kicked, … » (le sort a été lancé avec son kicker) ; `false` : la phrase remplacée par « If ~ was kicked, … instead » (Tear Asunder). */
  ifKicked?: boolean;
  /** Plusieurs kickers (702.33b) : « If ~ was kicked with its {2}{R} kicker, … » : ce coût-là a été payé. */
  ifKickedWith?: string;
  /** « if it was kicked twice » (Archangel of Wrath) : le kicker a été payé au moins autant de fois. */
  ifKickedTimes?: number;
  /** « If you win the flip, … » / « If you lose the flip, … » (705) : selon le dernier tirage à pile ou face du sort. */
  ifFlip?: "win" | "lose";
  /** Fiery Gambit : « If you win two or more flips, … » : au moins ce nombre de tirages gagnés par `flipCoinsUntilLose` ou `flipCoins`, et aucun perdu pour `flipCoinsUntilLose`. */
  ifFlipsWon?: number;
  /** Conditions sur le tirage ou les dés de cette résolution qui ne sont pas un simple rang de table (`ifRoll`) : voir `ConditionTirage`. */
  ifTirage?: ConditionTirage;
  /** Table de dé (706.2) : « 1—9 | … » : seulement si le dernier jet est dans l'intervalle. */
  ifRoll?: { min: number; max: number };
  /** Luck Bobblehead : « If you rolled 6 exactly seven times » (résultats des dés lancés par cet effet). */
  ifDiceFace?: { face: number; times: number };
  /** Mr. House : « If you rolled 6 or higher » (le résultat du dé de l'événement déclencheur). */
  ifEventAmount?: { min: number };
  /** Prowling Geistcatcher : « If that creature was a token, … » : l'objet de l'événement déclencheur (sacrifié) était un jeton (dernière information connue). */
  ifEventToken?: boolean;
  /** Affrontement : « If you win, … » / « Otherwise, … » après « Clash with an opponent » (Lash Out). */
  ifClash?: "win" | "lose";
  /** Volonté du conseil : « If grace gets more votes, … » ; `tie` : « … or the vote is tied » (Magister of Worth). */
  ifVote?: { option: string; tie?: boolean; /** Travel Through Caradhras : au moins ce nombre de votes (« if you search your library this way »). */ min?: number };
  /** Choix scélérat (701.55a) : l'effet fait partie de l'option `option` du choix d'indice `index` ; il a lieu une fois pour chaque joueur qui l'a prise (« that player » = ce joueur). */
  villain?: { index: number; option: number };
  /** Cadeau (702.174k) : « If the gift was promised, … » (Wear Down) ; le don lui-même (« Gift a card ») le porte aussi ; `false` : « If the gift wasn't promised, … », ou la phrase remplacée par « If the gift was promised, instead … » (Into the Flood Maw). */
  ifGift?: boolean;
  /** Coût supplémentaire facultatif payé (601.2b) : « If this spell's additional cost was paid, … », « If evidence was collected, … », « If a Dragon was beheld, … », « cast using teamwork » ; `false` : la phrase remplacée par « … instead ». */
  ifExtra?: boolean;
  /** « If you do, … » / « If you pay, … » après « you may pay … {E} » (effet `payEnergy`) : seulement s'il a payé ; `false` : seulement s'il n'a pas payé (Satya : « sacrifice that token unless you pay … {E} »). */
  ifPaid?: boolean;
  /** Tevesh Szat, Doom of Fools : « then draw another card if the sacrificed permanent was a commander » (le permanent sacrifié par le coût facultatif). */
  ifSacrificedCommander?: boolean;
  /** Falkenrath Aristocrat, Nasty End : « If the sacrificed creature was a Human / legendary, … » : l'objet sacrifié pour le coût, tel qu'il était (608.2h) ; `not` : la phrase remplacée par « … instead ». */
  ifSacrificed?: SacrificeEtait;
  /** Zimone, Mystery Unraveler : « if this is the first time this ability has resolved this turn » (`true`) ; « Otherwise, … » (`false`). */
  ifFirstResolution?: boolean;
  /** Nissa, Resurgent Animist : « if this is the second time this ability has resolved this turn » (rang exact de cette résolution ce tour). */
  ifNthResolution?: number;
  /** « If this is the second time this ability has resolved this turn, … instead », « the first or second time … Otherwise » : le rang de la résolution est (ou non, `non`) l'un de ceux-là. */
  ifRangResolution?: { rangs: number[]; non?: true };
  /** « Draw a card if its power is 3 or greater. Otherwise, … » (Tribute to the World Tree) : l'objet de l'événement ou l'hôte de la source, à la résolution. */
  ifObjet?: import("./effects-types-effets-26.js").ConditionObjet;
  /** Amped Raptor : « if you cast it from your hand, … » (la source, permanent ou sort, a été lancée depuis la main). */
  ifCastFromHand?: boolean;
  /** Delayed Blast Fireball : « If this spell was cast from exile, … » (le sort, ou le permanent source, a été lancé depuis l'exil) ; `false` : la phrase remplacée par « … instead ». */
  ifCastFromExile?: boolean;
  /** Moment of Glory, Ruthless Negotiation, Esper Origins : « If ~ was cast from a graveyard, … » (le sort, ou le permanent source, a été lancé depuis le cimetière). */
  ifCastFromGraveyard?: boolean;
  /** « If {W}{U} was spent to cast ~ », Adamant, Opus (601.2h, 107.4) : le mana dépensé pour lancer le sort source (ou, `of: "event"`, le sort de l'événement) ; `not` : « unless » ou la phrase remplacée par « … instead ». */
  ifManaSpent?: ManaSpentCond;
  /** Évasion (702.138c) : la source s'est échappée (« if it escaped ») ; `false` : Uro, « sacrifice it unless it escaped ». */
  ifEscaped?: boolean;
  /** « If ~'s surge cost was paid, … » (Crush of Tentacles) : le sort (ou le permanent source) a été lancé pour ce coût ; `{ not }` : la phrase précédente remplacée par « … instead » n'a lieu que sans ce coût (Rix Maadi Reveler). */
  ifCastAlt?: CastAltKind | { not: CastAltKind };
  /** Karai : « If her sneak cost was paid this turn » : ce coût a été payé ce tour-ci (avec `ifCastAlt`). */
  ifCastAltThisTurn?: true;
  /** Dragon Whelp : « If this ability has been activated four or more times this turn, … » : le nombre d'activations de cette capacité ce tour, vérifié à la résolution. */
  ifActivations?: number;
  /** « If X is 5 or more, … » (Martial Coup). */
  ifXAtLeast?: number;
  /** Veil of Summer : « Draw a card if an opponent has cast a blue or black spell this turn » (couleurs en lettres). */
  ifOpponentCast?: { colors: string[] };
  /** Return Upon the Tide : « If it's an Elf, … » : la cible (par son numéro) a ce sous-type. */
  ifTargetIs?: { target: number; /** The Ghoul : « If that player is you » : la cible est le contrôleur de la capacité. */ toi?: true; /** « If it's a Zombie card, … », « If it was attacking, … », « If that spell's mana value was 3 or less, … » : voir `EtatDeCible`. */ etat?: EtatDeCible; /** « If a player is dealt damage this way » : la cible est un joueur. */ joueur?: true; /** « If a Dragon is dealt damage this way » : cette cible a reçu des blessures (120.3) pendant cette résolution. */ blesse?: true; /** « If that creature is equipped, … », « If a colorless creature is dealt damage this way, … » : la cible, encore sur le champ de bataille, répond à ce filtre. */ filtre?: PermanentFilter; /** Winnow : un autre permanent du même nom est sur le champ de bataille. */ nomPartage?: true; /** Sunpearl Kirin : « If it was a token, … » (la cible renvoyée, telle qu'elle était). */ jeton?: true; /** Faller's Faithful : « If that creature wasn't dealt damage this turn, … » (avant sa destruction). */ intacte?: true; /** Mirkwood Nurturer : « return up to one other target … . If you do, … » : la cible, choisie et légale, a quitté le champ de bataille. */ partie?: true; /** Nix : « if no mana was spent to cast it ». */ sansManaDepense?: true; /** Boomerang Basics : « If you controlled that permanent, … » (608.2h : son contrôleur au début de la résolution). */ controlee?: true; /** La phrase remplacée par « If it's a green creature, … instead » (Elvish Healer) : seulement si la cible ne l'est pas. */ not?: boolean; /** Pyroblast : « Counter target spell if it's blue » / « Destroy target permanent if it's blue » (couleur actuelle de la cible, 608.2b). */ color?: string; /** Deathbringer Liege : « Destroy target creature if it's tapped » (vérifié à la résolution, 608.2c). */ tapped?: boolean; subtype?: string; /** General's Enforcer : « If it was a creature card » (type imprimé de la carte visée). */ cardType?: string; /** Yavimaya Bloomsage : « Then if that creature has power 7 or greater » (permanent visé, encore sur le champ de bataille). */ minPower?: number; /** Hadana's Climb : « Then if that creature has three or more +1/+1 counters on it ». */ minCounters?: { kind: string; atLeast: number }; /** Burn the Impure : « If that creature has infect » (mot-clé de combat actuel de la cible, 608.2b). */ keyword?: string; /** Prismatic Ending, Exert Influence : « if its mana value / power is less than or equal to … » (la valeur de la cible à la résolution, comparée à la quantité). */ maxStat?: { stat: "manaValue" | "power" | "toughness"; /** Absent : « less than or equal to ». */ cmp?: "le" | "lt" | "ge" | "gt" | "eq"; amount: Amount } };
  /** Cours (Court of Grace) : « If you're the monarch, … » (724), « if you have the initiative » (725), « if you've completed a dungeon » (309.7) ; `not` : « If you're not the monarch, … » et la phrase remplacée par un « … instead ». */
  ifDesignation?: { which: "monarch" | "initiative" | "completedDungeon" | "citysBlessing" | "enduringStory"; not?: boolean };
  /** « … if an opponent was dealt 7 or more damage this turn » (Spinerock Knoll) : condition lue par `parseStaticCondition`, vérifiée à la résolution. */
  ifCond?: StaticCondition;
  /** « If C, A. Otherwise, B » (Cosmos Elixir) : le nom de la vérification de `ifCond`, faite une seule fois par résolution pour tous les effets qui la partagent (608.2c). */
  condNote?: string;
  /** Avec `condNote` : l'effet a lieu si la condition n'était pas remplie (« Otherwise », phrase remplacée par « … instead »). */
  condNon?: true;
  /** Furnace Punisher : « … deals 2 damage to that player unless they control two or more basic lands » : une condition sur le joueur de l'événement (lue avec « you »), vérifiée à la résolution. */
  ifJoueur?: StaticCondition;
  /** Lily Bowen : « … if its power is 16 or less » (`max`) / « Otherwise, … » (`over`) : la force de la source de la capacité à la résolution. */
  ifSelfPower?: { max?: number; over?: number };
  /** Marcus, Mutant Mayor : « draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it » : la créature de l'événement a (ou non, `not`) un marqueur de ce genre à la résolution. */
  ifEventHasCounter?: { kind: string; not?: boolean };
  /** Vexing Radgull : « that player gets two rad counters if they don't have any rad counters. Otherwise, proliferate » : le joueur de l'événement n'a aucun marqueur de radiation (`none`) ou en a (`some`), vérifié à la résolution. */
  ifEventPlayerRad?: "none" | "some";
  /** Battle Angels of Tyr : « … if that player has more life / cards in hand / controls more lands than each other player » (le joueur de l'événement, 608.2c). */
  ifEventPlayerMost?: "life" | "hand" | "lands";
  /** Aradesh, the Founder : « If that creature's power is 4 or greater, … » (la créature de l'événement, à la résolution ; partie, sa dernière information connue, 608.2h). Anax : « If the creature had power 4 or greater, … instead » ; `not` : la phrase remplacée. */
  ifEventPower?: { min: number; not?: true };
  /** Zaffai, Reject Imperfection : « If that spell's mana value is 5 or greater / was 3 or less, … » : la valeur de mana du sort de l'événement (historique de lancers du lanceur). */
  ifEventSpellMv?: { min?: number; max?: number };
  /** Andúril, Flame of the West : « If that creature is legendary, instead … » : la créature de l'événement est (ou non, `not`) légendaire à la résolution (608.2h si elle est partie). */
  ifEventLegendary?: { not?: boolean };
  /** « Whenever a land you control enters, … . If that land is a Mountain, … » (Akoum Hellkite) : le type ou les couleurs (une au moins) de l'objet de l'événement à la résolution (608.2h s'il est parti) ; `not` : la phrase remplacée par « … instead ». */
  ifEventEst?: { sousType?: string; couleurs?: string[]; /** Jenson Carthalion : « If that spell was all colors, … » (au moins ce nombre de couleurs). */ nbCouleurs?: number; not?: true };
  /**
   * « … if it was attacking. Otherwise, … » (Garna), « If that creature was a Cleric, … » (Taborax), « … instead » (Uglúk) : l'objet de l'événement, qui a quitté
   * le champ de bataille, tel qu'il était (608.2h) ; la réponse est notée en mettant la capacité sur la pile (`ability.eventEtait`). `non` : l'autre branche.
   */
  ifEtait?: { filtre: PermanentFilter; non?: true };
};

/**
 * - `pieces` : « If both coins come up heads / tails », « If you win all the flips » (tous les tirages de `pieces`, au moins un) ;
 * - `resultatAuPlus` : Clowning Around, « If the result is equal to or less than the number of Robots you control » ;
 * - `resultatPlusQue` : Sword of Hours, « If the result is greater than the damage dealt or the result is 12 » (`ou`) ;
 * - `desEvenement` : Farideh, « If any of those results was 10 or higher » (les dés de l'événement) ;
 * - `plusGrandeForce` : Strength-Testing Hammer, « if it has the greatest power or is tied for greatest power among creatures on the battlefield » (la créature de l'événement).
 */
export type ConditionTirage = { pieces: "tous" | "aucun" } | { resultatAuPlus: Amount } | { resultatPlusQue: Amount; ou?: number } | { desEvenement: number } | { plusGrandeForce: true };
