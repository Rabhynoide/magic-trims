/**
 * Capacités déclenchées des permanents (« When… », « Whenever… », « At the
 * beginning of… »), lues dans le texte Oracle.
 *
 * Le moteur note les événements de la partie (une carte arrive ou meurt, un
 * joueur pioche, gagne ou perd des PV, une étape commence, un terrain est
 * joué). Après chaque action, les capacités qui se déclenchent vont sur la
 * pile, dans l'ordre du tour à partir du joueur actif. Une capacité dont le
 * moteur ne comprend pas tout l'effet ne se déclenche pas : elle reste à
 * gérer à la main (et la carte porte sa pastille).
 */
import { rewriteLine, rewriteLineForced } from "./effects-synonyms.js";
import { installTriggerTextCheck } from "./effects-trigger.js";
import { parseActivatedLine, type ActivatedAbility } from "./activated.js";
import { manaOptionsDetailed } from "./mana.js";
import { KEYWORD_HELP, parsePermanentFilterText, parseSpellEffects, selfToTilde, type Effect, type PermanentFilter, type SpellEffects } from "./effects.js";
import { joinModes, keywordList, keywordReminderLines, NUMBER_WORDS, stripAbilityWord } from "./text.js";
import { squadCost, goadersOf, handGrantedAbilities, cardTypeLine, hasCreatureType, sharesCreatureType, isCreatureSubtype, isModified, parseStaticLine, parseStaticPair, parseStaticCondition, staticConditionHolds, typeLineHasCreatureType, type StaticAbility, type StaticCondition } from "./statics.js";
import { creatureStats, hasKeyword } from "./combat.js";
import { basePT, characteristics, characteristicsBeforePT, layeredAbilityLines } from "./layers.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import type { TurnStep } from "./turn.js";
import { matchesPermanent } from "./effects-match.js";
import { duringHolds, parseConditionPieces, piecesMatch, splitDuring, type ConditionPieces } from "./trigger-pieces.js";
import type { CardData, CardInstance, CardInstanceId, CastRecord, GameState, LastKnown, PlayerId, StackAbility, Zone } from "./types.js";

export type TriggerEvent =
  /** `cast` : le permanent arrive depuis la pile (il a été lancé). */
  | { type: "enters"; cardId: CardInstanceId; controllerId: PlayerId; creature: boolean; cast?: boolean; land?: boolean; /** 107.3m : le X choisi pour le sort devenu ce permanent. */ x?: number }
  /** `granted` : capacités données à la créature jusqu'à la fin du tour (Malakir Rebirth). */
  /** `damagedBy` : les sources qui avaient blessé cette créature ce tour-ci (Rot Wolf). */
  | { type: "dies"; cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number; isToken: boolean; granted?: string[]; damagedBy?: CardInstanceId[]; /** Marqueurs qu'elle avait en partant (dernière information connue, 603.10a). */ counters?: Record<string, number>; /** Force et endurance en partant (dernière information connue). */ stats?: { power: number; toughness: number }; /** Sous-types en partant (dernière information connue : Otherworldly Escort « if it's not a Spirit »). */ subtypes?: string[] }
  /** `nth` : combientième carte piochée par ce joueur ce tour-ci. */
  /** `drawStepNth` : combientième carte piochée pendant l'étape de pioche (absent hors de cette étape). */
  | { type: "draw"; playerId: PlayerId; nth?: number; drawStepNth?: number }
  /** `nth` : combientième gain (ou perte) de vie de ce joueur ce tour-ci (« for the first time each turn »). */
  | { type: "lifeGain"; playerId: PlayerId; amount: number; nth?: number }
  | { type: "lifeLoss"; playerId: PlayerId; amount: number; nth?: number }
  /** Un permanent devient monstrueux (701.37b). */
  | { type: "monstrous"; cardId: CardInstanceId }
  /** Une carte est défaussée de la main de `playerId` (701.9) : Liliana's Caress, Necropotence. `cardId` : la carte, maintenant au cimetière. */
  | { type: "discarded"; playerId: PlayerId; cardId: CardInstanceId }
  /** Recyclage (702.29) : `playerId` a recyclé `cardId` (déjà au cimetière) ; `x` : le X payé dans le coût de recyclage (Shark Typhoon). */
  | { type: "cycled"; playerId: PlayerId; cardId: CardInstanceId; x: number }
  /** Une capacité activée (pas de mana) est mise sur la pile : `cardId` = la capacité sur la pile, `sourceId` = sa source (Rings of Brighthearth). */
  | { type: "activated"; playerId: PlayerId; cardId: CardInstanceId; sourceId: CardInstanceId; typeLine: string; /** Capacité de loyauté (606.3) : Jaya's Phoenix, Repeated Reverberation. */ loyalty?: boolean; /** Le coût d'activation contient {X} (Unbound Flourishing). */ hasX?: boolean }
  /** `playerId` a surveillé (701.25 ; pas pour « surveil 0 », 701.25c) ; `nth` : combientième surveillance de ce joueur ce tour-ci. */
  | { type: "surveilled"; playerId: PlayerId; nth: number }
  /** `playerId` a enquêté (701.16) : une fois par jeton Indice créé ainsi. */
  | { type: "investigated"; playerId: PlayerId }
  /** Affrontement terminé (Sylvan Echoes : « whenever you clash and win »). */
  | { type: "clashed"; playerId: PlayerId; won: boolean }
  /** Dés lancés (706) : « whenever you roll one or more dice » ; aussi le dé planaire (706.7). Un seul événement par instruction de lancer. */
  | { type: "diceRolled"; playerId: PlayerId; /** Résultat du dé (706.2), pour « whenever you roll a 4 or higher ». */ amount?: number }
  /** L'Anneau tente un joueur (701.54) ; `bearer` : la créature choisie comme porteur, s'il y en a une. */
  | { type: "ringTempted"; playerId: PlayerId; bearer?: CardInstanceId }
  /** Le marqueur d'aventure entre dans une salle de donjon (309.4c) : `cardId` est le donjon dans la zone de commandement. */
  | { type: "roomEntered"; playerId: PlayerId; cardId: CardInstanceId; room: string }
  /** Un joueur a terminé un donjon (309.7). */
  | { type: "dungeonCompleted"; playerId: PlayerId; name: string }
  /** Un joueur prend l'initiative (725.2). */
  | { type: "tookInitiative"; playerId: PlayerId }
  /** Des créatures de `playerId` blessent au combat `holderId`, qui a l'initiative (725.2) : l'initiative change de main par une capacité déclenchée. */
  /** La vitesse de `playerId` (joueur actif) peut augmenter (702.179) : un adversaire a perdu des PV pendant son tour. */
  | { type: "speedTrigger"; playerId: PlayerId }
  | { type: "initiativeHit"; playerId: PlayerId; holderId: PlayerId }
  /** Une créature a connivé (701.50). */
  | { type: "connived"; cardId: CardInstanceId; controllerId: PlayerId }
  /** `playerId` a découvert (701.57). */
  | { type: "discovered"; playerId: PlayerId }
  /** Une créature a exploré (701.44) ; `land` : la carte révélée était un terrain. */
  | { type: "explored"; cardId: CardInstanceId; controllerId: PlayerId; land: boolean }
  /** `playerId` a manifesté la terreur (701.62) ; `cardId` : la carte mise dans son cimetière de cette façon (Paranormal Analyst). */
  | { type: "manifestedDread"; playerId: PlayerId; cardId?: CardInstanceId }
  /** Une carte (pas un jeton) est mise dans le cimetière de `playerId` (son propriétaire), de n'importe où : Bloodchief Ascension. */
  | { type: "toGraveyard"; playerId: PlayerId; cardId: CardInstanceId }
  /** Le joueur paie le coût d'un sort : le mana dépensé ce tour pour lancer des sorts passe de `before` à `after` (dépenser N, 700.14). */
  | { type: "manaSpentCasting"; playerId: PlayerId; before: number; after: number }
  /** Une carte quitte le cimetière de son propriétaire `playerId` (603.10a : ses types sont ceux qu'elle avait au cimetière). */
  | { type: "leftGraveyard"; playerId: PlayerId; cardId: CardInstanceId; typeLine: string }
  /** Des blessures sont infligées à un joueur (toute source, combat compris) : Sower of Discord. */
  | { type: "playerDamaged"; playerId: PlayerId; amount: number }
  /** Selfless Squire : des blessures qui auraient été infligées à ce joueur ont été prévenues (615). */
  | { type: "damagePrevented"; playerId: PlayerId; amount: number }
  | { type: "step"; step: TurnStep; playerId: PlayerId }
  | { type: "landPlayed"; playerId: PlayerId; cardId?: CardInstanceId }
  /** Grafted Exoskeleton : un Équipement (ou une Aura) se détache du permanent `hostId` ; `dataId`, `faceIndex` : pour regarder en arrière s'il a quitté le champ de bataille (603.10a). */
  | { type: "unattached"; cardId: CardInstanceId; hostId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number }
  /** `spell` : ce qu'on sait du sort (couleurs, valeur de mana, d'où il est lancé). */
  /** `copied` : la copie d'un sort (707.10) n'est pas lancée : seuls « cast or copy » (Magecraft) la voient. */
  | { type: "cast"; playerId: PlayerId; cardId: CardInstanceId; typeLine: string; spell?: CastRecord; copied?: boolean }
  | { type: "attacks"; cardId: CardInstanceId }
  /** Les attaquants sont déclarés (« whenever you attack », « an opponent attacks you with two or more creatures ») : `attackers` → joueur attaqué. */
  | { type: "attackDeclared"; playerId: PlayerId; attackers: Record<CardInstanceId, PlayerId> }
  /** 508.3e « Whenever you attack a player » : une fois par joueur attaqué (pas un planeswalker ni une bataille) ; `playerId` = le joueur attaqué. */
  | { type: "playerAttacked"; playerId: PlayerId; attackerId: PlayerId }
  /** Un remplacement de mise au cimetière de ce permanent a exilé une carte (Valentin). */
  | { type: "replacedExile"; sourceId: CardInstanceId; cardId: CardInstanceId }
  /** Un joueur perd la partie (104.3). */
  | { type: "playerLost"; playerId: PlayerId }
  /** Salles (709.5h-i) : une porte déverrouillée ; `full` : la Salle a maintenant ses deux portes déverrouillées. */
  | { type: "doorUnlocked"; playerId: PlayerId; cardId: CardInstanceId; door: 0 | 1; full: boolean }
  /** Les bloqueurs de `defender` sont déclarés et des créatures de `playerId` qui l'attaquent ne sont pas bloquées. */
  | { type: "unblocked"; playerId: PlayerId; defender: PlayerId; cardIds: CardInstanceId[] }
  | { type: "blocks"; cardId: CardInstanceId }
  /** Une créature attaquante devient bloquée (509.1h) : « Whenever ~ becomes blocked ». */
  | { type: "blocked"; cardId: CardInstanceId }
  /** Une créature est déclarée bloqueur de `cardId` : « becomes blocked by a creature » (509.3d), une fois par bloqueur. */
  | { type: "blockedBy"; cardId: CardInstanceId; blockerId: CardInstanceId }
  | { type: "exploits"; cardId: CardInstanceId }
  /** Un permanent est sacrifié (Ashling). */
  | { type: "sacrificed"; cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number; isToken: boolean; typeLine: string }
  /** Un permanent change de contrôleur. */
  | { type: "controlChanged"; cardId: CardInstanceId; controllerId: PlayerId; /** Le contrôleur d'avant (« When you lose control of ~ »). */ previousControllerId?: PlayerId }
  /** Un permanent devient la cible d'un sort ou d'une capacité (`spellId`) contrôlé par `playerId` (garde). */
  | { type: "targeted"; cardId: CardInstanceId; playerId: PlayerId; spellId: CardInstanceId }
  /** Un permanent engagé se dégage. */
  | { type: "untapped"; cardId: CardInstanceId; /** Dégagé pendant l'étape de dégagement (502.3) : The Ninth Doctor. */ untapStep?: boolean }
  /** Un permanent est retourné face visible (702.37e) : Deathmist Raptor. */
  | { type: "turnedFaceUp"; cardId: CardInstanceId; controllerId: PlayerId }
  /** Le dernier marqueur de temps d'une carte suspendue est retiré (702.62a). */
  | { type: "lastTimeCounter"; cardId: CardInstanceId }
  /** Des marqueurs sont retirés d'un permanent ou d'une carte en exil (Regenerations Restored, Dinosaurs on a Spaceship). */
  | { type: "countersRemoved"; cardId: CardInstanceId; kind: string; amount: number; zone: "battlefield" | "exile" }
  /** Un permanent passe hors phase (directement ou indirectement, 702.26). */
  | { type: "phasedOut"; cardId: CardInstanceId }
  /** Une carte ou un jeton est mis en exil depuis une autre zone. */
  | { type: "putIntoExile"; cardId: CardInstanceId }
  /** Une créature est épuisée en attaquant (701.43). */
  | { type: "exerted"; cardId: CardInstanceId; playerId: PlayerId }
  /** Enrôlement (702.154a) : l'attaquant `cardId` a engagé une créature de force `amount` pour son coût d'enrôlement. */
  | { type: "enlisted"; cardId: CardInstanceId; amount: number }
  /** Une carte avec la folie est défaussée en exil (702.35a). */
  | { type: "madnessExiled"; cardId: CardInstanceId }
  /** Miracle (702.94a) : la première carte piochée du tour est révélée. */
  | { type: "miracleRevealed"; cardId: CardInstanceId }
  /** Un permanent se transforme (701.28) ; `dayNight` : le jour ou la nuit a changé (726). */
  | { type: "transformed"; cardId: CardInstanceId; controllerId: PlayerId }
  | { type: "dayNightChanged"; to: "day" | "night" }
  /** Mutation (702.140d) : un sort qui mute a fusionné avec ce permanent. */
  | { type: "mutated"; cardId: CardInstanceId; controllerId: PlayerId }
  /** Un permanent devient engagé (coût {T}, attaque, effet). */
  | { type: "tapped"; cardId: CardInstanceId; controllerId: PlayerId; /** Engagé pour une capacité de mana (Forbidden Orchard : « Whenever you tap ~ for mana »). */ forMana?: boolean }
  /** Un Véhicule est piloté (« Whenever this Vehicle becomes crewed »). */
  /** Une Classe monte au niveau `level` (« When this Class becomes level 2 »). */
  | { type: "classLevel"; cardId: CardInstanceId; level: number }
  | { type: "crewed"; cardId: CardInstanceId; crewIds: CardInstanceId[]; first: boolean }
  /** Un permanent subit des blessures (Body of Knowledge). */
  | { type: "damaged"; cardId: CardInstanceId; amount: number; /** La créature appariée avec le permanent blessé à ce moment-là (âme liée, Donna Noble). */ pairedWith?: CardInstanceId; /** Première fois ce tour (Hercules). */ first?: boolean; /** Blessures de combat (Wall of Essence : « is dealt combat damage »). */ combat?: boolean; /** Ce qu'était le permanent blessé, s'il meurt de ces blessures (la capacité se déclenche quand même, 603.2). */ was?: { controllerId: PlayerId; dataId: string; faceIndex: number } }
  /**
   * Une source inflige des blessures (120.2) : `cardId` = la source (le permanent, ou le sort), `controllerId` = son contrôleur ;
   * le destinataire est un joueur (`playerId`) ou un permanent (`targetId`). Une capacité « Whenever ~ deals damage » ne se déclenche
   * qu'une fois pour des blessures infligées en même temps (603.2c) : voir le regroupement dans `flushTriggers`.
   */
  | { type: "damageDealt"; cardId: CardInstanceId; controllerId: PlayerId; amount: number; combat: boolean; /** Blessures en surplus infligées à une créature (120.4a). */ excess?: number; playerId?: PlayerId; targetId?: CardInstanceId; /** La source si c'est un permanent (elle peut mourir de blessures simultanées : sa capacité se déclenche quand même, 603.2). */ was?: { dataId: string; faceIndex: number }; /** Les Auras et Équipements attachés à la source à ce moment-là (Armadillo Cloak : « enchanted creature deals damage », même si la créature meurt). */ attachments?: { cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number }[] }
  /** Des marqueurs sont mis sur un permanent (122.6) : `before` = le nombre de marqueurs de ce genre avant (Shang-Chi : « the tenth +1/+1 counter »). */
  | { type: "countersPut"; cardId: CardInstanceId; kind: string; amount: number; before: number; /** Première pose de marqueurs sur ce permanent ce tour (Danny Pink). */ first?: boolean; /** Le joueur dont l'effet a mis les marqueurs (Captain Marvel : « Whenever you put one or more counters on another creature »). */ by?: PlayerId }
  /** Une créature inflige des blessures de combat à un joueur. */
  | { type: "combatDamage"; cardId: CardInstanceId; controllerId: PlayerId; playerId: PlayerId; amount: number }
  /** Un permanent inflige des blessures hors combat à un joueur (Keen Sense : « deals damage to an opponent »). */
  | { type: "playerDamage"; cardId: CardInstanceId; controllerId: PlayerId; playerId: PlayerId; amount: number }
  /** Des marqueurs de savoir arrivent sur une saga : de `from` à `to`. */
  | { type: "lore"; cardId: CardInstanceId; from: number; to: number }
  /** Le dernier marqueur de défense d'un Siège a été retiré (310.12b). */
  | { type: "defeated"; cardId: CardInstanceId }
  /** Déclencheur d'état (603.8) : le contrôleur de la source a assez de points de vie (Transcendence). */
  | { type: "lifeState"; cardId: CardInstanceId }
  /** `auras` : les auras attachées au permanent quand il est parti (Kaya's Ghostform). */
  | {
      type: "leaves";
      cardId: CardInstanceId;
      controllerId: PlayerId;
      dataId: string;
      faceIndex: number;
      to: Zone;
      granted?: string[];
      /** Marqueurs qu'il avait en partant (dernière information connue) : « put its counters on target creature you control » (Hei Bai). */
      counters?: Record<string, number>;
      /** Mechtitan : la source qui a exilé des cartes avant de créer ce jeton. */
      exileLink?: CardInstanceId;
      auras?: { cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number }[];
      /** C'était une créature, avec ces force et endurance en partant (dernière information connue). */
      creature?: boolean;
      stats?: { power: number; toughness: number };
      /** 603.10a : les départs de même numéro sont simultanés (même effet, même passage de blessures de combat ou d'actions d'état). */
      batch?: number;
    };

/** Qui, par rapport au contrôleur de la capacité. */
type Whose = "you" | "opponent" | "any";

/** Pièces communes (`trigger-pieces.ts`) : filtre de l'objet, « another », moment (« during your turn »). */
export type TriggerCondition = TriggerConditionBase & ConditionPieces;

type TriggerConditionBase =
  /** Sower of Discord : « damage is dealt to one of the chosen players ». */
  | { on: "playerDamaged"; chosen: true }
  /** Selfless Squire : « Whenever damage that would be dealt to you is prevented » ; Darien : « Whenever you're dealt damage » (`dealt`). */
  | { on: "youPrevented" }
  /** Curse of Opulence : « Whenever enchanted player is attacked » (508.3e, une fois par combat). */
  | { on: "enchantedPlayerAttacked" }
  | { on: "youDealt" }
  /** `ifCast` : « When ~ enters, if it was cast, … » (Wedding Ring). */
  /**
   * `legendary`, `nontoken`, `token` : « another legendary permanent » (Yoshimaru), « a nontoken creature » (The Great Henge) ;
   * `types` : « an artifact enters », « an artifact creature » (tous ces types à la fois).
   */
  | {
      on: "enters";
      self: boolean;
      another: boolean;
      creature: boolean;
      whose: Whose;
      ifCast?: boolean;
      /** « one or more artifacts you control enter » : une fois par action, quel que soit le nombre d'arrivées. */
      batched?: boolean;
      land?: boolean;
      minPower?: number;
      subtype?: string;
      orSelf?: boolean;
      legendary?: boolean;
      nontoken?: boolean;
      token?: boolean;
      /** Threats Around Every Corner : « a face-down permanent you control enters » (708). */
      faceDown?: boolean;
      types?: string[];
      /** Nakia : « Whenever your commander enters » (un commandant dont vous êtes le propriétaire). */
      commander?: boolean;
      /** Hammer of Nazahn : « another Equipment you control enters ». */
      equipment?: boolean;
      /** Dread Presence : « a Swamp you control enters » (type de terrain, lu avec les couches : Urborg en donne à tout terrain). */
      landType?: string;
      /** Kindred Discovery : « a creature you control of the chosen type enters » (type choisi par la source en arrivant). */
      chosenType?: boolean;
      /** Era of Innovation : « an artifact or Artificer you control enters » : les `types` ou ce sous-type de créature. */
      orSubtype?: string;
    }
  /** `batched` : « one or more … die » se déclenche une fois par action, quel que soit le nombre de morts. */
  /** `damagedBySelf` : « a creature dealt damage by ~ this turn dies » (Rot Wolf). */
  | { on: "dies"; self: boolean; others: boolean; whose: Whose; batched?: boolean; subtype?: string; /** Skemfar Avenger : « Elf or Berserker » (l'un ou l'autre). */ subtypes?: string[]; legendary?: boolean; nontoken?: boolean; damagedBySelf?: boolean }
  /** `nth` : « draw your second card each turn ». */
  /** `controlsSameName` : « an opponent who controls an artifact named ~ » ; `theirTurn` : « during their turn ». */
  /** `legendary` : « play a legendary land » (Shanid). */
  /** `cardType` : « you discard a land card », « a noncreature, nonland card » (la carte défaussée a ces types, mots séparés par « , ») ; `notSelf` : « cycle or discard another card » (pas la source). */
  | { on: "draw" | "lifeGain" | "lifeLoss" | "landPlayed" | "discarded" | "toGraveyard"; whose: Whose; nth?: number; cardType?: string; notSelf?: boolean; controlsSameName?: boolean; theirTurn?: boolean; legendary?: boolean; /** Dennick : « one or more … cards are put into graveyards » (une fois par action). */ batched?: boolean; /** Orcish Bowmasters : « except the first one they draw in each of their draw steps ». */ exceptFirstInDrawStep?: boolean; /** Worldspine Wurm : « When ~ is put into a graveyard from anywhere » (la carte elle-même, capacité qui fonctionne depuis le cimetière). */ selfOnly?: boolean }
  /** Shark Typhoon : « When you cycle this card » (`self`), « Whenever you cycle a card ». */
  | { on: "cycled"; whose: Whose; self: boolean; /** « you cycle another card » (Drannith Healer). */ notSelf?: boolean }
  /** « When ~ becomes monstrous » (701.37b). */
  | { on: "monstrous" }
  /** Rings of Brighthearth : « Whenever you activate an ability » ; Kurkesh : « … an ability of an artifact » (`artifact`). */
  | { on: "activated"; whose: Whose; artifact?: boolean; /** « you activate a loyalty ability » (606.3). */ loyalty?: boolean; /** Leori : « an ability of a Jace planeswalker » (sous-type du planeswalker source). */ planeswalkerType?: string; /** Illusionist's Bracers : « an ability of equipped creature is activated ». */ attachedHost?: boolean; /** Unbound Flourishing : « an ability with {X} in its activation cost ». */ hasX?: boolean }
  /** Dimir Spybug : « Whenever you surveil » ; Whispering Snitch : « … for the first time each turn » (`first`). */
  | { on: "surveilled"; whose: Whose; first?: boolean }
  /** Lonis, Cryptozoologist… : « Whenever you investigate ». */
  | { on: "investigated"; whose: Whose }
  | { on: "clashed"; whose: Whose; won?: boolean }
  | { on: "diceRolled"; whose: Whose; /** Mr. House : « whenever you roll a 4 or higher ». */ min?: number }
  /** « Whenever the Ring tempts you » ; `chosen` : « Whenever you choose a creature as your Ring-bearer ». */
  | { on: "ringTempted"; whose: Whose; chosen?: boolean }
  /** Capacité de salle de donjon : « When you venture into this room ». */
  | { on: "roomEntered" }
  /** « Whenever you take the initiative » (725.2). */
  | { on: "tookInitiative"; whose: Whose }
  /** « Whenever one or more creatures a player controls deal combat damage to you » (725.2, carte désignation de l'initiative). */
  | { on: "initiativeHit" }
  /** Désignation de vitesse : « Whenever an opponent loses life during your turn, … increase your speed by 1 ». */
  | { on: "speedTrigger" }
  /** « Whenever you complete a dungeon ». */
  | { on: "dungeonCompleted"; whose: Whose }
  /** Glorious Purpose : « Whenever a creature you control connives ». */
  | { on: "connived"; whose: Whose }
  /** « Whenever you discover ». */
  | { on: "discovered"; whose: Whose }
  /** Lurking Chupacabra : « Whenever a creature you control explores ». */
  | { on: "explored"; whose: Whose }
  /** Paranormal Analyst : « Whenever you manifest dread ». */
  | { on: "manifestedDread"; whose: Whose }
  /** `enchanted` : « enchanted player's upkeep » (aura sur un joueur) ; `first` : « first upkeep each turn ». */
  | { on: "step"; step: "upkeep" | "draw" | "main1" | "main2" | "beginCombat" | "endCombat" | "end"; whose: Whose; enchanted?: boolean; first?: boolean; /** « the upkeep of enchanted creature's controller » (Unstable Mutation) : le tour du contrôleur du permanent enchanté. */ attachedController?: boolean }
  /** `whileCommander` : « When you cast this spell while you control your commander » (vérifié au lancement seulement). */
  | ({ on: "cast"; whose: Whose; self?: boolean; whileCommander?: boolean; /** Rory Williams : « When you cast this spell from anywhere other than exile ». */ notFromExile?: boolean; /** Magecraft : « Whenever you cast or copy an instant or sorcery spell ». */ orCopy?: boolean; /** Victime, réplique (702.153a, 702.56a) : « if a casualty / replicate cost was paid for it » (si intervenant, 603.4). */ paid?: "casualty" | "replicate" | "conspire" } & CastFilter)
  /**
   * « Whenever ~ attacks », « … blocks », « … attacks or blocks ». `defender` : le joueur attaqué
   * (« attacks you », « attacks one of your opponents », « attacks the monarch ») ; `attached` : « equipped creature attacks » ;
   * `keyword` : « a creature with flying attacks you ».
   */
  /** `orBecomesBlocked` : Bushido, « blocks or becomes blocked ». */
  | { on: "combat"; attacks: boolean; blocks: boolean; /** Aradesh, the Founder : « if it enlisted a creature this combat » (702.154c, vérifié au déclenchement). */ enlisted?: boolean; /** Razorfield Ripper : « this creature or equipped creature attacks ». */ orSelf?: boolean; orBecomesBlocked?: boolean; /** Inferno Elemental : « blocks or becomes blocked by a creature » (une fois par bloqueur, 509.3d ; « that creature » est l'autre créature). */ orBecomesBlockedBy?: boolean; anyCreature?: boolean; defender?: "you" | "opponent" | "monarch" | "moreLife" | "mostLife"; attached?: boolean; keyword?: string; /** « attacks alone » (Exalted-like, Nef-Crop Entangler). */ alone?: boolean; /** Bataillon : « ~ and at least two other creatures attack » (nombre minimal d'autres attaquants). */ withOthers?: number; /** « blocks a creature with flying » : le bloqué a ce mot-clé. */ blocksKeyword?: string; /** Entraînement (702.149a) : « attacks with another creature with greater power ». */ withGreaterPower?: boolean; /** Seller (702.171) : « attacks while saddled ». */ saddled?: boolean; /** « a Hero you control attacks », « a creature you control of the chosen type attacks » (Kindred Discovery) : une créature que vous contrôlez, de ce sous-type ou du type choisi. */ yours?: { subtype?: string; chosenType?: boolean; /** Tome of Legends : « your commander attacks ». */ commander?: boolean } }
  /** Ichorclaw Myr : « Whenever ~ becomes blocked ». */
  | { on: "becomesBlocked"; /** She-Hulk : « a Hero you control becomes blocked » (une autre créature que la source). */ whose?: Whose; subtype?: string }
  /** « Whenever ~ becomes blocked by a creature » : une fois par bloqueur. */
  /** `withoutKeyword` : Flanking, « by a creature without flanking ». */
  | { on: "becomesBlockedBy"; withoutKeyword?: string }
  /**
   * Une fois par déclaration des attaquants : « Whenever you attack » ; « Whenever an opponent attacks you
   * with two or more creatures » (`defender`, `min`).
   */
  /** `commander` : « Whenever you attack with your commander » (W'Kabi) : un de vos commandants fait partie des attaquants. */
  /** Prodigy's Prototype : `vehicles` — « Whenever one or more Vehicles you control attack » (au moins un Véhicule parmi les attaquants). */
  | { on: "attack"; whose: Whose; defender?: "you"; /** Frontier Warmonger : « one or more creatures attack one of your opponents or a planeswalker they control » : une capacité par adversaire attaqué, avec ses attaquants (`batch`). */ perOpponentDefender?: boolean; min?: number; commander?: boolean; vehicles?: boolean; /** Akki Battle Squad : « one or more modified creatures you control attack » (au moins un attaquant modifié). */ modified?: boolean; /** Exalted : « a creature you control attacks alone » (506.5). */ alone?: boolean; /** Mila, Crafty Companion : « an opponent attacks one or more planeswalkers you control ». */ yourPlaneswalkers?: boolean; /** Vrestin, Menoptra Leader : « Whenever you attack with one or more Insects » : au moins un de vos attaquants correspond ; ceux-là forment le lot (`ability.batch`). */ attackersWith?: PermanentFilter }
  /** Coveted Jewel : « Whenever one or more creatures an opponent controls attack you and aren't blocked ». */
  | { on: "unblocked"; whose: Whose }
  /** « Whenever you sacrifice a nontoken Elemental » : `subtype` (ou type), `nontoken`. */
  | { on: "sacrificed"; whose: Whose; subtype?: string; nontoken: boolean; /** Astrid Peth : « a Clue or Food » (l'un ou l'autre). */ orSubtype?: string }
  /** Bronze Bombshell : « When a player other than ~'s owner controls it ». */
  | { on: "controlledByNonOwner" }
  /** Valentin : « When you do » après « exile it instead » (le remplacement de ce permanent vient d'exiler une carte). */
  | { on: "replacedExile" }
  /** Withengar Unbound : « Whenever a player loses the game » (104.3a : concéder, c'est perdre). */
  | { on: "playerLost"; whose: Whose }
  /** Khârn : « When you lose control of ~ » (contrôlée par le joueur qui l'a perdu). */
  | { on: "lostControl" }
  /** « When ~ exploits a creature ». */
  | { on: "exploits"; /** Colonel Autumn : « a creature you control exploits a creature ». */ yours?: boolean }
  /** Épuiser (701.43) : la créature elle-même (`self`) ou une créature d'un joueur (« Whenever you exert a creature »). */
  | { on: "exerted"; self?: boolean; whose?: Whose }
  | { on: "enlisted" }
  /** « Whenever ~ becomes untapped ». */
  | { on: "untapped"; /** « during your untap step » (The Ninth Doctor). */ untapStep?: boolean }
  /** « Whenever a permanent you control is turned face up » (`self` : « When ~ is turned face up »). */
  | { on: "turnedFaceUp"; whose: Whose; self?: boolean }
  /** « When the last time counter is removed from ~ » (suspension). */
  | { on: "timeCounter" }
  /** « When you discard ~ this way » (folie, 702.35a). */
  | { on: "madness" }
  /** « When you reveal ~ this way » (miracle, 702.94a). */
  | { on: "miracle" }
  /** « Whenever this creature transforms into ~ » (le texte est sur la face où il arrive). */
  | { on: "transformed" }
  /** « Whenever day becomes night or night becomes day ». */
  | { on: "dayNight" }
  /** « Whenever this creature mutates » (702.140d). */
  | { on: "mutated" }
  /** « Whenever an artifact you control becomes tapped » (emblème de Tezzeret). */
  | { on: "tapped"; whose: Whose; types: string[]; /** City of Brass : « Whenever this land becomes tapped ». */ self?: boolean; /** Forbidden Orchard : « Whenever you tap ~ for mana » (engagé pour une capacité de mana, 106.12a). */ forMana?: boolean }
  /** Mobilizer Mech : « Whenever this Vehicle becomes crewed ». */
  | { on: "crewed"; first?: boolean }
  | { on: "classLevel"; level: number }
  /** Grafted Exoskeleton : « Whenever this Equipment becomes unattached from a permanent ». */
  | { on: "unattached" }
  /**
   * « Whenever a creature deals combat damage to one of your opponents », « Whenever ~ deals combat damage to a player ».
   * `attached` : « equipped creature », « enchanted creature » (Robe of the Archmagi, Keen Sense) ;
   * `anyDamage` : « deals damage » (combat ou non) ; `token`, `nontoken`, `legendary`, `types` : filtre de la créature.
   */
  | {
      on: "combatDamage";
      self: boolean;
      creature: Whose;
      player: Whose;
      batched?: boolean;
      attached?: boolean;
      anyDamage?: boolean;
      token?: boolean;
      nontoken?: boolean;
      legendary?: boolean;
      types?: string[];
      /** Fynn : « a creature you control with deathtouch » (mot-clé en minuscules). */
      keyword?: string;
      /** Jocasta : « your commander deals combat damage to a player ». */
      commander?: boolean;
      /** Araña : « a modified creature you control deals combat damage » (modifiée, 700.9). */
      modified?: boolean;
      /** The Beast, Deathless Prince : « a creature deals combat damage to its owner ». */
      toOwner?: boolean;
      /** The Rani : « a goaded creature deals combat damage to one of your opponents » (701.15). */
      goaded?: boolean;
      /** Nelly Borca : avec `batched`, une capacité par contrôleur des créatures ; « the controller of those creatures » = le joueur de l'événement. */
      perController?: boolean;
      /** Primo, the Unbounded : « creatures you control with base power 0 » (force de base, 208.4). */
      basePower?: number;
    }
  /**
   * « Whenever one or more cards leave your graveyard » (Desecrated Tomb, Quintorius) : `batched`, une seule fois pour les cartes
   * qui partent ensemble ; « a creature card leaves your graveyard » : une fois par carte. `types` : l'un de ces types de carte.
   */
  | { on: "leftGraveyard"; batched: boolean; types?: string[] }
  /** Dépenser N (700.14) : « Whenever you expend 4 » (Bark-Knuckle Boxer). */
  | { on: "expend"; n: number }
  /** « Whenever ~ is dealt damage ». */
  | { on: "damaged"; /** Donna Noble : la source ou la créature appariée avec elle (702.95). */ orPaired?: boolean; /** Hercules : « for the first time each turn ». */ first?: boolean; /** Wall of Essence : « is dealt combat damage ». */ combat?: boolean; /** Frozen Solid : « enchanted creature is dealt damage » (le permanent auquel la source est attachée). */ attached?: boolean }
  /**
   * Blessures infligées par une source, une fois par source pour des blessures simultanées (603.2c), la quantité étant le total :
   * « ~ deals damage » (Mourning Thrull), « enchanted creature deals damage » (Armadillo Cloak), « equipped creature deals combat damage » (Umezawa's Jitte),
   * « ~ deals combat damage to a creature » (Voracious Cobra : une fois par créature blessée), « ~ deals combat damage to a player or planeswalker » (Guildpact Informant),
   * « a noncreature source you control deals damage » (Tamanoa), « a source you control deals noncombat damage to an opponent » (Chandra's Pyreling : une fois par adversaire),
   * « an opponent is dealt noncombat damage » (Chandra's Spitfire : `by: "any"`, une fois par adversaire blessé).
   */
  | {
      on: "dealsDamage";
      by: "self" | "attached" | "yours" | "any";
      noncreature?: boolean;
      combat?: boolean;
      noncombat?: boolean;
      to?: "creature" | "opponent" | "playerOrPlaneswalker" | "playerOrBattle";
      /** Quilled Greatwurm : « a creature you control deals combat damage » (une créature, pas toute source). */
      creature?: boolean;
      /** Quilled Greatwurm : « … during your turn ». */
      yourTurn?: boolean;
      /** Overclocked Electromancer : « if that creature was dealt excess damage this turn » (120.4a) ; la quantité de l'événement devient ce surplus. */
      excess?: boolean;
    }
  /** Shang-Chi : « When the tenth +1/+1 counter is put on ~ » (`nth`) ; sans `nth` : à chaque pose de marqueurs. */
  /** `kind: "*"` : n'importe quel marqueur ; `firstEachTurn` : « one or more counters are put on ~ for the first time each turn » (Danny Pink). */
  | { on: "countersPut"; kind: string; nth?: number; firstEachTurn?: boolean; /** Terrasymbiosis : « on a creature you control ». */ yours?: boolean; /** « you put one or more -1/-1 counters on a creature » (Nest of Scarabs) : sur n'importe quelle créature, par vous. */ byYouOnAny?: boolean; /** Captain Marvel, Apex Avenger : « you put one or more counters on another creature » (une autre créature, par vous). */ byYouOnOther?: boolean; /** Kate Stewart : « you put one or more time counters on a permanent you control » (tout permanent, par vous). */ byYouOnPermanent?: boolean }
  /** Garde (ward) : « Whenever ~ becomes the target of a spell or ability an opponent controls ». */
  | { on: "targeted"; /** Conditions en pièces : « … a spell or ability an opponent controls » (qui contrôle le sort). */ by?: Whose; /** « … the target of a spell » (pas d'une capacité). */ spellOnly?: boolean }
  /** Capacité réflexe (603.12) : « When you do, … » ; ne répond à aucun événement, elle est mise sur la pile par l'effet qui la crée. */
  | { on: "reflexive" }
  /** Chapitre d'une saga (« I, II — … »). */
  | { on: "chapter"; chapters: number[] }
  /** Capacité inhérente d'un Siège (310.12b) : « When the last defense counter is removed from this permanent ». */
  | { on: "defeated" }
  /** Transcendence : « When you have 20 or more life » (déclencheur d'état, 603.8). */
  | { on: "lifeAtLeast"; amount: number }
  /** Merchant Ship : « When you control no Islands, sacrifice this creature » (déclencheur d'état, 603.8) : la condition (lue par `parseStaticCondition`) devient vraie. */
  | { on: "stateHolds"; condition: StaticCondition }
  /** « When ~ leaves the battlefield » ; `enchanted` : « When enchanted permanent dies or is put into exile » (`to` : zones visées). */
  /** `others` : Captain Marvel, « a creature other than ~ is exiled from the battlefield » (une autre créature, dernière information connue). */
  /** `counter` : Athreos, Shroud-Veiled, « a creature with a coin counter on it dies or is put into exile » (n'importe quelle créature, elle-même comprise). */
  /** Fear of Sleep Paralysis : « whenever you fully unlock a Room » (709.5i). */
  | { on: "fullyUnlocked"; whose: Whose }
  /** Soaring Lightbringer : « Whenever you attack a player » (508.3e, une fois par joueur attaqué). */
  | { on: "attackPlayer"; whose: Whose }
  /** Regenerations Restored : « one or more time counters are removed from ~ » ; Dinosaurs on a Spaceship : « a time counter is removed from this card while it's exiled » (`perCounter`, `exiled`). */
  | { on: "countersRemoved"; kind: string; perCounter?: boolean; exiled?: boolean }
  /** The War Doctor : « one or more other permanents phase out », « one or more other cards are put into exile from anywhere » (une fois par action). */
  | { on: "massZone"; what: "phasedOut" | "exiled"; others: boolean }
  | { on: "leaves"; enchanted?: boolean; to?: Zone[]; others?: boolean; counter?: string; /** Sally Sparrow : « one or more other creatures you control leave the battlefield » (une fois par action). */ batched?: boolean };

/**
 * Ce que doit être un sort lancé : « a legendary spell », « a white spell »,
 * « their first noncreature spell each turn », « a spell from anywhere other
 * than your hand »… Toutes les précisions doivent être vraies à la fois.
 */
export interface CastFilter {
  /** Au moins un de ces types de carte (vide : n'importe lequel). */
  types: string[];
  /** Aucun de ces types. */
  notTypes: string[];
  legendary?: boolean;
  /** « nonlegendary creature spell » : pas légendaire. */
  notLegendary?: boolean;
  /** « monocolored spell » : exactement une couleur. */
  monocolored?: boolean;
  /** « spell with mana value 3 or less ». */
  maxManaValue?: number;
  /** Artefact, légendaire ou saga. */
  historic?: boolean;
  /** Au moins une de ces couleurs. */
  colors?: string[];
  multicolored?: boolean;
  colorless?: boolean;
  /** Au moins un de ces sous-types (Merfolk, Aura, Spirit…). */
  subtypes?: string[];
  minManaValue?: number;
  /** D'où le sort est lancé. */
  from?: "hand" | "notHand";
  hasX?: boolean;
  /** Le n-ième sort de ce genre lancé par ce joueur ce tour (« your first … spell each turn »). */
  nth?: number;
  /** « during each opponent's turn ». */
  opponentsTurn?: boolean;
  /** Heroic : « a spell that targets ~ » : le sort lancé a ce permanent parmi ses cibles. */
  targetsSelf?: boolean;
  /** Feather : « a noncreature spell that targets only ~ » (toutes ses cibles sont ce permanent). */
  targetsOnlySelf?: boolean;
  /** Door of Destinies : « a spell of the chosen type » (type choisi par la source en arrivant). */
  chosenType?: boolean;
  /** Folk Hero : « a spell that shares a creature type with this creature » (la source de la capacité). */
  sharesType?: boolean;
  /** Pas de ces couleurs (« nonred spell », Dwarven Patrol). */
  notColors?: string[];
  /** Lancé depuis cette zone (« a spell from your graveyard », « from exile » : Secrets of the Dead, Kami of Celebration). */
  zone?: "graveyard" | "exile";
  /** « a kicked spell » (Roost of Drakes) : lancé avec son coût de kicker (702.33). */
  kicked?: boolean;
  /** « a spell with cascade », « another spell that has convoke » : le sort a ce mot-clé. */
  keyword?: string;
  /** « a creature spell that has an Adventure » (Garenbrig Squire) : une carte à aventure (715). */
  adventure?: boolean;
  /**
   * « a spell that targets a creature you control » (Season of Growth), « that targets an opponent or a creature an opponent controls » (Danitha),
   * « with one or more targets » : au moins une cible du sort correspond (un permanent par `filter`, un joueur par `player`).
   */
  targets?: { filter?: PermanentFilter; player?: Whose; any?: boolean };
  /** « an instant, sorcery, or Wizard spell », « a noncreature or Dragon spell » : l'une des descriptions suffit. */
  anyOf?: CastFilter[];
}

const CARD_TYPE_WORDS = ["artifact", "creature", "enchantment", "instant", "sorcery", "planeswalker", "battle", "kindred", "tribal"];
const COLOR_WORDS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

/** Lit « [your first] legendary spell from your hand » (après « you cast »). */
function parseCastFilter(text: string): CastFilter | null {
  let t = text.trim();
  const f: CastFilter = { types: [], notTypes: [] };
  const ord = /^(?:your|their|his or her) (first|second|third|fourth|fifth) (.+)$/i.exec(t);
  if (ord) {
    f.nth = ORDINALS[ord[1]!.toLowerCase()]!;
    t = ord[2]!;
  } else {
    const art = /^(?:an?|another) (.+)$/i.exec(t);
    if (!art) return null;
    t = art[1]!;
  }
  let perTurn = false;
  for (;;) {
    let m: RegExpExecArray | null;
    if ((m = / each turn$/i.exec(t))) perTurn = true;
    else if ((m = / during each opponent's turn$/i.exec(t))) f.opponentsTurn = true;
    else if ((m = / that targets (?:~|it)$/i.exec(t))) f.targetsSelf = true;
    else if ((m = / that targets only (?:~|it)$/i.exec(t))) f.targetsOnlySelf = true;
    else if ((m = / of the chosen type$/i.exec(t))) f.chosenType = true;
    else if ((m = / that shares a creature type with (?:~|it)$/i.exec(t))) f.sharesType = true;
    else if ((m = / from your hand$/i.exec(t))) f.from = "hand";
    else if ((m = / from anywhere other than (?:your|their) hand$/i.exec(t))) f.from = "notHand";
    else if ((m = / from (?:your|a) graveyard$/i.exec(t))) f.zone = "graveyard";
    else if ((m = / from exile$/i.exec(t))) f.zone = "exile";
    else if ((m = / (?:with|that has) (cascade|convoke|flash|flying|delve|improvise|affinity for artifacts)$/i.exec(t))) f.keyword = m[1]!.toLowerCase();
    else if ((m = / that has an Adventure$/i.exec(t))) f.adventure = true;
    else if ((m = / with one or more targets$/i.exec(t))) f.targets = { any: true };
    else if ((m = / that targets (.+)$/i.exec(t)) && !/^(?:~|it)$/i.test(m[1]!)) {
      const targets = parseCastTargets(m[1]!);
      if (!targets) return null;
      f.targets = targets;
    }
    else if ((m = / with mana value (\d+) or greater$/i.exec(t))) f.minManaValue = parseInt(m[1]!, 10);
    else if ((m = / with mana value (\d+) or less$/i.exec(t))) f.maxManaValue = parseInt(m[1]!, 10);
    else if ((m = / with \{X\} in its mana cost$/i.exec(t))) f.hasX = true;
    else break;
    t = t.slice(0, m.index);
  }
  if (f.nth !== undefined && !perTurn && !f.opponentsTurn) return null;
  if (f.nth === undefined && (perTurn || f.opponentsTurn)) return null;
  const desc = /^(?:(.*) )?spell$/i.exec(t);
  if (!desc) return null;
  const words = (desc[1] ?? "").trim();
  if (!words) return f;
  // « instant or sorcery », « Aura or Equipment », « Spirit or Arcane » : une seule sorte de mot de chaque côté.
  const alts = words.replace(/, or /g, " or ").replace(/, /g, " or ").split(/ or /);
  if (alts.length > 1) {
    if (alts.some((a) => /\s/.test(a))) return null;
    const low = alts.map((a) => a.toLowerCase());
    if (low.every((a) => CARD_TYPE_WORDS.includes(a))) f.types = low;
    else if (low.every((a) => a in COLOR_WORDS)) f.colors = low.map((a) => COLOR_WORDS[a]!);
    else if (alts.every((a) => /^[A-Z][a-z]+$/.test(a))) f.subtypes = alts;
    else {
      // Descriptions de sortes différentes (« instant, sorcery, or Wizard », « noncreature or Dragon ») : l'une ou l'autre.
      const each = alts.map((a) => parseCastFilter(`a ${a} spell`));
      if (each.some((x) => !x)) return null;
      f.anyOf = each as CastFilter[];
    }
    return f;
  }
  for (const word of words.split(/\s+/)) {
    const w = word.toLowerCase();
    if (w === "legendary") f.legendary = true;
    else if (w === "nonlegendary") f.notLegendary = true;
    else if (w === "monocolored") f.monocolored = true;
    else if (w === "historic") f.historic = true;
    else if (w === "multicolored") f.multicolored = true;
    else if (w === "colorless") f.colorless = true;
    else if (w in COLOR_WORDS) f.colors = [...(f.colors ?? []), COLOR_WORDS[w]!];
    else if (w.startsWith("non") && w.slice(3) in COLOR_WORDS) f.notColors = [...(f.notColors ?? []), COLOR_WORDS[w.slice(3)]!];
    else if (w === "kicked") f.kicked = true;
    // Sort de permanent (110.4b) : tout sort qui n'est ni un éphémère ni un rituel.
    else if (w === "permanent" && f.notTypes.length === 0) f.notTypes.push("instant", "sorcery");
    // Hors-la-loi (700.12) : Assassin, Mercenary, Pirate, Rogue, Warlock.
    else if (w === "outlaw" && !f.subtypes) f.subtypes = [...OUTLAWS];
    else if (w.startsWith("non") && CARD_TYPE_WORDS.includes(w.slice(3))) f.notTypes.push(w.slice(3));
    else if (CARD_TYPE_WORDS.includes(w) && f.types.length === 0) f.types.push(w);
    else if (/^[A-Z][a-z]+$/.test(word) && !f.subtypes) f.subtypes = [word];
    else return null;
  }
  // « white blue spell » n'existe pas : deux couleurs voudraient dire « les deux ».
  if ((f.colors?.length ?? 0) > 1) return null;
  return f;
}

const OUTLAWS = ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"];

/** Les cibles d'un sort lancé : « a creature you control », « an opponent or a creature an opponent controls », « a player ». */
function parseCastTargets(text: string): CastFilter["targets"] | null {
  const t = text.trim();
  const playerWord = (p: string): Whose | null => (/^(?:a player|player)$/i.test(p) ? "any" : /^(?:an )?opponent$/i.test(p) ? "opponent" : /^you$/i.test(p) ? "you" : null);
  const both = /^(an opponent|a player|you) or (.+)$/i.exec(t);
  if (both) {
    const player = playerWord(both[1]!);
    const rest = /^an? (.+)$/i.exec(both[2]!);
    const filter = rest ? parsePermanentFilterText(rest[1]!) : null;
    return player && filter ? { player, filter } : null;
  }
  const one = /^an? (.+)$/i.exec(t);
  if (!one) return null;
  if (/^(?:player|opponent)$/i.test(one[1]!)) return { player: playerWord(one[1]!)! };
  const filter = parsePermanentFilterText(one[1]!);
  return filter ? { filter } : null;
}

/** Ce qui se lit sur l'objet lancé lui-même (kicker, mot-clé, aventure, cibles), pour le filtre et chacune de ses variantes. */
function castExtrasMatch(g: GameState, f: CastFilter, spellId: CardInstanceId, controllerId: PlayerId): boolean {
  if (f.anyOf && !f.anyOf.some((x) => castExtrasMatch(g, x, spellId, controllerId))) return false;
  if (!f.kicked && !f.keyword && !f.adventure && !f.targets) return true;
  const spell = g.cards[spellId];
  const data = spell && g.cardData[spell.cardId];
  if (!spell || !data) return false;
  if (f.kicked && !spell.kicked) return false;
  // Mot-clé imprimé, ou donné au sort (TARDIS : cascade, Rassilon : conspiration).
  if (f.keyword && !data.keywords.some((k) => k.toLowerCase() === f.keyword) && !(spell.spellGrants ?? []).some((k) => k.split(" ")[0]!.toLowerCase() === f.keyword)) return false;
  if (f.adventure && !data.faces?.some((face) => /\bAdventure\b/.test(face.typeLine))) return false;
  if (f.targets) {
    const targets = spell.targets ?? [];
    if (targets.length === 0) return false;
    if (!f.targets.any) {
      const want = f.targets;
      const ok = targets.some((t) => {
        if (t.kind === "player") return !!want.player && whoseMatches(g, want.player, controllerId, t.id);
        if (t.kind !== "card" || !want.filter) return false;
        const target = g.cards[t.id];
        return !!target && target.zone === "battlefield" && matchesPermanent(g, target, want.filter, controllerId);
      });
      if (!ok) return false;
    }
  }
  return true;
}

/** Le sort lancé correspond-il au filtre (sans compter le rang) ? */
function castFilterMatches(f: CastFilter, spell: CastRecord): boolean {
  if (f.anyOf && !f.anyOf.some((x) => castFilterMatches(x, spell))) return false;
  if (f.notColors && f.notColors.some((c) => spell.colors.includes(c))) return false;
  if (f.zone && spell.zone !== f.zone) return false;
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  if (f.types.length > 0 && !f.types.some(has)) return false;
  if (f.notTypes.some(has)) return false;
  if (f.legendary && !has("legendary")) return false;
  if (f.notLegendary && has("legendary")) return false;
  if (f.monocolored && spell.colors.length !== 1) return false;
  if (f.maxManaValue !== undefined && spell.manaValue > f.maxManaValue) return false;
  if (f.historic && !has("artifact") && !has("legendary") && !has("saga")) return false;
  if (f.colors && !f.colors.some((c) => spell.colors.includes(c))) return false;
  if (f.multicolored && spell.colors.length < 2) return false;
  if (f.colorless && spell.colors.length > 0) return false;
  if (f.subtypes) {
    const sub = (spell.typeLine.split("—")[1] ?? "").split("//")[0]!;
    const changeling = !!spell.changeling && /\b(Creature|Kindred|Tribal)\b/.test(spell.typeLine);
    if (!f.subtypes.some((s) => new RegExp(`\\b${s}\\b`, "i").test(sub) || (changeling && isCreatureSubtype(s)))) return false;
  }
  if (f.minManaValue !== undefined && spell.manaValue < f.minManaValue) return false;
  if (f.from === "hand" && !spell.fromHand) return false;
  if (f.from === "notHand" && spell.fromHand) return false;
  if (f.hasX && !spell.hasX) return false;
  return true;
}

/** Couleurs d'un coût de mana (« {1}{W/U} » : blanc et bleu). */
export function colorsOfCost(cost: string): string[] {
  return ["W", "U", "B", "R", "G"].filter((c) => new RegExp(`\\{[^}]*${c}[^}]*\\}`).test(cost));
}

/** Valeur de mana d'un coût imprimé (X compte pour 0). */
export function manaValueOfCost(cost: string): number {
  let total = 0;
  for (const [, sym] of cost.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(sym!)) total += parseInt(sym!, 10);
    else if (/^[XYZ]$/i.test(sym!)) continue;
    else if (/^2\//.test(sym!)) total += 2;
    else total += 1;
  }
  return total;
}

export interface TriggeredAbility {
  /** Texte de la capacité, tel qu'imprimé. */
  text: string;
  condition: TriggerCondition;
  effects: SpellEffects;
  /** « if ~ is untapped » : la capacité ne se déclenche que si la source est dégagée. */
  ifUntapped: boolean;
  /** Mana Vault : « if this artifact is tapped ». */
  ifTapped?: boolean;
  /** « You may … » : le contrôleur choisit à la résolution. */
  optional: boolean;
  /** « You may pay {1}. If you do, … » : le mana à payer pour accepter. */
  payMana?: string;
  /** « may pay 1 life. If they do, … » : les points de vie à payer pour accepter. */
  payLife?: number;
  /**
   * « … unless that player pays {1} », « sacrifice ~ unless you discard a card », entretien cumulatif :
   * le payeur peut payer pour empêcher l'effet. `perAge` : le coût est multiplié par les marqueurs d'âge.
   */
  unless?: Unless;
  /** « This ability triggers only once each turn. » */
  oncePerTurn?: boolean;
  /** Terrasymbiosis : « Do this only once each turn » : l'effet n'a lieu qu'une fois par tour ; décliner le « you may » ne compte pas. */
  onceIfDone?: boolean;
  /** Deathmist Raptor : la capacité fonctionne depuis le cimetière (113.6) et non depuis le champ de bataille. */
  fromGraveyard?: boolean;
  /** Cosima : cette capacité ne se déclenche que si la source est exilée (et les autres, que si elle est sur le champ de bataille). */
  exiledOnly?: boolean;
  /** Mirrodin Besieged : seulement si ce choix nommé a été fait en arrivant (`chosenType` de la source). */
  onlyChosen?: string;
  /** Condition vérifiée au déclenchement et à la résolution (« if an opponent controls more lands than you », Land Tax). */
  /** `noMonarch` : « if there is no monarch » ; `defenderMonarch` : « if that player is the monarch » (le joueur attaqué). */
  /** `controlsCommander` : « if you control your commander » (Lieutenant). */
  /** Condition « intervening if » : « if you control a creature with power 4 or greater » (Ornery Dilophosaur), vérifiée au déclenchement ; l'effet la revérifie à la résolution (603.4). */
  ifControls?: { filter: PermanentFilter; atLeast: number; another?: boolean };
  /**
   * Bloodchief Ascension : « if an opponent lost 2 or more life this turn » (`opponentLostLife`), « if this enchantment has three or more quest counters on it » (`selfCounters`).
   * Vérifiée au déclenchement et à la résolution (603.4).
   */
  ifState?: { /** Délire, seuil, « you've gained 3 or more life this turn » : toute condition lue par `parseStaticCondition`, vérifiée au déclenchement et à la résolution (603.4). */ condition?: StaticCondition; opponentLostLife?: number; selfCounters?: { kind: string; atLeast: number }; castNoncreature?: boolean; /** Eshki Dragonclaw : « if you've cast both a creature spell and a noncreature spell this turn ». */ castBoth?: boolean; /** Young Hero Role : « if its toughness is 3 or less » (la source, au déclenchement et à la résolution). */ selfStat?: { stat: "power" | "toughness"; max?: number; min?: number }; /** Écho : le permanent est passé sous votre contrôle depuis le début de votre dernier entretien. */ echoDue?: boolean; /** Ancient Cellarspawn : le sort de l'événement a coûté moins de mana que sa valeur de mana. */ castUnderpaid?: boolean; /** Évolution (702.100a) : la créature arrivée a une force ou une endurance plus grande que la source. */ evolve?: boolean; /** Vitesse maximale (702.179f). */ maxSpeed?: boolean; /** Animate Dead : « if it's on the battlefield » (la source n'a pas quitté le champ de bataille). */ selfOnBattlefield?: boolean; /** Renommée : la source n'est pas encore renommée. */ notRenowned?: boolean; /** Captain Marvel, Apex Avenger : « if it's not a Kree » (la carte de l'événement n'a pas ce type de créature). */ eventNotSubtype?: string; /** Avengers Assemble! : « if you attacked with a Hero this turn or a Hero entered the battlefield under your control this turn » (sous-types ; l'un ou l'autre). */ heroTurn?: { attacked?: string; entered?: string }; /** Kytheon : « if ~ and at least two other creatures attacked this combat » (créatures déclarées attaquantes, 508.1). */ selfAttackedWith?: number };
  /**
   * Persistance, Résurrection (702.79a, 702.93a) : « if it had no -1/-1 counters on it » : la créature morte n'avait aucun marqueur
   * de cette sorte (dernière information connue). Vérifiée au déclenchement ; à la résolution, l'information connue est la même (603.4, 603.10a).
   */
  ifNoCounters?: string;
  /** Otherworldly Escort : « When this creature dies, if it's not a Spirit » (sous-types en partant, 603.10a). */
  ifDiedNotSubtype?: string;
  /** « if it had counters on it » (Host of the Hereafter, Buzzard-Wasp Colony) : la créature morte avait au moins un marqueur (dernière information connue). */
  ifHadCounters?: boolean;
  /** Kicker (702.33d) : « When ~ enters, if it was kicked, … » : seulement si le permanent a été lancé avec son kicker (vérifié au déclenchement, 603.4). */
  ifKicked?: boolean;
  /** Plusieurs kickers (702.33b) : « if it was kicked with its {W} kicker ». */
  ifKickedWith?: string;
  /** « if it was kicked twice » : au moins autant de paiements du kicker. */
  ifKickedTimes?: number;
  /** « When this creature enters, if its surge cost was paid, … » (Reckless Bushwhacker). */
  ifCastAlt?: "dash" | "blitz" | "spectacle" | "surge" | "prowl" | "emerge";
  onlyIf?: "noSpellsLastTurn" | "twoSpellsLastTurn" | "opponentMoreLands" | "uniqueName" | "noMonarch" | "defenderMonarch" | "controlsCommander" | "creatureDied" | "defenderMoreLands" | "greatestArtifact" | "defenderYou" | "eventPlayerMoreCreatures" | "eventPlayerMoreLands";
}

export interface PermanentAbilities {
  triggers: TriggeredAbility[];
  /** Capacités activées dont le coût est compris (leurs effets peuvent l'être en partie). */
  activated: ActivatedAbility[];
  statics: StaticAbility[];
  /** Lignes que le moteur ne sait pas gérer. */
  unknown: string[];
}

function whose(text: string): Whose | null {
  const t = text.toLowerCase();
  if (t === "you" || t === "your") return "you";
  if (t === "an opponent" || t === "each opponent's") return "opponent";
  if (t === "a player" || t === "each" || t === "each player's") return "any";
  return null;
}

/** Lit la condition d'une capacité déclenchée (sans « When »/« Whenever »/« At »). */
export function parseTriggerCondition(text: string): TriggerCondition | null {
  let t = text.trim();
  // Wedding Ring : « an opponent who controls an artifact named ~ draws a card during their turn ».
  const named = /^an opponent who controls an? (?:artifact|permanent|creature|enchantment) named ~ (draws a card|gains life) during their turn$/i.exec(t);
  if (named) {
    const base = parseTriggerCondition(`an opponent ${named[1]}`);
    if (base && (base.on === "draw" || base.on === "lifeGain")) return { ...base, controlsSameName: true, theirTurn: true };
    return null;
  }
  let m: RegExpExecArray | null;
  // Aetherworks Marvel : « a permanent you control is put into a graveyard » : un permanent ne peut y aller que depuis le champ de bataille.
  if ((m = /^((?:an?|another) .+? you control) is put into a graveyard$/i.exec(t))) return parseTriggerCondition(`${m[1]} is put into a graveyard from the battlefield`);
  // Kindred Discovery : « a creature you control of the chosen type enters / attacks ».
  if ((m = /^(.+?) of the chosen type (enters(?: the battlefield)?|attacks)$/i.exec(t)) && !/^an? spell\b/i.test(m[1]!)) {
    const base = parseTriggerCondition(`${m[1]} ${m[2]}`);
    if (base?.on === "enters") return { ...base, chosenType: true };
    if (base?.on === "combat" && base.yours) return { ...base, yours: { ...base.yours, chosenType: true } };
    return null;
  }
  // Vengeful Ancestor : « a goaded creature attacks » (701.15).
  if (/^a goaded creature attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, filter: { types: ["creature"], notTypes: [], status: "goaded" } };
  // Tome of Legends : « your commander attacks » (un de vos commandants, 903.3).
  if (/^your commander attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, yours: { commander: true } };
  // « a Hero you control attacks » (She-Hulk, Kindred Discovery) : une créature à vous, d'un sous-type éventuel.
  if ((m = /^an? (creature|[A-Z][a-z]+) you control attacks$/.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, anyCreature: true, yours: m[1] === "creature" ? {} : { subtype: m[1]! } };
  }
  if (/^~ enters(?: the battlefield)?$/i.test(t)) {
    return { on: "enters", self: true, another: false, creature: false, whose: "you" };
  }
  if ((m = /^(an?|another|~ or another) ((?:(?:nontoken|token|legendary|artifact|enchantment|face-down) )*)(creature|permanent|land|artifact|enchantment|planeswalker|[A-Z][a-z]+)( token)?( you control| an opponent controls)?(?: with power (\d+) or greater)? enters(?: the battlefield)?(?: under your control)?$/.exec(t))) {
    const controls = (m[5] ?? "").trim().toLowerCase();
    const kind = m[3]!;
    const landType = /^(Plains|Island|Swamp|Mountain|Forest)$/.test(kind) ? kind : undefined;
    const subtype = /^[A-Z]/.test(kind) && !landType ? kind : undefined;
    const adj = (m[2] ?? "").trim().split(/\s+/).filter(Boolean);
    const types = [...adj.filter((a) => a === "artifact" || a === "enchantment"), ...(["artifact", "enchantment", "planeswalker"].includes(kind) ? [kind] : [])];
    const token = adj.includes("token") || !!m[4];
    if (token && adj.includes("nontoken")) return null;
    if (kind === "Equipment") {
      return { on: "enters", self: false, another: !/^an?$/.test(m[1]!), creature: false, equipment: true, ...(m[1] === "~ or another" ? { orSelf: true } : {}), whose: controls === "you control" ? "you" : controls ? "opponent" : "any" };
    }
    return {
      on: "enters",
      self: false,
      another: !/^an?$/.test(m[1]!),
      creature: kind === "creature" || !!subtype,
      ...(kind === "land" || landType ? { land: true } : {}),
      ...(landType ? { landType } : {}),
      ...(subtype ? { subtype } : {}),
      ...(m[6] ? { minPower: parseInt(m[6], 10) } : {}),
      ...(m[1] === "~ or another" ? { orSelf: true } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
      ...(adj.includes("face-down") ? { faceDown: true } : {}),
      ...(token ? { token: true } : {}),
      ...(types.length > 0 ? { types } : {}),
      whose: controls === "you control" || /under your control/i.test(t) ? "you" : controls ? "opponent" : "any",
    };
  }
  // Era of Innovation : « an artifact or Artificer you control enters ».
  if ((m = /^an? (artifact|enchantment) or ([A-Z][a-z]+)( you control| an opponent controls)? enters(?: the battlefield)?$/.exec(t))) {
    const controls = (m[3] ?? "").trim();
    return { on: "enters", self: false, another: false, creature: false, types: [m[1]!], orSubtype: m[2]!, whose: controls === "you control" ? "you" : controls ? "opponent" : "any" };
  }
  // « one or more artifacts you control enter » (Ingenious Smith) : la forme au singulier, une fois par action.
  if ((m = /^one or more ((?:other |nontoken |token |legendary |artifact |enchantment )*)(creatures|artifacts|enchantments|lands|permanents|planeswalkers|[A-Z][a-z]+s)( you control| your opponents control)? enter(?: the battlefield)?$/.exec(t))) {
    const adj = m[1]!.trim();
    const words = adj.split(/\s+/).filter(Boolean);
    const other = words[0] === "other";
    const rest = (other ? words.slice(1) : words).join(" ");
    const plural = m[2]!;
    const irregular: Record<string, string> = { Elves: "Elf", Dwarves: "Dwarf", Wolves: "Wolf", Werewolves: "Werewolf" };
    const noun = irregular[plural] ?? (/(x|ch|sh)es$/.test(plural) ? plural.slice(0, -2) : plural.slice(0, -1));
    const phrase = `${rest ? `${rest} ` : ""}${noun}`;
    const article = other ? "another" : /^[aeiou]/i.test(phrase) ? "an" : "a";
    const controls = m[3] ? (m[3].trim() === "you control" ? " you control" : " an opponent controls") : "";
    const single = parseTriggerCondition(`${article} ${phrase}${controls} enters`);
    if (single?.on === "enters") return { ...single, batched: true };
    return null;
  }
  if (/^~ dies$/i.test(t)) return { on: "dies", self: true, others: false, whose: "you" };
  if ((m = /^one or more other creatures( you control| an opponent controls)? die$/i.exec(t))) {
    const controls = (m[1] ?? "").trim().toLowerCase();
    return { on: "dies", self: false, others: true, whose: controls === "you control" ? "you" : controls ? "opponent" : "any", batched: true };
  }
  // Prowess of the Fair : « another nontoken Elf is put into your graveyard from the battlefield » (mourir, côté propriétaire).
  if ((m = /^(another|an?) ((?:(?:nontoken|legendary) )*)(creature|[A-Z][a-z]+) is put into your graveyard from the battlefield$/.exec(t))) {
    const adj = (m[2] ?? "").trim().split(/\s+/);
    return {
      on: "dies",
      self: false,
      others: m[1] === "another",
      whose: "you",
      ...(m[3] !== "creature" ? { subtype: m[3]! } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
    };
  }
  // Skemfar Avenger : « another nontoken Elf or Berserker you control dies ».
  if ((m = /^(another|an?) ((?:(?:nontoken|legendary) )*)([A-Z][a-z]+) or ([A-Z][a-z]+)( you control| an opponent controls)? dies$/.exec(t))) {
    const controls = (m[5] ?? "").trim().toLowerCase();
    const adj = (m[2] ?? "").trim().split(/\s+/);
    return {
      on: "dies",
      self: false,
      others: true,
      whose: controls === "you control" ? "you" : controls ? "opponent" : "any",
      subtypes: [m[3]!, m[4]!],
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
    };
  }
  if ((m = /^(~ or another|another|an?) ((?:(?:nontoken|legendary) )*)(creature|[A-Z][a-z]+)( you control| an opponent controls)? dies$/.exec(t))) {
    const controls = (m[4] ?? "").trim().toLowerCase();
    const who: Whose = controls === "you control" ? "you" : controls ? "opponent" : "any";
    const adj = (m[2] ?? "").trim().split(/\s+/);
    return {
      on: "dies",
      self: m[1]!.startsWith("~"),
      others: true,
      whose: who,
      ...(m[3] !== "creature" ? { subtype: m[3]! } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
    };
  }
  if ((m = /^(you|an opponent|a player) draws? a card$/i.exec(t))) return { on: "draw", whose: whose(m[1]!)! };
  if ((m = /^(an opponent|a player) draws? a card except the first one they draw in each of their draw steps$/i.exec(t))) {
    return { on: "draw", whose: whose(m[1]!)!, exceptFirstInDrawStep: true };
  }
  if ((m = /^(you|an opponent|a player) draws? (?:your|their|his or her) (second|third) card each turn$/i.exec(t))) {
    return { on: "draw", whose: whose(m[1]!)!, nth: m[2]!.toLowerCase() === "second" ? 2 : 3 };
  }
  if ((m = /^(you|an opponent|a player) gains? life( for the first time each turn)?$/i.exec(t))) return { on: "lifeGain", whose: whose(m[1]!)!, ...(m[2] ? { nth: 1 } : {}) };
  if ((m = /^(you|an opponent|a player) loses? life( for the first time each turn)?$/i.exec(t))) return { on: "lifeLoss", whose: whose(m[1]!)!, ...(m[2] ? { nth: 1 } : {}) };
  // Liliana's Caress, Necropotence : « Whenever an opponent discards a card ».
  if ((m = /^(you|an opponent|a player) discards? a card$/i.exec(t))) return { on: "discarded", whose: whose(m[1]!)! };
  // « you discard a land card » (Green Goblin) : la carte défaussée a ce type.
  if ((m = /^(you|an opponent|a player) discards? an? ((?:non)?(?:land|creature|artifact|enchantment|instant|sorcery)(?:, (?:non)?(?:land|creature|artifact|enchantment|instant|sorcery))*) card$/i.exec(t))) return { on: "discarded", whose: whose(m[1]!)!, cardType: m[2]!.toLowerCase() };
  // Recyclage (702.29) : recycler, c'est défausser ; « cycle or discard a card » ne se déclenche qu'une fois par recyclage, sur la défausse.
  if ((m = /^you cycle or discard (a|another) card$/i.exec(t))) return { on: "discarded", whose: "you", ...(m[1]!.toLowerCase() === "another" ? { notSelf: true } : {}) };
  if (/^you cycle another card$/i.test(t)) return { on: "cycled", whose: "you", self: false, notSelf: true };
  if (/^~ becomes monstrous$/i.test(t)) return { on: "monstrous" };
  // Recyclage (702.29d) : « When you cycle this card », « Whenever you cycle a card ».
  if ((m = /^a creature (you control|an opponent controls) connives$/i.exec(t))) return { on: "connived", whose: m[1]!.toLowerCase() === "you control" ? "you" : "opponent" };
  if ((m = /^(you|a player|an opponent) discovers?$/i.exec(t))) return { on: "discovered", whose: whose(m[1]!)! };
  if ((m = /^a creature (you control|an opponent controls) explores$/i.exec(t))) return { on: "explored", whose: m[1]!.toLowerCase() === "you control" ? "you" : "opponent" };
  if ((m = /^(you|a player|an opponent) manifests? dread$/i.exec(t))) return { on: "manifestedDread", whose: whose(m[1]!)! };
  if ((m = /^(you|a player|an opponent) investigates?$/i.exec(t))) return { on: "investigated", whose: whose(m[1]!)! };
  if (/^the ring tempts you$/i.test(t)) return { on: "ringTempted", whose: "you" };
  if (/^you venture into this room$/i.test(t)) return { on: "roomEntered" };
  if (/^you take the initiative$/i.test(t)) return { on: "tookInitiative", whose: "you" };
  if (/^an opponent loses life during your turn$/i.test(t)) return { on: "speedTrigger" };
  if (/^one or more creatures a player controls deal combat damage to you$/i.test(t)) return { on: "initiativeHit" };
  if (/^you complete a dungeon$/i.test(t)) return { on: "dungeonCompleted", whose: "you" };
  if (/^you choose a creature as your ring-bearer$/i.test(t)) return { on: "ringTempted", whose: "you", chosen: true };
  // Wyll, Barbarian Class : « Whenever you roll one or more dice » ; « Whenever you roll a die » (un seul dé est lancé à la fois par le moteur).
  if (/^you roll (?:one or more dice|a die)$/i.test(t)) return { on: "diceRolled", whose: "you" };
  if ((m = /^you roll an? (\d+) or higher$/i.exec(t))) return { on: "diceRolled", whose: "you", min: parseInt(m[1]!, 10) };
  if ((m = /^you (clash(?: and win)?|win a clash)$/i.exec(t))) return { on: "clashed", whose: "you", ...(/win/i.test(m[1]!) ? { won: true } : {}) };
  if ((m = /^(you|a player|an opponent) surveils?( for the first time each turn)?$/i.exec(t))) return { on: "surveilled", whose: whose(m[1]!)!, ...(m[2] ? { first: true } : {}) };
  if (/^an ability of (?:equipped|enchanted) creature is activated$/i.test(t)) return { on: "activated", whose: "any", attachedHost: true };
  if ((m = /^(you|a player|an opponent) activates? an ability( of an artifact)?$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, ...(m[2] ? { artifact: true } : {}) };
  if ((m = /^(you|a player|an opponent) activates? an ability with \{X\} in its activation cost$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, hasX: true };
  // Jaya's Phoenix, Repeated Reverberation : « you activate a loyalty ability » ; Leori : « you activate an ability of a Jace planeswalker ».
  if ((m = /^(you|a player|an opponent) activates? a loyalty ability$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, loyalty: true };
  if ((m = /^(you|a player|an opponent) activates? an ability of an? ([A-Z][a-z'-]+) planeswalker$/.exec(t.charAt(0).toLowerCase() + t.slice(1)))) return { on: "activated", whose: whose(m[1]!)!, planeswalkerType: m[2]! };
  if ((m = /^(you|a player|an opponent) cycles? (~|this card|a card)$/i.exec(t))) return { on: "cycled", whose: whose(m[1]!)!, self: !/^a card$/i.test(m[2]!) };
  if (/^damage is dealt to one of the chosen players$/i.test(t)) return { on: "playerDamaged", chosen: true };
  if (/^damage that would be dealt to you is prevented$/i.test(t)) return { on: "youPrevented" };
  if (/^enchanted player is attacked$/i.test(t)) return { on: "enchantedPlayerAttacked" };
  if (/^you're dealt damage$/i.test(t)) return { on: "youDealt" };
  // Bloodchief Ascension : « a card is put into an opponent's graveyard from anywhere ».
  // Skola Grovedancer : « a land card is put into your graveyard from anywhere » ; Measure of Wickedness : « another card ».
  if ((m = /^(a|another|an? (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker)) card is put into (your|an opponent's|a player's) graveyard from anywhere$/i.exec(t))) {
    const head = m[1]!.toLowerCase();
    const type = /^an? (\w+)$/.exec(head)?.[1];
    return { on: "toGraveyard", whose: m[2]!.toLowerCase() === "your" ? "you" : m[2]!.toLowerCase() === "a player's" ? "any" : "opponent", ...(type && type !== "a" ? { cardType: type } : {}), ...(head === "another" ? { notSelf: true } : {}) };
  }
  // Dennick, Pious Apparition : « one or more creature cards are put into graveyards from anywhere » (avec « triggers only once each turn » : une fois par tour suffit).
  if ((m = /^one or more (land|creature|artifact|enchantment|instant|sorcery|planeswalker) cards are put into graveyards from anywhere$/i.exec(t))) return { on: "toGraveyard", whose: "any", cardType: m[1]!.toLowerCase(), batched: true };
  if (/^~ is put into a graveyard from anywhere$/i.test(t)) return { on: "toGraveyard", whose: "any", selfOnly: true };
  if ((m = /^a card is put into (your|an opponent's|a player's) graveyard from anywhere$/i.exec(t))) {
    return { on: "toGraveyard", whose: m[1]!.toLowerCase() === "your" ? "you" : m[1]!.toLowerCase() === "a player's" ? "any" : "opponent" };
  }
  if ((m = /^(you|an opponent|a player) plays? a land$/i.exec(t))) return { on: "landPlayed", whose: whose(m[1]!)! };
  if (/^you cast ~$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true };
  if (/^you cast ~ from anywhere other than exile$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true, notFromExile: true };
  // Ancestral Communion : « When you cast this spell while you control your commander ».
  if (/^you cast ~ while you control your commander$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true, whileCommander: true };
  // Magecraft (Archmage Emeritus…) : « you cast or copy an instant or sorcery spell ».
  if ((m = /^(you|an opponent|a player) (?:cast or copy|casts or copies) (.+)$/i.exec(t))) {
    const filter = parseCastFilter(m[2]!);
    if (filter) return { on: "cast", whose: whose(m[1]!)!, orCopy: true, ...filter };
  }
  if ((m = /^(you|an opponent|a player) casts? (.+)$/i.exec(t))) {
    const filter = parseCastFilter(m[2]!);
    if (filter) return { on: "cast", whose: whose(m[1]!)!, ...filter };
  }
  if ((m = /^(you|an opponent|a player) plays? a legendary land$/i.exec(t))) return { on: "landPlayed", whose: whose(m[1]!)!, legendary: true };
  // Black Bolt : « ~ becomes the target of a spell or ability an opponent controls ».
  if (/^~ becomes the target of a spell or ability an opponent controls$/i.test(t)) return { on: "targeted" };
  if (/^~ becomes blocked(?: by one or more creatures)?$/i.test(t)) return { on: "becomesBlocked" };
  if ((m = /^an? (creature|[A-Z][a-z]+) you control becomes blocked$/.exec(t))) return { on: "becomesBlocked", whose: "you", ...(m[1] !== "creature" ? { subtype: m[1]! } : {}) };
  if (/^~ becomes blocked by an? (?:creature|[a-z]+ creature)$/i.test(t) && /by a creature$/i.test(t)) return { on: "becomesBlockedBy" };
  // Rot Wolf : « a creature dealt damage by ~ this turn dies ».
  if (/^a creature dealt damage by ~ this turn dies$/i.test(t)) return { on: "dies", self: false, others: true, whose: "any", damagedBySelf: true };
  if (/^~ blocks or becomes blocked$/i.test(t)) return { on: "combat", attacks: false, blocks: true, orBecomesBlocked: true };
  if (/^~ blocks or becomes blocked by an? creature$/i.test(t)) return { on: "combat", attacks: false, blocks: true, orBecomesBlockedBy: true };
  // Exalted (702.83) : « a creature you control attacks alone ».
  if (/^a creature you control attacks alone$/i.test(t)) return { on: "attack", whose: "you", alone: true };
  // Flanking (702.25) : « ~ becomes blocked by a creature without flanking ».
  if ((m = /^~ becomes blocked by a creature without (flanking)$/i.exec(t))) return { on: "becomesBlockedBy", withoutKeyword: m[1]!.toLowerCase() };
  if (/^~ attacks alone$/i.test(t)) return { on: "combat", attacks: true, blocks: false, alone: true };
  // Battalion (Boros Elite…) : « ~ and at least two other creatures attack ».
  if ((m = /^~ and at least (one|two|three|four|five) other creatures attack$/i.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, withOthers: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  }
  // « ~ blocks a creature with flying » (Welkin Tern…).
  if ((m = /^~ blocks an? (?:creature|(flying|first strike|trample|haste|menace|vigilance|deathtouch|lifelink|reach|shadow|fear|intimidate|horsemanship) creature)(?: with (flying|first strike|trample|haste|menace|vigilance|deathtouch|lifelink|reach|shadow|fear|intimidate|horsemanship))?$/i.exec(t))) {
    const kw = (m[1] ?? m[2])?.toLowerCase();
    return { on: "combat", attacks: false, blocks: true, ...(kw ? { blocksKeyword: kw } : {}) };
  }
  if ((m = /^~ (attacks|blocks|attacks or blocks)$/i.exec(t))) {
    const what = m[1]!.toLowerCase();
    return { on: "combat", attacks: what.includes("attacks"), blocks: what.includes("blocks") };
  }
  if (/^~ exploits a creature$/i.test(t)) return { on: "exploits" };
  if (/^a creature you control exploits a creature$/i.test(t)) return { on: "exploits", yours: true };
  // Épuiser (701.43) : « You may exert ~ as it attacks. When you do, … » (réécrit), « Whenever you exert a creature ».
  if (/^~ is exerted$/i.test(t)) return { on: "exerted", self: true };
  if (/^you exert a creature$/i.test(t)) return { on: "exerted", whose: "you" };
  // Monarque : « Whenever ~ attacks the monarch » (capacité donnée par Okoye), « equipped creature attacks the monarch » (The Spear of Bashenga).
  if ((m = /^(~|equipped creature) attacks the monarch$/i.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, defender: "monarch", ...(m[1] === "~" ? {} : { anyCreature: true, attached: true }) };
  }
  // Namor : « ~ attacks a player who has more life than you ».
  if (/^~ attacks a player who has more life than you$/i.test(t)) return { on: "combat", attacks: true, blocks: false, defender: "moreLife" };
  // Détrôner (702.105a).
  if (/^~ attacks the player with the most life or tied for most life$/i.test(t)) return { on: "combat", attacks: true, blocks: false, defender: "mostLife" };
  if (/^~ attacks while saddled$/i.test(t)) return { on: "combat", attacks: true, blocks: false, saddled: true };
  if (/^~ attacks with another creature with greater power$/i.test(t)) return { on: "combat", attacks: true, blocks: false, withGreaterPower: true };
  if (/^a creature attacks one of your opponents$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "opponent" };
  if (/^your commander enters(?: the battlefield)?$/i.test(t)) return { on: "enters", self: false, another: false, creature: false, whose: "you", commander: true };
  if (/^~ becomes untapped$/i.test(t)) return { on: "untapped" };
  if (/^~ becomes untapped during your untap step$/i.test(t)) return { on: "untapped", untapStep: true };
  if (/^the last time counter is removed from ~$/i.test(t)) return { on: "timeCounter" };
  if (/^you discard ~ this way$/i.test(t)) return { on: "madness" };
  if (/^you reveal ~ this way$/i.test(t)) return { on: "miracle" };
  if (/^~ transforms(?: into ~)?$/i.test(t)) return { on: "transformed" };
  if (/^day becomes night or night becomes day$/i.test(t)) return { on: "dayNight" };
  if (/^~ mutates$/i.test(t)) return { on: "mutated" };
  if (/^~ is turned face up$/i.test(t)) return { on: "turnedFaceUp", whose: "you", self: true };
  if ((m = /^a permanent (you control|an opponent controls) is turned face up$/i.exec(t))) return { on: "turnedFaceUp", whose: /^you/i.test(m[1]!) ? "you" : "opponent" };
  if ((m = /^you have (\d+) or more life$/i.exec(t))) return { on: "lifeAtLeast", amount: parseInt(m[1]!, 10) };
  // Garruk Relentless : « When Garruk has two or fewer loyalty counters on him » (déclencheur d'état, 603.8).
  if ((m = /^~ has (\w+ or (?:fewer|more)) ([^ ]+) counters on (?:him|her|it)$/i.exec(t))) {
    const cond = parseStaticCondition(`it has ${m[1]!} ${m[2]!} counters on it`);
    if (cond && cond.kind === "selfCounters") return { on: "stateHolds", condition: cond };
  }
  // Merchant Ship, Drop of Honey : « you control no Islands », « there are no creatures on the battlefield » (déclencheur d'état, 603.8).
  if (/^(?:you control no |there are no )/i.test(t)) {
    const cond = parseStaticCondition(t);
    if (cond && cond.kind === "count") return { on: "stateHolds", condition: cond };
  }
  if (/^~ becomes tapped$/i.test(t)) return { on: "tapped", whose: "any", types: [], self: true };
  if (/^you tap ~ for mana$/i.test(t)) return { on: "tapped", whose: "any", types: [], self: true, forMana: true };
  if ((m = /^an? (artifact|creature|land|permanent) (you control|an opponent controls)?\s*becomes tapped$/i.exec(t))) {
    return { on: "tapped", whose: m[2] ? (/^you/i.test(m[2]) ? "you" : "opponent") : "any", types: m[1]!.toLowerCase() === "permanent" ? [] : [m[1]!.toLowerCase()] };
  }
  if ((m = /^~ becomes level (\d+)$/i.exec(t))) return { on: "classLevel", level: parseInt(m[1]!, 10) };
  if ((m = /^~ becomes crewed( for the first time each turn)?$/i.exec(t))) return { on: "crewed", ...(m[1] ? { first: true } : {}) };
  if (/^a creature attacks you(?: or a planeswalker you control)?$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "you" };
  if ((m = /^a creature with (flying|trample|menace|haste|first strike|deathtouch) attacks you(?: or a planeswalker you control)?$/i.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "you", keyword: m[1]!.toLowerCase() };
  }
  // MacCready, Lamplight Mayor : « a creature with power 4 or greater attacks you » (une créature filtrée qui attaque ce joueur).
  if ((m = /^an? (.+?) attacks you(?: or a planeswalker you control)?$/i.exec(t)) && !/\b(?:opponent|player)\b/i.test(m[1]!)) {
    const f = parsePermanentFilterText(m[1]!);
    if (f && f.types.length === 1 && f.types[0] === "creature" && !f.controller) return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "you", filter: f };
  }
  if (/^equipped creature attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, attached: true };
  // Razorfield Ripper : « this creature or equipped creature attacks » (« it » : la créature qui attaque).
  if (/^~ or equipped creature attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, attached: true, orSelf: true };
  if (/^you attack$/i.test(t)) return { on: "attack", whose: "you" };
  if (/^one or more creatures attack one of your opponents or a planeswalker they control$/i.test(t)) return { on: "attack", whose: "any", perOpponentDefender: true };
  if (/^you attack a player$/i.test(t)) return { on: "attackPlayer", whose: "you" };
  if (/^you fully unlock a room$/i.test(t)) return { on: "fullyUnlocked", whose: "you" };
  if (/^one or more vehicles you control attack$/i.test(t)) return { on: "attack", whose: "you", vehicles: true };
  // Akki Battle Squad : « Whenever one or more modified creatures you control attack ».
  if (/^one or more modified creatures you control attack$/i.test(t)) return { on: "attack", whose: "you", modified: true };
  if (/^you attack with your commander$/i.test(t)) return { on: "attack", whose: "you", commander: true };
  if ((m = /^you attack with one or more (.+)$/i.exec(t)) && !/commander/i.test(m[1]!)) {
    const f = parsePermanentFilterText(m[1]!);
    if (f) return { on: "attack", whose: "you", attackersWith: f };
  }
  if (/^an opponent attacks one or more planeswalkers you control$/i.test(t)) return { on: "attack", whose: "opponent", yourPlaneswalkers: true };
  if ((m = /^(an opponent|a player) attacks you(?: and\/or planeswalkers you control)? with (two|three|four|five) or more creatures$/i.exec(t))) {
    return { on: "attack", whose: whose(m[1]!)!, defender: "you", min: NUMBER_WORDS[m[2]!.toLowerCase()]! };
  }
  if ((m = /^one or more creatures (an opponent controls|you control) attack you and aren't blocked$/i.exec(t)) && /opponent/i.test(m[1]!)) {
    return { on: "unblocked", whose: "opponent" };
  }
  if (/^a player other than ~'s owner controls it$/i.test(t)) return { on: "controlledByNonOwner" };
  if (/^you lose control of ~$/i.test(t)) return { on: "lostControl" };
  if (/^~ exiles a card this way$/i.test(t)) return { on: "replacedExile" };
  if ((m = /^(a player|an opponent) loses the game$/i.exec(t))) return { on: "playerLost", whose: whose(m[1]!)! };
  if ((m = /^you sacrifice an? (nontoken )?(\w+)(?: or (?:an? )?([A-Z]\w+))?$/i.exec(t))) {
    const what = m[2]!.toLowerCase();
    return { on: "sacrificed", whose: "you", nontoken: !!m[1], ...(what === "permanent" ? {} : { subtype: m[2]! }), ...(m[3] ? { orSubtype: m[3] } : {}) };
  }
  if ((m = /^one or more ([a-z]+) counters are removed from ~$/i.exec(t))) return { on: "countersRemoved", kind: m[1]!.toLowerCase() };
  if ((m = /^an? ([a-z]+) counter is removed from ~( while it's exiled)?$/i.exec(t))) return { on: "countersRemoved", kind: m[1]!.toLowerCase(), perCounter: true, ...(m[2] ? { exiled: true } : {}) };
  if ((m = /^one or more (other )?permanents phase out$/i.exec(t))) return { on: "massZone", what: "phasedOut", others: !!m[1] };
  if ((m = /^one or more (other )?cards are put into exile from anywhere$/i.exec(t))) return { on: "massZone", what: "exiled", others: !!m[1] };
  if (/^~ is dealt damage$/i.test(t)) return { on: "damaged" };
  // Donna Noble (âme liée) : « ~ or a creature it's paired with is dealt damage ».
  if (/^~ or a creature it's paired with is dealt damage$/i.test(t)) return { on: "damaged", orPaired: true };
  // Wall of Essence : « ~ is dealt combat damage » ; Frozen Solid, Fiendlash : « enchanted / equipped creature is dealt damage ».
  if ((m = /^(~|enchanted creature|equipped creature) is dealt (combat )?damage$/i.exec(t))) {
    return { on: "damaged", ...(m[1] !== "~" ? { attached: true } : {}), ...(m[2] ? { combat: true } : {}) };
  }
  if (/^~ is dealt damage for the first time each turn$/i.test(t)) return { on: "damaged", first: true };
  // Midnight Clock : « the twelfth hour counter ».
  if ((m = /^the (second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) (\+1\/\+1|-1\/-1|[a-z]+) counter is put on ~$/i.exec(t))) {
    return { on: "countersPut", kind: m[2]!.toLowerCase(), nth: ["", "", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"].indexOf(m[1]!.toLowerCase()) };
  }
  if ((m = /^one or more counters are put on ~( for the first time each turn)?$/i.exec(t))) return { on: "countersPut", kind: "*", ...(m[1] ? { firstEachTurn: true } : {}) };
  if ((m = /^one or more (\+1\/\+1|-1\/-1|[a-z]+) counters are put on ~( for the first time each turn)?$/i.exec(t))) return { on: "countersPut", kind: m[1]!.toLowerCase(), ...(m[2] ? { firstEachTurn: true } : {}) };
  if ((m = /^you put one or more (\+1\/\+1|-1\/-1) counters on a creature( you control)?$/i.exec(t))) return { on: "countersPut", kind: m[1]!, byYouOnAny: true, ...(m[2] ? { yours: true } : {}) };
  if ((m = /^you put one or more ([a-z]+) counters on a permanent you control$/i.exec(t))) return { on: "countersPut", kind: m[1]!.toLowerCase(), byYouOnPermanent: true, yours: true };
  if (/^you put one or more counters on another creature$/i.test(t)) return { on: "countersPut", kind: "*", byYouOnOther: true };
  // Nelly Borca : « one or more creatures an opponent controls deal combat damage to one or more of your opponents » : une fois par contrôleur (603.2c).
  if (/^one or more creatures an opponent controls deal combat damage to one or more of your opponents$/i.test(t)) {
    return { on: "combatDamage", self: false, creature: "opponent", player: "opponent", batched: true, perController: true };
  }
  if ((m = /^one or more creatures you control(?: with base power (\d+))? deal combat damage to a player$/i.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: "any", batched: true, ...(m[1] ? { basePower: parseInt(m[1], 10) } : {}) };
  }
  // The Beast, Deathless Prince : « a creature deals combat damage to its owner ».
  if (/^a creature deals combat damage to its owner$/i.test(t)) return { on: "combatDamage", self: false, creature: "any", player: "any", toOwner: true };
  // The Rani : « a goaded creature deals combat damage to one of your opponents ».
  if ((m = /^a goaded creature deals combat damage to (a player|an opponent|one of your opponents)$/i.exec(t))) {
    return { on: "combatDamage", self: false, creature: "any", player: m[1] === "a player" ? "any" : "opponent", goaded: true };
  }
  // Jocasta : « your commander deals combat damage to a player ».
  if ((m = /^your commander deals combat damage to (a player|an opponent|one of your opponents)$/i.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: m[1] === "a player" ? "any" : "opponent", commander: true };
  }
  // Cosima (Omenkeel) : « a Vehicle you control deals combat damage to a player ».
  if ((m = /^a Vehicle you control deals combat damage to (a player|an opponent|one of your opponents)$/.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: m[1] === "a player" ? "any" : "opponent", types: ["vehicle"] };
  }
  // « ~ », « equipped creature », « a nontoken creature you control », « an artifact creature you control », « a creature token you control »…
  if ((m = /^(~|equipped creature|enchanted creature|an? ((?:(?:nontoken|token|legendary|artifact|modified) )*)creature( token)?( you control| an opponent controls)?(?: with (deathtouch|flying|trample|lifelink|infect|menace|first strike|double strike|haste|vigilance|reach))?) deals? (combat )?damage to (a player|an opponent|one of your opponents|you)$/.exec(t))) {
    const who = m[1]!.replace(/ with [a-z ]+$/, "");
    const to = m[7]!.toLowerCase();
    const adj = (m[2] ?? "").trim().split(/\s+/);
    const token = adj.includes("token") || !!m[3];
    if (token && adj.includes("nontoken")) return null;
    return {
      on: "combatDamage",
      self: who === "~",
      creature: who.endsWith("you control") ? "you" : who.endsWith("opponent controls") ? "opponent" : "any",
      player: to === "a player" ? "any" : to === "you" ? "you" : "opponent",
      ...(/^(?:equipped|enchanted) /.test(who) ? { attached: true } : {}),
      ...(!m[6] ? { anyDamage: true } : {}),
      ...(m[5] ? { keyword: m[5].toLowerCase() } : {}),
      ...(token ? { token: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("artifact") ? { types: ["artifact"] } : {}),
      ...(adj.includes("modified") ? { modified: true } : {}),
    };
  }
  // Blessures infligées par une source, quel que soit le destinataire (ou vers une créature, un joueur ou un planeswalker…) : une fois par source (603.2c).
  if ((m = /^(~|equipped creature|enchanted creature|a source you control|a noncreature source you control) deals (combat |noncombat )?damage(?: to (a creature|a player or planeswalker|a player or battle|an opponent))?$/i.exec(t))) {
    const who = m[1]!.toLowerCase();
    const kind = (m[2] ?? "").trim().toLowerCase();
    const to = (m[3] ?? "").toLowerCase();
    // « a source you control deals damage to an opponent » sans « noncombat » : déjà lu par les blessures à un joueur pour une créature ; ici toutes les sources.
    return {
      on: "dealsDamage",
      by: who === "~" ? "self" : who.endsWith("creature") ? "attached" : "yours",
      ...(who.startsWith("a noncreature") ? { noncreature: true } : {}),
      ...(kind === "combat" ? { combat: true } : kind === "noncombat" ? { noncombat: true } : {}),
      ...(to === "a creature" ? { to: "creature" as const } : to === "an opponent" ? { to: "opponent" as const } : to === "a player or planeswalker" ? { to: "playerOrPlaneswalker" as const } : to === "a player or battle" ? { to: "playerOrBattle" as const } : {}),
    };
  }
  // Quilled Greatwurm : « a creature you control deals combat damage during your turn » (à n'importe quel destinataire, une fois par créature, 603.2c).
  if ((m = /^a creature you control deals (combat )?damage( during your turn)?$/i.exec(t))) {
    return { on: "dealsDamage", by: "yours", creature: true, ...(m[1] ? { combat: true } : {}), ...(m[2] ? { yourTurn: true } : {}) };
  }
  // Chandra's Spitfire : « an opponent is dealt noncombat damage » (une fois par adversaire blessé).
  if ((m = /^an opponent is dealt (combat |noncombat )?damage$/i.exec(t))) {
    const kind = (m[1] ?? "").trim().toLowerCase();
    return { on: "dealsDamage", by: "any", to: "opponent", ...(kind === "combat" ? { combat: true } : kind === "noncombat" ? { noncombat: true } : {}) };
  }
  // Desecrated Tomb : « one or more creature cards leave your graveyard » ; Murktide Regent : « an instant or sorcery card leaves your graveyard ».
  if ((m = /^(one or more|an?) (?:((?:artifact|creature|enchantment|instant|sorcery|land|planeswalker|battle|kindred)(?:(?:,| and\/or| or|, and\/or|, or) (?:artifact|creature|enchantment|instant|sorcery|land|planeswalker|battle|kindred))*) )?cards? leaves? your graveyard$/i.exec(t))) {
    const types = m[2] ? m[2].toLowerCase().split(/,? (?:and\/or|or) |, /) : [];
    return { on: "leftGraveyard", batched: m[1]!.toLowerCase() === "one or more", ...(types.length > 0 ? { types } : {}) };
  }
  if ((m = /^you expend (\d+)$/i.exec(t))) return { on: "expend", n: parseInt(m[1]!, 10) };
  if (/^~ leaves the battlefield$/i.test(t)) return { on: "leaves" };
  if (/^a creature other than ~ is exiled from the battlefield$/i.test(t)) return { on: "leaves", to: ["exile"], others: true };
  if ((m = /^a creature with an? ([a-z+\/0-9-]+) counter on it (dies|is put into exile|dies or is put into exile)$/i.exec(t))) {
    const what = m[2]!.toLowerCase();
    const to: Zone[] = [...(what.includes("dies") ? (["graveyard"] as Zone[]) : []), ...(what.includes("exile") ? (["exile"] as Zone[]) : [])];
    return { on: "leaves", to, others: true, counter: m[1]!.toLowerCase() };
  }
  if (/^~ becomes unattached from a permanent$/i.test(t)) return { on: "unattached" };
  // Rancor : « When this Aura is put into a graveyard from the battlefield ».
  if (/^~ is put into a graveyard from the battlefield$/i.test(t)) return { on: "leaves", to: ["graveyard"] };
  if ((m = /^(?:enchanted (?:permanent|creature)|equipped creature) (dies|is put into exile|dies or is put into exile|leaves the battlefield)$/i.exec(t))) {
    const what = m[1]!.toLowerCase();
    const to: Zone[] = what.startsWith("leaves") ? [] : [...(what.includes("dies") ? (["graveyard"] as Zone[]) : []), ...(what.includes("exile") ? (["exile"] as Zone[]) : [])];
    return { on: "leaves", enchanted: true, ...(to.length > 0 ? { to } : {}) };
  }
  // Sphinx of the Second Sun : « At the beginning of each of your postcombat main phases » (chaque phase principale après un combat).
  if ((m = /^the beginning of (?:each of )?(your|each player's|each opponent's) postcombat main phases?$/i.exec(t))) return { on: "step", step: "main2", whose: whose(m[1]!)! };
  if ((m = /^the beginning of (your|each|each player's|each opponent's) (?:first|precombat) main phase$/i.exec(t))) {
    return { on: "step", step: "main1", whose: whose(m[1]!)! };
  }
  if (/^the beginning of combat on your turn$/i.test(t)) return { on: "step", step: "beginCombat", whose: "you" };
  if (/^the beginning of each combat$/i.test(t)) return { on: "step", step: "beginCombat", whose: "any" };
  // Kytheon, Hero of Akros : « At end of combat, … » (l'étape de fin de combat de chaque tour, 511).
  if (/^end of combat$/i.test(t)) return { on: "step", step: "endCombat", whose: "any" };
  // Rose, Cutthroat Raider : « At end of combat on your turn, … ».
  if (/^end of combat on your turn$/i.test(t)) return { on: "step", step: "endCombat", whose: "you" };
  if (/^the beginning of enchanted player's first upkeep each turn$/i.test(t)) return { on: "step", step: "upkeep", whose: "any", enchanted: true, first: true };
  if (/^the beginning of enchanted player's upkeep$/i.test(t)) return { on: "step", step: "upkeep", whose: "any", enchanted: true };
  // Unstable Mutation, Cursed Land : « the upkeep of enchanted creature's controller ».
  if (/^the beginning of the upkeep of enchanted (?:creature|land|enchantment|artifact|permanent)'s controller$/i.test(t)) return { on: "step", step: "upkeep", whose: "any", attachedController: true };
  // Putrefax : « At the beginning of the end step » (celui de chaque tour).
  if (/^the beginning of the end step$/i.test(t)) return { on: "step", step: "end", whose: "any" };
  if ((m = /^the beginning of (your|each|each player's|each opponent's) (upkeep|draw step|end step)$/i.exec(t))) {
    const step = m[2]!.toLowerCase().startsWith("upkeep") ? "upkeep" : m[2]!.toLowerCase().startsWith("draw") ? "draw" : "end";
    return { on: "step", step, whose: whose(m[1]!)! };
  }
  // Conditions en pièces (dernier recours, sans changer une lecture existante) : le moment en fin de phrase, puis sujet × verbe.
  const during = splitDuring(t);
  if (during) {
    const base = parseTriggerCondition(during.base);
    return base && !base.during ? { ...base, during: during.during } : null;
  }
  return parseConditionPieces(t);
}

/**
 * Une ou plusieurs conditions : « you play a legendary land or cast a legendary
 * spell » (Shanid) donne deux déclencheurs au même effet.
 */
export function parseTriggerConditions(text: string): TriggerCondition[] | null {
  const single = parseTriggerCondition(text);
  if (single) return [single];
  // Orcish Bowmasters : « ~ enters and whenever an opponent draws a card except … ».
  const entersAnd = /^~ enters and whenever (.+)$/i.exec(text.trim());
  if (entersAnd) {
    const a = parseTriggerCondition("~ enters");
    const b = parseTriggerCondition(entersAnd[1]!);
    if (a && b) return [a, b];
  }
  // Kindred Discovery : « a creature you control of the chosen type enters or attacks ».
  const entersOrAttacks = /^(.+) enters or attacks$/i.exec(text.trim());
  if (entersOrAttacks) {
    const a = parseTriggerCondition(`${entersOrAttacks[1]} enters`);
    const b = parseTriggerCondition(`${entersOrAttacks[1]} attacks`);
    if (a && b) return [a, b];
  }
  // Warped Tusker : « you cast or cycle ~ ».
  if (/^you cast or cycle ~$/i.test(text.trim())) {
    const a = parseTriggerCondition("you cast ~");
    const b = parseTriggerCondition("you cycle ~");
    if (a && b) return [a, b];
  }
  // Staff of the Mind Magus : « you cast a blue spell or an Island you control enters ».
  const castOrEnters = /^(you cast .+? spell) or (an? .+ enters)$/i.exec(text.trim());
  if (castOrEnters) {
    const a = parseTriggerCondition(castOrEnters[1]!);
    const b = parseTriggerCondition(castOrEnters[2]!);
    if (a && b) return [a, b];
  }
  // Shrine of Boundless Growth : « the beginning of your upkeep and whenever you cast a green spell » ;
  // Necklace of Girion : « you cast a green spell and whenever a Forest you control enters » : deux déclencheurs au même effet.
  const twice = /^(.+?) and (?:whenever|when|at) (.+)$/i.exec(text.trim());
  if (twice) {
    const a = parseTriggerCondition(twice[1]!);
    const b = parseTriggerCondition(twice[2]!);
    if (a && b) return [a, b];
  }
  // Trouble in Pairs : « an opponent attacks you with two or more creatures, draws their second card each turn, or casts their second spell each turn » :
  // un même sujet, plusieurs verbes ; un déclencheur par verbe (événements distincts).
  const verbs = /^(you|an opponent|a player) ((?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?), ((?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?),? or ((?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) .+)$/i.exec(text.trim());
  if (verbs) {
    const parts = [verbs[2]!, verbs[3]!, verbs[4]!].map((v) => parseTriggerCondition(`${verbs[1]} ${v}`));
    if (parts.every((c): c is TriggerCondition => !!c)) return parts;
  }
  const both = /^(you|an opponent|a player) (plays? an? (?:legendary )?land) or (casts? .+)$/i.exec(text.trim());
  if (both) {
    const a = parseTriggerCondition(`${both[1]} ${both[2]}`);
    const b = parseTriggerCondition(`${both[1]} ${both[3]}`);
    if (a && b) return [a, b];
  }
  return null;
}

const cache = new Map<string, PermanentAbilities>();

/** Filtre d'un coût « unless you return / sacrifice … » : « non-Lair land », « untapped Island », « Forest »… */
function unlessFilter(text: string): PermanentFilter | null {
  let t = text.trim();
  let state: "untapped" | undefined;
  if (/^untapped /i.test(t)) {
    state = "untapped";
    t = t.slice(9);
  }
  const non = /^non-?([A-Z]\w+) (.+)$/.exec(t);
  const base = parsePermanentFilterText(non ? non[2]! : t);
  if (!base) return null;
  return { ...base, ...(state ? { state } : {}), ...(non ? { notSubtype: non[1]! } : {}) };
}

export interface Unless {
  payer: "event" | "you" | /** Kazuul : « unless that creature's controller pays » (le contrôleur de la créature de l'événement). */ "eventController";
  mana?: string;
  life?: number;
  discard?: number;
  /** « unless you discard a card at random » (Ogre Slumlord) : la carte est tirée au hasard dans la main, sans choix. */
  discardRandom?: boolean;
  /** « unless you discard a land card » : seule une carte de ce type convient. */
  discardType?: string;
  perAge?: boolean;
  /** Écho (702.30) : à la résolution, le permanent n'est plus « arrivé depuis le dernier entretien », qu'on ait payé ou non. */
  echo?: boolean;
  /** « {X}, where X is this creature's power » : X vaut la force de la source au moment de payer (Esper Sentinel). */
  xPower?: boolean;
  /** Darigaaz's Caldera : « unless you return a non-Lair land you control to its owner's hand » ; Rogue Elephant : « unless you sacrifice a Forest » (un permanent choisi par le payeur). */
  permanent?: { action: "return" | "sacrifice"; filter: PermanentFilter; another?: boolean };
  /** Rotting Giant : « unless you exile a card from your graveyard » (choix) ; `top` : Barrow Ghoul, « the top creature card of your graveyard » (automatique). */
  exileGraveyard?: { type?: string; top?: boolean };
  /** Junk Golem : « unless you remove a +1/+1 counter from it » (la source). */
  removeCounter?: string;
}

/** Coût de la garde (« ward {2} », « Ward—Pay 3 life. », « Ward—Discard a card. »), payé par le contrôleur du sort ; null sinon. */
export function parseWard(part: string): Unless | null {
  const p = part.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^ward ((?:\{[^}]+\})+)$/i.exec(p))) return { payer: "event", mana: m[1]! };
  if ((m = /^ward\s*[—-]\s*pay (\d+) life$/i.exec(p))) return { payer: "event", life: parseInt(m[1]!, 10) };
  if (/^ward\s*[—-]\s*discard a card$/i.test(p)) return { payer: "event", discard: 1 };
  return null;
}

/** Lit le corps d'une capacité déclenchée : ses effets, et si elle est facultative. */
function parseTriggerBody(text: string): { effects: SpellEffects; optional: boolean; payMana?: string; payLife?: number; unless?: Unless } | null {
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const bare = text.replace(/\.$/, "");
  // 603.12 : « [You may] sacrifice X. When you do, … » : la capacité réflexe n'existe que si le sacrifice a eu lieu (Ace, Grist, Heart-Piercer Manticore, terrains à cycle).
  // Aspiring Champion : « sacrifice it. If you do, … » vaut « sacrifice it. When you do, … » (le sacrifice de soi-même est un coût, 603.12 ; seulement pour la source).
  const bareSac = bare.replace(/^((?:you may )?sacrifice (?:~|it|this (?:land|creature|artifact|permanent|enchantment)))\. If you do, /i, "$1. When you do, ");
  const sacReflexive = /^(you may )?sacrifice (~|it|this (?:land|creature|artifact|permanent|enchantment)|another (.+?)|an? (.+?))\. When you do, (.+)$/i.exec(bareSac);
  if (sacReflexive) {
    const self = /^(~|it|this )/i.test(sacReflexive[2]!);
    const filterText = (sacReflexive[3] ?? sacReflexive[4])?.trim();
    const filter = self ? null : filterText ? parsePermanentFilterText(filterText) : null;
    if (self || filter) {
      const body = parseSpellEffects(cap(sacReflexive[5]!.replace(/\bthat creature's (power|toughness)\b/gi, "the sacrificed creature's $1")), "~");
      return {
        effects: {
          targets: [],
          effects: [
            self ? { type: "sacrificeSelf" } : { type: "sacrifice", filter: filter!, another: !!sacReflexive[3] },
            { type: "reflexive", afterCost: true, effects: { targets: body.targets, effects: body.effects, unknown: [] } },
          ],
          unknown: body.unknown,
        },
        optional: !!sacReflexive[1],
      };
    }
  }
  // Overseer of Vault 76 : « you may remove three quest counters from among permanents you control. When you do, … » (603.12 : réflexe seulement s'ils ont été retirés).
  const removeAmong = /^you may remove (two|three|four|five|\d+) ([a-z]+) counters from among permanents you control\. When you do, (.+)$/i.exec(bare);
  if (removeAmong) {
    const body = parseSpellEffects(cap(removeAmong[3]!), "~");
    const count = NUMBER_WORDS[removeAmong[1]!.toLowerCase()] ?? parseInt(removeAmong[1]!, 10);
    return { effects: { targets: [], effects: [{ type: "removeCountersAmong", kind: removeAmong[2]!.toLowerCase(), count, optional: true }, { type: "reflexive", afterCost: true, effects: { targets: body.targets, effects: body.effects, unknown: [] } }], unknown: body.unknown }, optional: false };
  }
  // Craig Boone : « put two quest counters on ~. When you do, … » : les marqueurs sont toujours posés, puis la capacité réflexe (603.12) choisit ses cibles.
  const counterReflexive = /^(put (?:a|an|one|two|three|four|\d+) [^.]+? counters? on ~)\. When you do, (.+)$/i.exec(bare);
  if (counterReflexive) {
    const first = parseSpellEffects(cap(counterReflexive[1]!), "~");
    const body = parseSpellEffects(cap(counterReflexive[2]!.replace(/\bon it\b/gi, "on ~")), "~");
    if (first.unknown.length === 0 && first.targets.length === 0) {
      return { effects: { targets: [], effects: [...first.effects, { type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] } }], unknown: body.unknown }, optional: false };
    }
  }
  // « you may discard a card. When you do, … » (Armix) : défausse, puis capacité réflexe.
  const discardReflexive = /^you may discard (?:a|one) card\. When you do, (.+)$/i.exec(bare);
  if (discardReflexive) {
    const body = parseSpellEffects(cap(discardReflexive[1]!), "~");
    return {
      effects: {
        targets: [],
        effects: [{ type: "discardChoose", count: 1 }, { type: "reflexive", afterCost: true, effects: { targets: body.targets, effects: body.effects, unknown: [] } }],
        unknown: body.unknown,
      },
      optional: true,
    };
  }
  // Rhystic Study : « you may draw a card unless that player pays {1} ».
  const unlessCtrl = /^(.+) unless that creature's controller pays ((?:\{[^}]+\})+)$/i.exec(bare);
  if (unlessCtrl && !/\bmay\b/i.test(unlessCtrl[1]!)) return { effects: parseSpellEffects(cap(unlessCtrl[1]!), "~"), optional: false, unless: { payer: "eventController", mana: unlessCtrl[2]! } };
  const unlessMay = /^you may (.+) unless that player pays ((?:\{[^}]+\})+)$/i.exec(bare);
  if (unlessMay) return { effects: parseSpellEffects(cap(unlessMay[1]!), "~"), optional: true, unless: { payer: "event", mana: unlessMay[2]! } };
  // Bloodchief Ascension : « you may have that player lose 2 life. If you do, you gain 2 life. » (accepter = lui faire perdre la vie).
  const haveLose = /^you may have (that player|target player|target opponent) lose (\d+) life\. If you do, you gain (\d+) life$/i.exec(bare);
  if (haveLose) return { effects: parseSpellEffects(`That player loses ${haveLose[2]!} life. You gain ${haveLose[3]!} life.`, "~"), optional: true };
  // Smothering Tithe : « that player may pay {2}. If the player doesn't, you create a Treasure token. »
  const tithe = /^that player may pay ((?:\{[^}]+\})+)\. If (?:the player|they) (?:doesn't|don't), (.+)$/i.exec(bare);
  if (tithe) return { effects: parseSpellEffects(cap(tithe[2]!), "~"), optional: false, unless: { payer: "event", mana: tithe[1]! } };
  // Solitary Confinement : « sacrifice ~ unless you discard a card ».
  const discard = /^(.+) unless you discard a card$/i.exec(bare);
  if (discard) return { effects: parseSpellEffects(cap(discard[1]!), "~"), optional: false, unless: { payer: "you", discard: 1 } };
  // « sacrifice it unless you discard a card at random », « … unless you discard a land card / a creature card ».
  const discardMore = /^(.+) unless you discard (?:a card (at random)|an? (land|creature|artifact|enchantment|instant|sorcery|planeswalker) card)$/i.exec(bare);
  if (discardMore && !/\bmay\b/i.test(discardMore[1]!)) {
    return {
      effects: parseSpellEffects(cap(discardMore[1]!.replace(/^(sacrifice|exile) it$/i, "$1 ~")), "~"),
      optional: false,
      unless: { payer: "you", discard: 1, ...(discardMore[2] ? { discardRandom: true } : { discardType: discardMore[3]!.toLowerCase() }) },
    };
  }
  // Darigaaz's Caldera, Rogue Elephant : « sacrifice it unless you return a non-Lair land you control to its owner's hand / sacrifice a Forest ».
  const unlessPerm = /^(.+?) unless you (return|sacrifice) (another |an? )(.+?)(?: you control)?(?: to its owner's hand)?$/i.exec(bare);
  if (unlessPerm && !/\bmay\b/i.test(unlessPerm[1]!)) {
    const filter = unlessFilter(unlessPerm[4]!);
    const eff = filter && parseSpellEffects(cap(unlessPerm[1]!), "~");
    if (filter && eff && eff.unknown.length === 0) {
      return {
        effects: eff,
        optional: false,
        unless: { payer: "you", permanent: { action: unlessPerm[2]!.toLowerCase() as "return" | "sacrifice", filter, ...(/^another/i.test(unlessPerm[3]!) ? { another: true } : {}) } },
      };
    }
  }
  // Barrow Ghoul, Rotting Giant : « sacrifice it unless you exile the top creature card of your graveyard / a card from your graveyard ».
  const unlessGy = /^(.+?) unless you exile (?:the top (creature|land|artifact|enchantment|instant|sorcery) card of your graveyard|a card from your graveyard)$/i.exec(bare);
  if (unlessGy && !/\bmay\b/i.test(unlessGy[1]!)) {
    const eff = parseSpellEffects(cap(unlessGy[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: "you", exileGraveyard: unlessGy[2] ? { type: unlessGy[2].toLowerCase(), top: true } : {} } };
  }
  // Junk Golem : « sacrifice it unless you remove a +1/+1 counter from it ».
  const unlessCounter = /^(.+?) unless you remove an? (\+1\/\+1|-1\/-1|\w+) counter from (?:it|~)$/i.exec(bare);
  if (unlessCounter && !/\bmay\b/i.test(unlessCounter[1]!)) {
    const eff = parseSpellEffects(cap(unlessCounter[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: "you", removeCounter: unlessCounter[2]!.toLowerCase() } };
  }
  // Sangrophage, Carnophage : « tap this creature unless you pay 2 life » (la vie se paie comme le mana, à la réponse).
  const unlessLife = /\.\s/.test(bare) ? null : /^(.+) unless (you|that player) pays? (\d+) life$/i.exec(bare);
  if (unlessLife) {
    const eff = parseSpellEffects(cap(unlessLife[1]!), "~");
    if (eff.unknown.length === 0) return { effects: eff, optional: false, unless: { payer: /^you$/i.test(unlessLife[2]!) ? "you" : "event", life: parseInt(unlessLife[3]!, 10) } };
  }
  // Une seule phrase : « … unless you pay {1} » (pas la dernière phrase d'un texte plus long, comme Ashling).
  const unlessPay = /\.\s/.test(bare) ? null : /^(.+) unless (?:you pay|that player pays|they pay) ((?:\{[^}]+\})+)(, where X is ~'s power)?$/i.exec(bare);
  // « each opponent … unless they pay » (Rishadan Cutpurse) : plusieurs payeurs, non géré ; « that player … unless they pay » : le joueur de l'événement.
  if (unlessPay && /unless they pay/i.test(bare) && !/\bthat player\b/i.test(unlessPay[1]!)) return null;
  if (unlessPay && (!unlessPay[3] || unlessPay[2] === "{X}")) {
    return {
      effects: parseSpellEffects(cap(unlessPay[1]!), "~"),
      optional: false,
      unless: { payer: /that player|they pay/i.test(text) ? "event" : "you", mana: unlessPay[2]!, ...(unlessPay[3] ? { xPower: true } : {}) },
    };
  }
  // « You may pay 2 life. If you do, … », « its controller may pay 1 life. If they do, they draw a card. »
  const life = /^(?:you|its controller) may pay (\d+) life\. If (?:you|they) do, (?:they )?(.+)$/i.exec(text);
  if (life) return { effects: parseSpellEffects(cap(life[2]!), "~"), optional: true, payLife: parseInt(life[1]!, 10) };
  // Miara : « you may pay {1} and 1 life. If you do, draw a card. »
  const payBoth = /^you may pay ((?:\{[^}]+\})+) and (\d+) life\. If you do, (.+)$/i.exec(text);
  if (payBoth) return { effects: parseSpellEffects(cap(payBoth[3]!), "~"), optional: true, payMana: payBoth[1]!, payLife: parseInt(payBoth[2]!, 10) };
  // Feather, Radiant Arbiter : « you may choose any number of other creatures that spell could target and pay {2} for each of those creatures. If you do,
  // for each of those creatures, copy that spell. The copy targets that creature. » : on paie {X}{X} (X créatures), puis on choisit les X créatures.
  if (/^you may choose any number of other creatures that spell could target and pay \{2\} for each of those creatures\. If you do, for each of those creatures, copy that spell\. The copy targets that creature\.?$/i.test(text)) {
    return { effects: { targets: [], effects: [{ type: "copyEventSpellPerCreature" }], unknown: [] }, optional: true, payMana: "{X}{X}" };
  }
  // Numa : « you may pay {X}{X}. When you do, distribute X +1/+1 counters among any number of target Elves. »
  const distribute = /^you may pay ((?:\{X\})+)\. When you do, distribute X (\+1\/\+1|-1\/-1|\w+) counters among any number of target (.+)$/i.exec(text);
  if (distribute) {
    const filter = parsePermanentFilterText(distribute[3]!.replace(/\.$/, ""));
    if (filter) {
      return { effects: { targets: [], effects: [{ type: "distributeCounters", filter, kind: distribute[2]!.toLowerCase() }], unknown: [] }, optional: true, payMana: distribute[1]! };
    }
  }
  // Well of Lost Dreams : X au plus égal à la quantité de l'événement.
  const payX = /^you may pay \{X\}, where X is less than or equal to the amount of life you (?:gained|lost)\. If you do, (.+)$/i.exec(text);
  if (payX) return { effects: parseSpellEffects(cap(payX[1]!), "~"), optional: true, payMana: "{X}" };
  // L'énergie se paie à la résolution (effet `payEnergy` de `parseSpellEffects`), pas comme du mana.
  const pay = /^you may pay (?:\{E\})+\./i.test(text) ? null : /^you may pay ((?:\{[^}]+\})+)\. If you do, (.+)$/i.exec(text);
  // Invisible Woman, The Thing : « you may pay {R}{G}{W}{U}. When you do, … » : capacité réflexe (603.12), cibles choisies après le paiement.
  const payReflexive = /^you may pay (?:\{E\})+\./i.test(text) ? null : /^you may pay ((?:\{[^}]+\})+)\. When you do, (.+)$/i.exec(text);
  if (payReflexive) {
    const body = parseSpellEffects(cap(payReflexive[2]!), "~");
    return {
      effects: { targets: [], effects: [{ type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] } }], unknown: body.unknown },
      optional: true,
      payMana: payReflexive[1]!,
    };
  }
  if (pay) return { effects: parseSpellEffects(cap(pay[2]!), "~"), optional: true, payMana: pay[1]! };
  // Risen Reef, Cream of the Crop, Selvala : des « may » au milieu du texte.
  const fixed = (effect: Effect, optional = false) => ({ effects: { targets: [], effects: [effect], unknown: [] }, optional });
  if (/^look at the top card of your library\. If it's a land card, you may put it onto the battlefield tapped\. If you don't put the card onto the battlefield, put it into your hand\.?$/i.test(text)) {
    return fixed({ type: "topLandOrHand" });
  }
  // Raiders' Karve : sinon le terrain reste sur la bibliothèque.
  if (/^look at the top card of your library\. If it's a land card, you may put it onto the battlefield tapped\.?$/i.test(text)) {
    return fixed({ type: "topLandOrHand", stays: true });
  }
  // N'Yami-Class Mother Ship : une carte de permanent du dessus peut aller sur le champ de bataille (sinon en main).
  if (/^look at the top card of your library\. If it's a permanent card, you may put it onto the battlefield\. If you don't put it onto the battlefield, put it into your hand\.?$/i.test(text)) {
    return fixed({ type: "topLandOrHand", permanent: true });
  }
  if (/^you may look at the top X cards of your library, where X is that creature's power\. If you do, put one of those cards on top of your library and the rest on the bottom of your library in any order\.?$/i.test(text)) {
    return fixed({ type: "lookTopKeepOne" }, true);
  }
  // Jodah : une cascade légendaire, par rapport au sort lancé (et non à la source).
  const cascade = /^exile cards from the top of your library until you exile a (legendary )?nonland card with lesser mana value\. You may cast that card without paying its mana cost\. Put the rest on the bottom of your library in a random order\.?$/i.exec(text);
  if (cascade) return fixed({ type: "cascade", ofEvent: true, ...(cascade[1] ? { legendary: true } : {}) });
  // Etali : la carte du dessus de chaque bibliothèque, ses sorts se lancent gratuitement.
  if (/^exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs\.?$/i.test(text)) {
    return fixed({ type: "exileTopEachCastFree" });
  }
  // Sylvan Library : piocher en plus, puis pour chacune des cartes choisies parmi celles piochées ce tour, payer des PV ou la remettre dessus.
  const library = /^you may draw (\w+) additional cards?\. If you do, choose (\w+) cards? in your hand drawn this turn\. For each of those cards, pay (\d+) life or put the card on top of your library\.?$/i.exec(text);
  const drawn = library ? NUMBER_WORDS[library[1]!.toLowerCase()] : undefined;
  const count = library ? NUMBER_WORDS[library[2]!.toLowerCase()] : undefined;
  if (library && drawn && count) {
    return {
      effects: { targets: [], effects: [{ type: "chooseDrawn", count, drawFirst: drawn }, { type: "payLifeOrTop", life: parseInt(library[3]!, 10) }], unknown: [] },
      optional: true,
    };
  }
  // Descendants' Fury : sacrifier une des créatures qui ont infligé les blessures, puis révéler jusqu'à une créature de même type.
  if (/^you may sacrifice one of them\. If you do, reveal cards from the top of your library until you reveal a creature card that shares a creature type with the sacrificed creature\. Put that card onto the battlefield and the rest on the bottom of your library in a random order\.?$/i.test(text)) {
    return fixed({ type: "sacrificeOneReveal" }, true);
  }
  // Greenwarden of Murasa, Cavalier of Thorns : « you may exile it. If you do, … ».
  const exileIt = /^you may exile it\. If you do, (.+)$/i.exec(text);
  if (exileIt) {
    const rest = parseSpellEffects(cap(exileIt[1]!), "~");
    return { effects: { ...rest, effects: [{ type: "exileEventCard" }, ...rest.effects] }, optional: true };
  }
  // Fury : 4 blessures réparties ; chaque choix de cible vaut 1 blessure (la même cible peut revenir).
  const divided = /^it deals (\d+) damage divided as you choose among any number of target creatures and\/or planeswalkers\.?$/i.exec(text);
  if (divided) {
    const n = parseInt(divided[1]!, 10);
    const spec = { label: "créature ou planeswalker (1 blessure par choix)", permanent: { types: ["creature", "planeswalker"], notTypes: [] }, upTo: true };
    return {
      effects: { targets: Array.from({ length: n }, () => spec), effects: Array.from({ length: n }, (_, i) => ({ type: "damage" as const, target: i, amount: 1 })), unknown: [] },
      optional: false,
    };
  }
  // Havoc Eater : une cible facultative par adversaire (quatre au plus).
  if (/^for each opponent, goad up to one target creature that opponent controls\. Put X \+1\/\+1 counters on ~, where X is the total power of creatures goaded this way\.?$/i.test(text)) {
    const spec = { label: "créature d'un adversaire (une par adversaire)", permanent: { types: ["creature"], notTypes: [], controller: "notYou" as const }, upTo: true };
    return { effects: { targets: [spec, spec, spec, spec], effects: [{ type: "goad", targets: [0, 1, 2, 3], countersFromPower: true }], unknown: [] }, optional: false };
  }
  if (/^its controller may draw a card if its power is greater than each other creature's power\.?$/i.test(text)) return fixed({ type: "drawIfGreatestPower" });
  // Odric, Lunarch Marshal : chaque mot-clé qu'a une de vos créatures est donné à toutes.
  const share = /^creatures you control gain ([a-z ]+) until end of turn if a creature you control has \1\. The same is true for (.+?)\.?$/i.exec(text);
  if (share) {
    const keywords = [share[1]!.toLowerCase(), ...keywordList(share[2]!)];
    if (keywords.every((k) => KEYWORD_HELP[k])) return fixed({ type: "shareKeywords", keywords });
  }
  // Fable of the Mirror-Breaker : « You may discard up to two cards. If you do, draw that many cards. » (le choix de défausser porte sur l'effet).
  if (/^you may discard up to \w+ cards?\. If you do, draw that many cards\.?$/i.test(text)) return { effects: parseSpellEffects(text, "~"), optional: false };
  // Smuggler's Copter : « you may draw a card. If you do, discard a card. » (filtrer : piocher puis défausser, au choix).
  if (/^you may draw a card\. If you do, discard a card\.?$/i.test(text)) return { effects: parseSpellEffects("Draw a card, then discard a card.", "~"), optional: true };
  // Duelist's Heritage : « you may have target attacking creature gain double strike until end of turn » (accepter = l'effet a lieu).
  const mayHave = /^you may have (target [^.]+?) (gain|get) ([^.]+)\.?$/i.exec(text);
  if (mayHave) return { effects: parseSpellEffects(cap(`${mayHave[1]!} ${mayHave[2]!.toLowerCase()}s ${mayHave[3]!}`), "~"), optional: true };
  // Voltstorm Angel : « you may pay {E}{E}. When you do, choose one — • … » : paiement à la résolution, puis capacité réflexe (603.12), modes compris.
  const energyReflex = /^you may pay ((?:\{E\})+)\. When you do, (choose (?:one|two|one or more|one or both)\b.+)$/is.exec(bare);
  if (energyReflex) {
    const body = parseSpellEffects(cap(energyReflex[2]!), "~");
    if (body.unknown.length === 0 && body.modes) {
      return { effects: { targets: [], effects: [{ type: "payEnergy", amount: energyReflex[1]!.length / 3 }, { type: "reflexive", afterCost: true, effects: body }], unknown: [] }, optional: false };
    }
  }
  // Démonstration (702.144a) : « you may copy it. If you do, choose an opponent to also copy it. »
  if (/^you may copy it\. If you do, choose an opponent to also copy it\.?$/i.test(text)) {
    return {
      effects: { targets: [], effects: [{ type: "copySpell" }, { type: "copySpell", chooseOpponent: true }], unknown: [] },
      optional: true,
    };
  }
  // Énergie : « you may pay {E}{E}. If you do, … », « you get {E}{E}, then you may pay eight {E}. When you do, … » : le paiement est un effet (`payEnergy`), choisi à la résolution.
  if (/\bmay pay (?:(?:\{E\})+|\w+ \{E\}|an amount of \{E\}[^.]*|one or more \{E\})\.|^you may tap X untapped /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.effects.some((e) => e.type === "payEnergy" || e.type === "tapUntappedX")) return { effects: parsed, optional: false };
  }
  // Amped Raptor : « … exile cards … until you exile a nonland card. You may cast that card by paying … {E} … » : l'offre de lancer est faite à la résolution.
  if (/\. You may cast that card (?:by paying|without paying)[^.]*\.?$/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.at(-1)?.type === "castThatExiledFree") return { effects: parsed, optional: false };
  }
  // Combustible Gearhulk : « target opponent may have you draw three cards. If the player doesn't, … » : le choix est celui de l'adversaire.
  if (/\btarget opponent may have you [^.]+\. If (?:the|that) player doesn't, /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "villainousChoice" && e.notVillainous)) return { effects: parsed, optional: false };
  }
  // Zimone, Mystery Unraveler : « … if this is the first time this ability has resolved this turn. Otherwise, you may turn a permanent you control face up. »
  // (le « may » est porté par l'effet, choisi à la résolution).
  if (/ if this is the first time this ability has resolved this turn\. Otherwise, you may turn a permanent you control face up\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: false };
  // Brudiclad : « Then you may choose a token you control. If you do, … » : le choix facultatif est fait à la résolution par l'effet.
  if (/\byou may choose an? [^.]+\. If you do, each other /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "othersBecomeCopy" && !!e.chosen)) return { effects: parsed, optional: false };
  }
  // Gallifrey Stands : « you may put a Doctor creature card from your hand onto the battlefield. Then if you control thirteen or more Doctors, you win the game. » :
  // le choix porte sur la carte (`putFromHand`, facultatif) ; la suite a lieu dans tous les cas.
  if (/^you may put an? [^.]+? card from your hand onto the battlefield\. Then\b/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text.replace(/^you may /i, "")), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "putFromHand") return { effects: parsed, optional: false };
  }
  const may = /^you may (.+)$/i.exec(text);
  // « you may gain 1 life » : le verbe d'un joueur à l'impératif reprend son sujet (« You gain 1 life »).
  if (may) return { effects: parseSpellEffects(/^(?:gain|lose) /i.test(may[1]!) ? `You ${may[1]!}` : cap(may[1]!), "~"), optional: true };
  // Ingenious Smith, T'Chaka : le « may » est porté par l'effet lui-même (prise facultative parmi les cartes du dessus).
  // Wilfred Mott : « Put a time counter on ~. Then look at the top X cards … You may put … from among them … » (un seul « may », celui de la prise).
  if (/^(?:look at|reveal|mill) /i.test(text) || (/\. Then (?:look at|reveal) the top /i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1 && /\bmay put an? [^.]+ from among them\b/i.test(text))) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "digPicks" || e.type === "takeMilled" || e.type === "castExiledWithFree")) return { effects: parsed, optional: false };
  }
  // Hurkyl : révéler, puis une carte de chaque type de sort non-créature lancé ce tour.
  const hurkyl = /^reveal the top (\w+) cards of your library\. For each card type among noncreature spells you've cast this turn, you may put a card of that type from among the revealed cards into your hand\. Put the rest on the bottom of your library in a random order\.?$/i.exec(text);
  if (hurkyl && NUMBER_WORDS[hurkyl[1]!.toLowerCase()]) return { effects: { targets: [], effects: [{ type: "revealPerType", count: NUMBER_WORDS[hurkyl[1]!.toLowerCase()]! }], unknown: [] }, optional: false };
  // Paradigme : « you may cast a copy of that card without paying its mana cost » (capacité retardée).
  if (/^you may cast a copy of that card without paying its mana cost\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: true };
  // Power Pack (capacité retardée) : « you may cast that card without paying its mana cost. If that spell would be put into your graveyard, exile it instead. »
  if (/^you may cast that card without paying its mana cost(?:\. If that spell would be put into your graveyard, exile it instead)?\.?$/i.test(text)) return { effects: parseSpellEffects(cap(text), "~"), optional: true };
  // Ragavan : « … exile the top card of that player's library. Until end of turn, you may cast that card. » : le « may » est porté par l'effet (`playExiledThisTurn`, lancer à ses propres timings).
  // Rassilon : « … exile the top card of your library. You may play that card for as long as it remains exiled. » (`playExiledFree`).
  if (/\bexile the top (?:card|\w+ cards) of (?:that player's|target (?:opponent|player)'s) library\. Until end of turn, you may (?:cast|play) (?:that card|them)\.?$/i.test(text) || /\bexile the top card of your library\. You may play that card for as long as it remains exiled\.?$/i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "playExiledThisTurn" || e.type === "playExiledFree")) return { effects: parsed, optional: false };
  }
  // Silverback Elder : un mode « Look at the top five cards … You may put a land card from among them … » : le « may » est porté par l'effet (prise facultative).
  if (/^choose (?:one|two|one or more|one or both)\b/i.test(text)) {
    // Cult of Skaro : « choose one at random — • Thay — … » (modes nommés, tirés au hasard).
    const parsed = parseSpellEffects(cap(text), "~");
    // Scaretiller : « You may put a land card from your hand onto the battlefield tapped » (`putFromHand` : choix facultatif).
    // Grenzo, Havoc Raiser : « you may cast that card » est une permission (`playExiledThisTurn`), pas un effet facultatif.
    const optionalPick = (e: { type: string }) => e.type === "digPicks" || e.type === "takeMilled" || e.type === "putFromHand" || e.type === "playExiledThisTurn" || e.type === "playExiledFree";
    if (parsed.unknown.length === 0 && parsed.modes?.list.every((m) => !/\bmay\b/i.test(m.label) || m.effects.some(optionalPick))) return { effects: parsed, optional: false };
  }
  // Agitator Ant, Orzhov Advokist : « each player may put two +1/+1 counters on a creature they control » : chaque joueur choisit (`eachPutCounter.optional`).
  if (/^each (?:player|opponent) may put /i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "eachPutCounter") return { effects: parsed, optional: false };
  }
  // The Second Doctor : « each player may draw a card » : chaque joueur choisit à la résolution (`drawUpTo`).
  if (/^each player may draw a card\b/i.test(text) && (text.match(/\bmay\b/gi) ?? []).length === 1) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects[0]?.type === "drawUpTo") return { effects: parsed, optional: false };
  }
  // Spirit-Sister's Call : le « may » porte sur le sacrifice (choix facultatif de `sacrificeSharedReturn`).
  if (/^choose target .+? card in your graveyard\. You may sacrifice a permanent that shares a card type with the chosen card\. If you do, /i.test(text)) {
    const parsed = parseSpellEffects(cap(text), "~");
    if (parsed.unknown.length === 0 && parsed.effects.some((e) => e.type === "sacrificeSharedReturn")) return { effects: parsed, optional: false };
  }
  // « copy this spell. You may choose a new target for the copy. » : le choix porte sur la copie, pas sur l'effet.
  if (/\bmay\b/i.test(text.replace(/\bat the beginning of your next upkeep, you may cast that card without paying its mana cost\.?/i, "").replace(/\byou may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)\.?$/i, "").replace(/\byou may play lands from among those cards for as long as they remain exiled\.?$/i, "").replace(/\byou may (?:look at and )?play (?:that card|them|those cards|the exiled cards?) this turn\.?$/i, "").replace(/\byou may play that card for as long as (?:~|this saga) remains on the battlefield\.?/i, "").replace(/\bIts controller may sacrifice it\./i, "").replace(/\bhas cascade and you may planeswalk\.?$/i, "").replace(/\. You may exile all other creatures\. If you do, (?:~|this saga) deals \d+ damage to you\.?$/i, "").replace(/\b(?:, then|\. Then) you may put an? [^.,]+? card from your hand onto the battlefield( tapped)?\.?$/i, "").replace(/\b(?:, then|\. Then) you may put an? [^.,]+? card with mana value [^.,]+? from your hand onto the battlefield( tapped)?\.?$/i, "")
    // Paladin Elizabeth Taggerdy : « then you may put a creature card with mana value X or less … tapped and attacking, where X is ~'s power » (choix à la résolution).
    .replace(/\b(?:, then|\. Then) you may put an? [^.,]+? card with mana value X or less from your hand onto the battlefield tapped and attacking, where X is ~'s power\.?$/i, "")
    // The Caves of Androzani : « You may put an additional counter of that kind on that permanent » (choix par permanent, `extraCounterKindEach`).
    .replace(/\. You may put an additional counter of that kind on that permanent\.?$/i, "")
    // The Mending of Dominaria : « Mill two cards, then you may return a creature card from your graveyard to your hand » (`returnChoose.optional`).
    .replace(/\b(?:, then|\. Then) you may return an? [^.,]+? card from your graveyard to your hand\.?$/i, "")
    // Narset, Enlightened Master : une permission (« Until end of turn, you may cast … from among those cards … »), pas un choix à la résolution.
    .replace(/\buntil end of turn, you may cast [^.]*?from among (?:those cards|those exiled cards|them)[^.]*\.?$/i, "")
    .replace(/\buntil end of turn, you may cast them\.?$/i, "")
    // Mysterious Stranger : « You may cast the copy without paying its mana cost » (choix à la résolution, `exileGraveyardTargetsCopyRandom`).
    .replace(/\. You may cast the copy without paying its mana cost\.?$/i, "")
    // Mindclaw Shaman : « You may cast an instant or sorcery spell from among those cards without paying its mana cost » (choix à la résolution, `castFromHandFree`).
    .replace(/\. You may cast an? [^.]+? spell from among those cards without paying its mana cost\.?$/i, "")
    // Spinerock Knoll : « You may play the exiled card without paying its mana cost (if …) » (choix à la résolution).
    .replace(/\byou may play the exiled card without paying its mana cost(?: if [^.]+)?\.?$/i, "")
    // Cartographer's Hawk : « If you do, you may search your library for a Plains card, … » (chercher peut ne rien trouver, 701.23b, comme Demolition Field).
    .replace(/\bIf you do, you may search your library for [^.]+\.?$/i, "")
    // Search for Azcanta : « Then if you have seven or more cards in your graveyard, you may transform ~ » (choix à la résolution, `transformSelf.optional`).
    .replace(/\byou may transform (?:~|it)\.?$/i, "")
    // Delina : « … You may roll again » (706.3c) : choix fait à la résolution par l'effet `rollAgain`.
    .replace(/\byou may roll again\.?$/i, "")
    // The Seventh Doctor : « If they guessed wrong, you may cast it without paying its mana cost » (choix à la résolution, `guessHandCard`).
    .replace(/\. If they guessed wrong, you may cast it without paying its mana cost\./i, ".")
    // Diluvian Primordial : « for each opponent, you may cast up to one target … card from that player's graveyard » (choix de lancer à la résolution, 608.2g).
    .replace(/^for each opponent, you may cast up to one target [^.]+? from that player's graveyard without paying its mana cost\./i, ""))) return null;
  return { effects: parseSpellEffects(cap(text), "~"), optional: false };
}

/** Exploit : « When this creature enters, you may sacrifice a creature. » */
const EXPLOIT: TriggeredAbility = {
  text: "Exploit",
  condition: { on: "enters", self: true, another: false, creature: false, whose: "you" },
  effects: { targets: [], effects: [{ type: "sacrifice", filter: { types: ["creature"], notTypes: [], controller: "you" } }], unknown: [] },
  ifUntapped: false,
  optional: true,
};

/**
 * Mots-clés simples (702) lus comme la règle qui les définit : une capacité déclenchée ordinaire.
 * Prowess 702.108, Exalted 702.83, Bushido 702.45, Flanking 702.25, Soulshift 702.46, Echo 702.30, Storm 702.40.
 * Renvoie `null` si ce n'est pas un de ces mots-clés.
 */
export function simpleKeywordTriggers(part: string): TriggeredAbility[] | null {
  const p = part.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  const make = (text: string, condition: TriggerCondition | null, body: string): TriggeredAbility[] | null => {
    const parsed = condition ? parseTriggerBody(body) : null;
    if (!condition || !parsed || parsed.effects.unknown.length > 0) return null;
    return [{ text, condition, effects: parsed.effects, ifUntapped: false, optional: parsed.optional, ...(parsed.unless ? { unless: parsed.unless } : {}) }];
  };
  if (/^prowess$/i.test(p)) return make("Prowess", { on: "cast", whose: "you", types: [], notTypes: ["creature"] }, "~ gets +1/+1 until end of turn");
  if (/^exalted$/i.test(p)) return make("Exalted", parseTriggerCondition("a creature you control attacks alone"), "that creature gets +1/+1 until end of turn");
  if ((m = /^bushido (\d+)$/i.exec(p))) {
    const body = `~ gets +${m[1]}/+${m[1]} until end of turn`;
    return make(`Bushido ${m[1]}`, parseTriggerCondition("~ blocks or becomes blocked"), body);
  }
  if (/^flanking$/i.test(p)) return make("Flanking", parseTriggerCondition("~ becomes blocked by a creature without flanking"), "the blocking creature gets -1/-1 until end of turn");
  if ((m = /^soulshift (\d+)$/i.exec(p))) {
    return make(`Soulshift ${m[1]}`, parseTriggerCondition("~ dies"), `you may return target Spirit card with mana value ${m[1]} or less from your graveyard to your hand`);
  }
  // Hideaway N (702.75a) : « When this permanent enters, look at the top N cards of your library. Exile one face down and put the rest on the bottom in a random order. »
  if ((m = /^hideaway (\d+)$/i.exec(p))) {
    return [{ text: `Hideaway ${m[1]}`, condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "hideaway", count: parseInt(m[1]!, 10) }], unknown: [] }, ifUntapped: false, optional: false }];
  }
  if (/^storm$/i.test(p)) {
    return [{ text: "Storm", condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true }, effects: { targets: [], effects: [{ type: "copySpell", perSpellCast: true }], unknown: [] }, ifUntapped: false, optional: false }];
  }
  // Écho : « Echo {1}{G} », « Echo—Discard a card », « Echo—Pay 3 life ».
  if ((m = /^echo(?: |\s*[—-]\s*)(.+)$/i.exec(p))) {
    const cost = m[1]!.trim();
    let unless: Unless | null = null;
    if (/^(?:\{[^}]+\})+$/.test(cost)) unless = { payer: "you", mana: cost, echo: true };
    else if (/^discard a card$/i.test(cost)) unless = { payer: "you", discard: 1, echo: true };
    else if ((m = /^pay (\d+) life$/i.exec(cost))) unless = { payer: "you", life: parseInt(m[1]!, 10), echo: true };
    if (!unless) return null;
    return [{
      text: `Echo ${cost}`,
      condition: { on: "step", step: "upkeep", whose: "you" },
      effects: { targets: [], effects: [{ type: "sacrificeSelf" }], unknown: [] },
      ifUntapped: false,
      optional: false,
      unless,
      ifState: { echoDue: true },
    }];
  }
  return null;
}

export { keywordReminderLines };

/** Vrai pendant la relecture d'une ligne telle quelle (synonymes de ligne : voir effects-synonyms.ts). */
let noLineRewrite = false;
/** Capacités (déclenchées, activées, statiques) d'une face de permanent. */
/**
 * « {T}: Add X. ~ deals N damage to you. » (Ancient Tomb, terrains de douleur), « {T}, Pay N life: Add X. », « You lose N life. » :
 * une capacité de mana dont l'effet en plus est appliqué par « engager pour du mana » (`manaOptionsDetailed`, 605.3).
 */
function manaRiderLine(tilde: string): boolean {
  const m = /^\{T\}(?:, Pay \d+ life)?: Add ([^.]+)\.(.*)$/.exec(tilde.trim());
  if (!m) return false;
  const rest = m[2]!
    .replace(/\s*(?:~|This (?:land|artifact|creature)) deals \d+ damage to you\./gi, "")
    .replace(/\s*You lose \d+ life\./gi, "")
    .trim();
  // Sans effet en plus, la lecture ordinaire suit (elle sait déjà écarter les capacités de mana simples).
  if (rest !== "" || m[2]!.trim() === "") return false;
  return manaOptionsDetailed("", m[0]).length > 0;
}

export function parsePermanentAbilities(oracleText: string, cardName: string, typeLine = ""): PermanentAbilities {
  // La lecture sans réécriture de ligne (vérification d'un synonyme) a sa propre entrée : sinon une lecture réécrite, déjà en cache, ferait croire la ligne lue telle quelle.
  const key = `${noLineRewrite ? "brut\u0000" : ""}${cardName}\u0000${typeLine}\u0000${oracleText}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const result: PermanentAbilities = { triggers: [], activated: [], statics: [], unknown: [] };
  const planeswalker = /\bPlaneswalker\b/.test(typeLine);
  // Vibranium Strike Gauntlets : « Equipped creature gets +3/+0 and has trample and "Whenever this creature deals combat damage…, … " » :
  // la capacité donnée est lue comme une capacité de l'équipement sur « equipped creature ».
  const rawLines = joinModes(oracleText.replace(/ \([^)]*\)(?=[ .,])/g, "")).split("\n").flatMap((rawOrig) => {
    // Synonymes (effects-synonyms.ts) : « When ~ enters or dies, X » devient deux déclencheurs.
    // Dernier recours : seulement si la ligne n'est pas déjà lue telle quelle (une lecture existante ne change jamais).
    const forced = noLineRewrite ? null : rewriteLineForced(rawOrig.trim());
    if (forced) return forced;
    const rewritten = noLineRewrite ? [rawOrig] : rewriteLine(rawOrig.trim());
    if (rewritten.length > 1) {
      noLineRewrite = true;
      try {
        if (parsePermanentAbilities(rawOrig, cardName, typeLine).unknown.length === 0) return [rawOrig];
        // Gardée seulement si toutes les lignes réécrites sont lues : sinon la ligne reste « non reconnue » telle quelle.
        if (parsePermanentAbilities(rewritten.join("\n"), cardName, typeLine).unknown.length > 0) return [rawOrig];
      } finally {
        noLineRewrite = false;
      }
      return rewritten;
    }
    const raw = rawOrig;
    // Animate Dead, Necromancy : « When ~ enters, … . When ~ leaves the battlefield, … » : deux capacités sur une même ligne.
    const twoTriggers = /^((?:When|Whenever) .+\.) (When (?:this [A-Za-z]+|~|[A-Z][\w',-]*(?: [\w',-]+)*) leaves the battlefield, [^"]+)$/.exec(raw.trim());
    if (twoTriggers) return [twoTriggers[1]!, twoTriggers[2]!];
    const reminder = keywordReminderLines(raw);
    if (reminder) return reminder;
    // Mirrodin Besieged : « As ~ enters, choose Mirran or Phyrexian. • Mirran — … • Phyrexian — … » : une ligne par choix, marquée.
    const choice = /^(As .+? enters, choose [A-Z][A-Za-z]+ or [A-Z][A-Za-z]+\.)\s*(•.+)$/.exec(raw.trim());
    if (choice) {
      const bullets = choice[2]!.split("•").map((b) => b.trim()).filter(Boolean).map((b) => /^([A-Z][A-Za-z]+) — (.+)$/.exec(b));
      if (bullets.every((b) => b)) return [choice[1]!, ...bullets.map((b) => `\u0001${b![1]!}\u0001${b![2]!}`)];
    }
    // Umbral Mantle : « Equipped creature has "{3}, {Q}: This creature gets +2/+2 until end of turn." » : une capacité de l'équipement, dont le coût dégage la créature équipée.
    const grantedQ = /^Equipped creature has "((?:\{[^}]+\}, )*\{Q\}(?:, \{[^}]+\})*: .+?)\.?"\.?(?: \(.*\))?$/.exec(raw.trim());
    if (grantedQ) return [`${grantedQ[1]!.replace(/\b[Tt]his creature\b/, "equipped creature")}.`];
    const given = /^(Equipped creature .+?)(?: and(?: has)?|,) "((?:When|Whenever|At) (?:this creature|~) .+?)\.?"\.?$/.exec(raw.trim());
    return given ? [`${given[1]!}.`, `${given[2]!.replace(/ (?:this creature|~)/, " equipped creature")}.`] : [raw];
  });
  const chosenLines = new Map<string, string>();
  for (const rawIn of rawLines) {
    const tag = /^\u0001([^\u0001]+)\u0001(.*)$/.exec(rawIn);
    const raw = tag ? tag[2]! : rawIn;
    let line = raw.replace(/ \([^)]*\)(?=[ .,])/g, "").replace(/\([^)]*\)/g, "").trim();
    if (!line) continue;
    if (tag) chosenLines.set(line, tag[1]!);
    // Mots-clés simples (Prowess, Exalted, Bushido, Flanking, Soulshift, Storm, Écho), seuls ou dans une liste (« Flying, prowess »).
    {
      const parts = line.split(/,\s*/);
      const rest: string[] = [];
      let found = false;
      for (const part of parts) {
        const kw = simpleKeywordTriggers(part);
        if (kw) {
          found = true;
          result.triggers.push(...kw);
        } else rest.push(part);
      }
      if (found) {
        if (rest.length === 0) continue;
        line = rest.join(", ");
      }
    }
    let tilde = selfToTilde(line, cardName).trim();
    // Mot de capacité (« Inspired — … », « Landfall — … ») : sans effet de jeu.
    // Khârn : « Berzerker — ~ attacks … », « The Betrayer — If damage would be dealt … ».
    // « Revolt — » reste : la lecture de Narnam Renegade (statics.ts) s'appuie dessus.
    tilde = stripAbilityWord(tilde);
    // Épuiser (701.43) : « You may exert this creature as it attacks » (choisi en déclarant les attaquants, `declareAttackers`) ;
    // « When you do, … » devient une capacité déclenchée « Whenever ~ is exerted » (701.43c : une créature épuisée ne se dégage pas
    // lors de la prochaine étape de dégagement de son contrôleur).
    {
      const exert = /^you may exert ~ as (?:it|he|she) attacks\.?(?: when you do, (.+))?$/i.exec(tilde);
      if (exert && !exert[1]) continue;
      if (exert) tilde = `Whenever ~ is exerted, ${exert[1]!.replace(/^(?:it|he|she) /i, "~ ").replace(/ (?:it|he|she) (gets|gains|can't|deals)/gi, " ~ $1")}`;
    }
    // Enrôlement (702.154a) : « When you do, this creature gets +X/+0 until end of turn, where X is the tapped creature's power. »
    if (/^enlist$/i.test(line)) {
      result.triggers.push({ text: "Enlist", condition: { on: "enlisted" }, effects: { targets: [], effects: [{ type: "pumpSelf", power: 0, toughness: 0, x: { amount: "event", power: true, toughness: false } }], unknown: [] }, ifUntapped: false, optional: false });
      continue;
    }
    if (/^exploit$/i.test(line)) {
      result.triggers.push(EXPLOIT);
      continue;
    }
    // Escouade (702.157a) : « When this creature enters, if its squad cost was paid, create a token that's a copy of it for each time its squad cost was paid. »
    // Les paiements sont comptés comme ceux d'un multikicker (`kickCount`) ; un jeton copie n'a rien payé et ne déclenche pas (603.4).
    if (squadCost(line)) {
      result.triggers.push({ text: line, condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "copySelf", count: { q: { kicks: true } } }], unknown: [] }, ifUntapped: false, optional: false, ifKicked: true });
      continue;
    }
    // Âme liée (702.95a) : « When this creature enters, if it's unpaired, you may pair it with another unpaired creature you control » et
    // « Whenever another creature you control enters, if this creature is unpaired, you may pair it with that creature ».
    if (/^soulbond$/i.test(line.replace(/\s*\(.*\)\s*$/, "").trim())) {
      result.triggers.push(
        { text: "Soulbond", condition: { on: "enters", self: true, another: false, creature: false, whose: "you" }, effects: { targets: [], effects: [{ type: "soulbondPair" }], unknown: [] }, ifUntapped: false, optional: false },
        { text: "Soulbond", condition: { on: "enters", self: false, another: true, creature: true, whose: "you" }, effects: { targets: [], effects: [{ type: "soulbondPair", event: true }], unknown: [] }, ifUntapped: false, optional: false },
      );
      continue;
    }
    // Partenaire avec (702.124j) : « When this creature enters, target player may put [le partenaire] into their hand from their library, then shuffle. »
    const partnerWith = /^Partner with ([^.(]+?)\.?(?: \(.*\))?$/.exec(line.trim());
    if (partnerWith) {
      const partner = partnerWith[1]!.trim();
      result.triggers.push({
        text: line,
        condition: { on: "enters", self: true, another: false, creature: false, whose: "you" },
        effects: {
          targets: [{ label: "joueur", player: true }],
          effects: [
            { type: "search", types: [], to: "hand", reveal: true, who: { target: 0 }, names: [partner] },
            { type: "shuffle", who: { target: 0 } },
          ],
          unknown: [],
        },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Victime et réplique (702.153a, 702.56a) : « When you cast this spell, if a casualty / replicate cost was paid for it, copy it
    // [for each time its replicate cost was paid]. If the spell has any targets, you may choose new targets for the copies. »
    // Conspiration (702.78a) : « When you cast this spell, if its conspire cost was paid, copy it. »
    // Ian Chesterton : « Replicate » seul, donné au sort (`spellGrants`, coût égal au coût de mana).
    if (/^(?:casualty (?:\d+|x)|replicate(?: (?:\{[^}]+\})+|\s*[—–-]\s*tap an untapped [^.]+\.?)?|conspire)$/i.test(line)) {
      const paid = /^casualty/i.test(line) ? ("casualty" as const) : /^conspire/i.test(line) ? ("conspire" as const) : ("replicate" as const);
      result.triggers.push({
        text: paid === "casualty" ? "Casualty" : paid === "conspire" ? "Conspire" : "Replicate",
        condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true, paid },
        effects: { targets: [], effects: [{ type: "copySpell", newTargets: true, ...(paid === "replicate" ? { perReplicate: true } : {}) }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Cascade (une fois par mot) : se déclenche quand on lance le sort.
    if (/^cascade(?:, cascade)*$/i.test(line)) {
      for (const _ of line.split(",")) {
        result.triggers.push({
          text: "Cascade",
          condition: { on: "cast", whose: "you", types: [], notTypes: [], self: true },
          effects: { targets: [], effects: [{ type: "cascade" }], unknown: [] },
          ifUntapped: false,
          optional: false,
        });
      }
      continue;
    }
    // Garde (ward) : « Vigilance, ward {2} », « Ward—Pay 3 life. » : contrer le sort ou la capacité
    // d'un adversaire qui cible ce permanent, sauf si son contrôleur paie le coût.
    const wards = line.split(/,\s*/).map(parseWard);
    if (wards.some(Boolean)) {
      for (const unless of wards) {
        if (!unless) continue;
        result.triggers.push({
          text: `Ward ${unless.mana ?? (unless.life ? `— Pay ${unless.life} life` : "— Discard a card")}`,
          condition: { on: "targeted" },
          effects: { targets: [], effects: [{ type: "counterTriggering" }], unknown: [] },
          ifUntapped: false,
          optional: false,
          unless,
        });
      }
      continue;
    }
    // Extort (702.101) : « Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life. »
    // Chaque exemplaire du mot-clé est une capacité distincte.
    if (/^extort$/i.test(line)) {
      result.triggers.push({
        text: "Extort",
        condition: { on: "cast", whose: "you", types: [], notTypes: [] },
        effects: { targets: [], effects: [{ type: "life", who: "opponents", amount: -1 }, { type: "life", who: "you", amount: "lost" }], unknown: [] },
        ifUntapped: false,
        optional: true,
        payMana: "{W/B}",
      });
      continue;
    }
    // Résurrection (undying, 702.93a) et persistance (persist, 702.79a) : capacités déclenchées définies par leur texte de rappel.
    // Chaque exemplaire du mot-clé est une capacité distincte (702.93b, 702.79b).
    const undying = /^(undying|persist)$/i.exec(line);
    if (undying) {
      const kind = undying[1]!.toLowerCase() === "undying" ? "+1/+1" : "-1/-1";
      const reminder = `When ${cardName} dies, if it had no ${kind} counters on it, return it to the battlefield under its owner's control with a ${kind} counter on it.`;
      const trigger = parsePermanentAbilities(reminder, cardName, typeLine).triggers[0];
      if (trigger) {
        result.triggers.push({ ...trigger, text: undying[1]!.charAt(0).toUpperCase() + undying[1]!.slice(1).toLowerCase() });
        continue;
      }
    }
    // Fabricate N : accepter = N marqueurs +1/+1, refuser = N jetons Servo.
    const fabricate = /^Fabricate (\d+)$/i.exec(line);
    if (fabricate) {
      result.triggers.push({
        text: `Fabricate ${fabricate[1]} (accepter : ${fabricate[1]} marqueurs +1/+1 ; refuser : ${fabricate[1]} jetons Servo)`,
        condition: { on: "enters", self: true, another: false, creature: false, whose: "you" },
        effects: { targets: [], effects: [{ type: "fabricate", count: parseInt(fabricate[1]!, 10) }], unknown: [] },
        ifUntapped: false,
        optional: true,
      });
      continue;
    }
    // Myriade : une copie qui attaque chacun des autres adversaires.
    if (/^Myriad$/i.test(line)) {
      result.triggers.push({
        text: "Myriad",
        condition: { on: "combat", attacks: true, blocks: false },
        effects: { targets: [], effects: [{ type: "myriad" }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Annihilateur N : le joueur défenseur sacrifie N permanents.
    const annihilator = /^Annihilator (\d+)$/i.exec(line);
    if (annihilator) {
      result.triggers.push({
        text: line,
        condition: { on: "combat", attacks: true, blocks: false },
        effects: { targets: [], effects: [{ type: "defenderSacrifices", count: parseInt(annihilator[1]!, 10) }], unknown: [] },
        ifUntapped: false,
        optional: false,
      });
      continue;
    }
    // Entretien cumulatif : un marqueur d'âge, puis payer autant de fois le coût ou sacrifier.
    const cumulative = /^Cumulative upkeep(?: |—)(?:((?:\{[^}]+\})+)|Pay (\d+) life)\.?$/i.exec(line);
    if (cumulative) {
      result.triggers.push({
        text: line,
        condition: { on: "step", step: "upkeep", whose: "you" },
        effects: { targets: [], effects: [{ type: "sacrificeSelf" }], unknown: [] },
        ifUntapped: false,
        optional: false,
        unless: { payer: "you", perAge: true, ...(cumulative[1] ? { mana: cumulative[1] } : { life: parseInt(cumulative[2]!, 10) }) },
      });
      continue;
    }
    // Chapitres d'une saga : « I — … », « II, III — … ».
    const chapter = /^((?:I{1,3}|IV|V|VI)(?:, (?:I{1,3}|IV|V|VI))*) — (.+)$/.exec(tilde);
    if (chapter && /\bSaga\b/.test(typeLine)) {
      const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
      const chapters = chapter[1]!.split(/,\s*/).map((r) => ROMAN[r]!);
      // Nom de chapitre sans effet de jeu (« IV — Mega Flare — … », Summon: Bahamut), comme un mot de capacité (207.2c).
      const body = chapter[2]!.replace(/^(?!Choose\b)[A-Z][\w'-]*(?: [A-Za-z][\w'-]*){0,3} — /, "");
      const parsed = parseTriggerBody(body);
      if (!parsed || parsed.effects.unknown.length > 0 || (parsed.effects.effects.length === 0 && !parsed.effects.modes)) {
        result.unknown.push(line);
        continue;
      }
      result.triggers.push({
        text: line,
        condition: { on: "chapter", chapters },
        effects: parsed.effects,
        ifUntapped: false,
        optional: parsed.optional,
        ...(parsed.payMana ? { payMana: parsed.payMana } : {}),
        ...(parsed.payLife ? { payLife: parsed.payLife } : {}),
        ...(parsed.unless ? { unless: parsed.unless } : {}),
      });
      continue;
    }
    // « When there are nine or more … counters on ~, exile it » : une règle d'état, lue comme un effet statique.
    const stateRule = /^When there are |^At the beginning of your upkeep, look at the top card of your library\. If it's a creature card of the chosen type|^Whenever enchanted \w+ is tapped for mana, its controller adds an additional/i.test(tilde) ? parseStaticLine(tilde) : null;
    if (stateRule) {
      result.statics.push(stateRule);
      continue;
    }
    // Cosima : s'exiler à l'entretien, puis compter des marqueurs « voyage » à chaque terrain jusqu'au retour (l'état « exilée » vit sur la carte).
    if (/^At the beginning of your upkeep, you may exile ~\. If you do, it gains "Whenever a land you control enters, if ~ is exiled, you may put a voyage counter on it\. If you don't, return ~ to the battlefield with X \+1\/\+1 counters on it and draw X cards, where X is the number of voyage counters on it\."$/.test(tilde)) {
      result.triggers.push({
        text: line,
        condition: { on: "step", step: "upkeep", whose: "you" },
        effects: { targets: [], effects: [{ type: "voyageStart" }], unknown: [] },
        ifUntapped: false,
        optional: true,
      });
      result.triggers.push({
        text: `${line} (terrain)`,
        condition: { on: "enters", self: false, another: false, creature: false, land: true, whose: "you" },
        effects: { targets: [], effects: [{ type: "voyage" }], unknown: [] },
        ifUntapped: false,
        optional: true,
        exiledOnly: true,
      });
      continue;
    }
    // Sram : la liste « an Aura, Equipment, or Vehicle spell » contient des virgules : la condition va jusqu'à « spell, ».
    // Waste Not : « discards a noncreature, nonland card, » : la virgule fait partie de la condition.
    const m = /^(When|Whenever) ((?:you|an opponent|a player) (?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?, (?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?,? or (?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?), (.+)$/.exec(tilde) ?? /^(When|Whenever) (you cast .+? spell), (.+)$/.exec(tilde) ?? /^(When|Whenever) (.+? discards? an? non\w+(?:, non\w+)+ card), (.+)$/.exec(tilde) ?? /^(When|Whenever|At) (.+?), (.+)$/.exec(tilde);
    // « Whenever ~ enters or attacks » : deux capacités déclenchées au même effet.
    const both = m && /^~ enters or (?:attacks|transforms into ~)$/i.test(m[2]!) ? parseTriggerBody(m[3]!.replace(/^it deals\b(?! \d+ damage divided)/i, "~ deals")) : null;
    if (both && both.effects.unknown.length === 0 && both.effects.effects.length > 0) {
      const second: TriggerCondition = /transforms/i.test(m![2]!) ? { on: "transformed" } : { on: "combat", attacks: true, blocks: false };
      for (const condition of [{ on: "enters", self: true, another: false, creature: false, whose: "you" }, second] as TriggerCondition[]) {
        result.triggers.push({ text: line, condition, effects: both.effects, ifUntapped: false, optional: both.optional });
      }
      continue;
    }
    if (m) {
      // Witch's Cottage : « When this land enters untapped » = arrive, et la source n'est pas engagée.
      const entersUntappedCond = /^~ enters untapped$/i.test(m[2]!);
      let conditions = parseTriggerConditions(entersUntappedCond ? "~ enters" : m[2]!);
      let condition = conditions?.[0] ?? null;
      let body = m[3]!;
      let oncePerTurn = false;
      if (/\s*This ability triggers only once each turn\.?$/i.test(body)) {
        oncePerTurn = true;
        body = body.replace(/\s*This ability triggers only once each turn\.?$/i, "");
      }
      let onceIfDone = false;
      // Sauf si l'effet le lit déjà lui-même (Cosmic Crucible : « copy it … Do this only once each turn »).
      if (/\s*Do this only once each turn\.?$/i.test(body) && (parseTriggerBody(body)?.effects.unknown.length ?? 1) > 0) {
        onceIfDone = true;
        body = body.replace(/\s*Do this only once each turn\.?$/i, "");
      }
      let ifUntapped = entersUntappedCond;
      let ifTapped = false;
      let onlyIf: TriggeredAbility["onlyIf"];
      // Loups-garous d'Innistrad : « if no spells were cast last turn », « if a player cast two or more spells last turn ».
      const lastTurn = /^if (no spells were cast|a player cast two or more spells) last turn, (.+)$/i.exec(body);
      if (lastTurn) {
        onlyIf = /^no/i.test(lastTurn[1]!) ? "noSpellsLastTurn" : "twoSpellsLastTurn";
        body = lastTurn[2]!;
      }
      // Keeper of the Accord : « if that player controls more creatures / lands than you » (le joueur de l'étape).
      const thatMore = /^if that player controls more (creatures|lands) than you, (.+)$/i.exec(body);
      // Cartographer's Hawk : « deals combat damage to a player who controls more lands than you » (le joueur blessé).
      if (thatMore && (condition?.on === "step" || (condition?.on === "combatDamage" && condition.player))) {
        onlyIf = /creatures/i.test(thatMore[1]!) ? "eventPlayerMoreCreatures" : "eventPlayerMoreLands";
        body = thatMore[2]!;
      }
      const moreLands = /^if an opponent controls more lands than you, (.+)$/i.exec(body);
      if (moreLands) {
        onlyIf = "opponentMoreLands";
        body = moreLands[1]!;
      }
      // Monarque : « if there is no monarch » (M'Baku, The Spear of Bashenga), « if that player is the monarch » (M'Baku).
      const noMonarch = /^if there is no monarch, (.+)$/i.exec(body);
      if (noMonarch) {
        onlyIf = "noMonarch";
        body = noMonarch[1]!;
      }
      // Lieutenant : « if you control your commander ».
      const lieutenant = /^if you control your commander, (.+)$/i.exec(body);
      if (lieutenant) {
        onlyIf = "controlsCommander";
        body = lieutenant[1]!;
      }
      // Twinblade Assassins : « if a creature died this turn ».
      const creatureDied = /^if a creature died this turn, (.+)$/i.exec(body);
      if (creatureDied) {
        onlyIf = "creatureDied";
        body = creatureDied[1]!;
      }
      // Padeem : « if you control the artifact with the greatest mana value or tied for the greatest mana value ».
      const greatest = /^if you control the artifact with the greatest mana value or tied for the greatest mana value, (.+)$/i.exec(body);
      if (greatest) {
        onlyIf = "greatestArtifact";
        body = greatest[1]!;
      }
      // Rings of Brighthearth : « if it isn't a mana ability » : les capacités de mana ne passent pas par la pile et n'émettent pas l'événement (605.3).
      const notMana = /^if it isn't a mana ability, (.+)$/i.exec(body);
      if (notMana && condition?.on === "activated") body = notMana[1]!;
      // Jocasta : « if this card is in your graveyard, you may return it … » : la capacité fonctionne depuis le cimetière (fromGraveyard).
      const inGraveyard = /^if ~ is in your graveyard, (.+)$/i.exec(body);
      if (inGraveyard) body = inGraveyard[1]!;
      // Aerial Surveyor : « if defending player controls more lands than you ».
      const defenderLands = /^if defending player controls more lands than you, (.+)$/i.exec(body);
      if (defenderLands && condition?.on === "combat") {
        onlyIf = "defenderMoreLands";
        body = defenderLands[1]!;
      }
      // Kazuul : « if you're the defending player » (le joueur attaqué par la créature de l'événement, 506.2).
      const defenderYou = /^if you're the defending player, (.+)$/i.exec(body);
      if (defenderYou && condition?.on === "combat" && condition.attacks) {
        onlyIf = "defenderYou";
        body = defenderYou[1]!;
      }
      const defenderMonarch = /^if that player is the monarch, (.+)$/i.exec(body);
      if (defenderMonarch && condition?.on === "combat" && condition.defender) {
        onlyIf = "defenderMonarch";
        body = defenderMonarch[1]!;
      }
      // Guardian Project : « if it doesn't have the same name as another creature you control or a creature card in your graveyard ».
      const unique = /^if it doesn't have the same name as another creature you control or a creature card in your graveyard, (.+)$/i.exec(body);
      if (unique && condition?.on === "enters") {
        onlyIf = "uniqueName";
        body = unique[1]!;
      }
      // Bloodchief Ascension : conditions « intervening if » sur la vie perdue ou les marqueurs de la source.
      let ifState: TriggeredAbility["ifState"];
      const lostLife = /^if an opponent lost (\w+) or more life this turn, (.+)$/i.exec(body);
      if (lostLife && NUMBER_WORDS_AND_DIGITS(lostLife[1]!) !== undefined) {
        ifState = { opponentLostLife: NUMBER_WORDS_AND_DIGITS(lostLife[1]!)! };
        body = lostLife[2]!;
      }
      // Mister Fantastic & co : « if you've cast a noncreature spell this turn, … » (vérifié au déclenchement et à la résolution, 603.4).
      const castNon = /^if you've cast a noncreature spell this turn, (.+)$/i.exec(body);
      if (castNon) {
        ifState = { ...ifState, castNoncreature: true };
        body = castNon[1]!;
      }
      // Ancient Cellarspawn : « Whenever you cast a spell, if the amount of mana spent to cast it was less than its mana value, … equal to the difference. »
      const underpaid = /^if the amount of mana spent to cast it was less than its mana value, (.+)$/i.exec(body);
      if (underpaid && condition?.on === "cast") {
        ifState = { ...ifState, castUnderpaid: true };
        body = underpaid[1]!.replace(/\bequal to the difference\b/i, "equal to that spell's mana value minus the mana spent to cast it");
      }
      const castBoth = /^if you've cast both a creature spell and a noncreature spell this turn, (.+)$/i.exec(body);
      if (castBoth) {
        ifState = { ...ifState, castNoncreature: true, castBoth: true };
        body = castBoth[1]!;
      }
      // Animate Dead, Necromancy : « When ~ enters, if it's on the battlefield, … » (la source est encore sur le champ de bataille, 603.4).
      const stillHere = /^if it's on the battlefield, (.+)$/i.exec(body);
      if (stillHere && condition?.on === "enters" && condition.self) {
        ifState = { ...ifState, selfOnBattlefield: true };
        body = stillHere[1]!;
      }
      // Animate Dead : « When ~ leaves the battlefield, that creature's controller sacrifices it » : la créature mise sur le champ de bataille par ~ (607.2a).
      if (condition?.on === "leaves" && /^~ leaves the battlefield$/i.test(m[2]!) && /^that creature's controller sacrifices it$/i.test(body.replace(/\.$/, ""))) body = "the controller of the creature put onto the battlefield with ~ sacrifices it.";
      const attackedWith = /^if ~ and at least (\w+) other creatures attacked this combat, (.+)$/i.exec(body);
      if (attackedWith && NUMBER_WORDS_AND_DIGITS(attackedWith[1]!) !== undefined) {
        ifState = { ...ifState, selfAttackedWith: NUMBER_WORDS_AND_DIGITS(attackedWith[1]!)! };
        body = attackedWith[2]!;
      }
      // Avengers Assemble! : « if you attacked with a Hero this turn or a Hero entered the battlefield under your control this turn, … ».
      const heroTurn = /^if you attacked with an? ([A-Z][a-z]+) this turn or an? ([A-Z][a-z]+) entered the battlefield under your control this turn, (.+)$/.exec(body);
      if (heroTurn) {
        ifState = { ...ifState, heroTurn: { attacked: heroTurn[1]!, entered: heroTurn[2]! } };
        body = heroTurn[3]!;
      }
      // Délire, seuil… : « if there are four or more card types among cards in your graveyard, … » (les conditions des « as long as », lues par `parseStaticCondition`).
      const stateIf = /^if (an opponent is the monarch|an? land entered the battlefield under your control this turn.*?|(?:there (?:are|is) |you control no |you(?:'ve| have)? (?:gained|attacked|cast|drawn|the city's|completed)|you didn't activate a loyalty |you're |you have (?!\d+ or more life)|an? creature died|(?:another|an?) [A-Z][a-z]+ died under |\w+ or more players have lost|the number of .+? is greater than the number of ).+?), (.+)$/i.exec(body);
      const stateCond = stateIf ? parseStaticCondition(stateIf[1]!) : null;
      if (stateIf && stateCond && stateCond.kind !== "self" && stateCond.kind !== "targets") {
        ifState = { ...ifState, condition: stateCond };
        body = stateIf[2]!;
        // Zimone, All-Questioning : « … you control a prime number of lands, …, then put that many +1/+1 counters on it » : « that many » = ce nombre.
        const prime = /\byou control a prime number of (.+)$/i.exec(stateIf[1]!);
        if (prime) body = body.replace(/\bput that many (\+1\/\+1) counters on it\b/i, `put a number of $1 counters on it equal to the number of ${prime[1]!} you control`);
      }
      // Young Hero Role : « if its toughness is 3 or less, … » (la source du déclencheur).
      const selfStat = /^if its (power|toughness) is (\w+) or (less|greater), (.+)$/i.exec(body);
      if (selfStat && NUMBER_WORDS_AND_DIGITS(selfStat[2]!) !== undefined && !!condition) {
        const n = NUMBER_WORDS_AND_DIGITS(selfStat[2]!)!;
        ifState = { ...ifState, selfStat: { stat: selfStat[1]!.toLowerCase() as "power" | "toughness", ...(selfStat[3]!.toLowerCase() === "less" ? { max: n } : { min: n }) } };
        body = selfStat[4]!;
      }
      // Captain Marvel, Apex Avenger : « if it's not a Kree, … ».
      const notKind = /^if it's not an? ([A-Z][a-z]+), (.+)$/.exec(body);
      if (notKind && condition?.on === "countersPut") {
        ifState = { ...ifState, eventNotSubtype: notKind[1]! };
        body = notKind[2]!;
      }
      let ifDiedNotSubtype: string | undefined;
      if (notKind && condition?.on === "dies" && condition.self) {
        ifDiedNotSubtype = notKind[1]!;
        body = notKind[2]!;
      }
      // Renommée (702.112a) : « if it isn't renowned ».
      const notRenowned = /^if (?:it|~) isn't renowned, (.+)$/i.exec(body);
      if (notRenowned) {
        ifState = { ...ifState, notRenowned: true };
        body = notRenowned[1]!;
      }
      // Vitesse maximale (702.179f) : la capacité n'existe qu'à la vitesse 4.
      const speed4 = /^if your speed is 4, (.+)$/i.exec(body);
      if (speed4) {
        ifState = { ...ifState, maxSpeed: true };
        body = speed4[1]!;
      }
      // Évolution : « if that creature has greater power or toughness than ~ ».
      const evolve = /^if that creature has greater power or toughness than ~, (.+)$/i.exec(body);
      if (evolve) {
        ifState = { ...ifState, evolve: true };
        body = evolve[1]!;
      }
      const selfCounters = /^if ~ has (\w+) or more (\+1\/\+1|-1\/-1|\w+) counters on it, (.+)$/i.exec(body);
      if (selfCounters && NUMBER_WORDS_AND_DIGITS(selfCounters[1]!) !== undefined) {
        ifState = { ...ifState, selfCounters: { kind: selfCounters[2]!.toLowerCase(), atLeast: NUMBER_WORDS_AND_DIGITS(selfCounters[1]!)! } };
        // Ingenious Prodigy : « if ~ has one or more +1/+1 counters on it, you may remove a +1/+1 counter from it » : « it » est ~.
        body = selfCounters[3]!.replace(/\b(counters? from) it\b/i, "$1 ~");
      }
      // Gatewatch Beacon : « if this artifact has loyalty counters on it, … » (au moins un).
      const anyCounters = /^if ~ has (\+1\/\+1|-1\/-1|[a-z]+) counters on it, (.+)$/i.exec(body);
      if (anyCounters) {
        ifState = { ...ifState, selfCounters: { kind: anyCounters[1]!.toLowerCase(), atLeast: 1 } };
        body = anyCounters[2]!;
      }
      // Cartes « Enduring » : « When ~ dies, if it was a creature, … » : seule une créature meurt dans le moteur (700.4, événement `dies`), la condition est donc remplie.
      const wasCreature = /^if it was a creature, (.+)$/i.exec(body);
      if (wasCreature && condition?.on === "dies" && condition.self) body = wasCreature[1]!;
      // Résurrection, persistance : « When ~ dies, if it had no +1/+1 counters on it, … » (dernière information connue de la créature).
      let ifNoCounters: string | undefined;
      const hadNo = /^if it had no (\+1\/\+1|-1\/-1) counters on it, (.+)$/i.exec(body);
      if (hadNo && condition?.on === "dies" && condition.self) {
        ifNoCounters = hadNo[1]!;
        body = hadNo[2]!;
      }
      let ifHadCounters = false;
      const hadSome = /^if it had counters on it, (.+)$/i.exec(body);
      if (hadSome && condition?.on === "dies") {
        ifHadCounters = true;
        body = hadSome[1]!;
      }
      // Kicker (702.33d) : « When ~ enters, if it was kicked, … ».
      let ifKicked = false;
      let ifKickedWith: string | undefined;
      let ifKickedTimes: number | undefined;
      const wasKicked = /^if (?:it|~|he|she|this spell) was kicked(?: with its ((?:\{[^}]+\})+) kicker| (twice))?, (.+)$/i.exec(body);
      if (wasKicked && (condition?.on === "enters" || condition?.on === "cast") && condition.self) {
        ifKicked = true;
        if (wasKicked[1]) ifKickedWith = wasKicked[1].toUpperCase();
        if (wasKicked[2]) ifKickedTimes = 2;
        body = wasKicked[3]!;
      }
      let ifCastAlt: "dash" | "blitz" | "spectacle" | "surge" | "prowl" | "emerge" | undefined;
      const altPaid = /^if its (surge|spectacle|blitz|dash|prowl) cost was paid, (.+)$/i.exec(body);
      if (altPaid && condition?.on === "enters" && condition.self) {
        ifCastAlt = altPaid[1]!.toLowerCase() as "surge";
        body = altPaid[2]!;
      }
      const wasCast = /^if (?:it was cast|you cast it), (.+)$/i.exec(body);
      if (wasCast && condition?.on === "enters") {
        condition.ifCast = true;
        body = wasCast[1]!;
      }
      // Ornery Dilophosaur : « if you control a creature with power 4 or greater, … » (le corps garde la condition : elle est revérifiée à la résolution).
      let ifControls: TriggeredAbility["ifControls"];
      const controls = /^if you control (an?|another) (?!commander\b)(.+?), /i.exec(body);
      if (controls && !/ or more /i.test(controls[2]!)) {
        const base = parsePermanentFilterText(controls[2]!);
        if (base) ifControls = { filter: { ...base, controller: "you" }, atLeast: 1, ...(/^another$/i.test(controls[1]!) ? { another: true } : {}) };
      }
      const untapped = /^if ~ is untapped, (.+)$/i.exec(body);
      if (untapped) {
        ifUntapped = true;
        body = untapped[1]!;
      }
      const tappedSelf = /^if ~ is tapped, (.+)$/i.exec(body);
      if (tappedSelf) {
        ifTapped = true;
        body = tappedSelf[1]!.replace(/^it deals\b/i, "~ deals");
      }
      // « Whenever ~ attacks, put a +1/+1 counter on it » : « it » est la source elle-même.
      // Heroic : « Whenever you cast a spell that targets ~, put a +1/+1 counter on it » : « it » est encore la source.
      if (/^~ /.test(m[2]!) || /\bthat targets ~$/.test(m[2]!)) body = body.replace(/^put (an? [^ ]+ counter) on it\b/i, "put $1 on ~").replace(/^it deals\b(?! \d+ damage divided)/i, "~ deals").replace(/\bIt can't be blocked this turn/, "~ can't be blocked this turn");
      // Aradesh, the Founder : « if it enlisted a creature this combat, the creature that attacked gains … ».
      const enlistedIf = /^if it enlisted a creature this combat, (.+)$/i.exec(body);
      if (enlistedIf && condition?.on === "combat" && condition.attacks) {
        condition = { ...condition, enlisted: true };
        body = enlistedIf[1]!.replace(/^the creature that attacked\b/i, "that creature");
      }
      // ED-E, Lonesome Eyebot : « Whenever you attack, if … quest counters on ~, put a quest counter on it » : « it » est la source (aucun objet d'événement).
      if (/^you attack$/i.test(m[2]!)) body = body.replace(/\bput (an? [^ ]+ counter) on it\b/i, "put $1 on ~");
      // MacCready, Lamplight Mayor : « Whenever a creature … attacks you, its controller loses 2 life » : « its » est la créature de l'événement.
      if (/^an? (?!opponent\b|player\b)[^,]*\battacks you\b/i.test(m[2]!)) body = body.replace(/^its controller\b/i, "attacking player");
      // Bonecrusher Giant : « Whenever ~ becomes the target of a spell, ~ deals 2 damage to that spell's controller » : le joueur de l'événement.
      if (/becomes the target of a spell\b/i.test(m[2]!)) body = body.replace(/\bthat spell's controller\b/gi, "that player");
      // Tar Pit Warrior, Mardu Blazebringer : « When ~ becomes the target of a spell, sacrifice it » : « it » est la source (si le corps ne parle d'aucun autre objet).
      if (/^~ /.test(m[2]!) && !/\b(?:create|target|return|exile|put|gain control|copy)\b/i.test(body.replace(/ unless .*$/i, ""))) body = body.replace(/\bsacrifice it\b(?! at the beginning)/gi, "sacrifice ~");
      // Overclocked Electromancer : « if that creature was dealt excess damage this turn, you get X {E}, where X is that excess damage » (120.4a).
      const excessIf = /^if that creature was dealt excess damage this turn, (.+)$/i.exec(body);
      if (excessIf && condition?.on === "dealsDamage" && condition.to === "creature") {
        condition = { ...condition, excess: true };
        conditions = conditions?.map((c) => (c.on === "dealsDamage" ? { ...c, excess: true } : c)) ?? null;
        body = excessIf[1]!.replace(/\bX (\{E\}|damage|life|cards?)(.*?), where X is that excess damage/i, "that many $1$2");
      }
      const parsed = parseTriggerBody(body);
      if (!condition || !parsed || parsed.effects.unknown.length > 0 || (parsed.effects.effects.length === 0 && !parsed.effects.modes)) {
        result.unknown.push(line);
        continue;
      }
      // « Whenever equipped creature attacks, … it gets +X/+X » : « it » est la créature qui attaque, pas la source.
      if (condition.on === "combat" && condition.attached && /\bit gets\b/i.test(body)) {
        parsed.effects.effects = parsed.effects.effects.map((e) => (e.type === "pumpSelf" ? { ...e, type: "pumpEvent" as const } : e)) as typeof parsed.effects.effects;
      }
      for (const each of conditions!) result.triggers.push({
        text: line,
        condition: each,
        effects: parsed.effects,
        ifUntapped,
        ...(ifTapped ? { ifTapped } : {}),
        optional: parsed.optional,
        ...(parsed.payMana ? { payMana: parsed.payMana } : {}),
        ...(parsed.payLife ? { payLife: parsed.payLife } : {}),
        ...(parsed.unless ? { unless: parsed.unless } : {}),
        ...(oncePerTurn ? { oncePerTurn } : {}),
        ...(onceIfDone ? { onceIfDone } : {}),
        ...(onlyIf ? { onlyIf } : {}),
        // Journey to Eternity : l'Aura revient du cimetière, mais sa capacité se déclenche sur le champ de bataille (« When enchanted creature dies »).
        ...(parsed.effects.effects.some((e) => e.type === "returnSelfToBattlefield" && !e.underYou) || (condition?.on === "toGraveyard" && condition.selfOnly) ? { fromGraveyard: true } : {}),
        ...(ifControls ? { ifControls } : {}),
        ...(ifState ? { ifState } : {}),
        ...(ifNoCounters ? { ifNoCounters } : {}),
        ...(ifDiedNotSubtype ? { ifDiedNotSubtype } : {}),
        ...(ifHadCounters ? { ifHadCounters } : {}),
        ...(ifKicked ? { ifKicked } : {}),
        ...(ifKickedWith ? { ifKickedWith } : {}),
        ...(ifKickedTimes ? { ifKickedTimes } : {}),
        ...(ifCastAlt ? { ifCastAlt } : {}),
      });
      continue;
    }
    // Valentin, Dean of the Vein : « If a nontoken creature an opponent controls would die, exile it instead. When you do, you may pay {2}. If you do, … » :
    // le remplacement (614.1a) et la capacité réflexe (603.12) qui se déclenche chaque fois qu'il exile ainsi une carte.
    const replaceReflexive = /^(if .+? would die, exile it instead)\. When you do, (.+)$/i.exec(tilde);
    if (replaceReflexive) {
      const st = parseStaticLine(replaceReflexive[1]!);
      const sub = parsePermanentAbilities(`Whenever ~ exiles a card this way, ${replaceReflexive[2]!}`, cardName, typeLine);
      if (st?.kind === "graveyardReplace" && sub.triggers.length === 1 && sub.unknown.length === 0 && sub.statics.length === 0 && sub.triggers[0]!.effects.unknown.length === 0) {
        result.statics.push(st);
        result.triggers.push({ ...sub.triggers[0]!, text: line });
        continue;
      }
    }
    // Un « : » entre guillemets (Imprisoned in the Moon : « … land with "{T}: Add {C}" … ») n'est pas le coût d'une capacité activée.
    const quote = tilde.indexOf('"');
    const activated = quote >= 0 && tilde.indexOf(":") > quote ? null : parseActivatedLine(tilde, planeswalker);
    if (activated) {
      // Les capacités de mana « {T}: Add … » sans autre coût passent par « engager pour du mana ».
      // Avec un effet sur le contrôleur que lit `manaOptionsDetailed` (« ~ deals N damage to you », « You lose N life » : Ancient Tomb,
      // terrains de douleur), aussi : c'est une capacité de mana (605.1a), sans la pile (605.3b), même si la phrase « Add {B} or {R} » n'est pas lue ici.
      if (manaRiderLine(tilde)) continue;
      if (activated.mana && activated.effects.effects.every((e) => e.type === "mana" || e.type === "manaAny" || e.type === "manaPer" || e.type === "manaCombo") && activated.cost.tap && !activated.cost.mana && !activated.cost.life && !activated.cost.sacrificeSelf && !activated.cost.sacrifice && !activated.cost.tapOthers && !activated.cost.removeCounter && !activated.cost.energy && !activated.effects.effects.some((e) => e.type === "manaPer")) {
        continue;
      }
      result.activated.push({ ...activated, text: line });
      continue;
    }
    const pair = parseStaticPair(tilde);
    if (pair) {
      result.statics.push(...pair);
      continue;
    }
    let stat = parseStaticLine(tilde);
    // Une capacité donnée entre guillemets doit être lue, et ne pas nommer la source (« ~ » y désigne le permanent qui la reçoit) ;
    // sinon, la lecture d'avant (sans les guillemets) reste.
    if (stat && "grantText" in stat && stat.grantText && !grantedTextsRead(stat.grantText, line, cardName)) {
      stat = parseStaticLine(tilde, { noQuoted: true });
      // La lecture de repli (« Creatures you control have "Whenever …" ») garde elle aussi le texte donné : s'il n'est pas lu,
      // la ligne n'est pas gérée (sinon la carte est comptée « full » à tort : Kira, Nadu, Mesmeric Sliver…).
      if (stat && "grantText" in stat && stat.grantText && !grantedTextsRead(stat.grantText, line, cardName)) stat = null;
    }
    if (stat) result.statics.push(stat);
  }
  for (const t of result.triggers) {
    const option = chosenLines.get(t.text);
    if (option) t.onlyChosen = option;
  }
  // Siège (310.12b) : capacité inhérente « When the last defense counter is removed from this permanent, exile it.
  // If you do, you may cast it transformed without paying its mana cost. »
  if (/\bBattle\b/.test(typeLine) && /\bSiege\b/.test(typeLine)) {
    result.triggers.push({
      text: "When the last defense counter is removed from this permanent, exile it. If you do, you may cast it transformed without paying its mana cost.",
      condition: { on: "defeated" },
      effects: { targets: [], effects: [{ type: "siegeDefeated" }], unknown: [] },
      ifUntapped: false,
      optional: false,
    });
  }
  // Dinosaurs on a Spaceship : la capacité ne fonctionne qu'en exil.
  for (const t of result.triggers) if (t.condition.on === "countersRemoved" && t.condition.exiled) t.exiledOnly = true;
  cache.set(key, result);
  return result;
}

/**
 * Les capacités données entre guillemets (« Enchanted creature has "{T}: Draw a card." ») : chacune est une capacité
 * déclenchée ou activée que le moteur lit entièrement. Le nom de la source entre guillemets (Archery Training :
 * « … arrow counters on Archery Training ») ne peut pas se lire depuis le permanent qui reçoit la capacité : refusé.
 */
function grantedTextsRead(texts: string[], line: string, cardName: string): boolean {
  const names = [cardName, ...cardName.split(" // "), cardName.split(",")[0]!].filter((n) => n.length > 2);
  if ([...line.matchAll(/"([^"]+)"/g)].some((q) => names.some((n) => q[1]!.includes(n)))) return false;
  return texts.every((text) => {
    // Les capacités de mana « {T}: Add … » et les mots-clés gagnés ne passent pas par ici (autres lectures).
    if (/ward/i.test(text) && !/^(?:When|Whenever|At) /i.test(text) && !/:/.test(text)) return true;
    // Imprisoned in the Moon : « "{T}: Add {C}" » (capacité de mana simple, lue par « engager pour du mana »).
    if (/^\{T\}: Add [^.]+\.?$/.test(text) && manaOptionsDetailed("", text.replace(/\.?$/, ".")).length > 0) return true;
    const sub = parsePermanentAbilities(text, "~");
    if (sub.unknown.length > 0 || sub.statics.length > 0 || sub.triggers.length + sub.activated.length !== 1) return false;
    if (sub.triggers.some((t) => t.effects.unknown.length > 0)) return false;
    return sub.activated.every((a) => a.effects.unknown.length === 0 && (a.effects.effects.length > 0 || !!a.effects.modes));
  });
}

/** Dernier chapitre d'une saga (0 si ce n'en est pas une). */
export function sagaChapters(data: CardData | undefined, faceIndex = 0): number {
  const face = data?.faces?.[faceIndex];
  if (!/\bSaga\b/.test(face?.typeLine ?? data?.typeLine ?? "")) return 0;
  const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
  const text = face?.oracleText ?? data?.oracleText ?? "";
  return Math.max(0, ...[...text.matchAll(/^((?:I{1,3}|IV|V|VI)(?:, (?:I{1,3}|IV|V|VI))*) —/gm)].flatMap((m) => m[1]!.split(/,\s*/).map((r) => ROMAN[r]!)));
}

/** Capacités déclenchées de la face visible d'une carte. */
/** Capacités lues, par donnée de carte puis par face : une donnée de carte n'est jamais modifiée en place (`cloneState`). */
const dataAbilities = new WeakMap<CardData, PermanentAbilities[]>();

export function abilitiesOf(data: CardData | undefined, faceIndex = 0): PermanentAbilities {
  if (!data) return { triggers: [], activated: [], statics: [], unknown: [] };
  const read = () => {
    const face = data.faces?.[faceIndex];
    return parsePermanentAbilities(face?.oracleText ?? data.oracleText, face?.name ?? data.name, face?.typeLine ?? data.typeLine);
  };
  // La clé texte de `parsePermanentAbilities` coûte cher à construire à chaque appel : une table par donnée de carte l'évite.
  if (noLineRewrite) return read();
  let perFace = dataAbilities.get(data);
  if (!perFace) dataAbilities.set(data, (perFace = []));
  return (perFace[faceIndex] ??= read());
}

const NO_ABILITIES: PermanentAbilities = { triggers: [], activated: [], statics: [], unknown: [] };

/** Ce que les couches changent aux capacités : les capacités imprimées perdues, et les capacités gagnées (texte, couche 6). */
export interface LayeredAbilities {
  noPrinted: boolean;
  abilities: string[];
  /** La zone de texte changée par un effet de texte (couche 3) : elle remplace les capacités imprimées. */
  textBox?: string[];
}


/**
 * Les capacités d'une carte vues à travers les couches (613.1f) : les imprimées (sauf si elles sont perdues), puis les
 * capacités activées gagnées (« Crew 5 »). Les capacités déclenchées gagnées passent par l'événement (`granted`).
 */
export function abilitiesWithLayers(data: CardData | undefined, faceIndex = 0, layered?: LayeredAbilities): PermanentAbilities {
  if (!data) return NO_ABILITIES;
  const printed = layered?.noPrinted || layered?.textBox ? NO_ABILITIES : abilitiesOf(data, faceIndex);
  const lines = layered ? layeredAbilityLines(layered) : [];
  if (lines.length === 0) return printed;
  const face = data.faces?.[faceIndex];
  const extra = parsePermanentAbilities(lines.join("\n"), face?.name ?? data.name, face?.typeLine ?? data.typeLine);
  return { ...printed, activated: [...printed.activated, ...extra.activated] };
}

/** Les capacités d'un permanent après les couches (voir `abilitiesWithLayers`). */
export function abilitiesOfCard(g: GameState, card: CardInstance): PermanentAbilities {
  // Jo Grant : une carte en main peut gagner une capacité (recyclage) d'un permanent de son propriétaire.
  if (card.zone === "hand") {
    const given = handGrantedAbilities(g, card);
    if (given.length > 0) return abilitiesWithLayers(g.cardData[card.cardId], card.faceIndex, { noPrinted: false, abilities: given });
  }
  const st = card.zone === "battlefield" && !card.faceDown ? characteristicsBeforePT(g, card) : undefined;
  return abilitiesWithLayers(g.cardData[card.cardId], card.faceIndex, st && { noPrinted: st.noPrinted, abilities: st.abilities, ...(st.textBox ? { textBox: st.textBox } : {}) });
}

/** La capacité déclenchée d'un objet de la pile : celle de la carte source, ou celle qui lui a été donnée. */
/** Les effets d'une capacité sur la pile, activée ou déclenchée (avant le choix des modes). */
export function stackAbilityEffects(data: CardData | undefined, ability: StackAbility): SpellEffects | undefined {
  // Une capacité activée gagnée (« Crew 5 » d'une Aura) garde son texte sur la pile ; une imprimée se relit depuis la carte.
  if (!ability.activated) return stackTrigger(data, ability)?.effects;
  return (ability.grantedText !== undefined ? parsePermanentAbilities(ability.grantedText, ability.sourceName).activated[0] : abilitiesOf(data, ability.faceIndex).activated[ability.index])?.effects;
}

export function stackTrigger(data: CardData | undefined, ability: StackAbility): TriggeredAbility | undefined {
  if (ability.activated) return undefined;
  if (ability.reflexive) return { text: ability.text, condition: { on: "reflexive" }, effects: ability.reflexive, ifUntapped: false, optional: false };
  if (ability.grantedText !== undefined) return parsePermanentAbilities(ability.grantedText, ability.sourceName).triggers[0];
  return abilitiesOf(data, ability.faceIndex).triggers[ability.index];
}

function whoseMatches(g: GameState, w: Whose, controllerId: PlayerId, playerId: PlayerId): boolean {
  if (w === "any") return true;
  const mine = playerId === controllerId;
  if (w === "you") return mine;
  return !mine && !areTeammates(g, playerId, controllerId);
}

/** L'événement déclenche-t-il la capacité de cette source ? */
export function conditionMatches(
  g: GameState,
  condition: TriggerCondition,
  event: TriggerEvent,
  source: { instanceId: CardInstanceId; controllerId: PlayerId },
): boolean {
  const c = condition;
  // Conditions en pièces : le moment, puis l'objet de l'événement lu par son filtre.
  if (c.during && !duringHolds(g, c.during, source.controllerId)) return false;
  if (c.filter) return piecesMatch(g, c, event, source);
  // Wedding Ring : « an opponent who controls an artifact named ~ draws a card during their turn ».
  if ((c.on === "draw" || c.on === "lifeGain") && (event.type === "draw" || event.type === "lifeGain")) {
    if (c.theirTurn && !isActivePlayer(g, event.playerId)) return false;
    if (c.exceptFirstInDrawStep && event.type === "draw" && event.drawStepNth === 1) return false;
    if (c.controlsSameName) {
      const name = g.cardData[g.cards[source.instanceId]?.cardId ?? ""]?.name;
      const controls = g.players[event.playerId]?.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === name);
      if (!name || !controls) return false;
    }
  }
  switch (event.type) {
    case "enters":
      if (c.on !== "enters") return false;
      if (c.ifCast && !event.cast) return false;
      if (c.self) return event.cardId === source.instanceId;
      if (c.commander) {
        const entered = g.cards[event.cardId];
        return Boolean(entered?.isCommander && entered.zone === "battlefield" && entered.ownerId === source.controllerId);
      }
      if (c.equipment) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield" || !/\bEquipment\b/.test((g.cardData[entered.cardId]?.faces?.[entered.faceIndex]?.typeLine ?? g.cardData[entered.cardId]?.typeLine ?? ""))) return false;
        if (entered.instanceId === source.instanceId) return !!c.orSelf;
        return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
      }
      if (c.orSelf && event.cardId === source.instanceId) return true;
      if (c.another && event.cardId === source.instanceId) return false;
      if (c.chosenType) {
        const chosen = g.cards[source.instanceId]?.chosenType;
        const entered = g.cards[event.cardId];
        if (!chosen || !entered || entered.zone !== "battlefield" || !hasCreatureType(g, entered, chosen)) return false;
      }
      if (c.orSubtype) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield") return false;
        if (!permanentMatches(g, entered, c) && !hasCreatureType(g, entered, c.orSubtype)) return false;
        return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
      }
      if (c.subtype || c.landType || c.minPower !== undefined || c.legendary || c.nontoken || c.token || c.types || c.faceDown) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield") return false;
        if (c.faceDown && !entered.faceDown) return false;
        if (c.landType && !new RegExp(`\\b${c.landType}\\b`).test(cardTypeLine(g, entered))) return false;
        if (c.subtype && !hasCreatureType(g, entered, c.subtype)) return false;
        if (c.minPower !== undefined && creatureStats(g, entered).power < c.minPower) return false;
        if (!permanentMatches(g, entered, c)) return false;
      }
      if (c.creature && !event.creature) return false;
      if (c.land && !event.land) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "dies":
      if (c.on !== "dies") return false;
      if (event.cardId !== source.instanceId && (c.legendary || c.nontoken)) {
        if (c.nontoken && event.isToken) return false;
        const data = g.cardData[event.dataId];
        if (c.legendary && !/\bLegendary\b/.test(data?.faces?.[event.faceIndex]?.typeLine ?? data?.typeLine ?? "")) return false;
      }
      if (c.subtype && event.cardId !== source.instanceId) {
        const data = g.cardData[event.dataId];
        const face = data?.faces?.[event.faceIndex];
        if (!typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", c.subtype)) return false;
      }
      if (c.subtypes && event.cardId !== source.instanceId) {
        const data = g.cardData[event.dataId];
        const face = data?.faces?.[event.faceIndex];
        if (!c.subtypes.some((s) => typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", s))) return false;
      }
      if (c.damagedBySelf && !event.damagedBy?.includes(source.instanceId)) return false;
      if (event.cardId === source.instanceId) return c.self;
      return c.others && whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "step":
      if (c.on !== "step" || c.step !== event.step) return false;
      if (c.enchanted && g.cards[source.instanceId]?.attachedPlayer !== event.playerId) return false;
      if (c.attachedController) {
        const host = g.cards[g.cards[source.instanceId]?.attachedTo ?? ""];
        if (!host || host.zone !== "battlefield" || host.controllerId !== event.playerId) return false;
      }
      if (c.first && (g.turn.upkeeps ?? 1) > 1) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "cast": {
      if (c.on !== "cast" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (event.copied && !c.orCopy) return false;
      if (c.whileCommander && !controlsOwnCommander(g, source.controllerId)) return false;
      if (c.notFromExile && event.spell?.zone === "exile") return false;
      if (c.paid) {
        const spell = g.cards[event.cardId];
        if (event.cardId !== source.instanceId || !spell || !(c.paid === "casualty" ? spell.casualtyPaid : c.paid === "conspire" ? spell.conspirePaid : (spell.replicatePaid ?? 0) > 0)) return false;
      }
      if (c.self) return event.cardId === source.instanceId;
      const spell: CastRecord = event.spell ?? { cardId: event.cardId, typeLine: event.typeLine, colors: [], manaValue: 0, fromHand: true, hasX: false };
      if (!castFilterMatches(c, spell)) return false;
      if (c.chosenType) {
        const chosen = g.cards[source.instanceId]?.chosenType;
        if (!chosen || !castFilterMatches({ types: [], notTypes: [], subtypes: [chosen] }, spell)) return false;
      }
      if (c.sharesType) {
        const me = g.cards[source.instanceId];
        const cast = g.cards[event.cardId];
        const castData = cast && g.cardData[cast.cardId];
        const meData = me && g.cardData[me.cardId];
        if (!me || !cast || !castData || !meData) return false;
        const castFace = castData.faces?.[cast.faceIndex];
        if (!sharesCreatureType({ typeLine: cardTypeLine(g, me), oracleText: meData.faces?.[me.faceIndex]?.oracleText ?? meData.oracleText ?? "" }, { typeLine: event.typeLine || (castFace?.typeLine ?? castData.typeLine), oracleText: castFace?.oracleText ?? castData.oracleText ?? "" })) return false;
      }
      if (c.targetsSelf && !g.cards[event.cardId]?.targets?.some((t) => t.kind === "card" && t.id === source.instanceId)) return false;
      if (c.targetsOnlySelf) {
        const ts = g.cards[event.cardId]?.targets ?? [];
        if (ts.length === 0 || !ts.every((t) => t.kind === "card" && t.id === source.instanceId)) return false;
      }
      if (!castExtrasMatch(g, c, event.cardId, source.controllerId)) return false;
      if (c.opponentsTurn && isActivePlayer(g, event.playerId)) return false;
      if (c.nth !== undefined) {
        // Rang parmi les sorts du même genre lancés par ce joueur ce tour, jusqu'à celui-ci compris.
        const player = g.players[event.playerId];
        const spells = player?.castHistory?.turn === g.turn.number ? player.castHistory.spells : [spell];
        const upTo = spells.findIndex((s) => s.cardId === event.cardId);
        const rank = (upTo < 0 ? spells : spells.slice(0, upTo + 1)).filter((s) => castFilterMatches(c, s)).length;
        if (rank !== c.nth) return false;
      }
      return true;
    }
    case "targeted":
      return c.on === "targeted" && event.cardId === source.instanceId && whoseMatches(g, "opponent", source.controllerId, event.playerId);
    case "attacks":
    case "blocks":
      if (c.on !== "combat" || !(event.type === "attacks" ? c.attacks : c.blocks)) return false;
      if (c.enlisted && !g.combat?.enlisted?.[event.cardId]) return false;
      if (c.defender) {
        const attacked = g.combat?.attackers[event.cardId];
        if (!attacked || event.type !== "attacks") return false;
        if (c.defender === "you" && attacked !== source.controllerId) return false;
        if (c.defender === "opponent" && !whoseMatches(g, "opponent", source.controllerId, attacked)) return false;
        if (c.defender === "monarch" && attacked !== g.monarch) return false;
        if (c.defender === "moreLife" && !((g.players[attacked]?.life ?? 0) > (g.players[source.controllerId]?.life ?? 0))) return false;
        if (c.defender === "mostLife") {
          const top = Math.max(...g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded).map((p) => p.life));
          if (g.players[attacked]?.life !== top) return false;
        }
      }
      if (c.keyword) {
        const attacker = g.cards[event.cardId];
        if (!attacker || !hasKeyword(g, attacker, c.keyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      if (c.alone && Object.keys(g.combat?.attackers ?? {}).length !== 1) return false;
      if (c.withOthers !== undefined) {
        if (event.cardId !== source.instanceId || Object.keys(g.combat?.attackers ?? {}).length < c.withOthers + 1) return false;
      }
      if (c.blocksKeyword) {
        const blocked = g.cards[g.combat?.blockers[event.cardId] ?? ""];
        if (!blocked || !hasKeyword(g, blocked, c.blocksKeyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      if (c.saddled && !(event.cardId === source.instanceId && g.cards[source.instanceId]?.saddled)) return false;
      if (c.withGreaterPower) {
        if (event.type !== "attacks" || event.cardId !== source.instanceId) return false;
        const mine = creatureStats(g, g.cards[source.instanceId]!).power;
        return Object.keys(g.combat?.attackers ?? {}).some((id) => id !== source.instanceId && g.cards[id]?.zone === "battlefield" && creatureStats(g, g.cards[id]!).power > mine);
      }
      if (c.attached) return g.cards[source.instanceId]?.attachedTo === event.cardId || (!!c.orSelf && event.cardId === source.instanceId);
      if (c.yours) {
        const attacker = g.cards[event.cardId];
        if (!attacker || attacker.zone !== "battlefield" || attacker.controllerId !== source.controllerId) return false;
        if (c.yours.subtype && !hasCreatureType(g, attacker, c.yours.subtype)) return false;
        if (c.yours.commander && !(attacker.isCommander && attacker.ownerId === source.controllerId)) return false;
        if (c.yours.chosenType) {
          const chosen = g.cards[source.instanceId]?.chosenType;
          if (!chosen || !hasCreatureType(g, attacker, chosen)) return false;
        }
        return true;
      }
      return c.anyCreature ? true : event.cardId === source.instanceId;
    case "blocked":
      if (c.on === "combat") return !!c.orBecomesBlocked && event.cardId === source.instanceId;
      if (c.on === "becomesBlocked" && c.whose) {
        const attacker = g.cards[event.cardId];
        return !!attacker && whoseMatches(g, c.whose, source.controllerId, attacker.controllerId) && (!c.subtype || hasCreatureType(g, attacker, c.subtype));
      }
      return c.on === "becomesBlocked" && event.cardId === source.instanceId;
    case "blockedBy": {
      if (c.on === "combat" && c.orBecomesBlockedBy) return event.cardId === source.instanceId;
      if (c.on !== "becomesBlockedBy" || event.cardId !== source.instanceId) return false;
      if (c.withoutKeyword) {
        const blocker = g.cards[event.blockerId];
        if (!blocker || hasKeyword(g, blocker, c.withoutKeyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      return true;
    }
    case "attackDeclared": {
      if (c.on !== "attack" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (c.commander && !Object.keys(event.attackers).some((id) => g.cards[id]?.isCommander && g.cards[id]!.ownerId === source.controllerId)) return false;
      if (c.modified && !Object.keys(event.attackers).some((id) => g.cards[id]?.controllerId === source.controllerId && isModified(g, g.cards[id]!))) return false;
      if (c.vehicles && !Object.keys(event.attackers).some((id) => g.cards[id]?.controllerId === source.controllerId && /\bVehicle\b/.test((g.cardData[g.cards[id]!.cardId]?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")))) return false;
      if (c.alone) {
        const ids = Object.keys(event.attackers);
        if (ids.length !== 1 || g.cards[ids[0]!]?.controllerId !== source.controllerId) return false;
      }
      if (c.yourPlaneswalkers && !Object.keys(event.attackers).some((id) => { const pw = g.combat?.attackTargets?.[id]; return !!pw && g.cards[pw]?.controllerId === source.controllerId && /\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[pw]!)); })) return false;
      if (c.attackersWith && !Object.keys(event.attackers).some((id) => g.cards[id]?.controllerId === source.controllerId && matchesPermanent(g, g.cards[id]!, c.attackersWith!, source.controllerId))) return false;
      if (c.perOpponentDefender && !Object.values(event.attackers).some((d) => whoseMatches(g, "opponent", source.controllerId, d))) return false;
      const attackers = Object.values(event.attackers).filter((d) => c.defender !== "you" || d === source.controllerId);
      return attackers.length >= (c.min ?? 1);
    }
    case "replacedExile":
      return c.on === "replacedExile" && event.sourceId === source.instanceId;
    case "playerLost":
      return c.on === "playerLost" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "doorUnlocked":
      return c.on === "fullyUnlocked" && event.full && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "playerAttacked":
      if (c.on === "enchantedPlayerAttacked") return g.cards[source.instanceId]?.attachedPlayer === event.playerId;
      return c.on === "attackPlayer" && whoseMatches(g, c.whose, source.controllerId, event.attackerId);
    case "unblocked":
      return c.on === "unblocked" && event.defender === source.controllerId && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "sacrificed":
      if (c.on !== "sacrificed" || (c.nontoken && event.isToken)) return false;
      if (c.subtype && !sacrificedHasType(g, event, c.subtype) && !(c.orSubtype && sacrificedHasType(g, event, c.orSubtype))) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "controlChanged":
      if (c.on === "lostControl") return event.cardId === source.instanceId && event.previousControllerId !== undefined && event.previousControllerId === source.controllerId;
      return c.on === "controlledByNonOwner" && event.cardId === source.instanceId && g.cards[source.instanceId]?.ownerId !== event.controllerId;
    case "exploits":
      // Colonel Autumn : « Whenever a creature you control exploits a creature ».
      if (c.on === "exploits" && c.yours) return g.cards[event.cardId]?.controllerId === source.controllerId;
      return c.on === "exploits" && event.cardId === source.instanceId;
    case "enlisted":
      return c.on === "enlisted" && event.cardId === source.instanceId;
    case "exerted":
      return c.on === "exerted" && (c.self ? event.cardId === source.instanceId : !!c.whose && whoseMatches(g, c.whose, source.controllerId, event.playerId));
    case "untapped":
      return c.on === "untapped" && event.cardId === source.instanceId && (!c.untapStep || !!event.untapStep);
    case "lastTimeCounter":
      return c.on === "timeCounter" && event.cardId === source.instanceId;
    case "countersRemoved":
      return c.on === "countersRemoved" && event.cardId === source.instanceId && event.kind === c.kind && (event.zone === "exile") === !!c.exiled;
    case "phasedOut":
    case "putIntoExile":
      return c.on === "massZone" && c.what === (event.type === "phasedOut" ? "phasedOut" : "exiled") && !(c.others && event.cardId === source.instanceId);
    case "miracleRevealed":
      return c.on === "miracle" && event.cardId === source.instanceId;
    case "madnessExiled":
      return c.on === "madness" && event.cardId === source.instanceId;
    case "transformed":
      return c.on === "transformed" && event.cardId === source.instanceId;
    case "dayNightChanged":
      return c.on === "dayNight";
    case "mutated":
      return c.on === "mutated" && event.cardId === source.instanceId;
    case "turnedFaceUp":
      return c.on === "turnedFaceUp" && (c.self ? event.cardId === source.instanceId : whoseMatches(g, c.whose, source.controllerId, event.controllerId));
    case "tapped": {
      if (c.on !== "tapped" || (c.forMana && !event.forMana)) return false;
      if (c.self) return event.cardId === source.instanceId;
      const tapped = g.cards[event.cardId];
      if (!tapped || (c.types.length > 0 && !c.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLineOf(g, tapped))))) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    }
    case "classLevel":
      return c.on === "classLevel" && event.cardId === source.instanceId && event.level === c.level;
    case "crewed":
      return c.on === "crewed" && event.cardId === source.instanceId && (!c.first || event.first);
    case "damaged": {
      if (c.on !== "damaged" || (c.first && !event.first) || (c.combat && !event.combat)) return false;
      if (c.orPaired && event.cardId !== source.instanceId && event.pairedWith === source.instanceId) return true;
      return c.attached ? !!event.cardId && g.cards[source.instanceId]?.attachedTo === event.cardId : event.cardId === source.instanceId;
    }
    case "toGraveyard": {
      if (c.on !== "toGraveyard" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (c.selfOnly) return event.cardId === source.instanceId;
      if (c.notSelf && event.cardId === source.instanceId) return false;
      if (c.cardType) {
        const card = g.cards[event.cardId];
        const data = card && g.cardData[card.cardId];
        if (!data || !new RegExp(`\\b${c.cardType}\\b`, "i").test(data.faces?.[0]?.typeLine ?? data.typeLine ?? "")) return false;
      }
      return true;
    }
    case "manaSpentCasting":
      return c.on === "expend" && event.playerId === source.controllerId && event.before < c.n && event.after >= c.n;
    case "leftGraveyard":
      return c.on === "leftGraveyard" && event.playerId === source.controllerId && (!c.types || c.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(event.typeLine)));
    case "damageDealt": {
      if (c.on !== "dealsDamage" || (c.combat && !event.combat) || (c.noncombat && event.combat)) return false;
      if (c.by === "self" && event.cardId !== source.instanceId) return false;
      if (c.excess && !((event.excess ?? 0) > 0)) return false;
      if (c.by === "attached" && !(event.attachments ?? []).some((a) => a.cardId === source.instanceId)) return false;
      if (c.by === "yours" && event.controllerId !== source.controllerId) return false;
      if (c.yourTurn && g.turn.activePlayerId !== source.controllerId) return false;
      if (c.creature) {
        const dealer = g.cards[event.cardId];
        const tl = dealer?.zone === "battlefield" ? cardTypeLine(g, dealer) : event.was ? (g.cardData[event.was.dataId]?.faces?.[event.was.faceIndex]?.typeLine ?? g.cardData[event.was.dataId]?.typeLine ?? "") : "";
        if (!/\bCreature\b/.test(tl)) return false;
      }
      if (c.noncreature) {
        const dealer = g.cards[event.cardId];
        if (!dealer || /\bCreature\b/.test(cardTypeLine(g, dealer))) return false;
      }
      const target = event.targetId ? g.cards[event.targetId] : undefined;
      const targetType = target ? cardTypeLine(g, target) : "";
      switch (c.to) {
        case "creature":
          return /\bCreature\b/.test(targetType);
        case "opponent":
          return !!event.playerId && whoseMatches(g, "opponent", source.controllerId, event.playerId);
        case "playerOrPlaneswalker":
          return !!event.playerId || /\bPlaneswalker\b/.test(targetType);
        case "playerOrBattle":
          return !!event.playerId || /\bBattle\b/.test(targetType);
        default:
          return true;
      }
    }
    case "countersPut":
      if (c.on === "countersPut" && c.byYouOnAny) {
        const target = g.cards[event.cardId];
        return !!target && target.zone === "battlefield" && /\bCreature\b/.test(cardTypeLine(g, target)) && event.by === source.controllerId && event.kind === c.kind && (!c.yours || target.controllerId === source.controllerId);
      }
      if (c.on === "countersPut" && c.byYouOnPermanent) {
        const target = g.cards[event.cardId];
        return !!target && target.zone === "battlefield" && event.by === source.controllerId && event.kind === c.kind && target.controllerId === source.controllerId;
      }
      if (c.on === "countersPut" && c.byYouOnOther) {
        const other = g.cards[event.cardId];
        return !!other && other.instanceId !== source.instanceId && other.zone === "battlefield" && /\bCreature\b/.test(cardTypeLine(g, other)) && event.by === source.controllerId;
      }
      return c.on === "countersPut" && event.cardId === source.instanceId && (c.kind === "*" || event.kind === c.kind) && (!c.firstEachTurn || !!event.first) && (c.nth === undefined || (event.before < c.nth && event.before + event.amount >= c.nth));
    case "unattached":
      return c.on === "unattached" && event.cardId === source.instanceId;
    case "combatDamage":
    case "playerDamage": {
      if (c.on !== "combatDamage") return false;
      if (event.type === "playerDamage" && !c.anyDamage) return false;
      if (c.self && event.cardId !== source.instanceId) return false;
      if (c.attached && g.cards[source.instanceId]?.attachedTo !== event.cardId) return false;
      if (c.keyword) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !hasKeyword(g, dealer, c.keyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      if (c.commander && !g.cards[event.cardId]?.isCommander) return false;
      if (c.basePower !== undefined) {
        const dealer = g.cards[event.cardId];
        if (!dealer || basePT(g, dealer).power !== c.basePower) return false;
      }
      if (c.toOwner && g.cards[event.cardId]?.ownerId !== event.playerId) return false;
      if (c.goaded) {
        const dealer = g.cards[event.cardId];
        if (!dealer || goadersOf(g, dealer).length === 0) return false;
      }
      if (c.modified) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !isModified(g, dealer)) return false;
      }
      if (c.token || c.nontoken || c.legendary || c.types) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !permanentMatches(g, dealer, c)) return false;
      }
      // « equipped creature … you draw » : la créature équipée peut être à un autre joueur.
      const creatureOk = c.attached || whoseMatches(g, c.creature, source.controllerId, event.controllerId);
      return creatureOk && whoseMatches(g, c.player, source.controllerId, event.playerId);
    }
    case "defeated":
      return c.on === "defeated" && event.cardId === source.instanceId;
    case "lifeState":
      return (c.on === "lifeAtLeast" || c.on === "stateHolds") && event.cardId === source.instanceId;
    case "lore":
      return c.on === "chapter" && event.cardId === source.instanceId && c.chapters.some((n) => n > event.from && n <= event.to);
    case "draw":
      if (c.on !== "draw" || (c.nth !== undefined && event.nth !== c.nth)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "leaves":
      if (c.on !== "leaves") return false;
      if (c.to && !c.to.includes(event.to)) return false;
      if (c.enchanted) return Boolean(event.auras?.some((a) => a.cardId === source.instanceId));
      if (c.counter) return !!event.creature && (event.counters?.[c.counter] ?? 0) > 0;
      if (c.others) return event.cardId !== source.instanceId && !!event.creature;
      return event.cardId === source.instanceId;
    case "playerDamaged":
      if (c.on === "youDealt") return event.playerId === source.controllerId && event.amount > 0;
      return c.on === "playerDamaged" && Boolean(g.cards[source.instanceId]?.chosenPlayers?.includes(event.playerId));
    case "damagePrevented":
      return c.on === "youPrevented" && event.playerId === source.controllerId;
    case "landPlayed": {
      if (c.on !== "landPlayed") return false;
      if (c.legendary) {
        const land = event.cardId ? g.cards[event.cardId] : undefined;
        const data = land ? g.cardData[land.cardId] : undefined;
        if (!/\bLegendary\b/.test(data?.faces?.[land!.faceIndex]?.typeLine ?? data?.typeLine ?? "")) return false;
      }
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    }
    case "connived":
      if (c.on !== "connived") return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "roomEntered":
      return c.on === "roomEntered" && event.cardId === source.instanceId;
    case "speedTrigger":
      return c.on === "speedTrigger" && event.playerId === source.controllerId;
    case "initiativeHit":
      return c.on === "initiativeHit" && event.holderId === source.controllerId;
    case "tookInitiative":
      return c.on === "tookInitiative" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "dungeonCompleted":
      return c.on === "dungeonCompleted" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "ringTempted":
      if (c.on !== "ringTempted" || (c.chosen && !event.bearer)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "clashed":
      if (c.on !== "clashed" || (c.won && !event.won)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "diceRolled":
      if (c.on !== "diceRolled") return false;
      if (c.min !== undefined && (event.amount ?? 0) < c.min) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "explored":
      if (c.on !== "explored") return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "manifestedDread":
      return c.on === "manifestedDread" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "surveilled":
      if (c.on !== "surveilled") return false;
      if (c.first && event.nth !== 1) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "activated":
      if (c.on !== "activated") return false;
      if (c.artifact && !/\bArtifact\b/.test(event.typeLine)) return false;
      if (c.loyalty && !event.loyalty) return false;
      if (c.hasX && !event.hasX) return false;
      if (c.planeswalkerType && !(/\bPlaneswalker\b/.test(event.typeLine) && new RegExp(`—.*\\b${c.planeswalkerType}\\b`).test(event.typeLine))) return false;
      if (c.attachedHost) return g.cards[source.instanceId]?.attachedTo === event.sourceId;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "cycled":
      if (c.on !== "cycled") return false;
      if (c.self) return event.cardId === source.instanceId;
      if (c.notSelf && event.cardId === source.instanceId) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "monstrous":
      return c.on === "monstrous" && event.cardId === source.instanceId;
    case "discarded": {
      if (c.on !== "discarded" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (c.notSelf && event.cardId === source.instanceId) return false;
      if (c.cardType) {
        const card = g.cards[event.cardId];
        const data = card && g.cardData[card.cardId];
        const type = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
        // « noncreature, nonland card » : chaque mot doit tenir.
        const ok = c.cardType.split(", ").every((w) => {
          const neg = w.startsWith("non");
          return new RegExp(`\\b${neg ? w.slice(3) : w}\\b`).test(type) !== neg;
        });
        if (!data || !ok) return false;
      }
      return true;
    }
    case "lifeGain":
    case "lifeLoss":
      if (c.on !== event.type || (c.nth !== undefined && event.nth !== c.nth)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    default:
      return c.on === event.type && whoseMatches(g, c.whose, source.controllerId, event.playerId);
  }
}

/** Le joueur contrôle-t-il un de ses commandants (« if you control your commander ») ? */
export function controlsOwnCommander(g: GameState, playerId: PlayerId): boolean {
  return Boolean(g.players[playerId]?.zones.battlefield.some((id) => g.cards[id]?.isCommander && g.cards[id]!.ownerId === playerId));
}

/** Type actuel d'un permanent (face visible). */
function typeLineOf(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
}

/** Le permanent a-t-il les qualités demandées (légendaire, jeton ou non, types) ? */
function permanentMatches(g: GameState, card: CardInstance, f: { legendary?: boolean; nontoken?: boolean; token?: boolean; types?: string[] }): boolean {
  if (f.nontoken && card.isToken) return false;
  if (f.token && !card.isToken) return false;
  const type = typeLineOf(g, card);
  if (f.legendary && !/\bLegendary\b/.test(type)) return false;
  if (f.types && !f.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(type))) return false;
  return true;
}

/** Nom de la face visible d'une carte. */
function nameOf(g: GameState, card: CardInstance): string | undefined {
  const data = g.cardData[card.cardId];
  return data?.faces?.[card.faceIndex]?.name ?? data?.name;
}

/** La condition « if … » d'une capacité déclenchée est-elle remplie pour ce joueur ? */
function NUMBER_WORDS_AND_DIGITS(word: string): number | undefined {
  return /^\d+$/.test(word) ? parseInt(word, 10) : NUMBER_WORDS[word.toLowerCase()];
}

/** Les conditions d'état (`ifState`) d'une capacité sont-elles remplies ? */
export function ifStateHolds(g: GameState, ifState: TriggeredAbility["ifState"], controllerId: PlayerId, sourceId: CardInstanceId, eventCardId?: CardInstanceId, lastKnown?: LastKnown): boolean {
  if (!ifState) return true;
  if (ifState.maxSpeed && (g.players[controllerId]?.speed ?? 0) < 4) return false;
  if (ifState.selfOnBattlefield && g.cards[sourceId]?.zone !== "battlefield") return false;
  if (ifState.condition) {
    const here = g.cards[sourceId];
    // 608.2h : une source partie du champ de bataille est lue sur sa dernière information connue (marqueurs, contrôleur, engagée).
    const src = here && lastKnown ? { ...here, counters: lastKnown.counters, controllerId: lastKnown.controllerId, tapped: lastKnown.tapped } : here;
    if (!src || !staticConditionHolds(g, ifState.condition, src)) return false;
  }
  if (ifState.notRenowned && g.cards[sourceId]?.renowned) return false;
  if (ifState.selfAttackedWith !== undefined) {
    const declared = g.combat?.declared ?? [];
    if (!declared.includes(sourceId) || declared.filter((id) => id !== sourceId).length < ifState.selfAttackedWith) return false;
  }
  if (ifState.castUnderpaid) {
    const record = eventCardId ? g.players[controllerId]?.castHistory?.spells.find((r) => r.cardId === eventCardId) : undefined;
    if (!record || (record.manaSpent ?? record.manaValue) >= record.manaValue) return false;
  }
  if (ifState.evolve) {
    const src = g.cards[sourceId];
    const other = eventCardId ? g.cards[eventCardId] : undefined;
    if (!src || !other || src.zone !== "battlefield" || other.zone !== "battlefield") return false;
    const a = creatureStats(g, other);
    const b = creatureStats(g, src);
    if (!(a.power > b.power || a.toughness > b.toughness)) return false;
  }
  if (ifState.opponentLostLife !== undefined) {
    const lost = g.turnOrder.some((id) => {
      const p = g.players[id]!;
      return id !== controllerId && !p.hasConceded && !areTeammates(g, id, controllerId) && (p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0) >= ifState.opponentLostLife!;
    });
    if (!lost) return false;
  }
  if (ifState.castNoncreature) {
    const player = g.players[controllerId];
    const spells = player?.castHistory?.turn === g.turn.number ? player.castHistory.spells : [];
    if (!spells.some((r) => !/\bCreature\b/.test(r.typeLine))) return false;
    if (ifState.castBoth && !spells.some((r) => /\bCreature\b/.test(r.typeLine))) return false;
  }
  if (ifState.heroTurn) {
    const seen = g.players[controllerId]?.turnSeen;
    const now = seen?.turn === g.turn.number ? seen : undefined;
    const has = (list: string[] | undefined, t: string | undefined) => !!t && !!list && (list.includes("*") || list.includes(t));
    if (!has(now?.attacked, ifState.heroTurn.attacked) && !has(now?.entered, ifState.heroTurn.entered)) return false;
  }
  if (ifState.eventNotSubtype) {
    const other = eventCardId ? g.cards[eventCardId] : undefined;
    if (!other || hasCreatureType(g, other, ifState.eventNotSubtype)) return false;
  }
  if (ifState.selfStat) {
    const src = g.cards[sourceId];
    if (!src) return false;
    const value = creatureStats(g, src)[ifState.selfStat.stat];
    if (ifState.selfStat.max !== undefined && value > ifState.selfStat.max) return false;
    if (ifState.selfStat.min !== undefined && value < ifState.selfStat.min) return false;
  }
  if (ifState.echoDue && !g.cards[sourceId]?.echoDue) return false;
  if (ifState.selfCounters && (g.cards[sourceId]?.counters[ifState.selfCounters.kind] ?? 0) < ifState.selfCounters.atLeast) return false;
  return true;
}

export function triggerConditionHolds(g: GameState, onlyIf: TriggeredAbility["onlyIf"], controllerId: PlayerId, eventCardId?: CardInstanceId, eventPlayerId?: PlayerId): boolean {
  if (onlyIf === "eventPlayerMoreCreatures" || onlyIf === "eventPlayerMoreLands") {
    const type = onlyIf === "eventPlayerMoreCreatures" ? "Creature" : "Land";
    const count = (id: PlayerId) => (g.players[id]?.zones.battlefield ?? []).filter((c) => new RegExp(`\\b${type}\\b`).test(typeLineOf(g, g.cards[c]!))).length;
    return !!eventPlayerId && !!g.players[eventPlayerId] && count(eventPlayerId) > count(controllerId);
  }
  // Guardian Project : la créature arrivée n'a pas le nom d'une autre de vos créatures ni d'une carte de créature de votre cimetière.
  if (onlyIf === "uniqueName") {
    const entered = eventCardId ? g.cards[eventCardId] : undefined;
    const name = entered && nameOf(g, entered);
    if (!name) return false;
    const player = g.players[controllerId]!;
    const clash = (id: CardInstanceId, zone: "battlefield" | "graveyard") => {
      if (id === eventCardId) return false;
      const other = g.cards[id];
      if (!other || other.faceDown) return false;
      return /\bCreature\b/.test(zone === "battlefield" ? typeLineOf(g, other) : (g.cardData[other.cardId]?.typeLine ?? "")) && nameOf(g, other) === name;
    };
    return !player.zones.battlefield.some((id) => clash(id, "battlefield")) && !player.zones.graveyard.some((id) => clash(id, "graveyard"));
  }
  if (onlyIf === "noMonarch") return !g.monarch;
  if (onlyIf === "noSpellsLastTurn" || onlyIf === "twoSpellsLastTurn") {
    const last = g.lastTurnSpells?.turn === g.turn.number - 1 ? g.lastTurnSpells : undefined;
    return onlyIf === "noSpellsLastTurn" ? (last?.total ?? 0) === 0 : (last?.max ?? 0) >= 2;
  }
  if (onlyIf === "creatureDied") return g.creatureDiedTurn === g.turn.number;
  if (onlyIf === "controlsCommander") return controlsOwnCommander(g, controllerId);
  // M'Baku : le joueur attaqué par la créature de l'événement est le monarque.
  if (onlyIf === "defenderYou") return Boolean(eventCardId && g.combat?.attackers[eventCardId] === controllerId);
  if (onlyIf === "defenderMonarch") return Boolean(eventCardId && g.monarch && g.combat?.attackers[eventCardId] === g.monarch);
  if (onlyIf === "greatestArtifact") {
    const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
    const artifacts = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => g.cards[id]!).filter((c) => !c.faceDown && /\bArtifact\b/.test(typeLineOf(g, c)));
    const best = Math.max(0, ...artifacts.map(mv));
    return artifacts.some((c) => c.controllerId === controllerId && mv(c) === best);
  }
  if (onlyIf === "defenderMoreLands") {
    const defender = eventCardId ? g.combat?.attackers[eventCardId] : undefined;
    const lands = (id: PlayerId) => g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(g.cardData[g.cards[c]!.cardId]?.typeLine ?? "")).length;
    return Boolean(defender && g.players[defender] && lands(defender) > lands(controllerId));
  }
  if (onlyIf === "opponentMoreLands") {
    const lands = (id: PlayerId) =>
      g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(g.cardData[g.cards[c]!.cardId]?.typeLine ?? "")).length;
    const mine = lands(controllerId);
    return g.turnOrder.some((id) => id !== controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, controllerId) && lands(id) > mine);
  }
  return true;
}

/** Le permanent sacrifié avait-il ce type ? Changelin compris (Morophon sacrifié par Ashling). */
function sacrificedHasType(g: GameState, event: Extract<TriggerEvent, { type: "sacrificed" }>, subtype: string): boolean {
  const data = g.cardData[event.dataId];
  return typeLineHasCreatureType(event.typeLine, data?.faces?.[event.faceIndex]?.oracleText ?? data?.oracleText ?? "", subtype);
}

installTriggerTextCheck((text) => {
  const read = parsePermanentAbilities(text, "~", "Emblem");
  return read.triggers.length === 1 && read.activated.length === 0 && read.statics.length === 0 && read.unknown.length === 0 && read.triggers[0]!.effects.unknown.length === 0;
}, (text) => {
  // Seuls les effets statiques que l'emblème applique depuis la zone de commandement (`flashAllowed`, `extraEnterCounters`).
  const read = parsePermanentAbilities(text, "~", "Emblem");
  return read.triggers.length === 0 && read.activated.length === 0 && read.unknown.length === 0 && read.statics.length === 1 && ["flashFor", "othersEnterWithCounters"].includes(read.statics[0]!.kind);
});
