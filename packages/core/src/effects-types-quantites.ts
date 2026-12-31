import type { CountSpec } from "./statics.js";
import { type PermanentFilter } from "./effects-types-filtres.js";

/** Ce qu'on compte chez chaque joueur : ses permanents (« they control ») ou ses cartes dans une zone (« in their graveyard »). */
/** `lifeFraction` : Dire Fleet Ravager, « a third of their life, rounded up » (107.1a) : ⌈vie / n⌉ (0 si la vie est négative). */
export type PlayerCount = { permanents: PermanentFilter } | { cards: "hand" | "graveyard" | "library"; types?: string[] } | { lifeFraction: number; /** « rounded down » (107.1a) au lieu de « rounded up ». */ down?: boolean } | /** « the number of cards in their hand minus 4 », « the life that player lost this turn » : un décompte du moteur (écrit pour « you »), évalué avec ce joueur pour contrôleur. */ { count: CountSpec } | /** Deadly Tempest : « the number of creatures they controlled that were destroyed this way ». */ { thisWay: ThisWay };


/**
 * Borne de valeur de mana, brique commune (tuteurs, lancers gratuits) : « with mana value 3 or less » (`le`), « less than ~'s power »,
 * « with lesser mana value » (`lt`, la valeur du sort de l'événement), « the same mana value as » (`eq`), « 3 or greater » (`ge`).
 */
export interface BorneMv {
  cmp: "lt" | "le" | "eq" | "ge";
  amount: Amount;
  /** Transmutation : « the same mana value as this card » (la carte source, où qu'elle soit). */
  ofSource?: boolean;
}

/** Un nombre : fixe, ou X (choisi au lancement). */
/**
 * Un nombre : fixe, X (choisi au lancement), ou « that much » d'une capacité
 * déclenchée (la quantité de l'événement : PV gagnés ou perdus).
 */
export type Amount =
  | number
  | "X"
  | "-X"
  | "event"
  | "-event"
  | "dealt"
  | "hand"
  /** Cut a Deal : « … for each opponent who drew a card this way » (adversaires du lanceur qui ont pioché pendant cette résolution). */
  | "drew"
  /** Castle Locthwain : « you lose life equal to the number of cards in your hand ». */
  | "-hand"
  | "given"
  | "devotion"
  | "-devotion"
  | "lost"
  | "-lostThisTurn"
  /** « for each creature you control » ; `all` : « for each creature on the battlefield » (tous les joueurs). */
  | { perPermanent: PermanentFilter; all?: boolean; times?: number; negative?: boolean; /** Endless Ranks of the Dead : « half the number of Zombies you control, rounded down » (107.1a). */ half?: "down" | "up"; /** Dark Salvation : « for each Zombie that player controls » : les permanents de ce joueur (n° de cible ; `"event"` avant d'être relié par `bindThatPlayer`). */ ofPlayer?: number | "event" }
  /**
   * Quantité propre à chaque joueur touché (Stronghold Discipline : « each player loses 1 life for each creature they control »,
   * Nature's Resurgence : « … for each creature card in their graveyard ») : évaluée séparément pour chacun.
   */
  | { perPlayer: PlayerCount; times?: number; negative?: boolean }
  /** « equal to its power », « equal to the greatest toughness among creatures you control »… */
  /** `plus` : Eldritch Evolution, « 2 plus the sacrificed creature's mana value ». */
  | { q: Quantity; times?: number; negative?: boolean; plus?: number; /** Hydroid Krasis : « half X, round down » (`down`) ; The Goose Mother : « half X …, rounded up » (`up`) (107.1a). */ half?: "down" | "up" };


/**
 * Une quantité lue sur le jeu à la résolution : la force ou l'endurance d'une
 * cible (`of` : son numéro, valeur au moment où le sort commence à se résoudre)
 * ou de la source de la capacité (`"self"`), ou la plus grande parmi des permanents.
 */
export type Quantity =
  /** Conformer Shuriken : « … equal to the difference » : de combien la force de la cible (n° de cible) dépasse celle de la source (0 si elle ne la dépasse pas). */
  | { powerDifference: number }
  /** `of` : une cible (son numéro), la source (`"self"`) ou la créature de l'événement déclencheur (`"event"` : « its toughness »). */
  | { stat: "power" | "toughness"; of: number | "self" | "event" }
  /** Ulamog, the Defiler : « the top half of their library, rounded up » (les cartes de la bibliothèque du joueur ciblé, n° de cible). */
  | { libraryOf: number }
  /** Aura Mutation : « where X is that enchantment's mana value » : la valeur de mana de la cible (`of`), lue au début de la résolution (avant qu'elle ne quitte le champ de bataille). */
  | { manaValueOf: number }
  /** Skemfar Shadowsage : « the greatest number of creatures you control that have a creature type in common ». */
  | { commonType: true }
  /** Windfall : « the greatest number of cards a player discarded this way » (le plus grand nombre de cartes défaussées par un joueur, par l'effet précédent). */
  /** Refurbished Familiar : « each opponent discards a card. For each opponent who can't, … » (sans carte en main à défausser). */
  | { cantDiscard: true }
  | { mostDiscarded: true }
  /** Shared Animosity : « each other attacking creature that shares a creature type with it » (la créature de l'événement). */
  | { sharedTypeAttackers: true }
  /** Groupe (700.8) : « the number of creatures in your party » (au plus un Clerc, un Voleur, un Guerrier et un Magicien, chaque créature n'en remplissant qu'un). */
  | { party: true }
  /** The Master of Keys : « mill twice X cards » (le X payé, multiplié par `times`). */
  | { xPaid: true }
  /** Commander's Insight : « X cards plus an additional card for each time they've cast a commander from the command zone this game » (joueur visé `of`, X en plus si `plusX`). */
  | { commanderCasts: number | "you"; plusX?: boolean }
  /** Localized Destruction, Aether Refinery : « the amount of {E} paid this way » (effet `payEnergy` précédent). */
  | { energyPaid: true }
  /** Painful Truths (converge) : « the number of colors of mana spent to cast ~ » (couleurs distinctes du mana dépensé, 107.4 ; lu sur la source). */
  | { colorsSpent: true }
  /** Ancient Gold Dragon : « equal to the result » (le résultat du dé lancé par l'effet précédent, 706.2). */
  | { dieRoll: true }
  /** Graven Lore, Blessing of Frost : « the amount of {S} spent to cast ~ » (le mana de source neige dépensé pour lancer le sort, 107.4h). */
  | { snowSpent: true }
  /** Clay Champion, Bladecoil Serpent : « for each {G}{G} spent to cast ~ » (combien de fois ces symboles sont couverts par le mana dépensé pour lancer la source, 107.4). */
  | { symbolsSpent: string }
  /** Smaug, Marut, Cataclysmic Prospecting, Spoils of the Hunt : « for each mana from a Treasure / a Desert spent to cast ~ » (le mana de cette sorte de source dépensé pour lancer la source, 601.2h). */
  | { originSpent: "treasure" | "artifact" | "creature" | "desert" | "cave" }
  /** Toph, Greatest Earthbender : « the amount of mana spent to cast her » (tout le mana dépensé pour lancer la source, 107.4 ; lu sur la carte, 0 si elle n'a pas été lancée). */
  | { manaSpentOnSource: true }
  /** Coalition Relic : « for each charge counter removed this way » (retirés par l'effet, pas par un coût). */
  | { countersRemoved: true }
  /** Combustible Gearhulk : « the total mana value of those cards » (les cartes meulées par l'effet précédent). */
  | { milledMv: true }
  /** Goblin Traprunner : « for each flip you win » (tirages gagnés par l'effet de pile ou face précédent). */
  | { flipsWon: true }
  /** Yusri, Mutalith Vortex Beast : « for each flip you lose ». */
  | { flipsLost: true }
  /** Iron Mastiff : « for each player being attacked » (508.1). */
  | { joueursAttaques: true }
  /** Phyrexian Processor : « the life paid as ~ entered ». */
  | { viePayeeEnArrivant: true }
  /** Danse Macabre : « the toughness of the creature you sacrificed this way » (608.2h ; 0 si aucune). */
  | { enduranceSacrifiee: true }
  /** Gale's Redirection, Song of Inspiration : « that spell's mana value », « the total mana value of those cards » : les cibles, telles qu'au début de la résolution. */
  | { mvDesCibles: true }
  /** Revivify : « the number of creature cards in your graveyard that were put there from the battlefield this turn ». */
  | { creaturesMortesCeTour: true }
  /** Satya : « its mana value » (l'objet de la capacité retardée ou de l'événement, 707.2 : une copie a la valeur de mana de l'original). */
  | { eventManaValue: true }
  /** Myr Battlesphere : le X de « tap X untapped Myr you control » (permanents engagés ainsi). */
  | { tappedThisWay: true }
  /** Razorfield Ripper : « the amount of {E} you have » (marqueurs du contrôleur, à la résolution). */
  | { playerCounter: string }
  /** Vault 12 : « the total number of rad counters among players » (tous les joueurs encore en jeu). */
  | { playerCounterTotal: string }
  /** Fraying Sanity : « the number of cards put into their graveyard from anywhere this turn » (le joueur enchanté par l'Aura source). */
  | { toGraveyardThisTurnOfEnchanted: true }
  /** Nykthos : « your devotion to that color » (la couleur choisie en activant la capacité). */
  | { devotionToChosen: true }
  /** Voice of Many : « each opponent who controls fewer creatures than you » (leur nombre). */
  | { opponentsFewerCreatures: true }
  /** Tyranid Invasion : « the number of opponents you have » (adversaires encore en jeu). */
  | { opponentsCount: true }
  /** Oreskos Explorer : « the number of players who control more lands than you ». */
  | { playersMoreLands: true | "opponents" }
  /** Jace, Mirror Mage : la valeur de mana de la carte piochée et révélée par l'effet précédent (`drawReveal`). */
  | { revealedDrawnMv: true }
  | { greatest: "power" | "toughness" | "manaValue"; filter: PermanentFilter }
  /** Greater Good : « the sacrificed creature's power » (la créature sacrifiée pour le coût) ; Eldritch Evolution : sa valeur de mana. */
  | { sacrificed: "power" | "toughness" | "manaValue"; /** Bishop of Binding : « the exiled card » : à défaut de coût, la carte que la source a exilée (607.2a). */ linked?: true }
  /** Luck Bobblehead : « for each even result » (dés lancés par l'effet précédent). */
  | { evenDice: true }
  /** « for each odd result » ; « for each different result » ; « the total of those results » ; « the other result » (706.4). */
  | { oddDice: true }
  | { differentDice: true }
  | { totalDice: true }
  | { otherDie: true }
  /** Erestor : « the number of opponents who voted for a choice you didn't vote for ». */
  | { votants: "memes" | "autres" }
  /** « For each opponent who didn't discard two nonland cards this way, draw a card » : le nombre de ces joueurs. */
  | { nbJoueurs: Defausseurs }
  /** Royal Talon Fighter Jet : « the number of +1/+1 counters on it » (la source). */
  | { counters: string }
  /** Multikicker (702.33c) : « for each time it was kicked » : le nombre de fois que le kicker de la source a été payé (0 sinon). */
  | { kicks: true }
  /** Avacyn's Judgment : le X payé si le sort a été lancé pour son coût de folie (702.35a), sinon ce nombre. */
  | { selonFolie: { sinon: number } }
  /** Dilemme du conseil : le nombre de votes pour une option (Orchard Elemental : « for each sprout vote »). */
  | { votes: string }
  /** Dark Suspicions : « the number of cards in that player's hand minus the number of cards in your hand » (0 si négatif, 107.1b). */
  | { moins: [Amount, Amount] }
  /** Pact of the Serpent : « the number of creatures they control of the chosen type » (`chosenTypeOf` : numéro de la cible joueur). */
  | { chosenTypeOf: number }
  /** Crystal : « the number of colors that spell is » ; Shark Typhoon : « that spell's mana value » (le sort de l'événement « cast »). */
  | { eventSpell: "colors" | "manaValue" | /** Rumbling Aftershocks : « the number of times that spell was kicked » (702.33c). */ "kicks" | "underpaid" | /** « the amount of mana spent to cast that spell ». */ "manaSpent" | /** Magmablood Archaic : « each color of mana spent to cast that spell ». */ "colorsSpent" }
  /** Immortus : « for each card you've drawn this turn ». */
  | { drawnThisTurn: true }
  /** Modular (702.43a) : « its +1/+1 counters » : les marqueurs qu'avait la créature morte (dernière information connue). */
  | { eventCounters: string }
  /** Hateful Eidolon : « for each Aura you controlled that was attached to it » (les Auras attachées à la créature morte, contrôlées par le contrôleur de la capacité). */
  | { eventAuras: true }
  /** Transcendence : « for each 1 life you lost » (la quantité de l'événement déclencheur). */
  | { eventAmount: true }
  /**
   * La valeur d'un objet de la résolution : une cible (son numéro, valeur au début de la résolution : « that card's mana value »), l'Armée amassée
   * (« the amassed Army's power ») ou les cartes déplacées par l'effet précédent (`moved` + `way` : « the milled card's mana value », « the greatest
   * power among creature cards put into your graveyard this way » ; la plus grande s'il y en a plusieurs, telles qu'elles étaient, 608.2h).
   * `sum` : force plus endurance ; `difference` : leur écart ; `cardTypes` : le nombre de types de carte différents.
   */
  | { objet: { ref: number | "army" | "moved" | /** Jaws of Defeat : la créature de l'événement. */ "event"; way?: ThisWay; value: "power" | "toughness" | "manaValue" | "colors" | "sum" | "difference" | "cardTypes" | /** Convert to Slime : la somme des valeurs de mana. */ "totalManaValue" | /** Reign of the Pit. */ "totalPower" } }
  /** Profane Transfusion : « the difference between those players' life totals » (n° des deux cibles). */
  | { lifeDifference: [number, number] }
  /** Goblin Negotiation : « the amount of excess damage dealt this way » (120.4a). */
  | { excessDamage: true }
  /** Madcap Experiment : « the number of cards revealed this way » (`revealUntil`). */
  | { revealedCount: true }
  /** Bronze Cudgels : « the number of times this ability has resolved this turn » (celle-ci comprise). */
  | { resolutions: true }
  /** Spry and Mighty : « the difference between the chosen creatures' powers », fixée quand elles sont choisies (608.2h). */
  | { ecartForceChoisis: true }
  /** Consuming Tide : « each opponent who has more cards in hand than you ». */
  | { opponentsMoreCards: true }
  /** Skullmulcher : « for each creature it devoured » (702.82b) ; Voracious Dragon : « the number of Goblins it devoured » (`devoured` : le type voulu, ou ""). */
  | { devoured: string }
  /** Porcuparrot : « the number of times this creature has mutated » (702.140). */
  | { timesMutated: true }
  /** Tangled Colony : les blessures que la source a subies ce tour (dernières informations connues si elle est partie). */
  | { blessuresRecues: true }
  /** Dwarven Shrine : « the number of cards in all graveyards with the same name as that spell ». */
  | { sameNameAsEventSpell: true }
  /** Blood Tyrant : « for each 1 life lost this way » (la perte réelle de l'effet précédent). */
  | { lifeLostThisWay: true }
  /** Ferrafor, Young Yew : « the number of counters among creatures target player controls » (n° de la cible joueur). */
  | { countersAmongOf: number }
  /** Parting Thoughts : « the number of counters on that creature » (la cible n° `cible` ; `*` : tous les genres), voir `objet-de-la-phrase.ts`. */
  | { marqueursDe: { cible: number; genre: string } }
  /** Jeska's Will : « for each card in target opponent's hand » (n° de la cible joueur). */
  | { handOf: number }
  /** Kaya, Orzhov Usurper : « the number of cards that player owns in exile » (les cartes exilées dont le joueur ciblé (n° de cible) est le propriétaire). */
  | { exileOf: number }
  /** Whispering Specter : « for each poison counter they have » (le joueur de l'événement). */
  | { poisonDeLEvenement: true }
  /** Curie : « equal to its base power » (la source, 208.4b ; dernière information connue). */
  | { forceDeBase: true }
  /** Sycorax Commander : « the number of cards in their hand » (le joueur de l'événement). */
  | { eventHand: true }
  /** Ensnared by the Mara : « the total mana value of those exiled cards » (cartes exilées par l'effet précédent ; celles du joueur de l'événement s'il y en a un). */
  | { exiledMv: true }
  /** Stitcher Geralf : « the total power of the cards exiled this way » (force imprimée des cartes exilées par l'effet précédent). */
  | { exiledPower: true }
  /** Sandstone Oracle : « the difference » entre la main du joueur choisi (n° de cible) et la sienne, si elle est plus grande (0 sinon). */
  | { handDifference: number }
  /** Damia, Kozilek : « if you have fewer than seven cards in hand, draw cards equal to the difference » (N moins la main du lanceur, 0 au minimum). */
  | { handBelow: number }
  /** First Family : « the number of colors among permanents you control and spells you've cast this turn ». */
  | { colorsAmong: "permanentsAndSpells" }
  /** Flame On! : « the number of noncreature, nonland cards in your graveyard » (cartes de ces types, aucun des types exclus). */
  /** `of` : Corpse Augur, « in target player's graveyard » (n° de la cible joueur) ; sinon le cimetière du lanceur. */
  | { graveyard: { types: string[]; notTypes: string[]; of?: number } }
  /** Rampage-like : « for each creature blocking it [beyond the first] » (Elvish Berserker, Hunding Gjornersen) : les bloqueurs de la source. */
  | { blockingSelf: true; beyondFirst?: boolean; /** Berserk Murlodont : les bloqueurs de la créature de l'événement. */ evenement?: true }
  /** Guardian of the Gateless : « for each creature it's blocking » : les attaquants que bloque la source. */
  | { blockedBySelf: true }
  /**
   * « for each card exiled this way », « the number of creatures destroyed this way », « card discarded this way » : les cartes
   * déplacées par l'effet précédent de la même résolution (le plus récent qui en a déplacé), avec leur zone de départ / d'arrivée et leur type.
   */
  | { thisWay: ThisWay }
  /** Karma, Viseling, Anathemancer : un décompte chez le joueur de l'événement (« Swamps they control ») ou chez le joueur ciblé (n° de cible, relié par `bindThatPlayer`). */
  | { playerCount: { of: number | "event" | /** Flunk : le contrôleur de cette cible. */ { controllerOf: number }; count: CountSpec } }
  /** Décompte des effets statiques (`parseCount` de statics.ts), réutilisé par les effets : domaine (Gaea's Might), « other creature you control », « opponent you have »… */
  | { count: CountSpec };


/** Les cartes déplacées « this way » : zones (départ, arrivée) et types (« creature card », « nonland card »). */
export interface ThisWay {
  from?: "battlefield" | "hand" | "library" | "graveyard" | "stack";
  to?: "exile" | "graveyard" | "hand" | "library" | "battlefield";
  types?: string[];
  /** « an instant or sorcery card » : au moins un de ces types (en plus de `types`). */
  anyTypes?: string[];
  notTypes?: string[];
  /** Culmination of Studies : « for each blue card exiled this way » : la carte a cette couleur (W, U, B, R ou G). */
  colors?: string[];
  /** Kaya's Wrath : « creatures you controlled that were destroyed this way » (contrôlées juste avant par le contrôleur ; avec `perPlayer` : par chaque joueur, Deadly Tempest). */
  controlled?: boolean;
  /** « destroyed this way » (701.8) : détruit, quelle que soit la zone d'arrivée. */
  destroyed?: boolean;
  /** « discarded this way » : défaussée (701.9), quelle que soit la zone d'arrivée. */
  discarded?: boolean;
  /** Parley (Selvala's Enforcer, Phabine) : « for each nonland card revealed this way » : les cartes révélées par l'effet précédent (`topLook`). */
  revealed?: boolean;
  /** Ceaseless Conflict : « nontoken creature … ». */
  nontoken?: boolean;
  /** Demonic Covenant : « two cards that share all their card types were milled this way » (deux cartes déplacées ont exactement les mêmes types de carte). */
  sharedTypes?: boolean;
  /** Grindstone, Sphinx's Tutelage, Rowdy Crew : « two cards that share a color / a card type » : deux des cartes ont une couleur, ou un type de carte, en commun. */
  partage?: "couleur" | "type";
  /** Flood of Tears : « four or more nontoken permanents » : au moins ce nombre. */
  auMoins?: number;
  /** Break the Spell : « a permanent you controlled or a token ». */
  tienOuJeton?: true;
  /** Kaima : « each creature goaded this way » : provoquée, sans changer de zone. */
  provoque?: true;
  /** Arid Archway : « If another Desert was returned this way » (une carte autre que la source). */
  other?: boolean;
  /** « If the card's mana value is 4 or greater » : la carte déplacée a cette valeur de mana ou plus. */
  minManaValue?: number;
  /** « for each card put into your hand this way » après « repeat this process » : toutes les répétitions du processus comptent, pas seulement la dernière. */
  cumul?: boolean;
}


/** Qui subit l'effet : « you », une cible, ou le joueur de l'événement déclencheur (« that player », « they »). */
/** `defending` : « defending player » (le joueur qu'attaque la source : Afflict). */
/** `gift` : l'adversaire choisi en promettant le cadeau du sort (702.174a). */
/**
 * « each opponent who discarded a card this way », « each player who didn't discard two nonland cards this way » (608.2c) :
 * les joueurs qui ont défaussé au moins `moins` cartes du filtre pendant cette résolution (`not` : les autres).
 */
export type Defausseurs = { defausseurs: { filtre?: PermanentFilter; moins?: number; not?: true; adversaires?: true; /** Snort : « who discarded their hand this way ». */ main?: true; /** Scythe Specter : « a card with the greatest mana value among cards discarded this way ». */ plusGrande?: true; /** Creeping Dread : « a card that shares a card type with the card you discarded ». */ typeCommun?: true } };

export type Who = Defausseurs | /** Angel of Destiny : « each player this creature attacked this turn » (les joueurs attaqués par la source ce tour, 508.1b). */ "attackedBySource" | /** « each opponent who voted for a choice you voted for / didn't vote for » (le vote de l'événement) ; `toi` : « you and each opponent … ». */ { votants: "memes" | "autres"; toi?: true } | /** Círdan : « each player who received no votes ». */ { sansVote: true } | /** Thornbow Archer : « each opponent who doesn't control an Elf ». */ { sansControle: PermanentFilter } | /** Fade from History, Depopulate : « each player who controls an artifact » : les joueurs qui contrôlent au moins un de ces permanents, à la résolution. */ { quiControle: PermanentFilter } | "you" | "opponents" | /** The Mighty Will Fall : « the opponent with the highest life total among your opponents » (à égalité, le contrôleur choisit ; une fois par résolution). */ "mostLifeOpponent" | /** Human Torch : « each other opponent » : les adversaires sauf le joueur de l'événement. */ "otherOpponents" | /** Heartwood Storyteller, Standstill : « each of that player's opponents » (102.2 : les adversaires du joueur de l'événement). */ "adversairesDeLui" | "all" | /** Chandra, Roaring Flame : « each player dealt damage this way » : les joueurs blessés par l'effet `damageGroup` précédent. */ "dealtThisWay" | /** « each player / opponent who can't » : ceux qui n'ont pas pu faire l'action de l'effet précédent. */ "impossibles" | "adversairesImpossibles" | "event" | "defending" | /** Le joueur attaquant (joueur actif, 506.2). */ "attacking" | /** Le propriétaire de la source (Yes Man). */ "owner" | /** Fraying Sanity : le joueur enchanté par l'Aura source (« enchanted player »). */ "enchanted" | "gift" | { target: number } | /** Priest of Forgotten Gods : « any number of target players » : tous les joueurs ciblés à partir de cet indice (dans l'ordre APNAP). */ { targetsFrom: number } | /** « its controller », « that creature's controller » (Chandra's Outrage), « that player or planeswalker's controller » : le contrôleur de la cible (relevé au début de la résolution), ou le joueur ciblé lui-même. */ { controllerOf: number } | /** Heat of Battle, Dingus Staff : le contrôleur de la créature de l'événement (dernière information connue si elle a quitté le champ de bataille, 603.10a). */ "eventController" | /** Ixhel, Scion of Atraxa : « each opponent who has three or more poison counters » (les adversaires qui ont au moins N marqueurs de ce type, à la résolution). */ { opponentsWith: { counter: string; atLeast: number } } | /** Archenemy : « each of your other opponents » après « target opponent chooses self or others » : les adversaires sauf le joueur ciblé. */ { opponentsExcept: number } | /** « an opponent » (`adversaire`), « another player of your choice » (`autre`) : un joueur choisi par le contrôleur à la résolution (608.2d), sans être ciblé. */ { choix: "adversaire" | "autre" | "joueur" } | /** Wild Dogs, Loxodon Peacekeeper : « the player with the most life », « the player who controls the most Wizards », « the player with the lowest life total » (à égalité, le contrôleur choisit). */ EnTete | /** Bucknard's Everfull Purse : « the player to your right » (le joueur d'avant dans l'ordre du tour). */ "droite" | VillainWho;

/** Choix scélérat (701.55) : les joueurs qui, face au choix de l'effet `villain`, ont pris l'option `option` (0 ou 1), une fois par choix fait. */
/** « It's a 2/2 Cyberman artifact creature » : ce qu'est le permanent face cachée (708.2a). */
export type FaceDownAs = { types: string[]; subtypes: string[]; power: number; toughness: number; /** Yedora : « It's a Forest land » (pas une créature). */ notCreature?: boolean };

/** Le ou les joueurs qui ont le plus (`min` : le moins) de points de vie, de cartes en main ou de permanents d'un filtre. */
export type EnTete = { enTete: "vie" | "main" | PermanentFilter; min?: true };

export type VillainWho = { villain: number; option: number };

/** Qui fait face à un choix scélérat : un `Who`, le propriétaire d'une cible (This Is How It Ends), les adversaires qui ont perdu au moins N PV ce tour (Davros), l'adversaire qui a le plus de PV (The Master, Gallifrey's End), ou le contrôleur de chaque cible (Hunted by The Family). */
export type VillainFacing = Who | { ownerOf: number } | { lostLifeAtLeast: number } | "mostLife" | { controllersOf: number[] };
