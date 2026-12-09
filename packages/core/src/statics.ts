/**
 * Effets statiques des permanents : ce qu'ils changent tant qu'ils sont sur
 * le champ de bataille (mots-clés et bonus donnés par un équipement, une aura
 * ou à toutes ses créatures, réductions de coût, taille de main…).
 *
 * Ce module ne dépend que des types : le combat et les effets le consultent.
 */
import { counterKey } from "./counters.js";
import { characteristics, characteristicsBeforePT, memoInScope, parseTypeLine, printedState, stateTypeLine, textBoxOf, type CardState } from "./layers.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import { areTeammates } from "./modes.js";
import { applyDamageOp, damageOpLabel, parseDamageModify, type DamageModify } from "./damage-modify.js";
import { parseDamageRedirect, type DamageRedirectSpec } from "./damage-redirect.js";
import { parseDrawReplace, parseLifeGainReplace, type DrawReplace, type LifeGainReplace } from "./life-draw-replace.js";
import { MAX_HAND_SIZE } from "./turn.js";
import { ALL_MUST_BLOCK, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, CANT_ATTACK, CANT_ATTACK_SOURCE_CONTROLLER, CANT_BE_BLOCKED, CANT_BLOCK, GOADED, GOADED_BY, MUST_BE_BLOCKED, mustBeBlockedBy, mustBeBlockedBySubtype, CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, expandKeywordReminders, keywordList, keywordReminderLines, NUMBER_WORDS, oracleLines, selfToTilde, stripAbilityWord } from "./text.js";
export { CANT_BE_BLOCKED } from "./text.js";
import { colorsOf, creatureStats, isCreature, playerProtectedFrom, protectedFrom, protectedFromObject } from "./combat.js";
import type { CopyExcept, PermanentFilter } from "./effects-types.js";
import type { CardData, CardInstance, CardInstanceId, DamagePrevention, DamageRedirect, GameState, LastKnown, PlayerId } from "./types.js";

/**
 * Lecture et test des filtres de permanents (« creatures you control »), branchés par `effects-match.ts` au chargement : ce module ne doit pas
 * importer les fichiers `effects-*` (cycle d'import à l'évaluation).
 */
const filterHooks: { parseSpell?: (text: string) => { effects: unknown[]; targets: unknown[]; unknown: unknown[] }; parseExcept?: (text: string) => CopyExcept | null; parse?: (text: string) => PermanentFilter | null; match?: (g: GameState, card: CardInstance, filter: PermanentFilter, controllerId: PlayerId) => boolean } = {};
export function installFilterHooks(hooks: typeof filterHooks): void {
  Object.assign(filterHooks, hooks);
}
const parseCopyExceptHook = (text: string): CopyExcept | null => filterHooks.parseExcept?.(text) ?? null;
const parsePermanentFilter = (text: string): PermanentFilter | null => filterHooks.parse?.(text) ?? null;
const matchesPermanent = (g: GameState, card: CardInstance, filter: PermanentFilter, controllerId: PlayerId): boolean => filterHooks.match?.(g, card, filter, controllerId) ?? false;

/**
 * Un remplacement de mise au cimetière (614.1a, 614.6) : quel objet (soi, un permanent qui correspond au filtre, une carte de n'importe où),
 * d'où (`zone`), et où il va à la place. Appliqué par `moveCardTo` dans la file 616.1.
 */
export interface GraveyardReplace {
  /** Le permanent (ou la carte) qui porte l'effet. */
  self?: boolean;
  /** Un permanent qui correspond au filtre, du point de vue du contrôleur de l'effet (« a creature an opponent controls »). */
  filter?: PermanentFilter;
  /** « a card or token / an instant or sorcery card … from anywhere » (Rest in Peace, Dryad Militant). */
  cards?: { types?: string[]; tokens?: boolean; owner?: "you" | "opponents" };
  /** Kumano : « dealt damage by ~ / enchanted creature this turn ». */
  damagedBy?: "self" | "attached";
  /** « would die » : seulement une créature qui va du champ de bataille au cimetière (700.4). */
  dies?: boolean;
  /** « from anywhere » ; sinon seulement depuis le champ de bataille. */
  anywhere?: boolean;
  to: "exile" | "libraryTop" | "libraryBottom" | "libraryShuffle";
}

const GY_DEST: Record<string, GraveyardReplace["to"]> = {
  "exile it": "exile",
  "exile that card": "exile",
  "put it on top of its owner's library": "libraryTop",
  "put it on the bottom of its owner's library": "libraryBottom",
  "reveal ~ and shuffle it into its owner's library": "libraryShuffle",
  "shuffle it into its owner's library": "libraryShuffle",
};

/** « If X would die [this turn], exile it instead », « If X would be put into a graveyard [from anywhere], … instead » ; `turn` : « this turn ». */
export function parseGraveyardReplace(sentence: string): { rep: GraveyardReplace; turn: boolean } | null {
  const s = sentence.trim().replace(/\.$/, "");
  const dest = Object.keys(GY_DEST).join("|").replace(/\+/g, "\\+");
  let m = new RegExp(`^if (.+?) would die( this turn)?, (${dest}) instead$`, "i").exec(s);
  let dies = false;
  let anywhere = false;
  let owner: "you" | "opponents" | undefined;
  let subject: string;
  let turn: boolean;
  let to: GraveyardReplace["to"];
  if (m) {
    dies = true;
    subject = m[1]!;
    turn = !!m[2];
    to = GY_DEST[m[3]!.toLowerCase()]!;
  } else {
    m = new RegExp(`^if (.+?) would be put into (a|your|an opponent's) graveyard( from anywhere| from the battlefield)?( this turn)?, (${dest}) instead$`, "i").exec(s);
    if (!m) return null;
    subject = m[1]!;
    owner = m[2]!.toLowerCase() === "your" ? "you" : m[2]!.toLowerCase() === "a" ? undefined : "opponents";
    anywhere = /anywhere/i.test(m[3] ?? "");
    turn = !!m[4];
    to = GY_DEST[m[5]!.toLowerCase()]!;
  }
  const base = { ...(dies ? { dies: true } : {}), ...(anywhere ? { anywhere: true } : {}), to };
  if (/^(?:~|this creature|this permanent|this artifact|this enchantment)$/i.test(subject)) return owner ? null : { rep: { self: true, ...base }, turn };
  let k: RegExpExecArray | null;
  if ((k = /^an? (.+?) dealt damage by (~|this creature|enchanted creature|equipped creature) this turn$/i.exec(subject))) {
    const filter = parsePermanentFilter(k[1]!);
    if (!filter || owner || anywhere) return null;
    return { rep: { filter, damagedBy: /^(?:enchanted|equipped)/i.test(k[2]!) ? "attached" : "self", ...base }, turn };
  }
  // « a card or token », « a card », « an instant or sorcery card » : des cartes de n'importe où (`from anywhere` exigé, sauf « a card »).
  if ((k = /^an? (card or token|card|((?:instant|sorcery|creature|artifact|enchantment|land|planeswalker)(?: or (?:instant|sorcery|creature|artifact|enchantment|land|planeswalker))*) card)$/i.exec(subject))) {
    if (dies || !anywhere) return null;
    const types = k[2] ? k[2].toLowerCase().split(" or ") : undefined;
    return { rep: { cards: { ...(types ? { types } : {}), ...(/token/i.test(k[1]!) ? { tokens: true } : {}), ...(owner ? { owner } : {}) }, ...base }, turn };
  }
  if ((k = /^an? (.+)$/i.exec(subject)) && !anywhere && !owner) {
    const filter = parsePermanentFilter(k[1]!);
    if (filter) return { rep: { filter, ...base }, turn };
  }
  return null;
}

export type StaticAbility =
  /** Ascension (702.131b) : dix permanents ou plus → bénédiction de la cité (vérifiée avec les actions d'état). */
  | { kind: "ascend" }
  /** « You have no maximum hand size. » */
  | { kind: "noMaxHandSize" }
  /** The Valeyard : « If an opponent would face a villainous choice, they face that choice an additional time » (701.55c). */
  | { kind: "villainExtra" }
  /** The Valeyard, Brago's Representative : « While voting, you may vote an additional time » (701.38d). */
  | { kind: "extraVote" }
  /** Thought Nibbler : « Your maximum hand size is reduced by two », Locust Miser : « Each opponent's … », Null Profusion : « Your maximum hand size is two ». */
  | { kind: "maxHandSize"; who: "you" | "opponents"; delta?: number; set?: number }
  /** « Your opponents can't gain life. » */
  | { kind: "opponentsCantGainLife" }
  /** Sunspine Lynx : « Players can't gain life. » (tous les joueurs, dont son contrôleur). */
  | { kind: "playersCantGainLife" }
  /** Sunspine Lynx : « Damage can't be prevented. » (615.12, toute blessure). */
  | { kind: "allDamageUnpreventable" }
  /** Narset, Parter of Veils : « Each opponent can't draw more than one card each turn. » */
  | { kind: "opponentsDrawOne" }
  /** Transcendence : « You don't lose the game for having 0 or less life. » (704.5a ne s'applique plus à vous). */
  | { kind: "noLoseAtZeroLife" }
  /** Trouble in Pairs : « If an opponent would begin an extra turn, that player skips that turn instead. » (614.10) */
  | { kind: "opponentsSkipExtraTurns" }
  /** Solemnity : « Players can't get counters. » */
  | { kind: "playersNoCounters" }
  /** Solemnity : « Counters can't be put on artifacts, creatures, enchantments, or lands. » */
  | { kind: "noCountersOn"; types: string[] }
  /** Bloodletter of Aclazotz : « If an opponent would lose life during your turn, they lose twice that much life instead. » (614.1) */
  | { kind: "opponentsLoseDoubleLife" }
  /** Wyll, Blade of Frontiers, Barbarian Class : « If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll » (614.1a). */
  | { kind: "extraDie" }
  /** Opposition Agent : vous contrôlez vos adversaires pendant leurs recherches ; ils exilent les cartes trouvées (jouables par vous, mana de toute couleur). */
  | { kind: "searchHijack" }
  /**
   * « This creature can't block. », « ~ can't attack or block » (appliqué par le combat). `unless` : Bast, « ~ can't
   * attack or block unless you control three or more creatures ». Sans `attack` ni `block` : une phrase sans effet
   * (« This effect reduces only the amount of colored mana you pay »).
   */
  | { kind: "combatDuty"; duty: typeof ALL_MUST_BLOCK | typeof MUST_BE_BLOCKED | typeof BLOCKS_EACH_COMBAT | typeof ATTACKS_EACH_COMBAT }
  /** Khârn the Betrayer : « If damage would be dealt to ~, prevent that damage and an opponent of your choice gains control of it. » */
  | { kind: "preventSelfGiveControl" }
  /** Khârn the Betrayer : « ~ attacks or blocks each combat if able » (508.1d et 509.1c). */
  | { kind: "attacksOrBlocks" }
  | {
      kind: "restriction";
      attack?: boolean;
      block?: boolean;
      unless?: { count: CountSpec; min: number };
      /** Déchaîner (702.98) : « as long as it has a +1/+1 counter on it ». */
      whileCounter?: string;
      /** Steelclad Serpent : « ~ can't attack unless you control another artifact » (permis seulement si la condition est remplie). */
      unlessCond?: StaticCondition;
      /** Veteran Brawlers : « ~ can't block if you control an untapped land » (interdit seulement si la condition est remplie). */
      ifCond?: StaticCondition;
      /** Mogg Toady : « can't attack unless you control more creatures than defending player » (blocage : « attacking player »). */
      unlessMoreCreatures?: boolean;
    }
  /** Toxique N (702.164) : marqueurs poison en plus pour un joueur blessé au combat. */
  | { kind: "toxic"; n: number }
  /**
   * « ~ can't be blocked. » ; `by` : seulement par certaines créatures (« can't be blocked by creatures with power 2
   * or less »).
   */
  /** Spider-Woman : « Artifacts and creatures your opponents control enter tapped » (l'un ou l'autre des filtres). */
  | { kind: "othersEnterTapped"; filters: PermFilter[] }
  /** Oath of Gideon : « Each planeswalker you control enters with an additional loyalty counter on it » (614.1c, `others` : « Each other … »). */
  | { kind: "othersEnterWithCounters"; filter: PermFilter; counter: string; count: number }
  /** Susan Foreman : « If you would planeswalk, instead look at the top two cards of your planar deck, put one on the bottom of your planar deck and the other on top, then planeswalk. » (901.8 / 614). */
  | { kind: "planeswalkLook"; count: number }
  /** Displaced Dinosaurs : « As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types. » (614.12, effet sans fin). */
  | { kind: "othersEnterAs"; filter: PermFilter; power: number; toughness: number; subtypes: string[] }
  | {
      kind: "cantBeBlocked";
      by?: { stat: "power" | "toughness"; cmp: "le" | "ge"; n: number } | { stat: "power"; cmp: "gtSelf" | "ltSelf" } | { match: BlockerMatch; except?: boolean };
      /** Dream Prowler, June : « as long as … » (la capacité ne joue que si la condition est remplie). */
      when?: StaticCondition;
      /** Bouncing Beebles : « as long as defending player controls an artifact » (le joueur défenseur contrôle un tel permanent). */
      defenderControls?: PermFilter;
    }
  /**
   * « ~ can't block creatures with power 4 or greater », « ~ can't block Humans », « Cowards can't block Warriors » (509.1b) :
   * le bloqueur ne peut pas bloquer l'attaquant décrit. `subject` : d'autres créatures que la source (« Cowards »).
   */
  | { kind: "cantBlockMatch"; match?: BlockerMatch; power?: { cmp: "ge" | "le" | "gtSelf"; n: number }; subject?: PermFilter }
  /** Grand Melee, Angler Turtle : « All creatures attack each combat if able. », « Creatures your opponents control attack each combat if able. » */
  | { kind: "groupDuty"; duty: typeof BLOCKS_EACH_COMBAT | typeof ATTACKS_EACH_COMBAT; filter: PermFilter }
  /** Moat : « Creatures without flying can't attack. », Evil Eye : « Non-Eye creatures you control can't attack. » */
  | { kind: "groupCantAttack"; filter: PermFilter }
  /** Loyal Pegasus : « ~ can't block alone » (509.1b : une autre créature doit aussi bloquer). */
  | { kind: "blockAlone" }
  /** Fear-like : « ~ can't be blocked except by three or more creatures » (509.1b : il faut au moins N bloqueurs). */
  | { kind: "minBlockers"; n: number }
  /** « ~ can't be blocked by more than one creature » (509.1b) : au plus N bloqueurs. */
  | { kind: "maxBlockers"; n: number; /** Yuan Shao : « Each creature you control can't be blocked by more than one creature » : les créatures concernées (par défaut, la source). */ subject?: PermFilter }
  /** Moat-like : « ~ can block only creatures with flying » (509.1b). */
  | { kind: "blocksOnly"; match: BlockerMatch }
  /** « ~ can't attack alone » (508.1c) : une autre créature doit aussi attaquer. */
  | { kind: "attackAlone"; /** « can't attack or block alone » : vaut aussi pour le blocage. */ block?: boolean }
  /**
   * « ~ can't attack unless defending player controls an Island » / « … if defending player controls an untapped land » (508.1c) :
   * `unless` : permis seulement si le joueur défenseur contrôle un tel permanent ; sinon : interdit si c'est le cas.
   */
  | { kind: "attackDefender"; filter: PermFilter; unless: boolean }
  /**
   * Queen Mother Ramonda : « As long as you're the monarch, creatures with power 2 or less can't attack you. »
   * (`monarch`) ; Champion of Lambholt : `cmp` « less than ~'s power ».
   */
  | { kind: "cantAttackYou"; maxPower: number; monarch?: boolean }
  /** Port Razer : « This creature can't attack a player it has already attacked this turn. » (508.1b). */
  | { kind: "cantAttackAgain" }
  /** Rite of the Raging Storm : « Creatures named Lightning Rager can't attack you or planeswalkers you control ». */
  | { kind: "cantAttackYouNamed"; name: string }
  /** Sandwurm Convergence : « Creatures with flying can't attack you or planeswalkers you control ». */
  | { kind: "cantAttackYouWith"; keyword: string }
  /** Champion of Lambholt : « Creatures with power less than this creature's power can't block creatures you control. » */
  | { kind: "cantBlockYoursWeaker" }
  /** « Black creature spells you cast cost {1} less to cast. » */
  /**
   * `chosenType` : seulement le type choisi en arrivant (Herald's Horn, Cloud Key) ; `everyone` : les sorts de tous
   * les joueurs (Urza's Incubator) ; `colored` : réduit le mana coloré (Morophon : {W}{U}{B}{R}{G}).
   */
  /**
   * `legendary` : sorts légendaires (Kethis) ; `subtypes` : l'un de ces sous-types (« Dragon spells », « Aura and Equipment
   * spells ») ; `colorless` : sorts incolores ; `opponents` : les sorts des adversaires. Un `amount` négatif augmente le
   * coût (« Noncreature spells cost {1} more to cast »).
   */
  | {
      kind: "costReduction";
      amount: number;
      colors: string[];
      types: string[];
      notTypes: string[];
      chosenType?: boolean;
      everyone?: boolean;
      opponents?: boolean;
      colored?: string;
      anyColor?: boolean;
      perCounter?: string;
      legendary?: boolean;
      subtypes?: string[];
      colorless?: boolean;
      /** « The first artifact spell you cast each turn costs {1} less » (Artificer Class) : seulement tant que le joueur n'a lancé aucun sort de ce genre ce tour. */
      firstEachTurn?: boolean;
      /** Dualcast : « The second spell you cast each turn costs {2} less to cast » (2 : le deuxième, 3 : le troisième). */
      nthEachTurn?: number;
      /** Zimone, Infinite Analyst : « The first spell you cast with {X} in its mana cost each turn » : seulement un sort avec {X} dans son coût de mana. */
      withX?: boolean;
    }
  /**
   * Le coût du sort lui-même, appliqué en le lançant : « This spell costs {1} less to cast for each creature on the
   * battlefield » (`per`), « costs {X} less to cast, where X is the greatest power among creatures you control » (`x`).
   * `amount` négatif : le sort coûte plus.
   */
  | { kind: "selfCost"; amount: number; per?: CountSpec; x?: CountSpec; /** « This spell costs {2} less to cast if a creature died this turn » : seulement si la condition est remplie (lancer le sort). */ when?: StaticCondition }
  /** Strive (Hour of Need, Launch the Fleet) : « ~ costs {2}{R} more to cast for each target beyond the first » (mana ajouté au coût, une fois par cible au-delà de la première). */
  | { kind: "striveCost"; cost: string }
  /** « As ~ enters, choose a creature type » (ou un type de carte : Cloud Key). */
  /** Sower of Discord : « As ~ enters, choose two players » (`chosenPlayers` de la source). */
  | { kind: "choosePlayers"; count: number }
  | { kind: "chooseType"; what: "creature" | "card" | "color" | "option"; /** `option` : « choose Mirran or Phyrexian » (Mirrodin Besieged). */ options?: string[]; /** « enters with your choice of a reach counter or a vigilance counter » (Flycatcher Giraffid) : l'option choisie est le marqueur posé en arrivant. */ counterOption?: boolean }
  /** Utopia Sprawl, Fertile Ground : le terrain enchanté produit un mana de plus (de la couleur choisie, ou au choix). */
  | { kind: "auraManaBonus"; color: "chosen" | "any" | "W" | "U" | "B" | "R" | "G" }
  /** Instill Energy : « Enchanted creature can attack as though it had haste » (elle n'a pas la célérité : ses capacités avec {T} restent soumises au mal d'invocation, règle 702.10). */
  | { kind: "attackAsHaste" }
  /** Herald's Horn : à l'entretien, la carte du dessus en main si c'est une créature du type choisi. */
  | { kind: "heraldsHorn" }
  /**
   * « Equipped creature has haste and shroud. », « Enchanted creature gets +2/+2. »
   * `perCount` : le bonus est multiplié par ce nombre (« gets +1/+1 for each artifact you control »).
   */
  | { kind: "attached"; /** Psychic Paper : le nom et le type de créature de l'hôte sont ceux choisis (`chosenNameType` de l'Équipement). */ chosenNameType?: boolean; keywords: string[]; power: number; toughness: number; /** Cursed Role : « Enchanted creature has base power and toughness 1/1 » (couche 7b). */ basePT?: { power: number; toughness: number }; perCount?: CountSpec; /** Raven Wings : types de créature ajoutés (« is a Bird in addition to its other types »). */ addTypes?: string[]; /** Born to Drive : seulement tant que le permanent enchanté est une créature. */ ifCreature?: boolean; /** Combat Research : « As long as enchanted creature is legendary, … » (supertype ou sous-type de l'hôte). */ ifHost?: { supertype?: string; subtype?: string; /** Ace's Baseball Bat : « As long as equipped creature is attacking, … ». */ attacking?: boolean }; /** Ghostly Touch, Squirrel Nest : capacités données entre guillemets, en texte (couche 6). */ grantText?: string[] }
  /**
   * Seigneurs : « Creatures you control get +1/+1. », « Other Zombies you control have vigilance. »,
   * « Legendary creatures you control get +X/+X, where X is… » (Jodah). Le bonus s'applique aux
   * permanents qui correspondent à l'un des `filters` ; `player` : mots-clés donnés au contrôleur
   * (Shalai : « You, planeswalkers you control, and other creatures you control have hexproof. »).
   */
  | { kind: "anthem"; /** Wonder : « As long as this card is in your graveyard and … » (ne fonctionne que depuis le cimetière de son propriétaire). */ fromGraveyard?: boolean; filters: PermFilter[]; keywords: string[]; power: number; toughness: number; perCount?: CountSpec; player?: string[]; /** Matt Murdock (ward), Danny Pink (capacité déclenchée donnée) : capacités données, en texte (couche 6). */ grantText?: string[]; condition?: { count: CountSpec; min: number }; /** « as long as … » autre qu'un nombre de permanents. */ when?: StaticCondition }
  /** Krosan Beast, Mire Kavu : « ~ gets +7/+7 as long as there are seven or more cards in your graveyard », « ~ has first strike as long as it's attacking ». */
  /** Inquisitive Glimmer : « Unlock costs you pay cost {1} less. » (709.5e, réduction du générique). */
  | { kind: "unlockReduction"; amount: number }
  /** Fear of Sleep Paralysis : « Stun counters can't be removed from permanents your opponents control. » */
  | { kind: "countersLocked"; counter: string; whose: "opponents" | "you" | "all" }
  | { kind: "conditionalSelf"; condition: StaticCondition; power: number; toughness: number; keywords: string[]; /** Theros : « As long as your devotion … is less than five, ~ isn't a creature. » (couche 4). */ notCreature?: boolean; /** Arixmethes : « As long as ~ has a slumber counter on it, it's a land. » (couche 4 : un terrain, plus une créature). */ asLand?: boolean }
  /** Kotori : « Vehicles you control have crew 2 » (le Véhicule garde le meilleur de ses coûts d'équipage). */
  /** Tezzeret : « The first activated ability of an artifact you activate each turn costs {2} less to activate. » */
  | { kind: "abilityCostReduction"; type: string; amount: number }
  /** « Improvise » : les artefacts engagés paient {1} chacun en lançant ce sort. */
  | { kind: "improvise" }
  | { kind: "grantCrew"; filter: PermFilter; crew: number }
  /** Jeton Pilote : « This token crews Vehicles as though its power were 2 greater ». */
  | { kind: "crewBonus"; amount: number }
  /** « ~'s power and toughness are each equal to the number of cards in your hand. » */
  /** `only` : seulement la force (Dragon Man : « ~'s power is equal to … »), sinon force et endurance. */
  | { kind: "ptEquals"; count: CountSpec; /** « ~'s power is equal to … » (Sharpshooter Elf), « ~'s toughness is equal to … » (Treefolk Seedlings) : l'autre est imprimée. */ only?: "power" | "toughness"; /** Pyrogoyf : « … and its toughness is equal to that number plus 1 » (la force vaut le décompte, l'endurance le décompte + N). */ toughnessPlus?: number }
  /** Faeburrow Elder, Sisay : « ~ gets +1/+1 for each color among (other legendary) permanents you control ». */
  | { kind: "selfPump"; power: number; toughness: number; count: CountSpec }
  /** Yarok (`entering`), Twinflame Travelers (`subtype`) : les capacités déclenchées se déclenchent une fois de plus. */
  | { kind: "triggerDoubler"; entering?: boolean; /** Panharmonicon : seuls les permanents de ces types qui arrivent comptent (« an artifact or creature entering »). */ enteringTypes?: string[]; /** Traveling Chocobo : « a land or Bird you control entering ». */ enteringYours?: boolean; subtype?: string; /** Harmonic Prodigy : « a Shaman or another Wizard » ; `other` exclut le permanent lui-même. */ subtypes?: { subtype: string; other: boolean }[]; legendaryCreature?: boolean }
  /** « Players have no maximum hand size. » */
  | { kind: "noMaxHandSizeAll" }
  /** « This Vehicle enters with X +1/+1 counters on it » : `count` est un nombre ou « X » (la valeur payée). */
  | { kind: "entersWithCounters"; /** « enters tapped with three stun counters » (Sleep-Cursed Faerie) : le permanent arrive aussi engagé. */ tapped?: boolean; /** Plusieurs kickers (702.33b, Anavolver) : « If ~ was kicked with its {1}{U} kicker, … » (avec `condition: "kicked"`). */ kickedWith?: string; /** « … and with flying » : mots-clés qu'il a en arrivant, tant qu'il reste sur le champ de bataille. */ keywords?: string[]; /** « … and with "Pay 3 life: Regenerate this creature." » : capacités citées qu'il a en arrivant. */ abilities?: string[]; /** Vodalian Mindsinger : « two +1/+1 counters on it for each time it was kicked » : marqueurs par paiement (`count: "kicks"`). */ each?: number; counter: string; count: number | "X" | "kicks"; /** « for each creature card in your graveyard » (Golgari Grave-Troll) : `count` × ce décompte, lu au moment où le permanent arrive (614.1c). */ per?: CountSpec; /** `kicked` : « If ~ was kicked, it enters with… » ; `revolt` : « Revolt — … if a permanent left the battlefield under your control this turn ». */ condition?: "kicked" | "revolt" | "bloodthirst" | "escaped" | "chosen" | "riot" | "castFromHand" }
  /** Underworld Breach : « Each nonland card in your graveyard has escape » (`count` : cartes à exiler en plus du coût). */
  /** Underworld Breach (« nonland »), The Master of Keys (« enchantment ») : `type` = le type des cartes du cimetière concernées. */
  | { kind: "grantEscape"; count: number; type: string }
  /**
   * Coût alternatif donné par un permanent (118.9) : Omniscience (« cast spells from your hand without paying their mana costs »),
   * One with the Multiverse (« Once during each of your turns, … from your hand or the top of your library without paying its mana cost »),
   * Demon of Fate's Design (« Once during each of your turns, … an enchantment spell by paying life equal to its mana value »).
   */
  | { kind: "castAltGrant"; cost: "free" | "lifeForMv"; zones: ("hand" | "top")[] | "any"; spellTypes?: string[]; oncePerTurn?: boolean; /** « Once each turn » (As Foretold) : aussi pendant le tour des autres. */ anyTurn?: boolean; /** « with mana value X or less, where X is the number of time counters on ~ ». */ maxMvCounters?: string }
  /** Barbara Wright : « Sagas you control have read ahead. » (702.155 : le chapitre de départ est choisi en lançant la Saga). */
  | { kind: "sagasReadAhead" }
  /** Jo Grant : « Each historic card in your hand has cycling {2}{W}. » : capacité donnée aux cartes de la main du contrôleur (`handGrantedAbilities`). */
  | { kind: "handGrant"; text: string; historic?: boolean; types?: string[] }
  /** Aminatou, Veil Piercer : « Each enchantment card in your hand has miracle. Its miracle cost is equal to its mana cost reduced by {4}. » */
  | { kind: "grantMiracle"; type: string; reduce: number }
  /** Ashad, Rassilon : « The first nonlegendary artifact spell you cast each turn has casualty 2 », « Each noncreature spell you cast from exile has conspire » (lu par `grantedSpellKeywords`). */
  | { kind: "grantSpellKeyword"; keyword: string; types: string[]; notTypes: string[]; nonlegendary?: boolean; fromExile?: boolean; firstEachTurn?: boolean; /** Peri Brown : « The first historic spell you cast each turn has convoke » (artefact, légendaire ou Saga, 700.6). */ historic?: boolean; /** Ian Chesterton : « Each Saga spell you cast has replicate » (sous-type du sort). */ subtype?: string }
  /** « This land enters tapped. » */
  | {
      kind: "entersTapped";
      /** Sodden Verdure : dégagé si l'on contrôle au moins ce nombre de terrains de base. */
      unlessBasics?: number;
      /** Flamekin Village, Primal Beyond : dégagé si l'on révèle une carte de ce type depuis sa main. */
      unlessReveal?: string;
      /** Overgrown Tomb : dégagé si l'on paie ce nombre de points de vie. */
      unlessLife?: number;
      /** Port Town : dégagé si l'on révèle un terrain d'un de ces types (Plains, Island). */
      unlessRevealLand?: string[];
      /** Bountiful Promenade : dégagé si l'on a au moins ce nombre d'adversaires. */
      unlessOpponents?: number;
      /** Arena of Glory, Luxury Suite… : dégagé si les adversaires contrôlent au moins ce nombre de terrains. */
      unlessOpponentLands?: number;
      /** Dragonskull Summit : dégagé si l'on contrôle un terrain d'un de ces types (Swamp, Mountain). */
      unlessControl?: string[];
      /** Blackcleave Cliffs : dégagé si l'on contrôle au plus ce nombre d'autres terrains. */
      unlessLandsAtMost?: number;
      /** Deserted Beach : dégagé si l'on contrôle au moins ce nombre d'autres terrains. */
      unlessLandsAtLeast?: number;
      /** Witch's Cottage : dégagé si l'on contrôle au moins `atLeast` autres permanents de ce type de terrain (« three or more other Swamps »). */
      unlessOthersOfType?: { type: string; atLeast: number };
    }
  /**
   * Mox Diamond : « If this artifact would enter, you may discard a land card instead. If you do, put this artifact onto the battlefield.
   * If you don't, put it into its owner's graveyard. » Lake of the Dead : « … sacrifice a Swamp instead … » (614.12 : remplacement à l'arrivée).
   */
  | { kind: "entersInstead"; optional: boolean; pay: { discard: string } | { sacrifice: string } }
  /** Aesi, Azusa : « You may play an additional land on each of your turns. » */
  /** `everyone` : Rites of Flourishing, « Each player may play an additional land on each of their turns. » */
  | { kind: "extraLandPlays"; count: number; everyone?: boolean }
  /**
   * « ~ doesn't untap during your untap step » (Traxos : `entersTapped`, « enters tapped and doesn't untap… ») ;
   * `attached` : « Enchanted creature doesn't untap during its controller's untap step » (Claustrophobia).
   */
  | { kind: "doesntUntap"; entersTapped?: boolean; attached?: boolean; /** Veldt : « …doesn't untap during your untap step if it has a depletion counter on it ». */ when?: StaticCondition }
  /** Meekstone, Hokori, Intruder Alarm : « Creatures with power 4 or greater don't untap during their controllers' untap steps » (tous les permanents du filtre, quel que soit leur contrôleur). */
  | { kind: "noUntapGroup"; filter: PermFilter }
  /** « Untap all creatures you control during each other player's untap step » (Drumbellower, Unwinding Clock). */
  | { kind: "untapEachOtherTurn"; filter: PermFilter }
  /** « Creatures can't attack you unless their controller pays {2} for each creature… » (X : nombre d'enchantements). */
  /**
   * Ghostly Prison, Propaganda : taxe par créature attaquante. `scope` : ce qui est protégé (`player` : « attack you », `both` : « you or planeswalkers
   * you control », `planeswalkers` : Onakke Oathkeeper) ; `mana` : symboles payés par créature en plus du générique (Norn's Annex : « {W/P} »).
   */
  | { kind: "attackTax"; amount: number | "enchantments"; scope?: "player" | "both" | "planeswalkers"; mana?: string }
  /** « You can't cast creature spells. » */
  | { kind: "cantCast"; types: string[] }
  | { kind: "cantPlayLands" }
  /** Conduit of Worlds : « You may play lands from your graveyard. » */
  | { kind: "landsFromGraveyard" }
  /** « You may cast artifact spells as though they had flash » (Shimmer Myr) ; `historic` : artefacts, légendaires, sagas (Raff Capashen). */
  /** « You may cast Spirit spells as though they had flash », « Any player may cast creature spells … » : `classes` = plusieurs catégories de sorts (l'une suffit), `everyone` = tout joueur, `when` = « As long as … ». */
  | { kind: "flashFor"; classes?: SpellClass[]; everyone?: boolean; when?: StaticCondition; types: string[]; historic?: boolean; /** Quicksilver : « as long as ~ is tapped ». */ whileTapped?: boolean; /** Captain Mar-Vell : « as long as an opponent has cast a spell this turn ». */ afterOpponentCast?: boolean }
  /** « You may cast this spell as though it had flash [if you pay {2} more to cast it | if <condition> | if X is 3 or less] » : agit depuis la main (Asinine Antics, Hungering Yeti, Silver Scrutiny). */
  | { kind: "selfFlash"; extraCost?: string; when?: StaticCondition; maxX?: number; /** Spider Climb, Lightning Reflexes : lancé hors vitesse de rituel, le permanent est sacrifié au prochain nettoyage. */ sacrificeOffTiming?: boolean }
  /** « Cast this spell only during combat / the declare blockers step on an opponent's turn / if you've cast another spell this turn » (Angelic Favor, Defiant Stand, Illusory Angel) : agit depuis la main. */
  | { kind: "castWhen"; steps?: string[]; turn?: "you" | "opponent"; attacked?: boolean; when?: StaticCondition; label: string }
  /** « Each opponent can cast spells only any time they could cast a sorcery » (Teferi, Mage of Zhalfir), « Players can cast spells only during their own turns » (Dosan). */
  | { kind: "castTiming"; who: "opponents" | "players"; mode: "sorcery" | "ownTurn" }
  /** « You can't cast more than one spell each turn. » */
  | { kind: "oneSpellPerTurn" }
  /** « If a source would deal damage to you, it deals double that damage to you instead. » (`self` : à ce permanent) */
  | { kind: "doubleDamage"; self: boolean }
  /** « Prevent all damage that would be dealt to you. » ; `counter` : Nine Lives (un marqueur à la place). */
  | { kind: "preventToYou"; counter?: string }
  /** Gisela, Blade of Goldnight : « If a source would deal damage to you or a permanent you control, prevent half that damage, rounded up » (615). */
  | { kind: "preventHalfToYours" }
  /** Fleecemane Lion : « As long as ~ is monstrous, it has hexproof and indestructible. » */
  | { kind: "monstrousKeywords"; keywords: string[] }
  /** Heart-Shaped Herb : « If a source an opponent controls would deal damage to you, prevent 1 of that damage. » */
  | { kind: "preventSome"; amount: number }
  /** Panther Habit : « If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it. » */
  | { kind: "damageToCounters" }
  /** Divine Visitation : les jetons de créature que vous créez sont remplacés par ce jeton (texte de la forme « 4/4 white Angel creature tokens with flying and vigilance »). */
  | { kind: "tokenReplace"; token: string }
  /** Parallel Lives, Doubling Season : « it creates twice that many of those tokens instead » (616). */
  | { kind: "tokenDouble" }
  /** Laboratory Maniac : « If you would draw a card while your library has no cards in it, you win the game instead. » */
  | { kind: "drawEmptyWins" }
  /** Notion Thief : les pioches d'un adversaire (sauf la première de son étape de pioche) deviennent les vôtres. */
  | { kind: "stealDraws" }
  /** 614.1a gain de vie remplacé (Rhox Faithmender, Angel of Vitality, Tainted Remedy, Sulfuric Vortex, Lich), appliqué par `changeLife`. */
  | { kind: "lifeGainReplace"; rep: LifeGainReplace; when?: StaticCondition }
  /** 614.11 pioche remplacée (Thought Reflection, Alhammarret's Archive, Obstinate Familiar, Blood Scrivener), appliquée par `drawReplacement`. */
  | { kind: "drawReplace"; rep: DrawReplace; when?: StaticCondition }
  /**
   * Hardened Scales (« that many plus one »), Corpsejack Menace, Doubling Season (« twice that many ») : les marqueurs mis
   * sur un permanent que vous contrôlez (`plusOne` : +1 ; sinon ×2). `counter` : seulement cette sorte ; `creature` : seulement une créature.
   */
  | { kind: "counterModify"; counter?: string; creature: boolean; plusOne: boolean; /** Ozolith : « an artifact or creature you control » : l'un de ces types. */ anyTypes?: string[]; /** Benevolent Hydra : « another creature you control » : pas la source. */ other?: boolean }
  /** Aether Refinery (« twice that many {E} »), Izzet Generatorium (« that many plus one {E} ») : l'énergie que reçoit le contrôleur (614.1a). */
  | { kind: "energyModify"; plusOne: boolean }
  /** « Prevent all combat damage that would be dealt to and dealt by creatures you control. » */
  | { kind: "preventCombatCreatures" }
  /** « Prevent all combat damage that would be dealt to this creature » (Guard Gomazoa), « … to and dealt by this creature » (Fog Bank), « Prevent all damage that would be dealt to ~ » (Sevinne). */
  | { kind: "preventDamage"; /** Weeping Angel : seulement les blessures infligées à une créature, mélangée ensuite dans la bibliothèque de son propriétaire. */ toCreatures?: boolean; shuffleTarget?: boolean; combat?: boolean; noncombat?: boolean; toSelf?: boolean; bySelf?: boolean; /** Champion Lancer : « … to this creature by creatures » (seulement les blessures des créatures). */ fromCreatures?: boolean; /** Phantom Nantuko : « … prevent that damage. Remove a +1/+1 counter from this creature. » */ removeCounter?: string }
  /**
   * Crystal Barricade, Emmara Tandris, Iroas, The Wanderer, Blessed Sanctuary : « Prevent all noncombat damage that would be dealt to other creatures you control »,
   * « … to creature tokens you control », « … to attacking creatures you control », « … to you and other permanents you control ».
   */
  | { kind: "preventDamageGroup"; filter: PermanentFilter; you?: boolean; others?: boolean; combat?: boolean; noncombat?: boolean }
  /** Defang, Sandskin : « Prevent all combat damage that would be dealt to and dealt by enchanted creature » (`to` : reçues, `by` : infligées). */
  | { kind: "preventDamageAttached"; to?: boolean; by?: boolean; combat?: boolean }
  /** Questing Beast : « Combat damage that would be dealt by creatures you control can't be prevented. » (615.12) */
  | { kind: "combatDamageUnpreventable" }
  /** 615.12 Excruciator : « Damage that would be dealt by this creature can't be prevented. » */
  | { kind: "selfDamageUnpreventable" }
  /** « If an instant or sorcery source you control would deal damage…, it deals that much damage plus 2… » */
  | { kind: "spellDamageBonus"; amount: number }
  /** Artist's Talent : blessures non liées au combat infligées par une source que tu contrôles à un adversaire ou à son permanent, plus N. */
  | { kind: "noncombatDamageBonus"; amount: number }
  /** Thor : « If another source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead » (combat compris). */
  | { kind: "otherSourceDamageBonus"; amount: number }
  /**
   * 614.1a modification de blessures (Furnace of Rath, Torbran, Fiery Emancipation, Lashknife Barrier, Divine Presence…) : source, destinataire,
   * opération (`damage-modify.ts`). `when` : Anthem of Rakdos (« As long as you have no cards in hand »), Far Fortune (« as long as your speed is 4 »).
   */
  | { kind: "damageModify"; mod: DamageModify; when?: StaticCondition }
  /**
   * 614.9 redirection (Pariah, Empyrial Archangel, Palisade Giant, Treacherous Link, Weathered Bodyguards…) : `damage-redirect.ts`,
   * appliquée par `routeDamage` (`reducer.ts`) via `activeDamageRedirects`. `when` : « As long as this creature is untapped ».
   */
  | { kind: "damageRedirect"; spec: DamageRedirectSpec; when?: StaticCondition }
  /** « When there are nine or more incarnation counters on ~, exile it. » */
  | { kind: "exileAtCounters"; counter: string; count: number }
  /**
   * Olag, Ludevic's Hubris : « As this creature transforms into ~, it becomes a copy of a creature card exiled with it, except … » (614.1c,
   * appliqué par `transformPermanent`) ; `counters` : « Put a number of +1/+1 counters on ~ equal to the number of creature cards exiled with it ».
   */
  | { kind: "transformCopyExiled"; except: CopyExcept; counters?: string }
  /** Tibalt, Cosmic Impostor : « As ~ enters, you get an emblem with "…" » (614.1c : sans pile ; l'emblème est lié à cet objet, `exileLink`). */
  | { kind: "enterEmblem"; text: string }
  /** Altar of the Pantheon : « Your devotion to each color and each combination of colors is increased by one. » (700.5). */
  | { kind: "devotionBonus"; amount: number }
  /** Emblème de Tibalt : « You may play cards exiled with ~, and you may spend mana as though it were mana of any color to cast those spells. » */
  | { kind: "playExiledLinked"; anyColor: boolean }
  | { kind: "playerShroud" }
  /** Dennick, Pious Apparition : « Cards in graveyards can't be the targets of spells or abilities. » */
  | { kind: "graveyardUntargetable" }
  | { kind: "skipDraw" }
  /** « Creatures you control can't attack. » */
  | { kind: "creaturesCantAttack" }
  /** « No more than one creature can attack (block) each combat. » */
  | { kind: "maxOne"; attack: boolean }
  /** Judoon Enforcers : « No more than one creature can attack you each combat. » (le contrôleur, pas ses planeswalkers). */
  | { kind: "maxOneAttacksYou" }
  /** Idris : « ~ has all activated and triggered abilities of the exiled card and gets +X/+X, where X is the exiled card's mana value » (couches 6 et 7c). */
  | { kind: "imprintAbilities"; ptMv?: boolean }
  /** Psychic Paper : « As this Equipment becomes attached to a creature, choose a creature card name and a creature type. » */
  | { kind: "chooseNameTypeOnAttach" }
  /** 502.3 : « You may choose not to untap ~ during your untap step » (The Pandorica, Rubinia Soulsinger). */
  | { kind: "mayStayTapped" }
  /** Oath of Teferi : « You may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once » (606.3). */
  | { kind: "loyaltyTwice" }
  /**
   * « No more than one creature can attack ~ each combat. » : les attaques se déclarent contre des
   * joueurs dans ce moteur, la limite est donc toujours respectée.
   */
  | { kind: "attackLimitSelf" }
  /** Ashling : « Elemental permanent spells you cast from your hand gain evoke {4} as you cast them. » */
  | { kind: "grantEvoke"; subtype: string; mana: string }
  /**
   * Darksteel Mutation, Witness Protection : la créature enchantée perd ses capacités et devient
   * autre chose (types, force et endurance de base, mots-clés, couleurs, nom).
   */
  /** « The "legend rule" doesn't apply to permanents (tokens) you control » (Sakashima, Cadric). */
  /** Benevolent Geist : « Noncreature spells you control can't be countered. » */
  | { kind: "uncounterable"; noncreature: boolean; /** Rhythm of the Wild : « Creature spells you control can't be countered ». */ creature?: boolean; /** Allosaurus Shepherd : « Green spells you control can't be countered ». */ color?: string }
/** Thousand-Year Elixir, Tyvar : « You may activate abilities of creatures you control as though those creatures had haste. » (302.6 : ne vaut pas pour attaquer) */
  | { kind: "abilitiesAsHaste" }
  /** Realmwalker, Bolas's Citadel : « You may look at the top card of your library any time. » (601.? / 400.? : la carte du dessus est visible de son propriétaire) */
  | { kind: "lookTop" }
  /** Oracle of Mul Daya : « Play with the top card of your library revealed. » (visible de tous les joueurs). */
  | { kind: "topRevealed" }
  /** Bohn, Beguiling Balladeer : « Each nonland card in your hand without foretell has foretell. Its foretell cost is equal to its mana cost reduced by {2}. » */
  | { kind: "grantForetell"; reduction: number }
  /**
   * Bolas's Citadel : « You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life
   * equal to its mana value rather than pay its mana cost. » ; Realmwalker : « You may cast creature spells of the chosen type
   * from the top of your library. » (`chosenType`, sans terrains).
   */
  /** One with the Multiverse : « You may play lands and cast spells … » ; Verge Rangers : terrains seulement (`noSpells`), sous condition (`when`) ; « cast creature spells » : `spellTypes`. */
  | { kind: "playFromTop"; lands: boolean; chosenType?: boolean; /** Traveling Chocobo : « cast Bird spells » (ce type de créature). */ spellSubtype?: string; lifeForMv?: boolean; noSpells?: boolean; spellTypes?: string[]; when?: StaticCondition; /** The Fourth Doctor : « a historic land or … a historic spell » (700.6). */ historic?: boolean; /** « Once each turn » (`turn`) / « Once during each of your turns » (`yourTurn`) : une fois par tour et par permanent (`altGrantTurn`). */ once?: "turn" | "yourTurn"; /** « When you do, create a Food token. » : capacité réflexe (603.12) mise sur la pile après le jeu. */ whenYouDo?: string }
  /** The Eighth Doctor : « Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If this permanent would leave the battlefield, exile it instead…" » */
  | { kind: "playFromGraveyard"; historic: boolean; permanentOnly: boolean; once: "turn" | "yourTurn"; exileIfLeaves: boolean }
  /** Benevolent Geist : « If ~ would be put into a graveyard from anywhere, exile it instead. » (614.1, remplacement de soi-même) */
  | { kind: "exileInsteadOfGraveyard" }
  /** 614.1a / 614.6 « would die / would be put into a graveyard … instead » (Possessed Skaab, Vren, Rest in Peace, Darksteel Colossus, Kumano) : `graveyard-replace`. */
  | { kind: "graveyardReplace"; rep: GraveyardReplace }
  | { kind: "noLegendRule"; tokensOnly: boolean; creaturesOnly?: boolean }
  /** The Master, Multiplied : « Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control. » */
  | { kind: "triggersSpareTokens" }
  /**
   * Clone, Sakashima : « You may have ~ enter as a copy of any creature on the battlefield » ;
   * `yours` : « another creature you control » ; `keepOthers` : « except it has ~'s other abilities ».
   */
  /** `opponents` : une créature d'un adversaire (Imposter Mech) ; `vehicleCrew` : « except it's a Vehicle artifact with crew 3 and it loses all other card types ». */
  /**
   * `filter` : ce qui peut être copié (Phyrexian Metamorph : « any artifact or creature on the battlefield », Copy Artifact, Vesuva), évalué pour le contrôleur de la source ;
   * `except` : « except it's a Pirate in addition to its other types and it has "…" » ; `tapped` : « enter tapped as a copy » (Vesuva).
   */
  | { kind: "enterAsCopy"; yours: boolean; keepOthers: boolean; /** Cursed Mirror : « As ~ enters, you may have it become a copy of … until end of turn » : redevient elle-même au nettoyage (514.2). */ untilEndOfTurn?: boolean; opponents?: boolean; vehicleCrew?: number; filter?: PermanentFilter; except?: CopyExcept; tapped?: boolean; /** The Master, Formed Anew : « a creature card in exile with a takeover counter on it » (une carte exilée, pas un permanent). */ exileCounter?: string }
  /**
   * Essence of the Wild : « Creatures you control enter as a copy of this creature » ; Infinite Reflection : « Nontoken creatures you
   * control enter as a copy of enchanted creature » (614.1c, appliqué en premier parmi les remplacements d'arrivée hors contrôle : 616.1c).
   */
  | { kind: "othersEnterAsCopy"; of: "self" | "enchanted"; nontoken: boolean }
  /**
   * Effet continu des couches 4 à 7b sur un groupe de permanents (613.1d, 613.4b) :
   * « Lands you control are every basic land type in addition to their other types » (Dryad of the Ilysian Grove),
   * « Nonbasic lands are Mountains » (Blood Moon), « Non-Archon creatures have base power and toughness 3/3 »,
   * « All creatures lose all abilities and have base power and toughness 1/1 ».
   * `addSubtypes` : sous-types ajoutés (« chosen » : le type choisi par la source ; « basicLandTypes » : les cinq) ;
   * `setSubtypes` : sous-types fixés (un terrain qui devient un type de terrain de base perd ses capacités, 305.7).
   */
  | { kind: "layered"; filters: PermFilter[]; addTypes?: string[]; addSubtypes?: string[] | "chosen" | "basicLandTypes"; setSubtypes?: string[]; basePT?: { power: number; toughness: number } | "manaValue"; loseAbilities?: boolean; /** Starfield of Nyx : « As long as you control five or more enchantments, … ». */ when?: StaticCondition; /** Archetypes : « Creatures your opponents control lose deathtouch and can't have or gain deathtouch » (couche 6 ; `forbid` : aucun effet ne le redonne). */ loseKeywords?: string[]; forbid?: boolean; /** Secret Arcade : « … and permanent spells you control are enchantments … » (les sorts de permanent sur la pile aussi). */ spellsToo?: boolean }
  /** Control Magic : « You control enchanted creature. » (couche 2, 613.1b). */
  | { kind: "controlAttached" }
  | { kind: "becomes"; typeLine: string; power: string; toughness: string; keywords: string[]; colors?: string[]; name?: string; /** Lignify : seuls les types de créature changent, les autres types restent. */ keepTypes?: boolean; /** Swift Reconfiguration : un Véhicule (ses capacités et ses caractéristiques restent) avec cet équipage. */ vehicleCrew?: number; /** Imprisoned in the Moon : capacités données (couche 6, après la perte des autres). */ grantText?: string[] };

/** Quelles créatures un bloqueur doit être : le filtre (couleur, type…) ET, s'il y en a, l'un des mots-clés (« creatures with flying or reach »). */
export interface BlockerMatch {
  filter?: PermFilter;
  /** Mots-clés de combat, capitalisés comme `hasKeyword` (« Flying », « Reach »). */
  keywords?: string[];
}

/** Quels permanents un effet statique touche ou compte (« other legendary creatures you control »). */
export interface PermFilter {
  /** Types de carte exigés, tous à la fois (« artifact creatures ») ; vide : tout permanent. */
  types: string[];
  /** Types de carte exclus (« nonland permanents »). */
  notTypes?: string[];
  /** Pas la source elle-même. */
  others?: boolean;
  /** La source seulement (Sylvan Advocate : « this creature and land creatures you control get +2/+2 »). */
  self?: boolean;
  legendary?: boolean;
  nonlegendary?: boolean;
  token?: boolean;
  nontoken?: boolean;
  commander?: boolean;
  /** « Attacking Elves you control » : seulement les créatures qui attaquent. */
  attacking?: boolean;
  /** Saryth : « Other tapped creatures you control » / « Other untapped creatures you control ». */
  tapped?: boolean;
  untapped?: boolean;
  /** Ce type de créature (ou de permanent : « Equipment »). */
  subtype?: string;
  /** Le type choisi en arrivant par la source. */
  chosenType?: boolean;
  /** L'une de ces couleurs. */
  colors?: string[];
  /** « creature and/or Vehicle » (Born to Drive) : ce sous-type convient aussi, sans le type exigé. */
  orSubtype?: string;
  /** « Nonbasic lands » : sans le supertype de base. */
  nonbasic?: boolean;
  /** Hagra Mauling : « basic lands ». */
  basic?: boolean;
  /** « Non-Archon creatures » : sans ce type de créature. */
  notSubtype?: string;
  /** « creature you control with a +1/+1 counter on it » (Hamza) : au moins un marqueur de ce genre. */
  withCounter?: string;
  /** Thunderclap Wyvern : « creatures you control with flying » : porte l'un de ces mots-clés (`without` : n'en porte aucun). */
  withKeyword?: { keywords: string[]; without?: boolean };
  /** Maze Glider : « multicolored creatures you control » (105.2) : au moins deux couleurs. */
  multicolored?: boolean;
  /** Vannifar, Evolved Enigma : « colorless creature you control » (105.2c) : aucune couleur. */
  colorless?: boolean;
  /** Secret Plans : « Face-down creatures you control » (`true`) ; Whisperwood Elemental : « face-up » (`false`). */
  faceDown?: boolean;
  /** Goblin Mutant : « creature with power 3 or greater » : force (ou endurance) actuelle au moins / au plus N. */
  stat?: { stat: "power" | "toughness"; cmp: "ge" | "le"; n: number };
  /** Wave Goodbye, Damning Verdict : sans marqueur (`none`), avec un marqueur quelconque (`any`). */
  counters?: "none" | "any";
  /** Matt Murdock, Iron Man : permanent modifié (700.9). */
  modified?: boolean;
  /** Folk Hero : « Commander creatures you own » : appartient au contrôleur de la source (propriétaire, pas contrôleur). */
  owned?: boolean;
  /** Banish to Another Universe : « historic permanents » (700.6 : artefact, légendaire ou Saga). */
  historic?: boolean;
  /** À qui sont les permanents (par rapport au contrôleur de la source). */
  whose: "you" | "opponents" | "all";
}

/** Un nombre lu dans le texte : « for each … », « where X is the number of … ». */
export type CountSpec =
  | { kind: "permanents"; filter: PermFilter }
  /** « color among permanents you control » */
  | { kind: "colors"; filter: PermFilter }
  /** « cards in your hand » */
  | { kind: "hand" }
  /** « (creature) cards in your graveyard » */
  | { kind: "graveyard"; types: string[]; whose: "you" | "all"; subtype?: string; /** « instant and sorcery cards » : l'un ou l'autre des types (au lieu de tous). */ anyOf?: boolean; /** « noncreature, nonland cards » : aucun de ces types. */ notTypes?: string[] }
  /** Oskar : « different mana value among cards in your graveyard ». */
  | { kind: "graveyardManaValues" }
  /** Domaine : « basic land type among lands you control ». */
  | { kind: "domain" }
  /** Avatar of Growth : « opponent you have » (adversaires encore dans la partie). */
  | { kind: "opponents"; /** Rose, Cutthroat Raider : « opponent you attacked » (ce tour, attaqué lui-même et non un de ses planeswalkers). */ attacked?: boolean; /** Anya : « opponent whose life total is less than half their starting life total ». */ belowHalfStarting?: boolean; /** Smuggler's Share : « opponent who drew two or more cards this turn ». */ drewAtLeast?: number; /** « … who had two or more lands enter the battlefield under their control this turn ». */ landsAtLeast?: number }
  /** « the number of Elves you control plus the number of Elf cards in your graveyard » (Abomination of Llanowar) */
  | { kind: "sum"; parts: CountSpec[] }
  /** « the greatest power among creatures you control », « the total power of creatures you control » */
  | { kind: "power"; filter: PermFilter; total: boolean; /** Ghalta the Immovable : « the greatest toughness among creatures you control ». */ toughness?: boolean }
  /** « cards exiled with it » (Unlicensed Hearse) */
  | { kind: "exiledWith" }
  /** « the total mana value of noncreature artifacts you control » (Metalwork Colossus) */
  | { kind: "manaValue"; filter: PermFilter }
  /** Dragon Man : « the greatest mana value among noncreature permanents you control and noncreature cards in your graveyard ». */
  | { kind: "greatestManaValue"; permanents: PermFilter; graveyardNotTypes: string[] }
  /** Délire : « N or more card types among cards in your graveyard » : le nombre de types de cartes différents dans votre cimetière (205.2a). */
  | { kind: "graveyardTypes"; /** Pyrogoyf, Tarmogoyf : « among cards in all graveyards ». */ all?: boolean }
  /** Door of Destinies : « for each charge counter on this artifact » (marqueur en minuscules, comme dans `counters`). */
  | { kind: "selfCounters"; counter: string }
  /** Groupe (700.8) : « creature in your party » (au plus un Clerc, un Voleur, un Guerrier et un Magicien). */
  | { kind: "party" }
  /** Hot Pursuit : « two or more players have lost the game ». */
  | { kind: "playersLost" }
  /** Marqueurs d'un joueur : « experience counter you have » (Kelsien), « poison counter your opponents have » (Vishgraz). */
  | { kind: "playerCounters"; counter: string; whose: "you" | "opponents" }
  /** « the amount of life you gained this turn », « 1 life you gained this turn » (Licia). */
  | { kind: "lifeGainedThisTurn" }
  /** Blaster Hulk : « {E} you've paid or lost this turn ». */
  | { kind: "energySpentThisTurn" }
  /** « your life total ». */
  | { kind: "lifeTotal" }
  /** Dévotion (700.5) : « your devotion to black », « … to black and red » (symboles de mana des permanents que vous contrôlez). */
  | { kind: "devotion"; colors: string[] }
  /** « differently named lands you control » (Field of the Dead, Myriad Landscape). */
  | { kind: "namedLands" }
  /** « card you've drawn this turn » (Inspired Fire). */
  | { kind: "drawnThisTurn" }
  /**
   * « Aura attached to it », « Equipment attached to it », « Aura and Equipment attached to it » : les permanents attachés
   * à la créature que la source enchante ou équipe (Strong Back, Golem-Skin Gauntlets), sinon à la source elle-même (Kor Spiritdancer).
   */
  | { kind: "attached"; subtypes: string[] }
  /** Adversaires qui ont perdu des PV ce tour, ou à qui des blessures ont été infligées ce tour. */
  | { kind: "opponentsHurt"; how: "lostLife" | "dealtDamage" }
  /** « creature that died this turn », « … under your control this turn », « Zubera that died this turn ». */
  | { kind: "diedThisTurn"; whose?: "you" | "opponents"; subtype?: string; /** « the total power of Daleks that died this turn » : la somme des forces au lieu du nombre. */ totalPower?: boolean }
  /** Rose Tyler : « suspended card you own » (702.62b). */
  | { kind: "suspended" }
  /** Kate Stewart : « time counters among permanents you control ». */
  | { kind: "countersAmong"; counter: string; filter: PermFilter };

/**
 * Condition d'un effet statique : « as long as … » (Krosan Beast, Mire Kavu, Vedalken Infiltrator).
 * `min` / `max` : bornes (incluses) du nombre compté ; `player` : « you have 30 or more life », « an opponent has no cards in hand »
 * (un adversaire suffit) ; `self` : « it's attacking », « it's untapped ».
 */
export type StaticCondition =
  | { kind: "count"; count: CountSpec; min?: number; max?: number; /** Zimone, All-Questioning : « you control a prime number of lands ». */ prime?: boolean }
  | { kind: "player"; whose: "you" | "opponent"; stat: "life" | "hand" | "graveyard" | "castThisTurn" | "drawnThisTurn" | "speed" | "lifeGainedThisTurn" | "attackedThisTurn" | "attackersThisTurn" | "belowHalfStartingLife" | "energySpentThisTurn" | "loyaltyActivatedThisTurn" | "landsEnteredThisTurn" | "creaturesEnteredThisTurn" | "damageTakenThisTurn"; min?: number; max?: number }
  /** « if A and B » : toutes les conditions (Zimone, All-Questioning). */
  | { kind: "all"; conds: StaticCondition[] }
  | { kind: "self"; state: "attacking" | "attackingAlone" | "untapped" | "tapped" | "enteredThisTurn" | "notInCombat" | "enchanted" | "equipped" | "ringBearer" | "yourTurn" | "opponentTurn" | /** Imminence : son coût d'imminence a été payé. */ "impendingPaid" }
  /** « it has a +1/+1 counter on it », « it has three or more oil counters on it » (marqueur en minuscules, comme dans `counters`). */
  | { kind: "selfCounters"; counter: string; min?: number; max?: number }
  /** « you have the city's blessing » (702.131), « you're the monarch » (724). */
  | { kind: "designation"; which: "citysBlessing" | "monarch" | "completedDungeon" | "initiative" | "opponentMonarch" }
  /** « a creature died this turn » (Purple Worm, Diregraf Rebirth) : une créature est morte pendant le tour en cours. */
  | { kind: "creatureDied" }
  /** Coven (Augur of Autumn) : « you control three or more creatures with different powers ». */
  | { kind: "coven" }
  /** « you've cast another spell this turn », « another green spell » (Illusory Angel, Talara's Battalion) : un autre sort lancé ce tour par ce joueur (de cette couleur). */
  | { kind: "castOther"; color?: string }
  /** « if it targets a tapped creature » (Fate of the Sun-Cryst) : une des cibles choisies en lançant le sort correspond au filtre. */
  | { kind: "targets"; filter: PermanentFilter }
  /** Verge Rangers : « an opponent controls more lands than you » (un adversaire suffit). */
  | { kind: "opponentControlsMore"; filter: PermFilter }
  /** Hagra Mauling : « an opponent controls no basic lands » (un adversaire suffit ; le filtre est lu « you control » et compté chez chaque adversaire). */
  | { kind: "opponentControlsNo"; filter: PermFilter }
  /** ED-E, Lonesome Eyebot : « the number of attacking creatures is greater than the number of quest counters on ~ ». */
  | { kind: "compare"; a: CountSpec; b: CountSpec };

const COLOR_WORDS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const PERMANENT_TYPES = ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"];
/** Pluriels irréguliers des types de créature. */
const IRREGULAR_PLURALS: Record<string, string> = { heroes: "Hero", elves: "Elf", dwarves: "Dwarf", wolves: "Wolf", werewolves: "Werewolf", fungi: "Fungus", homunculi: "Homunculus", mice: "Mouse", octopi: "Octopus" };

function capitalize(w: string): string {
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

/** « Zombies » → « Zombie », « Elves » → « Elf », « Sphinxes » → « Sphinx ». */
function singularSubtype(word: string): string {
  const low = word.toLowerCase();
  if (IRREGULAR_PLURALS[low]) return IRREGULAR_PLURALS[low]!;
  if (/(x|ch|sh)es$/.test(low)) return capitalize(low.slice(0, -2));
  if (/s$/.test(low) && !/ss$/.test(low)) return capitalize(low.slice(0, -1));
  return capitalize(low);
}

/** Un mot qui ne peut pas être un type de créature : on renonce plutôt que de deviner. */
const NOT_SUBTYPES = /^(attacking|blocking|tapped|untapped|enchanted|equipped|modified|multicolored|colorless|monocolored|face-down|cards?|spells?|players?|opponents?|that|with|without|each|all|another|target)$/i;

/**
 * « other legendary creatures », « Horses », « nonland permanents », « creature token » :
 * le groupe nominal devant « you control ». `whose` est fixé par l'appelant.
 */
function parsePermanentGroup(text: string, whose: PermFilter["whose"]): PermFilter | null {
  // Goblin Mutant : « untapped creature with power 3 or greater ».
  const stat = / with (power|toughness) (\d+) or (greater|less)$/i.exec(text.trim());
  if (stat) {
    const base = parsePermanentGroup(text.trim().slice(0, stat.index), whose);
    return base && !base.stat ? { ...base, stat: { stat: stat[1]!.toLowerCase() as "power" | "toughness", cmp: stat[3]!.toLowerCase() === "greater" ? "ge" : "le", n: parseInt(stat[2]!, 10) } } : null;
  }
  let words = text.trim().split(/\s+/);
  const filter: PermFilter = { types: [], whose };
  if (words[0] && /^(other|another)$/i.test(words[0])) {
    filter.others = true;
    words = words.slice(1);
  }
  if (words.length === 0) return null;
  const noun = words[words.length - 1]!;
  const low = noun.toLowerCase();
  const nounType = low.replace(/s$/, "");
  if (PERMANENT_TYPES.includes(nounType)) filter.types.push(nounType);
  else if (low === "permanents" || low === "permanent") {
    /* tout permanent */
  } else if (low === "tokens" || low === "token") filter.token = true;
  else if (/^[A-Z]/.test(noun) && !NOT_SUBTYPES.test(noun)) filter.subtype = singularSubtype(noun);
  else return null;
  for (const w of words.slice(0, -1)) {
    const lw = w.toLowerCase();
    if (lw === "legendary") filter.legendary = true;
    else if (lw === "nonlegendary") filter.nonlegendary = true;
    else if (lw === "nontoken") filter.nontoken = true;
    else if (lw === "nonbasic") filter.nonbasic = true;
    else if (lw === "basic") filter.basic = true;
    else if (/^non-[a-z]/i.test(w) && !filter.notSubtype) filter.notSubtype = capitalize(w.slice(4));
    else if (lw === "token") filter.token = true;
    else if (lw === "commander") filter.commander = true;
    else if (lw === "modified") filter.modified = true;
    else if (lw === "multicolored") filter.multicolored = true;
    else if (lw === "colorless") filter.colorless = true;
    else if (lw === "historic") filter.historic = true;
    else if (lw === "face-down") filter.faceDown = true;
    else if (lw === "face-up") filter.faceDown = false;
    else if (lw === "attacking") filter.attacking = true;
    else if (lw === "tapped") filter.tapped = true;
    else if (lw === "untapped") filter.untapped = true;
    else if (COLOR_WORDS[lw]) (filter.colors ??= []).push(COLOR_WORDS[lw]!);
    else if (PERMANENT_TYPES.includes(lw)) filter.types.push(lw);
    else if (lw.startsWith("non") && PERMANENT_TYPES.includes(lw.slice(3))) (filter.notTypes ??= []).push(lw.slice(3));
    else if (/^[A-Z]/.test(w) && !NOT_SUBTYPES.test(w) && !filter.subtype) filter.subtype = capitalize(w);
    else return null;
  }
  return filter;
}

/** « artifact creatures », « Walls », « creatures with flying or reach », « black creatures » : le bloqueur visé, ou `null` si on ne sait pas le lire. */
function parseBlockerMatch(text: string): BlockerMatch | null {
  const t = text.trim();
  const kw = /^(?:non-?\w+ )?creatures with ([a-z]+)(?: or ([a-z]+))?$/i.exec(t);
  if (kw) {
    const keywords = [kw[1]!, kw[2]].filter((k): k is string => !!k).map(capitalize);
    return keywords.every((k) => ["Flying", "Reach", "Defender", "Menace", "Haste", "Trample", "Vigilance", "Deathtouch", "Lifelink", "Shadow", "Horsemanship"].includes(k)) ? { filter: { types: ["creature"], whose: "all" }, keywords } : null;
  }
  const filter = parsePermanentGroup(t, "all");
  if (!filter || !(filter.types.includes("creature") || filter.subtype)) return null;
  return { filter };
}

/** « creatures you control », « Zombies your opponents control », « creatures on the battlefield », « all creatures ». */
function parsePermanentSubject(text: string): PermFilter | null {
  let m: RegExpExecArray | null;
  let t = text.trim().replace(/^each (?=.+ (?:you control|your opponents control|an opponent controls)\b)/i, "");
  // Thunderclap Wyvern : « creatures you control with flying », « creatures you control without flying or reach ».
  const statSuffix = / with (power|toughness) (\d+) or (greater|less)$/i.exec(t);
  if (statSuffix) {
    const base = parsePermanentSubject(t.slice(0, statSuffix.index));
    return base && !base.stat ? { ...base, stat: { stat: statSuffix[1]!.toLowerCase() as "power" | "toughness", cmp: statSuffix[3]!.toLowerCase() === "greater" ? "ge" : "le", n: parseInt(statSuffix[2]!, 10) } } : null;
  }
  const kwFilter = / (with|without) ((?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate)(?:(?:,| or|,? or) (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate))*)$/i.exec(t);
  if (kwFilter) {
    const base = parsePermanentSubject(t.slice(0, kwFilter.index));
    const keywords = kwFilter[2]!.toLowerCase().split(/,? or |, /).filter(Boolean);
    return base && !base.withKeyword ? { ...base, withKeyword: { keywords, ...(kwFilter[1]!.toLowerCase() === "without" ? { without: true } : {}) } } : null;
  }
  // « creatures you control with a +1/+1 counter on it ».
  const anyCounter = / with (an? counter|no counters|counters) on (?:it|them)$/i.exec(t);
  if (anyCounter) {
    const base = parsePermanentSubject(t.slice(0, anyCounter.index));
    return base ? { ...base, counters: /^no/i.test(anyCounter[1]!) ? "none" : "any" } : null;
  }
  const withCounter = / with an? (\+1\/\+1|-1\/-1|[a-z]+) counters? on (?:it|them)$/i.exec(t);
  if (withCounter) {
    const base = parsePermanentSubject(t.slice(0, withCounter.index));
    return base ? { ...base, withCounter: withCounter[1]!.toLowerCase() } : null;
  }
  // Folk Hero : « Commander creatures you own ».
  if (/^commander creatures you own$/i.test(t)) return { types: ["creature"], commander: true, owned: true, whose: "all" };
  if ((m = /^(.+?) you control( of the chosen type)?$/i.exec(t))) {
    const f = parsePermanentGroup(m[1]!, "you");
    if (f && m[2]) f.chosenType = true;
    return f;
  }
  if ((m = /^(.+?) (?:your opponents control|an opponent controls)$/i.exec(t))) return parsePermanentGroup(m[1]!, "opponents");
  if ((m = /^(.+?) on the battlefield$/i.exec(t))) return parsePermanentGroup(m[1]!, "all");
  if ((m = /^(?:all|each) (.+)$/i.exec(t))) return parsePermanentGroup(m[1]!, "all");
  // « Nonbasic lands », « Non-Archon creatures » : un groupe sans « you control » parle de tous les permanents.
  if (/^non-?[a-z]+ [a-z]+s$/i.test(t)) return parsePermanentGroup(t, "all");
  return null;
}

/**
 * La valeur de X : « the number of … », « the greatest power among creatures you control »,
 * « the total power of creatures you control ».
 */
export function parseXValue(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/\.$/, "");
  if ((m = /^the number of (.+)$/i.exec(t))) return parseCount(m[1]!);
  if ((m = /^the (greatest|total) (power|toughness) (?:among|of) (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[3]!);
    if (!f || f.types.join() !== "creature") return null;
    return { kind: "power", filter: f, total: m[1]!.toLowerCase() === "total", ...(m[2]!.toLowerCase() === "toughness" ? { toughness: true } : {}) };
  }
  if ((m = /^the total mana value of (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { kind: "manaValue", filter: f } : null;
  }
  return null;
}

/** Ce que l'on compte : « artifact you control », « color among permanents you control », « card in your hand ». */
export function parseCount(text: string): CountSpec | null {
  let m: RegExpExecArray | null;
  const t = text.trim().replace(/\.$/, "");
  if (/^cards? in your hand$/i.test(t)) return { kind: "hand" };
  if (/^cards? exiled with (?:~|it)$/i.test(t)) return { kind: "exiledWith" };
  if (/^suspended cards? you own$/i.test(t)) return { kind: "suspended" };
  if ((m = /^(?:the number of )?([a-z]+) counters among (.+)$/i.exec(t)) && !/^(?:\+1|-1)/.test(m[1]!)) {
    const f = parsePermanentSubject(m[2]!);
    if (f) return { kind: "countersAmong", counter: m[1]!.toLowerCase(), filter: f };
  }
  if ((m = /^([a-z]+|\+1\/\+1|-1\/-1) counters? on (?:~|it|this [a-z]+)$/i.exec(t))) return { kind: "selfCounters", counter: m[1]!.toLowerCase() };
  // Born to Drive : « for each creature and/or Vehicle you control ».
  // Butch DeLoria : « for each other Rogue and/or Snake you control ».
  if ((m = /^((?:other )?[a-z]+|(?:other )?[A-Z][a-z]+) and\/or ([A-Z][a-z]+) you control$/.exec(t))) {
    const f = parsePermanentSubject(`${m[1]!} you control`);
    return f ? { kind: "permanents", filter: { ...f, orSubtype: m[2]! } } : null;
  }
  // Multani, Yavimaya's Avatar : « for each land you control and each land card in your graveyard ».
  const andEach = /^(.+?) and each (.+)$/i.exec(t);
  if (andEach) {
    const parts = [parseCount(andEach[1]!), parseCount(andEach[2]!)];
    if (parts.every((p): p is CountSpec => !!p)) return { kind: "sum", parts };
  }
  // « the number of Elves you control plus the number of Elf cards in your graveyard ».
  const plus = /^(.+?) plus (?:the number of )?(.+)$/i.exec(t);
  if (plus) {
    const parts = [parseCount(plus[1]!), parseCount(plus[2]!)];
    return parts.every((p): p is CountSpec => !!p) ? { kind: "sum", parts } : null;
  }
  if ((m = /^([A-Z][a-z]+) cards? in (your|all) graveyards?$/.exec(t)) && !/^(Creature|Artifact|Enchantment|Land|Instant|Sorcery|Planeswalker)$/.test(m[1]!)) {
    return { kind: "graveyard", types: [], whose: m[2]!.toLowerCase() === "your" ? "you" : "all", subtype: m[1]! };
  }
  // Bedlam Reveler : « instant and sorcery cards in your graveyard » ; Ghalta-like : « noncreature, nonland cards in your graveyard ».
  if ((m = /^(instant|sorcery|creature|artifact|enchantment|land|planeswalker) (?:and|or|and\/or) (instant|sorcery|creature|artifact|enchantment|land|planeswalker) cards? in your graveyard$/i.exec(t))) {
    return { kind: "graveyard", types: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], whose: "you", anyOf: true };
  }
  if ((m = /^non(creature|land|artifact|enchantment)(?:, | and )non(creature|land|artifact|enchantment) cards? in your graveyard$/i.exec(t))) {
    return { kind: "graveyard", types: [], whose: "you", notTypes: [m[1]!.toLowerCase(), m[2]!.toLowerCase()] };
  }
  if (/^different mana values? among cards in your graveyard$/i.test(t)) return { kind: "graveyardManaValues" };
  if (/^creatures? in your party$/i.test(t)) return { kind: "party" };
  if ((m = /^([a-z]+) counters? (you|your opponents) have$/i.exec(t)) && !/^(?:\+1|-1)/.test(m[1]!)) {
    return { kind: "playerCounters", counter: m[1]!.toLowerCase(), whose: /^you$/i.test(m[2]!) ? "you" : "opponents" };
  }
  if (/^(?:the amount of life|1 life) you(?:'ve| have)? gained this turn$/i.test(t)) return { kind: "lifeGainedThisTurn" };
  if (/^\{E\} you(?:'ve| have)? paid or lost this turn$/i.test(t)) return { kind: "energySpentThisTurn" };
  if (/^your life total$/i.test(t)) return { kind: "lifeTotal" };
  if ((m = /^your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))?$/i.exec(t))) {
    const letter: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return { kind: "devotion", colors: [m[1]!, m[2]].filter((c): c is string => !!c).map((c) => letter[c.toLowerCase()]!) };
  }
  if (/^differently named lands you control$/i.test(t)) return { kind: "namedLands" };
  if (/^cards? you've drawn this turn$/i.test(t)) return { kind: "drawnThisTurn" };
  if ((m = /^(Auras?|Equipment)(?: and (Auras?|Equipment))? attached to (?:it|~)$/.exec(t))) {
    return { kind: "attached", subtypes: [m[1]!, m[2]].filter((s): s is string => !!s).map((s) => s.replace(/s$/, "")) };
  }
  if ((m = /^(the total power of )?(creatures?|[A-Z][a-z]+) that died (?:under (your|your opponents') control )?this turn$/.exec(t))) {
    const sub = /^creatures?$/.test(m[2]!) ? undefined : m[2]!.replace(/s$/, "");
    return { kind: "diedThisTurn", ...(m[3] ? { whose: m[3] === "your" ? "you" : "opponents" } : {}), ...(sub ? { subtype: sub } : {}), ...(m[1] ? { totalPower: true } : {}) };
  }
  if ((m = /^opponents? who (lost life|(?:was|were) dealt damage) this turn$/i.exec(t))) return { kind: "opponentsHurt", how: /^lost/i.test(m[1]!) ? "lostLife" : "dealtDamage" };
  if (/^basic land types? among lands you control$/i.test(t)) return { kind: "domain" };
  if (/^opponents? you have$/i.test(t)) return { kind: "opponents" };
  if (/^opponents? you attacked(?: this turn)?$/i.test(t)) return { kind: "opponents", attacked: true };
  if ((m = /^opponents? who (drew (\w+) or more cards|had (\w+) or more lands enter the battlefield under their control) this turn$/i.exec(t))) {
    const n = numberOf((m[2] ?? m[3])!);
    if (n !== undefined) return m[2] ? { kind: "opponents", drewAtLeast: n } : { kind: "opponents", landsAtLeast: n };
  }
  if (/^opponents? whose life totals? (?:is|are) less than half their starting life totals?$/i.test(t)) return { kind: "opponents", belowHalfStarting: true };
  if (/^attacking creatures?$/i.test(t)) return { kind: "permanents", filter: { types: ["creature"], whose: "all", attacking: true } };
  if ((m = /^((?:creature|artifact|enchantment|land|instant|sorcery|planeswalker) )?cards? in (your|all) graveyards?$/i.exec(t))) {
    return { kind: "graveyard", types: m[1] ? [m[1].trim().toLowerCase()] : [], whose: m[2]!.toLowerCase() === "your" ? "you" : "all" };
  }
  // Descend (Basking Capybara) : « four or more permanent cards in your graveyard » (carte de permanent : artefact, créature, enchantement, terrain, planeswalker ou bataille).
  if ((m = /^permanent cards? in (your|all) graveyards?$/i.exec(t))) {
    return { kind: "graveyard", types: ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"], whose: m[1]!.toLowerCase() === "your" ? "you" : "all", anyOf: true };
  }
  if ((m = /^colors? among (.+)$/i.exec(t))) {
    const f = parsePermanentSubject(m[1]!);
    return f ? { kind: "colors", filter: f } : null;
  }
  const f = parsePermanentSubject(t);
  return f ? { kind: "permanents", filter: f } : null;
}
const SPELL_TYPES = ["creature", "artifact", "enchantment", "instant", "sorcery", "planeswalker", "battle"];

/** « +1 », « -1 », « +X » (X vaut 1 : multiplié ensuite par le nombre compté). */
function ptValue(v: string): number {
  return /x$/i.test(v) ? (v.startsWith("-") ? -1 : 1) : parseInt(v, 10) || 0;
}

/**
 * Les capacités entre guillemets en fin de phrase : « has "A" », « has "A" and "B" », « gets +1/+1 and has flying and "A" ».
 * Rend le reste (« gets +1/+1 and has flying », vide si seulement des guillemets) et les textes, ou `null`.
 */
export function quotedGrants(text: string): { rest: string; quotes: string[] } | null {
  const quotes: string[] = [];
  let rest = text.trim();
  let q: RegExpExecArray | null;
  while ((q = /^(.*?)(?:,? and |, | )"([^"]+)"$/i.exec(rest))) {
    quotes.unshift(q[2]!);
    rest = q[1]!.trim();
  }
  if (quotes.length === 0 || rest.includes('"')) return null;
  rest = rest.replace(/^ha(?:s|ve)$/i, "").replace(/,?(?: and)? ha(?:s|ve)$/i, "").trim();
  return { rest, quotes };
}

/**
 * « gets +1/+1 », « has flying », « gets +1/+1 and has flying », « gets +1/+1 for each artifact you control »,
 * « get +X/+X, where X is the number of legendary creatures you control ».
 */
function grant(text: string): { keywords: string[]; power: number; toughness: number; perCount?: CountSpec; addTypes?: string[]; grantText?: string[] } | null {
  let power = 0;
  let toughness = 0;
  let keywords: string[] = [];
  let perCount: CountSpec | undefined;
  let rest = text.trim();
  // Faith's Fetters, Gelid Shackles : « …, and its activated abilities can't be activated (unless they're mana abilities) » (fin de phrase).
  const noActivate = /,?(?: and)? its activated abilities can't be activated( unless they're mana abilities)?$/i.exec(rest);
  if (noActivate) {
    keywords.push(noActivate[1] ? CANT_ACTIVATE_NONMANA : CANT_ACTIVATE);
    rest = rest.slice(0, noActivate.index).trim();
  }
  // Provocation (701.15) : « Enchanted creature gets +2/+2 and is goaded » : provoquée par le contrôleur de la source.
  // The Sound of Drums : « Enchanted creature is goaded » (seul).
  const goaded = /(?:^|,?(?: and)? )is goaded$/i.exec(rest);
  if (goaded) {
    keywords.push(GOADED);
    rest = rest.slice(0, goaded.index).trim();
  }
  // Vow of Duty : « gets +2/+2, has vigilance, and can't attack you or planeswalkers you control » (« you » : le contrôleur de l'Aura).
  const cantYou = /,?(?: and)? can't attack you or planeswalkers you control$/i.exec(rest);
  if (cantYou) {
    keywords.push(CANT_ATTACK_SOURCE_CONTROLLER);
    rest = rest.slice(0, cantYou.index).trim().replace(/^(gets? [+-][^,]*), (ha(?:s|ve) [^,]+)$/i, "$1 and $2");
  }
  // Ace's Baseball Bat : « it has first strike and must be blocked by a Dalek if able ».
  const mustBlockedBy = /,?(?: and)? must be blocked by an? ([A-Z][\w-]*) if able$/.exec(rest);
  if (mustBlockedBy) {
    keywords.push(mustBeBlockedBy(mustBlockedBy[1]!));
    rest = rest.slice(0, mustBlockedBy.index).trim();
  }
  // Predatory Impetus : « gets +3/+3, must be blocked if able, and is goaded ».
  const mustBlocked = /,?(?: and)? must be blocked if able$/i.exec(rest);
  if (mustBlocked) {
    keywords.push(MUST_BE_BLOCKED);
    rest = rest.slice(0, mustBlocked.index).trim();
  }
  // Raven Wings : « …, has flying, and is a Bird in addition to its other types » (couche 4 : un type de créature en plus).
  let addTypes: string[] | undefined;
  const addType = /,?(?: and)? (?:is|are) an? ([A-Z][a-z]+) in addition to its other types$/.exec(rest);
  if (addType) {
    addTypes = [addType[1]!];
    rest = rest.slice(0, addType.index).replace(/^(gets? [+-][^,]*), (ha(?:s|ve) )/i, "$1 and $2");
  }
  // « …, where X is the number of … » : à la fin de la phrase.
  const where = /^(.*), where X is the number of (.+)$/i.exec(rest);
  if (where) {
    if (!/[+-]X\//i.test(where[1]!)) return null;
    const c = parseCount(where[2]!);
    if (!c) return null;
    perCount = c;
    rest = where[1]!;
  }
  const pt = /^gets? ([+-](?:\d+|X))\/([+-](?:\d+|X))(?: for each (.+?))?(?: and ((?:ha(?:s|ve)|can't|attacks) .+))?$/i.exec(rest);
  if (pt) {
    if (/x/i.test(pt[1]! + pt[2]!) !== !!where) return null;
    power = ptValue(pt[1]!);
    toughness = ptValue(pt[2]!);
    if (pt[3]) {
      if (perCount) return null;
      const c = parseCount(pt[3]);
      if (!c) return null;
      perCount = c;
    }
    rest = pt[4] ?? "";
  } else if (where) return null;
  // Whispersilk Cloak : « Equipped creature can't be blocked and has shroud. »
  const unblockable = /^can't be blocked(?: and (.+))?$/i.exec(rest);
  if (unblockable) {
    keywords.push(CANT_BE_BLOCKED);
    rest = unblockable[1] ?? "";
  }
  // Pacifism, Arrest… : « Enchanted creature can't attack or block », « gets +2/+2 and can't block », « attacks each combat if able ».
  const duty = /^(?:can't (attack|block)(?: or (attack|block))?|(attacks each combat if able))(?: and (.+))?$/i.exec(rest);
  if (duty) {
    if (duty[3]) keywords.push(ATTACKS_EACH_COMBAT);
    for (const w of [duty[1], duty[2]]) if (w) keywords.push(w.toLowerCase() === "attack" ? CANT_ATTACK : CANT_BLOCK);
    rest = duty[4] ?? "";
  }
  // Royal Role : « Enchanted creature gets +1/+1 and has ward {1} » : le Ward est une capacité donnée en texte (couche 6).
  let grantText: string[] | undefined;
  const ward = /^(?:has|have) ward ((?:\{[^}]+\})+)$/i.exec(rest);
  if (ward) {
    grantText = [`Ward ${ward[1]!}`];
    rest = "";
  }
  if (rest) {
    const has = /^(?:has|have) (.+)$/i.exec(rest);
    if (!has) return null;
    keywords = [...keywords, ...keywordList(has[1]!)];
    if (keywords.some((k) => ![CANT_BE_BLOCKED, CANT_ATTACK, CANT_BLOCK, ATTACKS_EACH_COMBAT, CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, CANT_ATTACK_SOURCE_CONTROLLER].includes(k) && !mustBeBlockedBySubtype(k) && !/^[a-z]+( [a-z]+)?$/.test(k))) return null;
  }
  return { keywords, power, toughness, ...(perCount ? { perCount } : {}), ...(addTypes ? { addTypes } : {}), ...(grantText ? { grantText } : {}) };
}

/**
 * Seigneurs : « Legendary creatures you control get +X/+X… », « Horses you control have haste »,
 * « You, planeswalkers you control, and other creatures you control have hexproof ».
 */
function parseAnthem(line: string, noQuoted = false): StaticAbility | null {
  // Sylvan Advocate : « As long as you control six or more lands, … land creatures you control get +2/+2 » : la condition en tête.
  const lead = /^as long as ([^,]+), (.+)$/i.exec(line);
  if (lead) return parseAnthem(`${lead[2]!} as long as ${lead[1]!}`, noQuoted);
  // Nadaar, Voracious Hunter… : « Other creatures you control get +1/+1 as long as <condition> » (condition autre qu'un nombre de permanents).
  const general = /^(.+?) as long as (.+)$/i.exec(line);
  if (general && !/^you control (?:\w+) or more /i.test(general[2]!)) {
    const when = parseStaticCondition(general[2]!);
    const base = when ? parseAnthemBase(general[1]!, noQuoted) : null;
    if (when && base && base.kind === "anthem") return { ...base, when };
  }
  // Métal : « Artifacts you control have shroud as long as you control three or more artifacts ».
  const cond = /^(.+?) as long as you control (\w+) or more (.+)$/i.exec(line);
  let condition: { count: CountSpec; min: number } | undefined;
  let l = line;
  if (cond) {
    const min = NUMBER_WORDS[cond[2]!.toLowerCase()] ?? parseInt(cond[2]!, 10);
    const f = parsePermanentSubject(`${cond[3]!} you control`);
    if (!Number.isFinite(min) || !f) return null;
    condition = { count: { kind: "permanents", filter: f }, min };
    l = cond[1]!;
  }
  const out = parseAnthemBase(l, noQuoted);
  return out && condition && out.kind === "anthem" ? { ...out, condition } : condition ? null : out;
}

function parseAnthemBase(l: string, noQuoted = false): StaticAbility | null {
  const m = /^(.+? (?:you control|you own|your opponents control|an opponent controls|on the battlefield)(?: of the chosen type| with an? (?:\+1\/\+1 |-1\/-1 |[a-z]+ )?counters? on (?:it|them)| with counters on them| with(?:out)? (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate)(?:(?:,| or|,? or) (?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate))*)?|you|all [a-z-]+(?: [a-z-]+)?) (gets? .+|ha(?:s|ve) .+)$/i.exec(l);
  if (!m) return null;
  // « All Slivers have "{2}, Sacrifice this permanent: Draw a card." », « Creatures you control get +1/+0 and have "Whenever …" » :
  // capacités données entre guillemets (couche 6), vérifiées par `parsePermanentAbilities`.
  const quoted = !noQuoted && /"$/.test(m[2]!) ? quotedGrants(m[2]!) : null;
  if (quoted) {
    const filters = m[1]!.split(/,\s*and\s+|,\s*|\s+and\s+/).filter(Boolean).map((part) => parsePermanentSubject(part.replace(/^each /i, "")));
    const g = quoted.rest ? grant(quoted.rest) : { keywords: [], power: 0, toughness: 0 };
    if (!g || g.addTypes || filters.length === 0 || !filters.every((f): f is PermFilter => !!f)) return null;
    return { kind: "anthem", filters, ...g, grantText: quoted.quotes };
  }
  // Matt Murdock : « Each creature you control with a counter on it has ward {1} » ; Danny Pink, Folk Hero : « Creatures you control have "Whenever …" ».
  // Cyberman Patrol : « Artifact creatures you control have afflict 3 » : mot-clé défini par son rappel (capacités déclenchées
  // seulement) ; le rappel est donné en texte (couche 6).
  const reminder = /^ha(?:s|ve) ([a-z]+(?: [a-z]+)?(?: \d+)?)$/i.exec(m[2]!);
  const reminderLines = reminder ? keywordReminderLines(reminder[1]!) : null;
  if (reminderLines?.length && reminderLines.every((r) => /^(?:When|Whenever|At) /.test(r) && !/^When this \w+ (?:enters|dies)/.test(r))) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (!filter) return null;
    return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, grantText: reminderLines };
  }
  // Cayth, Famed Mechanist : « Other nontoken creatures you control have fabricate 1 » (capacité déclenchée d'arrivée, 702.123a : elle se déclenche
  // pour une créature qui arrive pendant que l'effet s'applique, 603.6d).
  const fabricate = /^ha(?:s|ve) fabricate (\d+)$/i.exec(m[2]!);
  if (fabricate) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (!filter) return null;
    return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, grantText: [`Fabricate ${fabricate[1]!}`] };
  }
  const text = /^ha(?:s|ve) (?:"((?:When|Whenever|At) .+)"|(ward (?:\{[^}]+\})+))$/i.exec(m[2]!);
  if (text) {
    const filter = parsePermanentSubject(m[1]!.replace(/^each /i, ""));
    if (!filter) return null;
    const granted = text[1] ?? text[2]!.replace(/^ward/i, "Ward");
    return { kind: "anthem", filters: [filter], keywords: [], power: 0, toughness: 0, grantText: [granted] };
  }
  const parts = m[1]!.split(/,\s*and\s+|,\s*|\s+and\s+/).filter(Boolean);
  const filters: PermFilter[] = [];
  let you = false;
  for (const part of parts) {
    if (/^you$/i.test(part)) {
      you = true;
      continue;
    }
    // Sylvan Advocate : « this creature and land creatures you control » (la source et les autres, chacune une seule fois).
    if (/^~$/.test(part) && parts.length > 1) {
      filters.push({ types: [], whose: "all", self: true });
      continue;
    }
    const f = parsePermanentSubject(part);
    if (!f) return null;
    filters.push(f);
  }
  const g = grant(m[2]!);
  if (!g) return null;
  if (you) {
    // Seuls la défense talismanique et le linceul ont un sens pour un joueur ici.
    if (g.power || g.toughness || g.keywords.some((k) => k !== "hexproof" && k !== "shroud")) return null;
    return { kind: "anthem", filters, keywords: g.keywords, power: 0, toughness: 0, player: g.keywords };
  }
  return { kind: "anthem", filters, ...g };
}

export type SpellClass = { colors: string[]; types: string[]; notTypes: string[]; legendary?: boolean; subtypes?: string[]; colorless?: boolean };

/**
 * Les sorts concernés par une réduction : « Black creature », « Legendary », « Instant and sorcery »,
 * « Aura and Equipment », « Angel spells and Human », « Dragon », « Colorless », « Noncreature », ou rien.
 */
function parseSpellClass(text: string): SpellClass | null {
  const out: SpellClass = { colors: [], types: [], notTypes: [] };
  const t = text.replace(/ spells (and|or) /gi, " $1 ").trim();
  if (!t) return out;
  const parts = t.split(/,\s*(?:and |or )?|\s+(?:and|or)\s+/).filter(Boolean);
  if (parts.length > 1) {
    // Une alternative : des types de carte, ou des sous-types.
    for (const p of parts) {
      const low = p.toLowerCase();
      if (SPELL_TYPES.includes(low)) out.types.push(low);
      else if (/^[A-Z][a-z]+$/.test(p) && !NOT_SUBTYPES.test(p)) (out.subtypes ??= []).push(p);
      else return null;
    }
    return out.types.length > 0 && out.subtypes ? null : out;
  }
  const words = t.split(/\s+/);
  for (const [i, w] of words.entries()) {
    const low = w.toLowerCase();
    if (COLOR_WORDS[low] && out.colors.length === 0) out.colors.push(COLOR_WORDS[low]!);
    else if (low === "colorless") out.colorless = true;
    else if (low === "legendary") out.legendary = true;
    else if (SPELL_TYPES.includes(low) && out.types.length === 0) out.types.push(low);
    else if (low.startsWith("non") && SPELL_TYPES.includes(low.slice(3))) out.notTypes.push(low.slice(3));
    else if (i === words.length - 1 && /^[A-Z][a-z]+$/.test(w) && !NOT_SUBTYPES.test(w)) out.subtypes = [w];
    else return null;
  }
  return out;
}


/** « Spirit spells », « creature and enchantment spells », « sorcery spells and Dragon spells », « spells » (aucune restriction : liste vide) ; `null` si le groupe n'est pas lu. */
export function parseFlashClasses(text: string): SpellClass[] | null {
  const t = text.trim().replace(/\s*\bspells?$/i, "").trim();
  if (!t) return [];
  const out: SpellClass[] = [];
  for (const part of t.split(/\s+spells\s+(?:and|or)\s+/i)) {
    const c = parseSpellClass(part);
    if (!c || (c.colors.length === 0 && c.types.length === 0 && c.notTypes.length === 0 && !c.legendary && !c.subtypes && !c.colorless)) return null;
    out.push(c);
  }
  return out;
}

/** Ce sort (face lancée) fait-il partie de cette catégorie ? Même lecture que les réductions de coût. */
export function spellClassMatches(c: SpellClass, spell: { typeLine: string; colors: string[]; oracleText?: string }): boolean {
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  if (c.colors.length > 0 && !c.colors.some((x) => spell.colors.includes(x))) return false;
  if (c.colorless && spell.colors.length > 0) return false;
  if (c.types.length > 0 && !c.types.some(has)) return false;
  if (c.notTypes.some(has)) return false;
  if (c.legendary && !has("legendary")) return false;
  if (c.subtypes && !c.subtypes.some((t) => typeLineHasCreatureType(spell.typeLine, spell.oracleText ?? "", t))) return false;
  return true;
}

const BEFORE_COMBAT_STEPS = ["untap", "upkeep", "draw", "main1", "beginCombat"];
const COMBAT_STEPS = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];
/** Phrases de « Cast ~ only … » qui désignent des étapes : [texte anglais, étapes, libellé français]. */
const CAST_STEP_PHRASES: [RegExp, string[], string][] = [
  [/^during combat before blockers are declared$/i, ["beginCombat", "declareAttackers"], "pendant le combat, avant la déclaration des bloqueurs"],
  [/^during combat after blockers are declared$/i, ["declareBlockers", "combatDamage", "endCombat"], "pendant le combat, après la déclaration des bloqueurs"],
  [/^during combat$/i, COMBAT_STEPS, "pendant le combat"],
  [/^during the declare attackers step$/i, ["declareAttackers"], "pendant l'étape de déclaration des attaquants"],
  [/^during the declare blockers step$/i, ["declareBlockers"], "pendant l'étape de déclaration des bloqueurs"],
  [/^(?:before combat or during combat )?before blockers are declared$/i, ["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers"], "avant la déclaration des bloqueurs"],
  [/^before the combat damage step$/i, ["untap", "upkeep", "draw", "main1", "beginCombat", "declareAttackers", "declareBlockers"], "avant l'étape des blessures de combat"],
  [/^during your end step$/i, ["end"], "pendant ta étape de fin de tour"],
  [/^during an opponent's upkeep$/i, ["upkeep"], "pendant l'entretien d'un adversaire"],
  [/^during your declare attackers step$/i, ["declareAttackers"], "pendant ton étape de déclaration des attaquants"],
  [/^before attackers are declared$/i, BEFORE_COMBAT_STEPS, "avant la déclaration des attaquants"],
  [/^after combat$/i, ["main2", "end", "cleanup"], "après le combat"],
  [/^during an opponent's turn, before attackers are declared$/i, BEFORE_COMBAT_STEPS, "avant la déclaration des attaquants"],
  [/^during an opponent's turn after their upkeep step$/i, ["draw", "main1", "beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat", "main2", "end", "cleanup"], "après l'entretien"],
];

/** Le reste d'un « Cast ~ only … » : étapes, tour, condition (plusieurs morceaux reliés par « and only »). */
function parseCastWhen(rest: string): StaticAbility | null {
  const out: { steps?: string[]; turn?: "you" | "opponent"; attacked?: boolean; when?: StaticCondition; labels: string[] } = { labels: [] };
  for (const raw of rest.split(/ and only /i)) {
    const part = raw.trim();
    let m: RegExpExecArray | null;
    if ((m = /^if (.+)$/i.exec(part))) {
      if (/^you(?:'ve| have) been attacked this step$/i.test(m[1]!)) {
        out.attacked = true;
        out.labels.push("si tu es attaqué");
      } else {
        const when = parseStaticCondition(m[1]!);
        if (!when || out.when) return null;
        out.when = when;
        out.labels.push("si la condition est remplie");
      }
      continue;
    }
    if (/^during your turn$/i.test(part)) {
      out.turn = "you";
      out.labels.push("pendant ton tour");
      continue;
    }
    if (/^during an opponent's turn$/i.test(part)) {
      out.turn = "opponent";
      out.labels.push("pendant le tour d'un adversaire");
      continue;
    }
    let ok = false;
    for (const [re, steps, fr] of CAST_STEP_PHRASES) {
      const on = /^(.+?) on (an opponent's|your) turn(?:( before blockers are declared))?$/i.exec(part);
      const onPart = on ? (on[1]! + (on[3] ?? "")).trim() : "";
      const target = on && re.test(onPart) ? onPart : part;
      if (!re.test(target)) continue;
      if (out.steps) return null;
      out.steps = steps;
      out.labels.push(fr);
      if (on && target === onPart) {
        out.turn = /^your$/i.test(on[2]!) ? "you" : "opponent";
        out.labels.push(out.turn === "you" ? "pendant ton tour" : "au tour d'un adversaire");
      }
      ok = true;
      break;
    }
    if (!ok) return null;
  }
  if (!out.steps && !out.turn && !out.attacked && !out.when) return null;
  return { kind: "castWhen", ...(out.steps ? { steps: out.steps } : {}), ...(out.turn ? { turn: out.turn } : {}), ...(out.attacked ? { attacked: true } : {}), ...(out.when ? { when: out.when } : {}), label: out.labels.join(", ") };
}

/**
 * Une ligne qui porte deux effets statiques : Inkfathom Infiltrator « ~ can't block and can't be blocked. »,
 * Sneaky Homunculus « ~ can't block or be blocked by creatures with power 2 or greater. » ; `null` si la ligne n'est pas de ce genre.
 */
export function parseStaticPair(line: string): StaticAbility[] | null {
  const l = line.replace(/\.$/, "").trim();
  let m: RegExpExecArray | null;
  // Incarnations (Wonder) : « As long as this card is in your graveyard and you control an Island, creatures you control have flying. »
  if ((m = /^as long as ~ is in your graveyard(?: and (.+?))?, (creatures you control (?:have|get) .+)$/i.exec(l))) {
    const st = parseStaticLine(m[1] ? `As long as ${m[1]}, ${m[2]!}` : m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1));
    if (st?.kind === "anthem") return [{ ...st, fromGraveyard: true }];
  }
  // Terrains « Thriving » : « This land enters tapped. As it enters, choose a color other than red. »
  if ((m = /^~ enters tapped\. as it enters, choose a color other than (white|blue|black|red|green)$/i.exec(l))) return [{ kind: "entersTapped" }, { kind: "chooseType", what: "color", options: colorsOtherThan(m[1]!) }];
  if (/^~ can't block and can't be blocked$/i.test(l)) return [{ kind: "restriction", block: true }, { kind: "cantBeBlocked" }];
  // Lieutenant (Thunderfoot Baloth) : « As long as you control your commander, ~ gets +2/+2 and other creatures you control get +2/+2 and have trample. »
  if ((m = /^(?:[A-Z][a-z]+ — )?as long as (.+?), ~ (gets [+-]\d+\/[+-]\d+(?: and has [a-z ]+)?) and ((?:other )?[a-z ]+? you control gets? [+-]\d+\/[+-]\d+(?: and ha(?:s|ve) [a-z ]+)?)$/i.exec(l))) {
    const a = parseStaticLine(`As long as ${m[1]!}, ~ ${m[2]!}`);
    const b = parseStaticLine(`As long as ${m[1]!}, ${m[3]!}`);
    if (a && b) return [a, b];
  }
  if ((m = /^~ can't block or be blocked by creatures with power (\d+) or (greater|less)$/i.exec(l))) {
    const greater = m[2]!.toLowerCase() === "greater";
    const n = parseInt(m[1]!, 10);
    return [{ kind: "cantBlockMatch", power: { cmp: greater ? "ge" : "le", n } }, { kind: "cantBeBlocked", by: { stat: "power", cmp: greater ? "ge" : "le", n } }];
  }
  return null;
}

const COLOR_WORD_LETTER: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
/** Les quatre autres couleurs, en lettres (« a color other than red »). */
function colorsOtherThan(word: string): string[] {
  const not = COLOR_WORD_LETTER[word.toLowerCase()];
  return ["W", "U", "B", "R", "G"].filter((c) => c !== not);
}

/** Lit une ligne d'effet statique (le nom de la carte déjà remplacé par « ~ »). */
/** `noQuoted` : sans la lecture des capacités données entre guillemets (quand l'une d'elles n'est pas lue). */
export function parseStaticLine(line: string, opts: { noQuoted?: boolean } = {}): StaticAbility | null {
  const read = parseStaticLineRaw(line, opts);
  if (read) return read;
  // Barbara Wright : « History Teacher — Sagas you control have read ahead. » : un mot de capacité (207.2c) sans effet de jeu, quel que soit le texte qui suit.
  const word = /^(?!Revolt\b|Metalcraft\b|Max speed\b)[A-Z][A-Za-z'!?,.]*(?: [A-Za-z'!?,.]+)* — (.+)$/.exec(line);
  return word ? parseStaticLineRaw(word[1]!, opts) : null;
}

function parseStaticLineRaw(line: string, opts: { noQuoted?: boolean } = {}): StaticAbility | null {
  // Mot de capacité sans effet de jeu (Khârn : « Berzerker — ~ attacks … », « The Betrayer — If damage … ») ; « Revolt — » reste (Narnam Renegade).
  const l = line.replace(/^metalcraft — /i, "").replace(/^(?!Revolt\b)[A-Z][a-z]+(?: [A-Za-z]+)* — (?=If\b|~ |As long as\b)/, "").replace(/\.$/, "").replace(/\. this effect reduces only the amount of colored mana you pay$/i, "").trim();
  let m: RegExpExecArray | null;
  // Valentin, Dean of the Vein : « … would die, exile it instead. When you do, … » : le remplacement (la capacité réflexe est lue par `parsePermanentAbilities`).
  {
    const refl = /^(if .+? would die, exile it instead)\. When you do, /i.exec(l);
    if (refl) {
      const st = parseStaticLine(refl[1]!, opts);
      if (st?.kind === "graveyardReplace") return st;
    }
  }
  if (/^you have no maximum hand size$/i.test(l)) return { kind: "noMaxHandSize" };
  if (/^if an opponent would face a villainous choice, they face that choice an additional time$/i.test(l)) return { kind: "villainExtra" };
  if (/^while voting, you may vote an additional time$/i.test(l)) return { kind: "extraVote" };
  const handWord = (w: string): number | undefined => NUMBER_WORDS[w.toLowerCase()] ?? ({ eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 } as Record<string, number>)[w.toLowerCase()];
  // Taille maximale de main (402.2) : « Your maximum hand size is increased by one », « Each opponent's maximum hand size is reduced by seven », « Your maximum hand size is eight ».
  if ((m = /^(your|each opponent's) maximum hand size is (increased|reduced) by (\w+)$/i.exec(l)) && handWord(m[3]!) !== undefined) {
    const n = handWord(m[3]!)!;
    return { kind: "maxHandSize", who: /^your$/i.test(m[1]!) ? "you" : "opponents", delta: /^reduced$/i.test(m[2]!) ? -n : n };
  }
  if ((m = /^your maximum hand size is (\w+)$/i.exec(l)) && handWord(m[1]!) !== undefined) return { kind: "maxHandSize", who: "you", set: handWord(m[1]!)! };
  if (/^improvise$/i.test(l)) return { kind: "improvise" };
  if (/^ascend$/i.test(l)) return { kind: "ascend" };
  // Omniscience, One with the Multiverse, Demon of Fate's Design : coûts alternatifs donnés (`grantedAltCosts`).
  if (/^you may cast spells from your hand without paying their mana costs$/i.test(l)) return { kind: "castAltGrant", cost: "free", zones: ["hand"] };
  if (/^once during each of your turns, you may cast a spell from your hand or the top of your library without paying its mana cost$/i.test(l)) {
    return { kind: "castAltGrant", cost: "free", zones: ["hand", "top"], oncePerTurn: true };
  }
  // As Foretold : « Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast with mana value X or less, where X is the number of time counters on ~ ».
  if ((m = /^once each turn, you may pay \{0\} rather than pay the mana cost for a spell you cast with mana value x or less, where x is the number of (\w+) counters on ~$/i.exec(l))) {
    return { kind: "castAltGrant", cost: "free", zones: "any", oncePerTurn: true, anyTurn: true, maxMvCounters: m[1]!.toLowerCase() };
  }
  if ((m = /^once during each of your turns, you may cast an? (artifact|creature|enchantment|instant|sorcery|planeswalker) spell by paying life equal to its mana value rather than paying its mana cost$/i.exec(l))) {
    return { kind: "castAltGrant", cost: "lifeForMv", zones: "any", spellTypes: [m[1]!.toLowerCase()], oncePerTurn: true };
  }
  // Ashad, the Lone Cyberman ; Rassilon, the War President : mots-clés de sort donnés (victime, conspiration).
  if ((m = /^(the first|each) ((?:non)?legendary )?((?:non)?(?:artifact|creature|enchantment|instant|sorcery|planeswalker) )?spell you cast (from exile )?(each turn )?has (casualty \d+|conspire)$/i.exec(l)) && (m[1]!.toLowerCase() === "each") === !m[5]) {
    const type = m[3]?.trim().toLowerCase();
    return {
      kind: "grantSpellKeyword",
      keyword: m[6]!.replace(/^\w/, (c) => c.toUpperCase()),
      types: type && !type.startsWith("non") ? [type] : [],
      notTypes: type?.startsWith("non") ? [type.slice(3)] : [],
      ...(m[2]?.toLowerCase().startsWith("non") ? { nonlegendary: true } : {}),
      ...(m[4] ? { fromExile: true } : {}),
      ...(m[5] ? { firstEachTurn: true } : {}),
    };
  }
  // Peri Brown : « The first historic spell you cast each turn has convoke » ; Ian Chesterton : « Each Saga spell you cast has replicate. The replicate cost is equal to its mana cost. »
  if ((m = /^(the first|each) (historic|[A-Z][a-z]+) spell you cast (each turn )?has (convoke|replicate)(\. the replicate cost is equal to its mana cost)?$/i.exec(l)) && (m[1]!.toLowerCase() === "each") === !m[3] && (m[4]!.toLowerCase() === "replicate") === !!m[5]) {
    const historic = m[2]!.toLowerCase() === "historic";
    if (!historic && !/^[A-Z]/.test(m[2]!)) return null;
    return { kind: "grantSpellKeyword", keyword: m[4]!.charAt(0).toUpperCase() + m[4]!.slice(1).toLowerCase(), types: [], notTypes: [], ...(historic ? { historic: true } : { subtype: m[2]! }), ...(m[3] ? { firstEachTurn: true } : {}) };
  }
  // Silverquill Lecturer : « Creature spells you cast have demonstrate » (702.144a, capacité déclenchée du sort).
  if ((m = /^((?:non)?(?:artifact|creature|enchantment|instant|sorcery|planeswalker) )?spells you cast have (demonstrate)$/i.exec(l))) {
    const type = m[1]?.trim().toLowerCase();
    return { kind: "grantSpellKeyword", keyword: "Demonstrate", types: type && !type.startsWith("non") ? [type] : [], notTypes: type?.startsWith("non") ? [type.slice(3)] : [] };
  }
  if (/^sagas you control have read ahead$/i.test(l)) return { kind: "sagasReadAhead" };
  // Jo Grant : « Each historic card in your hand has cycling {2}{W}. »
  if ((m = /^each (historic|artifact|creature|enchantment|instant|sorcery|planeswalker|land) card in your hand has ((?:[a-z]+)?cycling (?:\{[^}]+\})+)$/i.exec(l))) {
    const w = m[1]!.toLowerCase();
    return { kind: "handGrant", text: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), ...(w === "historic" ? { historic: true } : { types: [w] }) };
  }
  // Aminatou, Veil Piercer : le coût de miracle est lu par `miracleCostFor` à la pioche.
  if ((m = /^each (artifact|creature|enchantment|instant|sorcery|planeswalker|nonland) card in your hand has miracle\. its miracle cost is equal to its mana cost reduced by \{(\d+)\}$/i.exec(l))) {
    return { kind: "grantMiracle", type: m[1]!.toLowerCase(), reduce: parseInt(m[2]!, 10) };
  }
  // Underworld Breach : le coût d'échappée est lu par `escapeGranted` au lancement.
  if ((m = /^each (nonland|artifact|creature|enchantment|instant|sorcery|instant and sorcery|permanent) card in your graveyard has escape\. the escape cost is equal to the card's mana cost plus exile (\w+) other cards from your graveyard$/i.exec(l)) && NUMBER_WORDS[m[2]!.toLowerCase()]) {
    return { kind: "grantEscape", count: NUMBER_WORDS[m[2]!.toLowerCase()]!, type: m[1]!.toLowerCase() };
  }
  if ((m = /^the first activated ability of an? (artifact|creature|land|enchantment|planeswalker) you activate each turn costs \{(\d+)\} less to activate$/i.exec(l))) {
    return { kind: "abilityCostReduction", type: m[1]!.toLowerCase(), amount: parseInt(m[2]!, 10) };
  }
  if (/^no more than one creature can attack ~ each combat$/i.test(l)) return { kind: "attackLimitSelf" };
  if ((m = /^(\w+) permanent spells you cast from your hand gain evoke ((?:\{[^}]+\})+) as you cast them$/i.exec(l))) {
    return { kind: "grantEvoke", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), mana: m[2]! };
  }
  if (/^players have no maximum hand size$/i.test(l)) return { kind: "noMaxHandSizeAll" };
  if (/^~ enters tapped$/i.test(l)) return { kind: "entersTapped" };
  // Spider-Woman (Authority of the Consuls, Blind Hunter) : « Artifacts and creatures your opponents control enter tapped. »
  if ((m = /^(.+?) enter tapped$/i.exec(l)) && !/~|\bthey\b|\bit\b/i.test(m[1]!)) {
    const whose = / your opponents control$/i.test(m[1]!) ? "opponents" : / you control$/i.test(m[1]!) ? "you" : null;
    const nouns = m[1]!.replace(/ (?:your opponents|you) control$/i, "").split(/,? and |, /i);
    if (whose) {
      const filters = nouns.map((n) => parsePermanentGroup(n, whose));
      if (filters.every((f): f is PermFilter => !!f)) return { kind: "othersEnterTapped", filters };
    }
  }
  // Oath of Gideon : « Each planeswalker you control enters with an additional loyalty counter on it. » ; « Each other creature you control enters with an additional +1/+1 counter on it. »
  // Curator Beastie : « Colorless creatures you control enter with two additional +1/+1 counters on them. »
  if ((m = /^(?:each )?(.+?) you control enters? with (an|one|two|three) additional (\+1\/\+1|loyalty|[a-z]+) counters? on (?:it|them)$/i.exec(l))) {
    const filter = parsePermanentGroup(m[1]!, "you");
    const n = { an: 1, one: 1, two: 2, three: 3 }[m[2]!.toLowerCase()]!;
    if (filter) return { kind: "othersEnterWithCounters", filter, counter: counterKey(m[3]!), count: n };
  }
  // Displaced Dinosaurs : « As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types. »
  if ((m = /^as an? (.+?) you control enters, it becomes an? (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)creature in addition to its other types$/.exec(l.charAt(0).toLowerCase() + l.slice(1)))) {
    const filter = parsePermanentGroup(m[1]!, "you");
    if (filter) return { kind: "othersEnterAs", filter, power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), subtypes: m[4]!.trim().split(" ").filter(Boolean) };
  }
  // Primo, the Unbounded : « ~ enters with twice X +1/+1 counters on it. »
  if ((m = /^~ enters with twice x (\+1\/\+1) counters on it$/i.exec(l))) return { kind: "entersWithCounters", counter: counterKey(m[1]!), count: "X", each: 2 };
  if ((m = /^~ enters( tapped)? with (a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\d+) (\+\d+\/\+\d+|-\d+\/-\d+|first strike|double strike|[a-z]+) counters? on it$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const w = m[2]!.toLowerCase();
    return { kind: "entersWithCounters", ...(m[1] ? { tapped: true } : {}), counter: counterKey(m[3]!), count: w === "x" ? "X" : (words[w] ?? parseInt(w, 10)) };
  }
  // Myojin of Night's Reach : « ~ enters with a divinity counter on it if you cast it from your hand. »
  if ((m = /^~ enters with (an?) ([a-z]+) counter on it if you cast it from your hand$/i.exec(l))) {
    return { kind: "entersWithCounters", counter: counterKey(m[2]!), count: 1, condition: "castFromHand" };
  }
  // Golgari Grave-Troll : « ~ enters with a +1/+1 counter on it for each creature card in your graveyard » ;
  // Stag Beetle : « ~ enters with X +1/+1 counters on it, where X is the number of other creatures on the battlefield » ;
  // Bone Devourer : « ~ enters with a number of +1/+1 counters on it equal to the number of creatures that died this turn ».
  {
    const KIND = "(\\+1\\/\\+1|-1\\/-1|[a-z]+)";
    const per =
      new RegExp(`^~ enters with (a|an|one|two|three|four|five) ${KIND} counters? on it for each (.+)$`, "i").exec(l) ??
      new RegExp(`^~ enters with (X) ${KIND} counters on it, where X is the number of (.+)$`, "i").exec(l) ??
      new RegExp(`^~ enters with (a number of) ${KIND} counters on it equal to the number of (.+)$`, "i").exec(l);
    if (per && !/\btime (?:it|~) was kicked\b/i.test(per[3]!)) {
      const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, x: 1, "a number of": 1 };
      const spec = parseCount(per[3]!);
      if (spec) return { kind: "entersWithCounters", counter: counterKey(per[2]!), count: words[per[1]!.toLowerCase()] ?? 1, per: spec };
    }
  }
  // Déchaîner (702.98a), émeute (702.136a) : le contrôleur choisit en arrivant ; sans le marqueur, l'émeute donne la célérité.
  if ((m = /^you may have ~ enter with a \+1\/\+1 counter on it(\. if you don't, it gains haste)?$/i.exec(l))) {
    return { kind: "entersWithCounters", counter: "+1/+1", count: 1, condition: m[1] ? "riot" : "chosen" };
  }
  // Multikicker (Batroc, Everflowing Chalice, Joraga Warcaller) : « ~ enters with a +1/+1 counter on it for each time it was kicked. »
  if ((m = /^~ enters with (a|an|one|two|three) (\+1\/\+1|-1\/-1|charge|time|fade|level|shield|stun|oil|ice|quest) counters? on (?:it|him|her|them) for each time (?:it|he|she|~) was kicked$/i.exec(l))) {
    const each = ({ a: 1, an: 1, one: 1, two: 2, three: 3 } as Record<string, number>)[m[1]!.toLowerCase()]!;
    return { kind: "entersWithCounters", counter: m[2]!.toLowerCase(), count: "kicks", ...(each > 1 ? { each } : {}) };
  }
  // Plusieurs kickers (702.33b, Anavolver, Cetavolver) : « If ~ was kicked with its {1}{U} kicker, it enters with two +1/+1 counters on it and with flying. »
  if ((m = /^if ~ was kicked with its ((?:\{[^}]+\})+) kicker, it enters with (a|an|one|two|three|four|five|\d+) (\+1\/\+1) counters? on it(?: and with (.+))?$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    const w = m[2]!.toLowerCase();
    const extra = m[4] ? enteringWith(m[4]) : {};
    if (extra) return { kind: "entersWithCounters", counter: m[3]!, count: words[w] ?? parseInt(w, 10), condition: "kicked", kickedWith: m[1]!.toUpperCase(), ...extra };
  }
  // Untamed Kavu : « If ~ was kicked, it enters with three +1/+1 counters on it. »
  if ((m = /^if ~ was kicked, it enters with (a|an|one|two|three|four|five|six|\d+) (\+1\/\+1|-1\/-1) counters? on it$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "kicked" };
  }
  // Soif de sang (702.54) : « If an opponent was dealt damage this turn, ~ enters with N +1/+1 counters on it. »
  if ((m = /^if an opponent was dealt damage this turn, ~ enters with (a|an|one|two|three|four|five|six|\d+) (\+1\/\+1) counters? on it$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "bloodthirst" };
  }
  // Échappée (702.138c) : « This creature escapes with a +1/+1 counter on it. »
  if ((m = /^~ escapes with (a|an|one|two|three|four|five|six|\d+) (\+1\/\+1) counters? on it$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "escaped" };
  }
  if ((m = /^toxic (\d+)$/i.exec(l))) return { kind: "toxic", n: parseInt(m[1]!, 10) };
  if ((m = /^~ can't block as long as it has an? (\+1\/\+1) counter on it$/i.exec(l))) return { kind: "restriction", block: true, whileCounter: m[1]! };
  // Narnam Renegade : « Revolt — ~ enters with a +1/+1 counter on it if a permanent left the battlefield under your control this turn. »
  if ((m = /^revolt\s*[—–-]\s*~ enters with (a|an|one|two|three|\d+) (\+1\/\+1|-1\/-1) counters? on it if a permanent left the battlefield under your control this turn$/i.exec(l))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
    const w = m[1]!.toLowerCase();
    return { kind: "entersWithCounters", counter: m[2]!, count: words[w] ?? parseInt(w, 10), condition: "revolt" };
  }
  if ((m = /^untap all (.+?) during each other player's untap step$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    if (filter && filter.whose === "you") return { kind: "untapEachOtherTurn", filter };
  }
  if ((m = /^~ (enters tapped and )?doesn't untap during your untap step$/i.exec(l))) return { kind: "doesntUntap", ...(m[1] ? { entersTapped: true } : {}) };
  // Veldt : « This land doesn't untap during your untap step if it has a depletion counter on it. » ; Walking Dream : « …if an opponent controls two or more creatures ».
  if ((m = /^~ doesn't untap during your untap step if (.+)$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    if (when) return { kind: "doesntUntap", when };
  }
  if (/^(?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker) doesn't untap during its controller's untap step$/i.test(l)) {
    return { kind: "doesntUntap", attached: true };
  }
  // Meekstone, Hokori, Intruder Alarm, Back to Basics, Choke : « Lands don't untap during their controllers' untap steps. »
  if ((m = /^(.+?) (?:don't|doesn't) untap during (?:their controllers'|its controller's) untap steps?$/i.exec(l)) && !/^(?:~|enchanted|equipped|this|it|that|those|they|players)\b/i.test(m[1]!)) {
    const filter = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`all ${m[1]!}`);
    if (filter) return { kind: "noUntapGroup", filter };
  }
  if ((m = /^~ enters tapped unless you control (\w+) or more basic lands$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "entersTapped", unlessBasics: n };
  }
  if ((m = /^~ enters tapped unless you control an? (\w+)(?:,? or an? (\w+))?$/i.exec(l)) && !/^(?:land|creature|permanent)$/i.test(m[1]!)) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return { kind: "entersTapped", unlessControl: [m[1]!, m[2]].filter((w): w is string => !!w).map(cap) };
  }
  // Mox Diamond, Lake of the Dead : le coût (défausser une carte de terrain, sacrifier un Marais) remplace l'arrivée, sinon la carte va au cimetière.
  if ((m = /^if ~ would enter, (you may )?(?:discard an? (land|creature|artifact|enchantment|instant|sorcery) card|sacrifice an? (Plains|Island|Swamp|Mountain|Forest)) instead\. if you do, put ~ onto the battlefield\. if you don't, put it into its owner's graveyard$/i.exec(l))) {
    return { kind: "entersInstead", optional: !!m[1], pay: m[2] ? { discard: m[2].toLowerCase() } : { sacrifice: m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase() } };
  }
  // Witch's Cottage : « This land enters tapped unless you control three or more other Swamps. »
  if ((m = /^~ enters tapped unless you control (\w+) or more other (Plains|Island|Swamp|Mountain|Forest)s?$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()];
    if (n !== undefined) return { kind: "entersTapped", unlessOthersOfType: { type: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), atLeast: n } };
  }
  if ((m = /^~ enters tapped unless you control (\w+) or (fewer|more) other lands$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return m[2]!.toLowerCase() === "fewer" ? { kind: "entersTapped", unlessLandsAtMost: n } : { kind: "entersTapped", unlessLandsAtLeast: n };
  }
  if ((m = /^each player may play (an|one|two) additional lands? on each of their turns$/i.exec(l))) {
    return { kind: "extraLandPlays", count: m[1]!.toLowerCase() === "two" ? 2 : 1, everyone: true };
  }
  if ((m = /^you may play (an|one|two|three) additional lands? on each of your turns$/i.exec(l))) {
    const n = m[1]!.toLowerCase() === "an" ? 1 : NUMBER_WORDS[m[1]!.toLowerCase()];
    if (n) return { kind: "extraLandPlays", count: n };
  }
  if ((m = /^as ~ enters, you may reveal an? (\w+) or (\w+) card from your hand\. if you don't, (?:~|it) enters tapped$/i.exec(l))) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    return { kind: "entersTapped", unlessRevealLand: [cap(m[1]!), cap(m[2]!)] };
  }
  if ((m = /^~ enters tapped unless you have (\w+) or more opponents$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "entersTapped", unlessOpponents: n };
  }
  if ((m = /^~ enters tapped unless your opponents control (\w+) or more lands$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "entersTapped", unlessOpponentLands: n };
  }
  if ((m = /^as ~ enters, you may reveal an? (\w+) card from your hand\. if you don't, (?:~|it) enters tapped$/i.exec(l))) {
    return { kind: "entersTapped", unlessReveal: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() };
  }
  if ((m = /^as ~ enters, you may pay (\d+) life\. if you don't, (?:~|it) enters tapped$/i.exec(l))) {
    return { kind: "entersTapped", unlessLife: parseInt(m[1]!, 10) };
  }
  if (/^you can't play lands$/i.test(l)) return { kind: "cantPlayLands" };
  if (/^you may play lands from your graveyard$/i.test(l)) return { kind: "landsFromGraveyard" };
  if ((m = /^you may cast (historic|artifact|creature|enchantment|noncreature|sorcery|planeswalker|legendary) spells as though they had flash$/i.exec(l))) {
    const w = m[1]!.toLowerCase();
    return w === "historic" ? { kind: "flashFor", types: [], historic: true } : { kind: "flashFor", types: [w] };
  }
  // Teferi, Mage of Zhalfir : ses créatures (hors du champ de bataille) ont le flash.
  if (/^creature cards you own that aren't on the battlefield have flash$/i.test(l)) return { kind: "flashFor", types: ["creature"] };
  // Quicksilver, Captain Mar-Vell : « As long as …, you may cast spells as though they had flash. »
  if ((m = /^as long as (~ is tapped|an opponent has cast a spell this turn), you may cast spells as though they had flash$/i.exec(l))) {
    return { kind: "flashFor", types: [], ...(/tapped/i.test(m[1]!) ? { whileTapped: true } : { afterOpponentCast: true }) };
  }
  // Asinine Antics, Hungering Yeti, Silver Scrutiny : le sort lui-même se lance comme s'il avait le flash (depuis la main).
  if ((m = /^you may cast (?:~|this spell) as though it had flash if you pay ((?:\{[^}]+\})+) more to cast it$/i.exec(l))) return { kind: "selfFlash", extraCost: m[1]! };
  if (/^you may cast (?:~|this spell) as though it had flash$/i.test(l)) return { kind: "selfFlash" };
  if (/^you may cast (?:~|this spell) as though it had flash\. if you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step$/i.test(l)) return { kind: "selfFlash", sacrificeOffTiming: true };
  if ((m = /^you may cast (?:~|this spell) as though it had flash if x is (\w+) or less$/i.exec(l)) && (NUMBER_WORDS[m[1]!.toLowerCase()] !== undefined || /^\d+$/.test(m[1]!))) {
    return { kind: "selfFlash", maxX: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) };
  }
  if ((m = /^you may cast (?:~|this spell) as though it had flash if (.+)$/i.exec(l)) || (m = /^(?:if|as long as) (.+?), you may cast (?:~|this spell) as though it had flash$/i.exec(l))) {
    const when = parseStaticCondition(m[1]!);
    return when ? { kind: "selfFlash", when } : null;
  }
  // « Cast ~ only during combat », « Cast this spell only if you've cast another spell this turn » (Angelic Favor, Illusory Angel).
  if ((m = /^cast (?:~|this spell) only (.+)$/i.exec(l))) return parseCastWhen(m[1]!);
  // Teferi, Mage of Zhalfir ; Dosan the Falling Leaf.
  if (/^each opponent can cast spells only any time they could cast a sorcery$/i.test(l)) return { kind: "castTiming", who: "opponents", mode: "sorcery" };
  if (/^players can cast spells only during their own turns$/i.test(l)) return { kind: "castTiming", who: "players", mode: "ownTurn" };
  // Spirit spells, « creature and enchantment spells », « sorcery spells and Dragon spells », « Any player may cast … » : plusieurs catégories de sorts.
  if ((m = /^(you|any player) may cast (.+?) as though (?:they|it) had flash$/i.exec(l)) && !/^(?:~|this spell|it)$/i.test(m[2]!)) {
    const classes = parseFlashClasses(m[2]!);
    if (classes) return { kind: "flashFor", types: [], ...(classes.length > 0 ? { classes } : {}), ...(/^any/i.test(m[1]!) ? { everyone: true } : {}) };
  }
  if ((m = /^as long as (.+?), you may cast (.+?) as though (?:they|it) had flash$/i.exec(l)) && !/^(?:~|this spell|it)$/i.test(m[2]!)) {
    const when = parseStaticCondition(m[1]!);
    const classes = parseFlashClasses(m[2]!);
    if (when && classes) return { kind: "flashFor", types: [], ...(classes.length > 0 ? { classes } : {}), when };
  }
  if (/^you can't cast more than one spell each turn$/i.test(l)) return { kind: "oneSpellPerTurn" };
  if ((m = /^you can't cast (creature|noncreature|artifact|enchantment|instant|sorcery) spells$/i.exec(l))) return { kind: "cantCast", types: [m[1]!.toLowerCase()] };
  if (
    (m =
      /^creatures can't attack (you|you or planeswalkers you control|planeswalkers you control) unless their controller pays \{(\d+|X|[WUBRG]\/P)\} for each (?:creature they control that's attacking (?:you|a planeswalker you control)|of those creatures)(, where X is the number of enchantments you control)?$/i.exec(
        l,
      ))
  ) {
    const scope = /^you$/i.test(m[1]!) ? "player" : /^you or/i.test(m[1]!) ? "both" : "planeswalkers";
    if (m[2]!.toUpperCase() === "X") return m[3] ? { kind: "attackTax", amount: "enchantments", scope } : null;
    if (/\/P$/i.test(m[2]!)) return { kind: "attackTax", amount: 0, scope, mana: `{${m[2]!.toUpperCase()}}` };
    return { kind: "attackTax", amount: parseInt(m[2]!, 10), scope };
  }
  if (/^your opponents can't gain life$/i.test(l)) return { kind: "opponentsCantGainLife" };
  if (/^players can't gain life$/i.test(l)) return { kind: "playersCantGainLife" };
  if (/^damage can't be prevented$/i.test(l)) return { kind: "allDamageUnpreventable" };
  if (/^each opponent can't draw more than one card each turn$/i.test(l)) return { kind: "opponentsDrawOne" };
  if (/^players can't get counters$/i.test(l)) return { kind: "playersNoCounters" };
  if (/^you don't lose the game for having 0 or less life$/i.test(l)) return { kind: "noLoseAtZeroLife" };
  if (/^if an opponent would begin an extra turn, that player skips that turn instead$/i.test(l)) return { kind: "opponentsSkipExtraTurns" };
  if ((m = /^counters can't be put on ((?:(?:artifacts|creatures|enchantments|lands|planeswalkers|battles)(?:, (?:or )?| or )?)+)$/i.exec(l))) {
    return { kind: "noCountersOn", types: m[1]!.split(/, or |, | or /).map((t) => t.toLowerCase().replace(/s$/, "")) };
  }
  if (/^you control your opponents while they're searching their libraries$/i.test(l)) return { kind: "searchHijack" };
  if (/^while an opponent is searching their library, they exile each card they find\. you may play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any color to cast them$/i.test(l)) return { kind: "searchHijack" };
  if (/^if an opponent would lose life during your turn, they lose twice that much life instead$/i.test(l)) return { kind: "opponentsLoseDoubleLife" };
  if (/^if you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll$/i.test(l)) return { kind: "extraDie" };
  if ((m = /^if another source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus (\d+) instead$/i.exec(l))) return { kind: "otherSourceDamageBonus", amount: parseInt(m[1]!, 10) };
  if (/^if a source would deal damage to you, it deals double that damage to you instead$/i.test(l)) return { kind: "doubleDamage", self: false };
  if (/^if a source would deal damage to ~, it deals double that damage to ~ instead$/i.test(l)) return { kind: "doubleDamage", self: true };
  if (/^prevent all damage that would be dealt to you$/i.test(l)) return { kind: "preventToYou" };
  if (/^if a source would deal damage to you or a permanent you control, prevent half that damage, rounded up$/i.test(l)) return { kind: "preventHalfToYours" };
  if ((m = /^if a source would deal damage to you, prevent that damage and put an? (\w+) counter on ~$/i.exec(l))) return { kind: "preventToYou", counter: m[1]!.toLowerCase() };
  if ((m = /^as long as ~ is monstrous, it has ((?:[a-z]+)(?:(?:,| and|, and) [a-z]+)*)$/i.exec(l))) return { kind: "monstrousKeywords", keywords: keywordList(m[1]!).map((k) => k.toLowerCase()) };
  if ((m = /^if a source an opponent controls would deal damage to you, prevent (\d+) of that damage$/i.exec(l))) return { kind: "preventSome", amount: parseInt(m[1]!, 10) };
  if (/^if equipped creature would be dealt damage, prevent that damage and put that many \+1\/\+1 counters on it$/i.test(l)) return { kind: "damageToCounters" };
  if (/^if you would draw a card while your library has no cards in it, you win the game instead$/i.test(l)) return { kind: "drawEmptyWins" };
  if (/^if an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card$/i.test(l)) return { kind: "stealDraws" };
  {
    const lg = parseLifeGainReplace(l);
    const when = lg?.cond ? parseStaticCondition(lg.cond) : undefined;
    if (lg && when !== null) return { kind: "lifeGainReplace", rep: lg.rep, ...(when ? { when } : {}) };
    const dr = parseDrawReplace(l);
    const dwhen = dr?.cond ? parseStaticCondition(dr.cond) : undefined;
    if (dr && dwhen !== null) return { kind: "drawReplace", rep: dr.rep, ...(dwhen ? { when: dwhen } : {}) };
  }
  if (/^if (?:an effect would create one or more tokens under your control, it creates|one or more tokens would be created under your control,) twice that many of those tokens(?: are created)? instead$/i.test(l)) return { kind: "tokenDouble" };
  if ((m = /^if one or more \+1\/\+1 counters would be put on (a creature|a permanent|another creature|an artifact or creature) you control, (that many plus one|twice that many) \+1\/\+1 counters are put on (?:it|that creature|that permanent) instead$/i.exec(l)))
    return {
      kind: "counterModify",
      counter: "+1/+1",
      creature: /creature$/i.test(m[1]!) && !/artifact/i.test(m[1]!),
      plusOne: m[2] === "that many plus one",
      ...(/artifact/i.test(m[1]!) ? { anyTypes: ["artifact", "creature"] } : {}),
      ...(/^another/i.test(m[1]!) ? { other: true } : {}),
    };
  if (/^if an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead$/i.test(l)) return { kind: "counterModify", creature: false, plusOne: false };
  if ((m = /^if you would get one or more \{E\}\s*, you get (twice that many|that many plus one) \{E\} instead$/i.exec(l))) return { kind: "energyModify", plusOne: /plus one/i.test(m[1]!) };
  if ((m = /^if one or more creature tokens would be created under your control, that many (.+ creature tokens?(?: with .+)?) are created instead$/i.exec(l))) return { kind: "tokenReplace", token: m[1]! };
  if (/^prevent all combat damage that would be dealt to and dealt by creatures you control$/i.test(l)) return { kind: "preventCombatCreatures" };
  if (/^if ~ would deal combat damage to a creature, prevent that damage and that creature's owner shuffles it into their library$/i.test(l)) return { kind: "preventDamage", combat: true, bySelf: true, toCreatures: true, shuffleTarget: true };
  if (/^prevent all combat damage that would be dealt to and dealt by ~$/i.test(l)) return { kind: "preventDamage", combat: true, toSelf: true, bySelf: true };
  if (/^prevent all combat damage that would be dealt to ~$/i.test(l)) return { kind: "preventDamage", combat: true, toSelf: true };
  if (/^prevent all damage that would be dealt to ~$/i.test(l)) return { kind: "preventDamage", toSelf: true };
  // Phantom Nantuko, Phantom Centaur : « If damage would be dealt to this creature, prevent that damage. Remove a +1/+1 counter from this creature. »
  if ((m = /^if damage would be dealt to ~, prevent that damage\. remove an? (\+1\/\+1|-1\/-1|[a-z]+) counter from ~$/i.exec(l))) return { kind: "preventDamage", toSelf: true, removeCounter: counterKey(m[1]!) };
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt to ~ by creatures$/i.exec(l))) {
    return { kind: "preventDamage", toSelf: true, fromCreatures: true, ...(m[1]?.startsWith("combat") ? { combat: true } : {}), ...(m[1]?.startsWith("noncombat") ? { noncombat: true } : {}) };
  }
  if ((m = /^prevent all noncombat damage that would be dealt to ~$/i.exec(l))) return { kind: "preventDamage", toSelf: true, noncombat: true };
  if ((m = /^prevent all (combat )?damage that would be dealt (to and dealt by|to|by) (?:enchanted|equipped) (?:creature|land|permanent|artifact)$/i.exec(l))) {
    return { kind: "preventDamageAttached", ...(m[2] !== "by" ? { to: true } : {}), ...(m[2] !== "to" ? { by: true } : {}), ...(m[1] ? { combat: true } : {}) };
  }
  if ((m = /^prevent all (combat |noncombat )?damage that would be dealt to (you and )?(other )?(.+? you control)$/i.exec(l)) && (m[2] || /^(?:creature|attacking|[A-Za-z]+ token|artifact|permanent|[A-Z])/.test(m[4]!))) {
    // Emmara Tandris : « creature tokens you control » (un jeton, pas une carte).
    const tokens = /^(.+?) tokens (you control)$/i.exec(m[4]!);
    const filter = tokens ? (parsePermanentFilter(`${tokens[1]!.replace(/^creature$/i, "creatures")} ${tokens[2]!}`) ? { ...parsePermanentFilter(`${tokens[1]!.replace(/^creature$/i, "creatures")} ${tokens[2]!}`)!, token: true } : null) : parsePermanentFilter(m[4]!);
    if (filter) {
      return { kind: "preventDamageGroup", filter, ...(m[2] ? { you: true } : {}), ...(m[3] ? { others: true } : {}), ...(m[1]?.startsWith("combat") ? { combat: true } : {}), ...(m[1]?.startsWith("noncombat") ? { noncombat: true } : {}) };
    }
  }
  if (/^combat damage that would be dealt by creatures you control can't be prevented$/i.test(l)) return { kind: "combatDamageUnpreventable" };
  if (/^damage that would be dealt by (?:~|this creature) can't be prevented$/i.test(l)) return { kind: "selfDamageUnpreventable" };
  if ((m = /^if an instant or sorcery source you control would deal damage to a permanent or player, it deals that much damage plus (\d+) to that permanent or player instead$/i.exec(l))) {
    return { kind: "spellDamageBonus", amount: parseInt(m[1]!, 10) };
  }
  if ((m = /^if a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals that much damage plus (\d+) instead$/i.exec(l))) {
    return { kind: "noncombatDamageBonus", amount: parseInt(m[1]!, 10) };
  }
  // 614.1a forme générale (après les formes particulières ci-dessus, pour ne pas changer leurs lectures) ; sans « this turn » (effet résolu).
  {
    const cond = /^as long as ([^,]+), (if .+)$/i.exec(l) ?? /^(if .+ instead) as long as (.+)$/i.exec(l);
    const [body, condText] = cond ? (/^as long as/i.test(l) ? [cond[2]!, cond[1]!] : [cond[1]!, cond[2]!]) : [l, undefined];
    const dm = parseDamageModify(body);
    const when = condText ? parseStaticCondition(condText) : undefined;
    if (dm && !dm.turn && when !== null) return { kind: "damageModify", mod: dm.mod, ...(when ? { when } : {}) };
  }
  {
    const cond = /^as long as ([^,]+), (all .+ instead)$/i.exec(l);
    const body = cond ? cond[2]! : l;
    const rd = /^all .+ instead$/i.test(body) ? parseDamageRedirect(body, { filter: parsePermanentFilter, target: null }) : null;
    const when = cond ? parseStaticCondition(cond[1]!.replace(/^(?:~|this creature) is /i, "it is ")) : undefined;
    if (rd && !rd.turn && when !== null) return { kind: "damageRedirect", spec: rd.spec, ...(when ? { when } : {}) };
  }
  if (/^your devotion to each color and each combination of colors is increased by one$/i.test(l)) return { kind: "devotionBonus", amount: 1 };
  if ((m = /^as ~ enters, you get an emblem with "(.+?)\.?"$/i.exec(l))) {
    const inner = m[1]!.replace(/\.$/, "");
    if (parseStaticLine(inner)) return { kind: "enterEmblem", text: `${inner}.` };
  }
  if ((m = /^you may play cards exiled with (?:~|.+?)(, and you may spend mana as though it were mana of any color to cast those spells)?$/i.exec(l))) return { kind: "playExiledLinked", anyColor: !!m[1] };
  if ((m = /^as ~ transforms into ~, it becomes a copy of a creature card exiled with it, except (.+?)\. Put a number of (\+1\/\+1) counters on ~ equal to the number of creature cards exiled with it$/i.exec(l))) {
    const except = parseCopyExceptHook(m[1]!);
    if (except) return { kind: "transformCopyExiled", except, counters: m[2]! };
  }
  if ((m = /^when there are (\w+) or more (\w+) counters on ~, exile it$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isFinite(n)) return { kind: "exileAtCounters", counter: m[2]!.toLowerCase(), count: n };
  }
  if (/^you have shroud$/i.test(l)) return { kind: "playerShroud" };
  if (/^cards in graveyards can't be the targets of spells or abilities$/i.test(l)) return { kind: "graveyardUntargetable" };
  if (/^if ~ would be put into a graveyard from anywhere, exile it instead$/i.test(l)) return { kind: "exileInsteadOfGraveyard" };
  {
    const gr = /^if /i.test(l) ? parseGraveyardReplace(l) : null;
    if (gr && !gr.turn) return { kind: "graveyardReplace", rep: gr.rep };
  }
  if ((m = /^(noncreature |creature |white |blue |black |red |green )?spells you control can't be countered$/i.exec(l))) {
    const color = /^(white|blue|black|red|green) $/i.test(m[1] ?? "") ? { W: "white", U: "blue", B: "black", R: "red", G: "green" } : null;
    const letter = color ? Object.entries(color).find(([, w]) => w === m![1]!.trim().toLowerCase())![0] : undefined;
    return { kind: "uncounterable", noncreature: /^noncreature/i.test(m[1] ?? ""), ...(/^creature/i.test(m[1] ?? "") ? { creature: true } : {}), ...(letter ? { color: letter } : {}) };
  }
  if (/^you may activate abilities of creatures you control as though those creatures had haste$/i.test(l)) return { kind: "abilitiesAsHaste" };
  if (/^you may look at the top card of your library any time$/i.test(l)) return { kind: "lookTop" };
  if (/^play with the top card of your library revealed$/i.test(l)) return { kind: "topRevealed" };
  if ((m = /^each nonland card in your hand without foretell has foretell\. its foretell cost is equal to its mana cost reduced by \{(\d+)\}$/i.exec(l))) return { kind: "grantForetell", reduction: parseInt(m[1]!, 10) };
  if (/^you may play lands and cast spells from the top of your library\. if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost$/i.test(l)) {
    return { kind: "playFromTop", lands: true, lifeForMv: true };
  }
  if (/^you may cast creature spells of the chosen type from the top of your library$/i.test(l)) return { kind: "playFromTop", lands: false, chosenType: true };
  // One with the Multiverse, Future Sight : « You may play lands and cast spells from the top of your library » ; Verge Rangers : « As long as …, you may play lands … ».
  {
    const cond = /^as long as ([^,]+), (you may .+)$/i.exec(l);
    const when = cond ? parseStaticCondition(cond[1]!) : undefined;
    const body = cond ? cond[2]! : l;
    if (!cond || when) {
      const w = when ? { when } : {};
      if (/^you may play lands and cast spells from the top of your library$/i.test(body)) return { kind: "playFromTop", lands: true, ...w };
      if (/^you may play lands from the top of your library$/i.test(body)) return { kind: "playFromTop", lands: true, noSpells: true, ...w };
      if (/^you may cast spells from the top of your library$/i.test(body)) return { kind: "playFromTop", lands: false, ...w };
      const typed = /^you may cast ((?:artifact|creature|enchantment|instant|sorcery|planeswalker|noncreature)(?: and (?:artifact|creature|enchantment|instant|sorcery|planeswalker))?) spells from the top of your library$/i.exec(body);
      if (typed) return { kind: "playFromTop", lands: false, spellTypes: typed[1]!.toLowerCase().split(" and "), ...w };
      // Traveling Chocobo : « You may play lands and cast Bird spells from the top of your library. »
      const sub = /^you may (play lands and )?cast ([A-Z][a-z]+) spells from the top of your library$/.exec(body.charAt(0).toLowerCase() + body.slice(1));
      if (sub && isCreatureSubtype(sub[2]!)) return { kind: "playFromTop", lands: !!sub[1], spellSubtype: sub[2]!, ...w };
    }
  }
  // The Fourth Doctor : « Once each turn, you may play a historic land or cast a historic spell from the top of your library. When you do, create a Food token. »
  // The Eighth Doctor : « Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains "If this permanent would leave the battlefield, exile it instead of putting it anywhere else." »
  if ((m = /^once (each turn|during each of your turns), you may play an? historic land or cast an? historic (permanent )?spell from (the top of your library|your graveyard)(?:\. (when you do, .+?|if you do, it gains "if (?:this permanent|~) would leave the battlefield, exile it instead of putting it anywhere else\.?"))?$/i.exec(l))) {
    const once = /your turns/i.test(m[1]!) ? ("yourTurn" as const) : ("turn" as const);
    const rider = m[4];
    if (/top/i.test(m[3]!)) {
      if (m[2] || (rider && !/^when you do, /i.test(rider))) return null;
      const body = rider ? rider.replace(/^when you do, /i, "") : undefined;
      const text = body ? `${body.charAt(0).toUpperCase()}${body.slice(1)}.` : undefined;
      if (text) {
        const parsed = filterHooks.parseSpell?.(text);
        if (!parsed || parsed.unknown.length > 0 || parsed.effects.length === 0 || parsed.targets.length > 0) return null;
      }
      return { kind: "playFromTop", lands: true, historic: true, once, ...(text ? { whenYouDo: text } : {}) };
    }
    if (rider && /^when you do/i.test(rider)) return null;
    return { kind: "playFromGraveyard", historic: true, permanentOnly: !!m[2], once, exileIfLeaves: !!rider };
  }
  // Susan Foreman : « If you would planeswalk, instead look at the top two cards of your planar deck, put one on the bottom of your planar deck and the other on top, then planeswalk. »
  if ((m = /^if you would planeswalk, instead look at the top (two|three) cards of your planar deck, put one on the bottom of your planar deck and the other on top, then planeswalk$/i.exec(l)) && m[1]!.toLowerCase() === "two") return { kind: "planeswalkLook", count: 2 };
  // Sakashima (permanents), Cadric (tokens), Council of Reeds (creatures).
  if ((m = /^the "legend rule" doesn't apply to (permanents|tokens|creatures|creature tokens) you control$/i.exec(l))) {
    const what = m[1]!.toLowerCase();
    return { kind: "noLegendRule", tokensOnly: what.endsWith("tokens"), ...(what.startsWith("creature") ? { creaturesOnly: true } : {}) };
  }
  if (/^triggered abilities you control can't cause you to sacrifice or exile creature tokens you control$/i.test(l)) return { kind: "triggersSpareTokens" };
  if ((m = /^you may have (?:~|[A-Z][\w-]*) enter as a copy of (any creature on the battlefield|another creature you control|a creature you control|a creature an opponent controls)(, except it has (?:~|[A-Z][\w-]*)'s other abilities|, except it's a vehicle artifact with crew (\d+) and it loses all other card types)?$/i.exec(l))) {
    return {
      kind: "enterAsCopy",
      yours: /you control/i.test(m[1]!),
      keepOthers: !!m[2] && !m[3],
      ...(/opponent/i.test(m[1]!) ? { opponents: true } : {}),
      ...(m[3] ? { vehicleCrew: parseInt(m[3], 10) } : {}),
    };
  }
  // Cursed Mirror : « As this artifact enters, you may have it become a copy of any creature on the battlefield until end of turn, except it has haste. » (614.1c)
  if ((m = /^as ~ enters, you may have it become a copy of any creature on the battlefield until end of turn(?:, except (.+))?$/i.exec(l))) {
    const except = m[1] ? parseCopyExceptHook(m[1]) : undefined;
    if (except !== null) {
      // La célérité fait partie des valeurs copiables (707.9b) : écrite dans les données de la copie.
      const ex = except?.haste ? { ...except, haste: undefined, keywords: [...(except.keywords ?? []), "haste"] } : except;
      return { kind: "enterAsCopy", yours: false, keepOthers: false, untilEndOfTurn: true, ...(ex ? { except: ex } : {}) };
    }
  }
  if ((m = /^(nontoken )?creatures you control enter as a copy of (~|this creature|enchanted creature)$/i.exec(l))) {
    return { kind: "othersEnterAsCopy", of: /enchanted/i.test(m[2]!) ? "enchanted" : "self", nontoken: !!m[1] };
  }
  // The Master, Formed Anew : « You may have The Master enter as a copy of a creature card in exile with a takeover counter on it. »
  if ((m = /^you may have (?:~|[A-Z][\w-]*(?: [A-Z][\w-]*)*) enter as a copy of a creature card in exile with an? ([a-z]+) counter on it$/.exec(l.charAt(0).toLowerCase() + l.slice(1)))) {
    return { kind: "enterAsCopy", yours: false, keepOthers: false, exileCounter: m[1]! };
  }
  // Phyrexian Metamorph, Copy Artifact, Vesuva, Mercurial Pretender : toute autre copie à l'arrivée (un filtre de permanent, des exceptions).
  if ((m = /^you may have (?:~|[A-Z][\w-]*) enter( tapped)? as a copy of (any|another|an?) (.+?) (on the battlefield|you control|an opponent controls)(?:, except (.+))?$/i.exec(l))) {
    const base = /^equipment$/i.test(m[3]!) ? { types: ["artifact"], notTypes: [], subtype: "Equipment" } : parsePermanentFilter(m[3]!);
    const except = m[5] ? parseCopyExceptHook(m[5]) : undefined;
    if (base && base.types.length > 0 && except !== null) {
      const yours = /you control/i.test(m[4]!);
      const opponents = /opponent/i.test(m[4]!);
      return {
        kind: "enterAsCopy",
        yours,
        keepOthers: false,
        ...(opponents ? { opponents: true } : {}),
        filter: { ...base, ...(yours ? { controller: "you" as const } : opponents ? { controller: "notYou" as const } : {}) },
        ...(except ? { except } : {}),
        ...(m[1] ? { tapped: true } : {}),
      };
    }
  }
  if (/^skip your draw step$/i.test(l)) return { kind: "skipDraw" };
  if (/^creatures you control can't attack$/i.test(l)) return { kind: "creaturesCantAttack" };
  if (/^no more than one creature can attack you each combat$/i.test(l)) return { kind: "maxOneAttacksYou" };
  if (/^you may choose not to untap ~ during your untap step$/i.test(l)) return { kind: "mayStayTapped" };
  if (/^you may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once$/i.test(l)) return { kind: "loyaltyTwice" };
  if (/^as (?:~|this equipment) becomes attached to a creature, choose a creature card name and a creature type$/i.test(l)) return { kind: "chooseNameTypeOnAttach" };
  if ((m = /^equipped creature has ward (\{[^}]+\}), it can't be blocked, and its name and creature type are the last chosen name and creature type$/i.exec(l))) {
    return { kind: "attached", keywords: ["can't be blocked"], power: 0, toughness: 0, grantText: [`Ward ${m[1]!}`], chosenNameType: true };
  }
  if ((m = /^~ has all activated and triggered abilities of the exiled card( and gets \+x\/\+x, where x is the exiled card's mana value)?$/i.exec(l))) return { kind: "imprintAbilities", ...(m[1] ? { ptMv: true } : {}) };
  if ((m = /^no more than one creature can (attack|block) each combat$/i.exec(l))) return { kind: "maxOne", attack: m[1]!.toLowerCase() === "attack" };
  // Deep-Sea Terror : « ~ can't attack unless there are seven or more cards in your graveyard ».
  if ((m = /^~ can't (attack|block)(?: or (attack|block))?(?: unless (?:you control (\w+) or more (.+)|there are (\w+) or more (.+? in your graveyard)))?$/i.exec(l))) {
    const what = [m[1]!, m[2] ?? ""].map((w) => w.toLowerCase());
    const out: StaticAbility = { kind: "restriction", ...(what.includes("attack") ? { attack: true } : {}), ...(what.includes("block") ? { block: true } : {}) };
    if (!m[3] && !m[5]) return out;
    const word = (m[3] ?? m[5])!;
    const min = NUMBER_WORDS[word.toLowerCase()] ?? parseInt(word, 10);
    const count = parseCount(m[3] ? `${m[4]!} you control` : m[6]!);
    return count && Number.isInteger(min) ? { ...out, unless: { count, min } } : null;
  }
  // Yuan Shao, Challenger Troll : « Each creature you control (with power 4 or greater) can't be blocked by more than one creature. »
  if ((m = /^(?:each )?(creatures? you control(?: with .+)?) can't be blocked by more than (one|two|three) creatures?$/i.exec(l))) {
    const subject = parsePermanentSubject(m[1]!.replace(/^creature /i, "creatures "));
    if (subject) return { kind: "maxBlockers", n: NUMBER_WORDS[m[2]!.toLowerCase()]!, subject };
  }
  // Steelclad Serpent, Veteran Brawlers, Relic Golem : « ~ can't attack unless you control another artifact », « ~ can't block if you control an untapped land ».
  if ((m = /^~ can't (attack|block)(?: or (attack|block))? (unless|if) (.+)$/i.exec(l)) && !/\b(?:defending|attacking) player\b/i.test(m[4]!)) {
    const cond = parseStaticCondition(m[4]!);
    if (cond) {
      const what = [m[1]!, m[2] ?? ""].map((w) => w.toLowerCase());
      return { kind: "restriction", ...(what.includes("attack") ? { attack: true } : {}), ...(what.includes("block") ? { block: true } : {}), ...(m[3]!.toLowerCase() === "unless" ? { unlessCond: cond } : { ifCond: cond }) };
    }
  }
  // Mogg Toady : « ~ can't attack unless you control more creatures than defending player » (comparé au joueur attaqué ; au blocage, à l'attaquant).
  if ((m = /^~ can't (attack|block) unless you control more creatures than (?:defending|attacking) player$/i.exec(l))) {
    return { kind: "restriction", [m[1]!.toLowerCase()]: true, unlessMoreCreatures: true } as StaticAbility;
  }
  // Loyal Pegasus : « ~ can't attack or block alone. »
  if ((m = /^~ can't (attack|block)(?: or (attack|block))? alone$/i.exec(l))) {
    const what = [m[1]!, m[2] ?? ""].map((w) => w.toLowerCase());
    if (what.includes("attack")) return { kind: "attackAlone", ...(what.includes("block") ? { block: true } : {}) };
    return { kind: "blockAlone" };
  }
  // Goblin Mutant, Cyclops Tyrant, Spitfire Handler : « ~ can't block creatures with power 4 or greater / with power greater than this creature's power ».
  if ((m = /^~ can't block creatures with power (?:(\d+) or (greater|less)|greater than (?:this creature's|~'s) power)$/i.exec(l))) {
    return { kind: "cantBlockMatch", power: m[1] ? { cmp: m[2]!.toLowerCase() === "greater" ? "ge" : "le", n: parseInt(m[1], 10) } : { cmp: "gtSelf", n: 0 } };
  }
  // Hunted Ghoul, Kargan Intimidator : « ~ can't block Humans », « Cowards can't block Warriors ».
  if ((m = /^(~|[A-Z][a-z]+s) can't block ([A-Z][a-z]+s)$/.exec(l))) {
    const match = parseBlockerMatch(m[2]!);
    const subject = m[1] === "~" ? undefined : parsePermanentGroup(m[1]!, "all");
    if (match && (m[1] === "~" || subject)) return { kind: "cantBlockMatch", match, ...(subject ? { subject } : {}) };
  }
  // Bouncing Beebles, Scrapdiver Serpent : « ~ can't be blocked as long as defending player controls an artifact » ; Dream Prowler : « … as long as it's attacking alone ».
  if ((m = /^~ can't be blocked as long as (.+)$/i.exec(l))) {
    const def = /^defending player controls an? (.+)$/i.exec(m[1]!);
    if (def) {
      const filter = parsePermanentGroup(def[1]!, "all");
      if (filter) return { kind: "cantBeBlocked", defenderControls: filter };
    } else {
      const cond = parseStaticCondition(m[1]!);
      if (cond) return { kind: "cantBeBlocked", when: cond };
    }
  }
  // Grand Melee, Warmonger Hellkite, Angler Turtle : « All creatures attack each combat if able. », « Creatures your opponents control attack each combat if able. »
  if ((m = /^(.+?) (attack|block) each combat if able$/i.exec(l)) && !/^(?:~|it|this|enchanted|equipped)\b/i.test(m[1]!)) {
    const filter = /^all creatures$/i.test(m[1]!) ? ({ types: ["creature"], whose: "all" } as PermFilter) : parsePermanentSubject(m[1]!);
    if (filter && filter.types.includes("creature")) return { kind: "groupDuty", duty: m[2]!.toLowerCase() === "attack" ? ATTACKS_EACH_COMBAT : BLOCKS_EACH_COMBAT, filter };
  }
  // Moat, Evil Eye of Orms-by-Gore : « Creatures without flying can't attack. », « Non-Eye creatures you control can't attack. »
  if ((m = /^((?:non-?[A-Za-z]+ )?creatures(?: you control)?(?: without (?:flying|reach|defender|haste))?) can't attack$/i.exec(l)) && !/^creatures you control$/i.test(m[1]!)) {
    const filter = parsePermanentSubject(m[1]!) ?? parsePermanentSubject(`all ${m[1]!}`);
    if (filter && filter.types.includes("creature")) return { kind: "groupCantAttack", filter };
  }
  // Ant-Man : « can't be blocked by creatures with greater power » (plus de force que la créature elle-même).
  if (/^~ can't be blocked by creatures with greater power$/i.test(l)) return { kind: "cantBeBlocked", by: { stat: "power", cmp: "gtSelf" } };
  if (/^creatures with power less than (?:this creature's|~'s) power can't block (?:it|~)$/i.test(l)) return { kind: "cantBeBlocked", by: { stat: "power", cmp: "ltSelf" } };
  if ((m = /^~ can't be blocked by more than (one|two|three) creatures?$/i.exec(l))) return { kind: "maxBlockers", n: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  if ((m = /^~ can't be blocked except by (\w+) or more creatures$/i.exec(l))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isInteger(n)) return { kind: "minBlockers", n };
  }
  if ((m = /^~ can't be blocked (by|except by) (.+)$/i.exec(l)) && !/^(?:creatures with )?(?:power|toughness) \d/i.test(m[2]!)) {
    const match = parseBlockerMatch(m[2]!);
    if (match) return { kind: "cantBeBlocked", by: { match, ...(/^except/i.test(m[1]!) ? { except: true } : {}) } };
  }
  if ((m = /^~ can block only (.+)$/i.exec(l))) {
    const match = parseBlockerMatch(m[1]!);
    if (match) return { kind: "blocksOnly", match };
  }
  if (/^~ can't attack alone$/i.test(l)) return { kind: "attackAlone" };
  if ((m = /^~ can't attack (unless|if) defending player controls an? (.+)$/i.exec(l))) {
    const filter = parsePermanentGroup(m[2]!, "all");
    if (filter) return { kind: "attackDefender", filter, unless: m[1]!.toLowerCase() === "unless" };
  }
  if ((m = /^~ can't be blocked(?: by creatures with (power|toughness) (\d+) or (less|greater))?$/i.exec(l))) {
    return m[1] ? { kind: "cantBeBlocked", by: { stat: m[1].toLowerCase() as "power" | "toughness", cmp: m[3]!.toLowerCase() === "less" ? "le" : "ge", n: parseInt(m[2]!, 10) } } : { kind: "cantBeBlocked" };
  }
  if (/^creatures with power less than (?:this creature's|~'s) power can't block creatures you control$/i.test(l)) return { kind: "cantBlockYoursWeaker" };
  if (/^(?:~|this creature) can't attack a player it has already attacked this turn$/i.test(l)) return { kind: "cantAttackAgain" };
  if ((m = /^creatures named ([A-Z][\w' ,-]+) can't attack you or planeswalkers you control$/.exec(l.replace(/^Creatures/, "creatures")))) return { kind: "cantAttackYouNamed", name: m[1]! };
  if ((m = /^creatures with (flying|trample|menace|haste|deathtouch|reach) can't attack you or planeswalkers you control$/i.exec(l))) return { kind: "cantAttackYouWith", keyword: m[1]!.toLowerCase() };
  if ((m = /^(as long as you're the monarch, )?creatures with power (\d+) or less can't attack you$/i.exec(l))) {
    return { kind: "cantAttackYou", maxPower: parseInt(m[2]!, 10), ...(m[1] ? { monarch: true } : {}) };
  }
  // Fervent Champion… : « During your turn, ~ has first strike. », « During your turn, ~ gets +2/+0 and has trample. » (conditionnel à son contrôleur actif).
  if ((m = /^during (your turn|each opponent's turn|an opponent's turn), ~ (gets [+-]\d+\/[+-]\d+(?: and has .+)?|has .+)$/i.exec(l))) {
    const gr = grant(m[2]!);
    if (gr && !gr.perCount && !gr.addTypes) {
      return { kind: "conditionalSelf", condition: { kind: "self", state: /^your/i.test(m[1]!) ? "yourTurn" : "opponentTurn" }, power: gr.power, toughness: gr.toughness, keywords: gr.keywords };
    }
  }
  // Imminence (702.176a) : « As long as this permanent's impending cost was paid and it has a time counter on it, it's not a creature. »
  if (/^impending \d+\s*[—–-]\s*(?:\{[^}]+\})+$/i.test(l)) {
    return { kind: "conditionalSelf", condition: { kind: "all", conds: [{ kind: "self", state: "impendingPaid" }, { kind: "selfCounters", counter: "time", min: 1 }] }, power: 0, toughness: 0, keywords: [], notCreature: true };
  }
  // Arixmethes, Slumbering Isle : « As long as ~ has a slumber counter on it, it's a land. » (le rappel « It's not a creature » est retiré).
  if ((m = /^as long as ([^,]+), it's a land$/i.exec(l))) {
    const condition = parseStaticCondition(m[1]!.replace(/^~ has\b/i, "it has"));
    return condition ? { kind: "conditionalSelf", condition, power: 0, toughness: 0, keywords: [], notCreature: true, asLand: true } : null;
  }
  // Dieux de Theros : « As long as your devotion to white and black is less than seven, ~ isn't a creature. »
  if ((m = /^as long as ([^,]+), ~ isn't a creature$/i.exec(l)) || (m = /^~ isn't a creature as long as (.+)$/i.exec(l))) {
    const condition = parseStaticCondition(m[1]!);
    return condition ? { kind: "conditionalSelf", condition, power: 0, toughness: 0, keywords: [], notCreature: true } : null;
  }
  // Krosan Beast, Mire Kavu, Vedalken Infiltrator, Kor Scythemaster : « ~ gets +1/+1 (and has flying) as long as … », « ~ has first strike as long as … ».
  if ((m = /^~ (gets [+-]\d+\/[+-]\d+(?: and (?:has|can't) .+?)?|has .+?|can't (?:attack|block)(?: or (?:attack|block))?) as long as (.+)$/i.exec(l)) || (m = /^as long as ([^,]+), ~ (gets [+-]\d+\/[+-]\d+(?: and (?:has|can't) .+)?|has .+|can't (?:attack|block)(?: or (?:attack|block))?)$/i.exec(l))) {
    const [grantText, condText] = /^as long as/i.test(l) ? [m[2]!, m[1]!] : [m[1]!, m[2]!];
    const condition = parseStaticCondition(condText);
    const gr = grant(grantText);
    if (condition && gr && !gr.perCount && !gr.addTypes) return { kind: "conditionalSelf", condition, power: gr.power, toughness: gr.toughness, keywords: gr.keywords };
    return null;
  }
  if ((m = /^~'s power and toughness are each equal to the number of (.+)$/i.exec(l))) {
    const count = parseCount(m[1]!);
    return count ? { kind: "ptEquals", count } : null;
  }
  // Sharpshooter Elf : « ~'s power is equal to the number of creatures you control » ; Treefolk Seedlings : « ~'s toughness is equal to … » (604.3, 7a).
  if ((m = /^~'s (power|toughness) is equal to (the number of .+)$/i.exec(l))) {
    const count = parseXValue(m[2]!);
    if (count) return { kind: "ptEquals", count, only: m[1]!.toLowerCase() as "power" | "toughness" };
  }
  // Pyrogoyf, Tarmogoyf : « ~'s power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1 ».
  if (/^~'s power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1$/i.test(l)) {
    return { kind: "ptEquals", only: "power", toughnessPlus: 1, count: { kind: "graveyardTypes", all: true } };
  }
  // Dragon Man : « ~'s power is equal to the greatest mana value among noncreature permanents you control and noncreature cards in your graveyard ».
  if ((m = /^~'s power is equal to the greatest mana value among (.+ permanents you control) and non(creature|land|artifact|enchantment) cards in your graveyard$/i.exec(l))) {
    const permanents = parsePermanentSubject(m[1]!);
    if (permanents) return { kind: "ptEquals", only: "power", count: { kind: "greatestManaValue", permanents, graveyardNotTypes: [m[2]!.toLowerCase()] } };
  }
  if ((m = /^~ gets ([+-]\d+)\/([+-]\d+) for each (.+)$/i.exec(l))) {
    const count = parseCount(m[3]!);
    return count ? { kind: "selfPump", power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), count } : null;
  }
  if ((m = /^~ gets ([+-])X\/([+-])X, where X is the number of (.+)$/i.exec(l))) {
    const count = parseCount(m[3]!);
    return count ? { kind: "selfPump", power: m[1] === "-" ? -1 : 1, toughness: m[2] === "-" ? -1 : 1, count } : null;
  }
  if ((m = /^if a triggered ability of another (\w+) you control triggers, it triggers an additional time$/i.exec(l))) {
    return { kind: "triggerDoubler", subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() };
  }
  // Annie Joins Up : « If a triggered ability of a legendary creature you control triggers, that ability triggers an additional time. »
  if (/^if a triggered ability of a legendary creature you control triggers, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", legendaryCreature: true };
  }
  if (/^if a permanent entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.test(l)) {
    return { kind: "triggerDoubler", entering: true };
  }
  // Panharmonicon : « If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time. »
  // Traveling Chocobo : « If a land or Bird you control entering the battlefield causes … » (seulement les permanents de son contrôleur).
  if ((m = /^if an? ([a-z]+(?: or [a-z]+)*)( you control)? entering(?: the battlefield)? causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/i.exec(l))) {
    return { kind: "triggerDoubler", entering: true, enteringTypes: m[1]!.toLowerCase().split(" or "), ...(m[2] ? { enteringYours: true } : {}) };
  }
  // Harmonic Prodigy : « If a triggered ability of a Shaman or another Wizard you control triggers, that ability triggers an additional time. »
  if ((m = /^if a triggered ability of (an?|another) (\w+)(?: or (an?|another) (\w+))? you control triggers, that ability triggers an additional time$/i.exec(l))) {
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    const subtypes = [{ subtype: cap(m[2]!), other: m[1]!.toLowerCase() === "another" }];
    if (m[4]) subtypes.push({ subtype: cap(m[4]), other: m[3]!.toLowerCase() === "another" });
    return { kind: "triggerDoubler", subtypes };
  }
  if (/^as ~ enters, choose two players$/i.test(l)) return { kind: "choosePlayers", count: 2 };
  if (/^as ~ enters, choose a creature type$/i.test(l)) return { kind: "chooseType", what: "creature" };
  // Mirrodin Besieged : « As ~ enters, choose Mirran or Phyrexian. • Mirran — … • Phyrexian — … » (les lignes des modes sont lues à part).
  // Flycatcher Giraffid, Boot Nipper, Denry Klin : « ~ enters with your choice of a reach counter or a vigilance counter on it. »
  if ((m = /^~ enters with your choice of (.+?) on it$/i.exec(l)) && /counters?$/i.test(m[1]!)) {
    const options = m[1]!.split(/,? or |, /i).map((o) => counterKey(o.trim().replace(/^an?\s+/i, "").replace(/\s+counters?$/i, "")));
    if (options.length >= 2 && options.every((o) => /^(\+\d+\/\+\d+|-\d+\/-\d+|[a-z]+(?: strike)?)$/.test(o))) return { kind: "chooseType", what: "option", options, counterOption: true };
  }
  // Battle of Hoover Dam : « choose NCR or Legion » (un nom en capitales).
  if ((m = /^As ~ enters, choose ([A-Z][A-Za-z]+) or ([A-Z][A-Za-z]+)\.?(?: •.*)?$/.exec(l))) return { kind: "chooseType", what: "option", options: [m[1]!, m[2]!] };
  if (/^as ~ enters, choose artifact, creature, enchantment, instant, or sorcery$/i.test(l)) return { kind: "chooseType", what: "card" };
  if (/^as ~ enters, choose a color$/i.test(l)) return { kind: "chooseType", what: "color" };
  if ((m = /^as (?:~|it) enters, choose a color other than (white|blue|black|red|green)$/i.exec(l))) return { kind: "chooseType", what: "color", options: colorsOtherThan(m[1]!) };
  if ((m = /^whenever enchanted (?:land|forest|plains|island|swamp|mountain) is tapped for mana, its controller adds an additional one mana of (the chosen color|any color)$/i.exec(l))) {
    return { kind: "auraManaBonus", color: /chosen/i.test(m[1]!) ? "chosen" : "any" };
  }
  // Wild Growth : « …adds an additional {G} » (un mana de couleur précise).
  if ((m = /^whenever enchanted (?:land|forest|plains|island|swamp|mountain) is tapped for mana, its controller adds an additional \{([WUBRG])\}$/i.exec(l))) {
    return { kind: "auraManaBonus", color: m[1]!.toUpperCase() as "W" | "U" | "B" | "R" | "G" };
  }
  // Herald's Horn, Urza's Incubator, Cloud Key, Morophon : le type choisi.
  if ((m = /^(creature )?spells (?:you cast )?of the chosen type (?:you cast )?cost (\{\d+\}|(?:\{[WUBRG]\})+) less to cast$/i.exec(l))) {
    const everyone = !/you cast/i.test(l);
    const colored = /^\{\d+\}$/.test(m[2]!) ? undefined : m[2]!;
    return {
      kind: "costReduction",
      amount: colored ? 0 : parseInt(m[2]!.slice(1, -1), 10),
      colors: [],
      types: m[1] ? ["creature"] : [],
      notTypes: [],
      chosenType: true,
      ...(everyone ? { everyone } : {}),
      ...(colored ? { colored } : {}),
    };
  }
  // Animar : « Creature spells you cast cost {1} less to cast for each +1/+1 counter on ~. »
  if ((m = /^(creature )?spells you cast cost \{(\d+)\} less to cast for each (\+1\/\+1) counter on ~$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[2]!, 10), colors: [], types: m[1] ? ["creature"] : [], notTypes: [], perCounter: m[3]! };
  }
  if (/^this effect reduces only the amount of colored mana you pay$/i.test(l)) return { kind: "restriction" };
  if ((m = /^([a-z]+) counters can't be removed from (permanents your opponents control|permanents you control|permanents)$/i.exec(l))) {
    return { kind: "countersLocked", counter: m[1]!.toLowerCase(), whose: /opponents/i.test(m[2]!) ? "opponents" : /you control/i.test(m[2]!) ? "you" : "all" };
  }
  if ((m = /^unlock costs you pay cost \{(\d+)\} less$/i.exec(l))) return { kind: "unlockReduction", amount: parseInt(m[1]!, 10) };
  // Ancient Cellarspawn : « Each spell you cast that's a Demon, Horror, or Nightmare costs {1} less to cast. » (= « Demon, Horror, and Nightmare spells you cast … »).
  if ((m = /^each spell you cast that's an? ([A-Z][a-z]+(?:, [A-Z][a-z]+)*,? or [A-Z][a-z]+) costs (\{\d+\}) (less|more) to cast$/.exec(l.replace(/^E/, "e")))) {
    return parseStaticLine(`${m[1]!.replace(/,? or /, ", and ")} spells you cast cost ${m[2]!} ${m[3]!} to cast`, opts);
  }
  // Goblin Anarchomancer : « Each spell you cast that's red or green costs {1} less to cast. »
  if ((m = /^each spell you cast that's (white|blue|black|red|green) or (white|blue|black|red|green) costs \{(\d+)\} less to cast$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[3]!, 10), colors: [COLOR_WORDS[m[1]!.toLowerCase()]!, COLOR_WORDS[m[2]!.toLowerCase()]!], types: [], notTypes: [] };
  }
  if (/^at the beginning of your upkeep, look at the top card of your library\. if it's a creature card of the chosen type, you may reveal it and put it into your hand$/i.test(l)) {
    return { kind: "heraldsHorn" };
  }
  // « Affinity for artifacts » : {1} de moins par artefact que l'on contrôle.
  // Banish to Another Universe : « Affinity for historic permanents » (702.41a).
  if ((m = /^affinity for ((?:historic )?\w+)$/i.exec(l))) {
    const filter = parsePermanentSubject(`${m[1]!} you control`);
    return filter ? { kind: "selfCost", amount: 1, per: { kind: "permanents", filter } } : null;
  }
  if ((m = /^(?:~|this spell) costs \{(\d+)\} (less|more) to cast for each (.+)$/i.exec(l))) {
    const per = parseCount(m[3]!);
    if (!per) return null;
    return { kind: "selfCost", amount: parseInt(m[1]!, 10) * (m[2]!.toLowerCase() === "more" ? -1 : 1), per };
  }
  // Cactarantula, Avatar of Will : « This spell costs {1} less to cast if you control a Desert. », « If an opponent has no cards in hand, this spell costs {6} less to cast. »
  if ((m = /^(?:~|this spell) costs \{(\d+)\} (less|more) to cast if (.+)$/i.exec(l)) || (m = /^if (.+), (?:~|this spell) costs \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const [n, dir, cond] = /^if /i.test(l) ? [m[2]!, m[3]!, m[1]!] : [m[1]!, m[2]!, m[3]!];
    const when = parseStaticCondition(cond);
    return when ? { kind: "selfCost", amount: parseInt(n, 10) * (dir.toLowerCase() === "more" ? -1 : 1), when } : null;
  }
  if ((m = /^~ costs ((?:\{[^}]+\})+) more to cast for each target beyond the first$/i.exec(l))) return { kind: "striveCost", cost: m[1]! };
  if ((m = /^(?:~|this spell) costs \{X\} less to cast, where X is (.+)$/i.exec(l))) {
    const x = parseXValue(m[1]!);
    return x ? { kind: "selfCost", amount: 1, x } : null;
  }
  // Zimone, Infinite Analyst : « The first spell you cast with {X} in its mana cost each turn costs {1} less to cast for each +1/+1 counter on ~. »
  if ((m = /^the first spell you cast with \{X\} in its mana cost each turn costs \{(\d+)\} less to cast for each (\+1\/\+1|[a-z]+) counter on ~$/i.exec(l))) {
    return { kind: "costReduction", amount: parseInt(m[1]!, 10), colors: [], types: [], notTypes: [], perCounter: m[2]!.toLowerCase(), firstEachTurn: true, withX: true };
  }
  if ((m = /^the first (.+?) spell you cast each turn costs \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    return { kind: "costReduction", amount: parseInt(m[2]!, 10) * (m[3]!.toLowerCase() === "more" ? -1 : 1), ...filter, firstEachTurn: true };
  }
  // Dualcast, Primal Wellspring : « The second spell you cast each turn costs {2} less to cast. »
  if ((m = /^the (second|third)(?: (.+?))? spell you cast each turn costs \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass((m[2] ?? "").trim());
    if (!filter) return null;
    return { kind: "costReduction", amount: parseInt(m[3]!, 10) * (m[4]!.toLowerCase() === "more" ? -1 : 1), ...filter, nthEachTurn: m[1]!.toLowerCase() === "second" ? 2 : 3 };
  }
  if ((m = /^(.*?)spells (you cast |your opponents cast )?cost \{(\d+)\} (less|more) to cast$/i.exec(l))) {
    const filter = parseSpellClass(m[1]!.trim());
    if (!filter) return null;
    const who = m[2]?.trim().toLowerCase();
    const amount = parseInt(m[3]!, 10) * (m[4]!.toLowerCase() === "more" ? -1 : 1);
    return { kind: "costReduction", amount, ...filter, ...(who === undefined ? { everyone: true } : who === "your opponents cast" ? { everyone: true, opponents: true } : {}) };
  }
  // Imprisoned in the Moon : « Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities. »
  if ((m = /^enchanted (?:permanent|creature) is a colorless land with "([^"]+)" and loses all other card types and abilities$/i.exec(l))) {
    return { kind: "becomes", typeLine: "Land", power: "", toughness: "", keywords: [], colors: [], grantText: [m[1]!] };
  }
  // Swift Reconfiguration : « Enchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types. »
  if ((m = /^enchanted (?:permanent|creature) is a vehicle artifact with crew (\d+) and it loses all other card types$/i.exec(l))) {
    return { kind: "becomes", typeLine: "Artifact — Vehicle", power: "", toughness: "", keywords: [], vehicleCrew: parseInt(m[1]!, 10) };
  }
  // Born to Drive : « As long as enchanted permanent is a creature, it gets +1/+1 for each creature and/or Vehicle you control. »
  if ((m = /^as long as enchanted permanent is a creature, it gets ([+-]\d+)\/([+-]\d+) for each (.+)$/i.exec(l))) {
    const count = parseCount(m[3]!);
    if (count) return { kind: "attached", keywords: [], power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), perCount: count, ifCreature: true };
  }
  if ((m = /^enchanted creature (?:loses all abilities and )?is an? (?:(white|blue|black|red|green)(?: and (white|blue|black|red|green))? )?(\w+) (artifact )?creature with base power and toughness (\d+)\/(\d+)(?: named (.+?))?(?: and has (\w+))?(, and it loses all other abilities, card types, and creature types)?$/i.exec(l))) {
    if (!/loses all abilities/i.test(l) && !m[9]) return null;
    const subtype = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1);
    const keyword = m[8] ? m[8].charAt(0).toUpperCase() + m[8].slice(1).toLowerCase() : null;
    return {
      kind: "becomes",
      typeLine: `${m[4] ? "Artifact " : ""}Creature — ${subtype}`,
      power: m[5]!,
      toughness: m[6]!,
      keywords: keyword ? [keyword] : [],
      ...(m[1] ? { colors: [COLOR_WORDS[m[1].toLowerCase()]!, ...(m[2] ? [COLOR_WORDS[m[2].toLowerCase()]!] : [])] } : {}),
      ...(m[7] ? { name: m[7] } : {}),
    };
  }
  // Cursed Role (111.10j) : « Enchanted creature has base power and toughness 1/1. »
  if ((m = /^enchanted creature has base power and toughness (\d+)\/(\d+)$/i.exec(l))) {
    return { kind: "attached", keywords: [], power: 0, toughness: 0, basePT: { power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) } };
  }
  // Lignify : « Enchanted creature is a Treefolk with base power and toughness 0/4 and loses all abilities. »
  if ((m = /^enchanted creature is an? (\w+) with base power and toughness (\d+)\/(\d+) and loses all abilities$/i.exec(l))) {
    return { kind: "becomes", typeLine: `Creature — ${capitalize(m[1]!)}`, power: m[2]!, toughness: m[3]!, keywords: [], keepTypes: true };
  }
  const layered = parseLayered(l);
  if (layered) return layered;
  if (/^(?:equipped|enchanted) creature can attack as though it had haste$/i.test(l)) return { kind: "attackAsHaste" };
  if (/^you control enchanted (?:creature|permanent|artifact|land|planeswalker)$/i.test(l)) return { kind: "controlAttached" };
  // Obligations de blocage (509.1c) : Lure (« All creatures able to block enchanted creature do so »), « ~ must be blocked if able ».
  if (/^all creatures able to block (?:equipped|enchanted) creature do so$/i.test(l)) return { kind: "attached", keywords: [ALL_MUST_BLOCK], power: 0, toughness: 0 };
  if (/^(?:equipped|enchanted) creature must be blocked (?:each combat )?if able$/i.test(l)) return { kind: "attached", keywords: [MUST_BE_BLOCKED], power: 0, toughness: 0 };
  if (/^(?:equipped|enchanted) creature blocks each combat if able$/i.test(l)) return { kind: "attached", keywords: [BLOCKS_EACH_COMBAT], power: 0, toughness: 0 };
  if (/^all creatures able to block ~ do so$/i.test(l)) return { kind: "combatDuty", duty: ALL_MUST_BLOCK };
  if (/^~ must be blocked (?:each combat )?if able$/i.test(l)) return { kind: "combatDuty", duty: MUST_BE_BLOCKED };
  if (/^~ blocks each combat if able$/i.test(l)) return { kind: "combatDuty", duty: BLOCKS_EACH_COMBAT };
  if (/^~ attacks each combat if able$/i.test(l)) return { kind: "combatDuty", duty: ATTACKS_EACH_COMBAT };
  if (/^~ attacks or blocks each combat if able$/i.test(l)) return { kind: "attacksOrBlocks" };
  if (/^if damage would be dealt to ~, prevent that damage and an opponent of your choice gains control of it$/i.test(l)) return { kind: "preventSelfGiveControl" };
  // Capacités données entre guillemets (613.1f, couche 6) : « Enchanted creature has "{T}: Draw a card." », « Enchanted land has "{T}: …" »,
  // « Equipped creature gets +1/+1 and has flying and "…" ». La capacité est celle du permanent qui la reçoit (« this creature » : lui) ;
  // `parsePermanentAbilities` vérifie qu'elle est lue (sinon la ligne reste non gérée).
  if (!opts.noQuoted && (m = /^(?:equipped|enchanted) (creature|land|permanent|artifact) (.+")$/i.exec(l))) {
    const q = quotedGrants(m[2]!);
    if (q) {
      const g = q.rest ? grant(q.rest) : { keywords: [], power: 0, toughness: 0 };
      // Un terrain ou un artefact enchanté : seulement des capacités (pas de bonus de force, ni de mot-clé de créature).
      if (g && !g.perCount && !g.addTypes && (/^creature$/i.test(m[1]!) || (!g.power && !g.toughness && g.keywords.length === 0))) {
        return { kind: "attached", keywords: g.keywords, power: g.power, toughness: g.toughness, grantText: q.quotes };
      }
    }
  }
  // Ace's Baseball Bat : « As long as equipped creature is attacking, it has first strike and must be blocked by a Dalek if able. »
  if ((m = /^as long as (?:equipped|enchanted) creature is attacking, it (.+)$/i.exec(l))) {
    const g = grant(m[1]!);
    if (g) return { kind: "attached", ...g, ifHost: { attacking: true } };
  }
  // Combat Research : « As long as enchanted creature is legendary, it gets +1/+1 and has ward {1}. »
  if ((m = /^as long as (?:equipped|enchanted) creature is (legendary|an? ([A-Z][a-z]+)), it (.+)$/.exec(l.replace(/^As long/, "as long")))) {
    const g = grant(m[3]!);
    if (g) return { kind: "attached", ...g, ifHost: m[2] ? { subtype: m[2] } : { supertype: "Legendary" } };
  }
  // Faith's Fetters, Silken Strength : « Enchanted permanent can't attack or block … » : la même lecture que pour une créature (613.4c ne touche que les créatures).
  if ((m = /^(?:equipped|enchanted) (?:creature|permanent) (.+)$/i.exec(l))) {
    // La capacité déclenchée donnée (« and "Whenever this creature … " ») est lue comme une capacité de l'équipement (voir triggers.ts).
    const g = grant(m[1]!.replace(/(?: and|,) "(?:When|Whenever|At) (?:this creature|~) [^"]+"\.?$/i, ""));
    return g ? { kind: "attached", ...g } : null;
  }
  // Kotori : « Vehicles you control have crew 2. »
  if ((m = /^(.+? you control) have crew (\d+)$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    if (filter) return { kind: "grantCrew", filter, crew: parseInt(m[2]!, 10) };
  }
  // Jeton Pilote : « This token crews Vehicles as though its power were 2 greater. »
  if ((m = /^(?:~|this token) crews vehicles as though its power were (\d+) greater$/i.exec(l))) return { kind: "crewBonus", amount: parseInt(m[1]!, 10) };
  return parseAnthem(l, opts.noQuoted);
}

const BASIC_LAND_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"];

/** « Forest lands », « a Swamp », « artifacts » : les types de carte et les sous-types cités. */
function parseTypeWords(text: string): { types: string[]; subtypes: string[] } | null {
  const types: string[] = [];
  const subtypes: string[] = [];
  for (const raw of text.trim().split(/\s+/)) {
    const w = raw.toLowerCase();
    if (/^(an?|the)$/.test(w)) continue;
    const singular = w.replace(/s$/, "");
    if (PERMANENT_TYPES.includes(singular)) types.push(capitalize(singular));
    else if (/^[A-Z]/.test(raw) && !NOT_SUBTYPES.test(raw)) subtypes.push(singularSubtype(raw));
    else return null;
  }
  return { types, subtypes };
}

/** Les effets continus de types et de force et d'endurance de base sur un groupe (voir `layered`). */
function parseLayered(l: string): StaticAbility | null {
  let m: RegExpExecArray | null;
  // Humility : « All creatures lose all abilities and have base power and toughness 1/1. »
  if ((m = /^(.+?) lose all abilities and have base power and toughness (\d+)\/(\d+)$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], loseAbilities: true, basePT: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) } } : null;
  }
  // Secret Arcade : « Nonland permanents you control and permanent spells you control are enchantments in addition to their other types. »
  if ((m = /^(.+?) and permanent spells you control are (artifacts|enchantments) in addition to their other types$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], addTypes: [/^artifacts$/i.test(m[2]!) ? "Artifact" : "Enchantment"], spellsToo: true } : null;
  }
  // Archetype of Finality, Archetype of Courage… : « Creatures your opponents control lose deathtouch and can't have or gain deathtouch. »
  if ((m = /^(.+?) lose ([a-z ]+?) and can't have or gain ([a-z ]+)$/i.exec(l)) && m[2]!.toLowerCase() === m[3]!.toLowerCase() && /^(?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|horsemanship|fear|intimidate|flash)$/i.test(m[2]!)) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], loseKeywords: [m[2]!.toLowerCase()], forbid: true } : null;
  }
  // Opalescence, Starfield of Nyx : « [As long as …, ] each other non-Aura enchantment is a creature in addition to its other types and has base power and base toughness each equal to its mana value ».
  if ((m = /^(?:as long as ([^,]+), )?(.+?) (?:are|is) ((?:an? )?(?:artifact )?creatures?) in addition to (?:their|its) other types and (?:has|have) base power and base toughness each equal to (?:its|their) mana value$/i.exec(l))) {
    const when = m[1] ? parseStaticCondition(m[1]) : undefined;
    const filter = parsePermanentSubject(m[2]!);
    if (!filter || when === null) return null;
    return { kind: "layered", filters: [filter], addTypes: /artifact/i.test(m[3]!) ? ["Artifact", "Creature"] : ["Creature"], basePT: "manaValue", ...(when ? { when } : {}) };
  }
  // « … are Forest lands in addition to their other types », « Each land is a Swamp in addition to its other land types ».
  if ((m = /^(.+?) (?:are|is) (.+?) in addition to (?:their|its) other (?:(?:land|creature) )?types$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    if (!filter) return null;
    if (/^every basic land type$/i.test(m[2]!)) return { kind: "layered", filters: [filter], addSubtypes: "basicLandTypes" };
    if (/^the chosen type$/i.test(m[2]!)) return { kind: "layered", filters: [filter], addSubtypes: "chosen" };
    const words = parseTypeWords(m[2]!);
    if (!words || words.types.length + words.subtypes.length === 0) return null;
    return { kind: "layered", filters: [filter], ...(words.types.length > 0 ? { addTypes: words.types } : {}), ...(words.subtypes.length > 0 ? { addSubtypes: words.subtypes } : {}) };
  }
  // « Non-Archon creatures have base power and toughness 3/3 (and are Juggernauts in addition to their other creature types) ».
  if ((m = /^(.+?) have base power and toughness (\d+)\/(\d+)(?: and are (.+?) in addition to their other creature types)?$/i.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    if (!filter) return null;
    const words = m[4] ? parseTypeWords(m[4]) : { types: [], subtypes: [] };
    if (!words) return null;
    return { kind: "layered", filters: [filter], basePT: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) }, ...(words.subtypes.length > 0 ? { addSubtypes: words.subtypes } : {}) };
  }
  // Blood Moon : « Nonbasic lands are Mountains. »
  if ((m = /^(.+?) are (Plains|Islands|Swamps|Mountains|Forests)$/.exec(l))) {
    const filter = parsePermanentSubject(m[1]!);
    return filter ? { kind: "layered", filters: [filter], setSubtypes: [singularSubtype(m[2]!)] } : null;
  }
  return null;
}

const cache = new Map<string, StaticAbility[]>();

/** Les effets statiques reconnus d'une face. */
export function parseStatics(oracleText: string, cardName: string): StaticAbility[] {
  const key = `${cardName}\u0000${oracleText}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const result: StaticAbility[] = [];
  for (const line of oracleLines(selfToTilde(expandKeywordReminders(oracleText), cardName))) {
    const stripped = stripAbilityWord(line);
    const pair = parseStaticPair(stripped);
    if (pair) { result.push(...pair); continue; }
    const s = parseStaticLine(stripped);
    if (s) result.push(s);
  }
  cache.set(key, result);
  return result;
}

const dataStatics = new WeakMap<CardData, StaticAbility[][]>();

export function staticsOfData(data: CardData | undefined, faceIndex = 0): StaticAbility[] {
  if (!data) return [];
  let perFace = dataStatics.get(data);
  if (!perFace) dataStatics.set(data, (perFace = []));
  return (perFace[faceIndex] ??= (() => {
    const face = data.faces?.[faceIndex];
    return parseStatics(face?.oracleText ?? data.oracleText, face?.name ?? data.name);
  })());
}

const graveyardStaticsCache = new WeakMap<StaticAbility[], StaticAbility[]>();
const battlefieldStaticsCache = new WeakMap<StaticAbility[], StaticAbility[]>();
/** Wonder : les statiques qui ne fonctionnent que depuis le cimetière (liste partagée, calculée une fois). */
export function graveyardStaticsOf(g: GameState, card: CardInstance): StaticAbility[] {
  if (card.zone !== "graveyard") return [];
  const all = staticsOfData(g.cardData[card.cardId], 0);
  let v = graveyardStaticsCache.get(all);
  if (!v) graveyardStaticsCache.set(all, (v = all.filter((s) => s.kind === "anthem" && s.fromGraveyard)));
  return v;
}

/** Les statiques imprimés de la face visible d'un permanent, avant les couches (le moteur de couches les lit ici). */
export function rawStaticsOf(g: GameState, card: CardInstance): StaticAbility[] {
  if (card.zone === "graveyard") return graveyardStaticsOf(g, card);
  if (card.faceDown || card.zone !== "battlefield") return [];
  // Un effet de texte (Exchange of Words, New Blood) a changé sa zone de texte : ce sont ses statiques qui comptent (612).
  const box = textBoxOf(g, card);
  if (box) return parseStatics(box.join("\n"), g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name ?? "");
  const all = staticsOfData(g.cardData[card.cardId], card.faceIndex);
  if (!all.some((s) => s.kind === "anthem" && s.fromGraveyard)) return all;
  let v = battlefieldStaticsCache.get(all);
  if (!v) battlefieldStaticsCache.set(all, (v = all.filter((s) => !(s.kind === "anthem" && s.fromGraveyard))));
  return v;
}

/** Une Aura retire-t-elle les capacités de ce permanent (couche 6) ? Test rapide avant de calculer les couches. */
function maybeStripped(g: GameState, card: CardInstance): boolean {
  // Hunted by The Family : « … and loses all abilities » par un effet ponctuel (champ `animated`).
  if (card.animated?.loseAbilities) return true;
  const s = memoInScope(g, "strippers", () => strippers(g));
  return s.any || s.becomesOn.has(card.instanceId);
}

/** Les permanents qui pourraient retirer des capacités : un effet « layered » qui les retire (ou fixe les sous-types) touche n'importe qui ; une Aura « becomes » touche son hôte. */
function strippers(g: GameState): { any: boolean; becomesOn: Set<string> } {
  const becomesOn = new Set<string>();
  let any = false;
  for (const player of Object.values(g.players)) for (const id of player.zones.battlefield) {
    const other = g.cards[id];
    if (!other || other.zone !== "battlefield") continue;
    const statics = rawStaticsOf(g, other);
    if (statics.length === 0) continue;
    const flags = stripFlags(statics);
    if (other.attachedTo !== undefined && flags.becomes) becomesOn.add(other.attachedTo);
    if (flags.strip) any = true;
  }
  return { any, becomesOn };
}

/** Les listes de statiques lues sont partagées (cache de `parseStatics`) : leurs drapeaux se calculent une fois. */
const stripFlagsCache = new WeakMap<StaticAbility[], { becomes: boolean; strip: boolean }>();
function stripFlags(statics: StaticAbility[]): { becomes: boolean; strip: boolean } {
  let f = stripFlagsCache.get(statics);
  if (!f) {
    f = { becomes: statics.some((s) => s.kind === "becomes"), strip: statics.some((s) => s.kind === "layered" && !!(s.loseAbilities || s.setSubtypes)) };
    stripFlagsCache.set(statics, f);
  }
  return f;
}

/** Les capacités imprimées du permanent sont-elles perdues (613.1f, « loses all abilities ») ? */
export function lostPrintedAbilities(g: GameState, card: CardInstance): boolean {
  return card.zone === "battlefield" && !card.faceDown && maybeStripped(g, card) && characteristicsBeforePT(g, card).noPrinted;
}

/** Effets statiques de la face visible d'un permanent : rien s'il a perdu ses capacités. */
/** Altar of the Pantheon : ce qui s'ajoute à la dévotion de ce joueur, à toute couleur ou combinaison de couleurs (700.5). */
export function devotionBonus(g: GameState, playerId: PlayerId): number {
  return battlefield(g)
    .filter((c) => c.controllerId === playerId && !c.faceDown)
    .reduce((n, c) => n + staticsOf(g, c).reduce((k, s) => k + (s.kind === "devotionBonus" ? s.amount : 0), 0), 0);
}

export function staticsOf(g: GameState, card: CardInstance): StaticAbility[] {
  if (card.faceDown || card.zone !== "battlefield") return [];
  const raw = rawStaticsOf(g, card);
  // Sans statique imprimé, rien à perdre : pas besoin de chercher qui retire des capacités (coûteux hors d'une portée).
  if (raw.length === 0 || lostPrintedAbilities(g, card)) return [];
  return raw;
}

/**
 * Les statiques d'une sorte (`staticsOf` filtré) : la perte des capacités (coûteuse à vérifier hors d'une portée) n'est
 * cherchée que si le permanent a un statique imprimé de cette sorte.
 */
export function staticsOfKind<K extends StaticAbility["kind"]>(g: GameState, card: CardInstance, kind: K): Extract<StaticAbility, { kind: K }>[] {
  if (card.faceDown || card.zone !== "battlefield") return [];
  const raw = rawStaticsOf(g, card);
  if (!raw.some((s) => s.kind === kind)) return [];
  return staticsOf(g, card).filter((s): s is Extract<StaticAbility, { kind: K }> => s.kind === kind);
}

function battlefield(g: GameState): CardInstance[] {
  return g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => g.cards[id]!);
}

/** Les emblèmes (zone de commandement) : Arlinn, « jusqu'à ton prochain tour » (statiques lus comme ceux d'un permanent). */
function emblems(g: GameState): CardInstance[] {
  return g.turnOrder.flatMap((id) => g.players[id]!.zones.command).map((id) => g.cards[id]!).filter((c) => !!c && g.cardData[c.cardId]?.typeLine === "Emblem");
}

/** Les statiques d'un permanent, ou ceux d'un emblème (zone de commandement). */
function staticsOfOrEmblem(g: GameState, card: CardInstance): StaticAbility[] {
  return card.zone === "command" ? staticsOfData(g.cardData[card.cardId]) : staticsOf(g, card);
}

/** La ligne de type actuelle : la carte, puis les effets des couches 3 à 4 (613.1d). */
export function cardTypeLine(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  const printed = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  if (card.zone !== "battlefield" || card.faceDown) return printed;
  // Les types : couches 1 à 4 ; la couche 7 ne les change pas (613.4).
  const st = characteristicsBeforePT(g, card);
  const now = stateTypeLine(st);
  const base = parseTypeLine(printed);
  return sameStrings(base.types, st.types) && sameStrings(base.subtypes, st.subtypes) && sameStrings(base.supertypes, st.supertypes) ? printed : now;
}

function sameStrings(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Les caractéristiques d'un permanent ou d'une carte : celles des couches sur le champ de bataille, imprimées ailleurs. */
export function stateOf(g: GameState, card: CardInstance): CardState {
  return card.zone === "battlefield" ? characteristics(g, card) : printedState(g, card);
}

/** Permanent modifié (700.9) : un marqueur, un Équipement attaché, ou une Aura attachée que son contrôleur contrôle. */
export function isModified(g: GameState, card: CardInstance): boolean {
  if (Object.values(card.counters).some((n) => n > 0)) return true;
  return Object.values(g.cards).some((c) => {
    if (c.zone !== "battlefield" || c.attachedTo !== card.instanceId) return false;
    const tl = g.cardData[c.cardId]?.typeLine ?? "";
    return /\bEquipment\b/.test(tl) || (/\bAura\b/.test(tl) && c.controllerId === card.controllerId);
  });
}

/** Le permanent correspond-il au filtre ? `source` : le permanent qui porte l'effet. */
export function matchesFilter(g: GameState, card: CardInstance, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }): boolean {
  // Les tests qui ne regardent pas les caractéristiques d'abord : calculer les couches d'un permanent écarté d'avance
  // (« you control » face à un permanent adverse) coûte cher quand un effet compte des permanents (Jodah).
  if (filter.others && card.instanceId === source.instanceId) return false;
  if (filter.self && card.instanceId !== source.instanceId) return false;
  if (filter.whose === "you" && card.controllerId !== source.controllerId) return false;
  if (filter.whose === "opponents" && (card.controllerId === source.controllerId || areTeammates(g, card.controllerId, source.controllerId))) return false;
  // Sans condition de force ou d'endurance, les couches 1 à 6 suffisent (613.4 : la couche 7 ne change rien d'autre).
  const st = filter.stat || card.zone !== "battlefield" ? stateOf(g, card) : characteristicsBeforePT(g, card);
  return matchesFilterState(g, card, st, filter, source);
}

const wordRes = new Map<string, RegExp>();
/** `\\bmot\\b`, insensible à la casse, compilé une seule fois (appelé pour chaque permanent compté). */
function wordRe(t: string): RegExp {
  let re = wordRes.get(t);
  if (!re) wordRes.set(t, (re = new RegExp(`\\b${t}\\b`, "i")));
  return re;
}

/**
 * La même règle sur des caractéristiques déjà calculées (`st`) : le moteur de couches l'appelle en cours de route,
 * avec l'état du permanent à ce stade des couches (613.5).
 */
export function matchesFilterState(g: GameState, card: CardInstance, st: CardState, filter: PermFilter, source: { instanceId: string; controllerId: PlayerId; chosenType?: string }): boolean {
  if (filter.others && card.instanceId === source.instanceId) return false;
  if (filter.self) return card.instanceId === source.instanceId;
  if (filter.whose === "you" && card.controllerId !== source.controllerId) return false;
  if (filter.whose === "opponents" && (card.controllerId === source.controllerId || areTeammates(g, card.controllerId, source.controllerId))) return false;
  const typeLine = stateTypeLine(st);
  const has = (t: string) => wordRe(t).test(typeLine);
  if (!filter.types.every(has) && !(filter.orSubtype && stateHasCreatureType(st, filter.orSubtype))) return false;
  if (filter.notTypes?.some(has)) return false;
  if (filter.nonbasic && st.supertypes.includes("Basic")) return false;
  if (filter.basic && !st.supertypes.includes("Basic")) return false;
  if (filter.notSubtype && stateHasCreatureType(st, filter.notSubtype)) return false;
  if (filter.legendary && !has("legendary")) return false;
  if (filter.nonlegendary && has("legendary")) return false;
  if (filter.historic && !has("artifact") && !has("legendary") && !stateHasCreatureType(st, "Saga") && !st.subtypes.includes("Saga")) return false;
  if (filter.token && !card.isToken) return false;
  if (filter.nontoken && card.isToken) return false;
  if (filter.commander && !card.isCommander) return false;
  if (filter.owned && card.ownerId !== source.controllerId) return false;
  if (filter.attacking && !g.combat?.attackers[card.instanceId]) return false;
  if (filter.tapped && !card.tapped) return false;
  if (filter.untapped && card.tapped) return false;
  // Butch DeLoria : « Rogue and/or Snake » : l'un ou l'autre sous-type.
  if (filter.subtype && !stateHasCreatureType(st, filter.subtype) && !(filter.orSubtype && stateHasCreatureType(st, filter.orSubtype))) return false;
  if (filter.chosenType && (!source.chosenType || !stateHasCreatureType(st, source.chosenType))) return false;
  if (filter.colors && !filter.colors.some((c) => st.colors.includes(c))) return false;
  if (filter.withCounter && (card.counters[filter.withCounter] ?? 0) <= 0) return false;
  if (filter.counters && Object.values(card.counters).some((n) => n > 0) !== (filter.counters === "any")) return false;
  if (filter.modified && !isModified(g, card)) return false;
  if (filter.multicolored && st.colors.length < 2) return false;
  if (filter.colorless && st.colors.length > 0) return false;
  if (filter.faceDown !== undefined && !!card.faceDown !== filter.faceDown) return false;
  if (filter.stat) {
    const v = st[filter.stat.stat];
    if (filter.stat.cmp === "ge" ? v < filter.stat.n : v > filter.stat.n) return false;
  }
  if (filter.withKeyword) {
    const has = filter.withKeyword.keywords.some((k) => stateHasKeyword(g, card, st, k));
    if (has === !!filter.withKeyword.without) return false;
  }
  return true;
}

/**
 * Ces caractéristiques ont-elles ce mot-clé (en minuscules) ? Les mots-clés gagnés (couche 6) et les imprimés : sans passer par
 * `grantedTo`, que la lecture d'un filtre ne doit pas rappeler (boucle) ; l'ordre des couches n'est donc pas celui de 613.8 pour
 * un mot-clé donné par un autre seigneur (approximation connue).
 */
function stateHasKeyword(g: GameState, card: CardInstance, st: CardState, keyword: string): boolean {
  if (st.keywords.includes(keyword)) return true;
  if (st.noPrinted || st.lost?.includes(keyword) || card.faceDown) return false;
  const data = g.cardData[card.cardId];
  const text = (data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "").split("\n");
  return text.some((line) => {
    const clean = line.replace(/\([^)]*\)/g, "").trim();
    return !clean.includes(".") && clean.split(/[,;]\s*/).some((part) => part.toLowerCase() === keyword);
  });
}

/** Ces caractéristiques comptent-elles ce type de créature (Changelin compris) ? */
export function stateHasCreatureType(st: CardState, subtype: string): boolean {
  if (st.subtypes.some((t) => t.toLowerCase() === subtype.toLowerCase())) return true;
  const changeling = (st.changeling && !st.noPrinted) || st.keywords.includes("changeling");
  return changeling && isCreatureSubtype(subtype) && st.types.some((t) => t === "Creature" || t === "Kindred" || t === "Tribal");
}

/** Les permanents qui correspondent au filtre, vus depuis la source. */
function permanentsMatching(g: GameState, filter: PermFilter, source: CardInstance): CardInstance[] {
  return battlefield(g).filter((c) => matchesFilter(g, c, filter, source));
}

/** Le décompte atteint-il `min` ? Les permanents sont parcourus dans le même ordre que `countValue`, jusqu'à `min`. */
export function countAtLeast(g: GameState, spec: CountSpec, source: CardInstance, min: number): boolean {
  if (spec.kind !== "permanents" || !g.players[source.controllerId]) return countValue(g, spec, source) >= min;
  if (min <= 0) return true;
  let n = 0;
  for (const c of battlefield(g)) if (matchesFilter(g, c, spec.filter, source) && ++n >= min) return true;
  return false;
}

/** La valeur d'un nombre lu dans le texte (« for each … ») pour ce permanent. */
export function countValue(g: GameState, spec: CountSpec, source: CardInstance): number {
  const me = g.players[source.controllerId];
  if (!me) return 0;
  switch (spec.kind) {
    case "hand":
      return me.zones.hand.length;
    case "graveyard": {
      const players = spec.whose === "you" ? [me] : g.turnOrder.map((id) => g.players[id]!);
      return players
        .flatMap((p) => p.zones.graveyard)
        .filter((id) => {
          const tl = g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
          const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(tl);
          return (spec.anyOf ? spec.types.some(has) : spec.types.every(has)) && !(spec.notTypes ?? []).some(has);
        })
        .filter((id) => !spec.subtype || hasCreatureType(g, g.cards[id]!, spec.subtype)).length;
    }
    case "exiledWith":
      return Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === source.instanceId).length;
    case "selfCounters":
      return source.counters[spec.counter] ?? 0;
    case "suspended":
      return (g.players[source.controllerId]?.zones.exile ?? []).filter((id) => isSuspended(g, g.cards[id]!)).length;
    case "countersAmong":
      return permanentsMatching(g, spec.filter, source).reduce((n, c) => n + (c.counters[spec.counter] ?? 0), 0);
    case "sum":
      return spec.parts.reduce((n, p) => n + countValue(g, p, source), 0);
    case "permanents":
      return permanentsMatching(g, spec.filter, source).length;
    case "colors":
      return colorsAmongPermanents(g, source.controllerId, spec.filter, source).length;
    case "power": {
      const powers = permanentsMatching(g, spec.filter, source).map((c) => (spec.toughness ? creatureStats(g, c).toughness : creatureStats(g, c).power));
      return spec.total ? powers.reduce((a, b) => a + Math.max(0, b), 0) : Math.max(0, ...powers);
    }
    case "greatestManaValue": {
      // 202.3 : la valeur de mana d'un permanent (jeton copie compris) est celle de ses valeurs copiables ; un jeton sans coût vaut 0.
      const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
      const fromBattlefield = permanentsMatching(g, spec.permanents, source).map(mv);
      const fromGraveyard = me.zones.graveyard
        .map((id) => g.cards[id]!)
        .filter((c) => !spec.graveyardNotTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")))
        .map(mv);
      return Math.max(0, ...fromBattlefield, ...fromGraveyard);
    }
    case "graveyardManaValues":
      return new Set(me.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0)).size;
    case "domain": {
      const basics = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
      return basics.filter((t) => battlefield(g).some((c) => c.controllerId === source.controllerId && stateTypeLine(stateOf(g, c)).includes("Land") && stateOf(g, c).subtypes.includes(t))).length;
    }
    case "opponents":
      return g.turnOrder.filter((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && (!spec.belowHalfStarting || belowHalfStartingLife(g, id)) && (!spec.attacked || (g.players[source.controllerId]!.attackedPlayersTurn?.turn === g.turn.number && g.players[source.controllerId]!.attackedPlayersTurn!.ids.includes(id))) && thisTurn(g, g.players[id]!.drawsThisTurn) >= (spec.drewAtLeast ?? 0) && thisTurn(g, g.players[id]!.landsEnteredThisTurn) >= (spec.landsAtLeast ?? 0)).length;
    case "party":
      return partySize(g, source.controllerId);
    case "playersLost":
      return g.turnOrder.filter((id) => g.players[id]!.hasConceded).length;
    case "playerCounters": {
      const players = spec.whose === "you" ? [me] : g.turnOrder.filter((id) => id !== me.id && !areTeammates(g, id, me.id)).map((id) => g.players[id]!);
      return players.reduce((n, p) => n + (spec.counter === "poison" ? p.poison : (p.counters?.[spec.counter] ?? 0)), 0);
    }
    case "lifeGainedThisTurn":
      return me.lifeGainedThisTurn?.turn === g.turn.number ? me.lifeGainedThisTurn.amount : 0;
    case "energySpentThisTurn":
      return me.energySpent?.turn === g.turn.number ? me.energySpent.amount : 0;
    case "lifeTotal":
      return me.life;
    case "devotion":
      // 700.5 : chaque symbole de mana qui contient l'une des couleurs compte une fois (hybrides compris).
      return battlefield(g)
        .filter((c) => c.controllerId === me.id && !c.faceDown)
        .reduce((n, c) => {
          const data = g.cardData[c.cardId];
          const cost = data?.faces?.[c.faceIndex]?.manaCost || data?.manaCost || "";
          return n + [...cost.matchAll(/\{([^}]+)\}/g)].filter((m) => m[1]!.toUpperCase().split("/").some((s) => spec.colors.includes(s))).length;
        }, devotionBonus(g, me.id));
    case "namedLands":
      return new Set(battlefield(g).filter((c) => c.controllerId === me.id && stateTypeLine(stateOf(g, c)).includes("Land")).map((c) => stateOf(g, c).name)).size;
    case "drawnThisTurn":
      return me.drawsThisTurn?.turn === g.turn.number ? me.drawsThisTurn.count : 0;
    case "attached": {
      const host = source.attachedTo && g.cards[source.attachedTo]?.zone === "battlefield" ? source.attachedTo : source.instanceId;
      return battlefield(g).filter((c) => c.attachedTo === host && spec.subtypes.some((s) => stateOf(g, c).subtypes.includes(s))).length;
    }
    case "opponentsHurt":
      return g.turnOrder
        .filter((id) => id !== me.id && !areTeammates(g, id, me.id))
        .map((id) => g.players[id]!)
        .filter((p) => (spec.how === "lostLife" ? p.lifeEvents?.turn === g.turn.number && p.lifeEvents.losses > 0 : p.damagedTurn === g.turn.number)).length;
    case "diedThisTurn":
    {
      const died = (g.deathsThisTurn?.turn === g.turn.number ? g.deathsThisTurn.list : []).filter(
        (d) =>
          (!spec.whose || (spec.whose === "you" ? d.controllerId === me.id : d.controllerId !== me.id && !areTeammates(g, d.controllerId, me.id))) &&
          (!spec.subtype || d.subtypes.includes(spec.subtype)),
      );
      return spec.totalPower ? died.reduce((n, d) => n + Math.max(0, d.power ?? 0), 0) : died.length;
    }
    case "graveyardTypes": {
      const types = new Set<string>();
      for (const id of spec.all ? g.turnOrder.flatMap((pid) => g.players[pid]!.zones.graveyard) : me.zones.graveyard) {
        const tl = g.cardData[g.cards[id]!.cardId]?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
        for (const t of CARD_TYPES) if (new RegExp(`\\b${t}\\b`).test(tl)) types.add(t);
      }
      return types.size;
    }
    case "manaValue":
      // Un jeton (sans coût de mana) vaut 0, comme une carte double se compte par sa face visible.
      return permanentsMatching(g, spec.filter, source).reduce((sum, c) => sum + (c.isToken ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)), 0);
  }
}

/** Les types de carte (205.2a) comptés par le délire. */
const CARD_TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];

const COUNT_WORDS: Record<string, number> = { ...NUMBER_WORDS, a: 1, an: 1, twenty: 20, thirty: 30 };
const numberOf = (w: string): number | undefined => (/^\d+$/.test(w) ? parseInt(w, 10) : COUNT_WORDS[w.toLowerCase()]);
const pluralize = (np: string): string => /^(.+?)( with (?:power|toughness) \d+ or (?:greater|less))$/i.test(np) ? np.replace(/^(.+?)( with .+)$/i, (_, n, rest) => `${pluralize(n)}${rest}`) : np.replace(/(\S+)$/, (w) => (/y$/.test(w) && !/[aeiou]y$/.test(w) ? w.replace(/y$/, "ies") : /s$/.test(w) ? w : `${w}s`));

/**
 * « there are seven or more cards in your graveyard », « you control a Swamp », « you control three or more artifacts »,
 * « you have no cards in hand », « it's attacking » : la condition d'un « as long as », ou `null` si on ne la lit pas.
 */
export function parseStaticCondition(text: string): StaticCondition | null {
  const t = text.trim().replace(/\.$/, "").replace(/\s+/g, " ");
  let m: RegExpExecArray | null;
  // White Glove Gourmand : « another Human died under your control this turn » (la source, sur le champ de bataille, n'est pas morte ce tour : tout Human mort compte).
  if ((m = /^(?:another|an?) ([A-Z][a-z]+|creature) died under (your|an opponent's) control this turn$/.exec(t))) {
    const sub = m[1] === "creature" ? undefined : m[1]!;
    return { kind: "count", count: { kind: "diedThisTurn", whose: m[2] === "your" ? "you" : "opponents", ...(sub ? { subtype: sub } : {}) }, min: 1 };
  }
  // ED-E, Lonesome Eyebot : « the number of attacking creatures is greater than the number of quest counters on ~ ».
  if ((m = /^the number of (.+?) is greater than the number of (.+)$/i.exec(t))) {
    const a = parseCount(m[1]!);
    const b = parseCount(m[2]!);
    if (a && b) return { kind: "compare", a, b };
  }
  // Spinerock Knoll : « an opponent was dealt 7 or more damage this turn ».
  if ((m = /^an opponent was dealt (?:(\d+) or more )?damage this turn$/i.exec(t))) return { kind: "player", whose: "opponent", stat: "damageTakenThisTurn", min: m[1] ? parseInt(m[1], 10) : 1 };
  if (/^you have the city's blessing$/i.test(t)) return { kind: "designation", which: "citysBlessing" };
  // Lieutenant (Thunderfoot Baloth) : « you control your commander » (un commandant dont vous êtes le propriétaire, 903.3).
  if (/^you control your commander$/i.test(t)) return { kind: "count", count: { kind: "permanents", filter: { types: [], whose: "you", commander: true, owned: true } }, min: 1 };
  // Zimone, All-Questioning : « a land entered the battlefield under your control this turn and you control a prime number of lands ».
  { const ce = /^(?:two|three) or more creatures entered the battlefield under your control this turn$/i.exec(t); if (ce) return { kind: "player", whose: "you", stat: "creaturesEnteredThisTurn", min: /^two/i.test(t) ? 2 : 3 }; }
  if (/^an? land entered the battlefield under your control this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "landsEnteredThisTurn", min: 1 };
  if ((m = /^you control a prime number of (.+)$/i.exec(t))) {
    const count = parseCount(`${m[1]!} you control`);
    if (count) return { kind: "count", count, prime: true };
  }
  if ((m = /^(.+?) and (you control .+|an? land entered .+)$/i.exec(t))) {
    const a = parseStaticCondition(m[1]!);
    const b = parseStaticCondition(m[2]!);
    if (a && b) return { kind: "all", conds: [a, b] };
  }
  if (/^an? creature died this turn$/i.test(t)) return { kind: "creatureDied" };
  if (/^you control three or more creatures with different powers$/i.test(t)) return { kind: "coven" };
  // Mosswort Bridge, Ferocity : « creatures you control have total power 10 or greater ».
  if ((m = /^creatures you control have total power (\d+) or greater$/i.exec(t))) return { kind: "count", count: { kind: "power", filter: { types: ["creature"], whose: "you" }, total: true }, min: parseInt(m[1]!, 10) };
  if (/^you(?:'ve| have) cast another spell this turn$/i.test(t)) return { kind: "castOther" };
  if ((m = /^you(?:'ve| have) cast another (white|blue|black|red|green) spell this turn$/i.exec(t))) return { kind: "castOther", color: COLOR_WORDS[m[1]!.toLowerCase()] };
  // Hour of Revelation : « there are ten or more nonland permanents on the battlefield ».
  if ((m = /^there are (\w+) or more (.+? on the battlefield)$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const count = parseCount(m[2]!);
    if (count) return { kind: "count", count, min: numberOf(m[1]!)! };
  }
  // Infusion (Tenured Concocter) : « you gained life this turn ».
  if (/^you(?:'ve| have)? gained life this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeGainedThisTurn", min: 1 };
  // Raid (Nightsquad Commando) : « you attacked this turn ».
  if (/^you(?:'ve| have)? attacked this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "attackedThisTurn", min: 1 };
  // Windbrisk Heights : « you attacked with three or more creatures this turn » (créatures déclarées attaquantes ce tour, tous combats confondus).
  if ((m = /^you(?:'ve| have)? attacked with (two|three|four|five|\d+) or more creatures this turn$/i.exec(t))) return { kind: "player", whose: "you", stat: "attackersThisTurn", min: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) };
  // Sanguine Indulgence : « you've gained 3 or more life this turn ».
  if ((m = /^you(?:'ve| have)? gained (\w+) or more life this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "lifeGainedThisTurn", min: numberOf(m[1]!)! };
  // Izzet Generatorium : « you've paid or lost four or more {E} this turn ».
  if ((m = /^you(?:'ve| have)? paid or lost (\w+) or more \{E\} this turn$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "player", whose: "you", stat: "energySpentThisTurn", min: numberOf(m[1]!)! };
  // Fate of the Sun-Cryst : « it targets a tapped creature » (les cibles choisies en lançant le sort).
  if ((m = /^it targets an? (.+)$/i.exec(t))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) return { kind: "targets", filter };
  }
  if (/^you(?:'re| are) the monarch$/i.test(t)) return { kind: "designation", which: "monarch" };
  // Queen Marchesa : « if an opponent is the monarch ».
  if (/^an opponent is the monarch$/i.test(t)) return { kind: "designation", which: "opponentMonarch" };
  if (/^you(?:'ve| have) completed a dungeon$/i.test(t)) return { kind: "designation", which: "completedDungeon" };
  if (/^you have the initiative$/i.test(t)) return { kind: "designation", which: "initiative" };
  // Vitesse maximale (702.179f) : « Max speed — … » se lit « as long as your speed is 4 ».
  if (/^your speed is 4$/i.test(t)) return { kind: "player", whose: "you", stat: "speed", min: 4 };
  if (/^(?:~|it) is your ring-bearer$/i.test(t)) return { kind: "self", state: "ringBearer" };
  if (/^it(?:'s| is) attacking alone$/i.test(t)) return { kind: "self", state: "attackingAlone" };
  if ((m = /^(?:it|~)(?:'s| is) (attacking|untapped|tapped)$/i.exec(t))) return { kind: "self", state: m[1]!.toLowerCase() as "attacking" | "untapped" | "tapped" };
  if (/^it entered this turn$/i.test(t)) return { kind: "self", state: "enteredThisTurn" };
  if (/^it(?:'s| is) your turn$/i.test(t)) return { kind: "self", state: "yourTurn" };
  if (/^it(?:'s| is)n't attacking or blocking$/i.test(t)) return { kind: "self", state: "notInCombat" };
  if ((m = /^it(?:'s| is) (enchanted|equipped)$/i.exec(t))) return { kind: "self", state: m[1]!.toLowerCase() as "enchanted" | "equipped" };
  // « it has a +1/+1 counter on it », « it has three or more oil counters on it ».
  if ((m = /^it has (an?|\w+ or more|\w+ or fewer) ([^ ]+) counters? on it$/i.exec(t))) {
    const q = m[1]!.toLowerCase();
    const n = /^an?$/.test(q) ? 1 : numberOf(q.split(" ")[0]!);
    if (n === undefined) return null;
    return /fewer$/.test(q) ? { kind: "selfCounters", counter: m[2]!.toLowerCase(), max: n } : { kind: "selfCounters", counter: m[2]!.toLowerCase(), min: n };
  }
  // Temple of Cyclical Time : « it has no time counters on it ».
  if ((m = /^it has no ([^ ]+) counters on it$/i.exec(t))) return { kind: "selfCounters", counter: m[1]!.toLowerCase(), max: 0 };
  // « you've cast two or more spells this turn », « you've drawn two or more cards this turn ».
  if ((m = /^you(?:'ve| have) (cast|drawn) (\w+) or more (?:spells|cards) this turn$/i.exec(t)) && numberOf(m[2]!) !== undefined) {
    return { kind: "player", whose: "you", stat: m[1]!.toLowerCase() === "cast" ? "castThisTurn" : "drawnThisTurn", min: numberOf(m[2]!)! };
  }
  if (/^you haven't cast a spell this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "castThisTurn", max: 0 };
  // The Chain Veil : « you didn't activate a loyalty ability of a planeswalker this turn ».
  if (/^you didn't activate a loyalty ability of a planeswalker this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "loyaltyActivatedThisTurn", max: 0 };
  // Délire : « there are four or more card types among cards in your graveyard ».
  if ((m = /^there are (\w+) or more card types among cards in your graveyard$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    return { kind: "count", count: { kind: "graveyardTypes" }, min: numberOf(m[1]!)! };
  }
  // Seuil : « there are seven or more cards in your graveyard », « there is a land card in your graveyard », « there are no cards in your graveyard ».
  if ((m = /^there (?:are|is) (no|an?|\w+ or more) (.+? in your graveyards?)$/i.exec(t))) {
    const what = m[2]!.replace(/ in your graveyards?$/, "");
    const count = parseCount(`${pluralize(what)} in your graveyard`);
    const q = m[1]!.toLowerCase();
    if (!count) return null;
    if (q === "no") return { kind: "count", count, max: 0 };
    if (/^an?$/.test(q)) return { kind: "count", count, min: 1 };
    const n = numberOf(q.split(" ")[0]!);
    return n === undefined ? null : { kind: "count", count, min: n };
  }
  // Windwright Mage, Aang : « an artifact card is in your graveyard », « there's a Lesson card in your graveyard ».
  if ((m = /^(?:there(?:'s| is) (?:an?) (.+?) card|an? (.+?) card is) in your graveyard$/i.exec(t))) {
    const count = parseCount(`${pluralize(`${m[1] ?? m[2]!} card`)} in your graveyard`);
    return count ? { kind: "count", count, min: 1 } : null;
  }
  // Ephara : « you control at least three other enchantments ».
  if ((m = /^you control at least (\w+) other (.+)$/i.exec(t)) && numberOf(m[1]!) !== undefined) {
    const filter = parsePermanentSubject(`other ${pluralize(m[2]!)} you control`);
    return filter ? { kind: "count", count: { kind: "permanents", filter }, min: numberOf(m[1]!)! } : null;
  }
  // « you control three or more artifacts », « you control a Swamp », « you control another artifact », « you control no untapped lands ».
  if ((m = /^you control (no|an?|another|\w+ or more) (.+)$/i.exec(t))) {
    const q = m[1]!.toLowerCase();
    const phrase = `${q === "another" ? "another " : ""}${m[2]!}`;
    const filter = parsePermanentSubject(`${pluralize(phrase.replace(/\b(white|blue|black|red|green) or (?=(?:white|blue|black|red|green)\b)/gi, "$1 "))} you control`);
    if (!filter) return null;
    const count: CountSpec = { kind: "permanents", filter };
    if (q === "no") return { kind: "count", count, max: 0 };
    if (q === "a" || q === "an" || q === "another") return { kind: "count", count, min: 1 };
    const n = numberOf(q.split(" ")[0]!);
    return n === undefined ? null : { kind: "count", count, min: n };
  }
  // « an opponent controls an Island », « no opponent controls a creature », « any player controls a black permanent ».
  if ((m = /^(an opponent|no opponent|any player) controls (an?|\w+ or more) (.+)$/i.exec(t))) {
    const phrase = pluralize(m[3]!.replace(/\b(white|blue|black|red|green) or (?=(?:white|blue|black|red|green)\b)/gi, "$1 "));
    const filter = /^any player/i.test(m[1]!) ? parsePermanentSubject(`${phrase} on the battlefield`) : parsePermanentSubject(`${phrase} an opponent controls`);
    if (!filter) return null;
    const count: CountSpec = { kind: "permanents", filter };
    if (/^no/i.test(m[1]!)) return { kind: "count", count, max: 0 };
    const q = m[2]!.toLowerCase();
    const n = /^an?$/.test(q) ? 1 : numberOf(q.split(" ")[0]!);
    return n === undefined ? null : { kind: "count", count, min: n };
  }
  // Hagra Mauling : « an opponent controls no basic lands ».
  if ((m = /^an opponent controls no (.+)$/i.exec(t))) {
    const filter = parsePermanentSubject(`${pluralize(m[1]!)} you control`);
    if (filter) return { kind: "opponentControlsNo", filter };
  }
  // Verge Rangers : « an opponent controls more lands than you ».
  if ((m = /^an opponent controls more (.+) than you$/i.exec(t))) {
    const filter = parsePermanentSubject(`${m[1]!} you control`);
    if (filter) return { kind: "opponentControlsMore", filter };
  }
  // Athreos, Shroud-Veiled : « your devotion to white and black is less than seven » (un décompte comparé à un nombre).
  if ((m = /^(your devotion to .+|your life total) is (less than|greater than) (\w+)$/i.exec(t)) && numberOf(m[3]!) !== undefined) {
    const count = parseCount(m[1]!);
    const n = numberOf(m[3]!)!;
    if (count) return /^less/i.test(m[2]!) ? { kind: "count", count, max: n - 1 } : { kind: "count", count, min: n + 1 };
  }
  if ((m = /^(\w+) or more players have lost the game$/i.exec(t)) && numberOf(m[1]!) !== undefined) return { kind: "count", count: { kind: "playersLost" }, min: numberOf(m[1]!)! };
  // Anya, Merciless Angel : « an opponent's life total is less than half their starting life total ».
  if ((m = /^(your|an opponent's) life total is less than half (?:your|their) starting life total$/i.exec(t))) {
    return { kind: "player", whose: /^your$/i.test(m[1]!) ? "you" : "opponent", stat: "belowHalfStartingLife", min: 1 };
  }
  // Points de vie et cartes : « you have 30 or more life », « an opponent has 10 or less life », « you have no cards in hand ».
  if ((m = /^(you|an opponent) (?:have|has) (\w+)(?: or (more|less|fewer))? (life|cards? in (?:(?:your|their) )?hand|cards? in (?:your|their) graveyard)$/i.exec(t))) {
    const n = m[2]!.toLowerCase() === "no" ? 0 : numberOf(m[2]!);
    if (n === undefined) return null;
    const stat = /life/i.test(m[4]!) ? "life" : /hand/i.test(m[4]!) ? "hand" : "graveyard";
    const whose = /^you$/i.test(m[1]!) ? "you" : "opponent";
    if (m[2]!.toLowerCase() === "no") return { kind: "player", whose, stat, max: 0 };
    return m[3] && /^(less|fewer)$/i.test(m[3]) ? { kind: "player", whose, stat, max: n } : { kind: "player", whose, stat, min: n };
  }
  return null;
}

/** Le porteur de l'Anneau de son contrôleur (701.54c : il cesse de l'être s'il change de contrôleur). */
export function isRingBearer(g: GameState, card: CardInstance): boolean {
  return card.zone === "battlefield" && g.players[card.controllerId]?.ring?.bearer === card.instanceId;
}

/** Points de vie de départ d'un joueur (103.4 ; l'archenemy a les siens). */
export function startingLifeOf(g: GameState, id: PlayerId): number {
  return id === g.archenemyId ? g.settings.archenemyLife : g.settings.startingLife;
}
function thisTurn(g: GameState, rec: { turn: number; count: number } | undefined): number {
  return rec?.turn === g.turn.number ? rec.count : 0;
}
/** « life total is less than half their starting life total » (Anya). */
function belowHalfStartingLife(g: GameState, id: PlayerId): boolean {
  return g.players[id]!.life * 2 < startingLifeOf(g, id);
}

/** La condition est-elle remplie pour cette source (613 : évaluée à chaque calcul des couches) ? */
export function staticConditionHolds(g: GameState, cond: StaticCondition, source: CardInstance, castTargets?: { kind: "card" | "player"; id: string }[]): boolean {
  const within = (n: number) => (cond.kind === "self" || cond.kind === "designation" || cond.kind === "creatureDied" || cond.kind === "coven" || cond.kind === "castOther" || cond.kind === "targets" || cond.kind === "opponentControlsMore" || cond.kind === "opponentControlsNo" || cond.kind === "all" || cond.kind === "compare" ? true : (cond.min === undefined || n >= cond.min) && (cond.max === undefined || n <= cond.max));
  switch (cond.kind) {
    case "all":
      return cond.conds.every((c) => staticConditionHolds(g, c, source, castTargets));
    case "compare":
      return countValue(g, cond.a, source) > countValue(g, cond.b, source);
    case "count": {
      const n = countValue(g, cond.count, source);
      if (cond.prime && !isPrime(n)) return false;
      return within(n);
    }
    case "player": {
      const value = (id: PlayerId) => {
        const p = g.players[id]!;
        if (cond.stat === "castThisTurn") return p.spellsCast?.turn === g.turn.number ? p.spellsCast.count : 0;
        if (cond.stat === "drawnThisTurn") return p.drawsThisTurn?.turn === g.turn.number ? p.drawsThisTurn.count : 0;
        if (cond.stat === "speed") return p.speed ?? 0;
        if (cond.stat === "attackedThisTurn") return p.attackedTurn === g.turn.number ? 1 : 0;
        if (cond.stat === "attackersThisTurn") return p.attackedPlayersTurn?.turn === g.turn.number ? (p.attackedPlayersTurn.creatures ?? 0) : 0;
        if (cond.stat === "belowHalfStartingLife") return belowHalfStartingLife(g, id) ? 1 : 0;
        if (cond.stat === "lifeGainedThisTurn") return p.lifeGainedThisTurn?.turn === g.turn.number ? p.lifeGainedThisTurn.amount : 0;
        if (cond.stat === "energySpentThisTurn") return p.energySpent?.turn === g.turn.number ? p.energySpent.amount : 0;
        if (cond.stat === "damageTakenThisTurn") return p.damageTakenThisTurn?.turn === g.turn.number ? p.damageTakenThisTurn.total : 0;
        if (cond.stat === "creaturesEnteredThisTurn") return p.creaturesEnteredThisTurn?.turn === g.turn.number ? p.creaturesEnteredThisTurn.count : 0;
        if (cond.stat === "landsEnteredThisTurn") return p.landsEnteredThisTurn?.turn === g.turn.number ? p.landsEnteredThisTurn.count : 0;
        if (cond.stat === "loyaltyActivatedThisTurn") return p.loyaltyActivated?.turn === g.turn.number ? p.loyaltyActivated.count : 0;
        return cond.stat === "life" ? p.life : cond.stat === "hand" ? p.zones.hand.length : p.zones.graveyard.length;
      };
      if (cond.whose === "you") return within(value(source.controllerId));
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && within(value(id)));
    }
    case "creatureDied":
      return g.creatureDiedTurn === g.turn.number;
    case "coven": {
      // Coven : trois créatures ou plus aux forces toutes différentes (trois valeurs distinctes suffisent).
      const powers = new Set(g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c)).map((c) => creatureStats(g, c).power));
      return powers.size >= 3;
    }
    case "castOther": {
      const history = g.players[source.controllerId]?.castHistory;
      return history?.turn === g.turn.number && history.spells.some((r) => !cond.color || r.colors.includes(cond.color));
    }
    case "targets":
      return !!castTargets?.some((t) => t.kind === "card" && !!g.cards[t.id] && matchesPermanent(g, g.cards[t.id]!, cond.filter, source.controllerId));
    case "selfCounters":
      return within(source.counters[cond.counter] ?? 0);
    case "opponentControlsMore": {
      const count = (id: PlayerId) => countValue(g, { kind: "permanents", filter: cond.filter }, { ...source, controllerId: id } as CardInstance);
      const mine = count(source.controllerId);
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && count(id) > mine);
    }
    case "opponentControlsNo": {
      const count = (id: PlayerId) => countValue(g, { kind: "permanents", filter: cond.filter }, { ...source, controllerId: id } as CardInstance);
      return g.turnOrder.some((id) => id !== source.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, source.controllerId) && count(id) === 0);
    }
    case "designation":
      if (cond.which === "completedDungeon") return (g.players[source.controllerId]?.completedDungeons?.length ?? 0) > 0;
      if (cond.which === "initiative") return g.initiative === source.controllerId;
      if (cond.which === "opponentMonarch") return !!g.monarch && g.monarch !== source.controllerId;
      return cond.which === "citysBlessing" ? !!g.players[source.controllerId]?.citysBlessing : g.monarch === source.controllerId;
    case "self": {
      const attached = (type: RegExp) => Object.values(g.cards).some((c) => c.zone === "battlefield" && c.attachedTo === source.instanceId && type.test(g.cardData[c.cardId]?.typeLine ?? ""));
      switch (cond.state) {
        case "ringBearer":
          return isRingBearer(g, source);
        case "impendingPaid":
          return !!source.impending;
        case "attacking":
          return !!g.combat?.attackers[source.instanceId];
        case "attackingAlone":
          return !!g.combat?.attackers[source.instanceId] && Object.keys(g.combat.attackers).length === 1;
        case "tapped":
          return !!source.tapped;
        case "untapped":
          return !source.tapped;
        case "enteredThisTurn":
          return source.enteredTurn === g.turn.number;
        case "yourTurn":
          return g.turn.activePlayerId === source.controllerId;
        case "opponentTurn":
          return g.turn.activePlayerId !== source.controllerId && !areTeammates(g, g.turn.activePlayerId, source.controllerId);
        case "notInCombat":
          return !g.combat?.attackers[source.instanceId] && !Object.keys(g.combat?.blockers ?? {}).includes(source.instanceId);
        case "enchanted":
          return attached(/\bAura\b/);
        case "equipped":
          return attached(/\bEquipment\b/);
      }
    }
  }
}

/** Les mots-clés (minuscules) que les effets (couche 6) donnent à ce permanent : seigneurs, Auras, Équipements, sorts, marqueurs. */
export function grantedTo(g: GameState, card: CardInstance): { keywords: string[] } {
  return { keywords: card.zone === "battlefield" ? characteristicsBeforePT(g, card).keywords : [] };
}

/** Les obligations de blocage (509.1c) qui pèsent sur cette créature : imprimées (statique) ou données (aura, équipement, effet). */
export function combatDuties(g: GameState, card: CardInstance): Set<string> {
  const out = new Set<string>();
  for (const s of staticsOf(g, card)) if (s.kind === "combatDuty") out.add(s.duty);
  // Grand Melee, Angler Turtle : « All creatures attack each combat if able. » : donné par un autre permanent.
  if (card.zone === "battlefield") {
    for (const p of battlefield(g)) {
      for (const s of staticsOf(g, p)) if (s.kind === "groupDuty" && matchesFilter(g, card, s.filter, p)) out.add(s.duty);
    }
  }
  // Khârn : « ~ attacks or blocks each combat if able » : les deux obligations (lues ensemble par parsePermanentAbilities).
  for (const s of staticsOf(g, card)) {
    if (s.kind !== "attacksOrBlocks") continue;
    out.add(ATTACKS_EACH_COMBAT);
    out.add(BLOCKS_EACH_COMBAT);
  }
  for (const k of grantedTo(g, card).keywords) if (k === ALL_MUST_BLOCK || k === MUST_BE_BLOCKED || k === BLOCKS_EACH_COMBAT || k === ATTACKS_EACH_COMBAT || mustBeBlockedBySubtype(k)) out.add(k);
  return out;
}

/**
 * Le coût d'équipage d'un Véhicule : le plus bas entre son « Crew N » imprimé et ceux que lui donnent
 * les autres permanents (Kotori : « Vehicles you control have crew 2 »).
 */
export function crewCost(g: GameState, card: CardInstance, printed: number): number {
  let best = printed;
  for (const other of battlefield(g)) {
    for (const s of staticsOf(g, other)) {
      if (s.kind === "grantCrew" && matchesFilter(g, card, s.filter, other)) best = Math.min(best, s.crew);
    }
  }
  return best;
}

/** Tezzeret : de combien baisse le mana de la capacité de ce permanent (la première de son type que son contrôleur active ce tour). */
export function abilityCostReduction(g: GameState, playerId: PlayerId, typeLine: string): number {
  const player = g.players[playerId];
  if (!player) return 0;
  const done = player.activatedTypes?.turn === g.turn.number ? player.activatedTypes.types : [];
  let total = 0;
  for (const id of player.zones.battlefield) {
    for (const s of staticsOf(g, g.cards[id]!)) {
      if (s.kind !== "abilityCostReduction") continue;
      if (!new RegExp(`\\b${s.type}\\b`, "i").test(typeLine) || done.includes(s.type)) continue;
      total += s.amount;
    }
  }
  return total;
}

/** Ce qu'une créature ajoute à sa force quand elle pilote (jeton Pilote : « as though its power were 2 greater »). */
export function crewPower(g: GameState, card: CardInstance, power: number): number {
  const bonus = staticsOf(g, card).reduce((n, s) => (s.kind === "crewBonus" ? n + s.amount : n), 0);
  return Math.max(0, power) + bonus;
}

/** Mots-clés que les permanents du joueur lui donnent (Shalai : défense talismanique). */
export function playerKeywords(g: GameState, playerId: PlayerId): string[] {
  const out: string[] = [];
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "anthem" && s.player) out.push(...s.player);
  }
  return out;
}

/** Un permanent de ce joueur a-t-il cet effet ? */
function controls(g: GameState, playerId: PlayerId, kind: StaticAbility["kind"]): boolean {
  return g.players[playerId]!.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, kind).length > 0);
}

/** Un sort sur la pile ne peut pas être contré : son propre texte, un permanent de son contrôleur (Benevolent Geist) ou un effet du tour (Veil of Summer). */
export function cantBeCountered(g: GameState, spell: CardInstance): boolean {
  const data = g.cardData[spell.cardId];
  // Seulement « This spell can't be countered » (Toski, Carnage Tyrant), pas un permanent qui protège d'autres sorts (Rhythm of the Wild).
  const name = data?.faces?.[spell.faceIndex]?.name ?? data?.name ?? "";
  if (/(?:^|\. )(?:this spell|~) can't be countered/im.test(selfToTilde(data?.faces?.[spell.faceIndex]?.oracleText ?? data?.oracleText ?? "", name))) return true;
  const owner = g.players[spell.controllerId];
  if (owner?.uncounterableTurn === g.turn.number) return true;
  const creature = /\bCreature\b/.test(data?.faces?.[spell.faceIndex]?.typeLine ?? data?.typeLine ?? "");
  for (const id of owner?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) {
      if (s.kind !== "uncounterable" || (s.noncreature && creature) || (s.creature && !creature)) continue;
      if (s.color && !(data?.colors ?? []).includes(s.color)) continue;
      return true;
    }
  }
  return false;
}

/**
 * La règle des légendes s'applique-t-elle à ce permanent ? Non si son
 * contrôleur a Sakashima (tous ses permanents) ou Cadric (ses jetons).
 */
export function legendRuleApplies(g: GameState, card: CardInstance): boolean {
  for (const id of g.players[card.controllerId]!.zones.battlefield) {
    for (const s of staticsOf(g, g.cards[id]!)) {
      if (s.kind === "noLegendRule" && (!s.tokensOnly || card.isToken) && (!s.creaturesOnly || isCreature(g, card))) return false;
    }
  }
  return true;
}

/** « You may have ~ enter as a copy of… » de la carte (Clone, Sakashima), ou rien. */
export function enterAsCopyOf(data: CardData | undefined, faceIndex = 0): Extract<StaticAbility, { kind: "enterAsCopy" }> | undefined {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "enterAsCopy");
  return s && s.kind === "enterAsCopy" ? s : undefined;
}

/** Le joueur n'a pas de taille maximale de main. */
export function hasNoMaxHandSize(g: GameState, playerId: PlayerId): boolean {
  const p = g.players[playerId]!;
  return !!p.noMaxHandSizeGame || !!p.untilNextTurn?.noMaxHandSize || controls(g, playerId, "noMaxHandSize") || g.turnOrder.some((id) => !g.players[id]!.hasConceded && controls(g, id, "noMaxHandSizeAll"));
}

/**
 * Taille maximale de main du joueur (402.2) : sept, ou la valeur fixée par un effet (« Your maximum hand size is two », le plus petit si plusieurs :
 * approximation, la règle prend le plus récent), puis les augmentations et réductions. Jamais négative.
 */
export function maxHandSizeOf(g: GameState, playerId: PlayerId): number {
  // 613.11 : effets qui modifient une règle du jeu, appliqués dans l'ordre des horodatages (613.7) : une taille fixée
  // remplace ce qui précède, une augmentation ou une diminution s'ajoute à la valeur du moment.
  const effects: { timestamp: number; set?: number; delta?: number }[] = [];
  for (const controllerId of g.turnOrder) {
    if (g.players[controllerId]!.hasConceded) continue;
    for (const id of g.players[controllerId]!.zones.battlefield) {
      const card = g.cards[id]!;
      for (const s of staticsOf(g, card)) {
        if (s.kind !== "maxHandSize" || (s.who === "you" ? controllerId !== playerId : controllerId === playerId)) continue;
        effects.push({ timestamp: card.timestamp ?? 0, ...(s.set !== undefined ? { set: s.set } : {}), ...(s.delta !== undefined ? { delta: s.delta } : {}) });
      }
    }
  }
  let size = MAX_HAND_SIZE;
  for (const e of effects.sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.set !== undefined) size = e.set;
    if (e.delta !== undefined) size += e.delta;
  }
  return Math.max(0, size);
}

/** Le permanent arrive-t-il engagé (« This land enters tapped ») ? Sans `g`, toute condition compte comme non remplie. */
/** Les marqueurs avec lesquels le permanent arrive (« enters with X +1/+1 counters on it »). */
export function entersWithCounters(data: CardData | undefined, faceIndex: number): { counter: string; count: number | "X" | "kicks"; per?: CountSpec; kickedWith?: string; keywords?: string[]; abilities?: string[]; each?: number; condition?: "kicked" | "revolt" | "bloodthirst" | "escaped" | "chosen" | "riot" | "castFromHand" }[] {
  return staticsOfData(data, faceIndex).flatMap((s) => (s.kind === "entersWithCounters" ? [{ counter: s.counter, count: s.count, ...(s.per ? { per: s.per } : {}), ...(s.condition ? { condition: s.condition } : {}), ...(s.kickedWith ? { kickedWith: s.kickedWith } : {}), ...(s.keywords ? { keywords: s.keywords } : {}), ...(s.abilities ? { abilities: s.abilities } : {}), ...(s.each ? { each: s.each } : {}) }] : []));
}

/** Le coût pour retourner une créature face visible (702.37) : mana, points de vie, défausse ou révélation d'une carte de la main. */
export interface MorphCost {
  /** Texte du coût, tel qu'imprimé (« {4}{G} », « Pay 5 life »). */
  cost: string;
  /** Mégamorphe : un marqueur +1/+1 en plus (702.37b). */
  mega: boolean;
  /** Déguisement (702.168) : comme le morph, et la créature face cachée a la garde {2}. */
  disguise?: boolean;
  mana: string;
  life: number;
  /** « Discard a card » : une carte de la main à défausser. */
  discard: boolean;
  /** « Reveal a green card in your hand » : la couleur de la carte à révéler (W, U, B, R, G). */
  reveal?: string;
}

/** « Morph {3}{U} », « Megamorph {4}{G} », « Morph—Pay 5 life », « Disguise {1}{U} » : le coût, ou `null` si non lu. */
export function morphInfo(data: CardData | undefined, faceIndex = 0): MorphCost | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^(Mega)?(morph|disguise)\s*(?:[—–-]\s*)?(.+?)\s*(?:\(|$)/im.exec(text);
  if (!m) return null;
  const out: MorphCost = { cost: m[3]!, mega: !!m[1], mana: "", life: 0, discard: false, ...(/^disguise$/i.test(m[2]!) ? { disguise: true } : {}) };
  if (out.mega && out.disguise) return null;
  const colors: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  for (const part of m[3]!.split(/,\s*/)) {
    const p = part.trim();
    let x: RegExpExecArray | null;
    if (/^(?:\{[^}]+\})+$/.test(p)) out.mana += p;
    else if ((x = /^pay (\d+) life$/i.exec(p))) out.life += parseInt(x[1]!, 10);
    else if (/^discard (?:a|one) card$/i.test(p) && !out.discard) out.discard = true;
    else if ((x = /^reveal an? (white|blue|black|red|green) card in your hand$/i.exec(p)) && !out.reveal) out.reveal = colors[x[1]!.toLowerCase()];
    else return null;
  }
  // Un seul choix de carte de la main par coût.
  if (out.discard && out.reveal) return null;
  return out;
}

/**
 * Le coût pour retourner face visible une créature face cachée : son coût de morph ou de déguisement, sinon, manifestée ou masquée
 * (701.40a, 701.58a), le coût de mana d'une carte de créature.
 */
export function faceUpCost(data: CardData | undefined, card: { faceIndex?: number; manifested?: "manifest" | "cloak" }): MorphCost | null {
  const morph = morphInfo(data, card.faceIndex ?? 0);
  if (morph) return morph;
  if (!card.manifested || !/\bCreature\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) return null;
  const mana = data?.faces?.[0]?.manaCost ?? data?.manaCost ?? "";
  return { cost: mana || "{0}", mega: false, mana, life: 0, discard: false };
}

/** « Suspend 2—{G} » : le nombre de marqueurs de temps et le coût de suspension, ou `null`. */
export function suspendInfo(data: CardData | undefined, faceIndex = 0): { count: number; cost: string } | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Suspend (\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/m.exec(text);
  return m ? { count: parseInt(m[1]!, 10), cost: m[2]! } : null;
}

/** La carte a la suspension : imprimée, ou gagnée par un effet (« If it doesn't have suspend, it gains suspend », The Tenth Doctor). */
export function hasSuspend(g: GameState, card: CardInstance): boolean {
  return !!card.gainsSuspend || !!suspendInfo(g.cardData[card.cardId], card.faceIndex);
}

/** 702.62b : une carte « suspendue » est en exil, a la suspension et au moins un marqueur de temps. */
export function isSuspended(g: GameState, card: CardInstance): boolean {
  return card.zone === "exile" && hasSuspend(g, card) && (card.counters["time"] ?? 0) > 0;
}

/** Le coût de kicker en mana (« Kicker {3} »), ou `null`. Voir `kickerInfo` pour le multikicker et les coûts autres que du mana. */
export function kickerCost(data: CardData | undefined, faceIndex = 0): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Kicker ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text)?.[1] ?? null;
}

/**
 * Le kicker d'une carte (702.33) : un coût en mana (« Kicker {2} »), répétable (« Multikicker {B} », 702.33c), ou un coût
 * autre que du mana (« Kicker—Sacrifice a creature », « Kicker—Tap an untapped Vampire you control »).
 */
export interface KickerInfo {
  /** Coût en mana à payer chaque fois. */
  mana?: string;
  /** Multikicker : le coût peut être payé autant de fois que le joueur le veut. */
  multi?: boolean;
  /** « Kicker—Sacrifice a creature » : le filtre (texte) du permanent à sacrifier. */
  sacrifice?: string;
  /** « Kicker—Tap an untapped Vampire you control » : le filtre (texte) du permanent à engager. */
  tap?: string;
  /** Rachat (702.27a) : coût supplémentaire facultatif ; payé, le sort revient dans la main de son propriétaire en se résolvant. */
  buyback?: boolean;
  /** Réplique (702.56a) : payée autant de fois que voulu ; une copie du sort par paiement. */
  replicate?: boolean;
  /** Plusieurs kickers distincts (702.33b, « Kicker {1}{U} and/or {B} ») : chaque coût se paie au plus une fois, l'un, l'autre ou les deux. */
  options?: string[];
  /** Escouade (702.157a) : coût supplémentaire payé autant de fois que voulu ; en arrivant, un jeton copie par paiement. */
  squad?: boolean;
  /** Thrill-Kill Disciple (« Squad—{1}, Discard a card. ») : cartes de la main défaussées par paiement. */
  discard?: number;
  /** Ruthless Radrat (« Squad—Exile four cards from your graveyard. ») : cartes de son cimetière exilées par paiement. */
  exileGraveyard?: number;
}

/**
 * Mots-clés qu'un permanent de `playerId` donne au sort qu'il lance (Ashad : « The first nonlegendary artifact spell you cast each turn
 * has casualty 2 » ; Rassilon : « Each noncreature spell you cast from exile has conspire ») : « Casualty 2 », « Conspire ».
 * `earlier` : les sorts déjà lancés ce tour par ce joueur (avant celui-ci).
 */
export function grantedSpellKeywords(g: GameState, playerId: PlayerId, typeLine: string, fromZone: string, earlier: { typeLine: string }[]): string[] {
  const out: string[] = [];
  const fits = (st: Extract<StaticAbility, { kind: "grantSpellKeyword" }>, t: string) => {
    const has = (type: string) => new RegExp(`\\b${type}\\b`, "i").test(t);
    return (st.types.length === 0 || st.types.some(has)) && !st.notTypes.some(has) && !(st.nonlegendary && /\bLegendary\b/.test(t)) && (!st.historic || /\b(?:Artifact|Legendary|Saga)\b/.test(t)) && (!st.subtype || new RegExp(`—.*\\b${st.subtype}\\b`).test(t));
  };
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind !== "grantSpellKeyword" || !fits(st, typeLine)) continue;
      if (st.fromExile && fromZone !== "exile") continue;
      if (st.firstEachTurn && earlier.some((e) => fits(st, e.typeLine))) continue;
      if (!out.includes(st.keyword)) out.push(st.keyword);
    }
  }
  return out;
}

/** Lecture anticipée (702.155) : imprimée sur la Saga, ou donnée par Barbara Wright (« Sagas you control have read ahead »). */
export function hasReadAhead(g: GameState, playerId: PlayerId, oracleText: string): boolean {
  if (/\bRead ahead\b/i.test(oracleText)) return true;
  return (g.players[playerId]?.zones.battlefield ?? []).some((id) => staticsOf(g, g.cards[id]!).some((st) => st.kind === "sagasReadAhead"));
}

/** Jo Grant : capacités données à une carte de la main de son propriétaire par ses permanents (« Each historic card in your hand has cycling {2}{W} »). */
export function handGrantedAbilities(g: GameState, card: CardInstance): string[] {
  if (card.zone !== "hand") return [];
  const data = g.cardData[card.cardId];
  const typeLine = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  const out: string[] = [];
  for (const id of g.players[card.ownerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind !== "handGrant") continue;
      if (st.historic && !/\b(?:Artifact|Legendary|Saga)\b/.test(typeLine)) continue;
      if (st.types && !st.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) continue;
      if (!out.includes(st.text)) out.push(st.text);
    }
  }
  return out;
}

/** « You may exert this creature as it attacks » (701.43d) : la créature peut être épuisée en attaquant (choix à la déclaration). */
export function mayExert(data: CardData | undefined, faceIndex = 0): boolean {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^You may exert [^.]+? as (?:it|he|she) attacks\b/m.test(text);
}

/** Enrôlement (702.154a) : « Enlist » imprimé sur la créature. */
export function hasEnlist(data: CardData | undefined, faceIndex = 0): boolean {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Enlist\b/m.test(text);
}

/** Victime (casualty N, 702.153a) : la force minimale de la créature à sacrifier, ou `null`. */
export function casualtyPower(data: CardData | undefined, faceIndex = 0): number | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Casualty (\d+|X)\b/m.exec(text);
  return m ? (m[1] === "X" ? 0 : parseInt(m[1]!, 10)) : null;
}

/** « flying », « first strike », « trample », « "Pay 3 life: Regenerate this creature." » : ce qu'un permanent a en arrivant (Volvers), ou `null`. */
function enteringWith(text: string): { keywords?: string[]; abilities?: string[] } | null {
  const quoted = /^"(.+)"$/.exec(text.trim());
  if (quoted) return { abilities: [quoted[1]!.replace(/~/g, "this creature")] };
  const kw = text.trim().toLowerCase();
  return /^(?:flying|first strike|trample|haste|vigilance|lifelink|deathtouch|reach|menace)$/.test(kw) ? { keywords: [kw] } : null;
}

/**
 * La condition de kicker d'une capacité ou d'un effet est-elle remplie (702.33d) ? « if it was kicked », « … with its {W} kicker »
 * (702.33b : ce coût-là a été payé), « … twice » (au moins deux paiements).
 */
export function kickConditionHolds(card: Pick<CardInstance, "kicked" | "kickCount" | "kickedWith"> | undefined, c: { ifKicked?: boolean; ifKickedWith?: string; ifKickedTimes?: number }): boolean {
  if (!c.ifKicked && !c.ifKickedWith) return true;
  if (!card?.kicked) return false;
  if (c.ifKickedWith && !(card.kickedWith ?? []).some((k) => k.toUpperCase() === c.ifKickedWith!.toUpperCase())) return false;
  if (c.ifKickedTimes && (card.kickCount ?? 1) < c.ifKickedTimes) return false;
  return true;
}

export function kickerInfo(data: CardData | undefined, faceIndex = 0): KickerInfo | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  let m: RegExpExecArray | null;
  if ((m = /^Multikicker ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, multi: true };
  if ((m = /^Kicker ((?:\{[^}]+\})+) and\/or ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { options: [m[1]!, m[2]!] };
  if ((m = /^Kicker ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]! };
  if ((m = /^Kicker\s*[—–-]\s*Sacrifice (?:a|an) ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { sacrifice: m[1]! };
  if ((m = /^Kicker\s*[—–-]\s*Tap an untapped ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { tap: m[1]! };
  if ((m = /^Buyback ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, buyback: true };
  if ((m = /^Replicate ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, multi: true, replicate: true };
  const squad = squadCost(text);
  if (squad) return squad;
  // Exterminate! : « Replicate—Tap an untapped Dalek you control » (un permanent différent par paiement).
  if ((m = /^Replicate\s*[—–-]\s*Tap an untapped ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { tap: m[1]!, multi: true, replicate: true };
  return null;
}

/**
 * Escouade (702.157a) : « Squad {2} », « Squad—{1}, Discard a card. », « Squad—Exile four cards from your graveyard. » :
 * le coût d'un paiement (mana, cartes à défausser, cartes du cimetière à exiler), ou `null` si la ligne n'est pas lue.
 */
export function squadCost(text: string): KickerInfo | null {
  const m = /^Squad(?: ((?:\{[^}]+\})+)|\s*[—–-]\s*([^\n(]+?))\.?(?:\s*\(|$)/m.exec(text);
  if (!m) return null;
  if (m[1]) return { mana: m[1], multi: true, squad: true };
  const info: KickerInfo = { multi: true, squad: true };
  for (const part of m[2]!.split(/,\s*/)) {
    let p: RegExpExecArray | null;
    if (/^(?:\{[^}]+\})+$/.test(part)) info.mana = (info.mana ?? "") + part;
    else if ((p = /^discard (a|an|one|two|three|\d+) cards?$/i.exec(part))) info.discard = wordCount(p[1]!);
    else if ((p = /^exile (a|an|one|two|three|four|five|six|\d+) cards? from your graveyard$/i.exec(part))) info.exileGraveyard = wordCount(p[1]!);
    else return null;
  }
  return info;
}

function wordCount(w: string): number {
  const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  return words[w.toLowerCase()] ?? parseInt(w, 10);
}

/** « Flashback {2}{R} » (702.34) : le coût pour lancer la carte depuis le cimetière, ou `null`. */
export function flashbackCost(data: CardData | undefined, faceIndex = 0): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Flashback ((?:\{[^}]+\})+)/m.exec(text)?.[1] ?? null;
}

/** « Disturb {2}{U} » (702.146) : le coût pour lancer la face arrière depuis le cimetière, ou `null`. */
export function disturbCost(data: CardData | undefined): string | null {
  const text = data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "";
  return data?.faces && data.faces.length > 1 ? (/^Disturb ((?:\{[^}]+\})+)/m.exec(text)?.[1] ?? null) : null;
}

/** Underworld Breach : « Each nonland card in your graveyard has escape. The escape cost is … plus exile three other cards » : le nombre de cartes à exiler, ou `null`. */
/** Échappée imprimée (702.138) : « Escape—{R}{R}, Exile eight other cards from your graveyard. » */
export function escapeCost(data: CardData | undefined, faceIndex = 0): { mana: string; n: number } | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Escape\s*[—–-]\s*((?:\{[^}]+\})+), [Ee]xile (\w+) other cards from your graveyard\.?(?: *\(.*\))?$/m.exec(text);
  const n = m ? (NUMBER_WORDS[m[2]!.toLowerCase()] ?? parseInt(m[2]!, 10)) : NaN;
  return m && n > 0 ? { mana: m[1]!, n } : null;
}

export function escapeGranted(g: GameState, playerId: PlayerId, typeLine: string): number | null {
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const c = g.cards[id]!;
    for (const st of staticsOf(g, c)) {
      if (st.kind !== "grantEscape") continue;
      const ok =
        st.type === "nonland" ? !/\bLand\b/.test(typeLine)
        : st.type === "permanent" ? /\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Battle)\b/.test(typeLine)
        : st.type === "instant and sorcery" ? /\b(?:Instant|Sorcery)\b/.test(typeLine)
        : new RegExp(`\\b${st.type}\\b`, "i").test(typeLine);
      if (ok) return st.count;
    }
  }
  return null;
}

export function entersInstead(data: CardData | undefined, faceIndex: number): Extract<StaticAbility, { kind: "entersInstead" }> | undefined {
  return staticsOfData(data, faceIndex).find((s): s is Extract<StaticAbility, { kind: "entersInstead" }> => s.kind === "entersInstead");
}

export function entersTapped(data: CardData | undefined, faceIndex: number): boolean {
  return staticsOfData(data, faceIndex).some((s) => s.kind === "entersTapped" || (s.kind === "entersWithCounters" && s.tapped) || (s.kind === "doesntUntap" && s.entersTapped));
}

/** « doesn't untap during your untap step » : le permanent lui-même, ou une aura / un équipement attaché à lui. */
/** Les permanents que ce joueur dégage pendant l'étape de dégagement des autres (Drumbellower). */
export function untapDuringOthers(g: GameState, playerId: PlayerId): CardInstance[] {
  const out = new Set<CardInstance>();
  for (const id of g.players[playerId]!.zones.battlefield) {
    const src = g.cards[id]!;
    for (const st of staticsOf(g, src)) {
      if (st.kind !== "untapEachOtherTurn") continue;
      for (const cid of g.players[playerId]!.zones.battlefield) {
        const c = g.cards[cid]!;
        if (c.tapped && matchesFilter(g, c, st.filter, src)) out.add(c);
      }
    }
  }
  return [...out];
}

export function doesntUntap(g: GameState, card: CardInstance): boolean {
  if (staticsOf(g, card).some((s) => s.kind === "doesntUntap" && !s.attached && (!s.when || staticConditionHolds(g, s.when, card)))) return true;
  return battlefield(g).some(
    (other) =>
      (other.attachedTo === card.instanceId && staticsOf(g, other).some((s) => s.kind === "doesntUntap" && s.attached)) ||
      staticsOf(g, other).some((s) => s.kind === "noUntapGroup" && matchesFilter(g, card, s.filter, other)),
  );
}

/** Un permanent qui arrive : un effet statique d'un autre permanent le fait-il arriver engagé (Spider-Woman) ? */
/** Marqueurs en plus donnés par les autres permanents à un permanent qui arrive (Oath of Gideon). */
export function extraEnterCounters(g: GameState, card: CardInstance): { counter: string; count: number }[] {
  const out: { counter: string; count: number }[] = [];
  for (const other of [...battlefield(g), ...emblems(g)]) {
    if (other.instanceId === card.instanceId) continue;
    for (const s of staticsOfOrEmblem(g, other)) if (s.kind === "othersEnterWithCounters" && matchesFilter(g, card, s.filter, other)) out.push({ counter: s.counter, count: s.count });
  }
  return out;
}

/** Displaced Dinosaurs : ce que devient un permanent qui arrive (« As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature »). */
export function enterAsByOthers(g: GameState, card: CardInstance): { power: number; toughness: number; subtypes: string[] }[] {
  const out: { power: number; toughness: number; subtypes: string[] }[] = [];
  for (const other of battlefield(g)) {
    if (other.instanceId === card.instanceId) continue;
    for (const s of staticsOf(g, other)) if (s.kind === "othersEnterAs" && matchesFilter(g, card, s.filter, other)) out.push({ power: s.power, toughness: s.toughness, subtypes: s.subtypes });
  }
  return out;
}

export function entersTappedByOthers(g: GameState, card: CardInstance): boolean {
  return battlefield(g).some((other) => other.instanceId !== card.instanceId && staticsOf(g, other).some((s) => s.kind === "othersEnterTapped" && s.filters.some((f) => matchesFilter(g, card, f, other))));
}

export type EntersTappedStatic = Extract<StaticAbility, { kind: "entersTapped" }>;

/** La condition « arrive engagé sauf si… » de la carte, ou undefined. */
export function entersTappedStatic(data: CardData | undefined, faceIndex: number): EntersTappedStatic | undefined {
  return staticsOfData(data, faceIndex).find((s): s is EntersTappedStatic => s.kind === "entersTapped");
}

/** Le choix proposé au joueur pour que le terrain arrive dégagé (révéler une carte, payer des PV), ou null. */
export function entersUntappedChoice(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number): { reveal?: string; life?: number; possible: boolean } | null {
  const s = entersTappedStatic(g.cardData[card.cardId], faceIndex);
  if (!s) return null;
  if (s.unlessReveal) {
    const subtype = s.unlessReveal;
    const possible = g.players[playerId]!.zones.hand.some((id) => id !== card.instanceId && typeLineHasCreatureType(handTypeLine(g, id), g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", subtype));
    return { reveal: subtype, possible };
  }
  if (s.unlessRevealLand) {
    const types = s.unlessRevealLand;
    const possible = g.players[playerId]!.zones.hand.some((id) => id !== card.instanceId && types.some((t) => new RegExp(`\\b${t}\\b`).test(handTypeLine(g, id))));
    return { reveal: types.join(" ou "), possible };
  }
  if (s.unlessLife) return { life: s.unlessLife, possible: g.players[playerId]!.life >= s.unlessLife };
  return null;
}

function handTypeLine(g: GameState, id: string): string {
  const data = g.cardData[g.cards[id]!.cardId];
  return [data?.typeLine ?? "", ...(data?.faces ?? []).map((f) => f.typeLine)].join(" // ");
}

/** Taxe à payer pour chaque créature qui attaque ce joueur (Ghostly Prison, Propaganda…) : générique et symboles en plus (`mana`). */
export function attackTaxFor(g: GameState, defenderId: PlayerId, planeswalker = false): { generic: number; mana: string } {
  let generic = 0;
  let mana = "";
  const mine = g.players[defenderId]!.zones.battlefield.map((id) => g.cards[id]!);
  for (const card of mine) {
    for (const s of staticsOf(g, card)) {
      if (s.kind !== "attackTax") continue;
      const scope = s.scope ?? "both";
      if (planeswalker ? scope === "player" : scope === "planeswalkers") continue;
      generic += s.amount === "enchantments" ? mine.filter((c) => !c.faceDown && /\bEnchantment\b/.test(typeLineOf(g, c))).length : s.amount;
      mana += s.mana ?? "";
    }
  }
  return { generic, mana };
}

/** Le montant total de la taxe par créature qui attaque ce joueur (0 : aucune taxe). */
export function attackTaxPerCreature(g: GameState, defenderId: PlayerId, planeswalker = false): number {
  const t = attackTaxFor(g, defenderId, planeswalker);
  return t.generic + (t.mana.match(/\{/g) ?? []).length;
}

function typeLineOf(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
}

/** Pourquoi ce joueur ne peut pas lancer ce sort (Steel Golem, Moderation…), ou `null`. */
export function castRestriction(g: GameState, playerId: PlayerId, typeLine: string, spellsThisTurn: number): string | null {
  const type = typeLine.toLowerCase();
  for (const id of g.players[playerId]!.zones.battlefield) {
    const card = g.cards[id]!;
    for (const s of staticsOf(g, card)) {
      const name = g.cardData[card.cardId]?.name ?? "?";
      if (s.kind === "cantCast" && s.types.some((t) => (t.startsWith("non") ? !type.includes(t.slice(3)) : new RegExp(`\\b${t}\\b`).test(type)))) {
        return `${name} t'empêche de lancer ce sort.`;
      }
      if (s.kind === "oneSpellPerTurn" && spellsThisTurn >= 1) return `${name} : un seul sort par tour.`;
    }
  }
  return null;
}

/** Nombre de terrains que ce joueur peut jouer ce tour (1 + Aesi, Azusa… + Explore). */
export function landPlaysAllowed(g: GameState, playerId: PlayerId): number {
  const player = g.players[playerId]!;
  let n = 1;
  for (const id of player.zones.battlefield) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "extraLandPlays" && !s.everyone) n += s.count;
  }
  // Rites of Flourishing : chaque joueur, quel que soit le contrôleur.
  for (const c of Object.values(g.cards)) {
    if (c.zone !== "battlefield") continue;
    for (const s of staticsOf(g, c)) if (s.kind === "extraLandPlays" && s.everyone) n += s.count;
  }
  if (player.extraLands?.turn === g.turn.number) n += player.extraLands.count;
  return n;
}

/** Un permanent empêche-t-il ce joueur de jouer des terrains (Aggressive Mining) ? */
export function cantPlayLands(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "cantPlayLands");
}

/** Le joueur peut-il jouer des terrains depuis son cimetière (Conduit of Worlds) ? */
/** Ce sort peut-il se lancer comme s'il avait le flash grâce à un permanent (Shimmer Myr, Raff Capashen, Quick Sliver, Yeva) ? */
export function flashAllowed(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string }): boolean {
  const typeLine = spell.typeLine;
  const type = typeLine.toLowerCase();
  const historic = /\b(artifact|legendary)\b|\bsaga\b/.test(type);
  for (const owner of g.turnOrder) {
    for (const id of [...g.players[owner]!.zones.battlefield, ...emblems(g).filter((e) => e.controllerId === owner).map((e) => e.instanceId)]) {
      for (const s of staticsOfOrEmblem(g, g.cards[id]!)) {
        if (s.kind !== "flashFor") continue;
        if (owner !== playerId && !s.everyone) continue;
        if (s.whileTapped && !g.cards[id]!.tapped) continue;
        if (s.when && !staticConditionHolds(g, s.when, g.cards[id]!)) continue;
        if (s.afterOpponentCast && !g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && g.players[id]!.castHistory?.turn === g.turn.number && (g.players[id]!.castHistory?.spells.length ?? 0) > 0)) continue;
        if (s.classes && !s.classes.some((c) => spellClassMatches(c, spell))) continue;
        if (s.historic ? historic : s.types.every((t) => (t.startsWith("non") ? !type.includes(t.slice(3)) : new RegExp(`\\b${t}\\b`).test(type)))) return true;
      }
    }
  }
  // « You may cast creature spells this turn as though they had flash » (Winding Canyons, Complete the Circuit) : effets de ce tour.
  const grants = g.players[playerId]!.flashGrants;
  return !!grants?.some((x) => x.turn === g.turn.number && (x.classes.length === 0 || x.classes.some((c) => spellClassMatches(c, spell))));
}

/** « The next creature spell you cast this turn can be cast as though it had flash » : consomme ce don une fois le sort lancé. */
export function consumeFlashGrant(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string }): void {
  const p = g.players[playerId]!;
  if (!p.flashGrants) return;
  const i = p.flashGrants.findIndex((x) => x.turn === g.turn.number && x.next && (x.classes.length === 0 || x.classes.some((c) => spellClassMatches(c, spell))));
  if (i >= 0) p.flashGrants.splice(i, 1);
  p.flashGrants = p.flashGrants.filter((x) => x.turn === g.turn.number);
}

/** Le sort lui-même se lance-t-il avec le flash depuis la main ? Rend le mana ajouté au coût (« if you pay {2} more »), ou `null` s'il ne le peut pas. */
export function selfFlashCost(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, x: number): { cost: string; sacrifice: boolean } | null {
  const source = { ...card, controllerId: playerId };
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "selfFlash") continue;
    if (s.maxX !== undefined && x > s.maxX) continue;
    if (s.when && !staticConditionHolds(g, s.when, source)) continue;
    return { cost: s.extraCost ?? "", sacrifice: !!s.sacrificeOffTiming };
  }
  return null;
}

/** « Cast ~ only during combat… » : message d'erreur (en français) si le sort ne peut pas être lancé maintenant, sinon `null`. */
export function castWhenError(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number): string | null {
  const source = { ...card, controllerId: playerId };
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "castWhen") continue;
    const mine = g.turn.activePlayerId === playerId || areTeammates(g, g.turn.activePlayerId, playerId);
    const ok =
      (!s.steps || s.steps.includes(g.turn.step)) &&
      (s.turn === undefined || (s.turn === "you" ? mine : !mine)) &&
      (!s.attacked || Object.values(g.combat?.attackers ?? {}).includes(playerId)) &&
      (!s.when || staticConditionHolds(g, s.when, source));
    if (!ok) return `Ce sort ne se lance que ${s.label}.`;
  }
  return null;
}

/** Teferi, Mage of Zhalfir / Dosan : ce joueur est-il limité à lancer des sorts à vitesse de rituel, ou seulement pendant son tour ? */
export function castTimingRestriction(g: GameState, playerId: PlayerId): "sorcery" | "ownTurn" | null {
  let found: "sorcery" | "ownTurn" | null = null;
  for (const owner of g.turnOrder) {
    const opponent = owner !== playerId && !areTeammates(g, owner, playerId);
    for (const id of g.players[owner]!.zones.battlefield) {
      for (const s of staticsOf(g, g.cards[id]!)) {
        if (s.kind !== "castTiming") continue;
        if (s.who === "opponents" && !opponent) continue;
        if (s.mode === "sorcery") return "sorcery";
        found = "ownTurn";
      }
    }
  }
  return found;
}

export function landsFromGraveyard(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "landsFromGraveyard");
}

/** Trouble in Pairs : un adversaire de ce joueur l'empêche-t-il de commencer un tour supplémentaire ? (le nom du contrôleur, ou null) */
export function extraTurnSkippedBy(g: GameState, playerId: PlayerId): PlayerId | null {
  return g.turnOrder.find((id) => id !== playerId && !g.players[id]!.hasConceded && !areTeammates(g, id, playerId) && controls(g, id, "opponentsSkipExtraTurns")) ?? null;
}

/** Transcendence : ce joueur ne perd pas la partie pour avoir 0 point de vie ou moins. */
export function noLoseAtZeroLife(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "noLoseAtZeroLife");
}

/** Solemnity : un permanent sur le champ de bataille empêche-t-il les joueurs de recevoir des marqueurs ? */
export function playersCantGetCounters(g: GameState): boolean {
  return g.turnOrder.some((id) => !g.players[id]!.hasConceded && controls(g, id, "playersNoCounters"));
}

/** Solemnity : des marqueurs peuvent-ils être mis sur ce permanent (artefact, créature, enchantement, terrain) ? */
export function countersForbiddenOn(g: GameState, card: CardInstance): boolean {
  if (card.zone !== "battlefield") return false;
  const types = cardTypeLine(g, card).split("—")[0]!;
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]!.zones.battlefield) {
      for (const s of staticsOf(g, g.cards[id]!)) {
        if (s.kind === "noCountersOn" && s.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(types))) return true;
      }
    }
  }
  return false;
}

/** Narset, Parter of Veils : un adversaire du joueur l'empêche-t-il de piocher plus d'une carte par tour ? */
export function drawsLimitedToOne(g: GameState, playerId: PlayerId): boolean {
  return g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && !g.players[id]!.hasConceded && controls(g, id, "opponentsDrawOne"));
}

/** Un adversaire du joueur l'empêche-t-il de gagner des points de vie ? */
export function cantGainLife(g: GameState, playerId: PlayerId): boolean {
  return (
    g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && !g.players[id]!.hasConceded && controls(g, id, "opponentsCantGainLife")) ||
    g.turnOrder.some((id) => !g.players[id]!.hasConceded && controls(g, id, "playersCantGainLife"))
  );
}

/**
 * Combien de fois la perte de vie de ce joueur est multipliée (remplacement 614.1 : Bloodletter of Aclazotz). Chaque effet
 * s'applique une fois (614.5) : deux Bloodletter donnent « deux fois deux fois ». Seule une *perte* de vie est concernée, pas le paiement de PV (119.4).
 */
export function lifeLossMultiplier(g: GameState, playerId: PlayerId): number {
  const active = g.turn.activePlayerId;
  if (active === playerId || areTeammates(g, active, playerId)) return 1;
  let n = 1;
  for (const id of g.players[active]!.zones.battlefield) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "opponentsLoseDoubleLife") n *= 2;
  }
  return n;
}

/**
 * Wyll, Blade of Frontiers, Barbarian Class (614.1a) : nombre de dés en plus quand ce joueur lance des dés ; chaque effet ignore ensuite
 * le plus faible (706.6). Appliqués l'un après l'autre (616.1), deux effets donnent deux dés de plus et les deux plus faibles ignorés.
 */
export function extraDiceFor(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "extraDie") n++;
  return n;
}

/** Opposition Agent : le joueur qui contrôle `searcherId` pendant sa recherche (un adversaire qui contrôle l'Agent), s'il y en a un. */
export function searchHijacker(g: GameState, searcherId: PlayerId): PlayerId | undefined {
  for (const pid of g.turnOrder) {
    if (pid === searcherId || g.players[pid]!.hasConceded || areTeammates(g, pid, searcherId)) continue;
    for (const id of g.players[pid]!.zones.battlefield) {
      const c = g.cards[id]!;
      if (!c.faceDown && staticsOf(g, c).some((s) => s.kind === "searchHijack")) return pid;
    }
  }
  return undefined;
}

/** Réduction du coût générique d'un sort lancé par ce joueur. */
export function costReduction(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string; hasX?: boolean }): number {
  return costReductions(g, playerId, spell).generic;
}

/** Réductions de coût : le générique, et le mana coloré retiré (Morophon). */
export function costReductions(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string; hasX?: boolean }): { generic: number; colored: string[] } {
  let generic = 0;
  const colored: string[] = [];
  const type = spell.typeLine.toLowerCase();
  const has = (t: string) => new RegExp(`\\b${t}\\b`).test(type);
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]!.zones.battlefield) {
      const source = g.cards[id]!;
      for (const s of staticsOf(g, source)) {
        if (s.kind !== "costReduction") continue;
        if (pid !== playerId && !s.everyone) continue;
        if (s.nthEachTurn) {
          const history = g.players[playerId]?.castHistory;
          const before = (history?.turn === g.turn.number ? history.spells : []).filter((r) => {
            const t = r.typeLine.toLowerCase();
            return (s.types.length === 0 || s.types.some((x) => new RegExp(`\\b${x}\\b`).test(t))) && !s.notTypes.some((x) => new RegExp(`\\b${x}\\b`).test(t));
          }).length;
          if (before !== s.nthEachTurn - 1) continue;
        }
        if (s.withX && !spell.hasX) continue;
        if (s.firstEachTurn) {
          const history = g.players[playerId]?.castHistory;
          const already = (history?.turn === g.turn.number ? history.spells : []).some((r) => {
            if (s.withX && !r.hasX) return false;
            const t = r.typeLine.toLowerCase();
            return (s.types.length === 0 || s.types.some((x) => new RegExp(`\\b${x}\\b`).test(t))) && !s.notTypes.some((x) => new RegExp(`\\b${x}\\b`).test(t));
          });
          if (already) continue;
        }
        if (s.opponents && (pid === playerId || areTeammates(g, pid, playerId))) continue;
        if (s.colors.length > 0 && !s.colors.some((c) => spell.colors.includes(c))) continue;
        if (s.colorless && spell.colors.length > 0) continue;
        if (s.types.length > 0 && !s.types.some(has)) continue;
        if (s.notTypes.some(has)) continue;
        if (s.legendary && !has("legendary")) continue;
        if (s.subtypes && !s.subtypes.some((t) => typeLineHasCreatureType(spell.typeLine, spell.oracleText ?? "", t))) continue;
        if (s.chosenType) {
          const chosen = source.chosenType;
          if (!chosen) continue;
          const isCardType = ["artifact", "creature", "enchantment", "instant", "sorcery"].includes(chosen.toLowerCase());
          if (isCardType ? !has(chosen.toLowerCase()) : !typeLineHasCreatureType(spell.typeLine, spell.oracleText ?? "", chosen)) continue;
        }
        generic += s.perCounter ? s.amount * (source.counters[s.perCounter] ?? 0) : s.amount;
        if (s.colored) colored.push(...[...s.colored.matchAll(/\{([WUBRG])\}/g)].map((x) => x[1]!));
      }
    }
  }
  return { generic, colored };
}

/** Types de terrain de base : un changelin n'en a aucun (seulement des types de créature). */
const LAND_SUBTYPES = /^(plains|island|swamp|mountain|forest|desert|gate|locus|cave|sphere|town|lair|mine|power-plant|tower|urza's)$/i;

/** Ce sous-type peut-il être un type de créature (et donc venir d'un changelin) ? */
export function isCreatureSubtype(subtype: string): boolean {
  return !LAND_SUBTYPES.test(subtype) && !/^(creature|artifact|enchantment|land|planeswalker|battle|instant|sorcery|legendary|basic|snow|kindred|tribal)$/i.test(subtype);
}

/** Le permanent est-il un changelin (« Changeling » : tous les types de créature) ? */
export function isChangeling(g: GameState, card: CardInstance): boolean {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex];
  return /^Changeling\b/m.test(face?.oracleText ?? data?.oracleText ?? "");
}

/**
 * Ce que le sort lui-même change à son coût (The Great Henge, Blasphemous Act) : positif, il coûte moins.
 * `card` : la carte lancée, vue comme si elle était contrôlée par `playerId`.
 */
/** Strive : le mana ajouté au coût pour chaque cible au-delà de la première (« {2}{R}{2}{R} » pour trois cibles). */
export function striveExtraCost(g: GameState, card: CardInstance, faceIndex: number, targetCount: number): string {
  const s = staticsOfData(g.cardData[card.cardId], faceIndex).find((x) => x.kind === "striveCost");
  return s?.kind === "striveCost" ? s.cost.repeat(Math.max(0, targetCount - 1)) : "";
}

export function selfCostReduction(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, castTargets?: { kind: "card" | "player"; id: string }[]): number {
  const source = { ...card, controllerId: playerId };
  let total = 0;
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "selfCost") continue;
    if (s.when && !staticConditionHolds(g, s.when, source, castTargets)) continue;
    total += s.amount * (s.per ? countValue(g, s.per, source) : s.x ? countValue(g, s.x, source) : 1);
  }
  return total;
}

/** La ligne de type a-t-elle ce type de créature ? Changelin : tous les types de créature. */
export function typeLineHasCreatureType(typeLine: string, oracleText: string, subtype: string): boolean {
  // « Time Lord » (un seul type, 205.3m) : ni « Time » ni « Lord ».
  if (new RegExp(/^time lord$/i.test(subtype) ? "\\bTime Lord\\b" : `(?<!Time )\\b${subtype}\\b(?! Lord)`, "i").test(typeLine)) return true;
  return isCreatureSubtype(subtype) && /\b(Creature|Kindred|Tribal)\b/.test(typeLine) && /^Changeling\b/m.test(oracleText);
}

/** Deux cartes partagent-elles un type de créature (Changelin compris) ? */
export function sharesCreatureType(a: { typeLine: string; oracleText: string }, b: { typeLine: string; oracleText: string }): boolean {
  const types = (t: string) => (/\b(Creature|Kindred|Tribal)\b/.test(t) ? (t.split("—")[1] ?? "").split("//")[0]!.trim().replace(/\bTime Lord\b/g, "Time_Lord").split(/\s+/).filter(Boolean) : []);
  const changeling = (c: { typeLine: string; oracleText: string }) => /\b(Creature|Kindred|Tribal)\b/.test(c.typeLine) && /^Changeling\b/m.test(c.oracleText);
  const ta = types(a.typeLine);
  const tb = types(b.typeLine);
  if (changeling(a) && (changeling(b) || tb.length > 0)) return true;
  if (changeling(b) && ta.length > 0) return true;
  return ta.some((t) => tb.includes(t));
}

/** Le permanent a-t-il ce type de créature (Changelin compris) ? */
export function hasCreatureType(g: GameState, card: CardInstance, subtype: string): boolean {
  return stateHasCreatureType(stateOf(g, card), subtype);
}

/** Une aura ou un équipement permet-il à cette créature d'attaquer comme si elle avait la célérité (Instill Energy) ? */
export function canAttackAsThoughHaste(g: GameState, card: CardInstance): boolean {
  for (const other of Object.values(g.cards)) {
    if (other.zone !== "battlefield" || other.attachedTo !== card.instanceId) continue;
    if (staticsOf(g, other).some((s) => s.kind === "attackAsHaste")) return true;
  }
  return false;
}

/** Oracle of Mul Daya : la carte du dessus de la bibliothèque de ce joueur est révélée à tous. */
export function playsTopRevealed(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "topRevealed");
}

/** Le joueur peut-il regarder la carte du dessus de sa bibliothèque à tout moment (Realmwalker, Bolas's Citadel) ? */
export function looksAtTop(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "lookTop");
}

/**
 * La carte du dessus de la bibliothèque peut-elle être jouée par ce joueur (Bolas's Citadel, Realmwalker) ? `lifeForMv` : le sort
 * se paie en PV égaux à sa valeur de mana. Quand deux effets conviennent, celui qui se paie en mana est préféré (approximation : le
 * joueur ne peut pas choisir de payer en PV avec Realmwalker en jeu).
 */
export function topPlayOption(g: GameState, card: CardInstance, playerId: PlayerId): { lifeForMv: boolean; mana: boolean; /** The Fourth Doctor : seule une permission « une fois par tour » s'applique : ce permanent la consomme. */ onceSource?: CardInstanceId; whenYouDo?: string } | null {
  // `lifeForMv` : un effet permet de la lancer en payant des PV (Bolas's Citadel) ; `mana` : un effet permet de la lancer
  // en payant son coût (Realmwalker). Quand les deux s'appliquent, le joueur choisit lequel suivre (601.3).
  if (card.zone !== "library" || card.ownerId !== playerId || g.players[playerId]?.zones.library[0] !== card.instanceId) return null;
  const data = g.cardData[card.cardId];
  const typeLine = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  const oracle = data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const land = /\bLand\b/.test(typeLine);
  let lifeForMv = false;
  let mana = false;
  let unlimited = false;
  let once: { id: CardInstanceId; text?: string } | undefined;
  for (const id of g.players[playerId]!.zones.battlefield) {
    const source = g.cards[id]!;
    for (const s of staticsOf(g, source)) {
      if (s.kind !== "playFromTop") continue;
      if (land && !s.lands) continue;
      if (!land && s.noSpells) continue;
      if (!land && s.spellTypes && !s.spellTypes.some((t) => (t === "noncreature" ? !/\bCreature\b/.test(typeLine) : new RegExp(`\\b${t}\\b`, "i").test(typeLine)))) continue;
      if (s.when && !staticConditionHolds(g, s.when, source)) continue;
      if (s.spellSubtype && !land && !typeLineHasCreatureType(typeLine, oracle, s.spellSubtype)) continue;
      if (s.chosenType && (land || !source.chosenType || !/\bCreature\b/.test(typeLine) || !typeLineHasCreatureType(typeLine, oracle, source.chosenType))) continue;
      if (s.historic && !HISTORIC.test(typeLine)) continue;
      if (s.once) {
        if ((s.once === "yourTurn" && g.turn.activePlayerId !== playerId) || source.altGrantTurn === g.turn.number) continue;
        if (!once) once = { id: source.instanceId, ...(s.whenYouDo ? { text: s.whenYouDo } : {}) };
        continue;
      }
      unlimited = true;
      // Un terrain se joue sans coût : seul compte le fait qu'un effet le permette.
      if (s.lifeForMv && !land) lifeForMv = true;
      else mana = true;
    }
  }
  // Une permission « une fois par tour » ne sert que si aucune autre ne s'applique (le joueur garde ainsi son usage du tour).
  if (!unlimited && once) return { lifeForMv: false, mana: true, onceSource: once.id, ...(once.text ? { whenYouDo: once.text } : {}) };
  return lifeForMv || mana ? { lifeForMv, mana } : null;
}

const HISTORIC = /\b(Artifact|Legendary|Saga)\b/;

/**
 * The Eighth Doctor : la carte du cimetière peut-elle être jouée (terrain historique) ou lancée (sort de permanent historique) grâce à un
 * permanent du joueur, une fois pendant chacun de ses tours ? Rend ce permanent (qui consomme son usage du tour) et si la carte gagne
 * « exile it instead » en arrivant.
 */
export function graveyardPlayOption(g: GameState, card: CardInstance, playerId: PlayerId, faceIndex = 0): { sourceId: CardInstanceId; exileIfLeaves: boolean } | null {
  if (card.zone !== "graveyard" || card.ownerId !== playerId) return null;
  const data = g.cardData[card.cardId];
  const typeLine = data?.faces?.[faceIndex]?.typeLine ?? data?.typeLine ?? "";
  for (const id of g.players[playerId]!.zones.battlefield) {
    const source = g.cards[id]!;
    for (const s of staticsOf(g, source)) {
      if (s.kind !== "playFromGraveyard") continue;
      if ((s.once === "yourTurn" && g.turn.activePlayerId !== playerId) || source.altGrantTurn === g.turn.number) continue;
      if (s.historic && !HISTORIC.test(typeLine)) continue;
      if (s.permanentOnly && /\b(Instant|Sorcery)\b/.test(typeLine)) continue;
      return { sourceId: source.instanceId, exileIfLeaves: s.exileIfLeaves };
    }
  }
  return null;
}

/** Thousand-Year Elixir, Tyvar : les capacités activées de ses créatures ignorent le mal d'invocation (pas pour attaquer). */
export function abilitiesAsThoughHaste(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "abilitiesAsHaste");
}

/** Skemfar Shadowsage : le plus grand nombre de créatures du joueur qui ont un type de créature en commun. */
export function greatestCommonTypeCount(g: GameState, playerId: PlayerId): number {
  const creatures = (g.players[playerId]?.zones.battlefield ?? []).map((id) => g.cards[id]!).filter((c) => !c.faceDown && /\bCreature\b/.test(cardTypeLine(g, c)));
  const types = new Set(creatures.flatMap((c) => (cardTypeLine(g, c).split("—")[1] ?? "").split(/\s+/).filter(Boolean)));
  let best = 0;
  for (const t of types) best = Math.max(best, creatures.filter((c) => hasCreatureType(g, c, t)).length);
  return best;
}

/** Le type le plus fréquent parmi les créatures d'un joueur (le choix par défaut). */
export function mostCommonCreatureType(g: GameState, playerId: PlayerId): string {
  const counts = new Map<string, number>();
  for (const c of Object.values(g.cards)) {
    if (c.ownerId !== playerId || c.ability) continue;
    const typeLine = g.cardData[c.cardId]?.typeLine ?? "";
    if (!/\bCreature\b/.test(typeLine)) continue;
    for (const t of (typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean)) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Elemental";
}

/**
 * Coûts alternatifs de mot-clé (« Dash {2}{B} », « Blitz {2}{R}{R} », « Spectacle {R} », « Surge {1}{R} ») :
 * le coût de mana à payer à la place du coût de mana du sort (702.109, 702.152, 702.137, 702.117).
 */
export function keywordAltCost(data: CardData | undefined, faceIndex: number, kind: "dash" | "blitz" | "spectacle" | "surge" | "mutate" | "prototype" | "emerge" | "prowl" | "bestow" | "warp" | "impending"): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  if (kind === "prototype") return prototypeInfo(data)?.cost ?? null;
  // Imminence (702.176a) : « Impending 4—{1}{G}{G} ».
  if (kind === "impending") return impendingInfo(data, faceIndex)?.cost ?? null;
  const word = { dash: "Dash", blitz: "Blitz", spectacle: "Spectacle", surge: "Surge", mutate: "Mutate", emerge: "Emerge", prowl: "Prowl", bestow: "Bestow", warp: "Warp" }[kind];
  return new RegExp(`^${word}\\s*((?:\\{[^}]+\\})+)(?:\\s*\\(.*\\))?$`, "m").exec(text)?.[1] ?? null;
}

/** Imminence (702.176a) : « Impending N—[coût] » : le nombre de marqueurs de temps et le coût, ou `null`. */
export function impendingInfo(data: CardData | undefined, faceIndex = 0): { count: number; cost: string } | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Impending (\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/m.exec(text);
  return m ? { count: parseInt(m[1]!, 10), cost: m[2]! } : null;
}

/** Quilled Greatwurm : le nombre de marqueurs à retirer parmi ses créatures pour lancer la carte depuis le cimetière, ou `null`. */
export function graveyardCounterCost(data: CardData | undefined): number | null {
  const m = /^You may cast this card from your graveyard by removing (\w+) counters from among creatures you control in addition to paying its other costs\.?$/im.exec(data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "");
  return m ? (NUMBER_WORDS[m[1]!.toLowerCase()] ?? (parseInt(m[1]!, 10) || null)) : null;
}

/** La cible d'un sort qui mute (702.140a) : vue du propriétaire du sort. */
export function mutateTarget(): import("./effects-types.js").TargetSpec {
  return { label: "créature non-Humain que tu possèdes", permanent: { types: ["creature"], notTypes: [], owner: "you", notSubtype: "Human" } };
}

/** Le coût de folie (« Madness {1}{R} », 702.35), ou `null`. */
export function madnessCost(data: CardData | undefined, faceIndex = 0): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Madness ((?:\{[^}]+\})+)/m.exec(text)?.[1] ?? null;
}

/** Le coût de présage (« Foretell {5}{B}{B} »), ou `null`. */
/** Prototype (702.160a) : « Prototype {2}{R} — 3/2 » : autre coût de mana, couleur et taille. */
export function prototypeInfo(data: CardData | undefined): { cost: string; power: string; toughness: string } | null {
  const m = /^Prototype ((?:\{[^}]+\})+)\s*[—–-]\s*(\d+)\/(\d+)/m.exec(data?.oracleText ?? "");
  return m ? { cost: m[1]!, power: m[2]!, toughness: m[3]! } : null;
}

/** Après-coup (702.127) : l'index de la moitié qui a « Aftermath », ou `null`. */
export function aftermathFace(data: CardData | undefined): number | null {
  const i = data?.faces?.findIndex((f) => /^Aftermath\b/m.test(f.oracleText ?? "")) ?? -1;
  return i >= 0 ? i : null;
}

/** Raccord (702.47a) : « Splice onto Arcane {1}{R} ». */
export function spliceCost(data: CardData | undefined): string | null {
  const m = /^Splice onto Arcane ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}

/** Miracle (702.94a) : « Miracle {1}{W} ». */
export function miracleCost(data: CardData | undefined): string | null {
  const m = /^Miracle ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}

/**
 * Le coût de miracle d'une carte en main : le sien (702.94a), sinon celui que lui donne un permanent de son propriétaire
 * (Aminatou, Veil Piercer : son coût de mana réduit de {4}, seul le générique baisse).
 */
export function miracleCostFor(g: GameState, card: CardInstance): string | null {
  const data = g.cardData[card.cardId];
  const own = miracleCost(data);
  if (own) return own;
  const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
  const cost = data?.faces?.[0]?.manaCost ?? data?.manaCost ?? "";
  for (const id of g.players[card.ownerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind !== "grantMiracle") continue;
      const ok = st.type === "nonland" ? !/\bLand\b/.test(typeLine) : new RegExp(`\\b${st.type}\\b`, "i").test(typeLine);
      if (!ok) continue;
      let left = st.reduce;
      const reduced = cost.replace(/\{(\d+)\}/g, (_, n: string) => {
        const keep = Math.max(0, parseInt(n, 10) - left);
        left -= parseInt(n, 10) - keep;
        return keep > 0 ? `{${keep}}` : "";
      });
      return reduced || "{0}";
    }
  }
  return null;
}

/**
 * Les coûts alternatifs que les permanents d'un joueur donnent à un sort qu'il lance (118.9) : sans payer son coût de mana
 * (Omniscience), ou en payant des PV égaux à sa valeur de mana (Demon of Fate's Design). « Once during each of your turns » :
 * seulement pendant son tour, une fois par tour et par permanent (`altGrantTurn`).
 */
export function grantedAltCosts(g: GameState, playerId: PlayerId, card: CardInstance, typeLine: string): { source: CardInstance; cost: "free" | "lifeForMv" }[] {
  const zone = card.zone === "hand" ? "hand" : card.zone === "library" && g.players[playerId]?.zones.library[0] === card.instanceId ? "top" : card.zone;
  const out: { source: CardInstance; cost: "free" | "lifeForMv" }[] = [];
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const source = g.cards[id]!;
    for (const st of staticsOf(g, source)) {
      if (st.kind !== "castAltGrant") continue;
      if (st.zones !== "any" && !(st.zones as string[]).includes(zone)) continue;
      if (st.spellTypes && !st.spellTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) continue;
      if (st.oncePerTurn && ((!st.anyTurn && g.turn.activePlayerId !== playerId) || source.altGrantTurn === g.turn.number)) continue;
      if (st.maxMvCounters !== undefined && (g.cardData[card.cardId]?.manaValue ?? 0) > (source.counters[st.maxMvCounters] ?? 0)) continue;
      out.push({ source, cost: st.cost });
    }
  }
  return out;
}

/** Complot (702.170a) : « Plot {1}{R} ». */
export function plotCost(data: CardData | undefined): string | null {
  const m = /^Plot ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}

export function foretellCost(data: CardData | undefined): string | null {
  const m = /^Foretell ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}

/**
 * Le coût de présage d'une carte de la main de `playerId` : le sien, sinon celui que donne un permanent qu'il contrôle
 * (Bohn : une carte non-terrain sans présage, son coût de mana moins le générique indiqué, 601.2f).
 */
export function foretellCostFor(g: GameState, playerId: PlayerId, data: CardData | undefined): string | null {
  const printed = foretellCost(data);
  if (printed || !data || /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) return printed;
  for (const c of g.players[playerId]?.zones.battlefield.map((id) => g.cards[id]!) ?? []) {
    const s = staticsOf(g, c).find((x) => x.kind === "grantForetell");
    if (!s || s.kind !== "grantForetell") continue;
    let left = s.reduction;
    const cost = (data.faces?.[0]?.manaCost ?? data.manaCost).replace(/\{(\d+)\}/g, (_, n: string) => {
      const keep = Math.max(0, parseInt(n, 10) - left);
      left -= parseInt(n, 10) - keep;
      return keep > 0 ? `{${keep}}` : "";
    });
    return cost || "{0}";
  }
  return null;
}

/** Ce que la carte fait choisir en arrivant (« As ~ enters, choose a creature type »). */
export function chooseTypeOf(data: CardData | undefined, faceIndex = 0): "creature" | "card" | "color" | "option" | null {
  // Un rituel ou un éphémère qui commence par « Choose a creature type. » (Haunting Voyage) : choisi en le lançant.
  const face = data?.faces?.[faceIndex];
  if (data && /\b(Instant|Sorcery)\b/.test(face?.typeLine ?? data.typeLine) && /^Choose a creature type\./.test(face?.oracleText ?? data.oracleText)) return "creature";
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "chooseType");
  return s && s.kind === "chooseType" ? s.what : null;
}

/** Nombre de joueurs à choisir en arrivant (« As ~ enters, choose two players »), ou 0. */
export function choosePlayersOf(data: CardData | undefined, faceIndex = 0): number {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "choosePlayers");
  return s && s.kind === "choosePlayers" ? s.count : 0;
}

/** Les choix nommés proposés en arrivant (« choose Mirran or Phyrexian »), ou `null`. */
/** Thriving Bluff : « choose a color other than red » : les couleurs permises (lettres WUBRG). */
export function chooseOptionsOf(data: CardData | undefined, faceIndex = 0): string[] | null {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "chooseType" && (x.what === "option" || (x.what === "color" && x.options)));
  return s && s.kind === "chooseType" ? (s.options ?? null) : null;
}

/** D'où viennent des blessures : pour les effets qui les modifient. */
export interface DamageSource {
  controllerId: PlayerId;
  /** Un éphémère ou un rituel (Pyromancer's Swath). */
  spell: boolean;
  /** La créature qui inflige des blessures de combat. */
  creature?: CardInstance;
  combat: boolean;
  /** Couleurs de la source (pour la protection). */
  colors?: string[];
  /** Le permanent source (ou le sort), pour les déclencheurs « deals damage ». */
  sourceId?: string;
  /** 615.12 : « The damage can't be prevented » (Combust, Pinpoint Avalanche). */
  unpreventable?: boolean;
  /** 608.2h / 113.7a : la source (capacité d'un permanent) a quitté le champ de bataille : ses caractéristiques telles qu'elle y était. */
  lastKnown?: LastKnown;
}

/** 608.2h / 113.7a : la dernière information connue de la source d'une capacité (sur la pile) qui a quitté le champ de bataille depuis la naissance de la capacité ; sinon `undefined` (la source est lue telle qu'elle est). */
export function sourceLastKnown(g: GameState, obj: CardInstance | undefined): LastKnown | undefined {
  const ab = obj?.ability;
  if (!ab || ab.sourceMoves === undefined) return undefined;
  const src = g.cards[ab.sourceId];
  if (!src || (src.zone === "battlefield" && (src.moves ?? 0) === ab.sourceMoves)) return undefined;
  return src.lastKnown?.moves === ab.sourceMoves ? src.lastKnown : undefined;
}

/** Les blessures viennent-elles d'une créature (permanent ou capacité d'une créature) ? */
function isCreatureSource(g: GameState, source: DamageSource): boolean {
  const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
  const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
  return !!perm && !source.spell && /\bCreature\b/.test(typeLineOf(g, perm));
}

/** 609.7b / 615.9 : l'objet a-t-il les propriétés demandées pour une source choisie (une des couleurs, un des types) ? */
export function chosenSourceMatches(g: GameState, card: CardInstance, spec: { colors?: string[]; types?: string[] }): boolean {
  if (spec.colors?.length && !colorsOf(g, card).some((c) => spec.colors!.includes(c))) return false;
  if (spec.types?.length && !spec.types.some((t) => new RegExp(`\\b${t}\\b`).test(typeLineOf(g, card)))) return false;
  return true;
}

/** Une prévention jusqu'à la fin du tour s'applique-t-elle à ces blessures (615) ? Toutes ses conditions doivent tenir. */
function preventionApplies(g: GameState, p: DamagePrevention, source: DamageSource, target: { player?: PlayerId; card?: CardInstance }): boolean {
  if (p.remaining !== undefined && p.remaining <= 0) return false;
  // 615.8 : consommée par un événement, elle vaut encore pour ses autres destinataires (piétinement, blessures réparties en même temps).
  if (p.once && p.used && !(p.usedIn !== undefined && p.usedIn === g.damageEvent)) return false;
  if (p.combat && !source.combat) return false;
  if (p.noncombat && source.combat) return false;
  // Les destinataires : une seule clause suffit ; sans clause, toutes les blessures.
  if (p.toPlayers || p.planeswalkersOf || p.toAllPlayers || p.toCreatures || p.toCardIds) {
    let ok = false;
    if (target.player !== undefined) ok = !!p.toAllPlayers || !!p.toPlayers?.includes(target.player);
    const tc = target.card;
    if (tc) {
      ok =
        !!p.toCardIds?.includes(tc.instanceId) ||
        (!!p.planeswalkersOf && tc.controllerId === p.planeswalkersOf && /\bPlaneswalker\b/.test(typeLineOf(g, tc))) ||
        (!!p.toCreatures && matchesPermanent(g, tc, p.toCreatures, p.controllerId));
    }
    if (!ok) return false;
  }
  if (p.notControlledBy && source.controllerId === p.notControlledBy) return false;
  if (p.byChosen) {
    // 609.7a : la source choisie (permanent, ou sort) ; les capacités d'un permanent comptent comme ses blessures.
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (!obj || !p.byChosen.ids.includes(obj.instanceId) || !chosenSourceMatches(g, obj, p.byChosen)) return false;
  }
  if (p.byCreatures || p.byCardIds) {
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (p.byCardIds && (!perm || source.spell || !p.byCardIds.includes(perm.instanceId))) return false;
    if (p.byCreatures) {
      if (!perm || source.spell || !/\bCreature\b/.test(typeLineOf(g, perm))) return false;
      if (p.byCreatures.notType && hasCreatureType(g, perm, p.byCreatures.notType)) return false;
      if (p.byCreatures.opponentsOf && (perm.controllerId === p.byCreatures.opponentsOf || areTeammates(g, perm.controllerId, p.byCreatures.opponentsOf))) return false;
      if (p.byCreatures.filter && !matchesPermanent(g, perm, p.byCreatures.filter, p.controllerId)) return false;
    }
  }
  return true;
}

/**
 * 614.9 : les redirections des capacités statiques du champ de bataille, recalculées à chaque blessure (`key` : identité stable pour 614.5).
 * Une redirection vers ou depuis le permanent attaché disparaît si la source n'est attachée à rien.
 */
export function activeDamageRedirects(g: GameState): DamageRedirect[] {
  const out: DamageRedirect[] = [];
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      const c = g.cards[id];
      if (!c || c.faceDown) continue;
      staticsOf(g, c).forEach((st, i) => {
        if (st.kind !== "damageRedirect" || (st.when && !staticConditionHolds(g, st.when, c))) return;
        const { to, by, dest, combat } = st.spec;
        const attached = c.attachedTo && g.cards[c.attachedTo]?.zone === "battlefield" ? c.attachedTo : undefined;
        if ((to?.attached || dest.attached) && !attached) return;
        const toCardIds = [...(to?.self ? [c.instanceId] : []), ...(to?.attached ? [attached!] : [])];
        out.push({
          key: `static:${c.instanceId}:${i}`,
          sourceName: g.cardData[c.cardId]?.name ?? c.cardId,
          controllerId: c.controllerId,
          ...(combat ? { combat: true } : {}),
          ...(to?.you ? { toPlayers: [c.controllerId] } : {}),
          ...(to?.opponents ? { toOpponentsOf: c.controllerId } : {}),
          ...(toCardIds.length ? { toCardIds } : {}),
          ...(to?.permanents ? { permanentsOf: c.controllerId } : {}),
          ...(to?.creatures ? { creaturesOf: c.controllerId } : {}),
          ...(by?.self ? { byCardIds: [c.instanceId] } : {}),
          ...(by?.filter ? { byFilter: by.filter } : {}),
          ...(by?.spellTypes ? { bySpellTypes: by.spellTypes } : {}),
          dest: dest.self ? { card: c.instanceId } : dest.attached ? { card: attached! } : dest.you ? { player: c.controllerId } : dest.sourceController ? { sourceController: true } : dest.victimController ? { victimController: true } : { source: true },
        });
      });
    }
  }
  return out;
}

/** 614.9 : la redirection s'applique-t-elle à ces blessures (destinataire, source, combat, bouclier pas épuisé) ? */
export function redirectApplies(g: GameState, r: DamageRedirect, source: DamageSource, victim: { player?: PlayerId; card?: CardInstance }): boolean {
  if (r.remaining !== undefined && r.remaining <= 0) return false;
  if (r.once && r.used) return false;
  if (r.combat && !source.combat) return false;
  if (r.toPlayers || r.toOpponentsOf !== undefined || r.toCardIds || r.permanentsOf !== undefined || r.creaturesOf !== undefined) {
    let ok = false;
    const p = victim.player;
    if (p !== undefined) ok = !!r.toPlayers?.includes(p) || (r.toOpponentsOf !== undefined && p !== r.toOpponentsOf && !areTeammates(g, p, r.toOpponentsOf));
    const vc = victim.card;
    if (vc) {
      ok =
        vc.zone === "battlefield" &&
        (!!r.toCardIds?.includes(vc.instanceId) || (r.permanentsOf !== undefined && vc.controllerId === r.permanentsOf) || (r.creaturesOf !== undefined && vc.controllerId === r.creaturesOf && isCreature(g, vc)));
    }
    if (!ok) return false;
  }
  const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
  const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
  if (r.byChosen && (!perm || !r.byChosen.ids.includes(perm.instanceId) || !chosenSourceMatches(g, perm, r.byChosen))) return false;
  if (r.byCardIds && (!perm || !r.byCardIds.includes(perm.instanceId))) return false;
  if (r.byFilter && (!perm || source.spell || perm.zone !== "battlefield" || !matchesPermanent(g, perm, r.byFilter, r.controllerId))) return false;
  if (r.bySpellTypes && (!source.spell || !c || c.ability || !r.bySpellTypes.some((t) => new RegExp(`\\b${t}\\b`).test(typeLineOf(g, c))))) return false;
  return true;
}

/**
 * Les blessures réellement infligées après les effets de remplacement et de
 * prévention (Goldnight Castigator, Glacial Chasm, Statecraft, Nine Lives…).
 * Peut poser des marqueurs (Nine Lives) : appelé seulement sur l'état modifiable.
 */
export function modifyDamage(g: GameState, source: DamageSource, target: { player?: PlayerId; card?: CardInstance }, amount: number): number {
  if (amount <= 0) return 0;
  // Questing Beast : les blessures de combat des créatures de ce joueur ne peuvent pas être prévenues (615.12 : les effets de
  // prévention s'appliquent quand même, sans rien prévenir, et leurs effets en plus ont lieu).
  // 615.12 : aussi « Damage can't be prevented this turn » (Flaring Pain), « The damage can't be prevented » (Combust), Excruciator.
  const unpreventableBy = (() => {
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
    return !!perm && perm.zone === "battlefield" && !source.spell && staticsOf(g, perm).some((s) => s.kind === "selfDamageUnpreventable");
  })();
  const unpreventable = (!!source.combat && !!source.creature && controls(g, source.creature.controllerId, "combatDamageUnpreventable")) || !!g.damageUnpreventableTurn || !!source.unpreventable || unpreventableBy || g.turnOrder.some((id) => controls(g, id, "allDamageUnpreventable"));
  // Protection contre une couleur : les blessures de cette couleur sont prévenues (prévention complète : l'ordre ne change rien).
  if (target.card && !unpreventable) {
    const srcCard = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const srcPerm = srcCard?.ability ? g.cards[srcCard.ability.sourceId] : srcCard;
    if (srcPerm ? protectedFromObject(g, target.card, srcPerm, source.controllerId) : source.colors?.length && protectedFrom(g, target.card, source.colors)) return 0;
  }
  // Chaque effet qui modifie ces blessures est un remplacement (614, 615) ; le cadre applique 616.1.
  const nm = (gg: GameState, c: CardInstance) => gg.cardData[c.cardId]?.name ?? c.cardId;
  const effects: Replacement<{ amount: number }>[] = [];
  const add = (id: string, label: string, apply: (n: number) => number, commit?: (before: number) => void) =>
    effects.push({ id, label, applies: (e) => e.amount > 0, apply: (e) => ({ amount: apply(e.amount) }), ...(commit ? { commit: (e) => commit(e.amount) } : {}) });
  // Un effet de prévention : sans effet sur le nombre de blessures si elles ne peuvent pas être prévenues.
  // Selfless Squire : le total prévenu pour un joueur (événement « damagePrevented » une fois les blessures fixées).
  let preventedTotal = 0;
  const prevent = (id: string, label: string, apply: (n: number) => number, commit?: (before: number) => void) =>
    add(id, label, unpreventable ? (n) => n : apply, (before) => {
      if (!unpreventable) preventedTotal += Math.max(0, before - apply(before));
      commit?.(before);
    });
  // + 2 pour un éphémère ou un rituel (Pyromancer's Swath).
  if (source.spell) {
    for (const c of g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "spellDamageBonus") add(`spellDamageBonus:${c.instanceId}:${i}`, `${nm(g, c)} : +${s.amount} blessures`, (n) => n + s.amount);
      });
    }
  }
  // Thor : +1 pour toute autre source que contrôle son contrôleur (combat compris), vers un adversaire ou un permanent adverse.
  {
    const victim = target.player ?? target.card?.controllerId;
    if (victim !== undefined && victim !== source.controllerId && !areTeammates(g, victim, source.controllerId)) {
      const srcCard = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
      const srcPerm = srcCard?.ability ? g.cards[srcCard.ability.sourceId] : srcCard;
      for (const c of g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!)) {
        staticsOf(g, c).forEach((s, i) => {
          if (s.kind === "otherSourceDamageBonus" && srcPerm?.instanceId !== c.instanceId) add(`otherSourceDamageBonus:${c.instanceId}:${i}`, `${nm(g, c)} : +${s.amount} blessure`, (n) => n + s.amount);
        });
      }
    }
  }
  // Artist's Talent : +N aux blessures non liées au combat qu'une source du contrôleur inflige à un adversaire ou à un permanent adverse.
  if (!source.combat) {
    const victim = target.player ?? target.card?.controllerId;
    if (victim !== undefined && victim !== source.controllerId) {
      for (const c of g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!)) {
        staticsOf(g, c).forEach((s, i) => {
          if (s.kind === "noncombatDamageBonus") add(`noncombatDamageBonus:${c.instanceId}:${i}`, `${nm(g, c)} : +${s.amount} blessures`, (n) => n + s.amount);
        });
      }
    }
  }
  // Statecraft : rien de ce qu'inflige une créature (ou qu'on lui inflige) en combat.
  if (source.combat) {
    const protects = (playerId: PlayerId) => controls(g, playerId, "preventCombatCreatures");
    if ((source.creature && protects(source.creature.controllerId)) || (target.card && protects(target.card.controllerId) && /\bCreature\b/.test(typeLineOf(g, target.card)))) {
      prevent("preventCombatCreatures", "Prévention des blessures de combat entre créatures", () => 0);
    }
  }
  // 614.1a modifications générales : statiques `damageModify` (Furnace of Rath, Torbran…) et effets « this turn » résolus (Insult, Goblin Goliath).
  {
    const srcCard = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const srcPerm = srcCard?.ability ? g.cards[srcCard.ability.sourceId] : srcCard;
    const isOpp = (a: PlayerId, b: PlayerId) => a !== b && !areTeammates(g, a, b);
    const typed = (c: CardInstance, types: string[]) => types.some((t) => new RegExp(`\\b${t}\\b`).test(typeLineOf(g, c)));
    // 608.2h : une source partie du champ de bataille est jugée sur sa dernière information connue (type, couleurs, marqueurs).
    const lki = source.creature ? undefined : source.lastKnown;
    const srcTyped = (types: string[]) => !!srcPerm && (lki ? types.some((t) => new RegExp(`\\b${t}\\b`).test(lki.typeLine)) : typed(srcPerm, types));
    const srcColors = lki ? lki.colors : srcPerm ? colorsOf(g, srcPerm) : (source.colors ?? []);
    const srcCounters = lki ? lki.counters : srcPerm?.counters ?? {};
    const applies = (mod: DamageModify, ctrl: PlayerId, holder?: CardInstance): boolean => {
      if ((mod.combat && !source.combat) || (mod.noncombat && source.combat)) return false;
      const s = mod.source;
      if (s.controller === "you" && source.controllerId !== ctrl) return false;
      if (s.self && (!holder || source.spell || srcPerm?.instanceId !== holder.instanceId)) return false;
      if (s.attached && (!holder?.attachedTo || source.spell || srcPerm?.instanceId !== holder.attachedTo)) return false;
      if (s.other && holder && srcPerm?.instanceId === holder.instanceId) return false;
      if (s.withCounter && (!srcPerm || source.spell || (srcCounters[s.withCounter] ?? 0) <= 0)) return false;
      if (s.alts && !s.alts.some((a) => {
        if (a.kind === "spell" && !source.spell) return false;
        if ((a.kind === "creature" || a.kind === "planeswalker") && (!srcPerm || source.spell || !srcTyped([a.kind === "creature" ? "Creature" : "Planeswalker"]))) return false;
        if (a.colors && !srcColors.some((c) => a.colors!.includes(c))) return false;
        if (a.types && (!srcPerm || !srcTyped(a.types))) return false;
        if (a.notTypes && srcPerm && srcTyped(a.notTypes)) return false;
        return true;
      })) return false;
      const to = mod.to;
      if (!to) return true;
      if (target.player !== undefined) {
        const p = target.player;
        return to.player === "any" || (to.player === "you" && p === ctrl) || (to.player === "opponents" && isOpp(ctrl, p)) || (to.player === "enchanted" && holder?.attachedPlayer === p);
      }
      const tc = target.card;
      if (!tc || !to.card) return false;
      const k = to.card;
      if (k.types && !typed(tc, k.types)) return false;
      if (k.controller === "you" && tc.controllerId !== ctrl) return false;
      if (k.controller === "opponents" && !isOpp(ctrl, tc.controllerId)) return false;
      if (k.self && tc.instanceId !== holder?.instanceId) return false;
      if (k.attached && (!holder || holder.attachedTo !== tc.instanceId)) return false;
      return true;
    };
    const op = (mod: DamageModify) => (n: number) => (mod.min !== undefined && n < mod.min ? n : applyDamageOp(mod.op, n));
    for (const c of battlefield(g)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "damageModify" && (!s.when || staticConditionHolds(g, s.when, c)) && applies(s.mod, c.controllerId, c)) add(`damageModify:${c.instanceId}:${i}`, `${nm(g, c)} : ${damageOpLabel(s.mod.op)}`, op(s.mod));
      });
    }
    (g.damageModifiers ?? []).forEach((d, i) => {
      const holder = d.sourceCardId ? g.cards[d.sourceCardId] : undefined;
      if (applies(d.mod, d.controllerId, holder?.zone === "battlefield" ? holder : undefined)) add(`damageModifyTurn:${i}`, `${d.sourceName} : ${damageOpLabel(d.mod.op)}`, op(d.mod));
    });
  }
  // Préventions jusqu'à la fin du tour (615) : sorts et capacités résolus (Darkness, Take the Bait…).
  // 615.5 : la suite d'une prévention, mise en file avec les blessures prévenues (exécutée juste après l'événement).
  const followUp = (p: DamagePrevention, prevented: number) => {
    if (!p.followUp || prevented <= 0 || unpreventable) return;
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (p.followUp.from && (!obj || !chosenSourceMatches(g, obj, p.followUp.from))) return;
    (g.preventionFollowUps ??= []).push({ followUp: p.followUp, amount: prevented, sourcePlayerId: source.controllerId, ...(obj ? { sourceCardId: obj.instanceId } : {}) });
  };
  (g.damagePreventions ?? []).forEach((p, i) => {
    if (!preventionApplies(g, p, source, target)) return;
    // « Prevent the next N damage » : prévient au plus ce qu'il en reste ; l'effet s'épuise (615.12 : rien n'est consommé si les blessures ne peuvent pas être prévenues).
    if (p.remaining !== undefined) {
      prevent(`prevention:${i}`, `${p.sourceName} : prévient jusqu'à ${p.remaining} blessures`, (n) => Math.max(0, n - p.remaining!), (before) => {
        followUp(p, Math.min(before, p.remaining!));
        if (!unpreventable) p.remaining = Math.max(0, p.remaining! - before);
      });
    } else if (p.once) {
      // 615.8 : la prochaine fois seulement ; consommée seulement si des blessures sont prévenues (609.7b, 615.12).
      prevent(`prevention:${i}`, `${p.sourceName} : prévient ces blessures (une fois)`, () => 0, (before) => {
        followUp(p, before);
        if (!unpreventable) {
          p.used = true;
          if (g.damageEvent !== undefined) p.usedIn = g.damageEvent;
        }
      });
    } else prevent(`prevention:${i}`, `${p.sourceName} : prévient les blessures`, () => 0, p.followUp ? (before) => followUp(p, before) : undefined);
  });
  // Préventions imprimées sur la source ou sur le destinataire (Guard Gomazoa, Fog Bank, Sevinne).
  const sourcePermanent = (() => {
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    return c?.ability ? g.cards[c.ability.sourceId] : c;
  })();
  if (target.card) {
    staticsOf(g, target.card).forEach((s, i) => {
      if (s.kind === "preventDamage" && s.toSelf && (!s.combat || source.combat) && (!s.noncombat || !source.combat) && (!s.fromCreatures || isCreatureSource(g, source))) prevent(`preventDamageTo:${target.card!.instanceId}:${i}`, `${nm(g, target.card!)} : prévient les blessures qu'elle reçoit`, () => 0, s.removeCounter ? () => { const t = target.card!; const had = t.counters[s.removeCounter!] ?? 0; if (had > 1) t.counters[s.removeCounter!] = had - 1; else delete t.counters[s.removeCounter!]; } : undefined);
    });
  }
  if (sourcePermanent && sourcePermanent.zone === "battlefield" && !source.spell) {
    staticsOf(g, sourcePermanent).forEach((s, i) => {
      if (s.kind === "preventDamage" && s.bySelf && (!s.combat || source.combat) && (!s.toCreatures || (!!target.card && isCreature(g, target.card)))) {
        const hit = target.card;
        prevent(`preventDamageBy:${sourcePermanent.instanceId}:${i}`, `${nm(g, sourcePermanent)} : prévient les blessures qu'elle inflige`, () => 0, s.shuffleTarget && hit ? () => { hit.shuffleIntoLibrary = true; } : undefined);
      }
    });
  }
  // Statiques de groupe (Crystal Barricade, Iroas…) : toute source qui en a une sur le champ de bataille.
  for (const c of battlefield(g)) {
    // Gisela : la moitié arrondie au supérieur est prévenue (il en reste la moitié arrondie à l'inférieur).
    if ((target.player !== undefined ? target.player === c.controllerId : target.card?.controllerId === c.controllerId)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "preventHalfToYours") prevent(`preventHalfToYours:${c.instanceId}:${i}`, `${nm(g, c)} : prévient la moitié des blessures (arrondie au supérieur)`, (n) => Math.floor(n / 2));
      });
    }
    staticsOf(g, c).forEach((s, i) => {
      if (s.kind !== "preventDamageGroup" || (s.combat && !source.combat) || (s.noncombat && source.combat)) return;
      const hit =
        target.player !== undefined
          ? !!s.you && target.player === c.controllerId
          : !!target.card && !(s.others && target.card.instanceId === c.instanceId) && matchesPermanent(g, target.card, s.filter, c.controllerId);
      if (hit) prevent(`preventDamageGroup:${c.instanceId}:${i}`, `${nm(g, c)} : prévient les blessures`, () => 0);
    });
    // Aura ou équipement : les blessures reçues ou infligées par la créature enchantée ou équipée.
    if (c.attachedTo && (c.attachedTo === target.card?.instanceId || c.attachedTo === sourcePermanent?.instanceId)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind !== "preventDamageAttached" || (s.combat && !source.combat)) return;
        if ((s.to && c.attachedTo === target.card?.instanceId) || (s.by && !source.spell && c.attachedTo === sourcePermanent?.instanceId)) {
          prevent(`preventDamageAttached:${c.instanceId}:${i}`, `${nm(g, c)} : prévient les blessures`, () => 0);
        }
      });
    }
  }
  if (target.player) {
    const owner = g.players[target.player]!;
    // Protection contre tout (Teferi's Protection) : toutes les blessures sont prévenues.
    if (playerProtectedFrom(g, target.player, source.controllerId)) prevent("protection", "Protection du joueur", () => 0);
    for (const c of owner.zones.battlefield.map((id) => g.cards[id]!)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "preventToYou") {
          prevent(`preventToYou:${c.instanceId}:${i}`, `${nm(g, c)} : prévient les blessures`, () => 0, s.counter ? () => void (c.counters[s.counter!] = (c.counters[s.counter!] ?? 0) + 1) : undefined);
        } else if (s.kind === "doubleDamage" && !s.self) add(`doubleDamage:${c.instanceId}:${i}`, `${nm(g, c)} : blessures doublées`, (n) => n * 2);
        // Heart-Shaped Herb : prévient une partie des blessures des sources adverses.
        else if (s.kind === "preventSome" && source.controllerId !== target.player) prevent(`preventSome:${c.instanceId}:${i}`, `${nm(g, c)} : prévient ${s.amount} blessures`, (n) => Math.max(0, n - s.amount));
      });
    }
  }
  if (target.card) {
    const tc = target.card;
    // Panther Habit : la créature équipée reçoit des marqueurs à la place des blessures.
    // Marqueur bouclier : prévient les blessures et se retire.
    const shields = tc.counters.shield ?? 0;
    if (shields > 0) {
      prevent("shield", "Marqueur bouclier", () => 0, () => {
        if (shields > 1) tc.counters.shield = shields - 1;
        else delete tc.counters.shield;
      });
    }
    for (const c of battlefield(g).filter((c) => c.attachedTo === tc.instanceId)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "damageToCounters" && /\bCreature\b/.test(typeLineOf(g, tc))) {
          prevent(`damageToCounters:${c.instanceId}:${i}`, `${nm(g, c)} : marqueurs à la place des blessures`, () => 0, (n) => void (tc.counters["+1/+1"] = (tc.counters["+1/+1"] ?? 0) + n));
        }
      });
    }
    staticsOf(g, tc).forEach((s, i) => {
      if (s.kind === "doubleDamage" && s.self) add(`doubleDamageSelf:${tc.instanceId}:${i}`, `${nm(g, tc)} : blessures doublées`, (n) => n * 2);
      // Khârn : les blessures sont prévenues et un adversaire choisi par son contrôleur en prend le contrôle (appliqué par le moteur juste après).
      if (s.kind === "preventSelfGiveControl") {
        prevent(`preventSelfGiveControl:${tc.instanceId}:${i}`, `${nm(g, tc)} : prévient les blessures et change de contrôleur`, () => 0, () => {
          const foes = g.turnOrder.filter((id) => id !== tc.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, tc.controllerId));
          if (foes.length === 0) return;
          const chosen =
            foes.length === 1
              ? foes[0]!
              : askReplacementChoice(tc.controllerId, `Quel adversaire prend le contrôle de ${nm(g, tc)} ?`, foes.map((id) => ({ id, label: g.players[id]!.name })), foes[0]!);
          tc.betrayedTo = chosen;
        });
      }
    });
  }
  // Le joueur concerné choisit l'ordre (616.1) : l'ordre qui lui est le plus favorable, tant que le choix n'est pas posé.
  const victim = target.card ? (g.cardData[target.card.cardId]?.name ?? "une carte") : (g.players[target.player!]?.name ?? "un joueur");
  const chooserId = target.player ?? target.card!.controllerId;
  const result = resolveReplacements({ amount }, effects, { score: (e) => e.amount, chooser: { playerId: chooserId, what: `${amount} blessure${amount > 1 ? "s" : ""} infligée${amount > 1 ? "s" : ""} à ${victim}` } }).event.amount;
  if (preventedTotal > 0 && target.player !== undefined) (g.events ??= []).push({ type: "damagePrevented", playerId: target.player, amount: preventedTotal });
  return result;
}

/** Le joueur a-t-il le linceul (Solitary Confinement) ? */
export function playerHasShroud(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "playerShroud") || playerKeywords(g, playerId).includes("shroud");
}

/** Dennick, Pious Apparition : les cartes des cimetières ne peuvent pas être ciblées (115.4). */
export function graveyardsUntargetable(g: GameState): boolean {
  return g.turnOrder.some((id) => controls(g, id, "graveyardUntargetable"));
}

/** Le joueur a-t-il la défense talismanique (Shalai, Leyline of Sanctity…) ? */
export function playerHasHexproof(g: GameState, playerId: PlayerId): boolean {
  return g.players[playerId]?.hexproofTurn === g.turn.number || playerKeywords(g, playerId).includes("hexproof");
}

/** Le joueur passe-t-il son étape de pioche ? */
export function skipsDrawStep(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "skipDraw");
}

/** Les créatures de ce joueur ne peuvent pas attaquer (Glacial Chasm). */
export function creaturesCantAttack(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "creaturesCantAttack");
}

/** Au plus une créature attaque (bloque) à chaque combat (Silent Arbiter). */
export function maxOneCreature(g: GameState, attack: boolean): boolean {
  return battlefield(g).some((c) => staticsOf(g, c).some((s) => s.kind === "maxOne" && s.attack === attack));
}

/** 502.3 : le contrôleur peut choisir de ne pas dégager ce permanent (The Pandorica). */
/** Nombre de capacités de loyauté que ce planeswalker peut activer ce tour (606.3 ; Oath of Teferi, The Chain Veil). */
export function loyaltyActivationsAllowed(g: GameState, card: CardInstance): number {
  const twice = battlefield(g).some((o) => o.controllerId === card.controllerId && staticsOf(g, o).some((s) => s.kind === "loyaltyTwice"));
  const extra = card.extraLoyalty?.turn === g.turn.number ? card.extraLoyalty.count : 0;
  return (twice ? 2 : 1) + extra;
}

export function mayStayTapped(g: GameState, card: CardInstance): boolean {
  return staticsOf(g, card).some((s) => s.kind === "mayStayTapped");
}

/** Au plus une créature attaque ce joueur à chaque combat (Judoon Enforcers). */
export function maxOneAttacksPlayer(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "maxOneAttacksYou");
}

/** Coût d'évocation : du mana, ou exiler une carte d'une couleur de sa main (Endurance, Fury). */
export interface EvokeCost {
  mana: string;
  exileColor?: string;
}

/** « Evoke {1}{B} », « Evoke—Exile a green card from your hand. » */
export function printedEvoke(oracleText: string): EvokeCost | null {
  for (const raw of oracleText.split("\n")) {
    const line = raw.replace(/\([^)]*\)/g, "").trim();
    let m = /^Evoke(?: |—)((?:\{[^}]+\})+)\.?$/i.exec(line);
    if (m) return { mana: m[1]! };
    m = /^Evoke—Exile an? (white|blue|black|red|green) card from your hand\.?$/i.exec(line);
    if (m) return { mana: "", exileColor: COLOR_WORDS[m[1]!.toLowerCase()]! };
  }
  return null;
}

/**
 * Les évocations possibles pour lancer cette carte : la sienne, et celle que donne un permanent
 * (Ashling : les sorts de permanent Élémentaux lancés depuis la main).
 */
export function evokeOptions(
  g: GameState,
  playerId: PlayerId,
  data: CardData | undefined,
  faceIndex: number,
  fromHand: boolean,
): { printed?: EvokeCost; granted?: EvokeCost } {
  if (!data) return {};
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  if (/\b(Instant|Sorcery|Land)\b/.test(typeLine)) return {};
  const printed = printedEvoke(face?.oracleText ?? data.oracleText);
  let granted: EvokeCost | undefined;
  if (fromHand) {
    for (const c of g.players[playerId]?.zones.battlefield.map((id) => g.cards[id]!) ?? []) {
      const s = staticsOf(g, c).find((x) => x.kind === "grantEvoke");
      if (s && s.kind === "grantEvoke" && typeLineHasCreatureType(typeLine, face?.oracleText ?? data.oracleText, s.subtype)) granted = { mana: s.mana };
    }
  }
  return { ...(printed ? { printed } : {}), ...(granted ? { granted } : {}) };
}

/** Les couleurs parmi les permanents que contrôle le joueur (seulement ceux du filtre : Sisay, « other legendary permanents »). */
export function colorsAmongPermanents(g: GameState, playerId: PlayerId, filter?: PermFilter, source?: CardInstance): string[] {
  const found = new Set<string>();
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const c = g.cards[id]!;
    if (c.faceDown) continue;
    if (filter && source && !matchesFilter(g, c, filter, source)) continue;
    for (const color of g.cardData[c.cardId]?.colors ?? []) found.add(color);
  }
  return (["W", "U", "B", "R", "G"] as string[]).filter((c) => found.has(c));
}

/** Groupe (700.8) : un Clerc, un Voleur, un Guerrier, un Magicien au plus, chaque créature ne remplissant qu'un rôle (couplage maximal). */
export function partySize(g: GameState, playerId: PlayerId): number {
  const roles = ["Cleric", "Rogue", "Warrior", "Wizard"];
  const mine = g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c));
  const owner: Record<string, string> = {};
  const place = (c: CardInstance, seen: Set<string>): boolean => {
    for (const r of roles) {
      if (seen.has(r) || !hasCreatureType(g, c, r)) continue;
      seen.add(r);
      const held = owner[r];
      if (!held || place(g.cards[held]!, seen)) {
        owner[r] = c.instanceId;
        return true;
      }
    }
    return false;
  };
  return mine.filter((c) => place(c, new Set())).length;
}

/** Les joueurs qui provoquent cette créature (701.15) : un effet (`goadedBy`) ou une capacité statique (Predatory Impetus, « is goaded »). */
export function goadersOf(g: GameState, card: CardInstance): PlayerId[] {
  const out = [...(card.goadedBy ?? [])];
  if (card.goadedWhile && card.zone === "battlefield" && card.controllerId === card.goadedWhile.controller) out.push(card.goadedWhile.by);
  if (card.zone === "battlefield") for (const r of card.goadedWhileSource ?? []) if (g.cards[r.source]?.zone === "battlefield") out.push(r.by);
  for (const b of card.bondedTo ?? []) if (b.goaded && card.zone === "battlefield" && (card.counters[b.counter] ?? 0) > 0) out.push(b.by ?? b.player);
  if (card.zone === "battlefield") for (const k of grantedTo(g, card).keywords) if (k.startsWith(GOADED_BY)) {
      // Les couches passent les mots-clés en minuscules : on retrouve le joueur.
      const who = g.turnOrder.find((id) => id.toLowerCase() === k.slice(GOADED_BY.length));
      if (who) out.push(who);
    }
  return [...new Set(out)];
}

/** Inquisitive Glimmer : ce que les coûts de déverrouillage de ce joueur coûtent en moins (générique). */
export function unlockReduction(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "unlockReduction") n += s.amount;
  }
  return n;
}

/** Fear of Sleep Paralysis : ce marqueur ne peut pas être retiré de ce permanent. */
export function counterRemovalLocked(g: GameState, card: CardInstance, counter: string): boolean {
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      for (const s of staticsOf(g, g.cards[id]!)) {
        if (s.kind !== "countersLocked" || s.counter !== counter) continue;
        if (s.whose === "all" || (s.whose === "you" ? card.controllerId === pid : card.controllerId !== pid && !areTeammates(g, pid, card.controllerId))) return true;
      }
    }
  }
  return false;
}

/** Secret Arcade : la ligne de type d'un sort de permanent de ce joueur, avec les types que lui donnent ses permanents (sur la pile). */
export function spellTypeLineFor(g: GameState, playerId: PlayerId, typeLine: string): string {
  if (/\b(?:Instant|Sorcery)\b/.test(typeLine)) return typeLine;
  const added: string[] = [];
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "layered" && s.spellsToo) for (const t of s.addTypes ?? []) if (!added.includes(t)) added.push(t);
  }
  const [types, subs] = typeLine.split(/\s+—\s+/) as [string, string | undefined];
  const missing = added.filter((t) => !new RegExp(`\\b${t}\\b`).test(types));
  if (missing.length === 0) return typeLine;
  // Les supertypes restent devant (« Legendary Enchantment Creature »).
  const sup = /^((?:Legendary|Basic|Snow|World)\s+)*/.exec(types)![0];
  return `${sup}${missing.join(" ")} ${types.slice(sup.length)}${subs ? ` — ${subs}` : ""}`;
}

/** Nombre premier (Zimone, All-Questioning). */
export function isPrime(n: number): boolean {
  if (n < 2 || !Number.isInteger(n)) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}
