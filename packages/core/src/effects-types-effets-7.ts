import type { CopyExcept } from "./effects-types-sorts.js";
import type { DamageRedirectSpec } from "./damage-redirect.js";
import type { DamageModify } from "./damage-modify.js";
import { type Amount, type BorneMv, type FaceDownAs, type Who } from "./effects-types-quantites.js";
import { type GraveyardFilter, type PermanentFilter } from "./effects-types-filtres.js";
import { type Effect } from "./effects-types-condition.js";
import type { CountSpec, StaticCondition } from "./statics.js";

export type EffectPart7 =
  /** « Return that card to the battlefield under your control » : la carte de l'événement (morte ou exilée). */
  /** `counters` : « with a +1/+1 counter on it » (Résurrection : Vorapede ; persistance : Glen Elendra Archmage). */
  | { type: "returnEventCard"; /** Oathkeeper : « if it's a Samurai card » : son type au cimetière. */ siType?: string; /** Sword of Hearth and Home : la carte que cette résolution vient d'exiler, pas celle de l'événement. */ exilee?: true; tapped: boolean; owner: boolean; /** Yedora : « face down » ; `faceDownAs` : « It's a Forest land. » (708.2a). */ faceDown?: boolean; faceDownAs?: FaceDownAs; counters?: { kind: string; count: number }; /** Ojer Pakpatiq : la carte revient transformée (face arrière, 712.14a). */ transformed?: boolean; /** Homura : la carte revient basculée (710). */ bascule?: true; /** Cartes « Enduring » : « It's an enchantment. » (seulement ce type de carte, couche 4, pour toujours). */ setTypes?: string[]; /** Otherworldly Escort : « It's a Spirit Detective. » (types de créature remplacés, pour toujours ; `inAddition` : « in addition to its other types », ajoutés). */ setCreatureTypes?: string[]; inAddition?: true; /** Harold and Bob : « It's an Aura enchantment with enchant Forest you control and "Enchanted Forest has '…'". ~ loses all other abilities. » : revient en Aura attachée à un permanent du filtre, qui reçoit `grant` tant que l'Aura le reste. */ asAura?: { enchant: PermanentFilter; grant: string; /** Bronzehide Lion : `grant` est une capacité de l'Aura elle-même. */ propre?: true } }
  /** Ojer Pakpatiq : « Whenever you cast an instant spell from your hand, it gains rebound » : le sort de l'événement a le rebond (702.88). */
  | { type: "grantReboundEvent" }
  /**
   * Gift of Immortality : « Return this card to the battlefield attached to that creature at the beginning of the next end step. »
   * (`delayReturnSelfAttached` programme la capacité retardée, `returnSelfAttached` la résout : l'Aura revient depuis le cimetière, attachée à la créature revenue).
   */
  | { type: "delayReturnSelfAttached" }
  /** Captain Marvel, Apex Avenger : « put the same number and kind of counters on ~ » (ceux de l'événement). */
  | { type: "counterSelfEvent" }
  /** Boreal Outrider : « that creature enters with an additional +1/+1 counter on it » (le sort de l'événement, 614.1c). */
  | { type: "eventSpellEntersCounter"; kind: string; /** Wildgrowth Archaic : « X additional +1/+1 counters …, where X is … ». */ count: Amount }
  | { type: "returnSelfAttached"; /** La capacité fonctionne depuis le cimetière (Auras Dragon). */ fromGraveyard?: boolean }
  /** « Until end of turn, that creature gains "When this creature dies, …" » : une capacité déclenchée donnée. */
  | { type: "grantTrigger"; target: number; text: string; /** Kaya the Inexorable : « It gains "When … " » sans durée : pour toujours (611.2a). */ forever?: boolean; /** Rabid Attack : « any number of target creatures each … gain "…" » : chaque cible à partir de `target`. */ each?: boolean }
  /** Overlord of the Hauntwoods : « create a tapped colorless land token named Everywhere that is every basic land type ». */
  | { type: "landToken"; name: string; subtypes: string[]; tapped: boolean; count: number; /** Genesis Effect : « … with "{T}: Add one mana of any color." » (capacités du jeton). */ texte?: string }
  /** Whisperwood Elemental : « Until end of turn, face-up nontoken creatures you control gain "When this creature dies, …" » (groupe fixé à la résolution, 611.2c). */
  | { type: "grantTriggerAll"; filter: PermanentFilter; text: string }
  /** Heroic Sacrifice : « Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead » (`target` : la créature choisie). */
  | { type: "redirectDamageTo"; target: number; /** Gideon's Sacrifice : « you and permanents you control » (au lieu des créatures). */ permanents?: boolean }
  /** 614.9 : redirection jusqu'à la fin du tour (en-Kor, Kor Chant, Beacon of Destiny, Harm's Way…) : `damage-redirect.ts`, appliquée par `routeDamage`. */
  | { type: "redirectDamage"; spec: DamageRedirectSpec }
  /** Heroic Sacrifice : « put its counters on up to one target creature you control » (les marqueurs que portait la créature morte, dernière information connue). */
  | { type: "counterEventTo"; target: number }
  /** Improvisation Capstone : « Exile cards from the top of your library until you exile cards with total mana value 4 or greater. » */
  | { type: "exileUntilTotalMv"; mv: number }
  /** Improvisation Capstone : « You may cast any number of spells from among them without paying their mana costs. » (les cartes exilées par l'effet précédent) */
  /** Villainous Wealth : « … spells with mana value X or less … » (`maxMvX`, le X du sort). Mind's Dilation : une seule carte exilée, « if it's a nonland card, you may cast it ». */
  | { type: "castAmongExiled"; maxMvX?: boolean }
  /**
   * Dazzling Sphinx, Chaos Wand, Stolen Goods : « [that player / target opponent] exiles cards from the top of their library until they exile an instant or sorcery card
   * [a nonland card] ». `castFree` : « You may cast that card without paying its mana cost » pendant la résolution (608.2g) ; `bottomRest` : « Then … puts the exiled cards that
   * weren't cast this way on the bottom of their library in a random order ». Sinon, les cartes restent exilées et la dernière (« that card ») est la carte exilée par l'effet.
   */
  | { type: "exileUntil"; who: Who; /** Types acceptés (« instant or sorcery ») ; vide : toute carte non-terrain. */ types: string[]; castFree?: boolean; bottomRest?: boolean; /** No Secret Is Hidden from Me : « Then if [condition], repeat this process once » : refait une fois, carte lancée ou non, si la condition tient à ce moment-là. */ repeatIf?: StaticCondition }
  /** Chiffrement (702.99a) : « its controller may cast a copy of the encoded card without paying its mana cost » (les cartes chiffrées sur la source, une copie à la fois, au choix). */
  | { type: "castCopyEncoded" }
  /** Improvisation Capstone (paradigme) : « you may cast a copy of that card without paying its mana cost » (la carte exilée de l'événement). */
  | { type: "castCopyEventCard" }
  /**
   * Mysterious Stranger : « for each graveyard …, exile target instant or sorcery card from that graveyard. If two or more cards are exiled
   * this way, choose one of them at random and copy it. You may cast the copy without paying its mana cost. » (cibles à partir de `first`).
   */
  | { type: "exileGraveyardTargetsCopyRandom"; first: number; min: number }
  /** Hurkyl : « reveal the top five cards of your library. For each card type among noncreature spells you've cast this turn, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order. » */
  | { type: "revealPerType"; count: number; /** Atraxa, Grand Unifier : « For each card type » (les huit types de carte, 205.2a), pas seulement ceux des sorts non-créatures lancés. */ allTypes?: boolean }
  /** Power Pack : « exile target … card from your graveyard chosen at random ». */
  | { type: "exileGraveyardCard"; target: number; /** Hour of Eternity : « Exile X target creature cards from your graveyard » : toutes les cibles à partir de `target` (spécification `anyNumber`). */ all?: boolean }
  /** King Narfi's Betrayal : « you may exile a creature or planeswalker card from each graveyard » (choix à la résolution, au plus une par cimetière, liée à la source). */
  | { type: "exileFromEachGraveyardChoose"; types: string[]; /** Esper Valigarmanda : sans « you may » : une carte de chaque cimetière qui en a. */ toutes?: true }
  /** Shadow Kin : « You may exile a creature card from among the cards milled this way. If you do, this creature becomes a copy of that card, except it has this ability. » (choix à la résolution parmi les cartes meulées par l'effet d'avant ; la copie n'a lieu que si la carte est exilée). */
  | { type: "exileMilledBecomeCopy"; types: string[]; except?: CopyExcept }
  /** King Narfi's Betrayal : « Until end of turn, you may cast spells from among cards exiled with this Saga » (607.2a). */
  | { type: "castExiledWithThisTurn"; anyColor?: boolean }
  /** Lightning Helix-like : « If that creature would die this turn, exile it instead. » (remplacement 614, la cible de l'effet précédent). */
  | { type: "exileIfDies"; target: number; /** « a creature dealt damage this way » : seulement si cette cible a reçu des blessures de l'objet. */ ifDealt?: boolean }
  /** 614.1a jusqu'à la fin du tour : « If a source you control would deal damage this turn, it deals double that damage instead » (Insult, Goblin Goliath, The Flame of Keld III). */
  /** `byEvent` + `once` : Impulsive Maneuvers, « the next time that creature would deal combat damage this turn, it deals double that damage instead » (615.8 / 614.1a, une seule fois). */
  | { type: "damageModifyTurn"; mod: DamageModify; /** Overblaze : seulement les blessures de ce permanent ciblé. */ target?: number; /** Lightning, Army of One : seulement vers le joueur de l'événement et ses permanents. */ versEvent?: true; byEvent?: boolean; once?: boolean }
  /** Power Pack : « At the beginning of your next upkeep, you may cast that card without paying its mana cost » (la carte exilée par l'effet précédent) ; `exileInstead` : « If that spell would be put into your graveyard, exile it instead ». */
  | { type: "delayedCastExiled"; target: number; exileInstead?: boolean }
  /**
   * Capacité déclenchée retardée jusqu'à la fin du tour (603.7c) : « When that creature dies this turn, create a 1/1 … » (Blessed Defiance :
   * `target` = la créature ciblée, une seule fois), « Whenever a creature dies this turn, you gain 1 life » (Death Frenzy : à chaque fois).
   * `text` : la capacité lue comme une capacité déclenchée (« Whenever a creature dies, … »).
   */
  /** Reincarnation : le contrôleur de la capacité choisit une carte de ces types dans le cimetière du propriétaire de l'objet de l'événement ; elle revient sous le contrôle de ce propriétaire. */
  | { type: "reanimerDuProprietaire"; types: string[] }
  | { type: "delayedTrigger"; /** « a creature dealt damage this way », « that fought this way » : les objets touchés plus tôt dans la même résolution. */ objets?: "blesses" | "battus"; text: string; target?: number; /** Tamiyo, Field Researcher : « whenever either of those creatures deals combat damage » : plusieurs cibles, la capacité ne vaut que pour celles qui sont encore légales. */ targets?: number[]; /** Kang Dynasty : toutes les cibles à partir de cet indice (une par adversaire). */ targetsFrom?: number; /** Durée : `duration` (« forever » : Earthbend 701.66a, tant qu'elle ne s'est pas déclenchée ; « untilYourNextTurn » : « Until your next turn, whenever … », 603.7c). */ once: boolean; /** Nuka-Nuke Launcher : la capacité dure jusqu'à la fin du prochain tour de ce joueur (« defending player's next turn ») ; seuls ses événements comptent. */ untilTurnOf?: "defending"; /** Great Train Heist : « deals combat damage to that player this turn » : seulement les événements qui touchent ce joueur ciblé (indice de la cible). */ targetPlayer?: number }
  /**
   * Malcolm, Alluring Scoundrel : « you may cast the discarded card without paying its mana cost » (`from: "discarded"` : la carte défaussée par l'effet précédent, restée au cimetière) ;
   * Rona, Herald of Invasion : « If it's a land card, you may put it onto the battlefield under your control. Otherwise, you may cast it without paying its mana cost. » (`from: "exiled"`, `landToBattlefield` : la carte exilée par l'effet précédent).
   */
  | { type: "castLastFree"; from: "discarded" | "exiled"; landToBattlefield?: boolean }
  /** Rona : « that source's controller exiles a card from their hand at random » (`who` : ce joueur) ; la carte exilée devient « it » pour la phrase suivante. */
  | { type: "exileHandRandom"; who: Who }
  /** Worldfire, Decree of Annihilation : « Exile all cards from all hands » (la main entière de chaque joueur désigné). */
  | { type: "exileHandAll"; who: Who }
  /** Power Pack : le corps de la capacité retardée : « you may cast that card without paying its mana cost » (la carte de l'événement, restée en exil). */
  | { type: "castEventCardFree"; exileInstead?: boolean }
  /** Ensnared by the Mara : « then you may cast that card without paying its mana cost » (la carte exilée par l'effet précédent, pendant la résolution, 608.2g). */
  | {
      /**
       * The Seventh Doctor : « choose a card in your hand. Defending player guesses whether that card's mana value is greater than the number
       * of artifacts you control. If they guessed wrong, you may cast it without paying its mana cost. If you don't cast a spell this way, … »
       */
      type: "guessHandCard";
      count: PermanentFilter;
      ifNotCast: Effect[];
    }
  | {
      type: "castThatExiledFree";
      /** Amped Raptor : « by paying an amount of {E} equal to its mana value rather than paying its mana cost ». */ energyForMv?: boolean;
      /** Bismuth Mindrender : « by paying life equal to the spell's mana value rather than paying its mana cost » (118.9, `castPermission.lifeForMv`). */ lifeForMv?: boolean;
      /** Chandra, Torch of Defiance : « You may cast that card » (pendant la résolution, 608.2g, en payant ses coûts). */
      paying?: boolean;
      /** « If you don't, Chandra deals 2 damage to each opponent » : effets appliqués si le joueur renonce à lancer la carte (ou ne peut pas). */
      ifNotCast?: Effect[];
    }
  /** Human Torch : « until end of turn, whenever he deals combat damage to an opponent, … » : la capacité est donnée à la source jusqu'à la fin du tour. */
  | { type: "grantTriggerSelf"; text: string; /** Summon: Primal Odin : « This creature gains "Whenever …" » sans durée : `duration: "forever"` (611.2a). */ }
  /** « Until end of turn, whenever a player taps a Swamp for mana, that player adds an additional {B}. » */
  | { type: "manaBonus"; subtype: string; mana: string }
  /** Une carte d'un cimetière va sur le champ de bataille (sous le contrôle du lanceur) ou dans la main de son propriétaire. */
  /** `finality` : avec un marqueur de finalité (s'il devait aller au cimetière, il est exilé à la place). */
  /** `libraryBottom` : Bow of Nylea, « on the bottom of your library in any order » (dans l'ordre des cibles choisies). */
  | { type: "fromGraveyard"; target: number; to: "battlefield" | "hand" | "libraryTop" | "libraryBottom"; /** Meren : sur le champ de bataille si sa valeur de mana ne dépasse pas cette quantité à la résolution, sinon dans la main. */ siValeurMax?: Amount; /** The Master, Transcendent : « It's a green Mutant with base power and toughness 3/3. (It loses its other colors and creature types.) » : couleurs (couche 5), types de créature (couche 4) et F/E de base (7b) du permanent arrivé, sans fin. */ becomes?: { colors?: string[]; creatureTypes?: string[]; power?: number; toughness?: number; /** Liliana, Death's Majesty : « That creature is a black Zombie in addition to its other colors and types » : couleurs et types de créature ajoutés, pas remplacés. */ inAddition?: boolean }; /** « …to the battlefield tapped » (Grave Betrayal…). */ tapped?: boolean; /** Winter Soldier : « If a Hero enters this way, it enters with an additional +1/+1 counter ». */ extraCounter?: { subtype: string; kind: string }; finality?: boolean; haste?: boolean; exileIfLeaves?: boolean; /** Yore-Tiller Nephilim : « tapped and attacking ». */ attacking?: boolean; /** Evil Reawakened : « with two additional +1/+1 counters on it ». */ counters?: { kind: string; n: number }; /** « under your control » (carte d'un autre cimetière) ; sinon la carte arrive sous le contrôle de son propriétaire (110.2). */ yourControl?: boolean; /** Emeria Shepherd : « If that land is a Plains, you may return that … card to the battlefield instead » (sous-type du permanent de l'événement). */ battlefieldIfEvent?: string; /** The Darkness Crystal : la carte ciblée est en exil (liée à la source), pas au cimetière. */ fromExile?: boolean; /** `source` : Magnetic Snuffler, « attached to ~ » ; `sourceToIt` : Pre-War Formalwear, « and attach ~ to it ». */ attach?: "source" | "sourceToIt" }
  /** Replenish, Rise of the Dark Realms : « Return all enchantment cards from your graveyard to the battlefield » / « Put all creature cards from all graveyards onto the battlefield under your control » (aucun choix, aucune cible). */
  /** `exile` + `player` : Crypt Incursion, « Exile all creature cards from target player's graveyard » (n° de la cible joueur ; cartes notées « exiled this way »). */
  | { type: "graveyardAll"; filter: GraveyardFilter; /** Moratorium Stone : aussi les permanents qui portent ce nom. */ permanentsAussi?: true; /** Patriarch's Bidding : « of a type chosen this way » (`chosenTypes`). */ typesChoisis?: true; to: "battlefield" | "hand" | "exile"; player?: number; tapped?: boolean; yourControl?: boolean; /** Hourglass of the Lost : « with mana value X » (le X payé). */ manaValueX?: boolean }
  /** « Search your library for a land card, put it into your hand » : le lanceur choisit dans la fenêtre de choix. */
  /**
   * `types` : au moins un de ces types ou sous-types (« Forest or Island ») ; `basic` : terrain de base ;
   * `count` : « up to two » ; `split` : Cultivate (la première carte sur le champ de bataille engagée, les autres en main).
   * `legendary` : carte légendaire ; `mv` : valeur de mana bornée (« with mana value less than ~'s power », « 3 or less »).
   */
  /**
   * `to` : où va la carte trouvée. `libraryTop` : Vampiric Tutor, « then shuffle and put that card on top » (le mélange est compris) ;
   * `graveyard` : Entomb ; `exile` : Beseech the Mirror / Praetor's Grasp (face cachée : seul le lanceur la voit, `exiledThisWay`).
   * `libraryOf` : la bibliothèque d'un joueur ciblé (Praetor's Grasp : « Search target opponent's library »).
   * `colors` : « green creature card » (Natural Order, Green Sun's Zenith) ; `alsoGraveyard` : Finale of Devastation,
   * « Search your library and/or graveyard » (la carte peut aussi venir du cimetière du lanceur).
   */
  | { type: "search"; /** Yavimaya Dryad : « … under target player's control » : la cible qui contrôlera la carte mise sur le champ de bataille. */ pour?: number; /** Invasion of Ikoria : « a non-Human creature card » : la carte n'a pas ce type de créature (changelin compris, 702.73a). */ notSubtype?: string; /** Dina's Guidance : « put it into your hand or graveyard » : la zone est choisie une fois la carte trouvée. */ orGraveyard?: boolean; /** Moonsilver Key : « an artifact card with a mana ability » (au moins une capacité de mana). */ manaAbility?: boolean; /** Urza's Saga : « with mana cost {0} or {1} » (coût de mana imprimé exact). */ manaCosts?: string[]; /** Moonsilver Key : « … or a basic land card » (en plus des cartes qui conviennent). */ orBasicLand?: boolean; /** Scapeshift : « up to that many land cards » (autant que de permanents sacrifiés par l'effet précédent ; choix un à un à la résolution). */ thatMany?: boolean; /** « You may search … » / « Its controller may search … » : le joueur peut refuser de chercher, et alors ne mélange pas (701.23). */ may?: boolean; /** Sunforger : « … and cast that card without paying its mana cost » : la carte trouvée reste dans la bibliothèque, lancée gratuitement pendant la résolution (608.2g). */ castFree?: boolean; /** Imperial Recruiter : « a creature card with power 2 or less » (force ou endurance imprimée de la carte dans la bibliothèque). */ stat?: { stat: "power" | "toughness"; cmp: "le" | "ge"; n: number }; /** Nahiri, the Harbinger : « It gains haste. » (la carte mise sur le champ de bataille). */ haste?: boolean; types: string[]; to: "hand" | "battlefield" | "libraryTop" | "graveyard" | "exile"; libraryOf?: number; /** Extract : « exile it » (face visible, sans « face down »). */ faceUp?: boolean; /** Bribery : « put that card onto the battlefield under your control » (carte d'une bibliothèque adverse). */ yourControl?: boolean; reveal: boolean; who?: Who; tapped?: boolean; basic?: boolean; count?: number; countAmount?: Amount; split?: boolean; sameLandType?: boolean; legendary?: boolean; /** Woodland Bellower : « a nonlegendary green creature card » (aucune carte légendaire). */ nonlegendary?: boolean; /** Shared Summons : « up to two creature cards with different names » (les cartes choisies ont toutes un nom différent). */ differentNames?: boolean; /** Into the North : « a snow land card » (supertype neige). */ snow?: boolean; mv?: BorneMv; untapIfLands?: number; colors?: string[]; /** Eye of Ugin, Conduit of Ruin : « a colorless creature card » (carte sans couleur). */ colorless?: boolean; alsoGraveyard?: boolean; /** Ashiok's Forerunner : « a card named X » (ou « X or Y »). */ names?: string[]; /** Circuitous Route : « basic land cards and/or Gate cards » (types acceptés en plus, sans « de base »). */ orTypes?: string[]; /** The World Tree : « any number of God cards ». */ anyNumber?: boolean; /** Archdruid's Charm : « Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand. » (un terrain trouvé arrive engagé). */ landToBattlefieldTapped?: boolean; /** The Five Doctors : « If ~ was kicked, put those cards onto the battlefield instead of putting them into your hand. » */ kickedTo?: "battlefield" }
  /**
   * Jace, Architect of Thought : « For each player, search that player's library for a nonland card and exile it, then that player shuffles. »
   * Le contrôleur cherche dans chaque bibliothèque (une carte au plus, 701.19b), dans l'ordre du tour. `castFree` : « You may cast those cards
   * without paying their mana costs » (pendant la résolution, 608.2g, une carte à la fois).
   */
  /** Gideon Jura : « During target opponent's next turn, creatures that player controls attack ~ if able. » */
  /** Ravener : « target creature attacks target opponent this turn if able » (`creature` / `player` : numéros des cibles). */
  | { type: "forceAttackPlayer"; creature: number; /** `event` : « that player » (Silver Surfer), avec `duration`. */ player: number | "event" }
  /** The Brothers' War : « Until your next turn, each creature they control attacks the other chosen player each combat if able » (`players` : les deux cibles). */
  | { type: "attaquesCroisees"; players: [number, number] }
  | { type: "forceAttackSelf"; target: number; /** Gideon, Battle-Forged : « Up to one target creature an opponent controls attacks ~ during its controller's next turn if able » (la cible est la créature). */ creature?: boolean }
  /** The Chain Veil : « For each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none … had been activated » (606.3). */
  | { type: "extraLoyaltyEach" }
  | { type: "searchEachExile"; types: string[]; castFree?: boolean }
  /** Field of Ruin : « Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles. » (chacun choisit dans sa bibliothèque). */
  | { type: "searchEachBasic"; tapped?: boolean }
  /** `ifLibrarySearched` : Finale of Devastation, « If you search your library this way, shuffle » (pas de mélange si la carte vient du cimetière). */
  | { type: "shuffle"; who?: Who; ifLibrarySearched?: boolean }
  /** Seers (Ghitu Chronicler…) : « Reveal any number of red cards in your hand. » : le lanceur choisit autant de cartes de sa main que le filtre permet, elles sont révélées ; leur nombre se lit « cards revealed this way » (`revealedCount`). */
  | { type: "revealHandChoose"; filter: PermanentFilter }
  /** « Target opponent reveals their hand. » */
  | { type: "revealHand"; who: Who; /** « Look at target opponent's hand » (Telepathic Spies) : seul le lanceur voit la main (pas une révélation, 701.20 ne s'applique pas). */ look?: true }
  /**
   * Valki, God of Lies : « For each opponent, exile a creature card they revealed this way until ~ leaves the battlefield. » (après `revealHand` ;
   * le contrôleur choisit une carte par adversaire, liée à la source, qui retourne dans la main quand la source part, 610.3).
   */
  | { type: "exileRevealedEach"; types: string[] }
  /** « You choose a creature or planeswalker card from it. That player discards that card. » */
  /** `filter` : « You choose a noncreature, nonland card from it » (Duress), « a nonland card from it with mana value 3 or less » (Inquisition of Kozilek). */
  | { type: "chooseDiscard"; who: Who; types: string[]; /** Painful Memories, Perish the Thought, Lost Hours : la carte va sur la bibliothèque de son propriétaire, y est mélangée, ou y va à ce rang depuis le dessus ; pas défaussée. */ vers?: "top" | "melange" | number; filter?: PermanentFilter; /** Night Terrors, Intimidation Tactics, Cruelclaw's Heist : « … Exile that card » : exilée, pas défaussée (701.9a). */ exile?: boolean; /** Brain Maggot, Kitesail Freebooter : « Exile that card until ~ leaves the battlefield » (610.3 : la carte retourne dans la main quand la source part). */ untilLeaves?: boolean; /** Cracked Skull, Severance Priest : « You may choose a nonland card from it » (le lanceur peut ne rien choisir). */ optional?: boolean; /** Memory Leak : « … from that player's graveyard or hand » (`same`, même filtre) ; Agonizing Remorse : « a nonland card from it or a card from their graveyard » (`any` : n'importe quelle carte du cimetière) ; exil seulement. */ orGraveyard?: "same" | "any" }
  | { type: "discardHand"; who: Who }
  /** Dark Deal : « Each player discards all the cards in their hand, then draws that many cards minus one » : chacun défausse, puis chacun pioche autant moins `minus`. */
  /** `optional` : Forgotten Creation, « You may discard all the cards in your hand. If you do, draw that many cards » (le joueur peut refuser). */
  | { type: "discardHandDraw"; who: Who; minus: number; /** Sail into the West : « … and draw seven cards » (nombre fixe). */ pioche?: number; optional?: boolean; /** Your Plans Mean Nothing : le contrôleur, s'il a défaussé une carte, en pioche autant après les autres joueurs. */ selfDraw?: number }
  /**
   * Ad Nauseam : « Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.
   * You may repeat this process any number of times. » Se joue pendant la résolution, avec une question « répéter ? » à chaque tour.
   */
  | { type: "revealTopLoseLifeRepeat" }
  /** Augury Adept : « Reveal the top card of your library and put that card into your hand. » (la carte révélée sert ensuite de « its mana value », `revealedDrawnMv`). */
  | { type: "revealTopToHand"; /** A Premonition of Your Demise : « reveal the top two cards … put them into your hand » (une seule carte par défaut). */ count?: number }
  /** Dark Confidant : « Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. » (une seule fois). */
  | { type: "revealTopToHandLoseLife" }
  /** Nicol Bolas, the Arisen : « Exile all but the bottom card of target player's library. » */
  | { type: "exileAllButBottom"; target: number }
  /** B'Elanna Torres, Scrapper : « you may reveal the top card of your library. If an artifact card is revealed this way, draw a card. If you don't draw a card this way, put two +1/+1 counters on ~. » */
  | { type: "revealTopDrawOrCounters"; types: string[]; counters: number }
  /** Nissa, Sage Animist : « Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put it into your hand. » */
  /**
   * `libraryBottom` : Lurking Predators, « Otherwise, you may put that card on the bottom of your library » ; `draw` : Thrasios, « Otherwise, draw a card » ;
   * `mayMatch` : « you may put it onto the battlefield » (refusée : `stay`, elle reste dessus, Aid from the Cowl ; `otherwise`, elle suit l'autre branche, Matter Reshaper) ;
   * `mayOtherwise` : « Otherwise, you may put … » (refusée : elle reste dessus) ; `maxMv` : « a permanent card with mana value 3 or less ».
   */
  /** Eladamri, Korvecdal : « Reveal a card from your hand or the top card of your library. If you reveal a creature card this way, put it onto the battlefield. » (`from` : où le joueur peut révéler ; une carte d'un autre type révélée reste où elle est). */
  | { type: "revealCardPut"; from: ("hand" | "library")[]; types: string[]; tapped?: boolean }
  | { type: "revealTopSort"; types: string[]; match: "battlefield" | "hand" | "graveyard"; otherwise: "battlefield" | "hand" | "graveyard" | "libraryTop" | "libraryBottom" | "draw"; mayMatch?: "stay" | "otherwise"; mayOtherwise?: true; maxMv?: number; /** Isolated Watchtower : « a basic land card » (supertype de base). */ basic?: true; /** « …onto the battlefield tapped ». */ tapped?: true; /** « you may reveal the top card » : le joueur choisit de révéler ou non. */ mayReveal?: true }
  /**
   * Torment of Hailfire : « Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland
   * permanent of their choice or discards a card. » Chaque adversaire choisit à chaque tour (perdre les PV, sacrifier ou défausser).
   */
  | { type: "lifeUnlessSacrificeOrDiscard"; life: number; repeatX: boolean; /** Rottenmouth Viper : « for each blight counter on it » : un passage par marqueur de ce genre sur la source. */ repeatCounters?: string; /** Starseer Mentor : « target opponent loses 3 life unless they … » (numéro de la cible joueur) ; sinon chaque adversaire. */ target?: number; /** Tomb Blade : « that player » (le joueur de l'événement). */ event?: true; /** Tomb Blade : la perte, un décompte chez le joueur qui choisit (`life` est alors ignoré). */ lifeCount?: CountSpec; /** Tomb Blade : « unless they sacrifice a creature » : ce qui peut être sacrifié, sans défausse possible. */ sacrifice?: PermanentFilter; /** Polygraph Orb : « unless they discard a card or sacrifice a creature » : `sacrifice`, ou une carte de sa main. */ orDiscard?: true; /** Veils of Fear : « unless they discard a card » : rien à sacrifier, seulement une carte à défausser. */ discardOnly?: true; /** « Each player loses … » : tous les joueurs, lanceur compris, dans l'ordre APNAP. */ each?: true }
  /** « Sacrifice ~. » */
  | { type: "sacrificeSelf"; thenDamage?: number }
  /** « Destroy this enchantment. » (Aether Storm, Volrath's Dungeon, Lethal Vapors) : la source de la capacité, s'il en reste sur le champ de bataille. */
  | { type: "destroySelf"; noRegen?: boolean }
  /** Archenemy (701.33) : « abandon this scheme » : la machination « Ongoing » source retourne face cachée sous la pioche de machinations (Mine Is the Only Truth). */
  | { type: "abandonScheme"; /** « at end of combat » (Nature Shields Its Own) : capacité retardée (603.7). */ atEndOfCombat?: boolean }
  /** Siège vaincu (310.12b) : il est exilé, puis son contrôleur peut le lancer transformé sans payer son coût. */
  | { type: "siegeDefeated" };
