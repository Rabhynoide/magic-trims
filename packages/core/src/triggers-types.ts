import { type PermanentFilter } from "./effects.js";
import { type StaticCondition } from "./statics.js";
import type { TurnStep } from "./turn.js";
import { type ConditionPieces } from "./trigger-pieces.js";
import type { CardInstanceId, CastRecord, PlayerId, Zone } from "./types.js";

export type TriggerEvent =
  /** `cast` : le permanent arrive depuis la pile (il a été lancé). */
  | { type: "enters"; /** Le terrain a été joué (305.1), pas mis sur le champ de bataille par un effet. */ jouee?: true; cardId: CardInstanceId; controllerId: PlayerId; creature: boolean; /** Le premier jeton créé ce tour sous le contrôle de ce joueur (Akim). */ premierJeton?: true; cast?: boolean; /** Le sort devenu ce permanent a été lancé depuis la main. */ castFromHand?: boolean; /** La zone d'où le permanent arrive, si ce n'est ni la pile ni la main. */ fromZone?: string; land?: boolean; /** Amulet of Vigor : le permanent est arrivé engagé. */ tapped?: boolean; /** 107.3m : le X choisi pour le sort devenu ce permanent. */ x?: number }
  /** `granted` : capacités données à la créature jusqu'à la fin du tour (Malakir Rebirth). */
  /** `damagedBy` : les sources qui avaient blessé cette créature ce tour-ci (Rot Wolf). */
  | { type: "dies"; /** Shelob : qui contrôlait chaque source de ses blessures de ce tour, et la ligne de type de cette source alors. */ sourcesDeBlessures?: { par: PlayerId; types: string }[]; /** Elle était face cachée (708.9). */ faceDown?: true; /** Partie parce que sacrifiée (701.21a). */ sacrifie?: boolean; /** Elle bloquait, elle était modifiée (700.9) en mourant (dernière information connue). */ blocking?: boolean; modified?: boolean; /** Kardur, Doomscourge : la créature attaquait quand elle est morte (dernière information connue). */ attacking?: boolean; /** Baeloth Barrityl : elle était provoquée (701.15) ; Thijarian Witness : elle attaquait ou bloquait seule (506.5). */ provoquee?: true; seulAuCombat?: true; cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number; isToken: boolean; granted?: string[]; damagedBy?: CardInstanceId[]; /** Marqueurs qu'elle avait en partant (dernière information connue, 603.10a). */ counters?: Record<string, number>; /** Hateful Eidolon : les contrôleurs des Auras qui lui étaient attachées (dernière information connue). */ auraControllers?: PlayerId[]; /** Cass, Hand of Vengeance : les objets qui lui étaient attachés (dernière information connue). */ attachedIds?: CardInstanceId[]; /** Force et endurance en partant (dernière information connue). */ stats?: { power: number; toughness: number }; /** Sous-types en partant (dernière information connue : Otherworldly Escort « if it's not a Spirit »). */ subtypes?: string[]; /** Mots-clés de combat en partant (dernière information connue : Luminous Broodmoth « without flying »). */ keywords?: string[] }
  /** `nth` : combientième carte piochée par ce joueur ce tour-ci. */
  /** `drawStepNth` : combientième carte piochée pendant l'étape de pioche (absent hors de cette étape). */
  | { type: "draw"; playerId: PlayerId; nth?: number; drawStepNth?: number }
  /** `nth` : combientième gain (ou perte) de vie de ce joueur ce tour-ci (« for the first time each turn »). */
  | { type: "lifeGain"; playerId: PlayerId; amount: number; nth?: number }
  | { type: "lifeLoss"; playerId: PlayerId; amount: number; nth?: number }
  /** Un permanent devient monstrueux (701.37b). */
  | { type: "monstrous"; cardId: CardInstanceId }
  /** Renommée (702.112a) : le permanent devient renommé. */
  | { type: "renowned"; cardId: CardInstanceId }
  /** Évolution (702.100d) : la capacité d'évolution de la carte a mis des marqueurs +1/+1 sur elle. */
  | { type: "evolves"; cardId: CardInstanceId }
  /** Une carte est défaussée de la main de `playerId` (701.9) : Liliana's Caress, Necropotence. `cardId` : la carte, maintenant au cimetière. */
  | { type: "discarded"; playerId: PlayerId; cardId: CardInstanceId; /** Le contrôleur du sort ou de la capacité qui a causé la défausse (absent si c'est un coût ou la taille de main). */ cause?: PlayerId; /** « for the first time each turn » : les sortes de cartes déjà défaussées ce tour par ce joueur, avant cette action. */ dejaVu?: string[] }
  /** Un fait simple d'un joueur ou d'une carte (`triggers-evenements.ts`). `autreId` : le Véhicule piloté ; `lanceur` : qui avait lancé le sort contrecarré. */
  | { type: "action"; /** Psychic Battle : « doesn't trigger abilities of permanents named … ». */ saufNom?: string; action: import("./triggers-evenements.js").ActionSimple; playerId: PlayerId; cardId?: CardInstanceId; autreId?: CardInstanceId; amount?: number; premier?: boolean; lanceur?: PlayerId; /** « a spell or ability causes its controller to shuffle » : le contrôleur du sort ou de la capacité qui a mélangé. */ cause?: PlayerId }
  /** Une Aura devient attachée au permanent `hostId` (303.4, 701.3). */
  | { type: "attache"; cardId: CardInstanceId; hostId: CardInstanceId; controllerId: PlayerId }
  /** Recyclage (702.29) : `playerId` a recyclé `cardId` (déjà au cimetière) ; `x` : le X payé dans le coût de recyclage (Shark Typhoon). */
  | { type: "cycled"; playerId: PlayerId; cardId: CardInstanceId; x: number; /** Première carte recyclée ce tour par ce joueur. */ premier?: true }
  /** Une capacité activée (pas de mana) est mise sur la pile : `cardId` = la capacité sur la pile, `sourceId` = sa source (Rings of Brighthearth). */
  /** Une capacité déclenchée d'une créature vient d'aller sur la pile parce que cette créature arrivait (Aboleth Spawn) : `cardId` est la capacité. */
  | { type: "capaciteDArrivee"; cardId: CardInstanceId; playerId: PlayerId; /** Firebender Ascension : parce qu'elle attaquait, pas parce qu'elle arrivait. */ attaque?: true }
  | { type: "activated"; /** Dynaheir : le mana dépensé pour l'activer (601.2h). */ mana?: number; /** Le coût contient {T} (Haunting Wind : « without {T} in its activation cost »). */ engage?: true; /** Capacité activée d'une carte de cimetière. */ duCimetiere?: true; playerId: PlayerId; cardId: CardInstanceId; sourceId: CardInstanceId; typeLine: string; /** Capacité de loyauté (606.3) : Jaya's Phoenix, Repeated Reverberation. */ loyalty?: boolean; /** Le coût d'activation contient {X} (Unbound Flourishing). */ hasX?: boolean; /** Capacité d'épuisement (exhaust), de fanfaronnade (boast) ou de longue haleine (outlast). */ genre?: "exhaust" | "boast" | "outlast"; /** Verrak : points de vie payés pour l'activer. */ viePayee?: number; /** Ashnod the Uncaring : des permanents ont été sacrifiés pour l'activer. */ sacrifie?: true }
  /** `playerId` a surveillé (701.25 ; pas pour « surveil 0 », 701.25c) ; `nth` : combientième surveillance de ce joueur ce tour-ci. */
  | { type: "surveilled"; playerId: PlayerId; nth: number }
  | { type: "scried"; playerId: PlayerId; /** Combien de cartes ont été regardées (Celeborn the Wise). */ amount: number }
  /** Prolifération (701.34) : un joueur vient de proliférer (Ezuri, Stalker of Spheres : « Whenever you proliferate »). */
  | { type: "proliferated"; playerId: PlayerId }
  /** `playerId` a enquêté (701.16) : une fois par jeton Indice créé ainsi. */
  | { type: "investigated"; playerId: PlayerId }
  /** `playerId` a rassemblé des preuves (701.59). */
  | { type: "evidenceCollected"; playerId: PlayerId }
  /** Affrontement terminé (Sylvan Echoes : « whenever you clash and win »). */
  | { type: "clashed"; playerId: PlayerId; won: boolean }
  /** Pile ou face gagné ou perdu (705.2) : Tavern Scoundrel, Chance Encounter (« whenever you win a coin flip »). */
  | { type: "coinFlip"; playerId: PlayerId; won: boolean }
  /** Dés lancés (706) : « whenever you roll one or more dice » ; aussi le dé planaire (706.7). Un seul événement par instruction de lancer. */
  | { type: "diceRolled"; playerId: PlayerId; /** Résultat du dé (706.2), pour « whenever you roll a 4 or higher ». */ amount?: number; /** Rang du dé dans l'instruction (« one or more dice » : le premier seulement) et dans le tour (« your third die each turn »), et tous les résultats. */ rang?: number; duTour?: number; resultats?: number[]; /** Le résultat naturel (706.2) et le nombre de faces : « a natural 20 », « a die's highest natural result ». */ naturel?: number; faces?: number }
  /** 701.38 : tous les votes d'un effet sont exprimés (« whenever players finish voting »). */
  | { type: "voteFini"; voteBy: Record<PlayerId, string[]> }
  /** L'Anneau tente un joueur (701.54) ; `bearer` : la créature choisie comme porteur, s'il y en a une. */
  | { type: "ringTempted"; playerId: PlayerId; bearer?: CardInstanceId }
  /** Le marqueur d'aventure entre dans une salle de donjon (309.4c) : `cardId` est le donjon dans la zone de commandement. */
  | { type: "roomEntered"; playerId: PlayerId; cardId: CardInstanceId; room: string }
  /** Un joueur a terminé un donjon (309.7). */
  | { type: "dungeonCompleted"; playerId: PlayerId; name: string }
  /** Un joueur prend l'initiative (725.2). */
  | { type: "tookInitiative"; playerId: PlayerId }
  /** Un joueur devient le monarque (724.1) : seulement s'il ne l'était pas déjà. */
  | { type: "becameMonarch"; playerId: PlayerId }
  /** Des créatures de `playerId` blessent au combat `holderId`, qui a l'initiative (725.2) : l'initiative change de main par une capacité déclenchée. */
  /** La vitesse de `playerId` (joueur actif) peut augmenter (702.179) : un adversaire a perdu des PV pendant son tour. */
  | { type: "speedTrigger"; playerId: PlayerId }
  | { type: "initiativeHit"; playerId: PlayerId; holderId: PlayerId }
  /** Une créature a connivé (701.50). */
  | { type: "connived"; cardId: CardInstanceId; controllerId: PlayerId }
  /** 700.13 : `playerId` commet un crime (son sort ou sa capacité cible un adversaire, ce qu'il contrôle ou ses cartes au cimetière). */
  | { type: "crime"; playerId: PlayerId }
  /** `playerId` a découvert (701.57). */
  | { type: "discovered"; playerId: PlayerId; /** La valeur de la découverte (701.57). */ amount?: number }
  /** Une créature a exploré (701.44) ; `land` : la carte révélée était un terrain. */
  | { type: "explored"; cardId: CardInstanceId; controllerId: PlayerId; land: boolean }
  /** `playerId` a manifesté la terreur (701.62) ; `cardId` : la carte mise dans son cimetière de cette façon (Paranormal Analyst). */
  | { type: "manifestedDread"; playerId: PlayerId; cardId?: CardInstanceId }
  /** Une carte (pas un jeton) est mise dans le cimetière de `playerId` (son propriétaire), de n'importe où : Bloodchief Ascension. */
  | { type: "toGraveyard"; playerId: PlayerId; cardId: CardInstanceId; /** La zone d'où vient la carte (Undead Alchemist : « from their library »). */ from?: Zone; /** « for the first time each turn » (comme `discarded`). */ dejaVu?: string[] }
  /** Cartes meulées (701.17) en une instruction : `amount` = les cartes non-terrain (The Wise Mothman, Mirelurk Queen), `total` = toutes. */
  | { type: "milled"; playerId: PlayerId; amount: number; total: number; cardIds: CardInstanceId[] }
  /** Une carte meulée (Glowing One : « a player mills a nonland card ») ; un événement par carte. */
  | { type: "milledCard"; playerId: PlayerId; cardId: CardInstanceId; land: boolean }
  /** Le joueur paie le coût d'un sort : le mana dépensé ce tour pour lancer des sorts passe de `before` à `after` (dépenser N, 700.14). */
  | { type: "manaSpentCasting"; playerId: PlayerId; before: number; after: number }
  /** Une carte quitte le cimetière de son propriétaire `playerId` (603.10a : ses types sont ceux qu'elle avait au cimetière). */
  | { type: "leftGraveyard"; playerId: PlayerId; cardId: CardInstanceId; typeLine: string }
  /** Des blessures sont infligées à un joueur (toute source, combat compris) : Sower of Discord. */
  | { type: "playerDamaged"; lot?: number; playerId: PlayerId; amount: number; combat?: true }
  /** Selfless Squire : des blessures qui auraient été infligées à ce joueur ont été prévenues (615). */
  | { type: "damagePrevented"; playerId: PlayerId; amount: number }
  | { type: "step"; step: TurnStep; playerId: PlayerId }
  | { type: "landPlayed"; playerId: PlayerId; cardId?: CardInstanceId; /** La zone d'où le terrain a été joué. */ zone?: string; /** Prosper, Klaw : le terrain a été joué depuis l'exil. */ fromExile?: boolean }
  /** Grafted Exoskeleton : un Équipement (ou une Aura) se détache du permanent `hostId` ; `dataId`, `faceIndex` : pour regarder en arrière s'il a quitté le champ de bataille (603.10a). */
  | { type: "unattached"; cardId: CardInstanceId; hostId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number }
  /** `spell` : ce qu'on sait du sort (couleurs, valeur de mana, d'où il est lancé). */
  /** `copied` : la copie d'un sort (707.10) n'est pas lancée : seuls « cast or copy » (Magecraft) la voient. */
  | { type: "cast"; playerId: PlayerId; cardId: CardInstanceId; typeLine: string; spell?: CastRecord; copied?: boolean }
  | { type: "attacks"; cardId: CardInstanceId; /** Première déclaration de cette créature en attaquant ce tour (« attacks for the first time each turn »). */ first?: boolean }
  /** Les attaquants sont déclarés (« whenever you attack », « an opponent attacks you with two or more creatures ») : `attackers` → joueur attaqué. */
  | { type: "attackDeclared"; playerId: PlayerId; attackers: Record<CardInstanceId, PlayerId>; /** La plus grande force totale déjà déclarée attaquante ce tour par ce joueur, avant celle-ci. */ forceAvant?: number }
  /** 508.3e « Whenever you attack a player » : une fois par joueur attaqué (pas un planeswalker ni une bataille) ; `playerId` = le joueur attaqué. */
  | { type: "playerAttacked"; playerId: PlayerId; attackerId: PlayerId; /** Les attaquants déclarés contre ce joueur (Akiri : « with one or more equipped creatures »). */ cardIds?: CardInstanceId[] }
  /** Un remplacement de mise au cimetière de ce permanent a exilé une carte (Valentin). */
  | { type: "replacedExile"; sourceId: CardInstanceId; cardId: CardInstanceId }
  /** Un joueur perd la partie (104.3). */
  | { type: "playerLost"; playerId: PlayerId }
  /** Salles (709.5h-i) : une porte déverrouillée ; `full` : la Salle a maintenant ses deux portes déverrouillées. */
  /** Un joueur a fouillé sa propre bibliothèque (701.23) : Archivist of Oghma. */
  | { type: "searched"; playerId: PlayerId }
  | { type: "doorUnlocked"; playerId: PlayerId; cardId: CardInstanceId; door: 0 | 1; full: boolean }
  /** Les bloqueurs de `defender` sont déclarés et des créatures de `playerId` qui l'attaquent ne sont pas bloquées. */
  | { type: "unblocked"; playerId: PlayerId; defender: PlayerId; cardIds: CardInstanceId[] }
  /**
   * Une créature bloque : un événement par attaquant bloqué (`attackerId`, 509.3b « blocks a creature »). Les suivants portent `suite` :
   * « blocks » ne se déclenche qu'une fois (509.3a). `bloques` : combien d'attaquants elle bloque en tout (509.3e).
   */
  | { type: "blocks"; cardId: CardInstanceId; attackerId: CardInstanceId; suite?: true; bloques: number }
  /** Tide of War : « whenever one or more creatures block » : tous les bloqueurs du combat (un seul événement, quand le dernier défenseur, `playerId`, a déclaré). */
  | { type: "blockersDeclared"; playerId: PlayerId; blockers: CardInstanceId[] }
  /** Une créature attaquante devient bloquée (509.1h) : « Whenever ~ becomes blocked ». */
  | { type: "blocked"; cardId: CardInstanceId }
  /** Une créature est déclarée bloqueur de `cardId` : « becomes blocked by a creature » (509.3d), une fois par bloqueur. */
  | { type: "blockedBy"; cardId: CardInstanceId; blockerId: CardInstanceId }
  | { type: "exploits"; cardId: CardInstanceId; /** La créature sacrifiée (702.110b), telle qu'elle était. */ victime?: { typeLine: string; isToken: boolean; stats?: NonNullable<import("./types.js").StackAbility["sacrificedStats"]> } }
  /** Une carte ou un jeton renvoyé en main depuis le champ de bataille, ou une carte mise dans une bibliothèque depuis une autre zone. */
  | { type: "mouvement"; cardId: CardInstanceId; de: Zone; vers: "hand" | "library"; controllerId: PlayerId; typeLine: string; isToken: boolean }
  /** Un permanent est sacrifié (Ashling). */
  | { type: "sacrificed"; cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number; isToken: boolean; typeLine: string }
  /** Un permanent est détruit par un sort ou une capacité de `by` (Karmic Justice) ; `controllerId` : son contrôleur, `typeLine` : ses types avant la destruction. */
  | { type: "destroyedBy"; cardId: CardInstanceId; controllerId: PlayerId; by: PlayerId; isToken: boolean; typeLine: string }
  /** Un permanent change de contrôleur. */
  | { type: "controlChanged"; cardId: CardInstanceId; controllerId: PlayerId; /** Le contrôleur d'avant (« When you lose control of ~ »). */ previousControllerId?: PlayerId }
  /** Un permanent devient la cible d'un sort ou d'une capacité (`spellId`) contrôlé par `playerId` (garde). */
  | { type: "targeted"; /** Un sort sur la pile (Surrak), pas un permanent. */ enPile?: true; cardId: CardInstanceId; playerId: PlayerId; spellId: CardInstanceId; /** Combientième fois ce tour ce permanent devient la cible d'un sort ou d'une capacité de ce joueur (Valiant). */ nth?: number; /** Combientième fois ce tour, tous joueurs confondus (Angelic Cub). */ nthAll?: number; /** Unsettled Mariner : un joueur devient la cible (alors `cardId` est vide). */ targetPlayerId?: PlayerId }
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
  /** Un permanent revient en phase (702.26c). */
  | { type: "phasedIn"; cardId: CardInstanceId }
  /** Une carte ou un jeton est mis en exil depuis une autre zone. */
  | { type: "putIntoExile"; /** Le contrôleur du sort ou de la capacité qui exile (Ranar, Hero of Bretagard). */ par?: PlayerId; cardId: CardInstanceId; /** La zone d'où vient la carte et son propriétaire (Laelia : « from your library and/or your graveyard »). */ from?: Zone; ownerId?: PlayerId }
  /** Une créature est épuisée en attaquant (701.43). */
  | { type: "exerted"; cardId: CardInstanceId; playerId: PlayerId }
  /** Enrôlement (702.154a) : l'attaquant `cardId` a engagé une créature de force `amount` pour son coût d'enrôlement. */
  | { type: "enlisted"; cardId: CardInstanceId; amount: number }
  /** Une carte avec la folie est défaussée en exil (702.35a). */
  | { type: "madnessExiled"; cardId: CardInstanceId }
  /** Hantise (702.55a) : un sort est mis au cimetière pendant sa résolution. */
  | { type: "sortResolu"; cardId: CardInstanceId }
  /** Miracle (702.94a) : la première carte piochée du tour est révélée. */
  | { type: "miracleRevealed"; cardId: CardInstanceId }
  /** « Reveal the first card you draw each turn » : révélée par ce permanent. */
  | { type: "premiereRevelee"; playerId: PlayerId; cardId: CardInstanceId; sourceId: CardInstanceId }
  /** Un permanent se transforme (701.28) ; `dayNight` : le jour ou la nuit a changé (726). */
  | { type: "transformed"; cardId: CardInstanceId; controllerId: PlayerId }
  | { type: "dayNightChanged"; to: "day" | "night" }
  /** Mutation (702.140d) : un sort qui mute a fusionné avec ce permanent. */
  | { type: "mutated"; cardId: CardInstanceId; controllerId: PlayerId }
  /** Un permanent devient engagé (coût {T}, attaque, effet). */
  | { type: "tapped"; cardId: CardInstanceId; controllerId: PlayerId; /** Avec `forMana` : les couleurs du mana produit. */ couleurs?: string[]; /** Premier engagement de ce permanent ce tour. */ premier?: true; /** Engagée en étant déclarée attaquante (508.1f ; Verity Circle). */ enAttaquant?: true; /** Engagé pour une capacité de mana (Forbidden Orchard : « Whenever you tap ~ for mana »). */ forMana?: boolean; /** Le joueur dont le sort, la capacité ou le coût l'engage (« you tap an untapped creature … »). */ by?: PlayerId }
  /** Un Véhicule est piloté (« Whenever this Vehicle becomes crewed »). */
  /** Une Classe monte au niveau `level` (« When this Class becomes level 2 »). */
  | { type: "classLevel"; cardId: CardInstanceId; level: number }
  | { type: "crewed"; cardId: CardInstanceId; crewIds: CardInstanceId[]; first: boolean }
  /** Un permanent subit des blessures (Body of Knowledge). */
  | { type: "damaged"; lot?: number; cardId: CardInstanceId; amount: number; /** Le contrôleur de la source des blessures (Rona : « that source's controller »). */ sourceControllerId?: PlayerId; /** La créature appariée avec le permanent blessé à ce moment-là (âme liée, Donna Noble). */ pairedWith?: CardInstanceId; /** Première fois ce tour (Hercules). */ first?: boolean; /** Blessures de combat (Wall of Essence : « is dealt combat damage »). */ combat?: boolean; /** Ce qu'était le permanent blessé, s'il meurt de ces blessures (la capacité se déclenche quand même, 603.2). */ was?: { controllerId: PlayerId; dataId: string; faceIndex: number } }
  /**
   * Une source inflige des blessures (120.2) : `cardId` = la source (le permanent, ou le sort), `controllerId` = son contrôleur ;
   * le destinataire est un joueur (`playerId`) ou un permanent (`targetId`). Une capacité « Whenever ~ deals damage » ne se déclenche
   * qu'une fois pour des blessures infligées en même temps (603.2c) : voir le regroupement dans `flushTriggers`.
   */
  | { type: "damageDealt"; /** L'endurance de la créature blessée, au moment des blessures. */ endurance?: number; /** L'événement parmi ceux d'une même résolution (`V.lot`), pour le regroupement 603.2c. */ lot?: number; /** La source est un sort (« an instant or sorcery spell you control deals damage »). */ sort?: boolean; /** Ce sort ne cible que le permanent blessé (Imodane) : noté tout de suite, ses cibles s'effacent quand il quitte la pile. */ cibleSeule?: boolean; cardId: CardInstanceId; controllerId: PlayerId; amount: number; combat: boolean; /** Blessures en surplus infligées à une créature (120.4a). */ excess?: number; playerId?: PlayerId; targetId?: CardInstanceId; /** La source si c'est un permanent (elle peut mourir de blessures simultanées : sa capacité se déclenche quand même, 603.2). */ was?: { dataId: string; faceIndex: number }; /** Les Auras et Équipements attachés à la source à ce moment-là (Armadillo Cloak : « enchanted creature deals damage », même si la créature meurt). */ attachments?: { cardId: CardInstanceId; controllerId: PlayerId; dataId: string; faceIndex: number }[] }
  /** Des marqueurs sont mis sur un permanent (122.6) : `before` = le nombre de marqueurs de ce genre avant (Shang-Chi : « the tenth +1/+1 counter »). */
  | { type: "countersPut"; lot?: number; cardId: CardInstanceId; kind: string; amount: number; before: number; /** Première pose de cette sorte de marqueurs sur ce permanent ce tour. */ premierDuGenre?: true; /** Première pose de marqueurs sur ce permanent ce tour (Danny Pink). */ first?: boolean; /** Le joueur dont l'effet a mis les marqueurs (Captain Marvel : « Whenever you put one or more counters on another creature »). */ by?: PlayerId }
  /** Une créature inflige des blessures de combat à un joueur. */
  | { type: "combatDamage"; cardId: CardInstanceId; controllerId: PlayerId; playerId: PlayerId; amount: number; /** Le joueur blessé était le monarque quand les blessures ont été infligées (avant le changement de monarque, 724.2). */ wasMonarch?: boolean }
  /** Un permanent inflige des blessures hors combat à un joueur (Keen Sense : « deals damage to an opponent »). */
  | { type: "playerDamage"; /** La source est un permanent qui n'est pas une créature. */ horsCreature?: true; lot?: number; cardId: CardInstanceId; controllerId: PlayerId; playerId: PlayerId; amount: number }
  /** Des marqueurs de savoir arrivent sur une saga : de `from` à `to`. */
  | { type: "lore"; cardId: CardInstanceId; from: number; to: number }
  /** Archenemy (701.32) : `playerId` a mis en marche la machination `cardId` (face visible dans la zone de commandement). */
  | { type: "schemeSetInMotion"; playerId: PlayerId; cardId: CardInstanceId }
  /** Le dernier marqueur de défense d'un Siège a été retiré (310.12b). */
  | { type: "defeated"; cardId: CardInstanceId }
  /** Déclencheur d'état (603.8) : le contrôleur de la source a assez de points de vie (Transcendence). */
  | { type: "lifeState"; cardId: CardInstanceId }
  /** `auras` : les auras attachées au permanent quand il est parti (Kaya's Ghostform). */
  | {
      type: "leaves";
      /** Son propriétaire, si ce n'est pas son contrôleur (un jeton n'existe plus quand la capacité se résout). */
      ownerId?: PlayerId;
      /** Zurgo Stormrender : attaquait ou bloquait en partant ; sacrifié (Urza's Miter : « if it wasn't sacrificed »). */
      attacking?: boolean;
      blocking?: boolean;
      sacrifie?: boolean;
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
      /** Mots-clés de combat en partant, et modifiée (700.9) : « a modified creature you control leaves the battlefield ». */
      keywords?: string[];
      modified?: boolean;
      /** Teysa Karlov : ses statiques « a creature dying causes … an additional time » en partant (dernière information connue, 603.10a). */
      dyingDoublers?: number;
      /** Hushbringer : mort en même temps que d'autres créatures, il empêche encore leurs capacités (603.10a). */
      empecheLesMorts?: true;
      stats?: { power: number; toughness: number };
      /** 603.10a : les départs de même numéro sont simultanés (même effet, même passage de blessures de combat ou d'actions d'état). */
      batch?: number;
    };


/** Qui, par rapport au contrôleur de la capacité. */
export type Whose = "you" | "opponent" | "any";


/** Pièces communes (`trigger-pieces.ts`) : filtre de l'objet, « another », moment (« during your turn »). */
export type TriggerCondition = TriggerConditionBase & ConditionPieces;


type TriggerConditionBase =
  /** Événements lus en dernier recours (blessures filtrées, marqueurs, mana, défausse groupée…) : voir `triggers-evenements.ts`. */
  | { on: "evenement"; quoi: import("./triggers-evenements.js").Evenement }
  /** Sower of Discord : « damage is dealt to one of the chosen players ». */
  | { on: "playerDamaged"; chosen: true }
  /** Selfless Squire : « Whenever damage that would be dealt to you is prevented » ; Darien : « Whenever you're dealt damage » (`dealt`). */
  | { on: "youPrevented" }
  /** Hantise (702.55) : le sort mis au cimetière pendant sa résolution ; la créature hantée meurt (la source est en exil). */
  | { on: "sortResolu" }
  | { on: "hanteeMeurt" }
  /** Curse of Opulence : « Whenever enchanted player is attacked » (508.3e, une fois par combat). */
  | { on: "enchantedPlayerAttacked" }
  /** Imprison This Insolent Wretch : « When the chosen player is attacked or becomes the target of a spell or ability » (`chosenPlayers` de la source). */
  | { on: "chosenPlayer"; attacked?: boolean; targeted?: boolean }
  | { on: "youDealt" }
  /** `ifCast` : « When ~ enters, if it was cast, … » (Wedding Ring). */
  /**
   * `legendary`, `nontoken`, `token` : « another legendary permanent » (Yoshimaru), « a nontoken creature » (The Great Henge) ;
   * `types` : « an artifact enters », « an artifact creature » (tous ces types à la fois).
   */
  | {
      on: "enters";
      /** Deep Gnome Terramancer : « without being played ». */ sansEtreJouee?: true;
      /** Infinite Reflection : « ~ enters attached to a creature ». */ attachee?: true;
      self: boolean;
      another: boolean;
      creature: boolean;
      whose: Whose;
      ifCast?: boolean;
      /** « one or more artifacts you control enter » : une fois par action, quel que soit le nombre d'arrivées. */
      batched?: boolean;
      /** Kotis : arrivée d'un cimetière, ou lancée d'un cimetière. */
      duCimetiereOuLancee?: true;
      land?: boolean;
      minPower?: number;
      subtype?: string;
      orSelf?: boolean;
      legendary?: boolean;
      nontoken?: boolean;
      token?: boolean;
      /** Amulet of Vigor : « a permanent you control enters tapped » (arrivé engagé). */
      tapped?: boolean;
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
      /** Brainstealer Dragon : « a nonland permanent an opponent owns enters the battlefield under your control » (propriétaire adverse ; « they » = ce propriétaire). */
      nonland?: boolean;
      ownedByOpponent?: boolean;
      /** « enters from anywhere other than a graveyard or exile ». */
      pasDepuis?: Zone[];
      /** « enters from anywhere other than your hand » (un jeton n'arrive d'aucune zone, 111.7 : il ne compte pas). */
      pasDeLaMain?: true;
      /** Triarch Praetorian : « enters from a graveyard » (la zone d'où le permanent arrive). */
      fromGraveyard?: boolean;
      /** Flayer of the Hatebound : « enters from your graveyard » (le propriétaire de la carte est le contrôleur de la source). */
      fromYourGraveyard?: boolean;
      /** Faldorn : « a land you control enters from exile » (la zone d'où le permanent arrive). */
      fromExile?: boolean;
      /** Curse of the Restless Dead : « a land enchanted player controls enters » (le joueur ensorcelé par cette Aura). */
      enchantedPlayer?: boolean;
      /** The Blue Spirit : « enters during combat ». */
      pendantCombat?: true;
    }
  /** `batched` : « one or more … die » se déclenche une fois par action, quel que soit le nombre de morts. */
  /** `damagedBySelf` : « a creature dealt damage by ~ this turn dies » (Rot Wolf). `notOwned` : « a creature you control but don't own dies » (Thieving Amalgam). */
  | { on: "dies"; /** Shelob : « dealt damage this turn by a Spider you controlled ». */ blesseeParTon?: string; /** Cryptic Pursuit : « a face-down creature you control dies » (708.9). */ faceDown?: true; /** My Undead Horde Awakens : « a creature put onto the battlefield with ~ dies » (`putWith` de la source). */ putWithSource?: boolean; /** Kardur : « an attacking creature dies ». */ attacking?: boolean; /** Baeloth Barrityl : « a goaded attacking or blocking creature dies » (dernière information connue). */ provoquee?: true; auCombat?: true; self: boolean; others: boolean; whose: Whose; batched?: boolean; notOwned?: boolean; subtype?: string; /** Skemfar Avenger : « Elf or Berserker » (l'un ou l'autre). */ subtypes?: string[]; legendary?: boolean; nontoken?: boolean; damagedBySelf?: boolean; /** Luminous Broodmoth : « a creature you control without flying dies » (dernière information connue ; `without` : elle n'avait aucun de ces mots-clés). */ keyword?: { keywords: string[]; without?: boolean } }
  /** `nth` : « draw your second card each turn ». */
  /** `controlsSameName` : « an opponent who controls an artifact named ~ » ; `theirTurn` : « during their turn ». */
  /** `legendary` : « play a legendary land » (Shanid). */
  /** `cardType` : « you discard a land card », « a noncreature, nonland card » (la carte défaussée a ces types, mots séparés par « , ») ; `notSelf` : « cycle or discard another card » (pas la source). */
  /** « Whenever one or more nonland cards are milled » (`each` = « a player mills a nonland card » : une fois par carte). */
  | { on: "milled"; whose: Whose; nonland?: boolean; each?: boolean }
  | { on: "draw" | "lifeGain" | "lifeLoss" | "landPlayed" | "discarded" | "toGraveyard"; whose: Whose; /** Rendmaw : « a card with two or more card types » (`landPlayed`). */ minTypes?: number; nth?: number; /** Lady Octopus : « your first or second card each turn ». */ nthMax?: number; /** Wiretapping : « your first card during each of your draw steps ». */ premiereDeLEtape?: true; /** Ob Nixilis, Captive Kingpin : « lose exactly 1 life » (la quantité de l'événement est exactement celle-ci). */ exactAmount?: number; cardType?: string; notSelf?: boolean; controlsSameName?: boolean; theirTurn?: boolean; /** Tataru Taru : « if it isn't that player's turn » (le joueur de l'événement n'est pas le joueur actif). */ notTheirTurn?: boolean; legendary?: boolean; /** Dennick : « one or more … cards are put into graveyards » (une fois par action). */ batched?: boolean; /** Undead Alchemist : « a creature card is put into an opponent's graveyard from their library » (seulement depuis la bibliothèque). */ fromLibrary?: boolean; /** Orcish Bowmasters : « except the first one they draw in each of their draw steps ». */ exceptFirstInDrawStep?: boolean; /** Worldspine Wurm : « When ~ is put into a graveyard from anywhere » (la carte elle-même, capacité qui fonctionne depuis le cimetière). */ selfOnly?: boolean; /** Yuma, Proud Protector : « a Desert card » (sous-type de la carte). */ cardSubtype?: string; /** Disa the Restless : « … from anywhere other than the battlefield ». */ notFromBattlefield?: boolean; /** Prosper, Tome-Bound : « you play a land from exile ». */ fromExile?: boolean; /** Desert Warfare : « … from your hand or library ». */ fromHandOrLibrary?: boolean }
  /** Shark Typhoon : « When you cycle this card » (`self`), « Whenever you cycle a card ». */
  | { on: "cycled"; whose: Whose; self: boolean; /** « you cycle another card » (Drannith Healer). */ notSelf?: boolean }
  /** Archenemy (701.32, 904.9) : « When you set this scheme in motion » (la machination elle-même). */
  | { on: "schemeSetInMotion"; /** My Laughter Echoes : « whenever you set a non-ongoing scheme in motion » (une autre machination, pas « Ongoing »). */ nonOngoing?: boolean }
  /** « When ~ becomes monstrous » (701.37b). */
  | { on: "monstrous" }
  | { on: "renowned" }
  /** « Whenever this creature evolves » (702.100d). */
  | { on: "evolves" }
  /** Rings of Brighthearth : « Whenever you activate an ability » ; Kurkesh : « … an ability of an artifact » (`artifact`). */
  | { on: "activated"; whose: Whose; /** Dynaheir : « by spending four or more mana to activate it ». */ minMana?: number; /** Bill Potts : « an ability that targets only ~ ». */ targetsOnlySelf?: true; artifact?: boolean; /** « you activate a loyalty ability » (606.3). */ loyalty?: boolean; /** Leori : « an ability of a Jace planeswalker » (sous-type du planeswalker source). */ planeswalkerType?: string; /** Illusionist's Bracers : « an ability of equipped creature is activated ». */ attachedHost?: boolean; /** Unbound Flourishing : « an ability with {X} in its activation cost ». */ hasX?: boolean }
  /** Dimir Spybug : « Whenever you surveil » ; Whispering Snitch : « … for the first time each turn » (`first`). */
  | { on: "surveilled"; whose: Whose; first?: boolean }
  /** « Whenever you scry » ; avec `orSurveil` : « Whenever you scry or surveil » (Matoya, Saheeli, Consul of Oversight). */
  | { on: "proliferated"; whose: Whose }
  | { on: "scried"; whose: Whose; orSurveil?: boolean; /** River Song : « scries, surveils, or searches their library ». */ orSearch?: boolean }
  /** Lonis, Cryptozoologist… : « Whenever you investigate ». */
  | { on: "investigated"; whose: Whose }
  /** Surveillance Monitor, Evidence Examiner : « Whenever you collect evidence ». */
  | { on: "evidenceCollected"; whose: Whose }
  | { on: "clashed"; whose: Whose; won?: boolean }
  /** Tide of War : « Whenever one or more creatures block ». */
  | { on: "blockersDeclared" }
  /** « Whenever you win a coin flip » (`won`) / « Whenever you lose a coin flip » (`won: false`) / « Whenever a player flips a coin ». */
  | { on: "coinFlip"; whose: Whose; won?: boolean }
  | { on: "voteFini" }
  | { on: "diceRolled"; whose: Whose; /** « one or more dice » : une fois par instruction de lancer. */ groupe?: true; /** « your third die each turn ». */ rangDuTour?: number; /** Mr. House : « whenever you roll a 4 or higher ». */ min?: number; /** Atomwheel Acrobats : « you roll a 1 or 2 ». */ max?: number; /** Critical Hit : « a natural 20 » ; Netherese Puzzle-Ward : « a die's highest natural result ». */ naturel?: number | "max" }
  /** « Whenever the Ring tempts you » ; `chosen` : « Whenever you choose a creature as your Ring-bearer ». */
  | { on: "ringTempted"; whose: Whose; chosen?: boolean }
  /** Capacité de salle de donjon : « When you venture into this room ». */
  | { on: "roomEntered" }
  /** « Whenever you take the initiative » (725.2). */
  | { on: "tookInitiative"; whose: Whose }
  /** « Whenever you become the monarch » (Custodi Lich), « Whenever an opponent becomes the monarch » (Knights of the Black Rose). */
  | { on: "becameMonarch"; whose: Whose }
  /** « Whenever one or more creatures a player controls deal combat damage to you » (725.2, carte désignation de l'initiative). */
  | { on: "initiativeHit" }
  /** Désignation de vitesse : « Whenever an opponent loses life during your turn, … increase your speed by 1 ». */
  | { on: "speedTrigger" }
  /** « Whenever you complete a dungeon ». */
  | { on: "dungeonCompleted"; whose: Whose }
  /** Glorious Purpose : « Whenever a creature you control connives ». */
  | { on: "connived"; whose: Whose }
  /** Patrolling Peacemaker : « Whenever an opponent commits a crime » (700.13). */
  | { on: "crime"; whose: Whose }
  /** « Whenever you discover ». */
  | { on: "discovered"; whose: Whose }
  /** Lurking Chupacabra : « Whenever a creature you control explores ». */
  | { on: "explored"; whose: Whose; /** Nicanzil : la carte explorée est (ou non) un terrain. */ terrain?: boolean }
  /** Paranormal Analyst : « Whenever you manifest dread ». */
  | { on: "manifestedDread"; whose: Whose }
  /** `enchanted` : « enchanted player's upkeep » (aura sur un joueur) ; `first` : « first upkeep each turn ». */
  | { on: "step"; step: "upkeep" | "draw" | "main1" | "main2" | "beginCombat" | "endCombat" | "end" | /** Capacités retardées seulement (Waylay). */ "cleanup"; whose: Whose; enchanted?: boolean; first?: boolean; /** Archivist of Gondor : « the monarch's end step » (le tour du monarque). */ monarch?: boolean; /** « the upkeep of enchanted creature's controller » (Unstable Mutation) : le tour du contrôleur du permanent enchanté. */ attachedController?: boolean }
  /** `whileCommander` : « When you cast this spell while you control your commander » (vérifié au lancement seulement). */
  | ({ on: "cast"; whose: Whose; self?: boolean; whileCommander?: boolean; /** Rory Williams : « When you cast this spell from anywhere other than exile ». */ notFromExile?: boolean; /** Eye of the Storm : « casts an instant or sorcery card » : une carte, pas une copie lancée (707.12). */ carte?: true; /** Magecraft : « Whenever you cast or copy an instant or sorcery spell ». */ orCopy?: boolean; /** Kalamax, The Twelfth Doctor : « Whenever you copy a spell » (la copie seulement, 707.10). */ copie?: true; /** Victime, réplique (702.153a, 702.56a) : « if a casualty / replicate cost was paid for it » (si intervenant, 603.4). */ paid?: "casualty" | "replicate" | "conspire" } & CastFilter)
  /**
   * « Whenever ~ attacks », « … blocks », « … attacks or blocks ». `defender` : le joueur attaqué
   * (« attacks you », « attacks one of your opponents », « attacks the monarch ») ; `attached` : « equipped creature attacks » ;
   * `keyword` : « a creature with flying attacks you ».
   */
  /** `orBecomesBlocked` : Bushido, « blocks or becomes blocked ». */
  | { on: "combat"; /** Nihiloor : « you attack with a creature an opponent owns » : « that player » est son propriétaire. */ proprietaire?: true; attacks: boolean; blocks: boolean; /** Ce que l'attaquant attaque : un adversaire, un adversaire ou son planeswalker, le joueur ensorcelé, une bataille (avec `filter`). */ attaque?: "adversaire" | "adversaireOuPlaneswalker" | "enchante" | "bataille"; /** Kaalia of the Vast : « attacks an opponent » : un joueur attaqué (pas un planeswalker ni une bataille). */ playerOnly?: boolean; /** Aurelia, Godo : « attacks for the first time each turn ». */ first?: boolean; /** Aradesh, the Founder : « if it enlisted a creature this combat » (702.154c, vérifié au déclenchement). */ enlisted?: boolean; /** Razorfield Ripper : « this creature or equipped creature attacks ». */ orSelf?: boolean; orBecomesBlocked?: boolean; /** Inferno Elemental : « blocks or becomes blocked by a creature » (une fois par bloqueur, 509.3d ; « that creature » est l'autre créature). */ orBecomesBlockedBy?: boolean; anyCreature?: boolean; defender?: "you" | "opponent" | "monarch" | "moreLife" | "mostLife"; attached?: boolean; keyword?: string; /** « attacks alone » (Exalted-like, Nef-Crop Entangler). */ alone?: boolean; /** Bataillon : « ~ and at least two other creatures attack » (nombre minimal d'autres attaquants). */ withOthers?: number; /** « blocks a creature with flying » : le bloqué a ce mot-clé. */ blocksKeyword?: string; /** « ~ blocks a creature » (509.3b) : une fois par attaquant bloqué. */ blocksOne?: true; /** Lairwatch Giant : « blocks two or more creatures » (509.3e). */ blocksMin?: number; /** Entraînement (702.149a) : « attacks with another creature with greater power ». */ withGreaterPower?: boolean; /** Seller (702.171) : « attacks while saddled ». */ saddled?: boolean; /** « a Hero you control attacks », « a creature you control of the chosen type attacks » (Kindred Discovery) : une créature que vous contrôlez, de ce sous-type ou du type choisi. */ yours?: { subtype?: string; chosenType?: boolean; /** Tome of Legends : « your commander attacks ». */ commander?: boolean; /** Reyav : « a creature you control that's enchanted or equipped attacks » (au moins une Aura ou un Équipement attaché). */ attachedState?: boolean } }
  /** Ichorclaw Myr : « Whenever ~ becomes blocked ». */
  | { on: "becomesBlocked"; /** She-Hulk : « a Hero you control becomes blocked » (une autre créature que la source). */ whose?: Whose; subtype?: string }
  /** « Whenever ~ becomes blocked by a creature » : une fois par bloqueur. */
  /** `withoutKeyword` : Flanking, « by a creature without flanking ». */
  | { on: "becomesBlockedBy"; withoutKeyword?: string; /** Infiltration Lens : « equipped creature becomes blocked by a creature ». */ attached?: boolean }
  /**
   * Une fois par déclaration des attaquants : « Whenever you attack » ; « Whenever an opponent attacks you
   * with two or more creatures » (`defender`, `min`).
   */
  /** `commander` : « Whenever you attack with your commander » (W'Kabi) : un de vos commandants fait partie des attaquants. */
  /** Prodigy's Prototype : `vehicles` — « Whenever one or more Vehicles you control attack » (au moins un Véhicule parmi les attaquants). */
  | { on: "attack"; whose: Whose; defender?: "you" | "initiative"; /** Frontier Warmonger : « one or more creatures attack one of your opponents or a planeswalker they control » : une capacité par adversaire attaqué, avec ses attaquants (`batch`). */ perOpponentDefender?: boolean; min?: number; /** Nature Shields Its Own : « attack you » : les attaquants d'un planeswalker ou d'une bataille ne comptent pas. */ playerOnly?: boolean; commander?: boolean; /** Avec `commander` : « with this creature and/or your commander » (la source attaque aussi, Ainok Strike Leader). */ orSelf?: boolean; vehicles?: boolean; /** Akki Battle Squad : « one or more modified creatures you control attack » (au moins un attaquant modifié). */ modified?: boolean; /** Exalted : « a creature you control attacks alone » (506.5). */ alone?: boolean; /** Mila, Crafty Companion : « an opponent attacks one or more planeswalkers you control ». */ yourPlaneswalkers?: boolean; /** Vrestin, Menoptra Leader : « Whenever you attack with one or more Insects » : au moins un de vos attaquants correspond ; ceux-là forment le lot (`ability.batch`). */ attackersWith?: PermanentFilter }
  /** Coveted Jewel : « Whenever one or more creatures an opponent controls attack you and aren't blocked ». */
  | { on: "unblocked"; whose: Whose; /** « attacks a player and isn't blocked » : un joueur attaqué, pas un planeswalker ni une bataille. */ playerOnly?: boolean }
  /** « Whenever you sacrifice a nontoken Elemental » : `subtype` (ou type), `nontoken`. */
  | { on: "sacrificed"; whose: Whose; subtype?: string; nontoken: boolean; /** Mirkwood Bats : « you create or sacrifice a token » : seulement un jeton sacrifié. */ token?: boolean; /** Ordeal of Nylea : « When you sacrifice this Aura » : seulement la source elle-même (elle regarde en arrière, 603.10a). */ self?: boolean; /** Astrid Peth : « a Clue or Food » (l'un ou l'autre). */ orSubtype?: string }
  /** Bronze Bombshell : « When a player other than ~'s owner controls it ». */
  | { on: "controlledByNonOwner" }
  /** Valentin : « When you do » après « exile it instead » (le remplacement de ce permanent vient d'exiler une carte). */
  | { on: "replacedExile" }
  /** Withengar Unbound : « Whenever a player loses the game » (104.3a : concéder, c'est perdre). */
  | { on: "playerLost"; whose: Whose }
  /** Khârn : « When you lose control of ~ » (contrôlée par le joueur qui l'a perdu). */
  | { on: "lostControl" }
  /** Risky Move : « When you gain control of ~ from another player ». */
  | { on: "controleGagne" }
  /** Zidane, Tantalus Thief : « an opponent gains control of a permanent from you » (regarde en arrière, 603.10a : vaut aussi pour la source elle-même). */
  | { on: "controlePris"; filtre: PermanentFilter }
  /** « When ~ exploits a creature ». */
  | { on: "exploits"; /** Colonel Autumn : « a creature you control exploits a creature ». */ yours?: boolean }
  /** Épuiser (701.43) : la créature elle-même (`self`) ou une créature d'un joueur (« Whenever you exert a creature »). */
  | { on: "exerted"; self?: boolean; whose?: Whose }
  | { on: "enlisted" }
  /** « Whenever ~ becomes untapped ». */
  | { on: "untapped"; /** « during your untap step » (The Ninth Doctor). */ untapStep?: boolean }
  /** « Whenever a permanent you control is turned face up » (`self` : « When ~ is turned face up »). */
  | { on: "turnedFaceUp"; whose: Whose; self?: boolean; /** Experiment Twelve, Salt Road Ambushers : « another creature you control », « ~ or another … » ; `creature` : seulement une créature. */ another?: boolean; orSelf?: boolean; creature?: boolean }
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
  | { on: "tapped"; /** « one or more … become tapped » : une fois par action. */ batched?: boolean; whose: Whose; types: string[]; /** City of Brass : « Whenever this land becomes tapped ». */ self?: boolean; /** Forbidden Orchard : « Whenever you tap ~ for mana » (engagé pour une capacité de mana, 106.12a). */ forMana?: boolean }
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
      /** Curse of Hospitality : « … to enchanted player ». */
      auJoueurEnchante?: true;
      /** Hellish Rebuke : « deals damage to the player who cast ~ » : ce joueur, par son nom. */
      joueurNomme?: string;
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
      /** Kutzil, Malamet Exemplar : « creatures you control each with power greater than its base power » (la force actuelle dépasse la force de base, 208.4). */
      powerAboveBase?: boolean;
      /** Malcolm, Ramirez DePietro : « one or more Pirates you control deal damage » (type de créature de la source, Changelin compris). */
      subtype?: string;
      /** Hordewing Skaab : « deal combat damage to one or more of your opponents » : une seule capacité pour tout le lot ; `eventAmount` = le nombre d'adversaires blessés. */
      oncePerBatch?: boolean;
      /** Tamiyo, Upriser Crowned : « while you're the monarch » : le joueur blessé était le monarque au moment des blessures. */
      whileMonarch?: boolean;
    }
  /**
   * « Whenever one or more cards leave your graveyard » (Desecrated Tomb, Quintorius) : `batched`, une seule fois pour les cartes
   * qui partent ensemble ; « a creature card leaves your graveyard » : une fois par carte. `types` : l'un de ces types de carte.
   */
  | { on: "leftGraveyard"; batched: boolean; types?: string[] }
  /** Dépenser N (700.14) : « Whenever you expend 4 » (Bark-Knuckle Boxer). */
  | { on: "expend"; n: number }
  /** « Whenever ~ is dealt damage ». */
  | { on: "damaged"; /** Rona : « a source deals damage to ~ » : le joueur de l'événement est le contrôleur de la source. */ sourceController?: boolean; /** Innocent Bystander : « is dealt 3 or more damage » (une seule source, en une fois). */ minAmount?: number; /** Wrathful Raptors : « a Dinosaur you control is dealt damage » (le permanent blessé répond à ce filtre, de son contrôleur d'après la source). */ permanent?: PermanentFilter; /** Donna Noble : la source ou la créature appariée avec elle (702.95). */ orPaired?: boolean; /** Hercules : « for the first time each turn ». */ first?: boolean; /** Wall of Essence : « is dealt combat damage ». */ combat?: boolean; /** Smaug the Impenetrable : « is dealt noncombat damage ». */ noncombat?: boolean; /** Frozen Solid : « enchanted creature is dealt damage » (le permanent auquel la source est attachée). */ attached?: boolean }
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
      /** The Red Terror : « a red source you control deals damage » (couleur de la source : W, U, B, R, G). */
      color?: string;
      /** Ghyrson Starn : « another source you control … » (pas la source de la capacité). */
      another?: boolean;
      /** Ghyrson Starn : « deals exactly 1 damage » (les blessures de l'événement valent exactement ce nombre). */
      exactly?: number;
      /** Taii Wakeen : « equal to that creature's toughness » (les blessures déjà marquées ne comptent pas). */
      egalesALEndurance?: true;
      /** Ghyrson Starn : « … to a permanent or player » : un déclenchement par destinataire (le destinataire est « that permanent or player »). */
      recipient?: boolean;
    }
  /** Shang-Chi : « When the tenth +1/+1 counter is put on ~ » (`nth`) ; sans `nth` : à chaque pose de marqueurs. */
  /** `kind: "*"` : n'importe quel marqueur ; `firstEachTurn` : « one or more counters are put on ~ for the first time each turn » (Danny Pink). */
  | { on: "countersPut"; kind: string; nth?: number; firstEachTurn?: boolean; /** Terrasymbiosis : « on a creature you control ». */ yours?: boolean; /** « you put one or more -1/-1 counters on a creature » (Nest of Scarabs) : sur n'importe quelle créature, par vous. */ byYouOnAny?: boolean; /** Captain Marvel, Apex Avenger : « you put one or more counters on another creature » (une autre créature, par vous). */ byYouOnOther?: boolean; /** Kate Stewart : « you put one or more time counters on a permanent you control » (tout permanent, par vous). */ byYouOnPermanent?: boolean }
  /** Garde (ward) : « Whenever ~ becomes the target of a spell or ability an opponent controls ». */
  | { on: "targeted"; /** La garde elle-même (702.21) : Nowhere to Run l'empêche de se déclencher. */ garde?: true; /** Agrus Kos : « of an ability that targets only it » (une capacité, dont chaque cible est la source). */ capaciteSeule?: true; /** « of an instant or sorcery spell », « of an Aura spell » : le sort a l'un de ces types. */ sortDe?: string[]; /** « for the first time each turn » (quel que soit le joueur). */ premiereDuTour?: boolean; /** Unsettled Mariner : « you or a permanent you control becomes the target … » : le contrôleur de la source compte aussi. */ orYou?: boolean; /** Conditions en pièces : « … a spell or ability an opponent controls » (qui contrôle le sort). */ by?: Whose; /** « … the target of a spell » (pas d'une capacité). */ spellOnly?: boolean; /** Valiant : « … you control for the first time each turn » (première fois ce tour par ce joueur, `event.nth`). */ first?: boolean }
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
  /** Funeral Room, Bottomless Pool : « When you unlock this door » (709.5h) ; `door` : la porte de cette capacité (réécrite en « door N » dans le texte de la Salle). */
  | { on: "unlockDoor"; door?: 0 | 1 }
  /** Archivist of Oghma : « Whenever an opponent searches their library ». */
  | { on: "searchedLibrary"; whose: Whose }
  /** Primitive Etchings, Keranos, Inquisitor Eisenhorn : « whenever you reveal a creature card this way » : une de ces lignes de mots, tous présents (`non…` : absent). */
  | { on: "premiereRevelee"; mots: string[][] }
  /** Soaring Lightbringer : « Whenever you attack a player » (508.3e, une fois par joueur attaqué). */
  | { on: "attackPlayer"; whose: Whose; /** Landroval : « two or more creatures you control attack a player ». */ min?: number; /** Demonic Covenant : « one or more Demons you control attack a player » : au moins un attaquant contre ce joueur correspond au filtre. */ attackersWith?: PermanentFilter; /** Akiri : « with one or more equipped creatures » : au moins un de ces attaquants porte un Équipement. */ equipped?: boolean }
  /** Regenerations Restored : « one or more time counters are removed from ~ » ; Dinosaurs on a Spaceship : « a time counter is removed from this card while it's exiled » (`perCounter`, `exiled`). */
  | { on: "countersRemoved"; kind: string; perCounter?: boolean; exiled?: boolean }
  /** The War Doctor : « one or more other permanents phase out », « one or more other cards are put into exile from anywhere » (une fois par action). */
  | { on: "massZone"; what: "phasedOut" | "exiled"; others: boolean; /** Laelia, the Blade Reforged : seulement des cartes venues de ces zones de leur propriétaire, le contrôleur de la source. */ fromZones?: Zone[]; ownedByYou?: boolean }
  | { on: "leaves"; /** My Champion Stands Supreme : « When your commander leaves the battlefield » (un commandant dont le contrôleur de la source est le propriétaire, 903.3). */ commander?: boolean; enchanted?: boolean; to?: Zone[]; others?: boolean; counter?: string; /** Sally Sparrow : « one or more other creatures you control leave the battlefield » (une fois par action). */ batched?: boolean };


/**
 * Ce que doit être un sort lancé : « a legendary spell », « a white spell »,
 * « their first noncreature spell each turn », « a spell from anywhere other
 * than your hand »… Toutes les précisions doivent être vraies à la fois.
 */
export interface CastFilter {
  /** Zuko : « a spell during combat » (n'importe quelle étape de la phase de combat, 506.1). */
  enCombat?: true;
  /** Rashmi and Ragavan : « your first spell during each of your turns » : le tour du contrôleur de la source. */
  tonTour?: true;
  /** « that's exactly two colors ». */
  nbCouleurs?: number;
  /** Sarkhan's Unsealing : « with power 4, 5, or 6 » ; The Fantastic Four : « with power, toughness, or mana value 4 » : une de ces caractéristiques vaut un de ces nombres. */
  chiffre?: { de: ("power" | "toughness" | "manaValue")[]; parmi: number[] };
  /** Rage Extractor : « with {H} in its mana cost » (mana phyrexian) ; Namor : « with one or more blue mana symbols in its mana cost » (107.4). */
  symbole?: string;
  /** Riku of Many Paths : « a modal spell » (700.2). */
  modal?: true;
  /** Rendmaw : « with two or more card types » (205.2a). */
  minTypes?: number;
  /** « a spell named X ». */
  named?: string;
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
  /** Kozilek's Unsealing : « with mana value 4, 5, or 6 » (une de ces valeurs exactement). */
  manaValues?: number[];
  /** D'où le sort est lancé. */
  from?: "hand" | "notHand";
  hasX?: boolean;
  /** Le n-ième sort de ce genre lancé par ce joueur ce tour (« your first … spell each turn »). */
  nth?: number;
  /** « the fourth spell of a turn » (Erayo) : rang parmi les sorts de tous les joueurs ce tour. */
  rangDuTour?: number;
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
  zone?: "graveyard" | "exile" | "library";
  /** Ancient Cornucopia : « a spell that's one or more colors ». */
  minCouleurs?: number;
  /** Riverfall Mimic : « a spell that's both blue and red » : toutes ces couleurs. */
  toutesCouleurs?: string[];
  /** Pyromancer Ascension : « that has the same name as a card in your graveyard ». */
  memeNomCimetiere?: boolean;
  /** Silverquill Silencer : « with the chosen name » ; Circle of Confinement : « with the same name as a card exiled with ~ ». Vérifiés avec la source (`castFilterMatches`). */
  nomChoisi?: true;
  nomExile?: true;
  /** Pollywog Prodigy : « with mana value less than this creature's power ». */
  moinsQueForce?: boolean;
  /** Loki Laufeyson : « less than or equal to ~'s power » ; Jackal : « equal to ~'s power ». */
  forceSource?: "eq" | "le";
  /** « an artifact creature spell » : tous ces types à la fois. */
  tousTypes?: string[];
  /** Ivy : « that targets only a single creature other than ~ » : la cible n'est pas la source de la capacité. */
  cibleAutre?: true;
  /** Volo : « that doesn't share a creature type with a creature you control or a creature card in your graveyard ». */
  typeInedit?: true;
  /** Mizzix : « with mana value greater than the number of experience counters you have ». */
  plusQueExperience?: boolean;
  /** Don Andres, the Renegade : « a noncreature spell you don't own » : le lanceur n'est pas le propriétaire de la carte. */
  notOwned?: boolean;
  /** « a kicked spell » (Roost of Drakes) : lancé avec son coût de kicker (702.33). */
  kicked?: boolean;
  /** « a spell using teamwork » (Virtual Assistant) : lancé en payant sa collaboration. */
  teamwork?: boolean;
  /** « a spell with cascade », « another spell that has convoke » : le sort a ce mot-clé. */
  keyword?: string;
  /** « a creature spell that has an Adventure » (Garenbrig Squire) : une carte à aventure (715). */
  adventure?: boolean;
  /**
   * « a spell that targets a creature you control » (Season of Growth), « that targets an opponent or a creature an opponent controls » (Danitha),
   * « with one or more targets » : au moins une cible du sort correspond (un permanent par `filter`, un joueur par `player`).
   */
  targets?: { filter?: PermanentFilter; player?: Whose; any?: boolean; /** Orvar : « other permanents » : pas la source. */ autre?: true };
  /** « a spell of the chosen color » (Diamond Knight) : la couleur choisie par la source. */
  chosenColor?: boolean;
  /** « a creature spell with power 4 or greater ». */
  minPower?: number;
  /** « that targets only a single creature you control » (Ivy) : une seule cible, qui correspond à `targets`. */
  singleTarget?: boolean;
  /** « during your main phase » / « during their turn » : le moment du lancement. */
  mainPhase?: boolean;
  casterTurn?: boolean;
  /** « a spell other than your first spell each turn » : son rang dans le tour est au moins celui-ci. */
  minNth?: number;
  /** « with mana value equal to the number of charge counters on ~ » (Chalice of the Void). */
  manaValueCounters?: string;
  /** « your commander » : le sort est un commandant de son lanceur. */
  commander?: boolean;
  /** « an instant, sorcery, or Wizard spell », « a noncreature or Dragon spell » : l'une des descriptions suffit. */
  anyOf?: CastFilter[];
}
