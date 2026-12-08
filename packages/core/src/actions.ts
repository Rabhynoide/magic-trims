import type { ManaType } from "./mana.js";
import type { TurnStep } from "./turn.js";
import type { Target } from "./effects.js";
import type { CardData, CardInstanceId, PlayerId, PriorityStops, Zone } from "./types.js";

/**
 * Toutes les modifications d'une partie passent par une action.
 *
 * C'est le point d'entrée unique de la logique de jeu : le serveur reçoit des
 * actions, les valide, les applique et diffuse le résultat. Un moteur de règles
 * pourra plus tard s'insérer ici (valider, refuser, déclencher des effets)
 * sans toucher à l'interface.
 */
/** Une source de mana choisie pour un paiement : le permanent et l'index du choix dans `manaOptions`. */
export interface ManaSource {
  cardId: CardInstanceId;
  choice?: number;
}

export type GameAction =
  // Bibliothèque et main
  | { type: "draw"; count: number }
  | { type: "shuffleLibrary" }
  | { type: "mulligan" }
  /** Après un mulligan : met les cartes choisies de la main au-dessous de la bibliothèque (dans cet ordre). */
  | { type: "bottomMulligan"; cardIds: CardInstanceId[] }
  /** Début de partie : garde sa main de départ (sans carte à mettre au-dessous). */
  | { type: "keepHand" }
  /**
   * Début de partie : fait garder sa main à un joueur qui tarde ou s'est
   * déconnecté. Réservé à l'hôte (vérifié par le serveur).
   */
  | { type: "forceKeep"; playerId: PlayerId }
  /** Étape de nettoyage : défausse les cartes choisies pour revenir à la taille maximale de main (règle 514.1). */
  | { type: "discardToHandSize"; cardIds: CardInstanceId[] }
  /** Déplace les N cartes du dessus de la bibliothèque (meule, exil…). */
  | { type: "moveTopOfLibrary"; count: number; to: Zone; faceDown?: boolean }
  /** Regarde les N cartes du dessus (regard, surveillance…). */
  | { type: "lookAtLibraryTop"; count: number }
  /** Révèle les N cartes du dessus à toute la table. */
  | { type: "revealLibraryTop"; count: number }
  // Cartes
  | {
      type: "moveCard";
      cardId: CardInstanceId;
      to: Zone;
      /**
       * Pour le champ de bataille : le joueur qui en prend le contrôle
       * (par défaut le propriétaire). Ignoré pour les autres zones, où une
       * carte va toujours chez son propriétaire.
       */
      controllerId?: PlayerId;
      /** "top" (par défaut), "bottom" ou un index (0 = dessus). */
      position?: "top" | "bottom" | number;
      tapped?: boolean;
      faceDown?: boolean;
      /**
       * Contourne les règles (effet qui met une carte en jeu, coût alternatif…) :
       * sans lui, une carte de sa main ou de sa zone de commandement ne va
       * pas directement sur le champ de bataille ou la pile.
       */
      force?: boolean;
    }
  | { type: "setTapped"; cardIds: CardInstanceId[]; tapped: boolean }
  /** Dégage tous les permanents de l'acteur. */
  | { type: "untapAll" }
  /**
   * Engage un permanent pour son mana. `choice` : index du choix dans
   * `manaOptions` quand la carte peut produire plusieurs sortes de mana.
   */
  | { type: "tapForMana"; cardId: CardInstanceId; choice?: number }
  /** Channel : « any time you could activate a mana ability, you may pay 1 life. If you do, add {C} » (605.1b : une capacité de mana du joueur). */
  | { type: "payLifeForMana" }
  /** Salles (709.5e) : payer le coût de mana d'une porte verrouillée pour la déverrouiller (action spéciale, en vitesse de rituel). `door` : 0 gauche, 1 droite. */
  | { type: "unlockDoor"; cardId: CardInstanceId; door: 0 | 1 }
  /**
   * Joue un terrain depuis la main (un par tour, pendant sa phase principale,
   * pile vide). `face` : 1 pour jouer le verso d'une carte modale.
   */
  /** `chosenType` : « As ~ enters, choose a creature type » (Secluded Courtyard). */
  /** `untap` : révéler la carte ou payer les PV demandés pour que le terrain arrive dégagé. */
  | { type: "playLand"; cardId: CardInstanceId; face?: number; chosenType?: string; untap?: boolean }
  /**
   * Lance un sort depuis la main (ou son commandant depuis la zone de
   * commandement) en payant son coût avec la réserve ; les terrains qui
   * manquent sont engagés automatiquement. `face` : la moitié lancée (cartes
   * scindées ou modales), `x` : la valeur de X.
   */
  | {
      type: "castSpell";
      cardId: CardInstanceId;
      face?: number;
      x?: number;
      targets?: Target[];
      /** Le permanent sacrifié pour un coût supplémentaire (« As an additional cost… sacrifice a creature »). */
      sacrifice?: CardInstanceId;
      /** Le permanent engagé pour un coût supplémentaire (« As an additional cost… tap an untapped Vampire you control »). */
      tapCost?: CardInstanceId;
      /** Escalade (702.120) : les créatures engagées pour le coût, une par mode choisi au-delà du premier (« Escalate—Tap an untapped creature you control »). */
      escalateTap?: CardInstanceId[];
      /** Conspiration (702.78a) : les deux créatures engagées qui partagent une couleur avec le sort (le sort est copié). */
      conspire?: CardInstanceId[];
      /** Réplique « Tap an untapped Dalek you control » (Exterminate!) : un permanent engagé par paiement (`kickCount`). */
      replicateTap?: CardInstanceId[];
      /** Escouade à coût en cartes (702.157a, Thrill-Kill Disciple, Ruthless Radrat) : les cartes défaussées ou exilées du cimetière, pour tous les paiements (`kickCount`). */
      squadCards?: CardInstanceId[];
      /** Saga avec lecture anticipée (« Read ahead ») : le chapitre de départ. */
      chapter?: number;
      /** Payer le coût alternatif du sort (« You may pay {1}{B} rather than pay this spell's mana cost »). */
      alternative?: boolean;
      /** Coût alternatif de mot-clé : précipitation (dash), blitz, spectacle, déferlement (surge). */
      castAlt?: "dash" | "blitz" | "spectacle" | "surge" | "mutate" | "prototype" | "emerge" | "prowl" | "bestow" | "warp" | "impending";
      /** Lancer pour son coût d'évocation : `true` celui de la carte, `"granted"` celui donné par un permanent (Ashling). */
      evoke?: boolean | "granted";
      /** Évocation « Exile a green card from your hand », Force of Vigor (coût alternatif) : la carte de la main exilée. */
      evokeExile?: CardInstanceId;
      /** Carte du dessus de la bibliothèque : payer des PV (Bolas's Citadel) plutôt que son coût de mana quand un autre effet (Realmwalker) permet aussi de la lancer. */
      topPayLife?: boolean;
      /** Coût alternatif donné par un permanent (Omniscience : `free` ; Demon of Fate's Design : `life`, PV égaux à la valeur de mana). */
      grantedAlt?: "free" | "life";
      /** Invigorate : l'adversaire qui gagne les PV du coût alternatif (« you may have an opponent gain 3 life »). */
      lifeOpponent?: PlayerId;
      /** « As ~ enters, choose a creature type » : le type choisi (Herald's Horn, Morophon). */
      chosenType?: string;
      /** Bataille : l'adversaire choisi pour la protéger (« choose an opponent to protect it »). */
      protector?: PlayerId;
      /** Bargain (702.166) : l'artefact, l'enchantement ou le jeton sacrifié en lançant le sort. */
      bargain?: CardInstanceId;
      /** Victime (casualty N, 702.153) : la créature de force N ou plus sacrifiée en lançant le sort ; le sort est alors copié. */
      casualty?: CardInstanceId;
      /** Kicker : payer le coût supplémentaire facultatif (« Kicker {3} », règle 702.33). */
      kicked?: boolean;
      /** Multikicker (702.33c) : combien de fois payer le kicker (au moins 1) ; sinon `kicked` vaut une fois. */
      kickCount?: number;
      /** Plusieurs kickers distincts (702.33b) : les rangs (0, 1…) des kickers payés, dans l'ordre imprimé. */
      kickers?: number[];
      /** Cadeau (702.174a) : l'adversaire à qui le cadeau est promis (« Gift a card »). */
      gift?: PlayerId;
      /** Improvise : les artefacts engagés pour payer {1} chacun du coût générique. */
      improvise?: CardInstanceId[];
      /** Fouille (delve, 702.66) : les cartes de son cimetière exilées pour payer {1} chacune du coût générique. */
      delve?: CardInstanceId[];
      /** Convoke (702.51) : les créatures engagées ; chacune paie {1} ou un mana de sa couleur. */
      convoke?: CardInstanceId[];
      /** Lancer depuis son cimetière : rétrospective (flashback), perturbation (disturb, face arrière) ou échappée (escape, Underworld Breach). */
      graveyardCast?: "flashback" | "disturb" | "escape" | "discard" | "aftermath" | "counters";
      /** Raccord (splice onto Arcane, 702.47) : les cartes de la main dont le texte s'ajoute au sort Arcane (elles restent en main). */
      splice?: CardInstanceId[];
      /** Fusion (702.102) : lancer les deux moitiés d'une carte scindée avec « Fuse », depuis la main. */
      fuse?: boolean;
      /** Aide (assist, 702.132) : le joueur qui a proposé son aide paie cette part du coût générique. */
      assist?: { playerId: PlayerId; amount: number };
      /** « You may cast this card from your graveyard by discarding a card in addition to paying its other costs » (Dragon Man) : la carte de la main défaussée. */
      discardCost?: CardInstanceId;
      /** Coûts supplémentaires (`additionalCosts` du sort), dans l'ordre : les cartes choisies pour chacun, ou `mana` pour payer « or pay {N} » à la place. */
      extraCosts?: { cards?: CardInstanceId[]; mana?: boolean }[];
      /** Échappée : les autres cartes du cimetière exilées pour le coût. */
      escapeExile?: CardInstanceId[];
      /**
       * Règles 601.2g-h : les sources de mana que le joueur engage pour payer. Sans cette liste,
       * le moteur engage lui-même ce qui manque ; avec elle, rien n'est ajouté (le surplus reste en réserve).
       */
      payWith?: ManaSource[];
      /** Sort modal dont des modes ont des cibles : les modes choisis (les cibles suivent dans `targets`). */
      modes?: number[];
    }
  /** Présage : payer {2} pendant son tour pour exiler la carte de sa main face cachée. */
  | { type: "foretell"; cardId: CardInstanceId }
  /** Complot (702.170) : exiler la carte de sa main face visible, pour la lancer gratuitement à un tour ultérieur. */
  | { type: "plot"; cardId: CardInstanceId }
  /** Aide (assist, 702.132) : proposer de payer jusqu'à `amount` mana générique du prochain sort avec l'aide de ce joueur. */
  | { type: "offerAssist"; playerId: PlayerId; amount: number }
  /** Miracle (702.94a) : révéler la première carte piochée ce tour (choix caché du joueur). */
  | { type: "revealMiracle"; cardId: CardInstanceId }
  /** Suspension (« Suspend 2—{G} », règle 702.62) : action spéciale, la carte de la main part en exil avec des marqueurs de temps. */
  | { type: "suspend"; cardId: CardInstanceId }
  /** Face cachée (« Morph », « Megamorph », règle 702.37) : lancer la carte face cachée comme une créature 2/2 pour {3}. */
  | { type: "castMorph"; cardId: CardInstanceId; payWith?: ManaSource[] }
  /** Retourner face visible une créature face cachée en payant son coût de morph (action spéciale, règle 702.37e). */
  | { type: "turnFaceUp"; cardId: CardInstanceId; payWith?: ManaSource[]; /** La carte de la main à défausser ou à révéler pour le coût de morph. */ choice?: CardInstanceId }
  /**
   * Active la capacité n° `index` (parmi les capacités activées reconnues de
   * la face visible) d'un permanent, ou d'une carte de son cimetière.
   */
  | {
      type: "activateAbility";
      cardId: CardInstanceId;
      index: number;
      targets?: Target[];
      /** Le permanent sacrifié pour le coût (« Sacrifice a creature »). */
      sacrifice?: CardInstanceId;
      /** Les autres permanents sacrifiés quand le coût en demande plusieurs (« Sacrifice two artifacts »). */
      sacrifices?: CardInstanceId[];
      /** Sources de mana engagées pour payer le coût de mana (voir `castSpell`). */
      payWith?: ManaSource[];
      /** Les cartes de son cimetière exilées pour le coût (Kethis). */
      exile?: CardInstanceId[];
      /** Les cartes de sa main défaussées pour le coût (« Discard a card »). */
      discard?: CardInstanceId[];
      /** Équipage : les créatures engagées pour piloter le Véhicule. */
      crew?: CardInstanceId[];
      /** Les permanents engagés pour le coût (« Tap four untapped creatures you control »). */
      tap?: CardInstanceId[];
      /** La couleur pour « Add one mana of any color ». */
      color?: ManaType;
      /** La valeur de X quand le coût de mana de la capacité en contient (Shark Typhoon : « Cycling {X}{1}{U} »). */
      x?: number;
    }
  /** Répond à une capacité facultative (« you may ») sur la pile ; `choice` : le permanent choisi (sacrifice). */
  /** `x` : la valeur payée pour « you may pay {X} » (Well of Lost Dreams). */
  /** `faceDown` : Deathmist Raptor, le retour du cimetière se fait face cachée. */
  | { type: "decideOptional"; cardId: CardInstanceId; accept: boolean; choice?: CardInstanceId; x?: number; faceDown?: boolean }
  /** Les cartes choisies dans la fenêtre de choix (recherche, main révélée). */
  | { type: "chooseCards"; cardId: CardInstanceId; cardIds: CardInstanceId[] }
  /** Les modes choisis d'un sort ou d'une capacité modale (index dans l'ordre imprimé). */
  | { type: "chooseModes"; cardId: CardInstanceId; modes: number[] }
  /** Regard : les cartes gardées au-dessus (dans l'ordre, la première en haut) et celles mises au-dessous. */
  /** `shuffle` : Ponder, « You may shuffle » (après avoir rangé les cartes). */
  | { type: "scry"; cardId: CardInstanceId; top: CardInstanceId[]; bottom: CardInstanceId[]; shuffle?: boolean }
  /**
   * Règle 603.3b : l'ordre dans lequel les capacités déclenchées simultanées du joueur se résolvent
   * (la première de la liste se résout en premier, donc se met sur la pile en dernier).
   */
  | { type: "orderTriggers"; ids: CardInstanceId[] }
  /** Règle 704.5j : le permanent légendaire que le joueur garde (les autres de même nom vont au cimetière). */
  | { type: "keepLegend"; cardId: CardInstanceId }
  /** Répond à « add N mana in any combination of colors » : la liste des N mana choisis. */
  | { type: "chooseMana"; mana: ManaType[] }
  /** Règle 616.1 : l'effet de remplacement que le joueur concerné applique en premier. */
  | { type: "chooseReplacement"; optionId: string }
  /** Règles 903.9a-b : le propriétaire met (ou non) son commandant dans la zone de commandement. */
  | { type: "commanderZone"; cardId: CardInstanceId; accept: boolean }
  /** Psychic Paper : le nom de carte de créature et le type de créature choisis quand l'Équipement s'attache. */
  | { type: "chooseNameType"; cardId: CardInstanceId; name: string; creatureType: string }
  /** 502.3 : « You may choose not to untap ~ during your untap step » : le contrôleur décide d'avance (`keep` : le garder engagé). */
  | { type: "stayTapped"; cardId: CardInstanceId; keep: boolean }
  /** Règle 608.2g : renonce au lancer gratuit offert pendant une résolution (cascade, suspension). */
  | { type: "declineCast"; cardId: CardInstanceId }
  /** Choisit les cibles d'une capacité déclenchée qu'on contrôle, sur la pile. */
  | { type: "chooseTargets"; cardId: CardInstanceId; targets: Target[] }
  /** Déclare les attaquants (étape des attaquants), chacun vers un joueur adverse. Une liste vide : pas d'attaque. */
  | { type: "declareAttackers"; attackers: { cardId: CardInstanceId; defender: PlayerId; /** Planeswalker ou bataille attaqué (son contrôleur / protecteur est `defender`). */ permanent?: CardInstanceId; /** Épuiser la créature en attaquant (701.43, « You may exert this creature as it attacks »). */ exert?: boolean; /** Enrôlement (702.154a) : la créature dégagée, non attaquante, engagée pour ce coût. */ enlist?: CardInstanceId }[] }
  /** Déclare ses bloqueurs (étape des bloqueurs), chacun contre un attaquant. Une liste vide : pas de blocage. */
  | { type: "assignCombatDamage"; attackerId: CardInstanceId; blockers: Record<CardInstanceId, number>; defender?: number }
  | { type: "declareBlockers"; blocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[] }
  /** Bonus de force/endurance jusqu'à la fin du tour, à la main (Croissance gigantesque…). */
  | { type: "boostCreature"; cardId: CardInstanceId; power: number; toughness: number }
  /** Ajoute (ou retire, si négatif) du mana dans la réserve de l'acteur, à la main. */
  | { type: "adjustMana"; mana: ManaType; delta: number }
  | { type: "setFaceDown"; cardId: CardInstanceId; faceDown: boolean }
  /** Passe à la face suivante d'une carte double face. */
  | { type: "transform"; cardId: CardInstanceId }
  | { type: "adjustCardCounter"; cardId: CardInstanceId; kind: string; delta: number }
  | { type: "attach"; cardId: CardInstanceId; targetId: CardInstanceId | null }
  | { type: "changeControl"; cardId: CardInstanceId; controllerId: PlayerId }
  | { type: "revealCards"; cardIds: CardInstanceId[]; to: PlayerId[] | "all" }
  | { type: "createToken"; card: CardData; count?: number; tapped?: boolean }
  // Joueurs
  | { type: "adjustLife"; playerId: PlayerId; delta: number }
  | { type: "adjustPoison"; playerId: PlayerId; delta: number }
  /** Désigner le monarque à la main (null : plus de monarque). */
  | { type: "setMonarch"; playerId: PlayerId | null }
  | {
      type: "adjustCommanderDamage";
      playerId: PlayerId;
      commanderId: CardInstanceId;
      delta: number;
      /** Retire aussi les points de vie (vrai par défaut). */
      affectLife?: boolean;
    }
  | { type: "adjustPlayerCounter"; playerId: PlayerId; kind: string; delta: number }
  // Tour et table
  /**
   * Passe à l'étape suivante du tour, ou jusqu'à l'étape `to` (plus loin dans
   * le même tour) en faisant les actions obligatoires des étapes traversées.
   */
  | { type: "nextStep"; to?: TurnStep }
  /**
   * Passe la priorité. Pile non vide : quand tous les joueurs ont passé
   * d'affilée, l'objet du dessus de la pile se résout. Pile vide (le joueur
   * actif veut avancer) : quand tous ont passé, le tour avance.
   */
  | { type: "passPriority" }
  /** Choisit les étapes du tour des autres où s'arrêter pour pouvoir répondre. */
  | { type: "setPriorityStops"; stops: PriorityStops }
  /** Finit le tour (étapes restantes comprises) et donne la main au joueur suivant. */
  | { type: "passTurn" }
  | { type: "rollDie"; sides: number }
  // Variantes
  /** Archenemy : met en marche la machination du dessus. */
  | { type: "setSchemeInMotion" }
  /** Planechase : change de plan. */
  | { type: "planeswalk" }
  /** Planechase : lance le dé planaire (planeswalk, chaos ou rien). */
  | { type: "rollPlanarDie" }
  | { type: "concede" };

export interface ActionEnvelope {
  /** Le joueur qui fait l'action. */
  actorId: PlayerId;
  action: GameAction;
}

export type ActionType = GameAction["type"];

/**
 * Actions de jeu « à la main » : elles remplacent ce que le moteur fait seul.
 * Refusées quand `settings.autoOnly` (tous les decks sont gérés à 100 %).
 * Les actions d'information (regarder, révéler) et les lancers de dé restent permis.
 */
export const MANUAL_ACTIONS: ReadonlySet<GameAction["type"]> = new Set<GameAction["type"]>([
  "draw",
  "shuffleLibrary",
  "moveTopOfLibrary",
  "moveCard",
  "setTapped",
  "untapAll",
  "boostCreature",
  "adjustMana",
  "setFaceDown",
  "transform",
  "adjustCardCounter",
  "attach",
  "changeControl",
  "createToken",
  "adjustLife",
  "adjustPoison",
  "setMonarch",
  "adjustPlayerCounter",
]);
