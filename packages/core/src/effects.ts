/**
 * Effets courants des éphémères et des rituels, lus dans le texte Oracle
 * (en anglais, tel que donné par Scryfall).
 *
 * Le moteur reconnaît une phrase à la fois : piocher, détruire, exiler,
 * renvoyer en main, infliger des blessures, gagner ou perdre des points de
 * vie, créer des jetons, contrer un sort. Ce qu'il ne reconnaît pas reste à
 * appliquer à la main, et le journal le rappelle.
 */
import { COMBAT_KEYWORDS, colorsOf, creatureStats, hasKeyword, playerProtectedFrom, protectedFrom, protectedFromObject, type CombatKeyword } from "./combat.js";
import { grantedManaAbility, manaOptions, manaTapEffect } from "./mana.js";
import { parsePermanentAbilities, parseWard } from "./triggers.js";
import { areTeammates } from "./modes.js";
import { ALL_MUST_BLOCK, BLOCKS_EACH_COMBAT, CANT_BE_BLOCKED, MUST_BE_BLOCKED, OPPONENT_UNTARGETABLE, joinModes, keywordList, NUMBER_WORDS, selfToTilde } from "./text.js";
import { cardTypeLine, grantedTo, morphInfo, isCreatureSubtype, stateOf, parseStaticLine, playerHasHexproof, playerHasShroud, printedEvoke, typeLineHasCreatureType } from "./statics.js";

export { selfToTilde };
import type { CardData, CardFace, CardInstance, GameState, PlayerId } from "./types.js";

/** Une cible choisie au lancement : une carte (champ de bataille ou pile) ou un joueur. */
export type Target = { kind: "card"; id: string } | { kind: "player"; id: PlayerId };

/** Ce qu'une cible doit être. */
export interface TargetSpec {
  /** Texte à afficher (« créature », « n'importe quelle cible »…). */
  label: string;
  /** Une carte sur le champ de bataille correspondant au filtre peut être choisie. */
  permanent?: PermanentFilter;
  /** Un sort sur la pile correspondant au filtre peut être choisi. */
  spell?: SpellFilter;
  /** Un joueur peut être choisi. */
  player?: boolean;
  /** Seulement un adversaire du lanceur. */
  opponent?: boolean;
  /** Un choix (sacrifice…) et non une cible : le linceul et la défense talismanique ne comptent pas. */
  choice?: boolean;
  /** Une carte de sa propre main (choix d'une défausse). */
  hand?: boolean;
  /** Une carte dans un cimetière (« target creature card from your graveyard »). */
  graveyard?: GraveyardFilter;
  /** « target player other than ~'s owner » (Crown of Doom). */
  notOwner?: boolean;
  /** « target creature that crewed it this turn » (Mindlink Mech) : parmi celles qui ont piloté la source ce tour. */
  crewedIt?: boolean;
  /** Mister Fantastic : « target triggered ability you control » (une capacité déclenchée sur la pile, qu'on contrôle). */
  triggeredAbility?: boolean;
  /** « up to one target » : la cible peut être omise. */
  upTo?: boolean;
  /** « up to two target … » : un même objet ne peut pas être choisi deux fois pour un même mot « target » (115.3). Les cibles marquées `distinct` doivent être différentes. */
  distinct?: boolean;
  /** « another target » : pas le permanent source de la capacité. */
  another?: boolean;
  /** Power Pack : « target instant or sorcery card from your graveyard chosen at random » : la cible est tirée au hasard, sans choix du joueur. */
  random?: boolean;
  /** « for each opponent, … up to one target … that player controls » : un exemplaire de cette cible par adversaire (une cible par adversaire au plus). */
  perOpponent?: boolean;
  /** « any number of target … » (115.1, 601.2c) : de zéro à autant de cibles qu'il y a d'objets légaux, choisies en mettant sur la pile ; la dernière spécification de la liste (les cibles de l'effet sont celles à partir de son indice). */
  anyNumber?: boolean;
  /** « … that player controls » : un permanent du joueur de l'événement (le joueur attaqué, pour The Spear of Bashenga). */
  eventPlayer?: boolean;
}

/** Une cible « pour chaque adversaire » devient autant de cibles facultatives que d'adversaires (voir `perOpponent`). */
export function expandTargetSpecs(specs: TargetSpec[], opponents: number, anySlots = 30): TargetSpec[] {
  return specs.flatMap((s) =>
    s.perOpponent
      ? Array.from({ length: Math.max(1, opponents) }, () => s)
      : s.anyNumber
        ? // « Any number of target » : autant d'emplacements facultatifs et distincts que d'objets qui pourraient être visés.
          Array.from({ length: Math.max(1, anySlots) }, () => ({ ...s, upTo: true, distinct: true }))
        : [s],
  );
}

/** La spécification de la cible n° `i` : la dernière « pour chaque adversaire » vaut pour toutes les suivantes. */
export function specAt(specs: TargetSpec[], i: number): TargetSpec | undefined {
  const last = specs[specs.length - 1];
  return specs[i] ?? (last?.perOpponent || last?.anyNumber ? last : undefined);
}

export interface GraveyardFilter {
  /** Au moins un de ces types (vide : n'importe quelle carte). */
  types: string[];
  maxManaValue?: number;
  /** « your graveyard » ou « a graveyard ». */
  whose: "you" | "any";
  /** « another target creature card » : pas la source de la capacité. */
  another?: boolean;
  /** « target Elemental card » : un type de créature. */
  subtype?: string;
  /** « legendary card » (Kethis). */
  legendary?: boolean;
  /** « permanent card » / « nonland permanent card » : seulement pour le libellé (les types sont déjà développés). */
  permanent?: "any" | "nonland";
}

/** « carte de créature (valeur de mana 3 ou moins) de ton cimetière ». */
export function graveyardLabel(f: GraveyardFilter): string {
  const FR: Record<string, string> = { creature: "créature", artifact: "artefact", enchantment: "enchantement", land: "terrain", planeswalker: "planeswalker", instant: "éphémère", sorcery: "rituel", vehicle: "Véhicule" };
  const type = f.subtype ? ` ${f.subtype}` : f.permanent ? ` de permanent${f.permanent === "nonland" ? " non-terrain" : ""}` : f.types.length > 0 ? ` de ${f.types.map((t) => FR[t] ?? t).join(" ou ")}` : "";
  const mv = f.maxManaValue !== undefined ? ` (valeur de mana ${f.maxManaValue} ou moins)` : "";
  return `carte${f.legendary ? " légendaire" : ""}${type}${mv} ${f.whose === "you" ? "de ton cimetière" : "d'un cimetière"}`;
}

/** « another target creature card with mana value 3 or less from your graveyard » ; `null` si non compris. */
function parseGraveyardTarget(text: string): GraveyardFilter | null {
  const sub = /^(another )?target ([A-Z][a-z]+) card from (your|a) graveyard$/.exec(text.trim());
  if (sub && !/^(Creature|Artifact|Enchantment|Land|Planeswalker|Instant|Sorcery|Permanent)$/.test(sub[2]!)) {
    return { types: [], subtype: sub[2]!, whose: sub[3]!.toLowerCase() === "your" ? "you" : "any", ...(sub[1] ? { another: true } : {}) };
  }
  // Loyal Retainers : « legendary creature card » ; Ancestral Communion : « permanent card » ; Conduit of Worlds : « nonland permanent card in your graveyard ».
  const T = "creature|artifact|enchantment|land|planeswalker|instant|sorcery|permanent|vehicle";
  const m = new RegExp(`^(another )?target (legendary )?(nonland )?((?:${T})(?: or (?:${T}))* )?card(?: with mana value (\\d+) or less)? (?:from|in) (your|a) graveyard$`, "i").exec(text.trim());
  if (!m) return null;
  let types = (m[4] ?? "").trim().toLowerCase().split(/ or /).filter(Boolean);
  const permanent = types.includes("permanent");
  if (permanent) types = [...new Set(types.flatMap((t) => (t === "permanent" ? PERMANENT_TYPES : [t])))];
  if (m[3]) types = types.filter((t) => t !== "land");
  if (m[3] && types.length === 0) return null;
  return {
    types,
    ...(m[5] ? { maxManaValue: parseInt(m[5], 10) } : {}),
    whose: m[6]!.toLowerCase() === "your" ? "you" : "any",
    ...(m[1] ? { another: true } : {}),
    ...(m[2] ? { legendary: true } : {}),
    ...(permanent ? { permanent: m[3] ? "nonland" : "any" } : {}),
  } as GraveyardFilter;
}

const PERMANENT_TYPES = ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"];

export interface PermanentFilter {
  /** Au moins un de ces types (vide : n'importe quel permanent). */
  types: string[];
  /** Aucun de ces types. */
  notTypes: string[];
  /** Tous ces types en plus (« artifact creature » : types [artifact], alsoTypes [creature]). */
  alsoTypes?: string[];
  controller?: "you" | "notYou";
  /** Coveted Falcon : « permanent you own but don't control » (le propriétaire est le lanceur). */
  owner?: "you";
  /** `attackingOrBlocking` : « target attacking or blocking creature » (Eiganjo, Seat of the Empire). */
  state?: "attacking" | "blocking" | "attackingOrBlocking" | "tapped" | "untapped";
  /** « with total power and toughness 5 or less » (Cut Down). */
  maxTotalPT?: number;
  /** Un sous-type (« Enchant Forest »). */
  subtype?: string;
  /** L'un de ces sous-types (« Equip Shaman, Warlock, or Wizard »). */
  anySubtype?: string[];
  /** « non-Elf creature » : pas de ce sous-type (Ruthless Winnower). */
  notSubtype?: string;
  /** « legendary creature » : seulement les permanents légendaires. */
  legendary?: boolean;
  /** « artifact creatures and/or Vehicles » (Mechtitan Core) : un permanent qui correspond, ou un Véhicule (en plus du filtre). */
  orVehicle?: boolean;
  /** « nonblack » : aucune de ces couleurs. */
  notColors?: string[];
  /** « green creature » (Natural Order) : au moins une de ces couleurs. */
  colors?: string[];
  /** « with mana value 4 or greater » (W'Kabi), « … 3 or less ». */
  minManaValue?: number;
  maxManaValue?: number;
  /** « creature with power 4 or greater » (Ornery Dilophosaur). */
  minPower?: number;
  maxPower?: number;
  /** « with toughness 4 or greater » (Valorous Stance). */
  minToughness?: number;
  maxToughness?: number;
  /** « creature with flying » (Jagged-Scar Archers) : a ce mot-clé (en minuscules). */
  withKeyword?: string;
  /** « nontoken Elf » : seulement les cartes ; `token` : seulement les jetons. */
  nontoken?: boolean;
  token?: boolean;
}

/** Condition entre les deux permanents échangés, vérifiée à la résolution. */
export type ExchangeRelation = "differentPlayers" | "sharePermanentType" | "shareCardType" | "lesserManaValue";

export interface SpellFilter {
  types: string[];
  notTypes: string[];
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
  /** Castle Locthwain : « you lose life equal to the number of cards in your hand ». */
  | "-hand"
  | "given"
  | "devotion"
  | "-devotion"
  | "lost"
  | "-lostThisTurn"
  /** « for each creature you control » ; `all` : « for each creature on the battlefield » (tous les joueurs). */
  | { perPermanent: PermanentFilter; all?: boolean; times?: number; negative?: boolean }
  /** « equal to its power », « equal to the greatest toughness among creatures you control »… */
  /** `plus` : Eldritch Evolution, « 2 plus the sacrificed creature's mana value ». */
  | { q: Quantity; times?: number; negative?: boolean; plus?: number };

/**
 * Une quantité lue sur le jeu à la résolution : la force ou l'endurance d'une
 * cible (`of` : son numéro, valeur au moment où le sort commence à se résoudre)
 * ou de la source de la capacité (`"self"`), ou la plus grande parmi des permanents.
 */
export type Quantity =
  /** `of` : une cible (son numéro), la source (`"self"`) ou la créature de l'événement déclencheur (`"event"` : « its toughness »). */
  | { stat: "power" | "toughness"; of: number | "self" | "event" }
  /** Skemfar Shadowsage : « the greatest number of creatures you control that have a creature type in common ». */
  | { commonType: true }
  /** Nykthos : « your devotion to that color » (la couleur choisie en activant la capacité). */
  | { devotionToChosen: true }
  /** Voice of Many : « each opponent who controls fewer creatures than you » (leur nombre). */
  | { opponentsFewerCreatures: true }
  | { greatest: "power" | "toughness"; filter: PermanentFilter }
  /** Greater Good : « the sacrificed creature's power » (la créature sacrifiée pour le coût) ; Eldritch Evolution : sa valeur de mana. */
  | { sacrificed: "power" | "toughness" | "manaValue" }
  /** Royal Talon Fighter Jet : « the number of +1/+1 counters on it » (la source). */
  | { counters: string }
  /** Pact of the Serpent : « the number of creatures they control of the chosen type » (`chosenTypeOf` : numéro de la cible joueur). */
  | { chosenTypeOf: number }
  /** Crystal : « the number of colors that spell is » ; Shark Typhoon : « that spell's mana value » (le sort de l'événement « cast »). */
  | { eventSpell: "colors" | "manaValue" }
  /** Immortus : « for each card you've drawn this turn ». */
  | { drawnThisTurn: true }
  /** Transcendence : « for each 1 life you lost » (la quantité de l'événement déclencheur). */
  | { eventAmount: true }
  /** Jeska's Will : « for each card in target opponent's hand » (n° de la cible joueur). */
  | { handOf: number }
  /** First Family : « the number of colors among permanents you control and spells you've cast this turn ». */
  | { colorsAmong: "permanentsAndSpells" }
  /** Flame On! : « the number of noncreature, nonland cards in your graveyard » (cartes de ces types, aucun des types exclus). */
  | { graveyard: { types: string[]; notTypes: string[] } };

/** Qui subit l'effet : « you », une cible, ou le joueur de l'événement déclencheur (« that player », « they »). */
export type Who = "you" | "opponents" | "all" | "event" | { target: number } | { controllerOf: number };

/** « If you control eight or more lands, draw a card » : l'effet n'a lieu que si la condition tient à la résolution. */
export type Effect = EffectBase & {
  ifControls?: { filter: PermanentFilter; atLeast: number };
  /** « if there are fifteen or more artifact cards in your graveyard » (Mirrodin Besieged). */
  ifGraveyard?: { types: string[]; atLeast: number };
  /** Reckoner Bankbuster : « if there are no charge counters on this Vehicle, … » (la source n'a plus de marqueurs de ce genre). */
  ifSelfNoCounters?: string;
  /** Addendum : seulement si le sort a été lancé pendant une phase principale de son contrôleur. */
  ifMainPhase?: boolean;
  /** Vines of Vastwood : « If ~ was kicked, … » (le sort a été lancé avec son kicker). */
  ifKicked?: boolean;
  /** « If X is 5 or more, … » (Martial Coup). */
  ifXAtLeast?: number;
  /** Veil of Summer : « Draw a card if an opponent has cast a blue or black spell this turn » (couleurs en lettres). */
  ifOpponentCast?: { colors: string[] };
  /** Return Upon the Tide : « If it's an Elf, … » : la cible (par son numéro) a ce sous-type. */
  ifTargetIs?: { target: number; subtype: string };
};

type EffectBase =
  | { type: "draw"; who: Who; count: Amount }
  | { type: "destroy"; target: number }
  /** `countersOnSelf` : Bane of Progress, un marqueur +1/+1 sur la source par permanent détruit. */
  | { type: "destroyAll"; filter: PermanentFilter; countersOnSelf?: boolean; exceptCreated?: boolean }
  /** « you may exile it » : la carte de l'événement (morte) quitte le cimetière pour l'exil. */
  | { type: "exileEventCard" }
  /** No Mercy : « Whenever a creature deals damage to you, destroy it. » (la créature de l'événement). */
  /** `ifAttacked` : Berserk, « destroy that creature if it attacked this turn ». */
  | { type: "destroyEvent"; ifAttacked?: boolean }
  /** Grafted Exoskeleton : « sacrifice that permanent » (le permanent de l'événement, s'il est encore là et qu'on le contrôle). */
  | { type: "sacrificeEvent" }
  /** Berserk : « At the beginning of the next end step, destroy that creature if it attacked this turn. » (capacité retardée, 603.7). */
  | { type: "delayedDestroyTarget"; target: number; ifAttacked: boolean }
  /** Serpent's Soul-Jar : jusqu'à la fin du tour, lancer un sort de ce type parmi les cartes exilées avec la source. */
  | { type: "castExiledWith"; types: string[] }
  /** Cavalier of Gales : « shuffle it into its owner's library ». */
  | { type: "shuffleEventCard" }
  /** Cavalier of Gales : mettre N cartes de sa main sur le dessus de sa bibliothèque. */
  /** « discard three cards » : les cartes de sa main sont choisies à la résolution. */
  /** `unlessType` : « discard two cards unless you discard an artifact card » (Tezzeret) : une seule carte de ce type suffit. */
  | { type: "discardChoose"; count: number; drawFirst?: Amount; unlessType?: string; thenDraw?: number }
  /** Heart-Shaped Herb : on peut sacrifier une créature, qui revient sous le contrôle de son propriétaire avec des marqueurs ; on devient le monarque. */
  | { type: "sacrificeReturn"; counters: number; monarch: boolean }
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
      subtype?: string;
      land?: boolean;
      drawFirst?: Amount;
      haste: boolean;
      sacrificeAtEnd: boolean;
      any?: boolean;
      lesserPower?: boolean;
      attacking?: boolean;
    }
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
  | { type: "returnCards"; count: number | "X"; chosenType?: boolean; allIfForetold?: boolean; sacrificeAtEnd?: boolean; permanents?: boolean; upTo?: boolean; bigX?: boolean }
  /** Horde of Notions : la carte ciblée du cimetière se joue gratuitement ce tour-ci. */
  | { type: "playFromGraveyard"; target: number }
  /** Emry : « Choose target artifact card in your graveyard. You may cast that card this turn. » (en payant, aux timings normaux). */
  | { type: "castFromGraveyardTurn"; target: number }
  /** Conduit of Worlds : lancer la carte ciblée de son cimetière si aucun sort n'a été lancé ce tour ; plus aucun sort ensuite. */
  | { type: "castFromGraveyardAlone"; target: number }
  /**
   * Kethis : « Until end of turn, each legendary card in your graveyard gains "You may play this card from your graveyard." »
   * Les cartes du filtre présentes au cimetière à la résolution peuvent être jouées (`lands`) ou lancées depuis le cimetière ce tour-ci.
   */
  | { type: "graveyardPlayable"; filter: GraveyardFilter; lands: boolean }
  /** Living Death. */
  | { type: "livingDeath" }
  /** Endurance : le joueur met son cimetière au-dessous de sa bibliothèque, dans un ordre aléatoire. */
  | { type: "graveyardToBottom"; who: Who }
  /** Cavalier of Dawn : le contrôleur de la cible (détruite) crée un jeton. */
  | { type: "tokenForController"; target: number; token: TokenSpec }
  /** Cavalier of Thorns : révéler N cartes, un terrain sur le champ de bataille, le reste au cimetière. */
  | { type: "revealLandRestGraveyard"; count: number }
  /** Tyrant of Discord : l'adversaire sacrifie un permanent au hasard, et recommence tant que c'est un non-terrain. */
  | { type: "randomSacrificeLoop"; player: number }
  /** `returnAtEnd` : revient sous le contrôle de son propriétaire au début de sa prochaine étape de fin. */
  /** `untilMonarch` : Palace Jailer, l'exil dure jusqu'à ce qu'un adversaire du lanceur devienne le monarque. */
  /** `untilLeaves` : « until ~ leaves the battlefield » (Mysterious Limousine) : la carte revient quand la source part. */
  | { type: "exile"; target: number; returnAtEnd?: boolean; untilMonarch?: boolean; untilLeaves?: boolean; withSource?: boolean }
  /** Mechtitan : le jeton rend les cartes exilées avec la Véhicule qui l'a créé (lien `exileLink`), sauf cette Véhicule, engagées. */
  | { type: "returnLinkedExile" }
  /** « return each other card exiled with ~ to the battlefield under its owner's control », seulement si l'exil précédent a eu lieu. */
  | { type: "returnExiledWith" }
  /** « you become the monarch », « target opponent becomes the monarch » (règle 724). */
  | { type: "monarch"; who: "you" | { target: number } }
  /** The Eternal Wanderer −4 : chaque joueur garde la créature choisie et sacrifie les autres. */
  /** The Eternal Wanderer : une créature par joueur ; Tragic Arrogance : un artefact, une créature, un enchantement et un planeswalker par joueur (`types`), puis on sacrifie tous les autres permanents non-terrain (`allNonland`). */
  | { type: "keepOnePerPlayer"; types?: string[]; allNonland?: boolean }
  /** Alicia Masters : chaque joueur reprend le contrôle des créatures dont il est propriétaire. */
  | { type: "returnControlAll" }
  /** Ultimate Nullification : le sort lui-même va au fond de la bibliothèque de son propriétaire au lieu du cimetière. */
  | { type: "selfToLibraryBottom" }
  | { type: "exileAll"; filter: PermanentFilter }
  /** Mise hors phase (règle 702.26) : « target creature phases out », « All permanents you control phase out ». */
  | { type: "phaseOut"; target: number; /** « any number of target » : tous les objets visés à partir de cet indice. */ fromIndex?: boolean }
  | { type: "phaseOutAll"; filter: PermanentFilter }
  /** Teferi's Protection : « Until your next turn, your life total can't change and you gain protection from everything. » */
  | { type: "playerUntilNextTurn"; lifeCantChange: boolean; protection: boolean; protectionFromOpponents?: boolean }
  | { type: "bounce"; target: number }
  /** « Return each nonland permanent you don't control to its owner's hand » (Cyclonic Rift surchargé). */
  | { type: "bounceAll"; filter: PermanentFilter }
  /** Golgari Rot Farm (karoo) : « return a land you control to its owner's hand » (choix obligatoire, la source comprise). */
  | { type: "bounceOwnChoose"; filter: PermanentFilter }
  /** `eventCard` : la créature de l'événement (« deals damage … to that creature », Storm). */
  | { type: "damage"; target: number | "event" | "you" | "eventCard"; amount: Amount }
  /** `otherOpponents` : les adversaires sauf le joueur de l'événement (Human Torch : « each other opponent »). */
  | { type: "damageEach"; who: "opponents" | "otherOpponents" | "players" | "creatures" | "yourOtherCreatures"; amount: Amount }
  | { type: "life"; who: Who; amount: Amount }
  /** Reality Shift : « its controller manifests the top card of their library » (face cachée, 2/2). */
  | { type: "manifest"; who: Who }
  /** Cosima : s'exiler pour voyager (`voyage` à 0). */
  | { type: "voyageStart" }
  /** Cosima, terrain arrivé pendant le voyage : accepter = un marqueur voyage ; refuser = retour avec X marqueurs +1/+1 et X cartes. */
  | { type: "voyage" }
  /** Tezzeret : « You get an emblem with "…" » (une carte « Emblem » en zone de commandement, ses capacités se lisent comme celles d'un permanent). */
  | { type: "emblem"; text: string }
  /** `attacking` : « tapped and attacking » (même défenseur que la source) ; `exileEndOfCombat` : « Exile that token at end of combat » (Kari Zev). */
  /** `sizeX` : « create an X/X … token, where X is that spell's mana value » (Shark Typhoon) : valeur de X lue à la résolution. */
  | { type: "token"; count: Amount; token: TokenSpec; tapped: boolean; sizeX?: Amount; forOpponents?: boolean; attacking?: boolean; exileEndOfCombat?: boolean; /** Sokenzan : « They gain haste until end of turn. » */ hasteEOT?: boolean }
  /** `unlessPay` : « unless its controller pays {3} » (Malevolent Hermit) : son contrôleur peut payer pour éviter la contre. */
  | { type: "counter"; target: number; unlessPay?: string }
  /** Garde : contrer le sort ou la capacité qui a déclenché la capacité (« counter that spell or ability »). */
  | { type: "counterTriggering" }
  /** `persist` : le mana reste jusqu'à la fin du tour (Colossal Plow). */
  | { type: "mana"; mana: string[]; persist?: boolean }
  /** Marqueurs sur la source de la capacité (« put a +1/+1 counter on ~ »). */
  | { type: "counterSelf"; kind: string; count: number }
  /** Beseech the Mirror : « if this spell was bargained, you may cast the exiled card without paying its mana cost if its mana value is 4 or less ». */
  | { type: "castExiledFree"; maxMv: number }
  /** Rishkar's Expertise : « You may cast a spell with mana value 5 or less from your hand without paying its mana cost. » (`drawFirst` : la pioche qui précède). */
  | { type: "castFromHandFree"; maxMv: number; drawFirst?: Amount }
  /** Beseech the Mirror : « put the exiled card into your hand if it wasn't cast this way ». */
  | { type: "exiledToHandUnlessCast" }
  /** Sower of Discord : « the other chosen player also loses that much life » (le joueur blessé est celui de l'événement). */
  | { type: "otherChosenLoses" }
  /** Amass (701.47) : « amass Orcs 1 » (Orcish Bowmasters) : une Armée reçoit N marqueurs +1/+1 et devient du sous-type donné. */
  | { type: "amass"; subtype: string; count: number }
  /** Mana d'une couleur au choix (« Add one mana of any color »), choisie à l'activation. */
  | { type: "manaAny"; count: number | "greatestPower" }
  /** « Add {G} for each Elf you control », « Add an amount of {G} equal to ~'s power » ; `mana: "any"` : n mana de la couleur choisie. */
  /** `restrict` : « Spend this mana only to cast noncreature spells » (Immortus) : mot de type, éventuellement « Noncreature ». */
  | { type: "manaPer"; mana: string; amount: Amount; restrict?: string }
  /** « Add four mana in any combination of colors » (Baxter Building), « Add X mana in any combination of {U} and/or {R} » (Vivi) : le joueur choisit chaque mana (`GameState.pendingMana`). */
  | { type: "manaCombo"; count: Amount; allowed: string[] }
  /** « Return ~ from your graveyard to your hand. » */
  | { type: "returnSelf" }
  /** Suspension (702.62a) : « remove a time counter from ~ » (à l'entretien, si la carte est suspendue). */
  | { type: "suspendTick" }
  /** Suspension : « cast ~ without paying its mana cost » quand le dernier marqueur de temps est retiré. */
  | { type: "suspendCast" }
  /** Deathmist Raptor : « return this card from your graveyard to the battlefield face up or face down » (`faceChoice` : le contrôleur choisit la face). */
  | { type: "returnSelfToBattlefield"; faceChoice: boolean }
  /** « ~ gets +1/+1 until end of turn. » */
  /** `keywords` : « ~ can't be blocked this turn » (pseudo-mot-clé « can't be blocked »). */
  | { type: "pumpSelf"; power: number; toughness: number; keywords?: string[] }
  /** Havoc Eater : provoque une créature par adversaire, puis des marqueurs selon leur force totale. */
  | { type: "goad"; targets: number[]; countersFromPower?: boolean }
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
  | { type: "digTop"; count: number; take: number | "any"; legendary?: boolean; reveal: boolean; rest: "bottom" | "graveyard"; treasurePerRest?: boolean; takeIf?: { types: string[]; take: number } }
  /** Expressive Iteration : regarder les N cartes du dessus ; une en main, une dessous, le reste exilé (suivi de `playExiledThisTurn`). */
  | { type: "lookSplit"; count: number }
  /** « You may play the exiled card this turn » / « You may play them this turn » : les cartes exilées par l'effet précédent, jouables ce tour. */
  | { type: "playExiledThisTurn" }
  /** Etali : exiler la carte du dessus de chaque bibliothèque, ses sorts se lancent gratuitement (pendant cette étape). */
  | { type: "exileTopEachCastFree" }
  /** Gix : exiler les N cartes du dessus de la bibliothèque d'un joueur ; les phrases suivantes parlent de « cartes exilées ainsi ». */
  /** `faceDown` : Necropotence, « Exile the top card of your library face down » (seul son propriétaire la voit). */
  | { type: "exileTop"; who: Who; count: Amount; faceDown?: boolean }
  /**
   * Necropotence : « Put that card into your hand at the beginning of your next end step. » Crée une capacité déclenchée retardée (603.7)
   * pour les cartes exilées par l'effet précédent ; elle met la carte de l'événement dans la main de son propriétaire (`eventCardToHand`).
   */
  | { type: "delayedToHand" }
  /** Chrome Mox : « Imprint — … you may exile a nonartifact, nonland card from your hand » : la carte exilée est liée à la source (`imprinted`). */
  | { type: "imprint"; notTypes: string[] }
  /** Corps de la capacité retardée de Necropotence : « put that card into your hand » (la carte de l'événement, tant qu'elle est exilée). */
  | { type: "eventCardToHand" }
  /** Gix : « You may play lands and cast spells from among cards exiled this way without paying their mana costs » (sans limite de durée). */
  /** `paid` : Praetor's Grasp, « You may play that card for as long as it remains exiled » (en payant son coût). */
  | { type: "playExiledFree"; lands: boolean; landsOnly?: boolean; paid?: boolean }
  /** Annihilateur : le joueur que la créature attaque sacrifie des permanents de son choix. */
  | { type: "defenderSacrifices"; count: number }
  /**
   * Ingenious Smith, Wakanda Forever! : regarder (ou révéler) les N cartes du dessus, puis pour chaque
   * prise (facultative, une carte au plus) en mettre une du type demandé en main ou sur le champ de
   * bataille (avec un marqueur éventuel), le reste dessous ou au cimetière.
   */
  | { type: "digPicks"; count: number; reveal: boolean; picks: DigPick[]; rest: "bottom" | "graveyard" }
  /**
   * Roots of Wisdom : rendre en main une carte de son cimetière (cartes meulées juste avant comprises) d'un des
   * types ou sous-types donnés ; `orDraw` : « If you can't, draw a card. »
   */
  | { type: "returnChoose"; kinds: { type?: string; subtype?: string }[]; orDraw?: boolean }
  /** T'Chaka : après une meule, une carte du type demandé parmi les cartes meulées peut aller en main. */
  | { type: "takeMilled"; types: string[] }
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
  | { type: "counterTarget"; target: number; kind: string; count: number; x?: Amount }
  /** Nova Flame : « It deals damage equal to its power to each other creature » (la créature ciblée `source` inflige, après les marqueurs). */
  | { type: "biteAll"; source: number }
  /** « Put a +1/+1 counter on each Plant creature you control. » */
  /** `player` : « each creature target player controls » (Collective Effort) : numéro de la cible joueur. */
  | { type: "counterAll"; filter: PermanentFilter; kind: string; count: number; player?: number }
  /** Seize the Day : « Untap target creature. » */
  | { type: "untapTarget"; target: number }
  /** Numa, Joraga Chieftain : « distribute X +1/+1 counters among any number of target Elves » (X payé : `xValue` de la capacité). Répartition équitable entre les cartes choisies. */
  | { type: "distributeCounters"; filter: PermanentFilter; kind: string }
  /** The Thing : « double the number of each kind of counter on any number of target permanents you control » (cibles choisies à la résolution, comme Numa). */
  | { type: "doubleCounters"; target: number }
  /** Capacité réflexe (603.12) : « When you do, … » met une nouvelle capacité sur la pile ; ses cibles sont choisies à ce moment-là. */
  | { type: "reflexive"; effects: SpellEffects }
  /** « Target creature gets +2/+2 and gains haste until end of turn. » */
  /** `untilNextTurn` : « until your next turn » (Dihada) au lieu de la fin du tour. */
  /** `x` : « gets +X/+X, where X is … » (Bast) : X s'ajoute à la force et/ou à l'endurance, lu à la résolution. */
  | { type: "pumpTarget"; target: number; power: number; toughness: number; keywords: string[]; untilNextTurn?: boolean; x?: { amount: Amount; power: boolean; toughness: boolean } }
  /** « Creatures you control gain lifelink until end of turn. » */
  /** « Legendary creatures you control get +1/+0 and gain indestructible until end of turn. » ; `others` : sauf la source. */
  /** `power`/`toughness` : un nombre, ou X (Toxic Deluge : « All creatures get -X/-X »). */
  /** `untap` : « … get +1/+1 until end of turn. Untap those creatures. » (Jeskai Ascendancy). */
  | { type: "grantAll"; filter: PermanentFilter; keywords: string[]; power?: number | "X" | "-X"; toughness?: number | "X" | "-X"; others?: boolean; untilNextTurn?: boolean; xFrom?: Amount; untap?: boolean; sameDefender?: boolean }
  /** Équiper : attache la source à la cible. */
  | { type: "attach"; target: number }
  /** Hammer of Nazahn : « attach that Equipment to target creature you control » (l'équipement de l'événement). */
  | { type: "attachEventTo"; target: number }
  /** Hero's Blade : « attach ~ to it » (la créature de l'événement). */
  | { type: "attachEvent" }
  /** « Sacrifice a creature » (au choix du contrôleur, à la résolution). */
  | { type: "sacrifice"; filter: PermanentFilter; another?: boolean; orElse?: Effect[] }
  /**
   * Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné (`who` : « each player », « that player »)
   * sacrifie `count` permanents du filtre, choisis par lui-même.
   */
  | { type: "sacrificeMany"; who: Who; count: number; filter: PermanentFilter }
  /** Rhys the Exiled : « Regenerate ~ » (bouclier de régénération jusqu'à la fin du tour). */
  | { type: "regenerate" }
  /** « tap ~ ». */
  | { type: "tapSelf" }
  /** « Tap target creature » (Dispatch). */
  | { type: "tap"; target: number }
  | { type: "untapSelf" }
  /** Instill Energy : « Untap enchanted creature » (la créature à laquelle la source est attachée). */
  | { type: "untapAttached" }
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
  | { type: "revealUntil"; types: string[]; not?: boolean; to: "hand" | "battlefield" }
  /** Armed and Armored : « Choose a Dwarf you control. Attach any number of Equipment you control to it. » (tous les Équipements sont attachés). */
  | { type: "attachAllEquipment"; target: number }
  /** Classe : « {1}{U}: Level 2 » — monte la Classe au niveau suivant. */
  | { type: "classLevel"; level: number }
  | { type: "becomeCopy"; target: number; except?: CopyExcept }
  /** Twisted Image : « Switch target creature's power and toughness until end of turn. » (couche 7d) */
  | { type: "switchPT"; target: number }
  /**
   * `self` : la source elle-même (Inkmoth Nexus : « This land becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect
   * until end of turn. It's still a land. ») ; `types`, `subtypes`, `colors` : ce qu'il devient ; `replaceCreatureTypes` : Scale Up,
   * « becomes a green Wurm with base power and toughness 6/4 » (le nouveau type de créature remplace les autres, 205.1b).
   */
  | { type: "animate"; target?: number; filter?: PermanentFilter; self?: boolean; power?: number; toughness?: number; unlessVehicle?: boolean; keywords: string[]; forever?: boolean; types?: string[]; subtypes?: string[]; replaceCreatureTypes?: boolean; colors?: string[] }
  /** Jinxed Choker : « deals damage to you equal to the number of charge counters on it ». */
  | { type: "selfCounterDamage"; kind: string }
  /** « it gets +2/+0 until end of turn » : la créature de l'événement (Crown of Doom). */
  | { type: "pumpEvent"; power: number; toughness: number; keywords?: string[] }
  /** « put a +1/+1 counter on it » : la créature de l'événement (The Great Henge). */
  | { type: "counterEvent"; kind: string; count: number }
  /** Odric, Lunarch Marshal : chaque mot-clé qu'a une de vos créatures est donné à toutes jusqu'à la fin du tour. */
  | { type: "shareKeywords"; keywords: string[] }
  /** « Target opponent gains control of target permanent you control » ; `permanent` : une cible, ou la source. */
  /** `player` : une cible, ou le joueur de l'événement (Coveted Jewel : « that player … gains control of ~ »). */
  /**
   * `fromIndex` : Coveted Falcon, « gains control of any number of target permanents you control » (toutes les cibles à partir
   * de `permanent`) ; `drawPer` : « Draw a card for each one they gained control of this way ».
   */
  | { type: "gainControl"; permanent: number | "self"; player: number | "event"; fromIndex?: boolean; drawPer?: boolean }
  /** Exchange of Words : « choose two target creatures. For as long as … remains on the battlefield, exchange the text boxes of those creatures » (612.5). */
  | { type: "exchangeText"; a: number; b: number }
  /** New Blood : « change the text of that creature by replacing all instances of one creature type with Vampire » (612.2), le type est choisi à la résolution. */
  | { type: "replaceCreatureType"; target: number; to: string }
  /** « Exchange control of target land you control and target land an opponent controls. » */
  | { type: "exchangeControl"; a: number; b: number; relation?: ExchangeRelation }
  /**
   * « Gain control of target creature until end of turn. Untap that creature. It gains haste until end of turn. »
   * (une cible) ou « Gain control of all nonland permanents until end of turn. Untap them. They gain haste… » (un filtre).
   */
  | { type: "takeControl"; target?: number; filter?: PermanentFilter; untilEndOfTurn?: boolean; untap?: boolean; haste?: boolean }
  /** Chaos Warp : le propriétaire mélange le permanent dans sa bibliothèque ; `revealPermanent` : puis révèle et met en jeu un permanent. */
  | { type: "shuffleIntoLibrary"; target: number; revealPermanent?: boolean }
  /** Ashling : « create a token that's a copy of it » (la carte sacrifiée), avec la célérité et un sacrifice à la fin du tour. */
  /** Ratadrabik : `except` (« except it's not legendary and it's a 2/2 black Zombie… »). */
  | { type: "copyEventCard"; haste?: boolean; endStepUnless?: string; sacrificeAtEnd?: boolean; except?: CopyExcept }
  /** Paradox Haze : « that player gets an additional upkeep step after this step ». */
  | { type: "extraUpkeep" }
  /** Time Warp : « target player takes an extra turn after this one » (500.7). */
  | { type: "extraTurn"; who: Who }
  /** Aggravated Assault : « after this main phase, there is an additional combat phase followed by an additional main phase » (500.8). */
  | { type: "extraPhases"; phases: ("combat" | "main")[]; during: "main" | "combat" | "any" }
  /** Wedding Ring : « target opponent creates a token that's a copy of it ». */
  /** Perplexing Chimera : « exchange control of ~ and that spell » (le sort de l'événement) ; `newTargets` : « you may choose new targets for the spell ». */
  | { type: "exchangeWithEventSpell"; newTargets?: boolean }
  /** Fractured Identity : « Each player other than its controller creates a token that's a copy of it. » (le permanent exilé juste avant). */
  | { type: "copyExiledForOthers" }
  | { type: "copyToken"; player: number }
  /** Approach of the Second Sun. */
  | { type: "approach"; position: number; life: number }
  /** Modify Memory : « If you control neither creature, draw three cards. » */
  | { type: "drawIfNeither"; a: number; b: number; count: number }
  /** « If you have 40 or more life, you win the game. » */
  | { type: "winIf"; life?: number; handExactly?: number }
  | { type: "loseGame" }
  /** « target opponent loses the game » (Mirrodin Besieged). */
  | { type: "targetLoses"; target: number }
  /** « You lose life equal to that permanent's mana value. » (valeur de mana de la cible n° `target`) */
  | { type: "loseLifeManaValue"; target: number }
  /** Peer into the Abyss : piocher la moitié de sa bibliothèque et perdre la moitié de ses PV (arrondi au supérieur). */
  | { type: "halfLibraryHalfLife"; who: Who }
  /** Teferi's Puzzle Box : mettre sa main au-dessous de sa bibliothèque, puis piocher autant de cartes. */
  | { type: "wheelHand"; who: Who }
  /** Veil of Summer : « Spells you control can't be countered this turn. » */
  | { type: "spellsUncounterable" }
  /** Veil of Summer : « You and permanents you control gain hexproof from blue and from black until end of turn. » */
  | { type: "hexproofFromColors"; colors: string[] }
  /** Immortus : « Each player shuffles their hand and graveyard into their library » (la pioche suit, comme effet à part). */
  | { type: "shuffleHandGraveyard"; who: Who }
  /** « Return that card to the battlefield under your control » : la carte de l'événement (morte ou exilée). */
  /** `counters` : « with a +1/+1 counter on it » (Résurrection : Vorapede ; persistance : Glen Elendra Archmage). */
  | { type: "returnEventCard"; tapped: boolean; owner: boolean; counters?: { kind: string; count: number } }
  /** « Until end of turn, that creature gains "When this creature dies, …" » : une capacité déclenchée donnée. */
  | { type: "grantTrigger"; target: number; text: string }
  /** Improvisation Capstone : « Exile cards from the top of your library until you exile cards with total mana value 4 or greater. » */
  | { type: "exileUntilTotalMv"; mv: number }
  /** Improvisation Capstone : « You may cast any number of spells from among them without paying their mana costs. » (les cartes exilées par l'effet précédent) */
  | { type: "castAmongExiled" }
  /** Improvisation Capstone (paradigme) : « you may cast a copy of that card without paying its mana cost » (la carte exilée de l'événement). */
  | { type: "castCopyEventCard" }
  /** Hurkyl : « reveal the top five cards of your library. For each card type among noncreature spells you've cast this turn, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order. » */
  | { type: "revealPerType"; count: number }
  /** Power Pack : « exile target … card from your graveyard chosen at random ». */
  | { type: "exileGraveyardCard"; target: number }
  /** Power Pack : « At the beginning of your next upkeep, you may cast that card without paying its mana cost » (la carte exilée par l'effet précédent) ; `exileInstead` : « If that spell would be put into your graveyard, exile it instead ». */
  | { type: "delayedCastExiled"; target: number; exileInstead?: boolean }
  /** Power Pack : le corps de la capacité retardée : « you may cast that card without paying its mana cost » (la carte de l'événement, restée en exil). */
  | { type: "castEventCardFree"; exileInstead?: boolean }
  /** Human Torch : « until end of turn, whenever he deals combat damage to an opponent, … » : la capacité est donnée à la source jusqu'à la fin du tour. */
  | { type: "grantTriggerSelf"; text: string }
  /** « Until end of turn, whenever a player taps a Swamp for mana, that player adds an additional {B}. » */
  | { type: "manaBonus"; subtype: string; mana: string }
  /** Une carte d'un cimetière va sur le champ de bataille (sous le contrôle du lanceur) ou dans la main de son propriétaire. */
  /** `finality` : avec un marqueur de finalité (s'il devait aller au cimetière, il est exilé à la place). */
  /** `libraryBottom` : Bow of Nylea, « on the bottom of your library in any order » (dans l'ordre des cibles choisies). */
  | { type: "fromGraveyard"; target: number; to: "battlefield" | "hand" | "libraryTop" | "libraryBottom"; finality?: boolean }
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
  | { type: "search"; types: string[]; to: "hand" | "battlefield" | "libraryTop" | "graveyard" | "exile"; libraryOf?: number; reveal: boolean; who?: Who; tapped?: boolean; basic?: boolean; count?: number; countAmount?: Amount; split?: boolean; sameLandType?: boolean; legendary?: boolean; mv?: { cmp: "lt" | "le"; amount: Amount }; untapIfLands?: number; colors?: string[]; alsoGraveyard?: boolean }
  /** `ifLibrarySearched` : Finale of Devastation, « If you search your library this way, shuffle » (pas de mélange si la carte vient du cimetière). */
  | { type: "shuffle"; who?: Who; ifLibrarySearched?: boolean }
  /** « Target opponent reveals their hand. » */
  | { type: "revealHand"; who: Who }
  /** « You choose a creature or planeswalker card from it. That player discards that card. » */
  | { type: "chooseDiscard"; who: Who; types: string[] }
  | { type: "discardHand"; who: Who }
  /** Dark Deal : « Each player discards all the cards in their hand, then draws that many cards minus one » : chacun défausse, puis chacun pioche autant moins `minus`. */
  | { type: "discardHandDraw"; who: Who; minus: number }
  /**
   * Ad Nauseam : « Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.
   * You may repeat this process any number of times. » Se joue pendant la résolution, avec une question « répéter ? » à chaque tour.
   */
  | { type: "revealTopLoseLifeRepeat" }
  /**
   * Torment of Hailfire : « Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland
   * permanent of their choice or discards a card. » Chaque adversaire choisit à chaque tour (perdre les PV, sacrifier ou défausser).
   */
  | { type: "lifeUnlessSacrificeOrDiscard"; life: number; repeatX: boolean }
  /** « Sacrifice ~. » */
  | { type: "sacrificeSelf"; thenDamage?: number }
  /** Siège vaincu (310.12b) : il est exilé, puis son contrôleur peut le lancer transformé sans payer son coût. */
  | { type: "siegeDefeated" }
  /** « Flip a coin. If you lose the flip, ~ deals 3 damage to you. » */
  | { type: "coinFlipDamage"; amount: number }
  /** « Shuffle ~ and your graveyard into their owner's library. » */
  | { type: "shuffleSelfAndGraveyard" }
  | { type: "exileGraveyards" }
  /** Bojuka Bog : « exile target player's graveyard » (le cimetière d'un joueur ciblé). */
  | { type: "exileGraveyard"; who: Who }
  /** « Each opponent mills cards equal to the number of cards in their hand. » */
  | { type: "mill"; who: Who; count: Amount | "theirHand" }
  /** « Untap up to three lands. » (les terrains engagés du lanceur, choisis d'office) */
  | { type: "untapLands"; count: number }
  /** Jeton prédéfini : Treasure, Food, Clue, Blood, Vibranium. */
  | { type: "namedToken"; name: string; count: Amount; tapped: boolean; who?: Who }
  /** « Create a token that's a copy of target Elemental you control. » */
  | { type: "copyTarget"; target: number; except?: CopyExcept }
  /** Council of Reeds : « create a token that's a copy of ~ » (copie de la source, même si elle a quitté le champ de bataille : dernières informations connues, 608.2h). */
  | { type: "copySelf"; except?: CopyExcept }
  /** « It fights target creature » : chacune inflige à l'autre des blessures égales à sa force. */
  | { type: "fight"; a: number; b: number }
  /**
   * Rabid Bite : « Target creature you control deals damage equal to its power to target creature you don't control. »
   * (pas de riposte, contrairement à `fight`). `trampleExcess` (Ram Through) : si `a` a le piétinement, le surplus va au contrôleur de `b`.
   */
  | { type: "bite"; a: number; b: number; trampleExcess?: boolean }
  /** Tangle Angler : « Target creature blocks ~ this turn if able » (règle 509.1c). */
  | { type: "forceBlock"; target: number }
  /**
   * Prolifération (701.27) : le contrôleur choisit autant de permanents et/ou de joueurs qu'il veut parmi ceux qui ont un marqueur,
   * puis chacun reçoit un marqueur de plus de chaque type déjà présent (Bloom Hulk, Contagion Clasp).
   */
  | { type: "proliferate" }
  /** Pistus Strike, Fynn : « Its controller gets a poison counter », « that player gets two poison counters ». */
  | { type: "poison"; who: Who; count: number }
  /** Fight for the Throne : « When that creature dies this turn, if you control your commander, you become the monarch. » */
  | { type: "monarchIfDies"; target: number; ifCommander: boolean }
  /** King Solomon's Frogs : « for each opponent, exile up to one target permanent that player controls with mana value 3 or greater. For each permanent exiled this way, its controller draws a card. » */
  | { type: "exileTargets"; first: number; draw: boolean }
  /** Kimoyo Beads : « Exile ~, then return it to the battlefield under its owner's control. » */
  | { type: "blinkSelf" }
  /** « Monstrosity 1 » : si elle n'est pas monstrueuse, N marqueurs +1/+1 et elle le devient. */
  | { type: "monstrosity"; count: number }
  /** Helm of the Host : « create a token that's a copy of equipped creature, except the token isn't legendary. That token gains haste. » */
  | { type: "copyEquipped"; nonLegendary: boolean; haste?: boolean }
  /**
   * « copy it » / « copy this spell » dans une capacité « When you cast this spell » : copies du sort source sur la pile.
   * `perCommanderCast` : une copie par lancement de votre commandant depuis la zone de commandement (Hatut Zeraze) ;
   * `newTargets` : « You may choose new targets for the copy ».
   */
  /** `once` : « Do this only once each turn » (Cosmic Crucible : une seule copie par tour). */
  | { type: "copySpell"; perCommanderCast?: boolean; newTargets?: boolean; once?: boolean }
  /** Mister Fantastic : « Copy target triggered ability you control twice. You may choose new targets for the copies. » */
  | { type: "copyTriggered"; target: number; times: number; newTargets?: boolean }
  /** Galvanic Iteration : « When you next cast an instant or sorcery spell this turn, copy that spell » (capacité retardée, 603.7). */
  | { type: "delayedCopyCast"; types: string[]; newTargets?: boolean }
  /** « ~ deals 2 damage to each creature target player controls. » */
  | { type: "damageCreaturesOf"; target: number; amount: Amount }
  /** « Put a shield counter on a creature you control. » (choisie à la résolution) */
  | { type: "shieldCounter" }
  /** « Scry 2 » : le contrôleur range les cartes du dessus avant le reste de la résolution (seulement en premier effet). */
  /** `shuffleEventFirst` : Cavalier of Gales, la carte morte est d'abord mélangée dans la bibliothèque. */
  | {
      type: "scry";
      count: number;
      shuffleEventFirst?: boolean;
      ifForetold?: boolean;
      /** Ponder : « Look at the top three cards of your library, then put them back in any order » (rien au-dessous). */
      topOnly?: boolean;
      /** Ponder : « You may shuffle. » (choisi en rangeant les cartes). */
      mayShuffle?: boolean;
      /** Surveillance (701.25, Consider : « Surveil 1. ») : les cartes écartées vont au cimetière au lieu du dessous de la bibliothèque. */
      surveil?: boolean;
      /** Price of Fame : « Destroy target creature. Surveil 2. » : la surveillance vient après les autres effets (la résolution attend le choix à la fin). */
      after?: boolean;
    };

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
  /** Jeton nommé (« create Ragavan, a legendary 2/1 red Monkey creature token »). */
  name?: string;
  legendary?: boolean;
  /** « that's all colors » (Mechtitan) : les cinq couleurs. */
  allColors?: boolean;
  /** « When that token leaves the battlefield, return all cards exiled with this Vehicle… » : le jeton garde le lien vers sa source (`exileLink`). */
  linkExile?: boolean;
}

export interface SpellEffects {
  targets: TargetSpec[];
  /** Coût supplémentaire : sacrifier un permanent (« As an additional cost to cast this spell, sacrifice a creature »). */
  sacrifice?: PermanentFilter;
  /** Coût supplémentaire : engager un permanent dégagé (New Blood : « tap an untapped Vampire you control »). */
  tapCost?: PermanentFilter;
  /** Coût alternatif (« You may pay {1}{B} rather than pay this spell's mana cost »). */
  alternativeCost?: string;
  /** Le coût alternatif est une surcharge : « target » devient « each » (Cyclonic Rift). */
  overload?: boolean;
  /** Le coût alternatif n'est permis que si l'on contrôle un commandant (Flawless Maneuver : « {0} »). */
  alternativeIf?: "commander";
  /** Snuff Out : « If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost » (coût alternatif en PV, sous condition). */
  alternativeLife?: number;
  alternativeIfControls?: PermanentFilter;
  /** Invigorate : « you may have an opponent gain 3 life » (coût alternatif : un adversaire choisi par le lanceur gagne ces PV). */
  alternativeOpponentLife?: number;
  /** Force of Vigor : « you may exile a green card from your hand rather than pay ~'s mana cost » (couleur exigée, en lettre). */
  alternativeExileColor?: string;
  /** Force of Vigor : « If it's not your turn, … » (coût alternatif seulement hors de son tour). */
  alternativeNotYourTurn?: boolean;
  /** Coût supplémentaire : payer X PV (Toxic Deluge), X choisi en lançant le sort. */
  payLifeX?: boolean;
  /** « Cast this spell only during combat on an opponent's turn » (Wake the Dead). */
  /** `beforeCombatDamage` : Berserk, « Cast this spell only before the combat damage step. » */
  castOnly?: "opponentCombat" | "beforeCombatDamage";
  /**
   * « Choose one or more — • … » : les modes. Sans cible, ils sont choisis à la résolution ;
   * si un mode a des cibles (`targets`, numérotées dans le mode), ils sont choisis en lançant le sort.
   */
  /** `maxWithCommander` : le maximum si le lanceur contrôle un commandant (Akroma's Will). */
  /** `cost` : le coût supplémentaire d'un mode de Spree (« + {2} — … »), payé en lançant le sort. */
  /** Escalade (702.120) : coût payé pour chaque mode choisi au-delà du premier ; `mana` (« Escalate {1} ») ou `tap` (« Escalate—Tap an untapped creature you control »). */
  escalate?: { mana?: string; tap?: PermanentFilter };
  modes?: { min: number; max: number; maxWithCommander?: number; /** « choose one that hasn't been chosen » (Kimoyo Beads) */ exclusive?: boolean; /** Planewide Celebration : « You may choose the same mode more than once » (le nombre de modes est exact). */ repeat?: boolean; list: { label: string; effects: Effect[]; targets?: TargetSpec[]; cost?: string }[] };
  effects: Effect[];
  /** Paradigme (Improvisation Capstone) : le sort est exilé en se résolvant ; la première fois, on pourra en lancer une copie au début de chacune de ses premières phases principales. */
  paradigm?: boolean;
  /** « Exile ~. » : le sort va en exil et non au cimetière en se résolvant. */
  exileSelf?: boolean;
  /** Green Sun's Zenith : « Shuffle ~ into its owner's library. » (le sort va dans la bibliothèque, mélangée, en se résolvant). */
  shuffleSelf?: boolean;
  /** Phrases que le moteur ne sait pas appliquer. */
  unknown: string[];
}

const NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const NUM = "(a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\\d+)";

/** Une prise parmi les cartes regardées : les types acceptés (« legendary creature », « permanent »…), et où elle va. */
export interface DigPick {
  types: string[];
  to: "hand" | "battlefield";
  tapped?: boolean;
  /** « with an indestructible counter on it » */
  counter?: string;
  /** Sylvan Messenger : « Put all Elf cards revealed this way into your hand » (pas de choix, toutes les cartes du type). */
  all?: boolean;
}

const CARD_TYPE_WORD = "(?:legendary |nonland |basic |noncreature )?(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker|permanent|battle|nonland)";
/** « artifact », « creature or land », « artifact, creature, or land » */
const CARD_TYPE_LIST = `(${CARD_TYPE_WORD}(?:(?:,| or|, or) ${CARD_TYPE_WORD})*)`;
const cardTypeList = (text: string) =>
  text
    .toLowerCase()
    .split(/,? or |, /)
    .map((t) => t.trim())
    .filter(Boolean);

/** La ligne de type correspond-elle à l'un des types (« permanent », « nonland », « legendary creature ») ? */
export function typeLineMatches(typeLine: string, types: string[]): boolean {
  const line = typeLine.toLowerCase();
  return (
    types.length === 0 ||
    types.some((t) =>
      t.split(" ").every((w) =>
        w === "permanent"
          ? !/\b(?:instant|sorcery)\b/.test(line)
          : w.startsWith("non")
            ? !new RegExp(`\\b${w.slice(3)}\\b`).test(line)
            : new RegExp(`\\b${w}\\b`).test(line),
      ),
    )
  );
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Les phrases qui suivent « look at the top N cards of your library » : des prises facultatives
 * (« You may reveal an artifact card from among them and put it into your hand »), puis « Put the rest … ».
 */
function parseDigPicks(next: string[]): { picks: DigPick[]; rest: "bottom" | "graveyard"; used: number } | null {
  const WORD = "(?:legendary |nonland |basic |noncreature )?[a-z-]+";
  const LIST = `(${WORD}(?:(?:,| or|, or) ${WORD})*)`;
  // Sylvan Messenger : « Put all Elf cards revealed this way into your hand and the rest on the bottom of your library in any order. »
  const all = new RegExp(`^put all ${LIST} cards revealed this way into your hand and the rest (on the bottom of your library in (?:a random|any) order|into your graveyard)\\.?$`, "i").exec(next[0] ?? "");
  if (all) return { picks: [{ types: cardTypeList(all[1]!), to: "hand", all: true }], rest: /graveyard/i.test(all[2]!) ? "graveyard" : "bottom", used: 1 };
  const picks: DigPick[] = [];
  let i = 0;
  for (; i < next.length; i++) {
    const s = next[i]!.replace(/\.$/, "");
    // « You may put up to one land card from among them onto the battlefield tapped and up to one Elf card from among them into your hand » (Bounty of Skemfar)
    const clauses = s.split(/ and (?=up to one )/i);
    const found: DigPick[] = [];
    for (const [c, clause] of clauses.entries()) {
      const m = new RegExp(
        `^${c === 0 ? "you may (?:reveal|put) " : ""}(?:an?|up to one) ${LIST} card from among them (?:and put it )?(into your hand|onto the battlefield( tapped)?)(?: with an? ([a-z+/0-9-]+) counter on it)?$`,
        "i",
      ).exec(clause);
      if (!m) {
        found.length = 0;
        break;
      }
      found.push({ types: cardTypeList(m[1]!), to: /hand/i.test(m[2]!) ? "hand" : "battlefield", ...(m[3] ? { tapped: true } : {}), ...(m[4] ? { counter: m[4].toLowerCase() } : {}) });
    }
    if (found.length === 0) break;
    picks.push(...found);
  }
  const rest = /^put the rest (on the bottom of your library in (?:a random|any) order|into your graveyard)\.?$/i.exec(next[i] ?? "");
  if (picks.length === 0 || !rest) return null;
  return { picks, rest: /graveyard/i.test(rest[1]!) ? "graveyard" : "bottom", used: i + 1 };
}

function amount(word: string): Amount {
  const w = word.toLowerCase();
  if (w === "x") return "X";
  return NUMBERS[w] ?? parseInt(w, 10);
}

const COLORS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];

/** Phrases sans effet de jeu à appliquer (rappels, précisions). */
const HARMLESS = [/^bargain\.?$/i, /^rebound\.?$/i, /^improvise\.?$/i, /^convoke\.?$/i, /^flashback (?:\{[^}]+\})+\.?$/i, /^foretell (?:\{[^}]+\})+\.?$/i, /^cycling (?:\{[^}]+\})+\.?$/i, /^kicker (?:\{[^}]+\})+\.?$/i, /^suspend \d+\s*[—–-]\s*(?:\{[^}]+\})+\.?$/i, /^cascade(?:, cascade)*\.?$/i, /^(it|they) can't be regenerated\.?$/i, /^~ can't be countered\.?$/i, /^round up each time\.?$/i];


/**
 * « creature », « nonland permanent an opponent controls », « artifact or
 * enchantment », « attacking creature »… ; `null` si le texte n'est pas compris.
 */
const IRREGULAR_SUBTYPES: Record<string, string> = { Elves: "Elf", Dwarves: "Dwarf", Wolves: "Wolf", Werewolves: "Werewolf" };
/** « Elves » → « Elf », « Zombies » → « Zombie », « Sphinxes » → « Sphinx ». */
function singularSubtypeName(word: string): string {
  if (IRREGULAR_SUBTYPES[word]) return IRREGULAR_SUBTYPES[word]!;
  if (/(x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return /s$/.test(word) && !/ss$/.test(word) ? word.slice(0, -1) : word;
}

function parsePermanentFilter(text: string): PermanentFilter | null {
  // Valley Floodcaller : « Birds, Frogs, Otters, and Rats you control » (liste de types de créature au pluriel).
  const list = /^([A-Z][a-z]+s(?:, (?:and )?[A-Z][a-z]+s)+|[A-Z][a-z]+s,? and [A-Z][a-z]+s)( you control)?$/.exec(text.trim());
  if (list) {
    return { types: ["creature"], notTypes: [], ...(list[2] ? { controller: "you" as const } : {}), anySubtype: list[1]!.split(/,\s*(?:and )?|\s+and\s+/).map(singularSubtypeName) };
  }
  // Un type de créature (« Elemental you control », « Plant creatures you control », « Elves you control », « attacking Elf you control », « nontoken Elf »).
  const sub = /^((?:(?:attacking|blocking|tapped|untapped|nontoken|token) )*)([A-Z][a-z]+)( creatures?)?( you control| an opponent controls| you don't control)?$/.exec(text.trim());
  if (sub && !/^(Artifact|Battle|Creature|Enchantment|Land|Planeswalker|Permanent|Legendary|Basic|Plains|Island|Swamp|Mountain|Forest|Token|Nonland|Noncreature|Other|Attacking|Blocking|Tapped|Untapped|Vehicle)s?$/.test(sub[2]!)) {
    const base = parsePermanentFilter(`creature${sub[4] ?? ""}`);
    if (!base) return null;
    const out: PermanentFilter = { ...base, subtype: singularSubtypeName(sub[2]!) };
    for (const w of sub[1]!.trim().split(/\s+/).filter(Boolean)) {
      if (w === "nontoken") out.nontoken = true;
      else if (w === "token") out.token = true;
      else out.state = w as PermanentFilter["state"];
    }
    return out;
  }
  // « non-Elf creature », « non-Elf creatures you control » : un sous-type exclu.
  const nonSub = /^[Nn]on-?([A-Z][a-z]+) (creatures?)( you control| an opponent controls| you don't control)?$/.exec(text.trim());
  if (nonSub && !/^(Artifact|Battle|Creature|Enchantment|Land|Planeswalker|Legendary|Basic|Token)$/.test(nonSub[1]!)) {
    const base = parsePermanentFilter(`creature${nonSub[3] ?? ""}`);
    return base ? { ...base, notSubtype: nonSub[1]! } : null;
  }
  let t = text.trim().toLowerCase();
  const filter: PermanentFilter = { types: [], notTypes: [] };
  // Scourglass : « permanents except for artifacts and lands ».
  const except = /^permanents except for ((?:artifact|creature|enchantment|land|planeswalker|battle)s)(?:,? and ((?:artifact|creature|enchantment|land|planeswalker|battle)s))?$/.exec(t);
  if (except) {
    filter.notTypes = [except[1]!.replace(/s$/, ""), ...(except[2] ? [except[2].replace(/s$/, "")] : [])];
    return filter;
  }
  const total = / with total power and toughness (\d+) or less$/.exec(t);
  if (total) {
    filter.maxTotalPT = parseInt(total[1]!, 10);
    t = t.slice(0, total.index);
  }
  // « nonland permanents that aren't legendary » (Urza's Ruinous Blast), « creatures that are legendary ».
  const quality = / that (are|aren't|are not) (legendary|tapped|untapped)$/.exec(t);
  if (quality) {
    t = t.slice(0, quality.index);
    const negated = quality[1] !== "are";
    if (quality[2] === "legendary") {
      if (negated) filter.notTypes.push("legendary");
      else filter.legendary = true;
    } else filter.state = (negated ? (quality[2] === "tapped" ? "untapped" : "tapped") : quality[2]) as PermanentFilter["state"];
  }
  if (/ you own but don't control$/.test(t)) {
    t = t.replace(/ you own but don't control$/, "");
    filter.owner = "you";
    filter.controller = "notYou";
  }
  const suffixes: [RegExp, PermanentFilter["controller"]][] = [
    [/ (an opponent controls|you don't control)$/, "notYou"],
    [/ you control$/, "you"],
  ];
  for (const [re, controller] of suffixes) {
    if (re.test(t)) {
      t = t.replace(re, "");
      filter.controller = controller;
    }
  }
  // « artifact you control with mana value 4 or greater ».
  const mv = / with mana value (\d+) or (greater|less)$/.exec(t);
  if (mv) {
    if (mv[2] === "greater") filter.minManaValue = parseInt(mv[1]!, 10);
    else filter.maxManaValue = parseInt(mv[1]!, 10);
    t = t.slice(0, mv.index);
  }
  // « creature with flying ».
  const withKw = / with (flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|hexproof|indestructible)$/.exec(t);
  if (withKw) {
    filter.withKeyword = withKw[1]!;
    t = t.slice(0, withKw.index);
  }
  // « creature with power 4 or greater ».
  const pow = / with power (\d+) or (greater|less)$/.exec(t);
  if (pow) {
    if (pow[2] === "greater") filter.minPower = parseInt(pow[1]!, 10);
    else filter.maxPower = parseInt(pow[1]!, 10);
    t = t.slice(0, pow.index);
  }
  // « creature with toughness 4 or greater ».
  const tough = / with toughness (\d+) or (greater|less)$/.exec(t);
  if (tough) {
    if (tough[2] === "greater") filter.minToughness = parseInt(tough[1]!, 10);
    else filter.maxToughness = parseInt(tough[1]!, 10);
    t = t.slice(0, tough.index);
  }
  // « nonartifact, nonblack creature » : des adjectifs, pas une liste de choix.
  const adjectives = /^((?:non[a-z]+, )+non[a-z]+) (creature|permanent|artifact|enchantment|land)$/.exec(t);
  if (adjectives) {
    const noun = adjectives[2]!;
    const out: PermanentFilter = { ...filter, types: noun === "permanent" ? [] : [noun] };
    for (const w of adjectives[1]!.split(", ")) {
      const word = w.slice(3);
      if (COLORS[word]) (out.notColors ??= []).push(COLORS[word]!);
      else if (CARD_TYPES.includes(word)) out.notTypes.push(word);
      else return null;
    }
    return out;
  }
  // Pendelhaven : « target 1/1 creature » (force et endurance actuelles).
  const exactPT = /^(\d+)\/(\d+) (creatures?)$/.exec(t);
  if (exactPT) {
    const p = parseInt(exactPT[1]!, 10);
    const th = parseInt(exactPT[2]!, 10);
    return { ...filter, types: ["creature"], minPower: p, maxPower: p, minToughness: th, maxToughness: th };
  }
  const basic = /^(plains|island|swamp|mountain|forest)$/.exec(t);
  if (basic) return { ...filter, types: ["land"], subtype: basic[1]!.charAt(0).toUpperCase() + basic[1]!.slice(1) };
  const state = /^(attacking or blocking|attacking|blocking|tapped|untapped) /.exec(t);
  if (state) {
    filter.state = (state[1] === "attacking or blocking" ? "attackingOrBlocking" : state[1]) as PermanentFilter["state"];
    t = t.slice(state[0].length);
  }
  if (/^legendary [a-z]/.test(t)) {
    filter.legendary = true;
    t = t.slice("legendary ".length);
  }
  const words = t.replace(/,? or /g, ",").split(/,\s*/).map((w) => w.trim()).filter(Boolean);
  if (words.length === 0) return null;
  for (const raw of words) {
    // Pluriel des balayages (« creatures », « nonland permanents »).
    let w = raw.replace(/s$/, "");
    // « nonland permanent », « noncreature artifact », « permanent ».
    const parts = w.split(" ");
    if (parts.length > 2) return null;
    if (parts.length === 2) {
      const [mod, base] = parts as [string, string];
      // « artifact creature » : les deux types à la fois.
      if (CARD_TYPES.includes(mod) && CARD_TYPES.includes(base) && words.length === 1) {
        filter.types.push(mod);
        (filter.alsoTypes ??= []).push(base);
        continue;
      }
      // Natural Order : « green creature » (une couleur exigée).
      if (COLORS[mod] && CARD_TYPES.includes(base)) {
        (filter.colors ??= []).push(COLORS[mod]!);
        w = base;
      } else if (mod.startsWith("non") && COLORS[mod.slice(3)] && CARD_TYPES.includes(base)) {
        // Snuff Out : « nonblack creature » (une couleur exclue).
        (filter.notColors ??= []).push(COLORS[mod.slice(3)]!);
        w = base;
      } else {
        if (!mod.startsWith("non") || ![...CARD_TYPES, "legendary", "basic"].includes(mod.slice(3))) return null;
        filter.notTypes.push(mod.slice(3));
        w = base;
      }
    }
    if (w.startsWith("non") && CARD_TYPES.includes(w.slice(3))) {
      filter.notTypes.push(w.slice(3));
      continue;
    }
    if (w === "permanent") continue;
    // « target creature or Vehicle » (Nakia) : un sous-type d'artefact, lu dans la ligne de type comme un type.
    if (w === "vehicle") {
      filter.types.push(w);
      continue;
    }
    if (!CARD_TYPES.includes(w)) return null;
    filter.types.push(w);
  }
  return filter;
}

/** « creature », « artifact or land »… ; `null` si le texte n'est pas compris. */
export function parsePermanentFilterText(text: string): PermanentFilter | null {
  return parsePermanentFilter(text);
}

export function permanentLabel(f: PermanentFilter): string {
  const labels: Record<string, string> = {
    artifact: "artefact",
    battle: "bataille",
    creature: "créature",
    enchantment: "enchantement",
    land: "terrain",
    planeswalker: "planeswalker",
    legendary: "légendaire",
    vehicle: "Véhicule",
  };
  const colorNames: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
  let label = f.subtype ? (f.types.includes("creature") ? `créature ${f.subtype}` : f.subtype) : f.types.length > 0 ? f.types.map((t) => labels[t]).join(" ou ") : "permanent";
  if (f.alsoTypes?.length) label += ` ${f.alsoTypes.map((t) => labels[t]).join(" ")}`;
  if (f.colors?.length) label += ` ${f.colors.map((c) => colorNames[c] ?? c).join(" ou ")}`;
  if (f.anySubtype?.length) label += ` ${f.anySubtype.join(", ").replace(/, ([^,]+)$/, " ou $1")}`;
  if (f.legendary) label += " légendaire";
  if (f.notSubtype) label += ` non-${f.notSubtype}`;
  if (f.notTypes.length > 0) label += ` non-${f.notTypes.map((t) => labels[t]).join(", non-")}`;
  if (f.notColors?.length) label += ` non-${f.notColors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(", non-")}`;
  if (f.state) label += { attacking: " attaquant(e)", blocking: " bloqueur(se)", attackingOrBlocking: " attaquant(e) ou bloqueur(se)", tapped: " engagé(e)", untapped: " dégagé(e)" }[f.state];
  if (f.withKeyword) label += ` avec ${KEYWORD_HELP[f.withKeyword]?.name.toLowerCase() ?? f.withKeyword}`;
  if (f.controller === "you") label += " que tu contrôles";
  if (f.controller === "notYou") label += " d'un adversaire";
  if (f.maxTotalPT !== undefined) label += ` (force + endurance ≤ ${f.maxTotalPT})`;
  if (f.minManaValue !== undefined) label += ` de valeur de mana ${f.minManaValue} ou plus`;
  if (f.maxManaValue !== undefined) label += ` de valeur de mana ${f.maxManaValue} ou moins`;
  // Pendelhaven : « 1/1 creature ».
  if (f.minPower !== undefined && f.minPower === f.maxPower && f.minToughness !== undefined && f.minToughness === f.maxToughness) return `${label} ${f.minPower}/${f.minToughness}`;
  if (f.minPower !== undefined) label += ` de force ${f.minPower} ou plus`;
  if (f.maxPower !== undefined) label += ` de force ${f.maxPower} ou moins`;
  if (f.minToughness !== undefined) label += ` d'endurance ${f.minToughness} ou plus`;
  if (f.maxToughness !== undefined) label += ` d'endurance ${f.maxToughness} ou moins`;
  return label;
}

/** « target player », « target opponent ». */
function playerTarget(text: string): TargetSpec {
  return /opponent/i.test(text) ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true };
}

const neg = (a: Amount): Amount => (a === "X" ? "-X" : a === "event" ? "-event" : -(a as number));

/**
 * Phrases propres aux capacités déclenchées, qui parlent de l'événement
 * (« they lose 2 life », « you gain that much life »…). `null` si la phrase
 * n'en est pas une.
 */
function parseTriggerSentence(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Effect[] | null {
  const much = (text: string): Amount => (/that much/i.test(text) ? "event" : amount(text));
  const AMT = `(${NUM.slice(1, -1)}|that much)`;
  let m: RegExpExecArray | null;
  // Prolifération (701.27).
  if (/^proliferate$/i.test(s)) return [{ type: "proliferate" }];
  // Fynn : « that player gets two poison counters » (le joueur de l'événement) ; Pistus Strike : « its controller gets a poison counter ».
  if ((m = new RegExp(`^(that player|they|its controller|you) gets? ${NUM} poison counters?$`, "i").exec(s))) {
    const w = m[1]!.toLowerCase();
    const count = amount(m[2]!);
    if (typeof count !== "number") return null;
    if (w === "its controller") return lastTarget() >= 0 ? [{ type: "poison", who: { controllerOf: lastTarget() }, count }] : null;
    return [{ type: "poison", who: w === "you" ? "you" : "event", count }];
  }
  if ((m = new RegExp(`^target (player|opponent) gets ${NUM} poison counters?$`, "i").exec(s)) && typeof amount(m[2]!) === "number") {
    return [{ type: "poison", who: { target: target(playerTarget(`target ${m[1]!}`)) }, count: amount(m[2]!) as number }];
  }
  // Nature's Claim : « Its controller gains 4 life. » (le contrôleur de la cible au début de la résolution).
  if ((m = new RegExp(`^its controller (gains|loses) ${NUM} life$`, "i").exec(s)) && lastTarget() >= 0 && typeof amount(m[2]!) === "number") {
    const n = amount(m[2]!) as number;
    return [{ type: "life", who: { controllerOf: lastTarget() }, amount: m[1]!.toLowerCase() === "loses" ? -n : n }];
  }
  // Snakeskin Veil : « It gains hexproof until end of turn » (la cible précédente).
  if ((m = /^(?:it|that creature) (?:gets ([+-]\d+)\/([+-]\d+) and gains (.+?)|gains (.+?)|gets ([+-]\d+)\/([+-]\d+)) until end of turn$/i.exec(s)) && lastTarget() >= 0) {
    const keywords = keywordList(m[3] ?? m[4] ?? "");
    if (keywords.every((k) => KEYWORD_HELP[k])) {
      const pw = m[1] ?? m[5];
      const th = m[2] ?? m[6];
      return [{ type: "pumpTarget", target: lastTarget(), power: pw ? parseInt(pw, 10) : 0, toughness: th ? parseInt(th, 10) : 0, keywords }];
    }
  }
  if ((m = new RegExp(`^(?:they|that player) loses? ${AMT} life and draws? ${NUM} cards?$`, "i").exec(s))) {
    return [
      { type: "life", who: "event", amount: neg(much(m[1]!)) },
      { type: "draw", who: "event", count: amount(m[2]!) },
    ];
  }
  if ((m = new RegExp(`^(?:they|that player) loses? ${AMT} life$`, "i").exec(s))) {
    return [{ type: "life", who: "event", amount: neg(much(m[1]!)) }];
  }
  if ((m = new RegExp(`^that player draws ${NUM} (?:additional )?cards?$`, "i").exec(s))) {
    return [{ type: "draw", who: "event", count: amount(m[1]!) }];
  }
  // Serpent's Soul-Jar : « Whenever an Elf you control dies, exile it. »
  if (/^exile it$/i.test(s)) return [{ type: "exileEventCard" }];
  if ((m = /^exile an? (non[a-z]+(?:, non[a-z]+)*) card from your hand$/i.exec(s))) {
    return [{ type: "imprint", notTypes: m[1]!.split(/,\s*/).map((w) => w.slice(3).toLowerCase()) }];
  }
  if (/^put that card into your hand$/i.test(s)) return [{ type: "eventCardToHand" }];
  // Rancor : « return it to its owner's hand » (la carte de l'événement, là où l'événement l'a mise).
  if (/^return it to its owner's hand$/i.test(s)) return [{ type: "eventCardToHand" }];
  // Necropotence : « Whenever you discard a card, exile that card from your graveyard. »
  if (/^exile that card from your graveyard$/i.test(s)) return [{ type: "exileEventCard" }];
  // No Mercy : « Whenever a creature deals damage to you, destroy it. »
  if (/^destroy it$/i.test(s)) return [{ type: "destroyEvent" }];
  if (/^destroy that creature if it attacked this turn$/i.test(s)) return [{ type: "destroyEvent", ifAttacked: true }];
  if (/^sacrifice that permanent$/i.test(s)) return [{ type: "sacrificeEvent" }];
  // Mindcrank : « Whenever an opponent loses life, that player mills that many cards. »
  if (/^that player mills that many cards$/i.test(s)) return [{ type: "mill", who: "event", count: "event" }];
  // Coveted Jewel : « that player draws three cards and gains control of ~ ».
  if ((m = new RegExp(`^that player draws ${NUM} cards? and gains control of ~$`, "i").exec(s))) {
    return [
      { type: "draw", who: "event", count: amount(m[1]!) },
      { type: "gainControl", permanent: "self", player: "event" },
    ];
  }
  // Force of Vigor : « Destroy up to two target artifacts and/or enchantments. » (une cible par exemplaire, distinctes, 115.3).
  if ((m = /^destroy up to (one|two|three) target (.+?)s(?: and\/or (.+?)s)?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[3] ? `${m[2]!} or ${m[3]}` : m[2]!);
    const n = { one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
    if (filter) return Array.from({ length: n }, () => ({ type: "destroy" as const, target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true }) }));
  }
  // Bow of Nylea : « Put up to four target cards from your graveyard on the bottom of your library in any order. »
  if ((m = /^put up to (one|two|three|four|five) target (.+?) from your graveyard on the bottom of your library(?: in any order)?$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!.replace(/cards$/, "card")} from your graveyard`);
    const n = { one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]!.toLowerCase()]!;
    if (filter) {
      return Array.from({ length: n }, () => ({ type: "fromGraveyard" as const, target: target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, distinct: true }), to: "libraryBottom" as const }));
    }
  }
  // Boseiju : « That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. »
  if (/^that player may search their library for a land card with a basic land type, put it onto the battlefield$/i.test(s) && lastTarget() >= 0) {
    return [{ type: "search", types: ["plains", "island", "swamp", "mountain", "forest"], to: "battlefield", reveal: true, who: { controllerOf: lastTarget() } }];
  }
  // Regenesis : « Return up to two target permanent cards from your graveyard to your hand. »
  if ((m = /^return up to (one|two|three) target (.+?) cards? from your graveyard to your hand$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[2]!} card from your graveyard`);
    const n = { one: 1, two: 2, three: 3 }[m[1]!.toLowerCase()]!;
    if (filter) {
      return Array.from({ length: n }, () => ({ type: "fromGraveyard" as const, target: target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, distinct: true }), to: "hand" as const }));
    }
  }
  // Shuri's Fabricator : « … to the battlefield with a finality counter on it ».
  if ((m = /^(?:return|put) (.+? from (?:your|a) graveyard) (?:to|onto|on top of) (the battlefield|your hand|your library)(?: under your control)?( with a finality counter on it)?$/i.exec(s))) {
    const filter = parseGraveyardTarget(m[1]!);
    const to = /hand/i.test(m[2]!) ? "hand" : /library/i.test(m[2]!) ? "libraryTop" : "battlefield";
    if (filter && (!m[3] || to === "battlefield")) {
      return [{ type: "fromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }), to, ...(m[3] ? { finality: true } : {}) }];
    }
  }
  if ((m = /^(?:you )?draw that many cards$/i.exec(s))) return [{ type: "draw", who: "you", count: "event" }];
  if ((m = /^(?:you may )?attach (~|it|that equipment) to target ((?:legendary |nonlegendary )?creature .+)$/i.exec(s)) && lastTarget() < 0) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      const t = target({ label: permanentLabel(filter), permanent: filter });
      return [m[1]!.toLowerCase() === "that equipment" ? { type: "attachEventTo", target: t } : { type: "attach", target: t }];
    }
  }
  if (/^attach ~ to (?:it|that creature)$/i.test(s) && lastTarget() < 0) return [{ type: "attachEvent" }];
  // Seize the Day : « Untap target creature. »
  // Saryth : « Untap another target creature or land you control. » (pas la source).
  if ((m = /^untap (another )?target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) return [{ type: "untapTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { another: true } : {}) }) }];
  }
  // Dispatch : « Tap target creature. … exile that creature. » (la cible déjà choisie).
  if ((m = /^tap target (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "tap", target: target({ label: permanentLabel(filter), permanent: filter }) }];
  }
  if ((m = /^(destroy|exile) (?:it|that creature|that permanent)$/i.exec(s)) && lastTarget() >= 0) {
    return [{ type: m[1]!.toLowerCase() === "destroy" ? "destroy" : "exile", target: lastTarget() }];
  }
  // The Great Henge : « put a +1/+1 counter on it and draw a card » (la créature arrivée).
  if ((m = new RegExp(`^put ${NUM} ([+-]1/[+-]1|\\w+) counters? on (?:it|that creature)(?: and draw ${NUM} cards?)?$`, "i").exec(s)) && lastTarget() < 0) {
    const n = amount(m[1]!);
    if (typeof n === "number") {
      const draw = m[3] ? amount(m[3]) : null;
      return [{ type: "counterEvent", kind: counterKind(m[2]!), count: n }, ...(draw !== null ? [{ type: "draw" as const, who: "you" as const, count: draw }] : [])];
    }
  }
  if (/^(?:you )?draw an additional card$/i.test(s)) return [{ type: "draw", who: "you", count: 1 }];
  if (/^discard your hand$/i.test(s)) return [{ type: "discardHand", who: "you" }];
  if ((m = new RegExp(`^(?:then )?discard ${NUM} cards unless you discard an? (artifact|creature|land|enchantment|instant|sorcery) card$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "discardChoose", count: amount(m[1]!) as number, unlessType: m[2]!.toLowerCase() }];
  }
  if ((m = new RegExp(`^discard ${NUM} cards?$`, "i").exec(s)) && typeof amount(m[1]!) === "number") return [{ type: "discardChoose", count: amount(m[1]!) as number }];
  if (/^sacrifice ~$/i.test(s)) return [{ type: "sacrificeSelf" }];
  if ((m = /^monstrosity (\d+)$/i.exec(s))) return [{ type: "monstrosity", count: parseInt(m[1]!, 10) }];
  if (/^shuffle ~ and your graveyard into (?:their|its) owner's library$/i.test(s)) return [{ type: "shuffleSelfAndGraveyard" }];
  if (/^exile all graveyards$/i.test(s)) return [{ type: "exileGraveyards" }];
  // Ultimate Nullification : « Exile all creatures and graveyards. » ; le sort va ensuite au fond de la bibliothèque.
  if (/^exile all creatures and graveyards$/i.test(s)) return [{ type: "exileAll", filter: { types: ["creature"], notTypes: [] } }, { type: "exileGraveyards" }];
  if (/^put ~ on the bottom of its owner's library$/i.test(s)) return [{ type: "selfToLibraryBottom" }];
  // Alicia Masters : « each player gains control of all creatures they own ».
  if (/^each player gains control of all creatures they own$/i.test(s)) return [{ type: "returnControlAll" }];
  if (/^exile target (player|opponent)'s graveyard$/i.test(s)) return [{ type: "exileGraveyard", who: { target: target(playerTarget(s.split(" ")[2]!)) } }];
  // Jeska's Will : « Exile the top three cards of your library. You may play them this turn. »
  if ((m = new RegExp(`^exile the top ${NUM} cards? of your library$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "exileTop", who: "you", count: amount(m[1]!) }];
  }
  if (/^you may play (?:them|the exiled cards?|that card) this turn$/i.test(s)) return [{ type: "playExiledThisTurn" }];
  if ((m = new RegExp(`^exile the top ${NUM} cards? of (target opponent|target player)'s library$`, "i").exec(s))) {
    return [{ type: "exileTop", who: { target: target(playerTarget(m[2]!)) }, count: amount(m[1]!) }];
  }
  // Cosima (Omenkeel) : le joueur exile « that many » cartes ; le contrôleur peut jouer les terrains parmi elles tant qu'elles restent exilées.
  if (/^that player exiles that many cards from the top of their library$/i.test(s)) return [{ type: "exileTop", who: "event", count: "event" }];
  if (/^you may play lands from among those cards for as long as they remain exiled$/i.test(s)) return [{ type: "playExiledFree", lands: true, landsOnly: true }];
  if ((m = /^you may (play lands and cast spells|cast spells) from among (?:the )?cards exiled this way without paying their mana costs?$/i.exec(s))) {
    return [{ type: "playExiledFree", lands: /lands/i.test(m[1]!) }];
  }
  // Necropotence : « Exile the top card of your library face down. Put that card into your hand at the beginning of your next end step. »
  if (/^exile the top card of your library face down$/i.test(s)) return [{ type: "exileTop", who: "you", count: 1, faceDown: true }];
  if (/^put that card into your hand at the beginning of your next end step$/i.test(s)) return [{ type: "delayedToHand" }];
  if (/^each opponent mills cards equal to the number of cards in their hand$/i.test(s)) return [{ type: "mill", who: "opponents", count: "theirHand" }];
  // « Mill three cards. » : c'est vous qui meulez.
  if ((m = new RegExp(`^mill ${NUM} cards?$`, "i").exec(s))) return [{ type: "mill", who: "you", count: amount(m[1]!) }];
  if ((m = new RegExp(`^(target player|each opponent|you) mills? ${NUM} cards?$`, "i").exec(s))) {
    const w = m[1]!.toLowerCase();
    const who: Who = w === "you" ? "you" : w === "each opponent" ? "opponents" : { target: target({ label: "joueur", player: true }) };
    return [{ type: "mill", who, count: amount(m[2]!) }];
  }
  if ((m = new RegExp(`^untap up to ${NUM} lands$`, "i").exec(s))) {
    const n = amount(m[1]!);
    if (typeof n === "number") return [{ type: "untapLands", count: n }];
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to each other creature you control$`, "i").exec(s))) {
    return [{ type: "damageEach", who: "yourOtherCreatures", amount: amount(m[1]!) }];
  }
  if ((m = /^return (?:it|that card) to the battlefield( tapped)? under (your|its owner's) control(?: with an? (\+1\/\+1|-1\/-1) counter on it)?$/i.exec(s))) {
    return [{ type: "returnEventCard", tapped: !!m[1], owner: /owner/i.test(m[2]!), ...(m[3] ? { counters: { kind: m[3], count: 1 } } : {}) }];
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to that player$`, "i").exec(s))) {
    return [{ type: "damage", target: "event", amount: amount(m[1]!) }];
  }
  if ((m = new RegExp(`^you gain ${AMT} life$`, "i").exec(s))) {
    return [{ type: "life", who: "you", amount: much(m[1]!) }];
  }
  if ((m = new RegExp(`^(target player|target opponent|each opponent) loses ${AMT} life(?: and you gain ${AMT} life)?$`, "i").exec(s))) {
    const who: Who = /each/i.test(m[1]!) ? "opponents" : { target: target(playerTarget(m[1]!)) };
    const effects: Effect[] = [{ type: "life", who, amount: neg(much(m[2]!)) }];
    if (m[3]) effects.push({ type: "life", who: "you", amount: much(m[3]) });
    return effects;
  }
  if (/^you gain life equal to the damage dealt this way$/i.test(s)) return [{ type: "life", who: "you", amount: "dealt" }];
  if (/^you gain life equal to the life lost this way$/i.test(s)) return [{ type: "life", who: "you", amount: "lost" }];
  // Transcendence : « you gain 2 life for each 1 life you lost » (après « Whenever you lose life »).
  if ((m = /^you gain (\d+|two|three) life for each 1 life you lost$/i.exec(s))) {
    return [{ type: "life", who: "you", amount: { q: { eventAmount: true }, times: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) } }];
  }
  if (/^each opponent loses life equal to the life they lost this turn$/i.test(s)) return [{ type: "life", who: "opponents", amount: "-lostThisTurn" }];
  if (/^each opponent loses X life, where X is your devotion to black$/i.test(s)) return [{ type: "life", who: "opponents", amount: "-devotion" }];
  if (/^you lose life equal to that (?:permanent|card)'s mana value$/i.test(s) && lastTarget() >= 0) return [{ type: "loseLifeManaValue", target: lastTarget() }];
  if (/^target player draws cards equal to half the number of cards in their library and loses half their life$/i.test(s)) {
    return [{ type: "halfLibraryHalfLife", who: { target: target({ label: "joueur", player: true }) } }];
  }
  if (/^you gain X life and draw X cards, where X is the number of permanents you own that your opponents control$/i.test(s)) {
    return [
      { type: "life", who: "you", amount: "given" },
      { type: "draw", who: "you", count: "given" },
    ];
  }
  // City of Brass : « it deals 1 damage to you » (« it » : la source de la capacité).
  if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to you$`, "i").exec(s))) return [{ type: "damage", target: "you", amount: amount(m[1]!) }];
  if ((m = /^(target opponent|target player other than ~'s owner|target player|an opponent) gains control of (~|it|target (.+?)|any number of target .+?)(?: and puts an? (\w+) counter on it)?$/i.exec(s))) {
    const who = m[1]!.toLowerCase();
    const player =
      who === "an opponent"
        ? target({ label: "adversaire", player: true, opponent: true, choice: true })
        : /other than/.test(who)
          ? target({ label: "joueur autre que le propriétaire", player: true, notOwner: true })
          : target(playerTarget(who));
    if (!m[3] && !/^any number/i.test(m[2]!)) {
      const counter: Effect[] = m[4] ? [{ type: "counterSelf", kind: counterKind(m[4]), count: 1 }] : [];
      return [{ type: "gainControl", permanent: "self", player }, ...counter];
    }
    if (m[4]) return null;
    // Coveted Falcon : « target opponent gains control of any number of target permanents you control ».
    const many = /^any number of target (.+)$/i.exec(m[2]!);
    const filter = parsePermanentFilter(many ? many[1]! : m[3]!);
    if (!filter) return null;
    if (many) return [{ type: "gainControl", permanent: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }), player, fromIndex: true }];
    return [{ type: "gainControl", permanent: target({ label: permanentLabel(filter), permanent: filter }), player }];
  }
  if ((m = /^exchange control of two target (.+?)( controlled by different players| that share a permanent type)?$/i.exec(s))) {
    const f = parsePermanentFilter(m[1]!);
    if (!f) return null;
    const relation: ExchangeRelation | undefined = !m[2] ? undefined : /different/i.test(m[2]) ? "differentPlayers" : "sharePermanentType";
    const a = target({ label: permanentLabel(f), permanent: f });
    const b = target({ label: permanentLabel(f), permanent: f });
    return [{ type: "exchangeControl", a, b, ...(relation ? { relation } : {}) }];
  }
  if ((m = /^exchange control of target (.+?) and target (.+?)( that shares a card type with it| with equal or lesser mana value)?$/i.exec(s))) {
    const fa = parsePermanentFilter(m[1]!);
    const fb = parsePermanentFilter(m[2]!);
    if (!fa || !fb) return null;
    const relation: ExchangeRelation | undefined = !m[3] ? undefined : /card type/i.test(m[3]) ? "shareCardType" : "lesserManaValue";
    const a = target({ label: permanentLabel(fa), permanent: fa });
    const b = target({ label: permanentLabel(fb), permanent: fb });
    return [{ type: "exchangeControl", a, b, ...(relation ? { relation } : {}) }];
  }
  if ((m = new RegExp(`^if you control neither creature, draw ${NUM} cards?$`, "i").exec(s))) {
    const b = lastTarget();
    if (b < 1) return null;
    return [{ type: "drawIfNeither", a: b - 1, b, count: amount(m[1]!) as number }];
  }
  if ((m = /^if you have (\d+) or more life, you win the game$/i.exec(s))) return [{ type: "winIf", life: parseInt(m[1]!, 10) }];
  if ((m = new RegExp(`^if you have exactly (${NUM.slice(1, -1)}|thirteen) cards in your hand, you win the game$`, "i").exec(s))) {
    const n = m[1]!.toLowerCase() === "thirteen" ? 13 : (amount(m[1]!) as number);
    return [{ type: "winIf", handExactly: n }];
  }
  if (/^you lose the game$/i.test(s)) return [{ type: "loseGame" }];
  const lose = /^(?:then )?if there are (\w+) or more (artifact|creature|land|instant|sorcery|enchantment) cards in your graveyard, target (opponent|player) loses the game$/i.exec(s);
  const loseN = lose ? (lose[1]!.toLowerCase() === "fifteen" ? 15 : NUMBER_WORDS[lose[1]!.toLowerCase()]) : undefined;
  if (lose && loseN) {
    const t = target(playerTarget(`target ${lose[3]!.toLowerCase()}`));
    return [{ type: "targetLoses", target: t, ifGraveyard: { types: [lose[2]!.toLowerCase()], atLeast: loseN } }];
  }
  if ((m = new RegExp(`^each opponent creates ${NUM} (tapped )?(.+)$`, "i").exec(s))) {
    const token = parseToken(m[3]!);
    if (token) return [{ type: "token", count: amount(m[1]!), token, tapped: !!m[2], forOpponents: true }];
  }
  if (/^you gain 1 life for each card in your hand$/i.test(s)) return [{ type: "life", who: "you", amount: "hand" }];
  if ((m = new RegExp(`^(each opponent|each player) draws ${NUM} cards?$`, "i").exec(s))) {
    return [{ type: "draw", who: /opponent/i.test(m[1]!) ? "opponents" : "all", count: amount(m[2]!) }];
  }
  if ((m = new RegExp(`^its controller draws ${NUM} cards?$`, "i").exec(s)) && lastTarget() >= 0) {
    return [{ type: "draw", who: { controllerOf: lastTarget() }, count: amount(m[1]!) }];
  }
  if ((m = /^you get an emblem with "(.+?)\.?"$/i.exec(s))) return [{ type: "emblem", text: m[1]!.endsWith(".") ? m[1]! : `${m[1]!}.` }];
  // Reality Shift : manifester le dessus de sa bibliothèque.
  if ((m = /^(its controller|you) manifests? the top card of (?:their|your) library$/i.exec(s))) {
    if (/^its controller$/i.test(m[1]!)) return lastTarget() >= 0 ? [{ type: "manifest", who: { controllerOf: lastTarget() } }] : null;
    return [{ type: "manifest", who: "you" }];
  }
  if (/^return ~ from your graveyard to your hand$/i.test(s)) return [{ type: "returnSelf" }];
  if (/^remove a time counter from ~$/i.test(s)) return [{ type: "suspendTick" }];
  if (/^cast ~ without paying its mana cost$/i.test(s)) return [{ type: "suspendCast" }];
  if ((m = /^return ~ from your graveyard to the battlefield( face up or face down)?$/i.exec(s))) return [{ type: "returnSelfToBattlefield", faceChoice: !!m[1] }];
  if ((m = /^~ gets ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "pumpSelf", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }];
  }
  // Obligations de blocage (509.1c) : « ~ must be blocked this turn if able », « All creatures able to block ~ this turn do so ».
  if ((m = /^(?:~|it|this creature) must be blocked (?:this turn |this combat )?if able$/i.exec(s))) return [{ type: "pumpSelf", power: 0, toughness: 0, keywords: [MUST_BE_BLOCKED] }];
  if ((m = /^all creatures able to block (?:~|it|this creature)(?: this turn)? do so$/i.exec(s))) return [{ type: "pumpSelf", power: 0, toughness: 0, keywords: [ALL_MUST_BLOCK] }];
  // « ~ can't be blocked this turn », « ~ gets +1/+0 and can't be blocked this turn ».
  if ((m = /^~ (?:gets ([+-]\d+)\/([+-]\d+) and )?can't be blocked this turn$/i.exec(s))) {
    return [{ type: "pumpSelf", power: m[1] ? parseInt(m[1], 10) : 0, toughness: m[2] ? parseInt(m[2], 10) : 0, keywords: [CANT_BE_BLOCKED] }];
  }
  // « ~ gains double strike and trample until end of turn » (Okoye), « that creature gets +1/+1 and gains trample until end of turn » (M'Baku).
  // « That creature gains haste » seul reste aux effets qui le complètent (Incandescent Soulstoke).
  if ((m = /^(~|it|that creature) (?:gets ([+-]\d+)\/([+-]\d+) and gains (.+?)|gains (.+?)) until end of turn$/i.exec(s)) && (m[1] === "~" || (lastTarget() < 0 && m[2] !== undefined))) {
    const keywords = keywordList(m[4] ?? m[5] ?? "");
    if (keywords.length > 0 && keywords.every((k) => KEYWORD_HELP[k])) {
      return [{ type: m[1] === "~" ? "pumpSelf" : "pumpEvent", power: m[2] ? parseInt(m[2], 10) : 0, toughness: m[3] ? parseInt(m[3], 10) : 0, keywords }];
    }
  }
  // Cultivator of Blades : « Have other attacking creatures get +X/+X until end of turn, where X is ~'s power. »
  if (/^have other attacking creatures get \+X\/\+X until end of turn, where X is ~'s power$/i.test(s)) {
    return [{ type: "grantAll", filter: { types: ["creature"], notTypes: [], state: "attacking" }, keywords: [], power: "X", toughness: "X", others: true, xFrom: { q: { stat: "power", of: "self" } } }];
  }
  // Namor : « other creatures you control attacking that player get +2/+0 until end of turn » (mêmes défenseurs que la source).
  if ((m = /^other creatures you control attacking that player get ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    return [{ type: "grantAll", filter: { types: ["creature"], notTypes: [], state: "attacking", controller: "you" }, keywords: [], power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), others: true, sameDefender: true }];
  }
  // Eyeblight Massacre : « Non-Elf creatures get -2/-2 until end of turn. » (toutes les créatures du type, quel que soit leur contrôleur).
  if ((m = /^(Creatures|Non-[A-Z][a-z]+ creatures) get ([+-]\d+)\/([+-]\d+) until end of turn$/.exec(s))) {
    const filter = parsePermanentFilter(m[1]!.toLowerCase() === "creatures" ? "creature" : m[1]!);
    if (filter) return [{ type: "grantAll", filter, keywords: [], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) }];
  }
  // « Creatures you control gain lifelink until end of turn », « Permanents you control gain hexproof and indestructible… »,
  // « Legendary creatures you control get +1/+0 and gain indestructible… ».
  // Triumph of the Hordes : « Until end of turn, creatures you control get +1/+1 and gain trample and infect. » (même sens, durée en tête).
  // Finale of Devastation : « creatures you control get +X/+X and gain haste until end of turn » (X du sort).
  const leading = /^until end of turn, ((?:other )?.+? you control (?:get|gain) .+)$/i.exec(s);
  const grantText = leading && !/ until /i.test(leading[1]!) ? `${leading[1]!} until end of turn` : s;
  if ((m = /^(other )?(.+?) you control (?:get ([+-](?:\d+|X))\/([+-](?:\d+|X))(?: and gain (.+?))?|gain (.+?)) until (end of turn|your next turn)$/i.exec(grantText)) && !/\btarget\b/i.test(m[2]!)) {
    const filter = parsePermanentFilter(`${m[2]!} you control`);
    const keywords = keywordList(m[5] ?? m[6] ?? "");
    const pt = (v: string): number | "X" | "-X" => (/x$/i.test(v) ? (v.startsWith("-") ? "-X" : "X") : parseInt(v, 10));
    if (filter && keywords.every((k) => KEYWORD_HELP[k]) && (!m[3] || filter.types.includes("creature"))) {
      return [
        {
          type: "grantAll",
          filter,
          keywords,
          ...(m[3] ? { power: pt(m[3]), toughness: pt(m[4]!) } : {}),
          ...(m[1] ? { others: true } : {}),
          ...(/next turn/i.test(m[7]!) ? { untilNextTurn: true } : {}),
        },
      ];
    }
  }
  // Selvala : approximation, les X mana sont tous de la couleur choisie.
  if (/^add x mana in any combination of colors, where x is the greatest power among creatures you control$/i.test(s)) {
    return [{ type: "manaAny", count: "greatestPower" }];
  }
  if ((m = /^add (one|two|three) mana of any (?:one )?color$/i.exec(s))) {
    return [{ type: "manaAny", count: amount(m[1]!) as number }];
  }
  // Tergrid's Shadow, Ruthless Winnower ; Tribute to the Wild : « Each opponent sacrifices an artifact or enchantment of their choice. »
  if ((m = new RegExp(`^(each player|each opponent|that player) sacrifices ${NUM} (.+?)(?: of their choice)?$`, "i").exec(s))) {
    const filter = parsePermanentFilter(m[3]!.replace(/^creatures$/i, "creature"));
    const count = amount(m[2]!);
    const who: Who = /^each opponent/i.test(m[1]!) ? "opponents" : /^each/i.test(m[1]!) ? "all" : "event";
    if (filter && typeof count === "number") return [{ type: "sacrificeMany", who, count, filter: { ...filter, controller: "you" } }];
  }
  if (/^regenerate ~$/i.test(s)) return [{ type: "regenerate" }];
  if ((m = /^sacrifice (?:a|an) (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "sacrifice", filter: { ...filter, controller: "you" } }];
  }
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1|\\w+) counters? on ~$`, "i").exec(s))) {
    return [{ type: "counterSelf", kind: counterKind(m[2]!), count: amount(m[1]!) as number }];
  }
  if ((m = /^if ~ was bargained, you may cast the exiled card without paying its mana cost if that spell's mana value is (\w+) or less$/i.exec(s)) && (/^\d+$/.test(m[1]!) || NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined)) {
    return [{ type: "castExiledFree", maxMv: /^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : NUMBER_WORDS[m[1]!.toLowerCase()]! }];
  }
  if (/^put the exiled card into your hand if it wasn't cast this way$/i.test(s)) return [{ type: "exiledToHandUnlessCast" }];
  if (/^the other chosen player also loses that much life$/i.test(s)) return [{ type: "otherChosenLoses" }];
  if ((m = /^(?:then )?amass (\w+?)s? (\d+)$/i.exec(s))) {
    return [{ type: "amass", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), count: parseInt(m[2]!, 10) }];
  }
  if ((m = /^~ deals damage to you equal to the number of (\w+) counters on it$/i.exec(s))) {
    return [{ type: "selfCounterDamage", kind: counterKind(m[1]!) }];
  }
  if ((m = /^it gets \+(\d+)\/\+(\d+) until end of turn$/i.exec(s))) {
    return [{ type: "pumpEvent", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }];
  }
  if ((m = /^sacrifice another (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return [{ type: "sacrifice", filter: { ...filter, controller: "you" }, another: true }];
  }
  if (/^tap ~$/i.test(s)) return [{ type: "tapSelf" }];
  // Monarque (règle 724).
  if (/^you become the monarch$/i.test(s)) return [{ type: "monarch", who: "you" }];
  if ((m = /^(target opponent|target player) becomes the monarch$/i.exec(s))) return [{ type: "monarch", who: { target: target(playerTarget(m[1]!)) } }];
  if (/^untap ~$/i.test(s)) return [{ type: "untapSelf" }];
  if (/^untap (?:enchanted|equipped) (?:creature|permanent)$/i.test(s)) return [{ type: "untapAttached" }];
  if ((m = /^(target opponent|target player) creates a token that's a copy of (?:it|~)$/i.exec(s))) {
    return [{ type: "copyToken", player: target(playerTarget(m[1]!)) }];
  }
  if (/^that player gets an additional upkeep step after this step$/i.test(s)) return [{ type: "extraUpkeep" }];
  // Tours supplémentaires (500.7) : « Take an extra turn after this one », « Target player takes an extra turn after this one ».
  if ((m = /^(?:(you) take|(target player|target opponent|that player|each player) takes?|take) an extra turn after this one$/i.exec(s))) {
    const who = m[2] ? (/^target/i.test(m[2]) ? { target: target(playerTarget(m[2])) } : m[2].toLowerCase() === "each player" ? "all" : "event") : "you";
    return [{ type: "extraTurn", who: who as Who }];
  }
  // Phases supplémentaires (500.8) : « After this main phase, there is an additional combat phase followed by an additional main phase ».
  if ((m = /^after this (main phase|combat phase|phase), there is an additional (combat|main) phase(?: followed by an additional (main|combat) phase)?$/i.exec(s))) {
    const during = m[1]!.startsWith("main") ? "main" : m[1]!.startsWith("combat") ? "combat" : "any";
    return [{ type: "extraPhases", phases: [m[2]!.toLowerCase() as "combat" | "main", ...(m[3] ? [m[3].toLowerCase() as "combat" | "main"] : [])], during }];
  }
  // Bronze Bombshell : « that player sacrifices it. »
  if (/^that player sacrifices (?:it|~)$/i.test(s)) return [{ type: "sacrificeSelf" }];
  return null;
}

/**
 * « the number of creatures you control », « creature on the battlefield »… :
 * un décompte de permanents (ceux du lanceur, ou de tous les joueurs).
 */
function countOf(text: string): Amount | null {
  const t = text.trim();
  if (/^cards? in your hand$/i.test(t)) return "hand";
  // The One Ring : « for each burden counter on ~ » (marqueurs de la source).
  let mc: RegExpExecArray | null;
  if ((mc = /^(\+1\/\+1|-1\/-1|\w+) counters? on (?:it|~)$/i.exec(t))) return { q: { counters: counterKind(mc[1]!) } };
  const onBattlefield = /^(.+?) on the battlefield$/i.exec(t);
  const filter = parsePermanentFilter(onBattlefield ? onBattlefield[1]! : t);
  if (!filter) return null;
  // Sans « you control » ni « on the battlefield », le moteur compte les permanents du lanceur (comme avant).
  return { perPermanent: filter, ...(onBattlefield && !filter.controller ? { all: true } : {}) };
}

/**
 * Ce qui suit « equal to » : « its power » (la dernière cible), « ~'s power »
 * (la source), « the greatest toughness among creatures you control »,
 * « the number of … ». `null` si non compris.
 */
function quantityOf(text: string, lastTarget: number): Amount | null {
  const t = text.trim();
  let m: RegExpExecArray | null;
  if ((m = /^(its|that creature's|~'s|her|his) (power|toughness)$/i.exec(t))) {
    const stat = m[2]!.toLowerCase() as "power" | "toughness";
    if (/^(~'s|her|his)$/i.test(m[1]!)) return { q: { stat, of: "self" } };
    // Sans cible : la créature de l'événement (Wolverine Riders : « gain life equal to its toughness »).
    if (/^its$/i.test(m[1]!) && lastTarget < 0) return { q: { stat, of: "event" } };
    return lastTarget >= 0 ? { q: { stat, of: lastTarget } } : null;
  }
  if (/^the greatest number of creatures you control that have a creature type in common$/i.test(t)) return { q: { commonType: true } };
  if (/^cards? you've drawn this turn$/i.test(t) || /^the number of cards you've drawn this turn$/i.test(t)) return { q: { drawnThisTurn: true } };
  if (/^the number of colors that spell is$/i.test(t)) return { q: { eventSpell: "colors" } };
  if (/^that spell's mana value$/i.test(t)) return { q: { eventSpell: "manaValue" } };
  if (/^the number of colors among permanents you control and spells you've cast this turn$/i.test(t)) return { q: { colorsAmong: "permanentsAndSpells" } };
  // Flame On! : « the number of noncreature, nonland cards in your graveyard ».
  if ((m = /^the number of ((?:non)?[a-z]+(?:, (?:non)?[a-z]+)*)? ?cards? in your graveyard$/i.exec(t))) {
    const types: string[] = [];
    const notTypes: string[] = [];
    for (const w of (m[1] ?? "").toLowerCase().split(/,\s*/).filter(Boolean)) {
      const base = w.replace(/^non/, "");
      if (![...CARD_TYPES, "instant", "sorcery"].includes(base)) return null;
      (w.startsWith("non") ? notTypes : types).push(base);
    }
    return { q: { graveyard: { types, notTypes } } };
  }
  if (/^your devotion to that color$/i.test(t)) return { q: { devotionToChosen: true } };
  if ((m = /^the sacrificed creature's (power|toughness)$/i.exec(t))) return { q: { sacrificed: m[1]!.toLowerCase() as "power" | "toughness" } };
  // Eldritch Evolution : « 2 plus the sacrificed creature's mana value ».
  if ((m = /^(\w+) plus the sacrificed creature's mana value$/i.exec(t)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
    return { q: { sacrificed: "manaValue" }, plus: amount(m[1]!) as number };
  }
  if ((m = /^the greatest (power|toughness) among (.+)$/i.exec(t))) {
    const filter = parsePermanentFilter(m[2]!.replace(/ on the battlefield$/i, ""));
    return filter ? { q: { greatest: m[1]!.toLowerCase() as "power" | "toughness", filter } } : null;
  }
  if ((m = /^the number of (\+1\/\+1|-1\/-1|\w+) counters on (?:it|~)$/i.exec(t))) return { q: { counters: counterKind(m[1]!) } };
  // Surgehacker Mech : « twice the number of Vehicles you control ».
  if ((m = /^twice the number of (.+)$/i.exec(t))) {
    const q = countOf(m[1]!);
    return q && typeof q === "object" && "perPermanent" in q ? { ...q, times: (q.times ?? 1) * 2 } : null;
  }
  if ((m = /^the number of (.+)$/i.exec(t))) return countOf(m[1]!);
  return null;
}

const negate = (a: Amount): Amount | null => (typeof a === "object" ? { ...a, negative: !a.negative } : a === "hand" ? "-hand" : neg(a));

/**
 * Quantités variables : « equal to … », « that many », « for each … »
 * (pioche, points de vie, jetons, blessures). `null` si la phrase n'en est pas une.
 */
function parseVariableSentence(s: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Effect[] | null {
  let m: RegExpExecArray | null;
  // Crystal : « ~ deals X damage to each opponent, where X is the number of colors that spell is » = « ~ deals damage to each opponent equal to … ».
  if ((m = /^~ deals X damage to (.+?), where X is (.+)$/i.exec(s))) return parseVariableSentence(`~ deals damage to ${m[1]!} equal to ${m[2]!}`, target, lastTarget);
  // Flame On! : « Put X +1/+1 counters on target creature, where X is the number of … cards in your graveyard ».
  if ((m = /^put X (\+1\/\+1|-1\/-1) counters on target (.+?), where X is (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    const q = quantityOf(m[3]!, lastTarget());
    if (!filter || !q) return null;
    return [{ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter }), kind: m[1]!, count: 0, x: q }];
  }
  // Nova Flame : « It deals damage equal to its power to each other creature. » (la créature ciblée par les marqueurs).
  if (/^it deals damage equal to its power to each other creature$/i.test(s) && lastTarget() >= 0) return [{ type: "biteAll", source: lastTarget() }];
  // First Family : « You draw X cards and gain X life, where X is … ».
  if ((m = /^you draw X cards and gain X life, where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, lastTarget());
    return q ? [{ type: "draw", who: "you", count: q }, { type: "life", who: "you", amount: q }] : null;
  }
  const NAMED = "(Treasure|Food|Clue|Blood|Vibranium)";
  const named = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  // Points de vie : « Its controller gains life equal to its power. », « You gain life equal to the greatest power among… »
  if ((m = /^(its controller|you|target player|target opponent|each opponent|each player) (gains?|loses?) life equal to (.+)$/i.exec(s))) {
    const w = m[1]!.toLowerCase();
    if (w === "its controller" && lastTarget() < 0) return null;
    const q = quantityOf(m[3]!, lastTarget());
    const amt = q && (/lose/i.test(m[2]!) ? negate(q) : q);
    if (!amt) return null;
    const who: Who =
      w === "you" ? "you" : w === "its controller" ? { controllerOf: lastTarget() } : w === "each opponent" ? "opponents" : w === "each player" ? "all" : { target: target(playerTarget(w)) };
    return [{ type: "life", who, amount: amt }];
  }
  // Mana variable : « Add {G} for each Elf you control » (Elvish Archdruid), « Add an amount of {G} equal to ~'s power » (Marwyn),
  // « Add X mana of any one color, where X is the number of Elves on the battlefield » (Wirewood Channeler).
  // Jeska's Will : « Add {R} for each card in target opponent's hand. »
  if ((m = /^add \{([WUBRGC])\} for each card in (target opponent|target player)'s hand$/i.exec(s))) {
    return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: { q: { handOf: target(playerTarget(m[2]!)) } } }];
  }
  // Immortus : « Add {U} for each card you've drawn this turn. »
  if ((m = /^add \{([WUBRGC])\} for each card you've drawn this turn$/i.exec(s))) {
    return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: { q: { drawnThisTurn: true } } }];
  }
  // Baxter Building, Cosmic Crucible : « Add four mana in any combination of colors. »
  if ((m = new RegExp(`^add ${NUM} mana in any combination of colors$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    return [{ type: "manaCombo", count: amount(m[1]!), allowed: ["W", "U", "B", "R", "G"] }];
  }
  // Vivi Ornitier : « Add X mana in any combination of {U} and/or {R}, where X is ~'s power. »
  if ((m = /^add X mana in any combination of ((?:\{[WUBRG]\}(?:,? and\/or |, | and\/or )?)+), where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, -1);
    const allowed = [...m[1]!.matchAll(/\{([WUBRG])\}/gi)].map((x) => x[1]!.toUpperCase());
    if (q && allowed.length > 0) return [{ type: "manaCombo", count: q, allowed }];
  }
  if ((m = /^add \{([WUBRGC])\} for each (.+)$/i.exec(s))) {
    const q = countOf(m[2]!);
    return q ? [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: q }] : null;
  }
  if ((m = /^add an amount of \{([WUBRGC])\} equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, -1);
    return q ? [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: q }] : null;
  }
  if ((m = /^add X mana of any one color, where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, -1);
    return q ? [{ type: "manaPer", mana: "any", amount: q }] : null;
  }
  // « Each opponent loses X life, where X is the greatest number of creatures you control that have a creature type in common. »
  if ((m = /^(you|each opponent|each player|target player|target opponent) (gains?|loses?) X life, where X is (.+)$/i.exec(s))) {
    const q = quantityOf(m[3]!, lastTarget());
    const amt = q && (/lose/i.test(m[2]!) ? negate(q) : q);
    if (!amt) return null;
    const w = m[1]!.toLowerCase();
    const who: Who = w === "you" ? "you" : w === "each opponent" ? "opponents" : w === "each player" ? "all" : { target: target(playerTarget(w)) };
    return [{ type: "life", who, amount: amt }];
  }
  // Voice of Many : « Draw a card for each opponent who controls fewer creatures than you. »
  if (/^draw a card for each opponent who controls fewer creatures than you$/i.test(s)) {
    return [{ type: "draw", who: "you", count: { q: { opponentsFewerCreatures: true } } }];
  }
  // Pioche : « Draw cards equal to the greatest toughness among creatures you control. »
  if ((m = /^(?:(you|target player) )?draws? cards equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[2]!, lastTarget());
    if (!q) return null;
    const who: Who = /target/i.test(m[1] ?? "") ? { target: target({ label: "joueur", player: true }) } : "you";
    return [{ type: "draw", who, count: q }];
  }
  // « Draw a card for each creature you control. »
  if ((m = /^(?:(you|target player) )?draws? a card for each (.+)$/i.exec(s))) {
    const q = countOf(m[2]!);
    if (!q) return null;
    const who: Who = /target/i.test(m[1] ?? "") ? { target: target({ label: "joueur", player: true }) } : "you";
    return [{ type: "draw", who, count: q }];
  }
  // « You gain 2 life for each creature you control. », « Each opponent loses 1 life for each … »
  if ((m = new RegExp(`^(you|target player|target opponent|each opponent) (gains?|loses?) ${NUM} life for each (.+)$`, "i").exec(s))) {
    const n = amount(m[3]!);
    const q = countOf(m[4]!);
    if (typeof n !== "number" || !q || typeof q !== "object") return null;
    const w = m[1]!.toLowerCase();
    const who: Who = w === "you" ? "you" : w === "each opponent" ? "opponents" : { target: target(playerTarget(w)) };
    return [{ type: "life", who, amount: { ...q, times: n, ...(/lose/i.test(m[2]!) ? { negative: true } : {}) } }];
  }
  // Jetons : « create that many Treasure tokens », « create a number of 1/1 red Goblin creature tokens equal to ~'s power ».
  if ((m = new RegExp(`^(?:you )?create that many (tapped )?${NAMED} tokens$`, "i").exec(s))) {
    return [{ type: "namedToken", name: named(m[2]!), count: "event", tapped: !!m[1] }];
  }
  if ((m = /^(?:you )?create that many (tapped )?(.+ tokens)$/i.exec(s)) && parseToken(m[2]!)) {
    return [{ type: "token", count: "event", token: parseToken(m[2]!)!, tapped: !!m[1] }];
  }
  if ((m = /^(?:you )?create a number of (tapped )?(.+? tokens) equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[3]!, lastTarget());
    if (!q) return null;
    const nm = new RegExp(`^${NAMED} tokens$`, "i").exec(m[2]!);
    if (nm) return [{ type: "namedToken", name: named(nm[1]!), count: q, tapped: !!m[1] }];
    const token = parseToken(m[2]!);
    return token ? [{ type: "token", count: q, token, tapped: !!m[1] }] : null;
  }
  if ((m = new RegExp(`^(?:you )?create (?:a|an|one) (tapped )?${NAMED} token for each (.+)$`, "i").exec(s))) {
    const q = countOf(m[3]!);
    return q ? [{ type: "namedToken", name: named(m[2]!), count: q, tapped: !!m[1] }] : null;
  }
  // Blessures : « ~ deals damage equal to its power to target creature », « ~ deals 2 damage to each opponent for each … »
  // Human Torch : « ~ deals that much damage to each other opponent » (« each other opponent » : sauf le joueur de l'événement).
  if (/^~ deals that much damage to each other opponent$/i.test(s)) return [{ type: "damageEach", who: "otherOpponents", amount: "event" }];
  if ((m = /^~ deals damage equal to (.+?) to (.+)$/i.exec(s)) || (m = /^~ deals damage to (.+?) equal to (.+)$/i.exec(s))) {
    const [qText, who] = /^~ deals damage equal to/i.test(s) ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    // « This creature deals damage equal to its power » : « its » est la source.
    const selfStat = /^~ deals damage equal to/i.test(s) ? /^its (power|toughness)$/i.exec(qText) : null;
    const q = selfStat ? ({ q: { stat: selfStat[1]!.toLowerCase() as "power" | "toughness", of: "self" } } as Amount) : quantityOf(qText, lastTarget());
    if (!q) return null;
    if (/^each opponent$/i.test(who)) return [{ type: "damageEach", who: "opponents", amount: q }];
    if (/^that creature$/i.test(who) && lastTarget() < 0) return [{ type: "damage", target: "eventCard", amount: q }];
    const spec = damageTarget(who);
    return spec ? [{ type: "damage", target: target(spec), amount: q }] : null;
  }
  if ((m = new RegExp(`^~ deals ${NUM} damage to (.+?) for each (.+)$`, "i").exec(s))) {
    const n = amount(m[1]!);
    const q = countOf(m[3]!);
    if (typeof n !== "number" || !q || typeof q !== "object") return null;
    const per: Amount = { ...q, times: n };
    if (/^each opponent$/i.test(m[2]!)) return [{ type: "damageEach", who: "opponents", amount: per }];
    const spec = damageTarget(m[2]!);
    return spec ? [{ type: "damage", target: target(spec), amount: per }] : null;
  }
  return null;
}

/** Nom d'un type de marqueur, comme l'affiche la table (« charge », « âge »…). */
const COUNTER_KINDS: Record<string, string> = { age: "âge", lore: "savoir", loyalty: "loyauté", charge: "charge", time: "temps", oil: "huile", stun: "étourdissement" };
function counterKind(word: string): string {
  return COUNTER_KINDS[word.toLowerCase()] ?? word.toLowerCase();
}

/** Cibles de blessures : « any target », « target creature or planeswalker »… */
function damageTarget(text: string): TargetSpec | null {
  const t = text.toLowerCase();
  if (t === "any target") {
    return { label: "n'importe quelle cible", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] } };
  }
  if (t === "target player" || t === "target opponent") return playerTarget(t);
  if (t === "target player or planeswalker" || t === "target opponent or planeswalker") {
    return { label: "joueur ou planeswalker", player: true, permanent: { types: ["planeswalker"], notTypes: [] } };
  }
  const m = /^target (.+)$/.exec(t);
  const filter = m && parsePermanentFilter(m[1]!);
  return filter ? { label: permanentLabel(filter), permanent: filter } : null;
}

export function parseToken(text: string): TokenSpec | null {
  // « 1/1 white Soldier creature token », « 2/2 black Zombie creature tokens with deathtouch ».
  const m = /^(\d+|x)\/(\d+|x) (.+?) (artifact )?creature tokens?(?: with (.+))?$/i.exec(text);
  if (!m) return null;
  const words = m[3]!.split(/ and |\s+/).filter(Boolean);
  const colors: string[] = [];
  const subtypes: string[] = [];
  for (const w of words) {
    const lower = w.toLowerCase();
    if (lower === "colorless") continue;
    if (lower === "artifact") return null;
    if (COLORS[lower]) colors.push(COLORS[lower]!);
    else if (/^[A-Z]/.test(w)) subtypes.push(w);
    else return null;
  }
  const quoted = [...(m[5] ?? "").matchAll(/"([^"]+)"/g)].map((q) => q[1]!);
  const plain = (m[5] ?? "").replace(/(?:,? and |, )?"[^"]+"/g, "").trim();
  const keywords = plain ? plain.split(/, and |, | and /).map((k) => k.trim().replace(/^\w/, (c) => c.toUpperCase())) : [];
  return { power: m[1]!.toUpperCase(), toughness: m[2]!.toUpperCase(), colors, subtypes, keywords, ...(quoted.length > 0 ? { abilities: quoted } : {}), artifact: !!m[4] };
}

/** Ce qu'une copie a de différent (« except it's not legendary and it's a 2/2 black Zombie… »). */
export interface CopyExcept {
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
}

/** Lit « except … » d'une copie ; `null` si une partie n'est pas comprise. */
const COPY_COLORS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

export function parseCopyExcept(text: string): CopyExcept | null {
  const out: CopyExcept = {};
  for (const raw of text.split(/,? and (?=it(?:'s| isn't| has| gains) )|, (?=it's )/i)) {
    const part = raw.trim();
    let m: RegExpExecArray | null;
    if (/^it(?:'s not| isn't) legendary$/i.test(part)) {
      out.nonLegendary = true;
    } else if (/^it (?:has|gains) haste$/i.test(part)) {
      out.haste = true;
    } else if ((m = /^it's (\d+)\/(\d+)$/i.exec(part))) {
      out.power = m[1]!;
      out.toughness = m[2]!;
    } else if ((m = /^it (?:has|gains) ((?:flying|vigilance|lifelink|trample|reach|menace|deathtouch|first strike|double strike|indestructible|hexproof)(?:(?:, | and |, and )(?:flying|vigilance|lifelink|trample|reach|menace|deathtouch|first strike|double strike|indestructible|hexproof))*)$/i.exec(part))) {
      out.keywords = [...(out.keywords ?? []), ...m[1]!.toLowerCase().split(/, and |, | and /)];
    } else if ((m = /^it's an? (?:(\d+)\/(\d+) )?((?:(?:white|blue|black|red|green)(?:,? and |, | ))*)((?:[A-Za-z]+ )*?[A-Za-z]+) in addition to its other (?:colors and types|types)$/i.exec(part))) {
      if (m[1]) {
        out.power = m[1];
        out.toughness = m[2]!;
      }
      const colors = (m[3] ?? "").split(/,? and |, | /).filter(Boolean).map((c) => COPY_COLORS[c.toLowerCase()]!);
      if (colors.length > 0) out.colors = colors;
      for (const w of m[4]!.split(" ")) {
        if (/^(artifact|creature|enchantment|land)$/i.test(w)) (out.types ??= []).push(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        else if (/^[A-Z][a-z]+$/.test(w)) (out.subtypes ??= []).push(w);
        else return null;
      }
    } else {
      return null;
    }
  }
  return out;
}

/** Lit les effets d'un éphémère ou d'un rituel. */
/** Coût de surcharge (« Overload {6}{U} »), s'il y en a un. */
export function overloadCost(oracleText: string): string | undefined {
  return /^overload ((?:\{[^}]+\})+)/im.exec(oracleText)?.[1];
}

/**
 * Le texte du sort lancé avec surcharge : sans la ligne de surcharge,
 * « target » remplacé par « each » (règle 702.96b).
 */
export function overloadedText(oracleText: string): string {
  return oracleText
    .split("\n")
    .filter((line) => !/^overload \{/i.test(line))
    .join("\n")
    .replace(/\btarget\b/g, "each")
    .replace(/\bTarget\b/g, "Each");
}

/** Escalade (702.120a) : « Escalate {1} », « Escalate—Tap an untapped creature you control. » (le texte de rappel est déjà retiré). */
const ESCALATE_LINE = /^escalate\s*(?:—|-)?\s*(.+?)\.?$/i;
function parseEscalate(line: string): NonNullable<SpellEffects["escalate"]> | null {
  const m = ESCALATE_LINE.exec(line.trim());
  if (!m) return null;
  if (/^(?:\{[^}]+\})+$/.test(m[1]!)) return { mana: m[1]! };
  const tap = /^tap an untapped (.+)$/i.exec(m[1]!);
  const filter = tap && parsePermanentFilter(tap[1]!);
  return filter ? { tap: { ...filter, controller: "you" } } : null;
}

export function parseSpellEffects(oracleText: string, cardName: string, options: { alternative?: boolean } = {}): SpellEffects {
  // Escalade : la ligne se lit à part ; le reste du texte est un sort modal ordinaire.
  const escalateLine = oracleText.replace(/\([^)]*\)/g, "").split("\n").find((l) => /^escalate\b/i.test(l.trim()));
  if (escalateLine) {
    const escalate = parseEscalate(escalateLine);
    if (escalate) {
      const rest = oracleText.split("\n").filter((l) => !/^escalate\b/i.test(l.trim())).join("\n");
      return { ...parseSpellEffects(rest, cardName, options), escalate };
    }
  }
  // Surcharge : le coût alternatif change le texte du sort, qui n'a alors plus de cible.
  const overload = overloadCost(oracleText);
  if (overload) {
    const parsed = parseSpellEffects(options.alternative ? overloadedText(oracleText) : oracleText.split("\n").filter((l) => !/^overload \{/i.test(l)).join("\n"), cardName);
    return { ...parsed, alternativeCost: overload, overload: true };
  }
  // Spree (Trash the Town) : « Spree » puis une ligne par mode, « + {2} — effet ». Au moins un mode, chacun ajoute son coût.
  const lines = oracleText.replace(/\([^)]*\)/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const spreeAt = lines.findIndex((l) => /^spree$/i.test(l));
  if (spreeAt >= 0) {
    const rest = lines.slice(0, spreeAt);
    const list: NonNullable<SpellEffects["modes"]>["list"] = [];
    const unknownModes: string[] = [];
    for (const line of lines.slice(spreeAt + 1)) {
      const m = /^\+\s*((?:\{[^}]+\})+)\s*—\s*(.+)$/.exec(line);
      if (!m) {
        rest.push(line);
        continue;
      }
      const parsed = parseSpellEffects(m[2]!, cardName, options);
      if (parsed.unknown.length > 0 || parsed.effects.length === 0) unknownModes.push(line);
      list.push({ label: line, cost: m[1]!, effects: parsed.effects, ...(parsed.targets.length > 0 ? { targets: parsed.targets } : {}) });
    }
    if (list.length > 0) {
      const result: SpellEffects = rest.length > 0 ? parseSpellEffects(rest.join("\n"), cardName, options) : { targets: [], effects: [], unknown: [] };
      result.unknown.push(...unknownModes);
      result.modes = { min: 1, max: list.length, list };
      return result;
    }
  }
  // « Choose one or more — • Sell Contraband — Create a Treasure token. … • … »
  // Akroma's Will : « Choose one. If you control a commander as you cast this spell, you may choose both instead. • … »
  const modal = /^(.*?)\bchoose (one|two|three|four|five|one or more|one or both|any number)(?: that hasn't been chosen)?(?: ?(?:—|-)|(\. if you control a commander as you cast (?:this spell|~), you may choose both instead\.)|(\. you may choose the same mode more than once\.))\s*(•.+)$/is.exec(
    joinModes(oracleText).replace(/\([^)]*\)/g, ""),
  );
  if (modal) {
    const before = modal[1]!.trim();
    const result = before ? parseSpellEffects(before, cardName, options) : { targets: [], effects: [], unknown: [] };
    const kind = modal[2]!.toLowerCase();
    const min = kind === "two" ? 2 : kind === "three" ? 3 : kind === "four" ? 4 : kind === "five" ? 5 : kind === "any number" ? 0 : 1;
    const list: { label: string; effects: Effect[]; targets?: TargetSpec[] }[] = [];
    const bullets = modal[5]!.split("•").map((b) => b.trim()).filter(Boolean);
    for (const bullet of bullets) {
      const named = /^([^—.]+?) — (.+)$/s.exec(bullet);
      const parsed = parseSpellEffects(named ? named[2]! : bullet, cardName, options);
      if (parsed.unknown.length > 0 || parsed.effects.length === 0) result.unknown.push(bullet);
      // Le libellé s'arrête à la fin de la ligne : les lignes de mots-clés qui suivent (« Rebound ») n'en font pas partie.
      list.push({ label: bullet.split("\n")[0]!.trim(), effects: parsed.effects, ...(parsed.targets.length > 0 ? { targets: parsed.targets } : {}) });
    }
    const max = kind === "one or more" || kind === "one or both" || kind === "any number" ? list.length : min;
    result.modes = { min, max, list, ...(modal[3] ? { maxWithCommander: list.length } : {}), ...(modal[4] ? { repeat: true } : {}), ...(/choose one that hasn't been chosen/i.test(oracleText) ? { exclusive: true } : {}) };
    return result;
  }
  const result: SpellEffects = { targets: [], effects: [], unknown: [] };
  const target = (spec: TargetSpec) => result.targets.push(spec) - 1;
  // Texte de rappel entre parenthèses, nom de la carte remplacé par « ~ ».
  // Nom complet, faces d'une carte double, et nom court d'un légendaire (« Vito » pour « Vito, Thorn of the Dusk Rose »).
  // « When you cast this spell, … » (Ancestral Communion) : une capacité déclenchée du sort, lue par triggers.ts.
  const isCastTrigger = (line: string) =>
    /^When you cast ~[ ,]/i.test(line.trim()) && parsePermanentAbilities(line.trim(), cardName).triggers.some((t) => t.condition.on === "cast" && t.condition.self);
  const text = selfToTilde(oracleText, cardName)
    .split("\n")
    .filter((line) => !isCastTrigger(line))
    .join("\n");
  const sentences = text
    .split("\n")
    .flatMap((line) => line.split(/(?<=\.)\s+/))
    // « Scry 2, then draw two cards. »
    .flatMap((s) => s.split(/,\s*then\s+/i))
    // Vivi Ornitier : « put a +1/+1 counter on ~ and it deals 1 damage to each opponent » : deux phrases (la source inflige).
    .flatMap((s) => {
      const both = /^(put .+? counters? on ~) and it (deals .+)$/i.exec(s);
      return both ? [both[1]!, `~ ${both[2]!}`] : [s];
    })
    .map((s) => s.trim())
    .filter(Boolean);

  // La cible précédente d'un « it fights … » : la dernière cible de créature.
  const lastFightable = () => result.targets.length - 1;
  let wheel: "event" | "all" | null = null;
  let revealing: Extract<Effect, { type: "shuffleIntoLibrary" }> | null = null;
  let approach = false;
  let keepOne = false;
  let keepAll = false;
  // Torment of Hailfire : la phrase « Repeat the following process X times » s'applique à la suivante.
  let repeatProcessX = false;
  // Les phrases qui complètent un effet déjà lu (Living Death, Cavalier of Thorns, Tyrant of Discord).
  const followUps: RegExp[] = [];
  let pendingIf: { from: number; cond: NonNullable<Effect["ifControls"]> } | null = null;
  let pendingMainPhase: number | null = null;
  let pendingKicked: number | null = null;
  let pendingNoCounters: { from: number; kind: string } | null = null;
  let pendingXAtLeast: { from: number; n: number } | null = null;
  let pendingTargetIs: { from: number; cond: NonNullable<Effect["ifTargetIs"]> } | null = null;
  const flushIf = () => {
    if (pendingTargetIs) for (const e of result.effects.slice(pendingTargetIs.from)) e.ifTargetIs = pendingTargetIs.cond;
    pendingTargetIs = null;
    if (pendingIf) for (const e of result.effects.slice(pendingIf.from)) e.ifControls = pendingIf.cond;
    if (pendingMainPhase !== null) for (const e of result.effects.slice(pendingMainPhase)) e.ifMainPhase = true;
    if (pendingNoCounters) for (const e of result.effects.slice(pendingNoCounters.from)) e.ifSelfNoCounters = pendingNoCounters.kind;
    pendingNoCounters = null;
    if (pendingXAtLeast) for (const e of result.effects.slice(pendingXAtLeast.from)) e.ifXAtLeast = pendingXAtLeast.n;
    pendingXAtLeast = null;
    pendingIf = null;
    pendingMainPhase = null;
    if (pendingKicked !== null) for (const e of result.effects.slice(pendingKicked)) e.ifKicked = true;
    pendingKicked = null;
  };
  for (const sentence of sentences) {
    flushIf();
    let s = sentence.replace(/\.$/, "");
    if (HARMLESS.some((re) => re.test(sentence))) continue;
    // « This spell costs {1} less to cast for each creature on the battlefield » : appliqué en le lançant (selfCostReduction).
    if (parseStaticLine(sentence)?.kind === "selfCost") continue;
    const followUp = followUps.findIndex((re) => re.test(s));
    if (followUp >= 0) {
      followUps.splice(followUp, 1);
      continue;
    }
    let m: RegExpExecArray | null;
    let dig: RegExpExecArray | null;
    let picked: ReturnType<typeof parseDigPicks>;
    // Immortus : « Spend this mana only to cast noncreature spells. » (la mana de l'effet précédent).
    if ((m = /^spend this mana only to cast (?:an? )?(\w+) spells?$/i.exec(s))) {
      const last = result.effects.at(-1);
      if (last?.type === "manaPer") {
        last.restrict = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
        continue;
      }
    }
    // Jeskai Ascendancy, Valley Floodcaller : « … get +1/+1 until end of turn. Untap those creatures. » / « Untap them. »
    if (/^untap (?:those creatures|them)$/i.test(s)) {
      const last = result.effects.at(-1);
      if (last?.type === "grantAll") {
        last.untap = true;
        continue;
      }
    }
    // Métal (« Metalcraft — If you control three or more artifacts, … ») : la condition est lue juste après.
    s = s.replace(/^metalcraft — (?=if you control )/i, "");
    // Shuri : « Then if you control six or more artifacts, … » ; « draw a card if you control three or more artifacts ».
    s = s.replace(/^then (?=if )/i, "");
    if ((m = /^(draw (?:a|an|one|two|three) cards?) if you control (\w+ or more .+)$/i.exec(s))) s = `If you control ${m[2]!}, ${m[1]!}`;
    // The One Ring : « you gain protection from everything until your next turn » (même effet que la forme « Until your next turn, … »).
    if ((m = /^(you gain protection from everything) until your next turn$/i.exec(s))) s = `Until your next turn, ${m[1]!}`;
    // Storm : « until end of turn, another target attacking creature gains flying and gets +X/+0 » : l'ordre habituel.
    if ((m = /^until end of turn, ((?:another |up to one )?target .+?) gains ([a-z ]+?) and gets ([+-]\w+\/[+-]\w+)(, where X is .+)?$/i.exec(s))) {
      s = `${m[1]!} gets ${m[3]!} and gains ${m[2]!} until end of turn${m[4] ?? ""}`;
    }
    // Berserk : « Target creature gains trample and gets +X/+0 until end of turn, where X is its power. » (X lu à la résolution).
    if ((m = /^target (.+?) gains ([a-z ]+?) and gets \+X\/\+(0|X) until end of turn, where X is its power$/i.exec(s)) && parsePermanentFilter(m[1]!) && keywordList(m[2]!).every((k) => KEYWORD_HELP[k])) {
      const filter = parsePermanentFilter(m[1]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter });
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[2]!), x: { amount: { q: { stat: "power", of: t } }, power: true, toughness: m[3] === "X" } });
      continue;
    }
    // Defile : « Target creature gets -1/-1 until end of turn for each Swamp you control » (= -X/-X, X : le nombre de Marais).
    if ((m = /^(.+ gets )([+-])1\/([+-])1 until end of turn for each (.+)$/i.exec(s)) && m[2] === m[3]) {
      s = `${m[1]!}${m[2]!}X/${m[2]!}X until end of turn, where X is the number of ${m[4]!}`;
    }
    // Bast : « target attacking creature gets +X/+X until end of turn, where X is the number of creatures you control ».
    // Lys Alana Scarblade : « target creature gets -X/-X until end of turn, where X is the number of Elves you control ».
    let pumpX: { amount: Amount; power: boolean; toughness: boolean } | null = null;
    if ((m = /^((?:another |up to one )?target .+? gets )([+-])(X|\d+)\/([+-])(X|\d+)(.* until end of turn), where X is (.+)$/i.exec(s)) && (/x/i.test(m[3]!) || /x/i.test(m[5]!))) {
      const pX = /x/i.test(m[3]!);
      const tX = /x/i.test(m[5]!);
      const signs = [pX ? m[2]! : null, tX ? m[4]! : null].filter((v): v is string => v !== null);
      const q = signs.every((v) => v === signs[0]) ? quantityOf(m[7]!, result.targets.length - 1) : null;
      const signed = q !== null && typeof q !== "number" ? (signs[0] === "-" ? negate(q) : q) : null;
      if (signed !== null) {
        pumpX = { amount: signed, power: pX, toughness: tX };
        s = `${m[1]!}${m[2]!}${pX ? 0 : m[3]!}/${m[4]!}${tX ? 0 : m[5]!}${m[6]!}`;
      }
    }
    // Capacité réflexe (603.12) : « When you do, … » après un effet de la même capacité ; elle va sur la pile avec ses propres cibles.
    if ((m = /^when you do, (.+)$/i.exec(s)) && result.effects.length > 0) {
      const body = parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), "~");
      result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, unknown: [] } });
      result.unknown.push(...body.unknown);
      continue;
    }
    // The Thing : « Double the number of each kind of counter on any number of target permanents you control. »
    if (/^double the number of each kind of counter on any number of target permanents you control$/i.test(s)) {
      const filter = parsePermanentFilter("permanent you control")!;
      result.effects.push({ type: "doubleCounters", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }) });
      continue;
    }
    // Lockjaw : « When you do, ~ and up to one other target creature you control can't be blocked this turn. » (réaction approchée : à la suite).
    if ((m = /^(?:when you do, )?~ and up to one other target (.+?) can't be blocked this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
      const filter = parsePermanentFilter(m[1]!)!;
      const tgt = target({ label: permanentLabel(filter), permanent: filter, upTo: true, another: true });
      result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] }, { type: "pumpTarget", target: tgt, power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
      continue;
    }
    // Invisible Woman : « Target creature gets +1/+0 until end of turn for each creature you control and can't be blocked this turn. »
    if ((m = /^(target creature) gets \+(\d+)\/\+(\d+) until end of turn for each (.+?) and can't be blocked this turn$/i.exec(s))) {
      const q = quantityOf(`the number of ${m[4]!}`, -1);
      if (q !== null && typeof q !== "number") {
        const pw = m[2] !== "0";
        const th = m[3] !== "0";
        pumpX = { amount: q, power: pw, toughness: th };
        s = `${m[1]!} gets +0/+0 and can't be blocked this turn`;
      }
    }
    // Return Upon the Tide : « If it's an Elf, create two 1/1 green Elf Warrior creature tokens. » (la carte revenue du cimetière).
    if ((m = /^if it's an? ([A-Za-z]+), (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.graveyard) {
      pendingTargetIs = { from: result.effects.length, cond: { target: result.targets.length - 1, subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() } };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Finale of Devastation : « If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn. »
    if ((m = /^if X is (\d+) or more, (?!destroy |those )(.+)$/i.exec(s))) {
      pendingXAtLeast = { from: result.effects.length, n: parseInt(m[1]!, 10) };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Reckoner Bankbuster : « Then if there are no charge counters on this Vehicle, create … ».
    if ((m = /^if there are no (\w+) counters on ~, (.+)$/i.exec(s))) {
      pendingNoCounters = { from: result.effects.length, kind: counterKind(m[1]!) };
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Fabled Passage : « Then if you control four or more lands, untap that land. » (la terre qui vient d'arriver).
    if ((m = /^(?:then )?if you control (\w+) or more lands,? untap that land$/i.exec(s))) {
      const last = [...result.effects].reverse().find((e) => e.type === "search");
      const n = NUMBER_WORDS[m[1]!.toLowerCase()];
      if (last && last.type === "search" && last.to === "battlefield" && n !== undefined) {
        last.untapIfLands = n;
        continue;
      }
    }
    // W'Kabi : « if you control an artifact with mana value 4 or greater, create … ».
    // Snuff Out : « If you control a Swamp, you may pay 4 life rather than pay ~'s mana cost. »
    if ((m = /^if you control an? (.+?), you may pay (\d+) life rather than pay ~'s mana cost$/i.exec(s))) {
      const filter = parsePermanentFilter(`${m[1]!} you control`);
      if (filter) {
        result.alternativeCost = "{0}";
        result.alternativeLife = parseInt(m[2]!, 10);
        result.alternativeIfControls = { ...filter, controller: "you" };
        continue;
      }
    }
    // Invigorate : « If you control a Forest, rather than pay ~'s mana cost, you may have an opponent gain 3 life. »
    if ((m = /^if you control an? (.+?), rather than pay ~'s mana cost, you may have an opponent gain (\d+) life$/i.exec(s)) && parsePermanentFilter(`${m[1]!} you control`)) {
      result.alternativeCost = "{0}";
      result.alternativeOpponentLife = parseInt(m[2]!, 10);
      result.alternativeIfControls = { ...parsePermanentFilter(`${m[1]!} you control`)!, controller: "you" };
      continue;
    }
    // Force of Vigor : « If it's not your turn, you may exile a green card from your hand rather than pay ~'s mana cost. »
    if ((m = /^(if it's not your turn, )?you may exile an? (white|blue|black|red|green) card from your hand rather than pay ~'s mana cost$/i.exec(s))) {
      result.alternativeCost = "{0}";
      result.alternativeExileColor = COLORS[m[2]!.toLowerCase()]!;
      if (m[1]) result.alternativeNotYourTurn = true;
      continue;
    }
    if ((m = /^if you control an? (?!commander\b)(.+?), (.+)$/i.exec(s)) && !/ or more /i.test(m[1]!)) {
      const base = parsePermanentFilter(m[1]!);
      const filter = base && !base.controller ? { ...base, controller: "you" as const } : null;
      if (filter) {
        pendingIf = { from: result.effects.length, cond: { filter, atLeast: 1 } };
        s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
      }
    }
    // « If you control eight or more lands, draw a card. »
    if ((m = /^if you control (\w+) or more (.+?), (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(`${m[2]!} you control`);
      const n = amount(m[1]!);
      if (filter && typeof n === "number" && Number.isInteger(n)) {
        pendingIf = { from: result.effects.length, cond: { filter, atLeast: n } };
        s = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
      }
    }

    if (/^if you control a commander, you may cast ~ without paying its mana cost$/i.test(s)) {
      result.alternativeCost = "{0}";
      result.alternativeIf = "commander";
      continue;
    }
    // Vines of Vastwood : « If ~ was kicked, that creature gets +4/+4 until end of turn. »
    if ((m = /^if (?:~|this spell) was kicked, (.+)$/i.exec(s))) {
      pendingKicked = result.effects.length;
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // Addendum : « If you cast this spell during your main phase, … » (Unbreakable Formation).
    if ((m = /^(?:addendum — )?if you cast ~ during your main phase, (.+)$/i.exec(s))) {
      pendingMainPhase = result.effects.length;
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // « … put a +1/+1 counter on each of those creatures and they gain vigilance until end of turn » : les créatures de l'effet précédent.
    const previous = result.effects.at(-1);
    if (
      previous?.type === "grantAll" &&
      (m = /^put a \+1\/\+1 counter on each of those (?:creatures|permanents)(?: and they gain (.+?) until end of turn)?$/i.exec(s)) &&
      keywordList(m[1] ?? "").every((k) => KEYWORD_HELP[k])
    ) {
      result.effects.push({ type: "counterAll", filter: previous.filter, kind: "+1/+1", count: 1 });
      if (m[1]) result.effects.push({ type: "grantAll", filter: previous.filter, keywords: keywordList(m[1]) });
      continue;
    }

    if ((m = /^you may pay ((?:\{[^}]+\})+) rather than pay ~'s mana cost$/i.exec(s))) {
      result.alternativeCost = m[1]!;
      continue;
    }
    // « If the {1}{B} cost was paid, an opponent draws a card. » : seulement quand le coût alternatif est payé.
    if ((m = /^if the ((?:\{[^}]+\})+) cost was paid, (.+)$/i.exec(s))) {
      if (!options.alternative) continue;
      s = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1);
    }
    // Springbloom Druid : « You may sacrifice a land. If you do, search … » (le « may » est porté par la capacité).
    if ((m = /^if you do, (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "sacrifice") {
      s = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    // Artist's Talent : « You may discard a card. If you do, draw a card. » (la pioche n'a lieu que si une carte a été défaussée).
    if ((m = /^if you do, (?:you )?draw (a|one) cards?$/i.exec(s)) && result.effects.at(-1)?.type === "discardChoose") {
      (result.effects.at(-1) as { thenDraw?: number }).thenDraw = 1;
      continue;
    }
    if ((m = /^until end of turn, whenever a player taps an? (Plains|Island|Swamp|Mountain|Forest) for mana, that player adds an additional \{([WUBRG])\}$/i.exec(s))) {
      result.effects.push({ type: "manaBonus", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), mana: m[2]!.toUpperCase() });
      continue;
    }
    // Ad Nauseam : « Reveal the top card of your library and put that card into your hand. You lose life equal to its mana value. You may repeat this process any number of times. »
    if (
      /^reveal the top card of your library and put that card into your hand$/i.test(s) &&
      /^you lose life equal to its mana value\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      /^you may repeat this process any number of times\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
    ) {
      result.effects.push({ type: "revealTopLoseLifeRepeat" });
      followUps.push(/^you lose life equal to its mana value$/i, /^you may repeat this process any number of times$/i);
      continue;
    }
    // Torment of Hailfire : « Repeat the following process X times. »
    if (/^repeat the following process X times$/i.test(s) && /^each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      repeatProcessX = true;
      continue;
    }
    if ((m = /^each opponent loses (\d+) life unless that player sacrifices a nonland permanent of their choice or discards a card$/i.exec(s))) {
      result.effects.push({ type: "lifeUnlessSacrificeOrDiscard", life: parseInt(m[1]!, 10), repeatX: repeatProcessX });
      repeatProcessX = false;
      continue;
    }
    // Dark Deal : « Each player discards all the cards in their hand, then draws that many cards minus one. »
    if (/^each player discards all the cards in their hand$/i.test(s) && /^draws that many cards minus one\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "discardHandDraw", who: "all", minus: 1 });
      followUps.push(/^draws that many cards minus one$/i);
      continue;
    }
    // Vampiric Tutor, Imperial Seal : « Search your library for a card, then shuffle and put that card on top. »
    // Worldly Tutor : « Search your library for a creature card, reveal it, then shuffle and put the card on top. »
    if (
      (m = /^search your library for an? ((?:land|creature|artifact|enchantment|instant|sorcery|planeswalker) )?card(, reveal it)?$/i.exec(s)) &&
      /^shuffle and put (?:that|the) card on top\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      result.effects.push({ type: "search", types: m[1] ? [m[1].trim().toLowerCase()] : [], to: "libraryTop", reveal: !!m[2] });
      followUps.push(/^shuffle and put (?:that|the) card on top$/i);
      continue;
    }
    // Entomb : « Search your library for a card, put that card into your graveyard, then shuffle. »
    if (/^search your library for a card, put that card into your graveyard$/i.test(s)) {
      result.effects.push({ type: "search", types: [], to: "graveyard", reveal: false });
      continue;
    }
    // Beseech the Mirror : « Search your library for a card, exile it face down, then shuffle. »
    if (/^search your library for a card, exile it face down$/i.test(s)) {
      result.effects.push({ type: "search", types: [], to: "exile", reveal: false });
      continue;
    }
    // Praetor's Grasp : « Search target opponent's library for a card and exile it face down. Then that player shuffles. You may play that card for as long as it remains exiled. »
    if (/^search target opponent's library for a card and exile it face down$/i.test(s)) {
      const t = target(playerTarget("target opponent"));
      result.effects.push({ type: "search", types: [], to: "exile", libraryOf: t, reveal: false });
      continue;
    }
    if (/^then that player shuffles$/i.test(s) && result.effects.at(-1)?.type === "search" && (result.effects.at(-1) as { libraryOf?: number }).libraryOf !== undefined) {
      result.effects.push({ type: "shuffle", who: { target: (result.effects.at(-1) as { libraryOf: number }).libraryOf } });
      continue;
    }
    if (/^you may play that card for as long as it remains exiled$/i.test(s) && result.effects.some((e) => e.type === "search" && e.to === "exile")) {
      result.effects.push({ type: "playExiledFree", lands: true, paid: true });
      continue;
    }
    // Natural Order : « Search your library for a green creature card, put it onto the battlefield ».
    if ((m = /^search your library for an? (?:(white|blue|black|red|green) )?((?:basic )?(?:land|creature|artifact|enchantment|instant|sorcery|planeswalker) )?card(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))) {
      const types = (m[2] ?? "").trim().toLowerCase().replace(/^basic /, "").split(" ").filter(Boolean);
      result.effects.push({
        type: "search",
        types,
        to: /hand/i.test(m[4]!) ? "hand" : "battlefield",
        reveal: !!m[3],
        ...(/^basic /i.test(m[2] ?? "") ? { basic: true } : {}),
        ...(m[1] ? { colors: [COLORS[m[1].toLowerCase()]!] } : {}),
      });
      continue;
    }
    // Eldritch Evolution : « Search your library for a creature card with mana value X or less, where X is 2 plus the sacrificed creature's mana value. Put that card onto the battlefield, then shuffle. »
    if (
      (m = /^search your library for an? (creature|artifact|enchantment|permanent) card with mana value X or less, where X is (.+)$/i.exec(s)) &&
      /^put that card (onto the battlefield|into your hand)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const q = quantityOf(m[2]!, -1);
      if (q && typeof q === "object") {
        const to = /hand/i.test(sentences[sentences.indexOf(sentence) + 1]!) ? "hand" : "battlefield";
        result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to, reveal: to === "hand", mv: { cmp: "le", amount: q } });
        followUps.push(/^put that card (?:onto the battlefield|into your hand)$/i);
        continue;
      }
    }
    // Finale of Devastation : « Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle. »
    if ((m = /^search your library and\/or graveyard for an? (creature|artifact|enchantment|permanent) card with mana value (\w+) or less and put it (onto the battlefield|into your hand)$/i.exec(s))) {
      const q = amount(m[2]!);
      if (!(typeof q === "number" && Number.isNaN(q))) {
        result.effects.push({ type: "search", types: [m[1]!.toLowerCase()], to: /hand/i.test(m[3]!) ? "hand" : "battlefield", reveal: true, alsoGraveyard: true, mv: { cmp: "le", amount: q } });
        continue;
      }
    }
    if (/^if you search your library this way, shuffle$/i.test(s) && result.effects.at(-1)?.type === "search") {
      result.effects.push({ type: "shuffle", ifLibrarySearched: true });
      continue;
    }
    // Green Sun's Zenith : « Shuffle ~ into its owner's library. »
    if (/^shuffle ~ into its owner's library$/i.test(s) && result.effects.length > 0) {
      result.shuffleSelf = true;
      continue;
    }
    // Tuteurs filtrés : « Search your library for a legendary permanent card with mana value less than ~'s power, put that card onto the battlefield » (Sisay).
    if (
      (m = /^search your library for an? (legendary )?(?:(white|blue|black|red|green) )?((?:(?:nonland|land|creature|artifact|enchantment|instant|sorcery|planeswalker|permanent)(?: or | )?)+) card with mana value (less than (?:or equal to )?(.+?)|(\w+) or less)(?:,| and) (reveal it, )?(?:then )?put (?:it|that card) (into your hand|onto the battlefield)$/i.exec(s))
    ) {
      const le = !!m[6] || /or equal to/i.test(m[4]!);
      const q = m[6] ? amount(m[6]) : (/^\w+$/.test(m[5]!) ? amount(m[5]!) : quantityOf(m[5]!, -1));
      const types = m[3]!.toLowerCase().split(/ or | /).filter(Boolean);
      if (q !== null && !(typeof q === "number" && Number.isNaN(q))) {
        result.effects.push({
          type: "search",
          types,
          to: /hand/i.test(m[8]!) ? "hand" : "battlefield",
          reveal: !!m[7],
          ...(m[1] ? { legendary: true } : {}),
          ...(m[2] ? { colors: [COLORS[m[2].toLowerCase()]!] } : {}),
          mv: { cmp: le ? "le" : "lt", amount: q },
        });
        continue;
      }
    }
    // Fetchlands, Farseek, Rampant Growth, Cultivate, Land Tax : terrains par type ou sous-type.
    const LAND_WORDS = "(?:basic land|land|(?:basic )?(?:plains|island|swamp|mountain|forest))";
    if (
      (m = new RegExp(
        `^search your library for (an?|up to (?:one|two|three)) ((?:${LAND_WORDS})(?:(?:,| or|, or) ${LAND_WORDS})*) cards?( that share a land type)?,? (?:and )?(reveal (?:it|them|those cards), )?(?:then )?put (?:it|that card|them|those cards) (into your hand|onto the battlefield( tapped)?)$`,
        "i",
      ).exec(s))
    ) {
      const words = m[2]!.toLowerCase().split(/,? or |, /).map((w) => w.trim()).filter(Boolean);
      const basic = words.every((w) => w.startsWith("basic "));
      const types = words.every((w) => w === "basic land") ? ["land"] : words.map((w) => w.replace(/^basic /, ""));
      const n = /^up to/i.test(m[1]!) ? (amount(m[1]!.split(" ").at(-1)!) as number) : 1;
      result.effects.push({
        type: "search",
        types,
        to: /hand/i.test(m[5]!) ? "hand" : "battlefield",
        reveal: !!m[4],
        ...(m[6] ? { tapped: true } : {}),
        ...(m[3] ? { sameLandType: true } : {}),
        ...(basic ? { basic: true } : {}),
        ...(n > 1 ? { count: n } : {}),
      });
      continue;
    }
    // Harvest Season : « Search your library for up to X basic land cards, where X is the number of tapped creatures you control, put those cards onto the battlefield tapped ».
    if ((m = /^search your library for up to X basic land cards, where X is (.+?),? put those cards onto the battlefield( tapped)?$/i.exec(s))) {
      const q = quantityOf(m[1]!, -1);
      if (q && typeof q === "object") {
        result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", reveal: true, countAmount: q, ...(m[2] ? { tapped: true } : {}) });
        continue;
      }
    }
    if ((m = /^search your library for up to (two|three) basic land cards, reveal those cards, put one onto the battlefield tapped and the others? into your hand$/i.exec(s))) {
      result.effects.push({ type: "search", types: ["land"], basic: true, to: "battlefield", tapped: true, reveal: true, count: amount(m[1]!) as number, split: true });
      continue;
    }
    if (/^flip a coin$/i.test(s)) continue;
    if ((m = /^if you lose the flip, ~ deals (\d+) damage to you$/i.exec(s))) {
      result.effects.push({ type: "coinFlipDamage", amount: parseInt(m[1]!, 10) });
      continue;
    }
    // Path to Exile : « Its controller may search their library for a basic land card, put that card onto the battlefield tapped ».
    if ((m = /^its controller may search their library for an? (basic land|land) card, put (?:it|that card) onto the battlefield( tapped)?$/i.exec(s)) && result.targets.length > 0) {
      result.effects.push({ type: "search", types: ["land"], to: "battlefield", reveal: true, who: { controllerOf: result.targets.length - 1 }, ...(m[2] ? { tapped: true } : {}) });
      continue;
    }
    if (/^shuffle$/i.test(s)) {
      const last = result.effects.at(-1);
      result.effects.push({ type: "shuffle", ...(last?.type === "search" && last.who ? { who: last.who } : {}) });
      continue;
    }
    if ((m = /^(target opponent|target player|each opponent) reveals (?:their|his or her) hand$/i.exec(s))) {
      const who: Who = /each/i.test(m[1]!) ? "opponents" : { target: target(playerTarget(m[1]!)) };
      result.effects.push({ type: "revealHand", who });
      continue;
    }
    if ((m = /^you choose an? ((?:nonland|creature|planeswalker|artifact|enchantment|instant|sorcery|land)(?: or (?:creature|planeswalker|artifact|enchantment|instant|sorcery|land))* )?card from it$/i.exec(s))) {
      const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
      if (reveal && reveal.type === "revealHand") {
        result.effects.push({ type: "chooseDiscard", who: reveal.who, types: (m[1] ?? "").trim().toLowerCase().split(/ or /).filter(Boolean) });
        continue;
      }
    }
    if (/^that player discards that card$/i.test(s) && result.effects.at(-1)?.type === "chooseDiscard") continue;
    // Exchange of Words : deux créatures choisies, puis leurs zones de texte échangées tant que la source reste sur le champ de bataille.
    if ((m = /^choose two target (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        target({ label: permanentLabel(filter), permanent: filter, distinct: true });
        target({ label: permanentLabel(filter), permanent: filter, distinct: true });
        continue;
      }
    }
    if (/^for as long as ~ remains on the battlefield, exchange the text boxes of those creatures$/i.test(s) && result.targets.length >= 2) {
      result.effects.push({ type: "exchangeText", a: result.targets.length - 2, b: result.targets.length - 1 });
      continue;
    }
    // New Blood : « Change the text of that creature by replacing all instances of one creature type with Vampire. »
    if ((m = /^change the text of that creature by replacing all instances of one creature type with ([A-Z][A-Za-z']+)$/i.exec(s))) {
      const take = result.effects.at(-1);
      if (take?.type === "takeControl" && take.target !== undefined) {
        result.effects.push({ type: "replaceCreatureType", target: take.target, to: m[1]! });
        continue;
      }
    }
    const tapped = /^as an additional cost to cast ~, tap an untapped (.+)$/i.exec(s);
    const tapFilter = tapped && parsePermanentFilter(tapped[1]!);
    if (tapFilter) {
      result.tapCost = { ...tapFilter, controller: "you" };
      continue;
    }
    if ((m = /^choose target (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        target({ label: permanentLabel(filter), permanent: filter });
        continue;
      }
    }
    // Subterfuge : « target creature gains flying and "Whenever this creature deals combat damage…" until end of turn ».
    if ((m = /^target creature gains ([a-z ]+?) and "((?:When|Whenever) .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
      const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } });
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[1]!) }, { type: "grantTrigger", target: t, text: `${m[2]!}.` });
      continue;
    }
    // Improvisation Capstone.
    if ((m = /^exile cards from the top of your library until you exile cards with total mana value (\d+) or greater$/i.exec(s))) {
      result.effects.push({ type: "exileUntilTotalMv", mv: parseInt(m[1]!, 10) });
      continue;
    }
    if (/^you may cast any number of spells from among them without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "exileUntilTotalMv") {
      result.effects.push({ type: "castAmongExiled" });
      continue;
    }
    // Paradigme : « Then exile this spell. After you first resolve a spell with this name, you may cast a copy of it from exile … » (texte de rappel retiré).
    if (/^paradigm$/i.test(s)) {
      result.paradigm = true;
      result.exileSelf = true;
      continue;
    }
    if (/^(?:you may )?cast a copy of that card without paying its mana cost$/i.test(s) && result.effects.length === 0) {
      result.effects.push({ type: "castCopyEventCard" });
      continue;
    }
    // Power Pack : « exile target instant or sorcery card from your graveyard chosen at random ».
    if ((m = /^exile target (instant or sorcery|instant|sorcery) card from your graveyard chosen at random$/i.exec(s))) {
      const types = m[1]!.toLowerCase().split(" or ");
      const t = target({ label: `carte ${types.map((x) => (x === "instant" ? "d'éphémère" : "de rituel")).join(" ou ")} de ton cimetière (au hasard)`, graveyard: { types, whose: "you" }, random: true });
      result.effects.push({ type: "exileGraveyardCard", target: t });
      continue;
    }
    if (/^at the beginning of your next upkeep, you may cast that card without paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "exileGraveyardCard") {
      result.effects.push({ type: "delayedCastExiled", target: (result.effects.at(-1) as Extract<Effect, { type: "exileGraveyardCard" }>).target });
      continue;
    }
    if (/^if that spell would be put into your graveyard, exile it instead$/i.test(s)) {
      const last = result.effects.at(-1);
      if (last?.type === "delayedCastExiled" || last?.type === "castEventCardFree") {
        last.exileInstead = true;
        continue;
      }
    }
    if (/^(?:you may )?cast that card without paying its mana cost$/i.test(s) && result.effects.length === 0) {
      result.effects.push({ type: "castEventCardFree" });
      continue;
    }
    // Human Torch : « until end of turn, whenever he deals combat damage to an opponent, he deals that much damage to each other opponent ».
    if (/^until end of turn, whenever (?:he|she|it|~) deals combat damage to an opponent, (?:he|she|it|~) deals that much damage to each other opponent$/i.test(s)) {
      result.effects.push({ type: "grantTriggerSelf", text: "Whenever ~ deals combat damage to an opponent, ~ deals that much damage to each other opponent." });
      continue;
    }
    // Okoye : « Whenever that creature attacks the monarch this turn, it gains double strike and trample until end of turn. »
    if ((m = /^whenever that creature attacks the monarch this turn, (?:it|that creature) (.+)$/i.exec(s)) && result.targets.length > 0) {
      result.effects.push({ type: "grantTrigger", target: result.targets.length - 1, text: `Whenever ~ attacks the monarch, ~ ${m[1]!}.` });
      continue;
    }
    if ((m = /^until end of turn, (that creature|target creature) gains "(When(?:ever)? .+?)\.?"\.?$/i.exec(sentence.trim()))) {
      const t = /^target/i.test(m[1]!) ? target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } }) : result.targets.length - 1;
      if (t >= 0) {
        result.effects.push({ type: "grantTrigger", target: t, text: `${m[2]!}.` });
        continue;
      }
    }
    if ((m = new RegExp(`^an opponent draws ${NUM} cards?$`, "i").exec(s))) {
      const who = { target: target({ label: "adversaire qui pioche", player: true, opponent: true, choice: true }) };
      result.effects.push({ type: "draw", who, count: amount(m[1]!) });
      continue;
    }

    const additional = /^as an additional cost to cast ~, sacrifice (?:a|an) (.+)$/i.exec(s);
    const sacrificed = additional && parsePermanentFilter(additional[1]!);
    if (sacrificed) {
      result.sacrifice = { ...sacrificed, controller: "you" };
      continue;
    }
    // Poison the Cup : « If this spell was foretold, scry 2 » (placé en tête : le regard se fait avant les autres effets, sans conséquence ici).
    if ((m = new RegExp(`^if (?:this spell|~) was foretold, scry ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
      result.effects.unshift({ type: "scry", count: amount(m[1]!) as number, ifForetold: true });
      continue;
    }
    // Ponder : « Look at the top three cards of your library, then put them back in any order. You may shuffle. »
    if (
      (m = new RegExp(`^look at the top ${NUM} cards of your library$`, "i").exec(s)) &&
      result.effects.length === 0 &&
      typeof amount(m[1]!) === "number" &&
      /^put them back in any order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      result.effects.push({ type: "scry", count: amount(m[1]!) as number, topOnly: true });
      followUps.push(/^put them back in any order$/i);
      continue;
    }
    // Perplexing Chimera : « exchange control of ~ and that spell. If you do, you may choose new targets for the spell. »
    if (/^exchange control of ~ and that spell$/i.test(s)) {
      result.effects.push({ type: "exchangeWithEventSpell" });
      continue;
    }
    const swapped = result.effects.at(-1);
    if (/^(?:if you do, )?you may choose new targets for the spell$/i.test(s) && swapped?.type === "exchangeWithEventSpell" && !swapped.newTargets) {
      swapped.newTargets = true;
      continue;
    }
    const given = result.effects.at(-1);
    // Coveted Falcon : « Draw a card for each one they gained control of this way. »
    if (/^draw a card for each one they gained control of this way$/i.test(s) && given?.type === "gainControl" && given.fromIndex && !given.drawPer) {
      given.drawPer = true;
      continue;
    }
    const looked = result.effects.at(-1);
    if (/^you may shuffle$/i.test(s) && looked?.type === "scry" && looked.topOnly && !looked.mayShuffle) {
      looked.mayShuffle = true;
      continue;
    }
    // Surveillance (701.25) : Consider « Surveil 1. Draw a card. » (avant le reste), Price of Fame « Destroy target creature. Surveil 2. » (après).
    if ((m = new RegExp(`^surveil ${NUM}$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
      const n = amount(m[1]!) as number;
      result.effects.push({ type: "scry", count: n, surveil: true, ...(result.effects.length > 0 ? { after: true } : {}) });
      continue;
    }
    if ((m = new RegExp(`^scry ${NUM}$`, "i").exec(s))) {
      // Le regard n'est géré qu'avant les autres effets (la résolution attend le choix du joueur).
      const n = amount(m[1]!);
      if (result.effects.length === 0 && typeof n === "number") result.effects.push({ type: "scry", count: n });
      else if (result.effects.length === 1 && result.effects[0]!.type === "shuffleEventCard" && typeof n === "number") result.effects = [{ type: "scry", count: n, shuffleEventFirst: true }];
      else result.unknown.push(sentence);
      continue;
    }
    // Veil of Summer.
    if (/^spells you control can't be countered this turn$/i.test(s)) {
      result.effects.push({ type: "spellsUncounterable" });
      continue;
    }
    if ((m = /^you and permanents you control gain hexproof from (\w+)(?: and from (\w+))? until end of turn$/i.exec(s))) {
      const colors = [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COPY_COLORS[c.toLowerCase()]);
      if (colors.every(Boolean)) {
        result.effects.push({ type: "hexproofFromColors", colors: colors as string[] });
        continue;
      }
    }
    if ((m = /^draw a card if an opponent has cast an? (\w+)(?: or (\w+))? spell this turn$/i.exec(s))) {
      const colors = [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => COPY_COLORS[c.toLowerCase()]);
      if (colors.every(Boolean)) {
        result.effects.push({ type: "draw", who: "you", count: 1, ifOpponentCast: { colors: colors as string[] } });
        continue;
      }
    }
    if ((m = /^(each player|you) shuffles? (?:their|your) hand and graveyard into (?:their|your) library$/i.exec(s))) {
      result.effects.push({ type: "shuffleHandGraveyard", who: /^each/i.test(m[1]!) ? "all" : "you" });
      continue;
    }
    if ((m = new RegExp(`^draws? ${NUM} cards?$`, "i").exec(s)) && result.effects.at(-1)?.type === "shuffleHandGraveyard") {
      result.effects.push({ type: "draw", who: (result.effects.at(-1) as Extract<Effect, { type: "shuffleHandGraveyard" }>).who, count: amount(m[1]!) });
      continue;
    }
    if (/^(?:that player|each player) puts the cards in (?:their|his or her) hand on the bottom of (?:their|his or her) library in any order$/i.test(s)) {
      wheel = /^each/i.test(s) ? "all" : "event";
      continue;
    }
    if (wheel && /^(?:they |that player )?draws? that many cards$/i.test(s)) {
      result.effects.push({ type: "wheelHand", who: wheel });
      wheel = null;
      continue;
    }
    if (wheel) {
      result.unknown.push("puts the cards in their hand on the bottom of their library");
      wheel = null;
    }
    // Rust Elemental : « If you can't, tap ~ and you lose 4 life. » (après « sacrifice another artifact »).
    const prev = result.effects.at(-1);
    if ((m = /^if you can't, (.+)$/i.exec(s)) && prev?.type === "sacrifice" && !prev.orElse) {
      const parts = m[1]!.split(/ and (?=you |tap |~ )/i).map((p) => parseSpellEffects(p.charAt(0).toUpperCase() + p.slice(1), "~"));
      if (parts.every((p) => p.unknown.length === 0 && p.targets.length === 0 && p.effects.length > 0)) {
        prev.orElse = parts.flatMap((p) => p.effects);
        continue;
      }
    }
    // Serpent's Soul-Jar : « Until end of turn, you may cast a creature spell from among cards exiled with this artifact. »
    if ((m = /^until end of turn, you may cast an? ([a-z]+) spells? from among cards exiled with ~$/i.exec(s))) {
      result.effects.push({ type: "castExiledWith", types: [m[1]!.toLowerCase()] });
      continue;
    }
    // Roots of Wisdom : « return a land card or Elf card from your graveyard to your hand » (au choix, sans cible).
    if ((m = /^return an? (.+?) card from your graveyard to your hand$/i.exec(s))) {
      const kinds = m[1]!.split(/ card or (?:an? )?| or /i).map((w) => (CARD_TYPES.includes(w.toLowerCase()) ? { type: w.toLowerCase() } : { subtype: w.charAt(0).toUpperCase() + w.slice(1) }));
      if (kinds.every((k) => k.type || /^[A-Za-z]+$/.test(k.subtype!))) {
        result.effects.push({ type: "returnChoose", kinds });
        continue;
      }
    }
    if (/^if you can't, draw a card$/i.test(s) && prev?.type === "returnChoose") {
      prev.orDraw = true;
      continue;
    }
    // Kappa Cannoneer : « put a +1/+1 counter on ~. It can't be blocked this turn. » (sans cible : la source).
    if (/^it can't be blocked this turn$/i.test(s) && result.targets.length === 0 && prev) {
      result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
      continue;
    }
    // Armed and Armored : « Choose a Dwarf you control. » puis « Attach any number of Equipment you control to it. »
    if ((m = /^choose an? ([A-Za-z]+) you control$/i.exec(s)) && parsePermanentFilter(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} you control`)) {
      const filter = parsePermanentFilter(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} you control`)!;
      target({ label: permanentLabel(filter), permanent: filter, choice: true, upTo: true });
      continue;
    }
    if (/^attach any number of equipment you control to it$/i.test(s) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.choice) {
      result.effects.push({ type: "attachAllEquipment", target: result.targets.length - 1 });
      continue;
    }
    // Artificer Class : « Reveal cards from the top of your library until you reveal an artifact card. »
    if ((m = /^reveal cards from the top of your library until you reveal an? (non)?(artifact|creature|land|enchantment|planeswalker|instant|sorcery) card$/i.exec(s))) {
      result.effects.push({ type: "revealUntil", types: [m[2]!.toLowerCase()], ...(m[1] ? { not: true } : {}), to: "hand" });
      continue;
    }
    if ((m = /^put that card (into your hand|onto the battlefield) and the rest on the bottom of your library in a random order$/i.exec(s)) && prev?.type === "revealUntil") {
      prev.to = /hand/i.test(m[1]!) ? "hand" : "battlefield";
      continue;
    }
    // Mirage Mirror : « ~ becomes a copy of target artifact, creature, enchantment, or land until end of turn. »
    // Mindlink Mech : « until end of turn, ~ becomes a copy of target nonlegendary creature that crewed it this turn, except it's 4/3, … ».
    if ((m = /^(?:until end of turn, )?~ becomes a copy of target (.+?)( that crewed it this turn)?(?: until end of turn)?(?:, except (.+))?$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      const except = m[3] ? parseCopyExcept(m[3]) : undefined;
      if (filter && except !== null) {
        const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { crewedIt: true } : {}) });
        result.effects.push({ type: "becomeCopy", target: t, ...(except ? { except } : {}) });
        continue;
      }
    }
    // Twisted Image, Inside Out : « Switch target creature's power and toughness until end of turn. »
    if ((m = /^switch (?:~'s|target (.+?)'s) power and toughness until end of turn$/i.exec(s)) && m[1]) {
      const filter = parsePermanentFilter(m[1]);
      if (filter) {
        result.effects.push({ type: "switchPT", target: target({ label: permanentLabel(filter), permanent: filter }) });
        continue;
      }
    }
    // Katsumasa, Tezzeret : « If it's not a Vehicle, it has base power and toughness 1/1 [until end of turn]. »
    if ((m = /^if it(?:'s not| isn't) a vehicle, it has base power and toughness (\d+)\/(\d+)(?: until end of turn)?$/i.exec(s)) && prev?.type === "animate") {
      prev.power = parseInt(m[1]!, 10);
      prev.toughness = parseInt(m[2]!, 10);
      prev.unlessVehicle = true;
      continue;
    }
    // « Target Vehicle becomes an artifact creature until end of turn » (Mech Hangar, Peacewalker Colossus, Mobilizer Mech),
    // « Until end of turn, target noncreature artifact you control becomes an artifact creature and gains flying » (Katsumasa).
    if (
      (m = /^(?:until end of turn, )?((?:up to one other |up to one |another )?)target (.+?) becomes an? (artifact creature|creature)( until end of turn)?(?: and gains (.+?))?(?: until end of turn)?$/i.exec(s)) &&
      keywordList(m[5] ?? "").every((k) => KEYWORD_HELP[k])
    ) {
      const filter = parsePermanentFilter(m[2]!);
      if (filter) {
        const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1]!) ? { upTo: true } : {}), ...(/another|other/i.test(m[1]!) ? { another: true } : {}) });
        result.effects.push({ type: "animate", target: t, keywords: m[5] ? keywordList(m[5]) : [], ...(/until end of turn/i.test(s) ? {} : { forever: true }) });
        continue;
      }
    }
    // Inkmoth Nexus, terrains-créatures : « ~ becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn. It's still a land. »
    if (
      (m = /^~ becomes an? (\d+)\/(\d+) ((?:(?:white|blue|black|red|green)(?:,? and (?:white|blue|black|red|green))* )?)((?:[A-Z][a-z]+ )*)(artifact )?creature(?: with ([a-z ,]+?))? until end of turn$/.exec(s)) &&
      keywordList(m[6] ?? "").every((k) => KEYWORD_HELP[k])
    ) {
      const colors = (m[3] ?? "").trim().split(/,? and |, /).filter(Boolean).map((c) => COLORS[c]!);
      const subtypes = (m[4] ?? "").trim().split(" ").filter(Boolean);
      result.effects.push({
        type: "animate",
        self: true,
        power: parseInt(m[1]!, 10),
        toughness: parseInt(m[2]!, 10),
        keywords: keywordList(m[6] ?? ""),
        ...(m[5] ? { types: ["Artifact"] } : {}),
        ...(subtypes.length > 0 ? { subtypes } : {}),
        ...(colors.length > 0 ? { colors } : {}),
      });
      if (/^it's still a land\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) followUps.push(/^it's still a land$/i);
      continue;
    }
    // Scale Up : « Until end of turn, target creature you control becomes a green Wurm with base power and toughness 6/4. » (surcharge : « each creature you control »).
    if ((m = /^[Uu]ntil end of turn, (?:target (.+?)|each (.+?)) becomes an? ((?:white|blue|black|red|green) )?([A-Z][a-z]+) with base power and toughness (\d+)\/(\d+)$/.exec(s))) {
      const filter = parsePermanentFilter(m[1] ?? m[2]!);
      if (filter && filter.types.includes("creature")) {
        const common = {
          keywords: [],
          power: parseInt(m[5]!, 10),
          toughness: parseInt(m[6]!, 10),
          subtypes: [m[4]!],
          replaceCreatureTypes: true,
          ...(m[3] ? { colors: [COLORS[m[3].trim().toLowerCase()]!] } : {}),
        };
        if (m[1]) result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter }), ...common });
        else result.effects.push({ type: "animate", filter, ...common });
        continue;
      }
    }
    // « Vehicles you control become artifact creatures until end of turn », « each noncreature artifact you control becomes a 4/4 artifact creature until end of turn ».
    if ((m = /^(?:each |all )?(.+?) becomes? (?:an? (\d+)\/(\d+) )?artifact creatures? until end of turn$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter && filter.controller === "you") {
        result.effects.push({ type: "animate", filter, keywords: [], ...(m[2] ? { power: parseInt(m[2], 10), toughness: parseInt(m[3]!, 10) } : {}) });
        continue;
      }
    }
    // Coveted Jewel : « … gains control of ~. Untap it. »
    if (/^untap (?:it|~)$/i.test(s) && prev?.type === "gainControl" && prev.permanent === "self") {
      result.effects.push({ type: "untapSelf" });
      continue;
    }
    // « When you cast this spell, copy it [for each time you've cast your commander from the command zone this game]. »
    // Mister Fantastic : « Copy target triggered ability you control twice. »
    if ((m = /^copy target triggered ability you control( twice| three times)?$/i.exec(s))) {
      const times = /twice/i.test(m[1] ?? "") ? 2 : /three/i.test(m[1] ?? "") ? 3 : 1;
      result.effects.push({ type: "copyTriggered", target: target({ label: "capacité déclenchée que tu contrôles", triggeredAbility: true }), times });
      continue;
    }
    if (/^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i.test(s) && prev?.type === "copyTriggered") {
      prev.newTargets = true;
      continue;
    }
    // Galvanic Iteration : « When you next cast an instant or sorcery spell this turn, copy that spell. »
    if ((m = /^when you next cast an? (instant or sorcery) spell this turn, copy that spell$/i.exec(s))) {
      result.effects.push({ type: "delayedCopyCast", types: ["instant", "sorcery"] });
      continue;
    }
    if (/^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i.test(s) && prev?.type === "delayedCopyCast") {
      prev.newTargets = true;
      continue;
    }
    // Cosmic Crucible : « Do this only once each turn. »
    if (/^do this only once each turn$/i.test(s) && prev?.type === "copySpell") {
      prev.once = true;
      continue;
    }
    if ((m = /^copy (?:it|~|this spell|that spell)( for each time you've cast your commander from the command zone this game)?$/i.exec(s))) {
      result.effects.push({ type: "copySpell", ...(m[1] ? { perCommanderCast: true } : {}) });
      continue;
    }
    if (/^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i.test(s) && prev?.type === "copySpell") {
      prev.newTargets = true;
      continue;
    }
    // Ashling : « create a token that's a copy of it. The token gains haste until end of turn.
    // At the beginning of your next end step, sacrifice it unless you pay {W}{U}{B}{R}{G}. »
    if (/^create a token that's a copy of it$/i.test(s)) {
      result.effects.push({ type: "copyEventCard" });
      continue;
    }
    // Ratadrabik : « create a token that's a copy of that creature, except it's not legendary and it's a 2/2 black Zombie… ».
    if ((m = /^create a token that's a copy of (?:it|that creature)(?:, except (.+))?$/i.exec(s))) {
      const except = m[1] ? parseCopyExcept(m[1]) : {};
      if (except) {
        result.effects.push({ type: "copyEventCard", ...(m[1] ? { except } : {}) });
        continue;
      }
    }
    if (/^each player other than its controller creates a token that's a copy of it$/i.test(s) && prev?.type === "exile") {
      result.effects.push({ type: "copyExiledForOthers" });
      continue;
    }
    // Council of Reeds : « create a token that's a copy of ~ ».
    if ((m = /^create a token that's a copy of ~(?:, except (.+))?$/i.exec(s))) {
      const except = m[1] ? parseCopyExcept(m[1]) : {};
      if (except) {
        result.effects.push({ type: "copySelf", ...(m[1] ? { except } : {}) });
        continue;
      }
    }
    if ((m = /^create a token that's a copy of equipped creature(, except the token isn't legendary)?$/i.exec(s))) {
      result.effects.push({ type: "copyEquipped", nonLegendary: !!m[1] });
      continue;
    }
    // Sokenzan : « Create two 1/1 colorless Spirit creature tokens. They gain haste until end of turn. »
    if (/^(?:they|it|(?:the|those|that) tokens?) gains? haste until end of turn$/i.test(s) && prev?.type === "token" && !prev.hasteEOT) {
      prev.hasteEOT = true;
      continue;
    }
    if (/^(?:the|that) token gains haste(?: until end of turn)?$/i.test(s) && prev?.type === "copyEquipped") {
      prev.haste = true;
      continue;
    }
    if (/^(?:the|that) token gains haste(?: until end of turn)?$/i.test(s) && prev?.type === "copyEventCard") {
      prev.haste = true;
      continue;
    }
    if ((m = /^at the beginning of your next end step, sacrifice it unless you pay ((?:\{[^}]+\})+)$/i.exec(s)) && prev?.type === "copyEventCard") {
      prev.endStepUnless = m[1]!;
      continue;
    }
    // Cadric, Soul Kindler : « Sacrifice it at the beginning of the next end step. »
    if (/^sacrifice it at the beginning of the next end step$/i.test(s) && prev?.type === "copyEventCard" && !prev.endStepUnless) {
      prev.sacrificeAtEnd = true;
      continue;
    }
    // Chaos Warp.
    if ((m = /^the owner of target (.+?) shuffles it into their library$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (filter) {
        result.effects.push({ type: "shuffleIntoLibrary", target: target({ label: permanentLabel(filter), permanent: filter }) });
        continue;
      }
    }
    if (/^reveals the top card of their library$/i.test(s) && prev?.type === "shuffleIntoLibrary" && !prev.revealPermanent) {
      revealing = prev;
      continue;
    }
    if (/^if it's a permanent card, they put it onto the battlefield$/i.test(s) && revealing) {
      revealing.revealPermanent = true;
      revealing = null;
      continue;
    }
    // Approach of the Second Sun.
    if (/^if ~ was cast from your hand and you've cast another spell named ~ this game, you win the game$/i.test(s)) {
      approach = true;
      continue;
    }
    if (approach && (m = new RegExp(`^otherwise, put ~ into its owner's library seventh from the top and you gain ${NUM} life$`, "i").exec(s))) {
      result.effects.push({ type: "approach", position: 7, life: amount(m[1]!) as number });
      approach = false;
      continue;
    }
    // The Eternal Wanderer : « Return that card to the battlefield under its owner's control at the beginning of that player's next end step. »
    if (/^return that card to the battlefield under its owner's control at the beginning of that player's next end step$/i.test(s) && prev?.type === "exile" && !prev.returnAtEnd) {
      prev.returnAtEnd = true;
      continue;
    }
    if (/^for each player, choose a creature that player controls$/i.test(s)) {
      keepOne = true;
      continue;
    }
    // Tragic Arrogance : un artefact, une créature, un enchantement et un planeswalker par joueur, choisis par le lanceur ; les autres permanents non-terrain sont sacrifiés.
    if (/^for each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker$/i.test(s)) {
      keepAll = true;
      continue;
    }
    if (keepAll && /^then each player sacrifices all other nonland permanents they control$/i.test(s)) {
      result.effects.push({ type: "keepOnePerPlayer", types: ["artifact", "creature", "enchantment", "planeswalker"], allNonland: true });
      keepAll = false;
      continue;
    }
    if (keepOne && /^each player sacrifices all creatures they control not chosen this way$/i.test(s)) {
      result.effects.push({ type: "keepOnePerPlayer" });
      keepOne = false;
      continue;
    }
    // Bronze Bombshell : « If the player does, ~ deals 7 damage to the player. »
    if ((m = /^if the player does, ~ deals (\d+) damage to the player$/i.exec(s)) && prev?.type === "sacrificeSelf" && !prev.thenDamage) {
      prev.thenDamage = parseInt(m[1]!, 10);
      continue;
    }
    // Jinxed Choker : « Put a charge counter on ~ or remove one from it. »
    if ((m = /^put an? (\w+) counter on ~ or remove one from it$/i.exec(s)) && result.effects.length === 0 && !result.modes) {
      const kind = counterKind(m[1]!);
      result.modes = {
        min: 1,
        max: 1,
        list: [
          { label: `Ajouter un marqueur ${kind}`, effects: [{ type: "counterSelf", kind, count: 1 }] },
          { label: `Retirer un marqueur ${kind}`, effects: [{ type: "counterSelf", kind, count: -1 }] },
        ],
      };
      continue;
    }
    const triggered = parseTriggerSentence(s, target, () => result.targets.length - 1);
    if (triggered) {
      result.effects.push(...triggered);
      continue;
    }
    const variable = parseVariableSentence(s, target, () => result.targets.length - 1);
    if (variable) {
      result.effects.push(...variable);
      continue;
    }
    // Toxic Deluge : « As an additional cost to cast this spell, pay X life. »
    if (/^as an additional cost to cast ~, pay X life$/i.test(s)) {
      result.payLifeX = true;
      continue;
    }
    // Martial Coup : « If X is 5 or more, destroy all other creatures. » (les jetons créés par le sort survivent)
    if ((m = /^if X is (\d+) or more, destroy all other (creatures)$/i.exec(s))) {
      result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[2]!)!, exceptCreated: true, ifXAtLeast: parseInt(m[1]!, 10) });
      continue;
    }
    // Overwhelming Stampede : « Until end of turn, creatures you control gain trample and get +X/+X, where X is the greatest power among creatures you control. »
    if ((m = /^until end of turn, (creatures you control) gain ([a-z ]+?) and get \+X\/\+X, where X is (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      const q = quantityOf(m[3]!, -1);
      if (filter && q) {
        result.effects.push({ type: "grantAll", filter, keywords: keywordList(m[2]!), power: "X", toughness: "X", xFrom: q });
        continue;
      }
    }
    // « All creatures get -X/-X until end of turn. »
    if ((m = /^all (.+?) get ([+-](?:\d+|X))\/([+-](?:\d+|X)) until end of turn$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      const pt = (v: string): number | "X" | "-X" => (/x$/i.test(v) ? (v.startsWith("-") ? "-X" : "X") : parseInt(v, 10));
      if (filter && filter.types.includes("creature")) {
        result.effects.push({ type: "grantAll", filter, keywords: [], power: pt(m[2]!), toughness: pt(m[3]!) });
        continue;
      }
    }
    if ((m = new RegExp(`^(you |target player )?draws? ${NUM} cards? and (?:you )?loses? ${NUM} life$`, "i").exec(s))) {
      // « You draw two cards and you lose 2 life. », « Target player draws X cards and loses X life. »
      const targeted = /target/i.test(m[1] ?? "");
      if (targeted !== /draws/i.test(s)) {
        result.unknown.push(sentence);
        continue;
      }
      const who = targeted ? { target: target({ label: "joueur", player: true }) } : ("you" as const);
      const lose = amount(m[3]!);
      result.effects.push({ type: "draw", who, count: amount(m[2]!) });
      result.effects.push({ type: "life", who, amount: lose === "X" ? "-X" : -(lose as number) });
    } else if ((m = /^add ((?:\{[WUBRGC]\})+)$/i.exec(s))) {
      result.effects.push({ type: "mana", mana: [...m[1]!.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!) });
    } else if ((m = /^add ((?:\{[WUBRGC]\})+) and you gain (\d+) life$/i.exec(s))) {
      // Colossal Plow : « add {W}{W}{W} and you gain 3 life ».
      result.effects.push({ type: "mana", mana: [...m[1]!.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!) });
      result.effects.push({ type: "life", who: "you", amount: parseInt(m[2]!, 10) });
    } else if (/^until end of turn, you don't lose this mana as steps and phases end$/i.test(s)) {
      const last = [...result.effects].reverse().find((e) => e.type === "mana");
      if (!last || last.type !== "mana") result.unknown.push(sentence);
      else last.persist = true;
    } else if ((m = new RegExp(`^(?:you )?draw ${NUM} cards?$`, "i").exec(s))) {
      result.effects.push({ type: "draw", who: "you", count: amount(m[1]!) });
    } else if ((m = new RegExp(`^target player draws ${NUM} cards?$`, "i").exec(s))) {
      result.effects.push({ type: "draw", who: { target: target({ label: "joueur", player: true }) }, count: amount(m[1]!) });
    } else if (/^exile up to two target cards from a single graveyard$/i.test(s)) {
      // Unlicensed Hearse : deux cartes au plus, gardées « avec » la source (elles servent à sa force et son endurance).
      for (let i = 0; i < 2; i++) {
        const t = target({ label: "carte d'un cimetière", graveyard: { types: [], whose: "any" }, upTo: true });
        result.effects.push({ type: "exile", target: t, withSource: true });
      }
    } else if ((m = /^destroy target (.+?) and target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
      // Hull Breach : « Destroy target artifact and target enchantment. » (deux cibles distinctes, toutes deux détruites).
      for (const part of [m[1]!, m[2]!]) {
        const filter = parsePermanentFilter(part)!;
        result.effects.push({ type: "destroy", target: target({ label: permanentLabel(filter), permanent: filter }) });
      }
    } else if ((m = /^(destroy|exile) (up to one )?(other )?target (.+)$/i.exec(s))) {
      // Palace Jailer : « exile target creature an opponent controls until an opponent becomes the monarch ».
      const untilMonarch = /^exile/i.test(m[1]!) && / until an opponent becomes the monarch$/i.test(m[4]!);
      // Mysterious Limousine : « exile up to one other target creature until ~ leaves the battlefield ».
      const untilLeaves = /^exile/i.test(m[1]!) && / until ~ leaves the battlefield$/i.test(m[4]!);
      // The Spear of Bashenga : « destroy target tapped nonland permanent that player controls » (le joueur attaqué).
      const eventPlayer = / that player controls$/i.test(m[4]!);
      const filter = parsePermanentFilter(m[4]!.replace(/ until an opponent becomes the monarch$/i, "").replace(/ until ~ leaves the battlefield$/i, "").replace(/ that player controls$/i, ""));
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { upTo: true } : {}), ...(m[3] ? { another: true } : {}), ...(eventPlayer ? { eventPlayer: true } : {}) });
      result.effects.push(m[1]!.toLowerCase() === "destroy" ? { type: "destroy", target: t } : { type: "exile", target: t, ...(untilMonarch ? { untilMonarch: true } : {}), ...(untilLeaves ? { untilLeaves: true } : {}) });
    } else if (/^if a creature is put into exile this way, return each other card exiled with ~ to the battlefield under its owner's control$/i.test(s)) {
      // Mysterious Limousine : les autres cartes exilées par cette source reviennent si une créature vient d'être exilée.
      result.effects.push({ type: "returnExiledWith" });
    } else if (
      (m = new RegExp(`^up to ${NUM} target (.+?) gains? (.+?) until end of turn$`, "i").exec(s)) &&
      typeof amount(m[1]!) === "number" &&
      parsePermanentFilter(m[2]!) &&
      keywordList(m[3]!).length > 0 &&
      keywordList(m[3]!).every((k) => KEYWORD_HELP[k])
    ) {
      // Invisible Force Field : « Up to four target permanents you control gain indestructible until end of turn. » (autant de cibles facultatives, toutes différentes).
      const filter = parsePermanentFilter(m[2]!.replace(/^(permanent|creature|artifact|enchantment|land)s\b/i, "$1"))!;
      for (let i = 0; i < (amount(m[1]!) as number); i++) {
        const t = target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true });
        result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[3]!) });
      }
    } else if (
      (m = /^(up to one |another )?target (.+?) (?:gets ([+-]\d+)\/([+-]\d+)(?: and gains (.+?))?|gains (.+?)) until (end of turn|your next turn)$/i.exec(s)) &&
      keywordList(m[5] ?? m[6] ?? "").every((k) => KEYWORD_HELP[k]) &&
      // Un bonus de force ne va qu'à une créature ; des mots-clés seuls, à tout permanent (Tamiyo's Safekeeping).
      (m[3] ? parsePermanentFilter(m[2]!)?.types.includes("creature") : !!parsePermanentFilter(m[2]!))
    ) {
      const filter = parsePermanentFilter(m[2]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1] ?? "") ? { upTo: true } : {}), ...(/another/i.test(m[1] ?? "") ? { another: true } : {}) });
      result.effects.push({
        type: "pumpTarget",
        target: t,
        power: m[3] ? parseInt(m[3], 10) : 0,
        toughness: m[4] ? parseInt(m[4], 10) : 0,
        keywords: m[5] ?? m[6] ? keywordList(m[5] ?? m[6]!) : [],
        ...(/next turn/i.test(m[7]!) ? { untilNextTurn: true } : {}),
        ...(pumpX ? { x: pumpX } : {}),
      });
    } else if (
      (m = /^(up to one |another )?target (.+?) (?:gets ([+-]\d+)\/([+-]\d+) and )?can't be blocked this turn$/i.exec(s)) &&
      parsePermanentFilter(m[2]!)?.types.includes("creature")
    ) {
      // « Target creature can't be blocked this turn », « Target creature with power 2 or less gets +1/+0 and can't be blocked this turn ».
      const filter = parsePermanentFilter(m[2]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1] ?? "") ? { upTo: true } : {}), ...(/another/i.test(m[1] ?? "") ? { another: true } : {}) });
      result.effects.push({ type: "pumpTarget", target: t, power: m[3] ? parseInt(m[3], 10) : 0, toughness: m[4] ? parseInt(m[4], 10) : 0, keywords: [CANT_BE_BLOCKED], ...(pumpX ? { x: pumpX } : {}) });
    } else if ((m = new RegExp(`^you gain ${NUM} life and draw ${NUM} cards?$`, "i").exec(s))) {
      result.effects.push({ type: "life", who: "you", amount: amount(m[1]!) }, { type: "draw", who: "you", count: amount(m[2]!) });
    } else if ((m = new RegExp(`^put ${NUM} cards from your hand on top of your library in any order$`, "i").exec(s))) {
      // « Draw three cards, then put two cards… » : la pioche se fait avant le choix.
      const prev = result.effects.at(-1);
      if (prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number") {
        result.effects.pop();
        result.effects.push({ type: "handToTop", count: amount(m[1]!) as number, drawFirst: prev.count });
      } else result.effects.push({ type: "handToTop", count: amount(m[1]!) as number });
    } else if (/^shuffle it into its owner's library$/i.test(s)) {
      result.effects.push({ type: "shuffleEventCard" });
    } else if ((m = /^(?:you may )?put (an?|any number of) (?:(\w+) )?creature cards? (with lesser power )?from your hand onto the battlefield( tapped and attacking)?$/i.exec(s))) {
      // Soulstoke (« an Elemental creature card »), Last March (« any number of creature cards »), Shadowfax (« with lesser power … tapped and attacking »).
      const any = /^any/i.test(m[1]!);
      const prev = result.effects.at(-1);
      // Last March : « Draw cards equal to …, then put any number … » : la pioche se fait avant le choix.
      const drawFirst = any && prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({
        type: "putFromHand",
        ...(m[2] ? { subtype: m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() } : {}),
        ...(drawFirst !== undefined ? { drawFirst } : {}),
        haste: false,
        sacrificeAtEnd: false,
        ...(any ? { any: true } : {}),
        ...(m[3] ? { lesserPower: true } : {}),
        ...(m[4] ? { attacking: true } : {}),
      });
    } else if ((m = /^you may cast a spell with mana value (\w+) or less from your hand without paying its mana cost$/i.exec(s)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
      // Rishkar's Expertise : la pioche se fait avant le choix (les cartes piochées peuvent être lancées).
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({ type: "castFromHandFree", maxMv: amount(m[1]!) as number, ...(drawFirst !== undefined ? { drawFirst } : {}) });
    } else if (/^you may put a land card from your hand onto the battlefield$/i.test(s)) {
      // Growth Spiral : la pioche se fait avant le choix du terrain.
      const prev = result.effects.at(-1);
      const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
      if (drawFirst !== undefined) result.effects.pop();
      result.effects.push({ type: "putFromHand", land: true, ...(drawFirst !== undefined ? { drawFirst } : {}), haste: false, sacrificeAtEnd: false });
    } else if ((m = /^you may play (an|one|two|three) additional lands? this turn$/i.exec(s))) {
      result.effects.push({ type: "extraLand", count: m[1]!.toLowerCase() === "an" ? 1 : (NUMBER_WORDS[m[1]!.toLowerCase()] ?? 1) });
    } else if (/^that creature gains haste until end of turn$/i.test(s) && result.effects.at(-1)?.type === "putFromHand") {
      (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).haste = true;
    } else if (/^sacrifice it at the beginning of the next end step$/i.test(s) && result.effects.at(-1)?.type === "putFromHand") {
      (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).sacrificeAtEnd = true;
    } else if (
      (m = /^choose (target .+ card in your graveyard)$/i.exec(s)) &&
      parseGraveyardTarget(m[1]!) &&
      /^if you haven't cast a spell this turn, you may cast that card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
      /^if you do, you can't cast additional spells this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
    ) {
      // Conduit of Worlds : la carte se lance (en payant son coût) si aucun sort n'a été lancé ce tour, et ce sera le seul.
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "castFromGraveyardAlone", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      followUps.push(/^if you haven't cast a spell this turn, you may cast that card$/i, /^if you do, you can't cast additional spells this turn$/i);
    } else if (
      (m = /^choose (target .+ card in your graveyard)$/i.exec(s)) &&
      parseGraveyardTarget(m[1]!) &&
      /^you may cast that card this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "castFromGraveyardTurn", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      followUps.push(/^you may cast that card this turn$/i);
    } else if ((m = /^you may play (target \w+ card from your graveyard) without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
      const filter = parseGraveyardTarget(m[1]!)!;
      result.effects.push({ type: "playFromGraveyard", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
    } else if ((m = /^until end of turn, each (legendary )?((?:creature|artifact|enchantment|land|planeswalker|instant|sorcery) )?card in your graveyard gains "you may (play|cast) ~ from your graveyard\.?"$/i.exec(s))) {
      const filter: GraveyardFilter = { types: m[2] ? [m[2].trim().toLowerCase()] : [], whose: "you", ...(m[1] ? { legendary: true } : {}) };
      result.effects.push({ type: "graveyardPlayable", filter, lands: m[3]!.toLowerCase() === "play" });
    } else if (/^put a \+1\/\+1 counter on ~ for each permanent destroyed this way$/i.test(s) && result.effects.at(-1)?.type === "destroyAll") {
      (result.effects.at(-1) as Extract<Effect, { type: "destroyAll" }>).countersOnSelf = true;
    } else if (
      /^you may sacrifice a creature$/i.test(s) &&
      (m = new RegExp(`^if you do, return that card to the battlefield under its owner's control with ${NUM} \\+1/\\+1 counters on it( and you become the monarch)?\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))
    ) {
      result.effects.push({ type: "sacrificeReturn", counters: amount(m[1]!) as number, monarch: !!m[2] });
      followUps.push(/^if you do, return that card to the battlefield under its owner's control with .+$/i);
    } else if (/^search your library for a creature card that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value$/i.test(s)) {
      result.effects.push({ type: "searchSharingType", mvPlus: 1 });
      followUps.push(/^put that card onto the battlefield$/i, /^shuffle$/i);
    } else if (/^choose a creature type$/i.test(s) && sentences.indexOf(sentence) === 0) {
      // Haunting Voyage : le type est choisi en lançant le sort (`chosenType`).
    } else if ((m = new RegExp(`^return (up to )?${NUM} creature cards of that type from your graveyard to the battlefield$`, "i").exec(s))) {
      result.effects.push({ type: "returnCards", count: amount(m[2]!) as number, chosenType: true });
      if (/^if (?:this spell|~) was foretold, return all creature cards of that type from your graveyard to the battlefield instead\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
        (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).allIfForetold = true;
        followUps.push(/^if (?:this spell|~) was foretold, return all creature cards of that type from your graveyard to the battlefield instead$/i);
      }
    } else if (/^target player draws X cards and loses X life, where X is the number of creatures they control of the chosen type$/i.test(s)) {
      // Pact of the Serpent : le type est choisi en lançant le sort.
      const t = target({ label: "joueur", player: true });
      const x = { q: { chosenTypeOf: t } } as const;
      result.effects.push({ type: "draw", who: { target: t }, count: x }, { type: "life", who: { target: t }, amount: { ...x, negative: true } });
    } else if (/^cast (?:this spell|~) only during combat on an opponent's turn$/i.test(s)) {
      result.castOnly = "opponentCombat";
    } else if (/^cast (?:this spell|~) only before the combat damage step$/i.test(s)) {
      result.castOnly = "beforeCombatDamage";
    } else if (/^at the beginning of the next end step, destroy that creature if it attacked this turn$/i.test(s) && result.targets.length > 0) {
      result.effects.push({ type: "delayedDestroyTarget", target: result.targets.length - 1, ifAttacked: true });
    } else if ((m = /^(?:that creature|it) can't be the target of spells or abilities your opponents control this turn$/i.exec(s)) && result.targets.length > 0) {
      result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [OPPONENT_UNTARGETABLE] });
    } else if ((m = /^target (.+?) can't be the target of spells or abilities your opponents control this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Vines of Vastwood : seuls le lanceur et ses coéquipiers peuvent encore la cibler (« your opponents » : ceux du lanceur).
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "pumpTarget", target: target({ label: permanentLabel(filter), permanent: filter }), power: 0, toughness: 0, keywords: [OPPONENT_UNTARGETABLE] });
    } else if (/^return up to X target artifact and\/or non-Aura enchantment cards each with mana value X or less from your graveyard to the battlefield$/i.test(s)) {
      // Dance of the Manse : les cartes sont choisies à la résolution.
      result.effects.push({ type: "returnCards", count: "X", permanents: true, upTo: true });
    } else if (/^if X is 6 or more, those permanents are 4\/4 creatures in addition to their other types$/i.test(s) && result.effects.at(-1)?.type === "returnCards") {
      (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).bigX = true;
    } else if (/^return X target creature cards from your graveyard to the battlefield$/i.test(s)) {
      // Wake the Dead : les X cartes sont choisies à la résolution.
      result.effects.push({ type: "returnCards", count: "X" });
    } else if (/^sacrifice those creatures at the beginning of the next end step$/i.test(s) && result.effects.at(-1)?.type === "returnCards") {
      (result.effects.at(-1) as Extract<Effect, { type: "returnCards" }>).sacrificeAtEnd = true;
    } else if (/^each player exiles all creature cards from their graveyard$/i.test(s)) {
      result.effects.push({ type: "livingDeath" });
      followUps.push(/^sacrifices all creatures they control$/i, /^puts all cards they exiled this way onto the battlefield$/i);
    } else if ((m = /^(up to one )?target player puts all the cards from their graveyard on the bottom of their library in a random order$/i.exec(s))) {
      result.effects.push({ type: "graveyardToBottom", who: { target: target({ label: "joueur", player: true, ...(m[1] ? { upTo: true } : {}) }) } });
    } else if ((m = /^its controller creates (.+)$/i.exec(s)) && parseToken(m[1]!.replace(/^an? /i, "")) && result.targets.length > 0) {
      result.effects.push({ type: "tokenForController", target: result.targets.length - 1, token: parseToken(m[1]!.replace(/^an? /i, ""))! });
    } else if (
      (m = new RegExp(`^(look at|reveal) the top ${NUM} cards of your library$`, "i").exec(s)) &&
      typeof amount(m[2]!) === "number" &&
      (picked = parseDigPicks(sentences.slice(sentences.indexOf(sentence) + 1)))
    ) {
      // Ingenious Smith, Wakanda Forever! : des prises facultatives d'un type donné, le reste dessous ou au cimetière.
      result.effects.push({ type: "digPicks", count: amount(m[2]!) as number, reveal: /^reveal/i.test(m[1]!), picks: picked.picks, rest: picked.rest });
      for (const used of sentences.slice(sentences.indexOf(sentence) + 1, sentences.indexOf(sentence) + 1 + picked.used)) {
        followUps.push(new RegExp(`^${escapeRe(used.replace(/\.$/, ""))}$`, "i"));
      }
    } else if (
      (m = new RegExp(`^you may put an? ${CARD_TYPE_LIST} card from among the milled cards into your hand$`, "i").exec(s)) &&
      result.effects.at(-1)?.type === "mill"
    ) {
      // T'Chaka : « mill three cards, then you may put an artifact or land card from among the milled cards into your hand ».
      result.effects.push({ type: "takeMilled", types: cardTypeList(m[1]!) });
    } else if (
      (m = new RegExp(`^(look at|reveal) the top ${NUM} cards of your library$`, "i").exec(s)) &&
      (dig = new RegExp(`^put (${NUM}|any number) of (them|legendary cards from among them) into your hand and the rest (on the bottom of your library in (?:any|a random) order|into your graveyard)\\.?$`, "i").exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))
    ) {
      // Stock Up, Dihada −3 : regarder les N cartes du dessus, en prendre quelques-unes, le reste dessous ou au cimetière.
      const count = amount(m[2]!);
      const take = /^any number$/i.test(dig[1]!) ? "any" : amount(dig[1]!);
      if (typeof count !== "number" || (take !== "any" && typeof take !== "number")) {
        result.unknown.push(sentence);
        continue;
      }
      // (NUM a sa propre parenthèse : dig[2])
      const rest = /graveyard/i.test(dig[4]!) ? "graveyard" : "bottom";
      result.effects.push({ type: "digTop", count, take, reveal: /^reveal/i.test(m[1]!), rest, ...(/legendary/i.test(dig[3]!) ? { legendary: true } : {}) });
      followUps.push(/^put (?:.+) into your hand and the rest (?:on the bottom of your library in (?:any|a random) order|into your graveyard)$/i);
    } else if (
      (m = /^look at the top (three|\d+) cards of your library$/i.exec(s)) &&
      /^put one of them into your hand, put one of them on the bottom of your library, and exile one of them\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      // Expressive Iteration : une carte en main, une dessous, une exilée.
      result.effects.push({ type: "lookSplit", count: amount(m[1]!) as number });
      followUps.push(/^put one of them into your hand, put one of them on the bottom of your library, and exile one of them$/i);
    } else if (
      (m = /^if there is an? (instant|sorcery|creature|land|artifact|enchantment) card and an? (instant|sorcery|creature|land|artifact|enchantment) card in your graveyard, instead put two of them into your hand and the rest on the bottom of your library in any order$/i.exec(s)) &&
      result.effects.at(-1)?.type === "digTop"
    ) {
      (result.effects.at(-1) as Extract<Effect, { type: "digTop" }>).takeIf = { types: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], take: 2 };
    } else if (/^create a treasure token for each card put into your graveyard this way$/i.test(s) && result.effects.at(-1)?.type === "digTop") {
      (result.effects.at(-1) as Extract<Effect, { type: "digTop" }>).treasurePerRest = true;
    } else if ((m = new RegExp(`^reveal the top ${NUM} cards of your library$`, "i").exec(s)) && /^put a land card from among them onto the battlefield and the rest into your graveyard\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "revealLandRestGraveyard", count: amount(m[1]!) as number });
      followUps.push(/^put a land card from among them onto the battlefield and the rest into your graveyard$/i);
    } else if (/^target opponent chooses a permanent they control at random and sacrifices it$/i.test(s)) {
      result.effects.push({ type: "randomSacrificeLoop", player: target({ label: "adversaire", player: true, opponent: true }) });
      followUps.push(/^if a nonland permanent is sacrificed this way, repeat this process$/i);
    } else if (
      (m = /^(target creature you control|it) deals damage equal to its power to target (creature .+)$/i.exec(s)) &&
      parsePermanentFilter(m[2]!) &&
      (m[1]!.toLowerCase() !== "it" || lastFightable() >= 0)
    ) {
      // Rabid Bite, Nature's Way, Ram Through : la créature inflige des blessures égales à sa force, sans riposte.
      const fb = parsePermanentFilter(m[2]!)!;
      let a: number;
      if (m[1]!.toLowerCase() === "it") a = lastFightable();
      else {
        const fa = parsePermanentFilter("creature you control")!;
        a = target({ label: permanentLabel(fa), permanent: fa });
      }
      result.effects.push({ type: "bite", a, b: target({ label: permanentLabel(fb), permanent: fb }) });
    } else if (/^if the creature you control has trample, excess damage is dealt to that creature's controller instead$/i.test(s) && result.effects.at(-1)?.type === "bite") {
      (result.effects.at(-1) as Extract<Effect, { type: "bite" }>).trampleExcess = true;
    } else if ((m = /^target (creature you control) fights (up to one )?target (creature .+)$/i.exec(s)) && parsePermanentFilter(m[3]!)) {
      // Smell Fear : « Target creature you control fights up to one target creature you don't control. »
      const fa = parsePermanentFilter(m[1]!)!;
      const fb = parsePermanentFilter(m[3]!)!;
      const a = target({ label: permanentLabel(fa), permanent: fa });
      result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(fb), permanent: fb, ...(m[2] ? { upTo: true } : {}) }) });
    } else if (
      (m = /^(?:target (.+?) (must be blocked) this turn if able|all creatures able to block target (.+?) this turn do so|target (.+?) (blocks) this turn if able)$/i.exec(s)) &&
      parsePermanentFilter(m[1] ?? m[3] ?? m[4]!)?.types.includes("creature")
    ) {
      // Irresistible Prey : « Target creature must be blocked this turn if able » ; « All creatures able to block target creature this turn do so ».
      const filter = parsePermanentFilter(m[1] ?? m[3] ?? m[4]!)!;
      const t = target({ label: permanentLabel(filter), permanent: filter });
      const keyword = m[2] ? MUST_BE_BLOCKED : m[3] ? ALL_MUST_BLOCK : BLOCKS_EACH_COMBAT;
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: [keyword] });
    } else if ((m = /^target (creature) blocks ~ this turn if able$/i.exec(s))) {
      // Tangle Angler : une exigence de blocage (509.1c).
      const f = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "forceBlock", target: target({ label: permanentLabel(f), permanent: f }) });
    } else if ((m = /^(?:then )?it fights target (creature.*)$/i.exec(s)) && lastFightable() >= 0 && parsePermanentFilter(m[1]!)) {
      const filter = parsePermanentFilter(m[1]!)!;
      const a = lastFightable();
      result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(filter), permanent: filter }) });
    } else if ((m = /^when the creature an opponent controls dies this turn,( if you control your commander,)? you become the monarch$/i.exec(s)) && result.effects.at(-1)?.type === "fight") {
      result.effects.push({ type: "monarchIfDies", target: (result.effects.at(-1) as Extract<Effect, { type: "fight" }>).b, ifCommander: !!m[1] });
    } else if ((m = /^for each opponent, exile up to one target (.+?) that player controls( with mana value \d+ or (?:greater|less))?$/i.exec(s)) && parsePermanentFilter(m[1]! + (m[2] ?? ""))) {
      const draw = /^for each permanent exiled this way, its controller draws a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
      const filter: PermanentFilter = { ...parsePermanentFilter(m[1]! + (m[2] ?? ""))!, controller: "notYou" };
      result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), draw });
      if (draw) followUps.push(/^for each permanent exiled this way, its controller draws a card$/i);
    } else if (/^exile ~$/i.test(s) && /^return it to the battlefield under its owner's control\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      // Kimoyo Beads : la source s'exile puis revient (un nouvel objet).
      result.effects.push({ type: "blinkSelf" });
      followUps.push(/^return it to the battlefield under its owner's control$/i);
    } else if (/^exile ~$/i.test(s)) {
      result.exileSelf = true;
    } else if (
      // Nykthos : « Choose a color. Add an amount of mana of that color equal to your devotion to that color. » (la couleur est choisie à l'activation).
      /^choose a color$/i.test(s) &&
      /^add an amount of mana of that color equal to your devotion to that color\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
    ) {
      result.effects.push({ type: "manaPer", mana: "any", amount: { q: { devotionToChosen: true } } });
      followUps.push(/^add an amount of mana of that color equal to your devotion to that color$/i);
    } else if ((m = /^until your next turn, (.+)$/i.exec(s)) && m[1]!.split(/,? and |, /).every((p) => /^(your life total can't change|you gain protection from (?:everything|each opponent))$/i.test(p.trim()))) {
      result.effects.push({
        type: "playerUntilNextTurn",
        lifeCantChange: /life total can't change/i.test(m[1]!),
        protection: /protection from everything/i.test(m[1]!),
        ...(/protection from each opponent/i.test(m[1]!) ? { protectionFromOpponents: true } : {}),
      });
    } else if ((m = /^(?:all|each) (.+?) phases? out$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "phaseOutAll", filter });
    } else if ((m = /^any number of target (.+?) phase out$/i.exec(s))) {
      // Clever Concealment : « Any number of target nonland permanents you control phase out. » (choisies en lançant le sort, 601.2c).
      const filter = parsePermanentFilter(m[1]!.replace(/^(permanent|creature|artifact|enchantment)s\b/i, "$1").replace(/^(nonland permanent)s\b/i, "$1"));
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true }), fromIndex: true });
    } else if ((m = /^(up to one )?target (.+?) phases out$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    } else if ((m = /^gain control of (target|all) (.+?)( until end of turn)?$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
      const filter = parsePermanentFilter(m[2]!)!;
      result.effects.push({
        type: "takeControl",
        ...(m[1]!.toLowerCase() === "target" ? { target: target({ label: permanentLabel(filter), permanent: filter }) } : { filter }),
        ...(m[3] ? { untilEndOfTurn: true } : {}),
      });
    } else if ((m = /^untap target (.+?) and gain control of it until end of turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Word of Seizing, Threaten.
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "takeControl", target: target({ label: permanentLabel(filter), permanent: filter }), untilEndOfTurn: true, untap: true });
    } else if (/^untap (?:them|it|that creature|that permanent|those permanents|those creatures)$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
      (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).untap = true;
    } else if (/^(?:they|it|that creature) gains? haste until end of turn$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
      (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).haste = true;
    } else if ((m = /^(destroy|exile) (?:all|each) (.+)$/i.exec(s))) {
      const filter = parsePermanentFilter(m[2]!.replace(/^(\w+) and (\w+)$/, "$1 or $2"));
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: m[1]!.toLowerCase() === "destroy" ? "destroyAll" : "exileAll", filter });
    } else if ((m = /^return (?:each|all) (.+?) to (?:its|their) owners?'s? hands?$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "bounceAll", filter });
    } else if ((m = /^return an? (.+?) you control to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "bounceOwnChoose", filter: { ...parsePermanentFilter(m[1]!)!, controller: "you" } });
    } else if ((m = /^return target (.+?) to its owner's hand$/i.exec(s))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter }) });
    } else if ((m = new RegExp(`^~ deals ${NUM} damage to each creature target player controls$`, "i").exec(s))) {
      result.effects.push({ type: "damageCreaturesOf", target: target({ label: "joueur", player: true }), amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^~ deals ${NUM} damage to each (opponent|player|creature)$`, "i").exec(s))) {
      const who = ({ opponent: "opponents", player: "players", creature: "creatures" } as const)[
        m[2]!.toLowerCase() as "opponent" | "player" | "creature"
      ];
      result.effects.push({ type: "damageEach", who, amount: amount(m[1]!) });
    } else if ((m = /^(?:~|it) deals that much damage to target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
      // Questing Beast : « it deals that much damage to target planeswalker that player controls » (le joueur blessé, autant que les blessures de l'événement).
      const filter = parsePermanentFilter(m[1]!)!;
      result.effects.push({ type: "damage", target: target({ label: permanentLabel(filter), permanent: filter, eventPlayer: true }), amount: "event" });
    } else if ((m = new RegExp(`^(?:~|it) deals ${NUM} damage to (.+?)(?: and you gain ${NUM} life)?$`, "i").exec(s))) {
      // Eiganjo (canalisation) : « It deals 4 damage to target attacking or blocking creature » (« it » : la carte défaussée).
      const spec = damageTarget(m[2]!);
      if (!spec) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "damage", target: target(spec), amount: amount(m[1]!) });
      // Dread Presence : « ~ deals 2 damage to any target and you gain 2 life ».
      if (m[3]) result.effects.push({ type: "life", who: "you", amount: amount(m[3]) });
    } else if ((m = new RegExp(`^you gain ${NUM} life$`, "i").exec(s))) {
      result.effects.push({ type: "life", who: "you", amount: amount(m[1]!) });
    } else if ((m = new RegExp(`^(?:you )?lose ${NUM} life$`, "i").exec(s))) {
      const n = amount(m[1]!);
      result.effects.push({ type: "life", who: "you", amount: n === "X" ? "-X" : -(n as number) });
    } else if ((m = new RegExp(`^each opponent loses ${NUM} life$`, "i").exec(s))) {
      const n = amount(m[1]!);
      result.effects.push({ type: "life", who: "opponents", amount: n === "X" ? "-X" : -(n as number) });
    } else if ((m = new RegExp(`^target (player|opponent) (gains|loses) ${NUM} life$`, "i").exec(s))) {
      const n = amount(m[3]!);
      const t = target(playerTarget(m[1]!));
      const loses = m[2]!.toLowerCase() === "loses";
      result.effects.push({ type: "life", who: { target: t }, amount: loses ? (n === "X" ? "-X" : -(n as number)) : n });
    } else if ((m = new RegExp(`^target player creates ${NUM} (tapped )?(Treasure|Food|Clue|Blood|Vibranium) tokens?$`, "i").exec(s))) {
      const name = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name, count: amount(m[1]!), tapped: !!m[2], who: { target: target({ label: "joueur", player: true }) } });
    } else if ((m = /^create a token that's a copy of target (.+?)(?:, except (.+))?$/i.exec(s)) && parsePermanentFilter(m[1]!) && (!m[2] || parseCopyExcept(m[2]) !== null)) {
      // Quantum Misalignment : « …, except it isn't legendary ».
      const filter = parsePermanentFilter(m[1]!)!;
      const except = m[2] ? parseCopyExcept(m[2]) : undefined;
      result.effects.push({ type: "copyTarget", target: target({ label: permanentLabel(filter), permanent: filter }), ...(except ? { except } : {}) });
    } else if (/^put a shield counter on a creature you control$/i.test(s)) {
      result.effects.push({ type: "shieldCounter" });
    } else if ((m = /^(?:you )?create (?:a|an|one) (tapped )?(Treasure|Food|Clue|Blood|Vibranium) tokens? and (?:a|an) (.+? tokens?(?: with .+)?)$/i.exec(s)) && parseToken(m[3]!)) {
      // Reckoner Bankbuster : « create a Treasure token and a 1/1 colorless Pilot creature token with "…" ».
      const name = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name, count: 1, tapped: !!m[1] }, { type: "token", count: 1, token: parseToken(m[3]!)!, tapped: false });
    } else if ((m = new RegExp(`^(?:you )?create ${NUM} (tapped )?(Treasure|Food|Clue|Blood|Vibranium) tokens?$`, "i").exec(s))) {
      const name = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
      result.effects.push({ type: "namedToken", name, count: amount(m[1]!), tapped: !!m[2] });
    } else if ((m = /^create (?:a|an|one) (tapped )?(X\/X .+? tokens?(?: with .+?)?), where X is (.+)$/i.exec(s)) && parseToken(m[2]!) && quantityOf(m[3]!, -1)) {
      // Shark Typhoon : « create an X/X blue Shark creature token with flying, where X is that spell's mana value ».
      result.effects.push({ type: "token", count: 1, token: parseToken(m[2]!)!, tapped: !!m[1], sizeX: quantityOf(m[3]!, -1)! });
    } else if ((m = /^create (?:a|an|one) (tapped )?(.+? tokens?) for each (.+)$/i.exec(s)) && parseToken(m[2]!) && parsePermanentFilter(m[3]!)) {
      result.effects.push({ type: "token", count: { perPermanent: parsePermanentFilter(m[3]!)! }, token: parseToken(m[2]!)!, tapped: !!m[1] });
    } else if ((m = /^(?:~|it) deals damage to (.+?) equal to (?:(twice|three times) )?the number of (.+)$/i.exec(s)) && damageTarget(m[1]!) && parsePermanentFilter(m[3]!)) {
      // Surgehacker Mech : « it deals damage equal to twice the number of Vehicles you control to target creature … ».
      result.effects.push({ type: "damage", target: target(damageTarget(m[1]!)!), amount: { perPermanent: parsePermanentFilter(m[3]!)!, ...(m[2] ? { times: /twice/i.test(m[2]) ? 2 : 3 } : {}) } });
    } else if ((m = /^(?:~|it) deals damage equal to (twice|three times) the number of (.+?) to (target .+)$/i.exec(s)) && damageTarget(m[3]!) && parsePermanentFilter(m[2]!)) {
      result.effects.push({ type: "damage", target: target(damageTarget(m[3]!)!), amount: { perPermanent: parsePermanentFilter(m[2]!)!, times: /twice/i.test(m[1]!) ? 2 : 3 } });
    } else if ((m = /^(?:~|it) deals damage equal to the number of (.+?) to (target .+)$/i.exec(s)) && damageTarget(m[2]!) && parsePermanentFilter(m[1]!)) {
      result.effects.push({ type: "damage", target: target(damageTarget(m[2]!)!), amount: { perPermanent: parsePermanentFilter(m[1]!)! } });
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each of up to ${NUM} target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && typeof amount(m[3]!) === "number") {
      // Katsumasa : « put a +1/+1 counter on each of up to three target noncreature artifacts » : autant de cibles facultatives.
      const filter = parsePermanentFilter(m[4]!)!;
      for (let i = 0; i < (amount(m[3]!) as number); i++) {
        result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true }), kind: m[2]!, count: amount(m[1]!) as number });
      }
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each (.+?) (target (?:player|opponent)) controls$`, "i").exec(s)) && parsePermanentFilter(m[3]!) && typeof amount(m[1]!) === "number") {
      // Collective Effort : « Put a +1/+1 counter on each creature target player controls. »
      const filter = parsePermanentFilter(m[3]!)!;
      result.effects.push({ type: "counterAll", filter, kind: m[2]!, count: amount(m[1]!) as number, player: target(playerTarget(m[4]!)) });
    } else if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on (target|each) (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!)) {
      const filter = parsePermanentFilter(m[4]!)!;
      const count = amount(m[1]!) as number;
      if (m[3]!.toLowerCase() === "each") result.effects.push({ type: "counterAll", filter, kind: m[2]!, count });
      else result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter }), kind: m[2]!, count });
    } else if ((m = /^[Cc]reate (?:a|an|one) (\d+\/\d+) ([A-Z][a-z]+) creature token that's all colors$/.exec(s)) && parseToken(`${m[1]!} white ${m[2]!} creature token`)) {
      // Planewide Celebration : « Create a 2/2 Citizen creature token that's all colors. »
      result.effects.push({ type: "token", count: 1, token: { ...parseToken(`${m[1]!} white ${m[2]!} creature token`)!, allColors: true, colors: ["W", "U", "B", "R", "G"] }, tapped: false });
    } else if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*), an? (legendary )?(.+ creature token(?: with .+)?) that's all colors$/.exec(s)) && parseToken(m[3]!)) {
      // Mechtitan Core : « create Mechtitan, a legendary 10/10 Construct artifact creature token with flying, … that's all colors ».
      result.effects.push({ type: "token", count: 1, token: { ...parseToken(m[3]!)!, name: m[1]!, allColors: true, colors: ["W", "U", "B", "R", "G"], ...(m[2] ? { legendary: true } : {}) }, tapped: false });
    } else if (
      /^when that token leaves the battlefield, return all cards exiled with ~ except ~ to the battlefield tapped under their owners' control$/i.test(s) &&
      result.effects.at(-1)?.type === "token"
    ) {
      const token = (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token;
      token.linkExile = true;
      token.abilities = [...(token.abilities ?? []), "When ~ leaves the battlefield, return all cards exiled with the permanent that created ~ to the battlefield tapped under their owners' control."];
    } else if (/^return all cards exiled with the permanent that created ~ to the battlefield tapped under their owners' control$/i.test(s)) {
      result.effects.push({ type: "returnLinkedExile" });
    } else if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*), an? (legendary )?(.+ creature token(?: with .+)?)$/.exec(s)) && parseToken(m[3]!)) {
      // Kari Zev : « create Ragavan, a legendary 2/1 red Monkey creature token ».
      result.effects.push({ type: "token", count: 1, token: { ...parseToken(m[3]!)!, name: m[1]!, ...(m[2] ? { legendary: true } : {}) }, tapped: false });
    } else if (
      (m = /^(.+?) (?:enters|enter|enter the battlefield|enters the battlefield) tapped and attacking$/i.exec(s)) &&
      result.effects.at(-1)?.type === "token" &&
      (/^(it|they|that token|those tokens)$/i.test(m[1]!) || (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token.name === m[1])
    ) {
      const last = result.effects.at(-1) as Extract<Effect, { type: "token" }>;
      last.tapped = true;
      last.attacking = true;
    } else if (/^exile (?:that token|those tokens|it|them) at end of combat$/i.test(s) && result.effects.at(-1)?.type === "token") {
      (result.effects.at(-1) as Extract<Effect, { type: "token" }>).exileEndOfCombat = true;
    } else if ((m = new RegExp(`^create ${NUM} (tapped )?(.+?)( that(?:'s| are) tapped and attacking)?$`, "i").exec(s))) {
      const token = parseToken(m[3]!);
      if (!token) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "token", count: amount(m[1]!), token, tapped: !!m[2] || !!m[4], ...(m[4] ? { attacking: true } : {}) });
    } else if ((m = /^counter target (?:(.+) )?spell( unless its controller pays ((?:\{[^}]+\})+))?$/i.exec(s))) {
      const spec = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
      if (!spec) {
        result.unknown.push(sentence);
        continue;
      }
      result.effects.push({ type: "counter", target: target({ label: spellLabel(spec), spell: spec }), ...(m[3] ? { unlessPay: m[3] } : {}) });
    } else {
      result.unknown.push(sentence);
    }
  }
  flushIf();
  // Une surveillance au milieu des effets (ni la première, ni la dernière) : le moteur ne sait pas interrompre la résolution à cet endroit.
  for (let i = result.effects.length - 2; i >= 0; i--) {
    const e = result.effects[i]!;
    if (e.type === "scry" && e.after) {
      result.effects.splice(i, 1);
      result.unknown.push(`Surveil ${e.count}.`);
    }
  }
  if (wheel) result.unknown.push("puts the cards in their hand on the bottom of their library");
  // « Draw …, then discard three cards » : la pioche se fait avant le choix des cartes à défausser.
  for (let i = result.effects.length - 1; i > 0; i--) {
    const e = result.effects[i]!;
    const prev = result.effects[i - 1]!;
    if (e.type === "discardChoose" && prev.type === "draw" && prev.who === "you" && !prev.ifControls) {
      e.drawFirst = prev.count;
      result.effects.splice(i - 1, 1);
    }
  }
  return result;
}

function parseSpellFilter(text: string): SpellFilter | null {
  const filter: SpellFilter = { types: [], notTypes: [] };
  for (const w of text.toLowerCase().replace(/,? or /g, ",").split(/,\s*/).filter(Boolean)) {
    if (w.startsWith("non") && [...CARD_TYPES, "instant", "sorcery"].includes(w.slice(3))) filter.notTypes.push(w.slice(3));
    else if ([...CARD_TYPES, "instant", "sorcery"].includes(w)) filter.types.push(w);
    else return null;
  }
  return filter;
}

function spellLabel(f: SpellFilter): string {
  const labels: Record<string, string> = {
    artifact: "d'artefact",
    creature: "de créature",
    enchantment: "d'enchantement",
    instant: "d'éphémère",
    sorcery: "de rituel",
    planeswalker: "de planeswalker",
    land: "de terrain",
    battle: "de bataille",
  };
  let label = "sort";
  if (f.types.length > 0) label += ` ${f.types.map((t) => labels[t]).join(" ou ")}`;
  if (f.notTypes.length > 0) label += ` non-${f.notTypes.map((t) => t).join(", non-")}`;
  return label;
}

function faceData(g: GameState, card: CardInstance): { typeLine: string; data: CardData | undefined } {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex];
  return { typeLine: face?.typeLine ?? data?.typeLine ?? "", data };
}

function hasTypes(typeLine: string, types: string[], notTypes: string[]): boolean {
  const t = typeLine.toLowerCase();
  const has = (type: string) => new RegExp(`\\b${type}\\b`).test(t);
  return (types.length === 0 || types.some(has)) && !notTypes.some(has);
}

/** Ce qu'il faut savoir d'un permanent pour le comparer à un filtre (aussi utilisé par l'interface). */
export interface PermanentFacts {
  typeLine: string;
  controllerId: PlayerId;
  /** Le propriétaire (filtre « you own »). */
  ownerId?: PlayerId;
  tapped: boolean;
  attacking: boolean;
  blocking: boolean;
  /** Force et endurance actuelles (pour « total power and toughness »). */
  power?: number;
  colors?: string[];
  toughness?: number;
  /** Changelin : a tous les types de créature (« target Elemental », « for each Elemental you control »). */
  changeling?: boolean;
  manaValue?: number;
  isToken?: boolean;
}

export function permanentMatches(facts: PermanentFacts, filter: PermanentFilter, casterId: PlayerId): boolean {
  if (filter.orVehicle && /\bVehicle\b/.test(facts.typeLine) && permanentMatches(facts, { ...filter, orVehicle: false, types: [], alsoTypes: undefined }, casterId)) return true;
  if (!hasTypes(facts.typeLine, filter.types, filter.notTypes)) return false;
  if (filter.alsoTypes?.some((t) => !hasTypes(facts.typeLine, [t], []))) return false;
  if (filter.controller === "you" && facts.controllerId !== casterId) return false;
  if (filter.controller === "notYou" && facts.controllerId === casterId) return false;
  if (filter.owner === "you" && facts.ownerId !== casterId) return false;
  if (filter.state === "tapped" && !facts.tapped) return false;
  if (filter.state === "untapped" && facts.tapped) return false;
  if (filter.state === "attacking" && !facts.attacking) return false;
  if (filter.state === "blocking" && !facts.blocking) return false;
  if (filter.state === "attackingOrBlocking" && !facts.attacking && !facts.blocking) return false;
  if (filter.maxTotalPT !== undefined && (facts.power ?? 0) + (facts.toughness ?? 0) > filter.maxTotalPT) return false;
  if (filter.notColors?.some((c) => facts.colors?.includes(c))) return false;
  if (filter.colors && !filter.colors.some((c) => facts.colors?.includes(c))) return false;
  if (filter.minPower !== undefined && (facts.power ?? 0) < filter.minPower) return false;
  if (filter.maxPower !== undefined && (facts.power ?? 0) > filter.maxPower) return false;
  if (filter.minToughness !== undefined && (facts.toughness ?? 0) < filter.minToughness) return false;
  if (filter.maxToughness !== undefined && (facts.toughness ?? 0) > filter.maxToughness) return false;
  if (filter.minManaValue !== undefined && (facts.manaValue ?? 0) < filter.minManaValue) return false;
  if (filter.maxManaValue !== undefined && (facts.manaValue ?? 0) > filter.maxManaValue) return false;
  const subtypeOk = (s: string) => new RegExp(`\\b${s}\\b`).test(facts.typeLine.split("—")[1] ?? "") || (!!facts.changeling && isCreatureSubtype(s) && /\b(Creature|Kindred|Tribal)\b/.test(facts.typeLine));
  if (filter.subtype && !subtypeOk(filter.subtype)) return false;
  if (filter.anySubtype && !filter.anySubtype.some(subtypeOk)) return false;
  if (filter.notSubtype && subtypeOk(filter.notSubtype)) return false;
  if (filter.legendary && !/\bLegendary\b/.test(facts.typeLine)) return false;
  if (filter.notSubtype && subtypeOk(filter.notSubtype)) return false;
  if (filter.nontoken && facts.isToken) return false;
  if (filter.token && facts.isToken === false) return false;
  return true;
}

export function spellMatches(typeLine: string, filter: SpellFilter): boolean {
  return hasTypes(typeLine, filter.types, filter.notTypes);
}

/** Le permanent correspond-il au filtre, du point de vue du lanceur ? */
export function matchesPermanent(g: GameState, card: CardInstance, filter: PermanentFilter, casterId: PlayerId): boolean {
  if (card.zone !== "battlefield") return false;
  if (filter.withKeyword && !hasKeyword(g, card, (filter.withKeyword.charAt(0).toUpperCase() + filter.withKeyword.slice(1)) as CombatKeyword)) return false;
  const st = stateOf(g, card);
  const stats = filter.maxTotalPT !== undefined || filter.minPower !== undefined || filter.maxPower !== undefined || filter.minToughness !== undefined || filter.maxToughness !== undefined ? creatureStats(g, card) : undefined;
  return permanentMatches(
    {
      ...(stats ?? {}),
      typeLine: card.faceDown ? "Creature" : cardTypeLine(g, card),
      changeling: !card.faceDown && ((st.changeling && !st.noPrinted) || st.keywords.includes("changeling")),
      colors: card.faceDown ? [] : st.colors,
      manaValue: card.faceDown ? 0 : (g.cardData[card.cardId]?.manaValue ?? 0),
      isToken: card.isToken,
      controllerId: card.controllerId,
      ownerId: card.ownerId,
      tapped: card.tapped,
      attacking: !!g.combat?.attackers[card.instanceId],
      blocking: !!g.combat?.blockers[card.instanceId],
    },
    filter,
    casterId,
  );
}

/**
 * La cible est-elle valable ? Une carte doit correspondre au filtre et ne
 * pas avoir la défense talismanique (ou la défense d'un adversaire).
 */
/** Un même objet ne peut pas être choisi deux fois pour un même « target » (115.3) : le message d'erreur, ou `null`. */
export function duplicateTargetError(specs: TargetSpec[], targets: Target[]): string | null {
  const seen = new Set<string>();
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    if (!specAt(specs, i)?.distinct) continue;
    const key = `${t.kind}:${t.id}`;
    if (seen.has(key)) return "Un même objet ne peut pas être choisi deux fois pour ce « jusqu'à ».";
    seen.add(key);
  }
  return null;
}

export function isLegalTarget(g: GameState, spec: TargetSpec, target: Target, casterId: PlayerId, sourceId?: string): boolean {
  if (target.kind === "player") {
    const p = g.players[target.id];
    if (!spec.player || !p || p.hasConceded) return false;
    if (!spec.choice && playerHasShroud(g, p.id)) return false;
    // Protection contre tout (Teferi's Protection) : ni ses propres sorts ni ceux des autres ne le ciblent.
    if (!spec.choice && playerProtectedFrom(g, p.id, casterId)) return false;
    if (!spec.choice && playerHasHexproof(g, p.id) && p.id !== casterId && !areTeammates(g, p.id, casterId)) return false;
    // Veil of Summer : « hexproof from blue and from black » : pas ciblé par les sorts et capacités adverses de ces couleurs.
    if (!spec.choice && p.hexproofFrom?.turn === g.turn.number && p.id !== casterId && !areTeammates(g, p.id, casterId)) {
      const from = sourceId ? g.cards[sourceId] : undefined;
      const fromPerm = from?.ability ? g.cards[from.ability.sourceId] : from;
      if (fromPerm && colorsOf(g, fromPerm).some((c) => p.hexproofFrom!.colors.includes(c))) return false;
    }
    if (spec.notOwner && sourceId) {
      const src = g.cards[sourceId];
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (perm && perm.ownerId === p.id) return false;
    }
    return !spec.opponent || (p.id !== casterId && !areTeammates(g, p.id, casterId));
  }
  const card = g.cards[target.id];
  if (!card || card.instanceId === sourceId) return false;
  if (spec.another && sourceId) {
    const src = g.cards[sourceId];
    if ((src?.ability ? src.ability.sourceId : sourceId) === card.instanceId) return false;
  }
  if (card.zone === "battlefield") {
    if (!spec.permanent || !matchesPermanent(g, card, spec.permanent, casterId)) return false;
    if (spec.crewedIt) {
      const src = sourceId ? g.cards[sourceId] : undefined;
      const perm = src?.ability ? g.cards[src.ability.sourceId] : src;
      if (!perm?.crewedBy?.includes(card.instanceId)) return false;
    }
    if (spec.eventPlayer && card.controllerId !== (sourceId ? g.cards[sourceId]?.ability?.eventPlayerId : undefined)) return false;
    if (hasKeyword(g, card, "Shroud")) return false;
    if (hasKeyword(g, card, "Hexproof") && card.controllerId !== casterId && !areTeammates(g, card.controllerId, casterId)) {
      return false;
    }
    // Vines of Vastwood : pas la cible des sorts et capacités des adversaires du joueur nommé.
    for (const k of grantedTo(g, card).keywords) {
      if (!k.startsWith(OPPONENT_UNTARGETABLE)) continue;
      const protectedFor = k.slice(OPPONENT_UNTARGETABLE.length);
      if (casterId !== protectedFor && !areTeammates(g, casterId, protectedFor)) return false;
    }
    // Protection contre une couleur : pas ciblé par les sorts et capacités de cette couleur.
    const src = sourceId ? g.cards[sourceId] : undefined;
    const srcPerm = src?.ability ? g.cards[src.ability.sourceId] : src;
    if (srcPerm && protectedFromObject(g, card, srcPerm, casterId)) return false;
    // Veil of Summer : « hexproof from blue » : pas ciblé par un sort ou une capacité bleu(e) d'un adversaire.
    if (srcPerm && card.controllerId !== casterId && !areTeammates(g, card.controllerId, casterId)) {
      const names: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
      const kws = grantedTo(g, card).keywords;
      if (colorsOf(g, srcPerm).some((c) => kws.includes(`hexproof from ${names[c]}`))) return false;
    }
    return true;
  }
  if (card.zone === "stack") {
    // Mister Fantastic : une capacité déclenchée (pas activée) que l'on contrôle.
    if (spec.triggeredAbility) return !!card.ability && !card.ability.activated && card.controllerId === casterId;
    if (!spec.spell || card.ability) return false;
    return spellMatches(faceData(g, card).typeLine, spec.spell);
  }
  if (card.zone === "graveyard") {
    const f = spec.graveyard;
    if (!f) return false;
    if (f.whose === "you" && card.ownerId !== casterId) return false;
    // « another » : pas la carte dont vient la capacité.
    if (f.another && sourceId && g.cards[sourceId]?.ability?.sourceId === card.instanceId) return false;
    const data = g.cardData[card.cardId];
    const typeLine = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
    if (f.types.length > 0 && !f.types.some((t) => new RegExp(`\\b${t}\\b`).test(typeLine))) return false;
    if (f.maxManaValue !== undefined && (data?.manaValue ?? 0) > f.maxManaValue) return false;
    if (f.legendary && !/\bLegendary\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return false;
    if (f.subtype && !typeLineHasCreatureType(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "", data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "", f.subtype)) return false;
    return true;
  }
  return false;
}

/** Les modes ont-ils des cibles (et se choisissent donc en lançant le sort ou en mettant la capacité sur la pile) ? */
/** Le nombre maximal de modes, selon que le lanceur contrôle un commandant. */
export function modesMax(modes: NonNullable<SpellEffects["modes"]>, controlsCommander: boolean): number {
  return controlsCommander && modes.maxWithCommander ? modes.maxWithCommander : modes.max;
}

export function modesTargeted(effects: SpellEffects | null | undefined): boolean {
  return !!effects?.modes?.list.some((m) => (m.targets?.length ?? 0) > 0);
}

/**
 * Les modes d'un sort se choisissent-ils en le lançant ? Oui s'ils ont des cibles,
 * un coût (Spree), ou dépendent d'un commandant contrôlé « as you cast » (Akroma's Will).
 */
export function modesAtCast(effects: SpellEffects | null | undefined): boolean {
  const modes = effects?.modes;
  return !!modes && (modesTargeted(effects) || modes.maxWithCommander !== undefined || modes.list.some((m) => m.cost) || !!effects?.escalate);
}

/** Le coût supplémentaire des modes choisis (Spree), « {2}{1} ». */
export function modesCost(effects: SpellEffects | null | undefined, chosen: number[] | undefined): string {
  const escalate = effects?.escalate?.mana ? effects.escalate.mana.repeat(Math.max(0, (chosen?.length ?? 0) - 1)) : "";
  return (chosen ?? []).map((i) => effects?.modes?.list[i]?.cost ?? "").join("") + escalate;
}

const TARGET_KEYS = ["target", "player", "permanent", "a", "b", "controllerOf"];

/** Décale les numéros de cible d'un effet (les cibles d'un mode passent après celles du sort). */
function offsetTargets<T>(value: T, offset: number): T {
  if (offset === 0 || !value || typeof value !== "object") return value;
  const copy: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const [k, v] of Object.entries(copy)) {
    if (TARGET_KEYS.includes(k) && typeof v === "number") copy[k] = v + offset;
    else if (v && typeof v === "object" && !Array.isArray(v) && k !== "filter" && k !== "token") copy[k] = offsetTargets(v, offset);
  }
  return copy as T;
}

/** Les effets et les cibles du sort avec ceux des modes choisis, dans l'ordre imprimé. */
export function flattenModes(effects: SpellEffects, chosen: number[] | undefined): SpellEffects {
  if (!effects.modes || !chosen) return effects;
  const targets = [...effects.targets];
  const list = [...effects.effects];
  for (const i of [...chosen].sort((a, b) => a - b)) {
    const mode = effects.modes.list[i];
    if (!mode) continue;
    const offset = targets.length;
    targets.push(...(mode.targets ?? []));
    list.push(...mode.effects.map((e) => offsetTargets(e, offset)));
  }
  return { ...effects, targets, effects: list };
}

/** Effets d'une carte sur sa face visible, s'il s'agit d'un éphémère ou d'un rituel. */
export function spellEffectsOf(g: GameState, card: CardInstance, faceIndex = card.faceIndex, alternative = card.alternative ?? false): SpellEffects | null {
  const data = g.cardData[card.cardId];
  if (!data) return null;
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  if (!/\b(Instant|Sorcery)\b/.test(typeLine)) return null;
  return flattenModes(parseSpellEffects(face?.oracleText ?? data.oracleText, face?.name ?? data.name, { alternative }), card.modes?.chosen);
}

/** Valeur d'un nombre d'effet, avec la valeur de X choisie au lancement. */
export function resolveAmount(
  a: Amount,
  x: number,
  eventAmount = 0,
  context: {
    dealt?: number;
    hand?: number;
    given?: number;
    devotion?: number;
    lost?: number;
    lostThisTurn?: number;
    count?: (filter: PermanentFilter, all: boolean) => number;
    quantity?: (q: Quantity) => number;
  } = {},
): number {
  if (typeof a === "object") {
    const v = "q" in a ? (context.quantity?.(a.q) ?? 0) * (a.times ?? 1) + (a.plus ?? 0) : (context.count?.(a.perPermanent, !!a.all) ?? 0) * (a.times ?? 1);
    return a.negative ? -v : v;
  }
  if (a === "dealt") return context.dealt ?? 0;
  if (a === "given") return context.given ?? 0;
  if (a === "devotion") return context.devotion ?? 0;
  if (a === "-devotion") return -(context.devotion ?? 0);
  if (a === "lost") return context.lost ?? 0;
  if (a === "-lostThisTurn") return -(context.lostThisTurn ?? 0);
  if (a === "hand") return context.hand ?? 0;
  if (a === "-hand") return -(context.hand ?? 0);
  if (a === "X") return x;
  if (a === "-X") return -x;
  if (a === "event") return eventAmount;
  if (a === "-event") return -eventAmount;
  return a;
}

/** Ce que le moteur sait faire d'une carte. */
export interface CardSupport {
  /** « full » : tout est automatique ; « partial » : une partie ; « manual » : à gérer à la main. */
  level: "full" | "partial" | "manual";
  /** Phrases ou capacités que le moteur n'applique pas. */
  unknown: string[];
}

const HANDLED_KEYWORDS = new Set([...COMBAT_KEYWORDS, "Flash", "Exploit", "Read ahead", "Evoke", "Changeling", "Rebound", "Cascade", "Myriad", "Foretell", "Improvise", "Flashback", "Convoke", "Disturb"].map((k) => k.toLowerCase()));

/** Ce que le moteur fait d'une ligne de texte d'un permanent. */
interface LineStatus {
  title: string;
  status: "auto" | "partial" | "manual";
  manual?: string[];
}

/** Ce qu'une aura enchante (« Enchant creature or planeswalker you control ») : la cible à choisir en la lançant. */
export function auraTarget(typeLine: string, oracleText: string): TargetSpec | null {
  if (!/\bAura\b/.test(typeLine)) return null;
  for (const raw of oracleText.split("\n")) {
    const m = /^enchant (.+)$/i.exec(raw.replace(/\([^)]*\)/g, "").trim());
    if (!m) continue;
    if (/^player$/i.test(m[1]!)) return { label: "joueur", player: true };
    if (/^opponent$/i.test(m[1]!)) return { label: "adversaire", player: true, opponent: true };
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { label: permanentLabel(filter), permanent: filter } : null;
  }
  return null;
}

/**
 * Capacités qui ne servent qu'à construire le deck (deux commandants, carte
 * non-créature qui peut être commandant) : la validation du deck les applique.
 */
const DECKBUILDING_LINES: [RegExp, string][] = [
  [/^Partner$/i, "Partenaire"],
  [/^Partner\s*[—–-]\s*[^.]+\.?$/i, "Partenaire"],
  [/^Friends forever$/i, "Amis pour toujours"],
  [/^Choose a Background$/i, "Choisissez un historique"],
  [/^Doctor's companion$/i, "Compagnon du Docteur"],
  [/^.+ can be your commander\.?$/i, "Peut être votre commandant"],
];

function permanentLineStatus(line: string, typeLine: string, name: string): LineStatus {
  for (const [re, title] of DECKBUILDING_LINES) if (re.test(line)) return { title, status: "auto" };
  // Rétrospective, perturbation : lancées depuis le cimetière par `castSpell` (`graveyardCast`).
  if (/^Flashback (?:\{[^}]+\})+$/i.test(line)) return { title: "Rétrospective", status: "auto" };
  if (/^Disturb (?:\{[^}]+\})+$/i.test(line)) return { title: "Perturbation", status: "auto" };
  if (/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/i.test(line)) return { title: "Lancer depuis le cimetière en défaussant une carte", status: "auto" };
  // « Partner with X » : la paire est vérifiée, mais la recherche du partenaire à l'arrivée reste à faire.
  if (/^Partner with [^.]+$/i.test(line)) {
    return { title: "Partenaire avec", status: "partial", manual: ["À l'arrivée, un joueur ciblé peut chercher le partenaire dans sa bibliothèque."] };
  }
  if (/^enchant /i.test(line) && auraTarget(typeLine, line)) return { title: "Aura", status: "auto" };
  if (printedEvoke(line)) return { title: "Évocation", status: "auto" };
  if (/^Kicker (?:\{[^}]+\})+$/i.test(line)) return { title: "Kicker", status: "auto" };
  // Toski : « This spell can't be countered. » (appliqué par `cantBeCountered`, qui lit le texte de la carte sur la pile).
  if (/^(?:This spell|~) can't be countered\.?$/i.test(line)) return { title: "Ne peut pas être contrecarré", status: "auto" };
  if (/^Suspend \d+\s*[—–-]\s*(?:\{[^}]+\})+$/i.test(line)) return { title: "Suspension", status: "auto" };
  if (/^(?:Mega)?morph\b/i.test(line) && morphInfo({ oracleText: line } as CardData)) return { title: "Morph", status: "auto" };
  if (/^Disguise\b/i.test(line) && morphInfo({ oracleText: line } as CardData)) return { title: "Déguisement", status: "auto" };
  const abilities = parsePermanentAbilities(line, name, typeLine);
  if (/^\{T\}: Add /.test(line) && manaOptions(typeLine, line).length > 0) return { title: "Capacité de mana", status: "auto" };
  if (/^(?:\w+ — )?\{T\}: For each color among permanents you control, add one mana of that color\.?$/.test(line)) return { title: "Capacité de mana", status: "auto" };
  // Reflecting Pool : le mana dépend de ce que les terrains du joueur pourraient produire.
  if (/^\{T\}: Add one mana of any (?:type|color) that a land (?:you control|an opponent controls) could produce\.?$/i.test(line)) return { title: "Capacité de mana", status: "auto" };
  // Chrome Mox : le mana dépend de la carte exilée avec l'empreinte.
  if (/^\{T\}: Add one mana of any of the exiled card's colors\.?$/i.test(line)) return { title: "Capacité de mana", status: "auto" };
  if (grantedManaAbility(line)) return { title: "Capacité de mana donnée", status: "auto" };
  if (manaTapEffect(line)) return { title: "Mana en plus", status: "auto" };
  if (abilities.triggers.length > 0) return { title: "Capacité déclenchée", status: "auto" };
  const activated = abilities.activated[0];
  if (activated) {
    const title = activated.equip ? "Équipement" : activated.cost.loyalty !== undefined ? "Capacité de loyauté" : activated.mana ? "Capacité de mana" : "Capacité activée";
    const { effects, unknown } = activated.effects;
    if (unknown.length === 0 && (effects.length > 0 || activated.effects.modes)) return { title, status: "auto" };
    // Le coût est payé par le moteur ; l'effet (ou une partie) reste à faire à la main.
    return { title, status: "partial", manual: unknown };
  }
  if (abilities.statics.length > 0) return { title: "Effet statique", status: "auto" };
  const title = /^(When|Whenever|At) /.test(line) ? "Capacité déclenchée" : /^[^"]*:/.test(line) ? "Capacité activée" : "Capacité";
  return { title, status: "manual" };
}

function faceSupport(typeLine: string, oracleText: string, name: string): { known: number; unknown: string[] } {
  if (/\b(Instant|Sorcery)\b/.test(typeLine)) {
    const parsed = parseSpellEffects(oracleText, name, { alternative: true });
    // Surcharge : le sort doit être géré avec et sans.
    const normal = parsed.overload ? parseSpellEffects(oracleText, name) : null;
    return {
      known: parsed.effects.length + (parsed.sacrifice ? 1 : 0) + (parsed.tapCost ? 1 : 0) + (parsed.alternativeCost ? 1 : 0) + (parsed.modes?.list.length ?? 0),
      unknown: normal ? [...new Set([...normal.unknown, ...parsed.unknown])] : parsed.unknown,
    };
  }
  let known = 0;
  const unknown: string[] = [];
  for (const raw of joinModes(oracleText).split("\n")) {
    const line = raw.replace(/\([^)]*\)/g, "").trim();
    if (!line) continue;
    const parts = line.split(/[,;]\s*/).map((p) => p.trim().toLowerCase());
    const isProtection = (p: string) => /^protection from (?:white|blue|black|red|green|each opponent|opponents)(?:,? and from (?:white|blue|black|red|green|each opponent|opponents))*$/.test(p);
    if (parts.every((p) => HANDLED_KEYWORDS.has(p) || isProtection(p) || parseWard(p))) {
      known++;
      continue;
    }
    const st = permanentLineStatus(line, typeLine, name);
    if (st.status === "auto") known++;
    else if (st.status === "partial") {
      known++;
      unknown.push(line);
    } else unknown.push(line);
  }
  return { known, unknown };
}

/** Le moteur gère-t-il cette carte (toutes ses faces) ? */
/** Ce que lit `cardSupport` d'une carte : nom, type et texte Oracle (et ceux de ses faces). */
export type SupportCardData = Pick<CardData, "name" | "typeLine" | "oracleText"> & {
  faces?: Pick<CardFace, "name" | "typeLine" | "oracleText">[];
};

export function cardSupport(data: SupportCardData): CardSupport {
  const faces = data.faces && data.faces.length > 0 ? data.faces : [data];
  let known = 0;
  const unknown: string[] = [];
  for (const face of faces) {
    const r = faceSupport(face.typeLine ?? data.typeLine, face.oracleText ?? "", face.name ?? data.name);
    known += r.known;
    unknown.push(...r.unknown);
  }
  const level = unknown.length === 0 ? "full" : known > 0 ? "partial" : "manual";
  return { level, unknown };
}

/** Une capacité de la carte, et ce que le moteur en fait. */
export interface AbilityReportItem {
  /** Titre court (mot-clé en français, ou genre de capacité). */
  title: string;
  /** Texte de la capacité (anglais, tel que lu par le moteur). */
  text: string;
  /** « auto » : appliquée par le moteur ; « partial » : en partie ; « manual » : à faire à la main. */
  status: "auto" | "partial" | "manual";
  /** Ce qui reste à faire à la main, pour « partial ». */
  manual?: string[];
}

/** Noms français des mots-clés gérés, avec ce que fait le moteur. */
export const KEYWORD_HELP: Record<string, { name: string; help: string }> = {
  flying: { name: "Vol", help: "Ne peut être bloquée que par des créatures avec le vol ou la portée." },
  reach: { name: "Portée", help: "Peut bloquer les créatures avec le vol." },
  vigilance: { name: "Vigilance", help: "Attaquer ne la fait pas s'engager." },
  haste: { name: "Célérité", help: "Peut attaquer et s'engager dès son arrivée." },
  "first strike": { name: "Initiative", help: "Inflige ses blessures de combat avant les créatures sans initiative." },
  "double strike": { name: "Double initiative", help: "Inflige des blessures de combat deux fois." },
  deathtouch: { name: "Contact mortel", help: "Toute blessure qu'elle inflige à une créature est mortelle." },
  lifelink: { name: "Lien de vie", help: "Ses blessures font gagner autant de PV à son contrôleur." },
  trample: { name: "Piétinement", help: "Les blessures en trop passent au joueur attaqué." },
  menace: { name: "Menace", help: "Ne peut être bloquée que par deux créatures ou plus." },
  infect: { name: "Infection", help: "Blesse les créatures avec des marqueurs -1/-1 et les joueurs avec des marqueurs poison." },
  wither: { name: "Flétrissure", help: "Blesse les créatures avec des marqueurs -1/-1." },
  defender: { name: "Défenseur", help: "Ne peut pas attaquer." },
  indestructible: { name: "Indestructible", help: "Ni « détruire » ni les blessures mortelles ne la détruisent." },
  hexproof: { name: "Défense talismanique", help: "Les adversaires ne peuvent pas la cibler." },
  shroud: { name: "Linceul", help: "Personne ne peut la cibler." },
  "protection from each color": { name: "Protection contre chaque couleur", help: "Ni ciblée, ni bloquée, ni blessée par une source de couleur." },
  spree: { name: "Spree", help: "En lançant le sort, tu choisis un ou plusieurs modes et paies le coût en plus de chacun." },
  "read ahead": { name: "Lecture anticipée", help: "En lançant la saga, tu choisis le chapitre de départ ; les chapitres sautés ne se déclenchent pas." },
  exploit: { name: "Exploitation", help: "En arrivant, tu peux sacrifier une créature (le moteur te le demande)." },
  flash: { name: "Flash", help: "Peut se lancer à tout moment où l'on a la priorité." },
  fear: { name: "Peur", help: "Ne peut être bloquée que par des créatures-artefacts et/ou noires." },
  skulk: { name: "Rôder", help: "Ne peut pas être bloquée par des créatures de plus grande force." },
  goad: { name: "Provocation", help: "Jusqu'au prochain tour du joueur qui provoque, la créature doit attaquer à chaque combat, et un autre joueur que lui si possible." },
  myriad: { name: "Myriade", help: "Quand elle attaque, une copie attaque chacun des autres adversaires ; les copies sont exilées à la fin du combat." },
  cascade: { name: "Cascade", help: "Quand tu la lances, exile des cartes jusqu'à une carte non-terrain de plus petite valeur de mana : tu peux la lancer gratuitement." },
  encore: { name: "Encore", help: "Depuis le cimetière, en l'exilant : un jeton copie par adversaire, qui l'attaque, avec la célérité, sacrifié à la fin du tour." },
  rebound: { name: "Rebond", help: "Lancé depuis la main, il est exilé en se résolvant ; tu peux le relancer gratuitement à ton prochain entretien." },
  annihilator: { name: "Annihilateur", help: "Quand elle attaque, le joueur défenseur sacrifie autant de permanents." },
  evoke: { name: "Évocation", help: "Peut se lancer pour son coût d'évocation ; elle est alors sacrifiée en arrivant." },
  changeling: { name: "Changelin", help: "Cette carte a tous les types de créature." },
  [CANT_BE_BLOCKED]: { name: "Imblocable", help: "Ne peut pas être bloquée." },
  [ALL_MUST_BLOCK]: { name: "Tous doivent la bloquer", help: "Toutes les créatures qui peuvent la bloquer le font (509.1c), sauf si une restriction l'interdit." },
  [MUST_BE_BLOCKED]: { name: "Doit être bloquée", help: "Au moins une créature qui peut la bloquer le fait (509.1c)." },
  [BLOCKS_EACH_COMBAT]: { name: "Bloque à chaque combat", help: "Bloque un attaquant à chaque combat si elle le peut (509.1c)." },
};

/**
 * Le détail, capacité par capacité, de ce que le moteur applique pour la
 * face visible d'une carte (pour l'encart à côté de la carte agrandie).
 */
export function abilityReport(data: CardData, faceIndex = 0): AbilityReportItem[] {
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  const oracleText = face?.oracleText ?? data.oracleText;
  const name = face?.name ?? data.name;
  const items: AbilityReportItem[] = [];
  const spell = /\b(Instant|Sorcery)\b/.test(typeLine);
  const overload = spell && overloadCost(oracleText) !== undefined;
  for (const raw of joinModes(oracleText).split("\n")) {
    const line = raw.replace(/\([^)]*\)/g, "").trim();
    if (!line) continue;
    const parts = line.split(/,\s*/).map((p) => p.trim());
    // « Lifelink, ward {2} » : une liste de mots-clés (avec un coût éventuel).
    const isKeywordLine = !spell && !line.includes(":") && parts.every((p) => parseWard(p) || (!p.includes(".") && /^[A-Za-z]+( [a-z]+)?( \{[^}]+\})*$/.test(p)));
    if (isKeywordLine) {
      for (const part of parts) {
        const ward = parseWard(part);
        if (ward) {
          const cost = ward.mana ?? (ward.life ? `${ward.life} PV` : "défausser une carte");
          items.push({ title: `Garde (${cost})`, text: `Si un adversaire la cible avec un sort ou une capacité, ce sort ou cette capacité est contré(e), sauf s'il paie ${cost}.`, status: "auto" });
          continue;
        }
        const help = KEYWORD_HELP[part.toLowerCase()];
        const other = help ? null : permanentLineStatus(part, typeLine, name);
        items.push(
          help
            ? { title: help.name, text: help.help, status: "auto" }
            : other && other.status !== "manual"
              ? { title: other.title, text: part, status: other.status }
              : { title: part.charAt(0).toUpperCase() + part.slice(1), text: "Mot-clé que le moteur n'applique pas encore.", status: "manual" },
        );
      }
      continue;
    }
    if (spell && /^spree$/i.test(line)) {
      items.push({ title: KEYWORD_HELP.spree!.name, text: KEYWORD_HELP.spree!.help, status: "auto" });
      continue;
    }
    const spreeMode = spell ? /^\+\s*((?:\{[^}]+\})+)\s*—\s*(.+)$/.exec(line) : null;
    if (spreeMode) {
      const parsed = parseSpellEffects(spreeMode[2]!, name, { alternative: true });
      const status = parsed.effects.length === 0 ? "manual" : parsed.unknown.length === 0 ? "auto" : "partial";
      items.push({ title: `Mode (+ ${spreeMode[1]!})`, text: spreeMode[2]!, status, ...(status === "partial" ? { manual: parsed.unknown } : {}) });
      continue;
    }
    if (spell) {
      if (overload && /^overload \{/i.test(line)) {
        items.push({ title: "Surcharge", text: `${line} : peut se lancer pour ce coût ; « cible » devient alors « chaque ».`, status: "auto" });
        continue;
      }
      // Mot-clé de sort (Rebond, Cascade…) : lu par `castSpell` / `resolveTop`, pas par `parseSpellEffects`.
      const keywordHelp = KEYWORD_HELP[line.replace(/\.$/, "").toLowerCase()];
      if (keywordHelp && HANDLED_KEYWORDS.has(line.replace(/\.$/, "").toLowerCase())) {
        items.push({ title: keywordHelp.name, text: keywordHelp.help, status: "auto" });
        continue;
      }
      const keywordLine = /^(?:Flashback|Disturb|Kicker|Suspend|Foretell|Evoke)\b/i.test(line) ? permanentLineStatus(line, typeLine, name) : null;
      if (keywordLine && keywordLine.status !== "manual") {
        items.push({ title: keywordLine.title, text: line, status: keywordLine.status });
        continue;
      }
      const parsed = parseSpellEffects(line, name, { alternative: true });
      // Surcharge : la ligne doit aussi marcher avec « each » à la place de « target ».
      const over = overload ? parseSpellEffects(overloadedText(line), name) : null;
      const unknown = over ? [...new Set([...parsed.unknown, ...over.unknown])] : parsed.unknown;
      const known = parsed.effects.length + (parsed.tapCost ? 1 : 0) + (parsed.sacrifice ? 1 : 0) + (parsed.alternativeCost ? 1 : 0) + (parsed.modes?.list.length ?? 0);
      const status = known === 0 ? "manual" : unknown.length === 0 ? "auto" : "partial";
      const title = parsed.alternativeCost && parsed.effects.length === 0 ? "Coût alternatif" : parsed.sacrifice && parsed.effects.length === 0 ? "Coût supplémentaire" : "Effet du sort";
      items.push({ title, text: line, status, ...(status === "partial" ? { manual: unknown } : {}) });
      continue;
    }
    const st = permanentLineStatus(line, typeLine, name);
    items.push({ title: st.title, text: line, status: st.status, ...(st.manual && st.manual.length > 0 ? { manual: st.manual } : {}) });
  }
  return items;
}
